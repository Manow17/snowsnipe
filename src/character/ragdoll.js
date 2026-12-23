// Verlet ragdoll: joints become weighted points held together by distance constraints,
// tumbling over the real terrain and round the trees. The dropped rifle gets the same treatment.

import * as THREE from 'three';
import { v3 } from '../engine/mesh-kit.js';
import { REST_FRAME, curlFingers, orient, setWorldQuat } from './skeleton.js';

const STEP = 1 / 120;
const GRAVITY = -13;

const POINTS = {
  skull: ['head', [0, 0.22, 0], 0.13], neck: ['neck', [0, 0, 0], 0.09], pelvis: ['hips', [0, 0, 0], 0.13],
  shL: ['upperArmL', [0, 0, 0], 0.075], shR: ['upperArmR', [0, 0, 0], 0.075], elL: ['foreArmL', [0, 0, 0], 0.055], elR: ['foreArmR', [0, 0, 0], 0.055],
  wrL: ['handL', [0.04, 0, 0], 0.04], wrR: ['handR', [-0.04, 0, 0], 0.04],
  hipL: ['thighL', [0, 0, 0], 0.095], hipR: ['thighR', [0, 0, 0], 0.095], knL: ['shinL', [0, 0, 0], 0.075], knR: ['shinR', [0, 0, 0], 0.075],
  anL: ['footL', [0, 0, 0], 0.06], anR: ['footR', [0, 0, 0], 0.06],
};
const RODS = [
  ['skull', 'neck'], ['neck', 'shL'], ['neck', 'shR'], ['shL', 'shR'], ['hipL', 'hipR'], ['pelvis', 'hipL'], ['pelvis', 'hipR'],
  ['neck', 'pelvis'], ['shL', 'hipL'], ['shR', 'hipR'], ['shL', 'hipR'], ['shR', 'hipL'], ['neck', 'hipL'], ['neck', 'hipR'],
  ['shL', 'elL'], ['elL', 'wrL'], ['shR', 'elR'], ['elR', 'wrR'], ['hipL', 'knL'], ['knL', 'anL'], ['hipR', 'knR'], ['knR', 'anR'],
];
// Keeps limbs from folding through the body.
const GAPS = [
  ['skull', 'shL', 0.24], ['skull', 'shR', 0.24], ['skull', 'pelvis', 0.55], ['knL', 'knR', 0.15], ['anL', 'anR', 0.13], ['shL', 'wrL', 0.2], ['shR', 'wrR', 0.2],
  ['hipL', 'anL', 0.34], ['hipR', 'anR', 0.34], ['wrL', 'pelvis', 0.2], ['wrR', 'pelvis', 0.2], ['elL', 'pelvis', 0.22], ['elR', 'pelvis', 0.22], ['knL', 'neck', 0.42], ['knR', 'neck', 0.42],
];
const NEAREST = { head: 'skull', neck: 'skull', chest: 'neck', spine: 'pelvis', hips: 'pelvis' };

