// The guy: puffer jacket, baggy trousers, chunky boots, satchel, real hands and a daft face.
// Built once per jacket colour as three skinned meshes that share a skeleton.

import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { MeshKit, v3 } from './mesh-kit.js';
import { BONE_INDEX, FINGERS, REST } from './skeleton.js';

const SKIN = PALETTE.skin;
const X = v3(1, 0, 0), Y = v3(0, 1, 0), Z = v3(0, 0, 1);

export function buildBody(jacket) {
  const [main, dark] = PALETTE.jacket[jacket] ?? PALETTE.jacket.mustard;
  return {
    body: torsoAndLegs(main, dark).geometry(),
    arms: arms(main, dark).geometry(),
    head: head().geometry(),
  };
}

const mix = (a, b, t) => (t <= 0 ? { [a]: 1 } : t >= 1 ? { [b]: 1 } : { [a]: 1 - t, [b]: t });

// ------------------------------------------------------------------ torso, legs, bag

function torsoAndLegs(main, dark) {
  const kit = new MeshKit(BONE_INDEX);

  // Quilted jacket: every band pinches in at the seams and puffs out between them.
  const weight = (y) => (y < 0.9 ? mix('hips', 'spine', (y - 0.82) / 0.14) : mix('spine', 'chest', (y - 1.0) / 0.13));
  const widths = [[0.775, 0.168, 0.132], [0.88, 0.166, 0.14], [0.985, 0.17, 0.148], [1.09, 0.176, 0.144], [1.195, 0.186, 0.132], [1.285, 0.176, 0.114]];
  const rings = [{ at: v3(0, 0.765, 0), rx: 0.146, rz: 0.112, w: weight(0.76), box: 0.3, color: dark }];
  for (let i = 0; i < widths.length; i++) {
    const [y, rx, rz] = widths[i];
    const belly = Math.exp(-(((y - 0.97) / 0.13) ** 2)) * 0.02;
    rings.push({ at: v3(0, y, belly), rx: rx * 0.955, rz: rz * 0.955, w: weight(y), box: 0.3 });
    const next = widths[i + 1];
    if (!next) continue;
    const my = (y + next[0]) / 2;
    const puff = { at: v3(0, my, belly * 0.9), rx: (rx + next[1]) / 2 * 1.055, rz: (rz + next[2]) / 2 * 1.075, w: weight(my), box: 0.3 };
    rings.push({ ...puff, at: puff.at.clone().setY(my - 0.026) }, { ...puff, at: puff.at.clone().setY(my + 0.026) });
  }
  rings.push({ at: v3(0, 1.335, 0), rx: 0.105, rz: 0.088, w: { chest: 1 } });
  const front = (a) => (Math.abs(a - Math.PI / 2) < 0.34 ? dark : main);
  kit.loft(rings, { sides: 12, color: front, capStart: true });

  // Woolly collar.
  const collar = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return v3(Math.cos(a) * 0.088, 1.342 + Math.sin(a) * -0.008, Math.sin(a) * 0.078);
  });
  collar.forEach((p, i) => kit.add(new THREE.IcosahedronGeometry(0.036 + (i % 3) * 0.003, 0), PALETTE.cloth, { neck: 1 },
    new THREE.Matrix4().makeRotationY(i).setPosition(p)));

  pocket(kit, -1, dark);
  pocket(kit, 1, dark);

  // Trousers.
  const [pants, pantsDark] = PALETTE.pants;
  kit.loft([
    { at: v3(0, 0.71, 0), rx: 0.11, rz: 0.09, w: { hips: 1 } },
    { at: v3(0, 0.79, 0), rx: 0.152, rz: 0.118, w: { hips: 1 }, box: 0.3 },
    { at: v3(0, 0.86, 0), rx: 0.15, rz: 0.118, w: { hips: 1 }, box: 0.3 },
  ], { sides: 10, color: pants });
  for (const [s, x] of [['L', 1], ['R', -1]]) {
    const cx = x * 0.095, h = 'hips', t = `thigh${s}`, k = `shin${s}`, f = `foot${s}`;
    kit.loft([
      { at: v3(cx * 0.9, 0.86, 0), rx: 0.083, rz: 0.1, w: mix(h, t, 0.4) },
      { at: v3(cx, 0.76, 0), rx: 0.09, rz: 0.1, w: mix(h, t, 0.85) },
      { at: v3(cx, 0.6, 0), rx: 0.08, rz: 0.088, w: { [t]: 1 } },
      { at: v3(cx, 0.52, 0.004), rx: 0.073, rz: 0.08, w: mix(t, k, 0.12) },
      { at: v3(cx, 0.46, 0.008), rx: 0.071, rz: 0.08, w: mix(t, k, 0.5), color: pantsDark },
      { at: v3(cx, 0.4, 0.002), rx: 0.069, rz: 0.074, w: mix(t, k, 0.9) },
      { at: v3(cx, 0.31, 0), rx: 0.072, rz: 0.076, w: { [k]: 1 } },
      { at: v3(cx, 0.24, 0), rx: 0.066, rz: 0.07, w: { [k]: 1 } },
    ], { sides: 8, color: pants });
    kit.box(v3(cx, 0.465, 0.079), [0.082, 0.095, 0.02], pantsDark, mix(t, k, 0.5), { bevel: 0.35 });

    // Boots with a fluffy cuff and a thick sole.
    const [boot, sole] = PALETTE.boots;
    kit.loft([
      { at: v3(cx, 0.262, 0), rx: 0.074, rz: 0.078, w: { [k]: 1 } },
      { at: v3(cx, 0.245, 0), rx: 0.085, rz: 0.089, w: { [k]: 1 } },
      { at: v3(cx, 0.21, 0), rx: 0.083, rz: 0.087, w: { [k]: 1 } },
      { at: v3(cx, 0.2, 0), rx: 0.068, rz: 0.07, w: { [k]: 1 } },
    ], { sides: 8, color: PALETTE.cloth });
    kit.loft([
      { at: v3(cx, 0.225, 0), rx: 0.066, rz: 0.07, w: { [k]: 1 } },
      { at: v3(cx, 0.14, 0.002), rx: 0.061, rz: 0.068, w: mix(k, f, 0.3) },
      { at: v3(cx, 0.08, 0.012), rx: 0.063, rz: 0.08, w: { [f]: 1 } },
      { at: v3(cx, 0.03, 0.016), rx: 0.064, rz: 0.088, w: { [f]: 1 } },
    ], { sides: 8, color: boot });
    kit.loft([
      { at: v3(cx, 0.066, 0.03), rx: 0.05, rz: 0.045, w: { [f]: 1 } },
      { at: v3(cx, 0.066, 0.1), rx: 0.064, rz: 0.042, w: { [f]: 1 } },
      { at: v3(cx, 0.055, 0.165), rx: 0.06, rz: 0.034, w: { [f]: 1 } },
      { at: v3(cx, 0.046, 0.195), rx: 0.038, rz: 0.02, w: { [f]: 1 } },
    ], { sides: 8, u: X, v: Y, color: boot });
    kit.box(v3(cx, 0.014, 0.055), [0.135, 0.03, 0.3], sole, { [f]: 1 }, { bevel: 0.45 });
    kit.box(v3(cx, 0.115, 0.078), [0.052, 0.012, 0.03], PALETTE.bag[2], { [f]: 1 }, { rot: [0.5, 0, 0] });
    kit.box(v3(cx, 0.15, 0.072), [0.052, 0.012, 0.024], PALETTE.bag[2], mix(k, f, 0.4), { rot: [0.3, 0, 0] });
  }
  satchel(kit);
  return kit;
}

