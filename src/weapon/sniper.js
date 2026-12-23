// The sniper from the reference picture (moss-green stock, navy metal, pale bolt, blue glass) and the
// old wooden rifle the soldiers carry. Gun space: muzzle points to -Z, up is +Y, origin at the trigger.

import * as THREE from 'three';
import { hold, makeGrip, mixGrips } from '../character/hands.js';
import { v3 } from '../engine/mesh-kit.js';
import { model } from '../engine/models.js';

export const GUN = {
  muzzle: v3(0, 0.058, -0.86),
  // Where the shooter's pupil sits when looking through the glass.
  eye: v3(0, 0.142, 0.19),
};

// Right hand round the pistol grip with a finger on the trigger, left hand under the fore-end,
// and the right hand again when it works the bolt (that one in the bolt's own space).
const HOLDS = {
  R: { at: v3(0.04, -0.06, 0.16), fingers: v3(-0.05, -0.1, -1), palm: v3(-1, 0, 0.04), thumb: [v3(-0.28, 0.45, -0.85), v3(-0.1, 0.12, -1)], curls: [[0.28, 0.62]] },
  L: { at: v3(-0.052, -0.037, -0.2), fingers: v3(0.82, 0.16, -0.52), palm: v3(-0.16, 1, 0), thumb: [v3(-0.05, 0.8, -0.6), v3(0.12, 0.62, -0.78)] },
  bolt: { at: v3(0.118, -0.108, 0.115), fingers: v3(-0.28, 0.62, -0.73), palm: v3(-0.8, -0.55, -0.16), thumb: [v3(-0.5, 0.75, -0.3), v3(-0.75, 0.4, -0.5)], curls: [[0.55, 0.9], [0.65, 0.95], [0.8, 1], [0.9, 1.1]] },
};
// Fingers close until they touch the stock, so every kind of gun gets its own grips.
const grips = new Map();
function gripsFor(name) {
  if (!grips.has(name)) {
    const geometry = model(name);
    grips.set(name, { R: makeGrip('R', HOLDS.R, geometry), L: makeGrip('L', HOLDS.L, geometry), bolt: makeGrip('R', HOLDS.bolt) });
  }
  return grips.get(name);
}

const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 });
const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
// The scope tube is open at both ends, so its inside has to be drawn too.
const tube = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25, side: THREE.DoubleSide });
const steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.3 });

function part(name, material) {
  const mesh = new THREE.Mesh(model(name), material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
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
  constructor({ soldier = false } = {}) {
    this.root = new THREE.Group();
    this.bolt = new THREE.Group();
    this.bolt.position.set(0, 0.066, 0.052);
    this.root.add(this.bolt);
    this.grips = gripsFor(soldier ? 'rifle' : 'stock');
    if (soldier) this.root.add(part('rifle', matte));
    else {
      this.bolt.add(part('bolt', steel));
      this.ocular = lens(0.0262, 0.08, 1);
      this.objective = lens(0.0325, -0.278, -1);
      this.root.add(part('stock', matte), part('metal', metal), part('scope', tube), this.ocular, this.objective);
    }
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

  // Puts a hand where it belongs. work: 0 = right hand on the grip, 1 = on the bolt.
  holdWith(bones, side, pole, { work = 0, along = 0 } = {}) {
    let grip = this.grips[side];
    if (side === 'R' && work > 0) {
      const { bolt } = this.grips, { at, turn } = bolt, { quaternion, position } = this.bolt;
      grip = mixGrips(grip, { ...bolt, at: at.clone().applyQuaternion(quaternion).add(position), turn: quaternion.clone().multiply(turn) }, work);
    }
    hold(bones, side, grip, this.root, pole, { along, slack: side === 'L' ? 0.07 : 0 });
  }
}

export const ramp = (t, a, b) => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
