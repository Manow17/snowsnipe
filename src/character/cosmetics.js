// Hats, hair, beards and extras. Each one is a single chunky low-poly object, no strands.

import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { MeshKit, v3 } from './mesh-kit.js';
import { REST } from './skeleton.js';

const HAT = PALETTE.hat, HAIR = PALETTE.hair, BEARD = PALETTE.beard;
const front = (a) => Math.max(0, Math.sin(a));

const HATS = {
  beanie(k) {
    k.loft([
      ring(1.648, 0.142, 0.15), ring(1.655, 0.152, 0.16), ring(1.7, 0.15, 0.158), ring(1.708, 0.138, 0.146),
    ], { sides: 12, color: '#24272f' });
    k.loft([ring(1.69, 0.14, 0.148), ring(1.76, 0.13, 0.138), ring(1.82, 0.096, 0.102), ring(1.85, 0.04, 0.044)], { sides: 12, color: HAT });
    k.add(new THREE.IcosahedronGeometry(0.042, 1), '#2c303a', null, new THREE.Matrix4().setPosition(0, 1.875, -0.008));
  },
  tophat(k) {
    k.loft([ring(1.7, 0.215, 0.22), ring(1.712, 0.222, 0.227), ring(1.722, 0.21, 0.215)], { sides: 14, color: HAT });
    k.loft([ring(1.715, 0.136, 0.142), ring(1.76, 0.134, 0.14)], { sides: 14, color: '#8f2a2f' });
    k.loft([ring(1.755, 0.13, 0.136), ring(1.88, 0.135, 0.141), ring(1.98, 0.148, 0.153), ring(1.99, 0.14, 0.145)], { sides: 14, color: HAT });
  },
  cowboy(k) {
    const curl = (a) => v3(0, 0.055 * Math.cos(a) ** 2 - 0.018 * Math.abs(Math.sin(a)), 0);
    k.loft([
      { ...ring(1.695, 0.24, 0.235), lift: curl }, { ...ring(1.708, 0.248, 0.243), lift: curl }, { ...ring(1.716, 0.235, 0.23), lift: curl },
    ], { sides: 16, color: '#1b1a1d' });
    k.loft([ring(1.7, 0.135, 0.143), ring(1.742, 0.134, 0.142)], { sides: 12, color: PALETTE.bag[2] });
    k.loft([
      ring(1.738, 0.13, 0.14), ring(1.82, 0.12, 0.134),
      { ...ring(1.872, 0.088, 0.115), lift: (a) => v3(0, 0.026 * Math.cos(a) ** 2, 0) }, { ...ring(1.862, 0.03, 0.07) },
    ], { sides: 12, color: HAT });
  },
  ushanka(k) {
    k.loft([ring(1.64, 0.146, 0.152), ring(1.72, 0.152, 0.158), ring(1.8, 0.12, 0.128), ring(1.815, 0.07, 0.075)], { sides: 12, color: '#3a3f49' });
    k.box(v3(0, 1.725, 0.142), [0.22, 0.105, 0.05], HAT, null, { bevel: 0.5, rot: [-0.12, 0, 0] });
    for (const x of [1, -1]) {
      k.box(v3(x * 0.152, 1.565, -0.005), [0.05, 0.2, 0.13], HAT, null, { bevel: 0.5, rot: [0, 0, x * 0.07] });
    }
    k.box(v3(0, 1.62, -0.148), [0.24, 0.15, 0.05], HAT, null, { bevel: 0.5 });
  },
  bucket(k) {
    k.loft([ring(1.655, 0.212, 0.217), ring(1.662, 0.214, 0.219), ring(1.72, 0.146, 0.153)], { sides: 12, color: '#55683d' });
    k.loft([ring(1.712, 0.143, 0.15), ring(1.735, 0.142, 0.149)], { sides: 12, color: '#3e4d2c' });
    k.loft([ring(1.73, 0.142, 0.149), ring(1.822, 0.121, 0.127), ring(1.832, 0.1, 0.105)], { sides: 12, color: '#64794a' });
  },
};

const HAIRS = {
  afro(k) {
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const face = z > 0.25 && y < 0.2 ? 0.56 : 1;
      p.setXYZ(i, x * 0.225, 1.735 + y * 0.19, -0.035 + z * 0.21 * face);
    }
    k.add(g, HAIR);
  },
  flattop(k) {
    k.loft([ring(1.62, 0.134, 0.134, -0.012), ring(1.7, 0.13, 0.132, -0.01), ring(1.83, 0.135, 0.138), ring(1.845, 0.128, 0.13)], { sides: 12, color: HAIR });
  },
  mohawk(k) {
    for (let i = 0; i < 6; i++) {
      const a = -0.5 + i * 0.42;
      k.box(v3(0, 1.665 + Math.cos(a) * 0.145, -0.01 - Math.sin(a) * -0.15 * -1), [0.042, 0.125, 0.075], i % 2 ? '#b8332f' : '#cf4a35', null, { bevel: 0.3, taper: 0.55, rot: [-a, 0, 0] });
    }
  },
  bowl(k) {
    const fringe = (a) => v3(0, front(a) > 0.25 ? 0.075 : 0, 0);
    k.loft([
      { ...ring(1.585, 0.158, 0.158, -0.004), lift: fringe }, ring(1.7, 0.152, 0.158), ring(1.775, 0.118, 0.124), ring(1.81, 0.05, 0.054),
    ], { sides: 14, color: '#7a4a26' });
  },
  bun(k) {
    k.loft([ring(1.645, 0.127, 0.132, -0.016), ring(1.72, 0.116, 0.124, -0.012), ring(1.79, 0.066, 0.072, -0.012)], { sides: 12, color: HAIR });
    k.add(new THREE.IcosahedronGeometry(0.056, 1), HAIR, null, new THREE.Matrix4().setPosition(0, 1.84, -0.045));
  },
};

