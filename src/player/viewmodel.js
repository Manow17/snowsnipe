// First-person arms and rifle, drawn over the world in camera space. The same class drives
// your own hands and your opponent's hands when you spectate them.

import * as THREE from 'three';
import { STANCE, TIMING } from '../shared/config.js';
import { clamp, damp, lerp } from '../shared/noise.js';
import { SUN_DIR } from '../engine/materials.js';
import { Daylight } from '../world/light.js';
import { Bandage, STEPS, bagWork } from '../character/bandaging.js';
import { armPose, meltArms } from '../character/hands.js';
import { v3 } from '../engine/mesh-kit.js';
import { model } from '../engine/models.js';
import { Rig } from '../character/rig.js';
import { makeWrap } from '../character/wounds.js';
import { ANKLE, LIMB, REST_FRAME, curlFingers, orient, setWorldQuat, solveLimb } from '../character/skeleton.js';
import { GUN, Sniper, ramp } from '../weapon/sniper.js';
import { LENS_RADIUS, scopeMaterial } from '../weapon/scope.js';

const RELIEF = 0.15;
// In your hands the bag is bigger, faces you and opens all the way. The hand comes in from its own side.
const bagInHand = (sx) => ({ from: v3(-0.75, 0.1, -sx * 0.6), into: v3(0, -1, -sx * 0.6), open: 3.35 });
const FOV = 64, FOV_SCOPED = 44, FOV_BANDAGE = 72;
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = v3(0, 0, 0), _w = v3(0, 0, 0);
const quat = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));

// Damped spring. Lower stiffness makes the rifle feel loose and heavy.
class Spring {
  x = 0; v = 0;
  step(dt, stiffness, damping, target = 0) {
    const n = Math.ceil(dt / 0.008);
    for (let i = 0; i < n; i++) {
      this.v += ((target - this.x) * stiffness - this.v * damping) * (dt / n);
      this.x += this.v * (dt / n);
    }
    return this.x;
  }
}

