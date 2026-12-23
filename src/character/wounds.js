// Bullet holes, blood and bandages. All of them lie on the limb they belong to, in bone space.

import * as THREE from 'three';
import { MeshKit, v3 } from '../engine/mesh-kit.js';
import { PALETTE } from '../palette.js';

const bloody = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });

const SKULL = v3(0, 0.15, 0);
// The middle of the limb nearest to a point: along the bone, or the middle of the head.
const core = (bone, p) => (/Arm|hand/.test(bone) ? v3(p.x, 0, 0) : bone === 'head' ? SKULL.clone() : v3(0, p.y, 0));

// A low-poly hole with blood around it, bent round the limb so nothing sticks out.
export function makeWound(bone, p, n, seed) {
  const kit = new MeshKit();
  const ring = (r, z, sides, hex, wild) => {
    const at = (i, k) => {
      const a = (i / sides) * Math.PI * 2, reach = r * k * (1 + wild * Math.sin(i * 2.4 + seed) + wild * 0.6 * Math.cos(i * 4.1 + seed));
      return v3(Math.cos(a) * reach, Math.sin(a) * reach, z);
    };
    for (let i = 0; i < sides; i++) {
      kit.face([v3(0, 0, z), at(i, 0.55), at(i + 1, 0.55)], hex);
      kit.face([at(i, 0.55), at(i, 1), at(i + 1, 1), at(i + 1, 0.55)], hex);
    }
  };
  ring(0.036, 0.001, 11, PALETTE.blood[1], 0.26);
  ring(0.025, 0.002, 9, PALETTE.blood[0], 0.18);
  ring(0.0125, 0.003, 7, '#1a0406', 0.05);
  // Drips run down, thin first and rounder at the end.
  for (const [x, length] of [[-0.013, 0.05], [0.008, 0.078], [0.021, 0.036]]) {
    const widths = [0.0062, 0.0042, 0.004, 0.0058, 0.0028];
    const edge = (i, s) => v3(x + s * widths[i], -0.018 - (i / (widths.length - 1)) * length, 0.0015);
    for (let i = 0; i < widths.length - 1; i++) kit.face([edge(i, -1), edge(i + 1, -1), edge(i + 1, 1), edge(i, 1)], PALETTE.blood[1]);
  }

  const geometry = kit.geometry(), { position } = geometry.attributes;
  const hit = v3(...p), depth = hit.distanceTo(core(bone, hit));
  const turn = new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), v3(...n).normalize());
  for (let i = 0; i < position.count; i++) {
    const q = v3(0, 0, 0).fromBufferAttribute(position, i), height = q.z;
    q.applyQuaternion(turn).add(hit);
    const middle = core(bone, q);
    q.sub(middle).setLength(depth + 0.0025 + height).add(middle);
    position.setXYZ(i, q.x, q.y, q.z);
  }
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, bloody);
}

// How thick each part is (half its width and depth), where a bandage may sit along it, and how far its middle is off the bone.
const LIMBS = {
  upperArm: { size: [0.079, 0.075], range: [0.07, 0.19] }, foreArm: { size: [0.066, 0.063], range: [0.06, 0.17] }, hand: { size: [0.053, 0.026], range: [0.045, 0.06] },
  thigh: { size: [0.087, 0.098], range: [-0.29, -0.2] }, shin: { size: [0.078, 0.086], range: [-0.15, -0.04] }, foot: { size: [0.066, 0.08], range: [0.03, 0.05], off: 0.01 },
  chest: { size: [0.189, 0.164], range: [0, 0.08], off: 0.01 }, spine: { size: [0.183, 0.176], range: [0, 0.1], off: 0.01 }, hips: { size: [0.18, 0.164], range: [-0.02, 0.05], off: 0.02 },
};
const BAND = 0.02;

// Bands of cloth round a limb, centred on the wound at p (bone space).
export function makeWrap(boneName, p) {
  const side = boneName.at(-1), limb = LIMBS[boneName.replace(/[LR]$/, '')];
  if (!limb) return null;
  const arm = /Arm|hand/.test(boneName), axis = arm ? 'x' : 'y', [a, b] = limb.size;
  const along = arm ? v3(1, 0, 0) : v3(0, 1, 0), u = arm ? v3(0, 0, 1) : v3(1, 0, 0), v = arm ? v3(0, 1, 0) : v3(0, 0, 1);
  const kit = new MeshKit();
  for (let i = -1; i <= 1; i++) {
    const tilt = (angle) => along.clone().multiplyScalar(0.006 * Math.sin(angle + i));
    const ring = (d, grow) => ({ at: along.clone().multiplyScalar(i * BAND * 1.6 + d).addScaledVector(v, limb.off ?? 0), rx: a * 1.02 + grow, rz: b * 1.02 + grow, lift: tilt });
    kit.loft([ring(-BAND, -0.004), ring(-BAND * 0.75, 0.005), ring(BAND * 0.75, 0.006), ring(BAND, -0.003)], { sides: 16, u, v, color: i ? PALETTE.cloth : '#fbf6e9' });
  }
  kit.box(v.clone().multiplyScalar(b + 0.009 + (limb.off ?? 0)), [0.024, 0.017, 0.024], '#fbf6e9', 0.4);
  const mesh = new THREE.Mesh(kit.geometry(), cloth);
  const [low, high] = arm && side === 'R' ? limb.range.map((x) => -x).reverse() : limb.range;
  mesh.position[axis] = THREE.MathUtils.clamp(p[arm ? 0 : 1], low, high);
  mesh.castShadow = true;
  return mesh;
}
