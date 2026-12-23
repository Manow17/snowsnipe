// Brings a rig to life: walking, limping, crouching, crawling, aiming, winking, bolting the
// rifle, bandaging and lobby poses. Everything is procedural and hands are always IK'd to
// the gun, so it sits steady in every stance.

import * as THREE from 'three';
import { STANCE, TIMING } from '../shared/config.js';
import { damp, lerp, clamp, smoothstep } from '../shared/noise.js';
import { GUN, Sniper, ramp } from '../weapon/sniper.js';
import { PALETTE } from '../palette.js';
import { MeshKit, v3 } from './mesh-kit.js';
import { LOBBY_POSES } from './poses.js';
import { Rig } from './rig.js';
import { ANKLE, LIMB, REST_FRAME, curlFingers, orient, setWorldQuat, solveLimb } from './skeleton.js';

const UP = v3(0, 1, 0);
const EYE_R = v3(-0.055, 0.192, 0.135);
const _v = v3(0, 0, 0), _w = v3(0, 0, 0), _p = v3(0, 0, 0), _n = v3(0, 0, 0);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _root = new THREE.Quaternion();
const _e = new THREE.Euler();
const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(_e.set(x, y, z, 'YXZ'));

export class Avatar {
  constructor(look, world) {
    this.world = world;
    this.rig = new Rig(look);
    this.gun = new Sniper();
    this.object = new THREE.Group();
    this.object.add(this.rig.root, this.gun.root);
    this.cloth = clothRoll();
    this.cloth.visible = false;
    this.object.add(this.cloth);

    this.k = { crouch: 0, prone: 0, sprint: 0, scope: 0, bandage: 0, air: 0, move: 0, limp: 0 };
    this.phase = 0;
    this.time = Math.random() * 10;
    this.flinch = 0;
    this.kick = 0;
    this.boltT = 1;
    this.blink = 2;
    this.move = v3(0, 0, 0);
    this.gunQ = new THREE.Quaternion();
    this.pose = null;
    this.onStep = null;
  }

  setLook(look) { this.rig.setLook(look); }

  fired() { this.kick = 1; this.boltT = 0; }
  hurt() { this.flinch = 1; }

  // s: { x, y, z, yaw, pitch, stance, sprint, scoped, vx, vz, air, exhausted, legHurt, armHurt, bandage: {t, bone} | null }
  update(dt, s) {
    this.time += dt;
    const { k } = this;
    const speed = Math.hypot(s.vx, s.vz);
    const ease = (key, to, rate) => { k[key] += (to - k[key]) * damp(rate, dt); };
    ease('crouch', s.stance === STANCE.crouch ? 1 : 0, 9);
    ease('prone', s.stance === STANCE.prone ? 1 : 0, 6.5);
    ease('sprint', s.sprint ? 1 : 0, 8);
    ease('scope', s.scoped && !s.bandage ? 1 : 0, 8.5);
    ease('bandage', s.bandage ? 1 : 0, 9);
    ease('air', s.air ? 1 : 0, 10);
    ease('move', clamp(speed / 2.6), 10);
    ease('limp', s.legHurt ? 1 : 0, 6);
    this.flinch = Math.max(0, this.flinch - dt * 2.6);
    this.kick = Math.max(0, this.kick - dt * 4.5);
    this.boltT = Math.min(1, this.boltT + dt / TIMING.bolt);

    this.object.position.set(0, 0, 0);
    this.rig.root.position.set(s.x, s.y, s.z);
    this.rig.root.quaternion.copy(euler(0, s.yaw + Math.PI, 0));
    _root.copy(this.rig.root.quaternion);

    // Travel direction in character space drives the feet.
    this.move.set(s.vx, 0, s.vz).applyQuaternion(_q.copy(_root).invert());
    if (speed > 0.05) this.move.normalize();
    const stride = lerp(lerp(0.62, 1.12, k.sprint), 0.46, Math.max(k.crouch, k.prone));
    const before = Math.floor(this.phase / Math.PI);
    this.phase += (speed * dt * Math.PI) / stride;
    if (Math.floor(this.phase / Math.PI) !== before && k.air < 0.5) this.onStep?.(s, speed);

    this.#torso(s, stride);
    this.rig.root.updateMatrixWorld(true);
    this.#legs(s, stride);
    this.#gunAndArms(s, dt);
    this.#face(s, dt);
  }

