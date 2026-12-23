// A dressed, posable character: skeleton + skinned meshes + face + cosmetics + wounds.
// Avatars, ragdolls and the first-person arms are all built on this.

import * as THREE from 'three';
import { model } from '../engine/models.js';
import { v3 } from '../engine/mesh-kit.js';
import { PALETTE } from '../palette.js';
import { dress } from './cosmetics.js';
import { BONE_INDEX, REST, buildSkeleton } from './skeleton.js';
import { makeWound, makeWrap } from './wounds.js';

// His eyes never agreed on a size, a height or a direction.
const EYES = {
  L: { at: v3(0.058, 1.632, 0.1), r: 0.05, stare: [-0.2, 0.34], droop: 0.12 },
  R: { at: v3(-0.055, 1.617, 0.108), r: 0.0415, stare: [0.16, 0.12], droop: 0.42 },
};

const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const wet = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32 });
const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });

// The jacket is modelled in grey. uv.x says which jacket colour goes where: 1 = main, 0.5 = trim.
const paints = new Map();
function paintFor(jacket) {
  if (paints.has(jacket)) return paints.get(jacket);
  const [main, trim] = (PALETTE.jacket[jacket] ?? PALETTE.jacket.mustard).map((hex) => new THREE.Color(hex));
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
  paint.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { jacketMain: { value: main }, jacketTrim: { value: trim } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 jacketMain, jacketTrim;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb *= uv.x > 0.75 ? jacketMain : uv.x > 0.25 ? jacketTrim : vec3(1.0);');
  };
  paint.customProgramCacheKey = () => 'jacket';
  paints.set(jacket, paint);
  return paint;
}

// Blender lists the bones in its own order; this puts the weights on ours.
function skinned(name) {
  const geometry = model(name), { joints } = geometry.userData;
  if (joints) {
    const { skinIndex } = geometry.attributes;
    for (let i = 0; i < skinIndex.array.length; i++) skinIndex.array[i] = BONE_INDEX[joints[skinIndex.array[i]]];
    delete geometry.userData.joints;
  }
  return geometry;
}

function makeEye({ at, r }) {
  const eye = new THREE.Group();
  const [ball, pupil, lid] = [['eye_ball', wet], ['eye_pupil', wet], ['eye_lid', skin]].map(([name, material]) => new THREE.Mesh(model(name), material));
  eye.position.copy(at).sub(REST.head);
  eye.scale.setScalar(r);
  eye.add(ball, pupil, lid);
  return { eye, pupil, lid };
}

export class Rig {
  constructor(look, parts = ['body', 'arms', 'head']) {
    this.root = new THREE.Group();
    const { bones, skeleton } = buildSkeleton();
    this.bones = bones;
    this.skeleton = skeleton;
    this.root.add(bones.hips);
    // Follows the hips, so bodies nobody can see are never drawn.
    this.bounds = new THREE.Sphere(bones.hips.position, 1.5);
    this.meshes = {};
    this.ghosts = new Set();
    for (const part of parts) {
      const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), skin);
      mesh.boundingSphere = this.bounds;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.bind(skeleton, new THREE.Matrix4());
      this.root.add(mesh);
      this.meshes[part] = mesh;
    }
    if (this.meshes.head) {
      this.eyes = { L: makeEye(EYES.L), R: makeEye(EYES.R) };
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
    this.paint = paintFor(look.jacket);
    for (const [part, mesh] of Object.entries(this.meshes)) {
      mesh.geometry = skinned(part === 'head' ? 'head_mesh' : look.soldier ? `soldier_${part}` : part);
      if (!this.ghosts.has(part)) mesh.material = this.paint;
    }
    this.extras.forEach((m) => m.removeFromParent());
    this.extras = [];
    if (!this.meshes.head) return;
    const { head, chest } = dress(look);
    if (head.length) this.bones.head.add(...head);
    if (chest.length) this.bones.chest.add(...chest);
    this.extras = [...head, ...chest];
  }

  // Shadow-only parts let you see your own full shadow without your head in your face.
  setGhost(part, on) {
    this.ghosts[on ? 'add' : 'delete'](part);
    this.meshes[part].material = on ? ghost : this.paint;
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

  addWound(boneName, p, n) {
    if (!this.bones[boneName]) return;
    const mark = makeWound(boneName, p, n, this.marks.length * 1.7 + p[0] * 40);
    mark.userData.bone = boneName;
    this.bones[boneName].add(mark);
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
