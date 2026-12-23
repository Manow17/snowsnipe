// Hands that really hold things. The palm is placed by hand, then every finger closes until it
// touches the thing it is holding. Worked out once per grip, in that thing's own space.

import * as THREE from 'three';
import { lerp } from '../shared/noise.js';
import { FINGERS, LIMB, REST, REST_FRAME, orient, setWorldQuat, solveLimb } from './skeleton.js';

const LENGTHS = [0.079, 0.087, 0.081, 0.064];
const FLESH = 0.0115, REACH = 0.17, STEP = 0.035;
const Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3();

// at: wrist. fingers: the way they point. palm: the way it faces. thumb: where its two joints point.
// curls: [first joint, second joint] for every finger that should not simply close on `geometry`.
export function makeGrip(side, { at, fingers, palm, thumb, curls = [] }, geometry) {
  const turn = orient(REST_FRAME[`hand${side}`], fingers, palm, new THREE.Quaternion());
  const solid = geometry && nearby(geometry, at);
  return {
    at, turn,
    curls: LENGTHS.map((_, f) => curls[f] ?? close(side, f, at, turn, solid)),
    thumb: thumbTurns(side, turn, thumb),
  };
}

export function mixGrips(a, b, k) {
  if (k <= 0) return a;
  return {
    at: a.at.clone().lerp(b.at, k),
    turn: a.turn.clone().slerp(b.turn, k),
    curls: a.curls.map((c, f) => c.map((x, i) => lerp(x, b.curls[f][i], k))),
    thumb: a.thumb.map((q, i) => q.clone().slerp(b.thumb[i], k)),
  };
}

// Puts a hand on `object` with a grip. pole: which way the elbow points. slack: how far the hand
// may slide back along the object when the arm is too short for the usual spot.
export function hold(bones, side, grip, object, pole, { along = 0, slack = 0 } = {}) {
  const spot = (slide) => _v.copy(grip.at).setZ(grip.at.z + along + slide).applyMatrix4(object.matrixWorld);
  const shoulder = bones[`upperArm${side}`].getWorldPosition(_w), arm = LIMB.upperArm + LIMB.foreArm - 0.012;
  let slide = 0;
  while (slide < slack && spot(slide).distanceTo(shoulder) > arm) slide += 0.006;
  reach(bones, side, spot(slide), _q.setFromRotationMatrix(object.matrixWorld).multiply(grip.turn), pole);
  shapeHand(bones, side, grip);
}

export function reach(bones, side, wrist, turn, pole) {
  const q = turn.clone();
  solveLimb(bones[`upperArm${side}`], bones[`foreArm${side}`], LIMB.upperArm, LIMB.foreArm, REST_FRAME[`arm${side}`], wrist, pole);
  setWorldQuat(bones[`hand${side}`], q);
}

export function shapeHand(bones, side, { curls, thumb }) {
  const s = side === 'L' ? -1 : 1;
  for (let f = 0; f < FINGERS; f++) {
    const [a, b] = curls[f];
    bones[`finger${side}${f}a`].rotation.set(0, s * (f - 1.5) * 0.05 * Math.max(0, 1 - a), s * a);
    bones[`finger${side}${f}b`].rotation.set(0, 0, s * b);
  }
  bones[`thumb${side}a`].quaternion.copy(thumb[0]);
  bones[`thumb${side}b`].quaternion.copy(thumb[1]);
}

// Remembers how both arms are posed, so another pose can melt in or out of it.
const ARMS = ['L', 'R'].flatMap((s) => [`upperArm${s}`, `foreArm${s}`, `hand${s}`, `thumb${s}a`, `thumb${s}b`, ...Array.from({ length: FINGERS }, (_, f) => [`finger${s}${f}a`, `finger${s}${f}b`]).flat()]);

export const armPose = (bones) => ARMS.map((name) => bones[name].quaternion.clone());

export function meltArms(bones, from, k) {
  ARMS.forEach((name, i) => bones[name].quaternion.slerpQuaternions(from[i], _q.copy(bones[name].quaternion), k));
  for (const side of ['L', 'R']) bones[`upperArm${side}`].updateMatrixWorld(true);
}

// ------------------------------------------------------------------ closing a finger

const offset = (to, from) => REST[to].clone().sub(REST[from]);

function close(side, f, at, turn, solid) {
  if (!solid) return [0.75, 0.8];
  const s = side === 'L' ? -1 : 1, hand = `hand${side}`, a = `finger${side}${f}a`, b = `finger${side}${f}b`;
  const root = offset(a, hand), first = offset(b, a), second = _w.set(-s * (LENGTHS[f] - first.length()), 0, 0).clone();
  const place = (v) => v.applyQuaternion(turn).add(at);
  const joint = (ca) => first.clone().applyAxisAngle(Z, s * ca).add(root);
  const along = (ca, k) => place(joint(ca).sub(root).multiplyScalar(k).add(root));
  const beyond = (ca, cb, k) => place(second.clone().multiplyScalar(k).applyAxisAngle(Z, s * (ca + cb)).add(joint(ca)));
  const touches = (...points) => points.some((p) => solid.some((tri) => tri.closestPointToPoint(p, _v).distanceTo(p) < FLESH));

  let ca = -0.25, cb = -0.1;
  while (ca < 1.5 && !touches(along(ca, 0.55), along(ca, 1), beyond(ca, cb, 0.35))) ca += STEP;
  while (cb < 1.7 && !touches(beyond(ca, cb, 0.55), beyond(ca, cb, 0.95))) cb += STEP;
  return [ca, cb];
}

function nearby(geometry, at) {
  const { index, attributes: { position } } = geometry, list = [];
  const count = index ? index.count : position.count;
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i + k) : i + k));
    const tri = new THREE.Triangle(a, b, c);
    if (tri.closestPointToPoint(at, _v).distanceTo(at) < REACH) list.push(tri);
  }
  return list;
}

function thumbTurns(side, turn, [first, second]) {
  const rest = offset(`thumb${side}b`, `thumb${side}a`).normalize(), back = turn.clone().invert();
  const aim = (dir) => new THREE.Quaternion().setFromUnitVectors(rest, dir.clone().normalize().applyQuaternion(back));
  const a = aim(first);
  return [a, a.clone().invert().multiply(aim(second))];
}
