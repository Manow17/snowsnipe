// Skeleton layout plus the small set of pose maths everything else uses.
// Character space: feet at y = 0, facing +Z, the character's left is +X.
// Every bone rests with identity rotation, so world rotations are easy to reason about.

import * as THREE from 'three';

export const FINGERS = 4;
const SIDES = [['L', 1], ['R', -1]];

export const LIMB = { upperArm: 0.265, foreArm: 0.245, thigh: 0.385, shin: 0.375 };
export const ANKLE = 0.085;

const LAYOUT = [
  ['hips', null, 0, 0.86, 0],
  ['spine', 'hips', 0, 0.97, 0],
  ['chest', 'spine', 0, 1.13, 0],
  ['neck', 'chest', 0, 1.34, 0],
  ['head', 'neck', 0, 1.42, 0.015],
  ['bagFlap', 'hips', 0.2, 0.885, 0.02],
];
for (const [s, x] of SIDES) {
  const wrist = x * (0.185 + LIMB.upperArm + LIMB.foreArm);
  LAYOUT.push(
    [`upperArm${s}`, 'chest', x * 0.185, 1.285, 0],
    [`foreArm${s}`, `upperArm${s}`, x * (0.185 + LIMB.upperArm), 1.285, 0],
    [`hand${s}`, `foreArm${s}`, wrist, 1.285, 0],
    [`thumb${s}a`, `hand${s}`, wrist + x * 0.022, 1.279, 0.03],
    [`thumb${s}b`, `thumb${s}a`, wrist + x * 0.047, 1.273, 0.058],
    [`thigh${s}`, 'hips', x * 0.095, 0.845, 0],
    [`shin${s}`, `thigh${s}`, x * 0.095, 0.845 - LIMB.thigh, 0],
    [`foot${s}`, `shin${s}`, x * 0.095, ANKLE, 0],
  );
  for (let f = 0; f < FINGERS; f++) {
    const z = 0.0345 - f * 0.0225;
    LAYOUT.push(
      [`finger${s}${f}a`, `hand${s}`, wrist + x * (0.092 - Math.abs(f - 1.3) * 0.0035), 1.285, z],
      [`finger${s}${f}b`, `finger${s}${f}a`, wrist + x * (0.133 - Math.abs(f - 1.3) * 0.005), 1.285, z],
    );
  }
}

export const REST = Object.fromEntries(LAYOUT.map(([name, , x, y, z]) => [name, new THREE.Vector3(x, y, z)]));
export const BONE_INDEX = Object.fromEntries(LAYOUT.map(([name], i) => [name, i]));

export function buildSkeleton() {
  const bones = {};
  const list = LAYOUT.map(([name, parent, x, y, z]) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    if (parent) {
      bone.position.sub(REST[parent]);
      bones[parent].add(bone);
    }
    bones[name] = bone;
    return bone;
  });
  bones.hips.updateMatrixWorld(true);
  return { bones, skeleton: new THREE.Skeleton(list) };
}

// ------------------------------------------------------------------ pose maths

const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Vector3(), _u = new THREE.Vector3();

// Rotation whose X axis is `axis` and whose Y axis leans toward `pole`.
export function frame(axis, pole, out) {
  _x.copy(axis).normalize();
  _y.copy(pole).addScaledVector(_x, -pole.dot(_x));
  if (_y.lengthSq() < 1e-8) _y.set(_x.y, _x.z, _x.x).addScaledVector(_x, -(_x.y * _x.x + _x.z * _x.y + _x.x * _x.z));
  _y.normalize();
  _z.crossVectors(_x, _y);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

const restFrame = (ax, ay, az, px, py, pz) => frame(new THREE.Vector3(ax, ay, az), new THREE.Vector3(px, py, pz), new THREE.Quaternion()).invert();

export const REST_FRAME = {
  armL: restFrame(1, 0, 0, 0, 0, -1), armR: restFrame(-1, 0, 0, 0, 0, -1),
  leg: restFrame(0, -1, 0, 0, 0, 1), trunk: restFrame(0, 1, 0, 0, 0, 1), foot: restFrame(0, 0, 1, 0, 1, 0),
  handL: restFrame(1, 0, 0, 0, -1, 0), handR: restFrame(-1, 0, 0, 0, -1, 0),
};

// World rotation that points a rest axis along `axis` with its rest pole toward `pole`.
export function orient(rest, axis, pole, out) {
  return frame(axis, pole, out).multiply(rest);
}

// Sets a bone's local rotation so that its world rotation becomes `world`.
export function setWorldQuat(bone, world) {
  bone.parent.getWorldQuaternion(_q2);
  bone.quaternion.copy(_q2.invert().multiply(world));
  bone.updateMatrixWorld(true);
}

// Two-bone IK. Puts the end joint on `target`, bending toward `pole` (a world direction).
export function solveLimb(upper, lower, lenA, lenB, rest, target, pole) {
  upper.getWorldPosition(_s);
  _d.copy(target).sub(_s);
  const dist = Math.min(Math.max(_d.length(), Math.abs(lenA - lenB) + 0.01), lenA + lenB - 0.002);
  _d.normalize();
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  const cos = (lenA * lenA + dist * dist - lenB * lenB) / (2 * lenA * dist);
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  _e.copy(_s).addScaledVector(_d, lenA * cos).addScaledVector(_p, lenA * sin);
  setWorldQuat(upper, orient(rest, _u.copy(_e).sub(_s), _p, _q));
  setWorldQuat(lower, orient(rest, _u.copy(_s).addScaledVector(_d, dist).sub(_e), _p, _q));
}

// Fingers: curl 0 = flat, 1 = fist. spread fans them out a little.
export function curlFingers(bones, side, curl, thumb = curl, trigger = curl) {
  const s = side === 'L' ? -1 : 1;
  for (let f = 0; f < FINGERS; f++) {
    const c = f === 0 ? trigger : curl;
    bones[`finger${side}${f}a`].rotation.set(0, s * (f - 1.5) * 0.05 * (1 - c), s * c * 1.45);
    bones[`finger${side}${f}b`].rotation.set(0, 0, s * c * 1.6);
  }
  bones[`thumb${side}a`].rotation.set(thumb * 0.5, s * thumb * 0.5, s * thumb * 0.7);
  bones[`thumb${side}b`].rotation.set(0, s * thumb * 0.8, s * thumb * 0.4);
}