  // ---------------------------------------------------------------- body

  #torso(s) {
    const { k } = this, b = this.rig.bones;
    const breath = Math.sin(this.time * (s.exhausted ? 6.5 : 1.7)) * (s.exhausted ? 0.03 : 0.011);
    const bob = Math.abs(Math.cos(this.phase)) * k.move;
    const badSide = s.legHurt === 'L' ? 1 : -1;
    const limpDip = k.limp * k.move * Math.max(0, Math.cos(this.phase + (badSide > 0 ? 0 : Math.PI))) * 0.075;
    const up = 1 - k.prone;

    const y = lerp(lerp(0.845, 0.5, k.crouch), 0.15, k.prone) - bob * lerp(0.03, 0.055, k.sprint) * up - limpDip * up - k.air * 0.02;
    const z = lerp(-0.02 - 0.05 * k.crouch, -0.62, k.prone);
    b.hips.position.set(limpDip * badSide * -0.5, y, z);

    const blade = lerp(-0.42, -0.08, Math.max(k.sprint, k.prone, k.bandage * 0.7));
    const twist = Math.sin(this.phase) * k.move * lerp(0.07, 0.2, k.sprint) * up;
    const slope = k.prone > 0.05 ? this.#slope(s) : 0;
    const lean = lerp(lerp(0.05, 0.2, k.crouch), 0.32, k.sprint) + k.limp * k.move * 0.1;
    b.hips.quaternion.copy(euler(lerp(lean * 0.5, Math.PI / 2 - 0.06 - slope, k.prone), (blade + twist) * up, limpDip * badSide * 1.5 * up))
      .premultiply(_q.setFromAxisAngle(_v.set(0, 0, 1), Math.sin(this.phase) * 0.09 * k.prone * k.move));

    const pitch = clamp(s.pitch, -1.2, 1.2);
    const jolt = this.flinch * this.flinch;
    b.spine.quaternion.copy(euler(lerp(lean * 0.35 - pitch * 0.2 * (1 - k.sprint), -0.2, k.prone) + jolt * 0.2, blade * 0.25 * up, 0));
    b.chest.quaternion.copy(euler(lerp(lean * 0.3 - pitch * 0.32 * (1 - k.sprint), -0.3, k.prone) + breath - jolt * 0.35 - k.bandage * -0.16, (blade * 0.3 - twist * 1.7) * up, jolt * 0.16));
    b.neck.quaternion.identity();
    b.head.quaternion.identity();
    this.rig.root.updateMatrixWorld(true);