function pocket(kit, side, dark) {
  kit.box(v3(side * 0.095, 0.875, 0.143), [0.088, 0.075, 0.03], dark, { hips: 0.6, spine: 0.4 }, { bevel: 0.35, rot: [0, side * 0.28, 0] });
  kit.box(v3(side * 0.096, 0.915, 0.152), [0.096, 0.026, 0.03], dark, { hips: 0.4, spine: 0.6 }, { bevel: 0.35, rot: [0, side * 0.28, 0] });
}

// The bag is shared with the first-person view, where it swings up so you can reach in.
export const BAG_HINGE = v3(0.2, 0.885, 0.02);
export function bagBody(kit, w) {
  const [leather, seam] = PALETTE.bag;
  kit.box(v3(0.222, 0.795, 0.02), [0.078, 0.17, 0.215], leather, w, { bevel: 0.25, taper: 0.93 });
  kit.box(v3(0.222, 0.722, 0.02), [0.084, 0.024, 0.222], seam, w, { bevel: 0.3 });
}
export function bagFlap(kit, w) {
  const [, seam, brass] = PALETTE.bag;
  kit.box(v3(0.229, 0.883, 0.02), [0.086, 0.016, 0.224], seam, w, { bevel: 0.35 });
  kit.box(v3(0.267, 0.838, 0.02), [0.016, 0.1, 0.218], seam, w, { bevel: 0.35 });
  kit.box(v3(0.278, 0.803, 0.02), [0.012, 0.03, 0.034], brass, w, { bevel: 0.3 });
}