const _d = v3(0, 0, 0), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export class Ragdoll {
  constructor(avatar, world, { velocity, dir, bone }) {
    this.avatar = avatar;
    this.world = world;
    this.left = 0;
    this.age = 0;
    this.landed = false;
    const { bones, root } = avatar.rig;
    root.updateMatrixWorld(true);

    this.points = {};
    for (const [name, [b, off, r]] of Object.entries(POINTS)) this.#point(name, v3(...off).applyMatrix4(bones[b].matrixWorld), r, velocity);
    const gun = avatar.gun.root;
    this.#point('butt', v3(0, -0.02, 0.33).applyMatrix4(gun.matrixWorld), 0.05, velocity);
    this.#point('muzzle', v3(0, 0.05, -0.75).applyMatrix4(gun.matrixWorld), 0.03, velocity);
    this.#point('glass', v3(0, 0.16, -0.1).applyMatrix4(gun.matrixWorld), 0.04, velocity);

    this.rods = [...RODS, ['butt', 'muzzle'], ['butt', 'glass'], ['muzzle', 'glass']].map(([a, b]) => ({ a: this.points[a], b: this.points[b], len: this.points[a].p.distanceTo(this.points[b].p) }));
    this.gaps = GAPS.map(([a, b, min]) => ({ a: this.points[a], b: this.points[b], min }));

    // The bullet shoves whatever it hit, and the rest of the body gets dragged along.
    const side = bone?.endsWith('R') ? 'R' : 'L';
    const target = NEAREST[bone] ?? (/Arm|hand|finger|thumb/.test(bone) ? `sh${side}` : /thigh|shin|foot/.test(bone) ? `kn${side}` : 'neck');
    for (const [name, pt] of Object.entries(this.points)) {
      const k = name === target ? 7.5 : /skull|neck|sh/.test(name) ? 3 : /butt|muzzle|glass/.test(name) ? 1.2 : 1.1;
      pt.prev.addScaledVector(v3(...dir), -k * STEP);
      pt.prev.y -= (name === target ? 1.6 : 0.8) * STEP;
    }
    this.points.wrL.prev.y -= 2.4 * STEP;
    this.points.wrR.prev.y -= 2.9 * STEP;

    root.position.set(0, 0, 0);
    root.quaternion.identity();
    avatar.bandage.hide();
    avatar.rig.setLids(0.25, 0.85);
    avatar.rig.look(0.6, 0.5);
  }

  #point(name, p, r, velocity) {
    this.points[name] = { p, prev: p.clone().addScaledVector(velocity, -STEP), r, touching: false };
  }

  update(dt) {
    this.age += dt;
    this.left = Math.min(this.left + dt, 0.1);
    if (this.age < 9) while (this.left >= STEP) { this.#step(); this.left -= STEP; }
    this.#applyToBones();
  }

  #step() {
    for (const pt of Object.values(this.points)) {
      _d.copy(pt.p).sub(pt.prev);
      const drag = pt.touching ? 0.955 : 0.9985;
      pt.prev.copy(pt.p);
      pt.p.addScaledVector(_d, drag);
      pt.p.y += GRAVITY * STEP * STEP;
      pt.touching = false;
    }
    for (let i = 0; i < 9; i++) {
      for (const { a, b, len } of this.rods) pull(a, b, len, 0.5);
      for (const { a, b, min } of this.gaps) if (a.p.distanceToSquared(b.p) < min * min) pull(a, b, min, 0.35);
      for (const pt of Object.values(this.points)) this.#collide(pt);
    }
    if (!this.landed && (this.points.skull.touching || this.points.neck.touching || this.points.pelvis.touching)) {
      this.landed = true;
      this.onLand?.(this.points.pelvis.p);
    }
  }

  #collide(pt) {
    const { world } = this;
    const floor = world.height(pt.p.x, pt.p.z) + pt.r * 0.8;
    if (pt.p.y < floor) {
      pt.p.y = floor;
      pt.touching = true;
      pt.prev.x += (pt.p.x - pt.prev.x) * 0.12;
      pt.prev.z += (pt.p.z - pt.prev.z) * 0.12;
    }
    world.near(pt.p.x, pt.p.z, pt.r, (c) => {
      if (c.type === 'cyl') {
        const dx = pt.p.x - c.x, dz = pt.p.z - c.z, d = Math.hypot(dx, dz), min = c.r + pt.r;
        if (d < min && d > 1e-4) { pt.p.x = c.x + (dx / d) * min; pt.p.z = c.z + (dz / d) * min; }
      } else {
        const top = world.ground(pt.p.x, pt.p.z, pt.p.y + 0.12, 0.2) + pt.r * 0.7;
        if (pt.p.y < top) { pt.p.y = top; pt.touching = true; }
      }
    });
  }

  #applyToBones() {
    const P = (n) => this.points[n].p, b = this.avatar.rig.bones;
    const sub = (a, c) => a.clone().sub(c);
    const up = sub(P('neck'), P('pelvis'));
    const hipFwd = sub(P('hipL'), P('hipR')).cross(up).normalize();
    const chestFwd = sub(P('shL'), P('shR')).cross(up).normalize();

    b.hips.position.copy(P('pelvis'));
    b.hips.updateMatrixWorld(true);
    const hipsQ = orient(REST_FRAME.trunk, up, hipFwd, _q).clone();
    const chestQ = orient(REST_FRAME.trunk, up, chestFwd, _q).clone();
    setWorldQuat(b.hips, hipsQ);
    setWorldQuat(b.spine, _q2.copy(hipsQ).slerp(chestQ, 0.5).clone());
    setWorldQuat(b.chest, chestQ);
    const headQ = orient(REST_FRAME.trunk, sub(P('skull'), P('neck')), chestFwd, _q).clone();
    setWorldQuat(b.neck, chestQ.clone().slerp(headQ, 0.5));
    setWorldQuat(b.head, headQ);

    for (const s of ['L', 'R']) {
      const bend = (a, m, c, fallback) => sub(P(m), P(a).clone().add(P(c)).multiplyScalar(0.5)).multiplyScalar(6).add(fallback);
      const arm = bend(`sh${s}`, `el${s}`, `wr${s}`, chestFwd.clone().multiplyScalar(-0.4));
      setWorldQuat(b[`upperArm${s}`], orient(REST_FRAME[`arm${s}`], sub(P(`el${s}`), P(`sh${s}`)), arm, _q));
      setWorldQuat(b[`foreArm${s}`], orient(REST_FRAME[`arm${s}`], sub(P(`wr${s}`), P(`el${s}`)), arm, _q));
      b[`hand${s}`].quaternion.set(0, 0, 0, 1);
      curlFingers(b, s, 0.28);
      const leg = bend(`hip${s}`, `kn${s}`, `an${s}`, hipFwd.clone().multiplyScalar(0.6));
      setWorldQuat(b[`thigh${s}`], orient(REST_FRAME.leg, sub(P(`kn${s}`), P(`hip${s}`)), leg, _q));
      setWorldQuat(b[`shin${s}`], orient(REST_FRAME.leg, sub(P(`an${s}`), P(`kn${s}`)), leg, _q));
      b[`foot${s}`].quaternion.setFromAxisAngle(_d.set(1, 0, 0), 0.5);
    }

    const gun = this.avatar.gun.root;
    const barrel = sub(P('butt'), P('muzzle')).normalize();
    const lift = sub(P('glass'), P('muzzle'));
    const right = lift.cross(barrel).normalize();
    gun.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, v3(0, 0, 0).crossVectors(barrel, right), barrel));
    gun.position.copy(P('butt')).addScaledVector(barrel, -0.33);
  }

  get center() { return this.points.pelvis.p; }
}

function pull(a, b, len, stiffness) {
  _d.copy(b.p).sub(a.p);
  const d = _d.length() || 1e-5;
  _d.multiplyScalar(((d - len) / d) * stiffness);
  a.p.add(_d);
  b.p.sub(_d);
}
