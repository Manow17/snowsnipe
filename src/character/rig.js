// A dressed, posable character: skeleton + skinned meshes + face + cosmetics + wounds.
// Avatars, ragdolls and the first-person arms are all built on this.

import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { buildBody, buildEye, EYES } from './body.js';
import { buildCosmetics } from './cosmetics.js';
import { MeshKit, v3 } from './mesh-kit.js';
import { buildSkeleton } from './skeleton.js';

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const flat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });

const cache = new Map();
const bodyFor = (jacket) => {
  if (!cache.has(jacket)) cache.set(jacket, buildBody(jacket));
  return cache.get(jacket);
};

export class Rig {
  constructor(look, parts = ['body', 'arms', 'head']) {
    this.root = new THREE.Group();
    const { bones, skeleton } = buildSkeleton();
    this.bones = bones;
    this.skeleton = skeleton;
    this.root.add(bones.hips);
    this.meshes = {};
    for (const part of parts) {
      const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), material);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.bind(skeleton, new THREE.Matrix4());
      this.root.add(mesh);
      this.meshes[part] = mesh;
    }
    if (this.meshes.head) {
      this.eyes = { L: buildEye(EYES.L), R: buildEye(EYES.R) };
      bones.head.add(this.eyes.L.eye, this.eyes.R.eye);
    }
    this.extras = [];
    this.marks = [];
    this.gaze = [0, 0];
    this.setLook(look);
    this.setLids(0, 0);
  }

  setLook(look) {
    const key = JSON.stringify(look);
    if (key === this.lookKey) return;
    this.lookKey = key;
    const geo = bodyFor(look.jacket);
    for (const [part, mesh] of Object.entries(this.meshes)) mesh.geometry = geo[part];
    for (const m of this.extras) { m.removeFromParent(); m.geometry.dispose(); }
    this.extras = [];
    if (!this.meshes.head) return;
    const { head, chest } = buildCosmetics(look);
    head.forEach((m) => this.bones.head.add(m));
    chest.forEach((m) => this.bones.chest.add(m));
    this.extras = [...head, ...chest];
  }

  // Shadow-only parts let you see your own full shadow without your head in your face.
  setGhost(part, on) {
    this.meshes[part].material = on ? ghost : material;
    if (part !== 'head') return;
    this.eyes.L.eye.visible = this.eyes.R.eye.visible = !on;
    this.extras.forEach((m) => { m.visible = !on; });
  }

  // 0 = the usual dopey look, 1 = shut.
  setLids(left, right) {
    if (!this.eyes) return;
    for (const [side, shut] of [['L', left], ['R', right]]) {
      const open = -1.05 + EYES[side].droop * 1.1;
      this.eyes[side].lid.rotation.x = open + (1.45 - open) * shut;
    }
  }

  // Both eyes try to look the same way. They do not manage it.
  look(x, y) {
    this.gaze = [x, y];
    if (!this.eyes) return;
    for (const side of ['L', 'R']) {
      const [sx, sy] = EYES[side].stare;
      this.eyes[side].pupil.rotation.set(-(sy + y), sx + x, 0);
    }
  }

  // ---------------------------------------------------------------- wounds

  // A low-poly bullet hole with blood around it, stuck to the bone it hit.
  addWound(boneName, p, n, scale = 1) {
    const bone = this.bones[boneName];
    if (!bone) return;
    const seed = this.marks.length * 1.7 + p[0] * 40;
    const kit = new MeshKit();
    const blob = (r, z, sides, hex, wild) => {
      const pts = Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        const k = r * (1 + wild * Math.sin(i * 2.4 + seed) + wild * 0.6 * Math.cos(i * 4.1 + seed));
        return v3(Math.cos(a) * k, Math.sin(a) * k, z);
      });
      const mid = v3(0, 0, z + 0.003);
      pts.forEach((q, i) => kit.face([mid, q, pts[(i + 1) % sides]], hex, null));
    };
    blob(0.036, 0.001, 11, PALETTE.blood[1], 0.26);
    blob(0.025, 0.003, 9, PALETTE.blood[0], 0.18);
    blob(0.0125, 0.0055, 6, '#1a0406', 0.05);
    for (const [x, len] of [[-0.012, 0.055], [0.009, 0.085], [0.02, 0.04]]) {
      kit.box(v3(x, -0.02 - len / 2, 0.002), [0.0075, len, 0.005], PALETTE.blood[0], null, { bevel: 0.3 });
      kit.add(new THREE.IcosahedronGeometry(0.0062, 0), PALETTE.blood[2], null, new THREE.Matrix4().setPosition(x, -0.02 - len, 0.003));
    }
    const mark = new THREE.Mesh(kit.geometry(false), flat);
    const out = v3(...n).normalize();
    mark.quaternion.setFromUnitVectors(v3(0, 0, 1), out);
    mark.position.set(...p).addScaledVector(out, 0.004);
    mark.scale.setScalar(scale);
    mark.userData.bone = boneName;
    bone.add(mark);
    this.marks.push(mark);
  }

  // The finished bandage: a chunky wrap round whichever limb was hit.
  addBandage(boneName, p) {
    const wrap = makeWrap(boneName, p);
    if (!wrap) return;
    this.removeWounds(boneName);
    this.bones[boneName].add(wrap);
    this.marks.push(wrap);
  }

  // Hides wounds that a half-finished wrap already covers.
  coverWounds(boneName, covered) {
    for (const m of this.marks) if (m.userData.bone === boneName) m.visible = !covered;
  }

  removeWounds(boneName) {
    this.marks = this.marks.filter((m) => {
      if (m.userData.bone !== boneName) return true;
      m.removeFromParent();
      m.geometry.dispose();
      return false;
    });
  }

  clearMarks() {
    for (const m of this.marks) { m.removeFromParent(); m.geometry.dispose(); }
    this.marks = [];
  }

  dispose() {
    this.clearMarks();
    this.root.removeFromParent();
    this.skeleton.dispose();
  }
}

