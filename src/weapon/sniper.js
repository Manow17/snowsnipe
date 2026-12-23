// The sniper from the reference picture: moss-green stock, navy metal, pale bolt, blue glass.
// Gun space: muzzle points to -Z, up is +Y, origin sits at the trigger.

import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { MeshKit, v3 } from '../character/mesh-kit.js';

const C = PALETTE.sniper;
const X = v3(1, 0, 0), Y = v3(0, 1, 0);

export const GUN = {
  muzzle: v3(0, 0.058, -0.86),
  // Where the shooter's pupil sits when looking through the glass.
  eye: v3(0, 0.142, 0.19),
  // Wrist position, finger direction and palm normal for each hand.
  gripR: { at: v3(0.03, -0.062, 0.142), fingers: v3(-0.06, 0.1, -1), palm: v3(-1, -0.12, -0.1) },
  gripL: { at: v3(-0.062, -0.042, -0.205), fingers: v3(0.62, 0.02, -0.78), palm: v3(0.12, 1, 0.1) },
};

const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 });
const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
// The scope tube is open at both ends, so its inside has to be drawn too.
const tube = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25, side: THREE.DoubleSide });
const steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.3 });

function part(build, material, jitter = 0.03) {
  const kit = new MeshKit();
  kit.jitter = jitter;
  build(kit);
  const mesh = new THREE.Mesh(kit.geometry(false), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const along = (z, y, rx, ry, extra) => ({ at: v3(0, y, z), rx, rz: ry, ...extra });

// Facets facing up are pale, facing down are deep green, like the picture.
const green = (a) => (Math.sin(a) > 0.55 ? C.stockLight : Math.sin(a) < -0.5 ? C.stockDark : C.stock);
const navy = (a) => (Math.sin(a) > 0.5 ? C.metalLight : Math.sin(a) < -0.4 ? C.metalDark : C.metal);

function stock(k) {
  const o = { sides: 8, u: X, v: Y, color: green };
  k.loft([
    along(0.372, -0.052, 0.021, 0.071, { box: 0.35 }), along(0.355, -0.05, 0.0235, 0.074, { box: 0.35 }), along(0.25, -0.022, 0.0255, 0.056, { box: 0.3 }),
    along(0.15, 0.006, 0.0225, 0.036, { box: 0.2 }), along(0.085, 0.014, 0.024, 0.036, { box: 0.3 }), along(0.03, 0.018, 0.028, 0.035, { box: 0.5 }),
    along(-0.12, 0.022, 0.029, 0.033, { box: 0.5 }), along(-0.15, 0.024, 0.031, 0.036, { box: 0.5 }), along(-0.33, 0.03, 0.028, 0.029, { box: 0.5 }),
    along(-0.43, 0.035, 0.022, 0.021, { box: 0.5 }), along(-0.452, 0.039, 0.015, 0.013, { box: 0.4 }),
  ], o);
  // Pistol grip.
  k.loft([
    { at: v3(0, 0.012, 0.075), rx: 0.021, rz: 0.03 }, { at: v3(0, -0.035, 0.09), rx: 0.0205, rz: 0.0265 },
    { at: v3(0, -0.088, 0.108), rx: 0.022, rz: 0.028 }, { at: v3(0, -0.104, 0.113), rx: 0.018, rz: 0.023 },
  ], { sides: 8, color: (a) => (Math.cos(a) > 0.4 || Math.cos(a) < -0.4 ? C.stock : C.stockDark) });
  // Raised cheek rest.
  k.box(v3(0, 0.03, 0.245), [0.036, 0.022, 0.15], C.stockLight, null, { bevel: 0.45 });
}

function metalwork(k) {
  const o = { sides: 8, u: X, v: Y, color: navy };
  // Recoil pad.
  k.loft([along(0.37, -0.052, 0.0245, 0.076, { box: 0.4 }), along(0.398, -0.053, 0.0245, 0.077, { box: 0.4 }), along(0.405, -0.053, 0.019, 0.07, { box: 0.4 })], { ...o, color: (a) => (Math.cos(a) > 0.5 ? C.metalLight : C.metal), });
  k.box(v3(0, -0.053, 0.406), [0.036, 0.13, 0.004], C.metalDark, null, { bevel: 0.4 });
  // Receiver, barrel, muzzle.
  k.loft([along(0.1, 0.056, 0.014, 0.014), along(0.09, 0.058, 0.0215, 0.0205), along(-0.14, 0.058, 0.0215, 0.0205), along(-0.155, 0.058, 0.019, 0.018)], o);
  k.loft([along(-0.14, 0.058, 0.0185, 0.0185), along(-0.3, 0.058, 0.0155, 0.0155), along(-0.79, 0.058, 0.0128, 0.0128)], o);
  k.loft([along(-0.775, 0.058, 0.0165, 0.0165), along(-0.782, 0.058, 0.0185, 0.0185), along(-0.85, 0.058, 0.0185, 0.0185), along(-0.86, 0.058, 0.0155, 0.0155, { cap: C.black })], o);
  for (const z of [-0.8, -0.822]) k.box(v3(0, 0.058, z), [0.039, 0.013, 0.009], C.black, null);
  // Trigger guard, trigger, magazine.
  const guard = [[0.038, -0.018], [0.036, -0.046], [0.012, -0.058], [-0.022, -0.056], [-0.036, -0.02]];
  for (let i = 0; i < guard.length - 1; i++) {
    const [z0, y0] = guard[i], [z1, y1] = guard[i + 1];
    k.box(v3(0, (y0 + y1) / 2, (z0 + z1) / 2), [0.013, 0.0065, Math.hypot(z1 - z0, y1 - y0) + 0.004], C.metalDark, null, { rot: [Math.atan2(y0 - y1, z1 - z0), 0, 0] });
  }
  k.box(v3(0, -0.033, 0.006), [0.007, 0.03, 0.007], C.metalLight, null, { rot: [0.3, 0, 0] });
  k.box(v3(0, -0.026, -0.085), [0.031, 0.05, 0.075], C.metalDark, null, { bevel: 0.25 });
  k.box(v3(0, -0.053, -0.085), [0.035, 0.012, 0.08], C.metal, null, { bevel: 0.35 });
}

function scope(k) {
  const y = GUN.eye.y, o = { sides: 10, u: X, v: Y, color: navy, capStart: false, capEnd: false };
  const dark = { sides: 10, u: X, v: Y, color: C.black, capStart: false, capEnd: false };
  k.loft([
    along(0.086, y, 0.0265, 0.0265), along(0.09, y, 0.0325, 0.0325), along(0.05, y, 0.0325, 0.0325), along(0.02, y, 0.0205, 0.0205),
    along(-0.15, y, 0.0205, 0.0205), along(-0.215, y, 0.0365, 0.0365), along(-0.285, y, 0.0385, 0.0385), along(-0.292, y, 0.0335, 0.0335),
  ], o);
  k.loft([along(0.086, y, 0.0265, 0.0265), along(0.07, y, 0.0258, 0.0258, { shape: () => 1 })], { ...dark });
  k.loft([along(-0.292, y, 0.0335, 0.0335), along(-0.275, y, 0.032, 0.032)], { ...dark });
  // Turrets.
  k.loft([{ at: v3(0, y + 0.016, -0.065), rx: 0.0175 }, { at: v3(0, y + 0.03, -0.065), rx: 0.0175 }], { sides: 8, color: C.metalDark });
  k.loft([{ at: v3(0, y + 0.03, -0.065), rx: 0.021 }, { at: v3(0, y + 0.052, -0.065), rx: 0.021 }, { at: v3(0, y + 0.055, -0.065), rx: 0.017 }], { sides: 8, color: C.metal });
  k.loft([{ at: v3(0.016, y, -0.065), rx: 0.0165 }, { at: v3(0.042, y, -0.065), rx: 0.0165 }], { sides: 8, u: v3(0, 0, 1), v: Y, color: C.metalDark });
  // Rings and rail.
  for (const z of [0.0, -0.13]) {
    k.loft([along(z + 0.011, y, 0.0255, 0.0255), along(z - 0.011, y, 0.0255, 0.0255)], { ...o, capStart: true, capEnd: true, color: C.metalDark });
    k.box(v3(0, 0.1, z), [0.022, 0.046, 0.022], C.metalDark, null, { bevel: 0.2 });
  }
  k.box(v3(0, 0.081, -0.065), [0.026, 0.011, 0.2], C.metal, null, { bevel: 0.25 });
}

function bolt(k) {
  // Built around the bolt's own axis so it can turn and slide.
  k.loft([along(0.045, 0, 0.0115, 0.0115), along(0.038, 0, 0.0165, 0.0165), along(0.004, 0, 0.0165, 0.0165), along(-0.1, 0, 0.0145, 0.0145)], { sides: 8, u: X, v: Y, color: (a) => (Math.sin(a) > 0 ? C.bolt : C.boltDark) });
  const arm = [v3(0.012, -0.003, 0.02), v3(0.034, -0.01, 0.024), v3(0.058, -0.024, 0.034), v3(0.078, -0.04, 0.046)];
  k.loft(arm.map((at, i) => ({ at, rx: 0.0062 - i * 0.0004, rz: 0.0062 - i * 0.0004 })), { sides: 6, u: v3(0.4, 0.92, 0), v: v3(0, 0, 1), color: C.bolt });
  k.add(new THREE.IcosahedronGeometry(0.0128, 1), C.bolt, null, new THREE.Matrix4().setPosition(0.086, -0.046, 0.051));
}

function lens(radius, z, facing) {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 48),
    new THREE.ShaderMaterial({
      uniforms: { glow: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv - 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`varying vec2 vUv;
        void main() {
          float r = length(vUv) * 2.0;
          vec3 c = mix(vec3(0.05, 0.32, 0.52), vec3(0.008, 0.05, 0.1), smoothstep(0.1, 1.0, r));
          c += vec3(0.35, 0.6, 0.75) * smoothstep(0.34, 0.3, length(vUv - vec2(-0.16, 0.18)) * 2.0) * 0.5;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  mesh.position.set(0, GUN.eye.y, z);
  if (facing < 0) mesh.rotation.y = Math.PI;
  return mesh;
}

export class Sniper {
  constructor() {
    this.root = new THREE.Group();
    this.bolt = new THREE.Group();
    this.bolt.position.set(0, 0.066, 0.052);
    this.bolt.add(part(bolt, steel, 0.02));
    this.ocular = lens(0.0262, 0.08, 1);
    this.objective = lens(0.0325, -0.278, -1);
    this.root.add(part(stock, matte), part(metalwork, metal), part(scope, tube), this.bolt, this.ocular, this.objective);
    this.cycle(1);
  }

  // t runs 0..1 over one bolt action: lift, pull, push, lock.
  cycle(t) {
    const lift = ramp(t, 0.18, 0.3) * (1 - ramp(t, 0.72, 0.84));
    const pull = ramp(t, 0.32, 0.46) * (1 - ramp(t, 0.54, 0.7));
    this.bolt.rotation.z = lift * 1.05;
    this.bolt.position.z = 0.052 + pull * 0.075;
    return { lift, pull };
  }

  // Knob position in gun space, so a hand can follow it.
  knob(out) {
    return out.set(0.086, -0.046, 0.051).applyQuaternion(this.bolt.quaternion).add(this.bolt.position);
  }
}

export const ramp = (t, a, b) => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
