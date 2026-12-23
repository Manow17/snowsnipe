// First-person arms and rifle, drawn over the world in camera space. The same class drives
// your own hands and your opponent's hands when you spectate them.

import * as THREE from 'three';
import { STANCE, TIMING } from '../shared/config.js';
import { clamp, damp, lerp } from '../shared/noise.js';
import { SUN_DIR } from '../engine/materials.js';
import { addLights } from '../world/index.js';
import { BAG_HINGE, bagBody, bagFlap } from '../character/body.js';
import { clothRoll } from '../character/avatar.js';
import { MeshKit, v3 } from '../character/mesh-kit.js';
import { Rig, makeWrap } from '../character/rig.js';
import { ANKLE, LIMB, REST_FRAME, curlFingers, orient, setWorldQuat, solveLimb } from '../character/skeleton.js';
import { GUN, Sniper, ramp } from '../weapon/sniper.js';
import { LENS_RADIUS, scopeMaterial } from '../weapon/scope.js';

const RELIEF = 0.15;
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
    this.sun = addLights(this.scene);
    this.sun.castShadow = true;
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
    this.cloth = clothRoll();
    this.scene.add(this.bag.group, this.cloth);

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
    const bobX = Math.sin(v.phase) * k.move, bobY = -Math.abs(Math.cos(v.phase)) * k.move;
    const calm = 1 - k.scope * 0.9;

    const pos = v3(0.118, -0.2, -0.33), rot = quat(0.02, 0.05, 0);
    pos.lerp(_v.set(0.09, -0.175, -0.32), k.prone * 0.8);
    pos.x += bobX * 0.011; pos.y += bobY * 0.012 + breath - k.air * 0.012 - drop;
    if (loose) { pos.y -= 0.028; pos.x += 0.012; rot.multiply(quat(-0.09, -0.03, 0.17 + Math.sin(time * 1.9) * 0.03)); }

    pos.lerp(_v.set(0, -GUN.eye.y, -RELIEF), k.scope);
    rot.slerp(_q.identity(), k.scope);

    // Sideways across the stomach while sprinting, swinging with every stride.
    const swing = Math.sin(v.phase);
    pos.lerp(_v.set(0.12 + swing * 0.022, -0.31 + Math.abs(Math.cos(v.phase)) * 0.02, -0.36), k.sprint);
    rot.slerp(quat(0.36 + swing * 0.04, 1.12 + swing * 0.07, 0.1), k.sprint);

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
    k.glance = lerp(k.glance, v.bandage ? (legs ? 1.2 : torso ? 1.25 : 0.1) : 0, 0.12);
    k.bent = lerp(k.bent, v.bandage ? (torso ? 0.02 : legs ? 0.13 : 0) : 0, 0.12);
    this.body.rotation.x = k.glance;
    rig.root.position.set(0, -1.6 - Math.abs(k.bent), lerp(-0.02, 0.1, clamp(k.glance * 2)) + k.bent);
    b.chest.rotation.set(0, lerp(-0.42, 0, k.bandage), 0);
    rig.meshes.body.visible = k.glance > 0.3;
    rig.root.updateMatrixWorld(true);
    this.body.updateMatrixWorld(true);

    this.#hold('R', working);
    this.#hold('L', 0);
    if (k.bandage > 0.02) this.#bandage(this.job, v.bandage?.t ?? 1, legs, torso);
    else {
      this.bag.group.visible = this.cloth.visible = false;
      if (this.wrap) this.#dropWrap();
    }
  }

  #hold(side, work) {
    const b = this.rig.bones, grip = side === 'R' ? GUN.gripR : GUN.gripL, gun = this.gun.root;
    const wrist = _v.copy(grip.at).clone(), fingers = grip.fingers.clone(), palm = grip.palm.clone();
    if (work > 0) {
      const knob = this.gun.knob(v3(0, 0, 0));
      wrist.lerp(knob.add(_w.set(0.035, -0.052, 0.07)), work);
      fingers.lerp(_w.set(-0.35, 0.62, -0.7), work);
      palm.lerp(_w.set(-0.75, -0.6, -0.25), work);
    }
    this.#place(side, wrist.applyMatrix4(gun.matrixWorld), fingers.applyQuaternion(gun.quaternion), palm.applyQuaternion(gun.quaternion),
      side === 'R' ? v3(0.75, -1, 0.35) : v3(-0.75, -1, 0.1));
    if (side === 'R') curlFingers(b, 'R', lerp(0.78, 0.5, work), 0.55, lerp(0.42, 0.5, work));
    else curlFingers(b, 'L', 0.52, 0.3);
  }

  #place(side, at, fingers, palm, pole, curl) {
    const b = this.rig.bones;
    solveLimb(b[`upperArm${side}`], b[`foreArm${side}`], LIMB.upperArm, LIMB.foreArm, REST_FRAME[`arm${side}`], at, pole);
    setWorldQuat(b[`hand${side}`], orient(REST_FRAME[`hand${side}`], fingers, palm, _q));
    if (curl !== undefined) curlFingers(b, side, curl);
  }

  // Bag swings up, flap opens, hand digs in, cloth comes out and goes round and round the wound.
  #bandage(job, t, legs, torso) {
    const { k, bag, cloth, rig } = this, b = rig.bones, { bone } = job;
    const side = bone.endsWith('R') ? 'R' : 'L';
    const arm = !legs && !torso;
    const worker = arm && side === 'R' ? 'L' : 'R', helper = worker === 'R' ? 'L' : 'R';
    const sx = helper === 'L' ? -1 : 1;
    const show = ramp(t, 0.02, 0.13) * (1 - ramp(t, 0.4, 0.52)) * k.bandage;
    const flap = ramp(t, 0.12, 0.21) * (1 - ramp(t, 0.36, 0.43));

    bag.group.visible = show > 0.01;
    bag.group.position.set(-sx * 0.06, lerp(-0.62, -0.17, show), -0.42);
    bag.group.rotation.set(0.42 + Math.sin(t * 60) * 0.012 * show, -Math.PI / 2, 0, 'YXZ');
    bag.flap.rotation.z = flap * 2.25;

    // The hurt limb is held up where you can see it.
    const present = ramp(t, 0.34, 0.5) * (1 - ramp(t, 0.93, 1)) * k.bandage;
    let wound;
    if (legs) {
      const x = side === 'L' ? 0.1 : -0.1;
      const knee = ramp(t, 0.3, 0.48) * (1 - ramp(t, 0.92, 1));
      const foot = v3(x, 0.52 * knee + ANKLE, 0.44 * knee).applyMatrix4(rig.root.matrixWorld);
      solveLimb(b[`thigh${side}`], b[`shin${side}`], LIMB.thigh, LIMB.shin, REST_FRAME.leg, foot, v3(0, 1, -0.6));
      wound = (/thigh/.test(bone) ? v3(0, -0.2, 0) : v3(0, -0.11, 0)).applyMatrix4(b[bone].matrixWorld);
      this.#place(helper, wound.clone().add(v3(sx * 0.17, 0.06, 0.06)), v3(-sx * 0.8, -0.35, -0.35), v3(0.1, -1, -0.2), v3(sx, -0.3, 0.6), 0.45);
    } else if (torso) {
      wound = v3(0, bone === 'chest' ? 0.04 : 0.03, 0.17).applyMatrix4(b[bone].matrixWorld);
      this.#place(helper, wound.clone().add(v3(sx * 0.2, 0.0, -0.02)), v3(-sx * 0.9, -0.1, 0.2), v3(0, 0.1, 1), v3(sx, -0.4, 0.4), 0.3);
    } else {
      const rest = v3(sx * 0.2, -0.34, -0.3), held = v3(-sx * 0.055, -0.05, -0.37);
      this.#place(helper, rest.lerp(held, present), v3(-sx * 0.93, 0.28, -0.22), v3(0, -0.25, 0.95), v3(sx, -0.35, -0.35), 0.85);
      const spot = bone.startsWith('hand') ? 0.05 : bone.startsWith('fore') ? 0.12 : 0.15;
      wound = v3(sx * -spot, 0, 0).applyMatrix4(b[bone].matrixWorld);
    }

    const turns = clamp((t - 0.47) / 0.4), spin = turns * Math.PI * 2 * 4;
    const radius = torso ? 0.15 : legs ? 0.14 : 0.125;
    const orbit = arm
      ? wound.clone().add(v3(Math.cos(spin) * 0.02 - sx * 0.05, Math.cos(spin) * radius + 0.01, Math.sin(spin) * radius * 0.8 + 0.03))
      : wound.clone().add(v3(Math.cos(spin) * radius, Math.sin(spin) * radius * (torso ? 0.3 : 0.55) + 0.05, Math.sin(spin) * radius * 0.7 + (torso ? -0.1 : 0)));
    const dig = Math.sin(clamp((t - 0.19) / 0.17) * Math.PI);
    const mouth = bag.group.position.clone().add(v3(-sx * 0.015, 0.17 - dig * 0.105, 0.035));
    const atBag = ramp(t, 0.06, 0.17) * (1 - ramp(t, 0.38, 0.49));
    const hand = orbit.lerp(mouth, atBag);
    if (t < 0.17) hand.lerp(v3(-sx * 0.22, -0.4, -0.25), 1 - ramp(t, 0.0, 0.15));
    this.#place(worker, hand, v3(sx * 0.55, lerp(0.15, -0.92, atBag), -0.45), v3(sx * 0.55, -0.4, lerp(-0.35, 0.5, atBag)), v3(-sx * 0.9, -0.8, 0.35), lerp(0.62, 0.35 + dig * 0.4, atBag));

    cloth.visible = t > 0.27 && t < 0.9 && k.bandage > 0.5;
    cloth.position.copy(v3(worker === 'R' ? -0.095 : 0.095, -0.04, 0.0).applyMatrix4(b[`hand${worker}`].matrixWorld));
    cloth.rotation.set(spin, 0.2, arm ? 1.45 : 0.3);
    cloth.scale.setScalar(1.05 - 0.55 * turns);

    // The wrap itself winds on as the hand circles.
    if (t > 0.47 && t < 1 && !this.wrap) {
      this.wrap = makeWrap(bone, job.p);
      b[bone].add(this.wrap);
    }
    if (this.wrap) {
      const grown = 0.12 + 0.88 * turns, snug = 1.12 - 0.12 * ramp(t, 0.86, 0.94);
      this.wrap.scale.set(arm ? grown : snug, arm ? snug : grown, snug);
      rig.coverWounds(bone, turns > 0.85);
    }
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
  const make = (fn) => {
    const kit = new MeshKit();
    fn(kit, null);
    const mesh = new THREE.Mesh(kit.geometry(false).translate(-BAG_HINGE.x, -BAG_HINGE.y, -BAG_HINGE.z), material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };
  const group = new THREE.Group(), flap = new THREE.Group();
  flap.add(make(bagFlap));
  group.add(make(bagBody), flap);
  // Dark mouth so the open bag looks deep.
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.056, 0.185).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#120c07' }));
  hole.position.set(0.022, -0.0025, 0);
  group.add(hole);
  group.scale.setScalar(1.05);
  group.visible = false;
  return { group, flap };
}