function satchel(kit) {
  const [leather, seam] = PALETTE.bag;
  bagBody(kit, { hips: 1 });
  bagFlap(kit, { bagFlap: 1 });

  // Strap runs from the bag over the right shoulder, front and back.
  const path = [
    [0.19, 0.87, 0.075, 'hips'], [0.135, 0.93, 0.156, 'spine'], [0.055, 1.05, 0.176, 'spine'], [-0.035, 1.17, 0.158, 'chest'],
    [-0.095, 1.265, 0.128, 'chest'], [-0.12, 1.335, 0.05, 'chest'], [-0.12, 1.34, -0.03, 'chest'], [-0.09, 1.265, -0.125, 'chest'],
    [-0.03, 1.17, -0.152, 'chest'], [0.055, 1.05, -0.162, 'spine'], [0.135, 0.93, -0.145, 'spine'], [0.19, 0.87, -0.04, 'hips'],
  ];
  const at = (i) => v3(...path[i]);
  const core = v3(0, 1.05, 0);
  for (let i = 0; i < path.length - 1; i++) {
    const p = at(i), q = at(i + 1);
    const along = q.clone().sub(p).normalize();
    const out = p.clone().add(q).multiplyScalar(0.5).sub(core.clone().setY((p.y + q.y) / 2 - (Math.min(p.y, q.y) > 1.3 ? 0.3 : 0))).normalize();
    const side = along.cross(out).normalize().multiplyScalar(0.02);
    const lift = out.multiplyScalar(0.012);
    const weights = [{ [path[i][3]]: 1 }, { [path[i + 1][3]]: 1 }];
    const c = [p.clone().sub(side), p.clone().add(side), q.clone().add(side), q.clone().sub(side)];
    const top = c.map((v) => v.clone().add(lift));
    const ws = [weights[0], weights[0], weights[1], weights[1]];
    kit.face(top, seam, ws);
    kit.face([...top].reverse(), seam, [...ws].reverse());
    kit.face([c[1], c[2], top[2], top[1]], leather, [ws[1], ws[2], ws[2], ws[1]]);
    kit.face([c[3], c[0], top[0], top[3]], leather, [ws[3], ws[0], ws[0], ws[3]]);
  }
}

// ------------------------------------------------------------------ arms and hands