const WRAPS = {
  upperArmL: { axis: 'x', range: [0.07, 0.19], r: 0.082 }, upperArmR: { axis: 'x', range: [-0.19, -0.07], r: 0.082 },
  foreArmL: { axis: 'x', range: [0.06, 0.17], r: 0.071 }, foreArmR: { axis: 'x', range: [-0.17, -0.06], r: 0.071 },
  handL: { axis: 'x', range: [0.045, 0.06], r: 0.05, squash: 0.62 }, handR: { axis: 'x', range: [-0.06, -0.045], r: 0.05, squash: 0.62 },
  thighL: { axis: 'y', range: [-0.28, -0.1], r: 0.101 }, thighR: { axis: 'y', range: [-0.28, -0.1], r: 0.101 },
  shinL: { axis: 'y', range: [-0.15, -0.04], r: 0.088 }, shinR: { axis: 'y', range: [-0.15, -0.04], r: 0.088 },
  footL: { axis: 'y', range: [0.03, 0.05], r: 0.088 }, footR: { axis: 'y', range: [0.03, 0.05], r: 0.088 },
  chest: { axis: 'y', range: [0, 0.08], r: 0.21, squash: 0.77 }, spine: { axis: 'y', range: [0, 0.1], r: 0.196, squash: 0.86 },
  hips: { axis: 'y', range: [-0.02, 0.05], r: 0.186, squash: 0.82 },
};

// A cloth ring around a limb, centred on the wound at p (bone space).
export function makeWrap(boneName, p) {
  const limb = WRAPS[boneName];
  if (!limb) return null;
  const kit = new MeshKit();
  const along = limb.axis === 'x' ? v3(1, 0, 0) : v3(0, 1, 0);
  const u = limb.axis === 'x' ? v3(0, 0, 1) : v3(1, 0, 0);
  const v = limb.axis === 'x' ? v3(0, 1, 0) : v3(0, 0, 1);
  const w = 0.021, squash = limb.squash ?? 1;
  for (let i = -1; i <= 1; i++) {
    const tilt = (a) => along.clone().multiplyScalar(0.007 * Math.sin(a + i));
    const ring = (d, k) => ({ at: along.clone().multiplyScalar(i * w * 1.6 + d), rx: limb.r * k, rz: limb.r * k * squash, lift: tilt });
    kit.loft([ring(-w, 0.93), ring(-w * 0.75, 1.02), ring(w * 0.75, 1.03), ring(w, 0.94)], { sides: 10, u, v, color: i ? PALETTE.cloth : '#fbf6e9' });
  }
  kit.box(v.clone().multiplyScalar(limb.r * squash * 1.02), [0.026, 0.02, 0.026], '#fbf6e9', null, { bevel: 0.4 });
  const mesh = new THREE.Mesh(kit.geometry(false), cloth);
  mesh.position[limb.axis] = THREE.MathUtils.clamp(p[limb.axis === 'x' ? 0 : 1], ...limb.range);
  mesh.castShadow = true;
  return mesh;
}