// Beards wrap the jaw and dip under the mouth so the teeth stay on show.
const chin = (dip) => (a) => v3(0, -dip * front(a) ** 0.7, 0);
const BEARDS = {
  full(k) {
    k.loft([
      { ...ring(1.55, 0.153, 0.142, 0.018), lift: chin(0.145) }, { ...ring(1.47, 0.163, 0.158, 0.028), lift: chin(0.072) },
      ring(1.375, 0.137, 0.142, 0.036), ring(1.335, 0.075, 0.085, 0.045),
    ], { sides: 14, color: BEARD });
    moustache(k, 0.8);
  },
  goatee(k) {
    k.loft([
      { at: v3(0, 1.408, 0.158), rx: 0.04, rz: 0.022 }, { at: v3(0, 1.365, 0.166), rx: 0.034, rz: 0.026 }, { at: v3(0, 1.315, 0.166), rx: 0.01, rz: 0.01 },
    ], { sides: 7, color: BEARD });
  },
  moustache(k) { moustache(k, 1.25); },
  lumberjack(k) {
    k.loft([
      { ...ring(1.56, 0.154, 0.143, 0.018), lift: chin(0.155) }, { ...ring(1.47, 0.17, 0.165, 0.028), lift: chin(0.07) },
      ring(1.365, 0.158, 0.155, 0.045), ring(1.26, 0.122, 0.1, 0.088), ring(1.17, 0.055, 0.045, 0.105),
    ], { sides: 14, color: '#8a4b23' });
    moustache(k, 1.1, '#8a4b23');
  },
};

function moustache(k, size, hex = BEARD) {
  for (const x of [1, -1]) {
    k.loft([
      { at: v3(x * 0.002, 1.495, 0.182), rx: 0.013 * size, rz: 0.016 }, { at: v3(x * 0.035 * size, 1.497, 0.176), rx: 0.017 * size, rz: 0.018 },
      { at: v3(x * 0.07 * size, 1.483, 0.155), rx: 0.011 * size, rz: 0.012 }, { at: v3(x * 0.094 * size, 1.502, 0.137), rx: 0.003, rz: 0.003 },
    ], { sides: 6, u: v3(0, 1, 0), v: v3(0, 0, 1), color: hex });
  }
}

const EXTRAS = {
  shades(k) {
    for (const x of [1, -1]) {
      k.box(v3(x * 0.062, 1.628, 0.157), [0.104, 0.068, 0.02], '#0e1116', null, { bevel: 0.45, rot: [0, x * 0.2, 0] });
      k.box(v3(x * 0.129, 1.645, 0.065), [0.012, 0.016, 0.17], '#0e1116', null, { rot: [0, x * -0.08, 0] });
    }
    k.box(v3(0, 1.643, 0.164), [0.03, 0.014, 0.014], '#0e1116');
  },
  monocle(k) {
    const g = new THREE.TorusGeometry(0.05, 0.0075, 5, 12);
    k.add(g, '#e0b04a', null, new THREE.Matrix4().setPosition(-0.056, 1.617, 0.158));
    k.box(v3(-0.104, 1.55, 0.128), [0.006, 0.14, 0.006], '#e0b04a', null, { rot: [0.25, 0, -0.14] });
  },
};

function scarf(k) {
  const red = '#a93238', cream = PALETTE.cloth;
  k.loft([ring(1.318, 0.1, 0.092, 0.004), ring(1.332, 0.132, 0.122, 0.006), ring(1.385, 0.13, 0.12, 0.012), ring(1.402, 0.1, 0.092, 0.014)], { sides: 11, color: red });
  [red, cream, red, cream, red].forEach((hex, i) => {
    k.box(v3(0.062 + i * 0.004, 1.3 - i * 0.052, 0.142 + (i < 2 ? i * 0.012 : 0.02)), [0.082, 0.056, 0.024], hex, null, { bevel: 0.25, rot: [0, 0, 0.07] });
  });
}

function ring(y, rx, rz, z = 0) {
  return { at: v3(0, y, z - 0.004), rx, rz };
}

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });

function build(make, origin, lift = 0) {
  const kit = new MeshKit();
  make(kit);
  const mesh = new THREE.Mesh(kit.geometry(false).translate(-origin.x, -origin.y + lift, -origin.z), material);
  mesh.castShadow = true;
  return mesh;
}

// Returns the meshes for a look, split by the bone they hang on.
export function buildCosmetics(look) {
  const head = [], chest = [];
  const hatted = look.hat !== 'none';
  // A hat squashes most haircuts flat. An afro refuses.
  if (HAIRS[look.hair] && (!hatted || look.hair === 'afro' || look.hair === 'bowl')) head.push(build(HAIRS[look.hair], REST.head));
  if (HATS[look.hat]) {
    const hat = build(HATS[look.hat], REST.head, look.hair === 'afro' ? 0.115 : 0);
    if (look.hair === 'bowl') hat.scale.set(1.09, 1, 1.09);
    head.push(hat);
  }
  if (BEARDS[look.beard]) head.push(build(BEARDS[look.beard], REST.head));
  if (EXTRAS[look.extra]) head.push(build(EXTRAS[look.extra], REST.head));
  if (look.extra === 'scarf') chest.push(build(scarf, REST.chest));
  return { head, chest };
}