function arms(main, dark) {
  const kit = new MeshKit(BONE_INDEX);
  for (const [s, x] of [['L', 1], ['R', -1]]) {
    const up = `upperArm${s}`, fore = `foreArm${s}`, hand = `hand${s}`;
    const elbow = Math.abs(REST[fore].x), wrist = Math.abs(REST[hand].x), y = 1.285;
    const ring = (d, r, w, color) => ({ at: v3(x * d, y - (d < 0.17 ? 0.012 : 0), 0), rx: r * 1.05, rz: r, w, color });
    const bands = [[0.13, 0.066], [0.215, 0.07], [0.295, 0.066], [0.375, 0.062], [elbow, 0.058], [0.53, 0.058], [0.605, 0.054], [0.665, 0.049]];
    const weigh = (d) => (d < 0.24 ? mix('chest', up, (d - 0.1) / 0.09) : mix(up, fore, (d - elbow + 0.055) / 0.11));
    const rings = [];
    bands.forEach(([d, r], i) => {
      rings.push(ring(d, r * 0.93, weigh(d)));
      const next = bands[i + 1];
      if (next) {
        const m = (d + next[0]) / 2, rm = (r + next[1]) / 2 * 1.1;
        rings.push(ring(m - 0.017, rm, weigh(m - 0.017)), ring(m + 0.017, rm, weigh(m + 0.017)));
      }
    });
    kit.loft(rings, { sides: 9, u: Z, v: Y, color: main });
    kit.loft([
      ring(0.655, 0.042, { [fore]: 1 }), ring(0.66, 0.05, { [fore]: 1 }), ring(wrist - 0.004, 0.047, { [fore]: 0.8, [hand]: 0.2 }), ring(wrist, 0.036, { [fore]: 0.6, [hand]: 0.4 }),
    ], { sides: 9, u: Z, v: Y, color: dark });
    makeHand(kit, s, x, wrist, y);
  }
  return kit;
}

function makeHand(kit, s, x, wrist, y) {
  const hand = `hand${s}`;
  const shade = (a) => (Math.sin(a) < -0.45 ? SKIN.dark : SKIN.base);
  const palm = (d, rz, ry, dz = 0, dy = 0) => ({ at: v3(x * (wrist + d), y + dy, dz), rx: rz, rz: ry, w: { [hand]: 1 }, box: 0.45 });
  kit.loft([
    { ...palm(-0.02, 0.029, 0.023), w: { [`foreArm${s}`]: 0.5, [hand]: 0.5 } },
    palm(0.012, 0.031, 0.022), palm(0.034, 0.04, 0.0235, 0.002), palm(0.07, 0.0475, 0.021, 0.001, 0.001), palm(0.096, 0.045, 0.0165, 0.001, 0.001),
  ], { sides: 10, u: Z, v: Y, color: shade });

  const lengths = [0.079, 0.087, 0.081, 0.064];
  for (let f = 0; f < FINGERS; f++) {
    const a = `finger${s}${f}a`, b = `finger${s}${f}b`;
    const p = REST[a], len = lengths[f], r = f === 3 ? 0.0105 : 0.0122;
    const at = (d) => v3(p.x + x * d, y, p.z);
    const mid = Math.abs(REST[b].x - p.x);
    const knuckle = (d, k, w) => ({ at: at(d), rx: r * k, rz: r * k * 1.04, w });
    kit.loft([
      knuckle(-0.012, 1.0, { [hand]: 1 }), knuckle(0.004, 1.12, mix(hand, a, 0.55)), knuckle(mid * 0.55, 0.98, { [a]: 1 }),
      knuckle(mid, 1.08, mix(a, b, 0.5)), knuckle(mid + (len - mid) * 0.62, 0.94, { [b]: 1 }), knuckle(len, 0.52, { [b]: 1 }),
    ], { sides: 6, u: Z, v: Y, color: shade });
    kit.box(v3(p.x + x * (len - 0.011), y + r * 0.86, p.z), [0.015, 0.004, 0.0135], SKIN.light, { [b]: 1 }, { bevel: 0.3 });
  }

  const ta = REST[`thumb${s}a`], tb = REST[`thumb${s}b`];
  const dir = tb.clone().sub(ta).normalize();
  const side = dir.clone().cross(Y).normalize(), lift = side.clone().cross(dir).normalize();
  const thumb = (d, r, w) => ({ at: ta.clone().addScaledVector(dir, d), rx: r, rz: r * 0.92, w });
  kit.loft([
    thumb(-0.026, 0.017, { [hand]: 1 }), thumb(0.004, 0.0165, mix(hand, `thumb${s}a`, 0.6)), thumb(0.036, 0.0142, mix(`thumb${s}a`, `thumb${s}b`, 0.5)),
    thumb(0.058, 0.0145, { [`thumb${s}b`]: 1 }), thumb(0.076, 0.007, { [`thumb${s}b`]: 1 }),
  ], { sides: 6, u: side, v: lift, color: SKIN.base });
}