export class Viewmodel {
  constructor(look, scopeTexture) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.008, 12);
    this.light = new Daylight(this.scene);
    this.sun = this.light.sun;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -0.75, right: 0.75, top: 0.75, bottom: -0.75, near: 0.1, far: 6 });
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.004;
    this.sun.shadow.radius = 2;

    this.body = new THREE.Group();
    this.scene.add(this.body);
    this.rig = new Rig(look, ['body', 'arms']);
    this.rig.root.rotation.y = Math.PI;
    this.body.add(this.rig.root);

    this.gun = new Sniper();
    this.lens = scopeMaterial(scopeTexture);
    this.gun.ocular.material = this.lens;
    this.scene.add(this.gun.root);

    // Your own collar would only block the view when you look down.
    this.rig.bones.neck.scale.setScalar(0.001);

    this.bag = buildBag();
    this.bandage = new Bandage();
    this.scene.add(this.bag.group, this.bandage.object);

    this.k = { scope: 0, sprint: 0, prone: 0, crouch: 0, bandage: 0, move: 0, air: 0, glance: 0, bent: 0 };
    this.lagX = new Spring(); this.lagY = new Spring(); this.lagRoll = new Spring();
    this.kick = new Spring(); this.rise = new Spring(); this.drop = new Spring();
    this.time = 0;
    this.boltT = 1;
    this.phase = 0;
    this.wrap = null;
    // The last bandaging job; kept while the hands return to the rifle.
    this.job = { bone: 'chest', p: [0, 0, 0] };
  }

  setLook(look) { this.rig.setLook(look); }

  fired() {
    this.boltT = 0;
    this.kick.v += 2.6;
    this.rise.v += 2.3;
  }

  jolt(power) {
    this.rise.v += (Math.random() - 0.3) * power;
    this.lagRoll.v += (Math.random() - 0.5) * power * 2;
    this.kick.v += power * 0.4;
  }

  // v: { yaw, pitch, turnX, turnY, speed, strafe, phase, stance, sprint, scoped, air, armHurt, exhausted, fall, bandage }
  update(dt, v, worldCamera) {
    this.time += dt;
    const { k, time } = this;
    const ease = (key, to, rate) => { k[key] += (to - k[key]) * damp(rate, dt); };
    ease('scope', v.scoped && !v.bandage ? 1 : 0, v.scoped ? 9 : 11);
    ease('sprint', v.sprint && !v.scoped ? 1 : 0, 7.5);
    ease('crouch', v.stance === STANCE.crouch ? 1 : 0, 8);
    ease('prone', v.stance === STANCE.prone ? 1 : 0, 6);
    ease('move', clamp(v.speed / 3), 8);
    ease('air', v.air ? 1 : 0, 8);
    ease('bandage', v.bandage ? 1 : 0, 9);
    const boltBefore = this.boltT;
    this.boltT = Math.min(1, this.boltT + dt / TIMING.bolt);
    if (boltBefore < 0.42 && this.boltT >= 0.42) this.onCasing?.();

    // A hurt arm turns the tight spring into a wobbly one.
    const stiff = v.armHurt ? 42 : 190, damping = v.armHurt ? 4.2 : 21;
    this.lagX.v -= clamp(v.turnX, -0.12, 0.12) * (v.armHurt ? 5.5 : 9);
    this.lagY.v -= clamp(v.turnY, -0.12, 0.12) * (v.armHurt ? 5.5 : 9);
    const lx = clamp(this.lagX.step(dt, stiff, damping), -0.2, 0.2), ly = clamp(this.lagY.step(dt, stiff, damping), -0.2, 0.2);
    const roll = this.lagRoll.step(dt, stiff * 0.7, damping * 0.8, -v.strafe * 0.035);
    const kick = this.kick.step(dt, 230, 21), rise = this.rise.step(dt, 170, 17);
    const drop = this.drop.step(dt, 120, 15, clamp(v.fall * 0.006, -0.06, 0.06));

    this.#placeGun(v, { lx, ly, roll, kick, rise, drop });
    this.#lights(worldCamera);
    this.camera.fov = lerp(lerp(FOV, FOV_SCOPED, k.scope), FOV_BANDAGE, k.bandage);
    this.camera.aspect = worldCamera.aspect;
    this.camera.updateProjectionMatrix();
    this.lens.uniforms.open.value = clamp((k.scope - 0.55) / 0.35);
    this.lens.uniforms.shift.value.set(lx * 2.6 + (1 - k.scope) * 0.9 + roll, ly * 2.6 - rise * 1.4 - (1 - k.scope) * 0.5);
  }

  #placeGun(v, { lx, ly, roll, kick, rise, drop }) {
    const { k, time, gun, rig } = this, b = rig.bones;
    const loose = v.armHurt ? 1 : 0;
    const tremble = loose * (Math.sin(time * 23) * 0.35 + Math.sin(time * 31.7) * 0.25);
    const breath = Math.sin(time * (v.exhausted ? 6.2 : 1.6)) * (v.exhausted ? 0.007 : 0.0022);
    const stride = k.move * (1 - k.sprint * 0.8);
    const bobX = Math.sin(v.phase) * stride, bobY = -Math.abs(Math.cos(v.phase)) * stride;
    const calm = 1 - k.scope * 0.9;

    const pos = v3(0.118, -0.2, -0.33), rot = quat(0.02, 0.05, 0);
    pos.lerp(_v.set(0.09, -0.175, -0.32), k.prone * 0.8);
    pos.x += bobX * 0.011; pos.y += bobY * 0.012 + breath - k.air * 0.012 - drop;
    if (loose) { pos.y -= 0.028; pos.x += 0.012; rot.multiply(quat(-0.09, -0.03, 0.17 + Math.sin(time * 1.9) * 0.03)); }

    pos.lerp(_v.set(0, -GUN.eye.y, -RELIEF), k.scope);
    rot.slerp(_q.identity(), k.scope);

    // Sideways across the stomach while sprinting, swinging with every stride.
    const swing = Math.sin(v.phase);
    pos.lerp(_v.set(0.12 + swing * 0.007, -0.31 + Math.abs(Math.cos(v.phase)) * 0.006, -0.36), k.sprint);
    rot.slerp(quat(0.36 + swing * 0.012, 1.12 + swing * 0.02, 0.1), k.sprint);

    // Out of the way for the bandage.
    pos.lerp(_v.set(0.3, -0.62, -0.1), k.bandage);
    rot.slerp(quat(-0.9, 0.5, 0.4), k.bandage);

    pos.x += lx * 0.17 * calm; pos.y += ly * 0.17 * calm;
    pos.z += kick * lerp(0.62, 0.34, k.scope);
    pos.y += rise * 0.03 * calm;
    rot.premultiply(quat(ly * 0.75 * calm + rise * lerp(0.55, 0.16, k.scope), lx * 0.75 * calm, roll * calm + bobX * 0.014 * calm));
    rot.multiply(quat(tremble * 0.008, tremble * 0.006, tremble * 0.012));

    const action = gun.cycle(this.boltT);
    const working = this.boltT < 1 ? ramp(this.boltT, 0.07, 0.19) * (1 - ramp(this.boltT, 0.84, 0.97)) : 0;
    rot.multiply(quat(working * 0.03 - action.pull * 0.02, working * 0.03, -working * lerp(0.16, 0.035, k.scope) - action.lift * 0.03));
    pos.y -= working * 0.008 * calm;
    pos.z += action.pull * 0.012;

    gun.root.position.copy(pos);
    gun.root.quaternion.copy(rot);
    gun.root.updateMatrixWorld(true);

    // Looking down at a wound swings your own body up into view.
    if (v.bandage) this.job = v.bandage;
    const bone = this.job.bone;
    const legs = /thigh|shin|foot/.test(bone), torso = /chest|spine|hips/.test(bone);
    const t = v.bandage?.t ?? 1, looking = ramp(t, 0.43, 0.54) * (1 - ramp(t, 0.95, 1)) * k.bandage;
    k.glance = looking * (legs ? 1.2 : torso ? 1.25 : bone.startsWith('upper') ? 0.85 : 0);
    k.bent = looking * (torso ? 0.02 : legs ? 0.2 : 0);
    this.body.rotation.set(k.glance, bone.startsWith('upper') ? (bone.endsWith('R') ? 0.7 : -0.7) * looking : 0, 0);
    rig.root.position.set(0, -1.6 - Math.abs(k.bent), lerp(-0.02, 0.1, clamp(k.glance * 2)) + k.bent);
    b.chest.rotation.set(0, lerp(-0.42, 0, k.bandage), 0);
    rig.meshes.body.visible = k.glance > 0.3;
    // Nothing of yourself may blur into view around the glass.
    rig.meshes.arms.visible = k.scope < 0.7;
    rig.root.updateMatrixWorld(true);
    this.body.updateMatrixWorld(true);

    gun.holdWith(b, 'R', v3(0.75, -1, 0.35), { work: working });
    gun.holdWith(b, 'L', v3(-0.75, -1, 0.1));
    if (k.bandage > 0.002) {
      const holding = armPose(b);
      this.#bandage(this.job, t, legs, torso);
      meltArms(b, holding, k.bandage);
    } else {
      this.bag.group.visible = false;
      this.bandage.hide();
      if (this.wrap) this.#dropWrap();
    }
  }

  #place(side, at, fingers, palm, pole, curl) {
    const b = this.rig.bones;
    solveLimb(b[`upperArm${side}`], b[`foreArm${side}`], LIMB.upperArm, LIMB.foreArm, REST_FRAME[`arm${side}`], at, pole);
    setWorldQuat(b[`hand${side}`], orient(REST_FRAME[`hand${side}`], fingers, palm, _q));
    if (curl !== undefined) curlFingers(b, side, curl);
  }

  // One hand holds the bag up, the other opens it, digs out the cloth and winds it round the wound.
  #bandage(job, t, legs, torso) {
    const { k, bag, bandage, rig } = this, b = rig.bones, { bone } = job;
    const side = bone.endsWith('R') ? 'R' : 'L';
    const arm = !legs && !torso;
    const worker = arm && side === 'R' ? 'L' : 'R', helper = worker === 'R' ? 'L' : 'R';
    const sx = helper === 'L' ? -1 : 1;
    const work = bagWork(t, bagInHand(sx));

    const show = ramp(t, 0, 0.08) * (1 - ramp(t, 0.45, 0.54)) * k.bandage;
    bag.group.visible = show > 0.01;
    // Tips toward you once it is open, so you can see what you are doing in there.
    const tip = ramp(t, STEPS.lift[1] - 0.03, STEPS.over[1]);
    bag.group.position.set(sx * 0.07, lerp(-0.62, lerp(-0.03, -0.09, tip), show), lerp(-0.45, -0.42, tip));
    bag.group.quaternion.setFromAxisAngle(_v.set(0, 1, 0), -Math.PI / 2).multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), -lerp(0.12, 0.85, tip)));
    bag.group.updateMatrixWorld(true);
    bag.flap.rotation.z = work.flap;

    const wound = this.#present(job, { t, side, helper, sx, legs, torso });

    // Round and round, a little closer to the limb with every turn.
    const spin = work.wind * Math.PI * 2 * 4, press = ramp(t, 0.88, 0.93) * (1 - ramp(t, 0.96, 1));
    const radius = (torso ? 0.15 : legs ? 0.145 : 0.13) * (1 - press * 0.3);
    const orbit = arm
      ? wound.clone().add(v3(Math.cos(spin) * 0.012 - sx * 0.05, Math.cos(spin) * radius + 0.01, Math.sin(spin) * radius * 0.75 + 0.03))
      : wound.clone().add(v3(Math.cos(spin) * radius, Math.sin(spin) * radius * (torso ? 0.3 : 0.55) + 0.05, Math.sin(spin) * radius * 0.7 + (torso ? -0.1 : 0)));
    const hand = bandage.atBag(worker, work, bag.group.matrixWorld);
    hand.wrist.lerp(orbit, work.leave);
    hand.fingers.lerp(v3(sx * 0.55, 0.15, -0.45), work.leave).normalize();
    hand.palm.lerp(v3(sx * 0.55, -0.4, -0.35), work.leave).normalize();
    bandage.carry(b, worker, hand, v3(-sx, lerp(-0.35, -0.8, work.leave), 0.3), { full: work.full * (1 - ramp(t, 0.9, 0.94)), spin, size: lerp(0.75, 1, work.leave) * (1 - 0.5 * work.wind) });
    bandage.stretch(work.wind > 0 && work.wind < 1 ? wound : null);

    // The wrap itself winds on as the hand circles.
    if (work.wind > 0 && t < 1 && !this.wrap) {
      this.wrap = makeWrap(bone, job.p);
      b[bone].add(this.wrap);
    }
    if (this.wrap) {
      const grown = 0.12 + 0.88 * work.wind, snug = 1.12 - 0.12 * ramp(t, 0.88, 0.95);
      this.wrap.scale.set(arm ? grown : snug, arm ? snug : grown, snug);
      rig.coverWounds(bone, work.wind > 0.85);
    }
  }

  // Holds the bag up first, then shows the wound to the camera. Returns where the wound is.
  #present({ bone }, { t, side, helper, sx, legs, torso }) {
    const { k, bag, rig } = this, b = rig.bones;
    const shown = ramp(t, 0.45, 0.55) * k.bandage;
    const under = (at, fingers, palm, pole, curl) => {
      const { matrixWorld, quaternion } = bag.group;
      const from = { at: v3(0.03, -0.228, -sx * 0.14).applyMatrix4(matrixWorld), fingers: v3(0, 0, sx).applyQuaternion(quaternion), palm: v3(0, 1, 0).applyQuaternion(quaternion) };
      this.#place(helper, from.at.lerp(at, shown), from.fingers.lerp(fingers, shown), from.palm.lerp(palm, shown), pole, lerp(0.12, curl, shown));
    };
    if (legs) {
      const knee = ramp(t, 0.42, 0.54) * (1 - ramp(t, 0.94, 1));
      const foot = v3(side === 'L' ? 0.1 : -0.1, 0.52 * knee + ANKLE, 0.44 * knee).applyMatrix4(rig.root.matrixWorld);
      solveLimb(b[`thigh${side}`], b[`shin${side}`], LIMB.thigh, LIMB.shin, REST_FRAME.leg, foot, v3(0, 1, -0.6));
      const wound = v3(0, /thigh/.test(bone) ? -0.24 : -0.11, 0).applyMatrix4(b[bone].matrixWorld);
      under(wound.clone().add(v3(sx * 0.17, 0.06, 0.06)), v3(-sx * 0.8, -0.35, -0.35), v3(0.1, -1, -0.2), v3(sx, -0.3, 0.6), 0.45);
      return wound;
    }
    if (torso) {
      const wound = v3(0, bone === 'chest' ? 0.04 : 0.03, 0.17).applyMatrix4(b[bone].matrixWorld);
      under(wound.clone().add(v3(sx * 0.2, 0, -0.02)), v3(-sx * 0.9, -0.1, 0.2), v3(0, 0.1, 1), v3(sx, -0.4, 0.4), 0.3);
      return wound;
    }
    const upper = bone.startsWith('upper');
    under(upper ? v3(-sx * 0.2, 0.0, -0.55) : v3(-sx * 0.055, 0.0, -0.38), v3(-sx * 0.93, 0.28, -0.22), v3(0, -0.25, 0.95), v3(sx, -0.35, -0.35), 0.85);
    return v3(sx * -(bone.startsWith('hand') ? 0.05 : bone.startsWith('fore') ? 0.12 : 0.15), 0, 0).applyMatrix4(b[bone].matrixWorld);
  }

  #dropWrap() {
    this.rig.coverWounds(this.job.bone, false);
    this.wrap.removeFromParent();
    this.wrap.geometry.dispose();
    this.wrap = null;
  }

  // Screen-space circle of the lens, for the blur and shade around it.
  scopeCircle(out) {
    _v.copy(this.gun.ocular.position).applyMatrix4(this.gun.root.matrixWorld);
    const depth = Math.max(0.02, -_v.z), tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    out.set(0.5 + _v.x / (depth * tan * this.camera.aspect) / 2, 0.5 + _v.y / (depth * tan) / 2);
    return (0.5 * LENS_RADIUS * 1.03) / (depth * tan);
  }

  muzzle(worldCamera, out) {
    out.copy(GUN.muzzle).applyMatrix4(this.gun.root.matrixWorld);
    // Convert from the viewmodel's field of view to the world camera's.
    const f = Math.tan(THREE.MathUtils.degToRad(worldCamera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    out.x *= f; out.y *= f;
    return worldCamera.localToWorld(out);
  }

  #lights(worldCamera) {
    _q2.copy(worldCamera.quaternion).invert();
    this.sun.position.copy(SUN_DIR).applyQuaternion(_q2).multiplyScalar(3).add(this.sun.target.position.set(0, -0.15, -0.35));
    this.sun.target.updateMatrixWorld();
  }

  addWound(bone, p, n) { this.rig.addWound(bone, p, n); }
  addBandage(bone, p) { this.rig.addBandage(bone, p); }
  reset() {
    this.rig.clearMarks();
    if (this.wrap) this.#dropWrap();
    this.boltT = 1;
  }
}

function buildBag() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  const [body, flap] = ['bag_body', 'bag_flap'].map((name) => new THREE.Mesh(model(name), material));
  body.castShadow = flap.castShadow = body.receiveShadow = flap.receiveShadow = true;
  const group = new THREE.Group().add(body, flap);
  group.scale.set(1.35, 1.1, 1.1);
  group.visible = false;
  return { group, flap };
}