    // The head always looks where the player looks, dipping onto the scope when aiming.
    const glance = k.bandage * 0.65;
    const headQ = _q2.copy(_root).multiply(euler(-pitch * (1 - glance) + glance + k.scope * 0.02 - jolt * 0.25, glance * 0.35, -0.17 * k.scope + jolt * 0.2 + 0.035 * Math.sin(this.phase) * k.sprint));
    _q.copy(b.chest.getWorldQuaternion(new THREE.Quaternion())).slerp(headQ, 0.5);
    setWorldQuat(b.neck, _q);
    setWorldQuat(b.head, headQ);
  }

  #slope(s) {
    const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
    const front = this.world.height(s.x + fx * 0.3, s.z + fz * 0.3), back = this.world.height(s.x - fx * 1.2, s.z - fz * 1.2);
    return Math.atan2(front - back, 1.5) * 0.9;
  }

  #legs(s, stride) {
    const { k } = this, b = this.rig.bones;
    for (const [side, x] of [['L', 1], ['R', -1]]) {
      const cycle = this.phase + (x > 0 ? 0 : Math.PI);
      const swing = Math.sin(cycle), reach = Math.cos(cycle);
      const bad = k.limp && s.legHurt === side ? k.limp : 0;
      const step = (stride / 2) * k.move * (1 - bad * 0.55);
      const lift = Math.max(0, swing) * k.move * lerp(lerp(0.1, 0.2, k.sprint), 0.06, k.crouch) * (1 - bad * 0.6);

      const kneel = k.crouch * (1 - k.move);
      _v.set(
        x * lerp(0.105, 0.14, k.crouch) + this.move.x * -reach * step,
        lift,
        lerp(x * 0.1, x * 0.24 + (x > 0 ? 0.03 : -0.09), kneel) + this.move.z * -reach * step - k.air * 0.05,
      );
      if (k.sprint > 0.1) _v.z -= Math.max(0, -swing) * 0.05 * k.sprint;
      const crawl = Math.sin(cycle) * 0.17 * k.move;
      _w.set(x * (0.17 + Math.max(0, crawl) * 0.5), 0.0, -1.33 + crawl);
      _v.lerp(_w, k.prone);

      _v.applyQuaternion(_root).add(this.rig.root.position);
      const ground = this.world.height(_v.x, _v.z);
      _v.y = lerp(Math.max(ground, s.y - 0.5) + lift, s.y + 0.16 + lift * 0.3, k.air) + ANKLE * lerp(1, 0.75, k.prone);
      if (kneel > 0.3 && x < 0) _v.y += 0.05 * kneel;

      _n.set(x * lerp(0.16, 0.75, k.prone), 0, 1).normalize().applyQuaternion(_root);
      if (k.prone > 0.5) _n.y = -0.9;
      solveLimb(b[`thigh${side}`], b[`shin${side}`], LIMB.thigh, LIMB.shin, REST_FRAME.leg, _v, _n);

      const toe = lerp(Math.max(0, swing) * 0.45 * k.move + (x < 0 ? kneel * 0.75 : 0), 1.35, k.prone);
      _w.set(x * 0.13, -Math.sin(toe), Math.cos(toe)).applyQuaternion(_root);
      setWorldQuat(b[`foot${side}`], orient(REST_FRAME.foot, _w, UP, _q));
    }
  }

  // ---------------------------------------------------------------- gun and hands

  #gunAndArms(s, dt) {
    const { k, gun } = this, b = this.rig.bones;
    const aimQ = euler(clamp(s.pitch, -1.3, 1.3), s.yaw, 0);
    const sway = this.time;
    const loose = s.armHurt ? 1 : 0;

    // Carried low and ready.
    const eye = _v.copy(EYE_R).applyMatrix4(b.head.matrixWorld);
    const readyQ = aimQ.clone().multiply(euler(-0.16 - loose * 0.14 + Math.sin(sway * 1.3) * 0.008, 0.2, loose * (0.2 + Math.sin(sway * 9) * 0.035)));
    const ready = _p.set(-0.12, -0.02, 0.31).applyQuaternion(_root).add(_w.setFromMatrixPosition(b.chest.matrixWorld)).clone();
    ready.y += Math.sin(this.phase * 2) * 0.012 * k.move - loose * 0.05;
    ready.addScaledVector(_n.set(0, 0, -1).applyQuaternion(aimQ), 0.02);

    // Eye to glass.
    const aimed = eye.clone().sub(_w.copy(GUN.eye).applyQuaternion(aimQ));
    const pos = ready.lerp(aimed, k.scope);
    const quat = readyQ.slerp(aimQ, k.scope);
    if (loose) quat.multiply(euler(Math.sin(sway * 7.1) * 0.012 * k.scope, Math.sin(sway * 5.3) * 0.014 * k.scope, 0));

    // Lying down: rifle rests just off the snow.
    if (k.prone > 0.01 && k.scope < 0.99) {
      const low = _p.set(-0.05, 0.2, 0.36).applyQuaternion(_root).add(this.rig.root.position);
      pos.lerp(low, k.prone * (1 - k.scope));
      quat.slerp(aimQ, k.prone * (1 - k.scope));
    }

    // Sprinting: gun sideways across the stomach.
    if (k.sprint > 0.01) {
      const across = _root.clone().multiply(euler(0, Math.PI, 0)).multiply(euler(0.34 + Math.sin(this.phase) * 0.05, 1.2 + Math.sin(this.phase) * 0.1, 0));
      const belly = _p.set(-0.13 + Math.sin(this.phase) * 0.025, -0.08 + Math.abs(Math.sin(this.phase)) * 0.025, 0.26).applyQuaternion(_root).add(_w.setFromMatrixPosition(b.chest.matrixWorld));
      pos.lerp(belly, k.sprint);
      quat.slerp(across, k.sprint);
    }

    // Slung on the back while both hands are busy with the bandage.
    if (k.bandage > 0.01) {
      const chestQ = b.chest.getWorldQuaternion(new THREE.Quaternion());
      const sling = _p.set(-0.06, -0.08, -0.21).applyQuaternion(chestQ).add(_w.setFromMatrixPosition(b.chest.matrixWorld));
      pos.lerp(sling, k.bandage);
      quat.slerp(chestQ.multiply(euler(1.25, 0, 0.5)), k.bandage);
    }

    pos.addScaledVector(_n.set(0, 0, 1).applyQuaternion(quat), this.kick * this.kick * 0.07);
    quat.multiply(_q.setFromAxisAngle(_n.set(1, 0, 0), this.kick * this.kick * 0.09));
    const action = gun.cycle(this.boltT);
    const working = this.boltT < 1 ? ramp(this.boltT, 0.06, 0.18) * (1 - ramp(this.boltT, 0.84, 0.97)) : 0;
    quat.multiply(_q.setFromAxisAngle(_n.set(0, 0, 1), working * -0.12 - action.pull * 0.05));

    gun.root.position.copy(pos);
    gun.root.quaternion.copy(quat);
    gun.root.updateMatrixWorld(true);

    this.#holdGun('R', { work: working });
    this.#holdGun('L', {});
    if (k.bandage > 0.02) this.#bandageHands(s);
    else this.cloth.visible = false;
    if (!s.bandage) b.bagFlap.rotation.z = 0;
  }

  // Locks a hand to its grip. work blends the right hand onto the bolt knob.
  #holdGun(side, { work = 0, along = 0 }) {
    const b = this.rig.bones, grip = side === 'R' ? GUN.gripR : GUN.gripL;
    const q = this.gun.root.quaternion, x = side === 'L' ? 1 : -1;
    const wrist = _p.copy(grip.at);
    wrist.z += along;
    const fingers = grip.fingers.clone(), palm = grip.palm.clone();
    if (work > 0) {
      const knob = this.gun.knob(v3(0, 0, 0));
      wrist.lerp(knob.add(_n.set(0.035, -0.055, 0.07)), work);
      fingers.lerp(_n.set(-0.35, 0.62, -0.7), work);
      palm.lerp(_n.set(-0.75, -0.6, -0.25), work);
    }
    wrist.applyMatrix4(this.gun.root.matrixWorld);
    const pole = _w.set(x * 0.55, -1, side === 'R' ? -0.55 : -0.1).applyQuaternion(_root).clone();
    solveLimb(b[`upperArm${side}`], b[`foreArm${side}`], LIMB.upperArm, LIMB.foreArm, REST_FRAME[`arm${side}`], wrist, pole);
    setWorldQuat(b[`hand${side}`], orient(REST_FRAME[`hand${side}`], fingers.applyQuaternion(q), palm.applyQuaternion(q), _q));
    if (side === 'R') curlFingers(b, 'R', lerp(0.78, 0.5, work), 0.55, lerp(0.42, 0.5, work));
    else curlFingers(b, 'L', 0.52, 0.3);
  }

  placeHand(side, at, fingers, palm, curl, pole) {
    const b = this.rig.bones;
    solveLimb(b[`upperArm${side}`], b[`foreArm${side}`], LIMB.upperArm, LIMB.foreArm, REST_FRAME[`arm${side}`], at, pole);
    setWorldQuat(b[`hand${side}`], orient(REST_FRAME[`hand${side}`], fingers, palm, _q));
    curlFingers(b, side, curl);
  }

  // Bag open -> grab cloth -> wind it round the wound -> tug it tight.
  #bandageHands(s) {
    const { k } = this, b = this.rig.bones;
    const t = s.bandage?.t ?? 1, bone = s.bandage?.bone ?? 'chest';
    const side = bone.endsWith('R') ? 'R' : 'L';
    const armWound = /Arm|hand/.test(bone);
    const worker = armWound && side === 'R' ? 'L' : 'R';
    const helper = worker === 'R' ? 'L' : 'R';
    const toWorld = (v) => v.applyQuaternion(_root).add(this.rig.root.position);
    const dir = (x, y, z) => v3(x, y, z).applyQuaternion(_root);
    const lift = b.hips.position.y - 0.845;

    b.bagFlap.rotation.z = ramp(t, 0.12, 0.2) * (1 - ramp(t, 0.36, 0.44)) * 2.1;

    const offer = armWound ? toWorld(v3(side === 'L' ? 0.1 : -0.1, 1.08 + lift, 0.33)) : toWorld(v3(helper === 'L' ? 0.2 : -0.2, 0.98 + lift, 0.2));
    this.placeHand(helper, offer, dir(helper === 'L' ? -0.7 : 0.7, 0.35, 0.5), dir(0, 0.6, -0.8), 0.7, dir(helper === 'L' ? 1 : -1, -0.6, -0.2));

    b[bone].updateWorldMatrix(true, false);
    const wound = _v.setFromMatrixPosition(b[bone].matrixWorld).clone();
    const along = /Arm|hand/.test(bone) ? v3(side === 'L' ? 0.12 : -0.12, 0, 0) : /thigh|shin/.test(bone) ? v3(0, -0.17, 0) : v3(0, 0.03, 0);
    wound.add(along.applyQuaternion(b[bone].getWorldQuaternion(_q2)));
    const spin = clamp((t - 0.46) / 0.4) * Math.PI * 2 * 3.5;
    const radius = /chest|spine|hips/.test(bone) ? 0.2 : 0.13;
    const orbit = wound.clone().add(dir(Math.cos(spin) * radius * 0.8, Math.sin(spin) * radius * 0.7, 0.07 + Math.sin(spin) * radius * 0.4));

    const bag = toWorld(v3(0.2, 0.93 + lift, 0.09));
    const reachBag = ramp(t, 0.04, 0.16) * (1 - ramp(t, 0.36, 0.48));
    const inside = Math.sin(clamp((t - 0.2) / 0.16) * Math.PI) * 0.09;
    const hand = orbit.lerp(bag, reachBag);
    hand.y -= inside * reachBag;
    this.placeHand(worker, hand, dir(worker === 'R' ? 0.55 : -0.55, lerp(0, -0.8, reachBag), 0.45), dir(worker === 'R' ? 0.35 : -0.35, -0.7, -0.4), 0.72, dir(worker === 'R' ? -1 : 1, -0.5, -0.2));

    this.cloth.visible = t > 0.28 && t < 0.9 && k.bandage > 0.4;
    this.cloth.position.copy(v3(worker === 'R' ? -0.09 : 0.09, -0.035, 0).applyMatrix4(b[`hand${worker}`].matrixWorld));
    this.cloth.rotation.set(spin, 0, 1.2);
    this.cloth.scale.setScalar(1 - 0.5 * ramp(t, 0.46, 0.88));
  }

  // ---------------------------------------------------------------- face

  #face(s, dt) {
    this.blink -= dt;
    if (this.blink < -0.13) this.blink = 1.4 + Math.random() * 3.6;
    const shut = this.blink < 0 ? 1 : 0;
    const wince = this.flinch > 0.3 ? 0.8 : 0;
    this.rig.setLids(Math.max(shut, wince, this.k.scope), Math.max(shut * (1 - this.k.scope), wince));
    const drift = Math.sin(this.time * 0.7) * 0.14 + Math.sin(this.time * 1.9) * 0.07;
    this.rig.look(drift * (1 - this.k.scope), Math.sin(this.time * 0.53) * 0.07 - this.k.bandage * 0.35);
  }

  // ---------------------------------------------------------------- lobby

  // Stands on a mark in the lobby and holds a named pose, blending between poses.
  updateLobby(dt, { x, y, z, yaw, pose }) {
    this.time += dt;
    this.boltT = 1;
    const target = LOBBY_POSES[pose](this.time);
    const mix = this.lobby ? damp(7, dt) : 1;
    const l = (this.lobby ??= { hips: v3(...target.hips), turn: 0, lean: 0, tilt: 0, head: [0, 0], scope: 0, feet: { L: v3(...target.feet.L), R: v3(...target.feet.R) }, knee: 0, gunP: null, gunQ: new THREE.Quaternion(), free: 0, along: 0 });
    const b = this.rig.bones, root = this.rig.root;
    root.position.set(x, y, z);
    root.quaternion.copy(euler(0, yaw, 0));
    _root.copy(root.quaternion);
    const go = (key, to) => { l[key] = lerp(l[key], to, mix); };
    l.hips.lerp(_v.set(...target.hips), mix);
    go('turn', target.turn); go('lean', target.lean); go('tilt', target.tilt); go('scope', target.scoped ? 1 : 0);
    go('knee', target.feet.R[3] ? 1 : 0);
    const head = target.head ?? [0, 0];
    l.head = l.head.map((h, i) => lerp(h, head[i], mix));

    const breath = Math.sin(this.time * 1.7) * 0.012;
    b.hips.position.copy(l.hips);
    b.hips.quaternion.copy(euler(l.lean * 0.5, l.turn * 0.6, l.tilt));
    b.spine.quaternion.copy(euler(l.lean * 0.3, l.turn * 0.2, -l.tilt * 0.4));
    b.chest.quaternion.copy(euler(l.lean * 0.3 + breath, l.turn * 0.2, -l.tilt * 0.9));
    b.neck.quaternion.identity();
    root.updateMatrixWorld(true);
    setWorldQuat(b.head, _q2.copy(_root).multiply(euler(-l.head[1] + breath, l.head[0] + Math.sin(this.time * 0.6) * 0.06, -0.17 * l.scope + Math.sin(this.time * 0.8) * 0.025)));

    for (const [side, sx] of [['L', 1], ['R', -1]]) {
      const [fx, fy, fz] = target.feet[side];
      l.feet[side].lerp(_v.set(fx, fy, fz), pose === 'dance' ? 1 : mix);
      _v.copy(l.feet[side]).applyQuaternion(_root).add(root.position);
      _v.y = this.world.height(_v.x, _v.z) + l.feet[side].y + ANKLE;
      solveLimb(b[`thigh${side}`], b[`shin${side}`], LIMB.thigh, LIMB.shin, REST_FRAME.leg, _v, _n.set(sx * 0.22, 0, 1).applyQuaternion(_root));
      const toe = side === 'R' ? l.knee * 0.85 : 0;
      setWorldQuat(b[`foot${side}`], orient(REST_FRAME.foot, _w.set(sx * 0.2, -Math.sin(toe), Math.cos(toe)).applyQuaternion(_root), UP, _q));
    }

    let gunP, gunQ;
    if (target.gun) {
      gunP = target.gun.at.clone();
      gunQ = target.gun.q;
    } else {
      gunQ = euler(0, Math.PI, 0);
      gunP = root.worldToLocal(_v.copy(EYE_R).applyMatrix4(b.head.matrixWorld)).sub(_w.copy(GUN.eye).applyQuaternion(gunQ)).clone();
    }
    l.gunP = l.gunP ? l.gunP.lerp(gunP, mix) : gunP;
    l.gunQ.slerp(gunQ, mix);
    go('free', target.free ? 1 : 0);
    go('along', target.gun?.handR?.along ?? 0);
    this.gun.root.position.copy(l.gunP).applyQuaternion(_root).add(root.position);
    this.gun.root.quaternion.copy(_root).multiply(l.gunQ);
    this.gun.root.updateMatrixWorld(true);
    this.gun.cycle(1);
    this.#holdGun('R', { along: l.along });
    this.#holdGun('L', {});
    if (target.free) {
      const h = target.free.L;
      const at = b.handL.getWorldPosition(v3(0, 0, 0)).lerp(h.at.clone().applyQuaternion(_root).add(root.position), smoothstep(0, 1, l.free));
      this.placeHand('L', at, h.fingers.clone().applyQuaternion(_root), h.palm.clone().applyQuaternion(_root), h.curl, h.pole.clone().applyQuaternion(_root));
    }
    this.cloth.visible = false;
    this.k.scope = l.scope;
    this.#face({}, dt);
  }

  // Your own rifle only casts a shadow while you are alive; the viewmodel draws the real one.
  hideGun(material) {
    this.gun.root.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.material = o.material;
      o.material = material;
    });
  }

  showGun() {
    this.gun.root.traverse((o) => { if (o.userData.material) o.material = o.userData.material; });
  }

  addBandage(bone, p) { this.rig.addBandage(bone, p); }

  dispose() {
    this.rig.dispose();
    this.object.removeFromParent();
  }
}

export function clothRoll() {
  const kit = new MeshKit();
  const ring = (x, r) => ({ at: v3(x, 0, 0), rx: r, rz: r });
  kit.loft([ring(-0.045, 0.034), ring(-0.04, 0.037), ring(0.04, 0.037), ring(0.045, 0.034)], { sides: 8, u: v3(0, 0, 1), v: v3(0, 1, 0), color: PALETTE.cloth });
  kit.box(v3(0, -0.06, 0.033), [0.076, 0.09, 0.006], '#fbf6e9', null, { bevel: 0.2 });
  const mesh = new THREE.Mesh(kit.geometry(false), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  mesh.castShadow = true;
  return mesh;
}