// ------------------------------------------------------------------ head and face

function head() {
  const kit = new MeshKit(BONE_INDEX);
  const w = { head: 1 };
  kit.loft([
    { at: v3(0, 1.32, -0.004), rx: 0.06, rz: 0.06, w: { neck: 1 } },
    { at: v3(0, 1.43, 0.004), rx: 0.058, rz: 0.06, w: { neck: 0.3, head: 0.7 } },
  ], { sides: 8, color: SKIN.dark });

  // Pear-shaped: heavy jaw, narrow little forehead. Not a lot going on up there.
  const jaw = (a) => 1 + 0.05 * Math.max(0, Math.sin(a));
  kit.loft([
    { at: v3(0, 1.378, 0.026), rx: 0.074, rz: 0.076, w, color: SKIN.dark },
    { at: v3(0, 1.402, 0.034), rx: 0.122, rz: 0.12, w, shape: jaw },
    { at: v3(0, 1.462, 0.026), rx: 0.15, rz: 0.139, w, shape: jaw },
    { at: v3(0, 1.525, 0.018), rx: 0.146, rz: 0.137, w },
    { at: v3(0, 1.59, 0.012), rx: 0.131, rz: 0.13, w },
    { at: v3(0, 1.655, 0.006), rx: 0.119, rz: 0.125, w },
    { at: v3(0, 1.72, -0.002), rx: 0.105, rz: 0.113, w },
    { at: v3(0, 1.765, -0.006), rx: 0.074, rz: 0.08, w },
    { at: v3(0, 1.785, -0.008), rx: 0.03, rz: 0.034, w },
  ], { sides: 14, color: SKIN.base });

  // Satellite-dish ears.
  for (const x of [1, -1]) {
    const c = v3(x * 0.147, 1.565, -0.006);
    const out = v3(x * 0.55, 0.05, 0.83).normalize(), across = v3(x * 0.83, 0, -0.55).normalize();
    kit.loft([
      { at: c.clone().addScaledVector(out, -0.016), rx: 0.026, rz: 0.036, w },
      { at: c.clone().addScaledVector(across, 0.012), rx: 0.046, rz: 0.056, w },
      { at: c.clone().addScaledVector(across, 0.014).addScaledVector(out, 0.013), rx: 0.042, rz: 0.052, w },
      { at: c.clone().addScaledVector(across, 0.01).addScaledVector(out, 0.004), rx: 0.024, rz: 0.03, w, color: SKIN.dark, cap: SKIN.dark },
    ], { sides: 8, u: across, v: Y, color: SKIN.base });
  }

  // Big droopy nose.
  kit.loft([
    { at: v3(0, 1.612, 0.122), rx: 0.017, rz: 0.012, w },
    { at: v3(0.002, 1.575, 0.152), rx: 0.026, rz: 0.026, w },
    { at: v3(0.004, 1.542, 0.17), rx: 0.036, rz: 0.036, w, color: '#e0917a' },
    { at: v3(0.004, 1.514, 0.168), rx: 0.033, rz: 0.031, w, color: '#e0917a' },
    { at: v3(0.003, 1.502, 0.16), rx: 0.017, rz: 0.017, w, color: '#c9755f' },
  ], { sides: 8, color: SKIN.light });

  mouth(kit, w);

  // Eyebrows: one shocked, one unimpressed.
  kit.box(v3(0.06, 1.7, 0.119), [0.072, 0.018, 0.022], PALETTE.beard, w, { bevel: 0.3, rot: [0, 0.3, 0.24] });
  kit.box(v3(-0.057, 1.664, 0.13), [0.066, 0.018, 0.022], PALETTE.beard, w, { bevel: 0.3, rot: [0, -0.3, 0.16] });
  return kit;
}

function mouth(kit, w) {
  const y = 1.449, z = 0.157;
  kit.loft([
    { at: v3(0, y, z - 0.03), rx: 0.074, rz: 0.029, w }, { at: v3(0, y, z + 0.006), rx: 0.072, rz: 0.027, w, color: '#3a1013', cap: '#3a1013' },
  ], { sides: 10, u: X, v: Y, color: '#3a1013' });
  // Lips follow the opening, a bit lopsided.
  const lip = (sign, hex) => {
    const pts = Array.from({ length: 7 }, (_, i) => {
      const t = i / 6 * 2 - 1;
      return v3(t * 0.08, y + sign * (0.031 * (1 - t * t * 0.8)) + t * 0.006, z + 0.011 - t * t * 0.03);
    });
    kit.loft(pts.map((p, i) => ({ at: p, rx: 0.0095 * (i % 6 ? 1 : 0.5), rz: 0.011 * (i % 6 ? 1 : 0.5), w })), { sides: 6, u: Z, v: Y, color: hex });
  };
  lip(1, '#c4705f');
  lip(-1, '#b8604f');
  // Teeth: two proud buck teeth, a gap, and some strays.
  const tooth = (x, yy, sx, sy, tilt, hex = '#f6efdc') => kit.box(v3(x, yy, z + 0.012 - x * x * 3.2), [sx, sy, 0.015], hex, w, { bevel: 0.22, rot: [0.05, x * 2.4, tilt] });
  tooth(0.0135, y + 0.007, 0.0245, 0.043, 0.05);
  tooth(-0.0135, y + 0.009, 0.0235, 0.038, -0.07);
  tooth(0.039, y + 0.017, 0.018, 0.022, 0.12, '#efe4c6');
  tooth(-0.04, y + 0.016, 0.02, 0.024, -0.03);
  tooth(0.058, y + 0.014, 0.014, 0.016, 0.1);
  tooth(-0.059, y + 0.012, 0.013, 0.018, -0.16, '#e9d9ac');
  tooth(-0.031, y - 0.018, 0.017, 0.019, 0.1);
  tooth(0.028, y - 0.019, 0.019, 0.017, -0.08, '#efe4c6');
  tooth(0.049, y - 0.014, 0.014, 0.016, -0.2);
}

export const EYES = {
  L: { at: v3(0.058, 1.632, 0.1), r: 0.05, stare: [-0.2, 0.34], droop: 0.12 },
  R: { at: v3(-0.055, 1.617, 0.108), r: 0.0415, stare: [0.16, 0.12], droop: 0.42 },
};

// Eyeballs, pupils and lids stay separate so they can look around, blink and wink.
export function buildEye({ at, r }) {
  const eye = new THREE.Group();
  eye.position.copy(at).sub(REST.head);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32 });
  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const mesh = (kit, m) => { const o = new THREE.Mesh(kit.geometry(false), m); o.castShadow = true; return o; };

  const ball = new MeshKit();
  ball.jitter = 0.02;
  ball.add(new THREE.IcosahedronGeometry(r, 2), '#fbfaf5');
  const pupil = new THREE.Group();
  const dot = new MeshKit();
  dot.loft([{ at: v3(0, 0, r * 0.9), rx: r * 0.4 }, { at: v3(0, 0, r * 1.035), rx: r * 0.36 }], { sides: 7, u: X, v: Y, color: '#16161c' });
  dot.box(v3(r * 0.13, r * 0.15, r * 1.04), [r * 0.13, r * 0.13, r * 0.05], '#ffffff');
  pupil.add(mesh(dot, mat));

  // The lid is a skin-coloured half dome that swings down over the eye.
  const lid = new THREE.Group();
  const shell = new MeshKit();
  const dome = new THREE.IcosahedronGeometry(r * 1.1, 2).toNonIndexed(), p = dome.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const tri = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k));
    if ((tri[0].y + tri[1].y + tri[2].y) / 3 > -0.004) shell.face(tri.map((t) => t.setY(Math.max(t.y, 0))), SKIN.base);
  }
  lid.add(mesh(shell, matte));
  eye.add(mesh(ball, mat), pupil, lid);
  return { eye, pupil, lid };
}
