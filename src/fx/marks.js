// Things that stay behind: bullet craters, bark holes, blood on the snow and footprints.

import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { MeshKit, v3 } from '../character/mesh-kit.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const Z = v3(0, 0, 1);

// Layered irregular polygons. layers: [radius, sides, colour, height, raggedness]
function blot(layers, seed = 0) {
  const kit = new MeshKit();
  for (const [r, sides, hex, h, wild] of layers) {
    const pts = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2, k = r * (1 + wild * Math.sin(i * 2.7 + seed) + wild * 0.7 * Math.cos(i * 4.3 + seed * 2));
      return v3(Math.cos(a) * k, Math.sin(a) * k, h);
    });
    pts.forEach((p, i) => kit.face([v3(0, 0, h + 0.002), p, pts[(i + 1) % sides]], hex, null));
  }
  return kit.geometry(false);
}

function footprint() {
  const kit = new MeshKit();
  const plate = (cy, rx, ry, hex, z) => {
    const pts = Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return v3(Math.cos(a) * rx, cy + Math.sin(a) * ry, z); });
    kit.face(pts, hex, null);
  };
  plate(0.055, 0.066, 0.11, '#e6eef7', 0.001);
  plate(-0.1, 0.056, 0.06, '#e6eef7', 0.001);
  plate(0.055, 0.05, 0.09, '#8fa9c8', 0.004);
  plate(-0.1, 0.042, 0.045, '#8fa9c8', 0.004);
  return kit.geometry(false);
}

class Stamps {
  constructor(scene, geometry, max) {
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), max);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.max = max;
    this.next = 0;
    this.clear();
    scene.add(this.mesh);
  }

  add(p, n, spin, scale) {
    _q.setFromUnitVectors(Z, n).multiply(_q2.setFromAxisAngle(Z, spin));
    this.mesh.setMatrixAt(this.next % this.max, _m.compose(_p.copy(p).addScaledVector(n, 0.012), _q, _s.setScalar(scale)));
    this.next++;
    this.mesh.count = Math.min(this.next, this.max);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() { this.next = 0; this.mesh.count = 0; }
}

export class Marks {
  constructor(scene, world) {
    this.world = world;
    this.snow = new Stamps(scene, blot([[0.13, 10, '#f7fafd', 0.012, 0.16], [0.085, 9, '#9fb4cf', 0.016, 0.14], [0.045, 7, '#4a5a72', 0.02, 0.1]]), 60);
    this.wood = new Stamps(scene, blot([[0.052, 9, '#c79a63', 0.003, 0.3], [0.03, 8, '#8b6338', 0.006, 0.16], [0.017, 6, '#1b120d', 0.009, 0.05]], 2), 60);
    this.rock = new Stamps(scene, blot([[0.055, 9, '#c4ccd6', 0.003, 0.28], [0.022, 6, '#39424f', 0.006, 0.1]], 4), 40);
    this.blood = new Stamps(scene, blot([[0.06, 9, PALETTE.blood[1], 0.002, 0.3], [0.036, 8, PALETTE.blood[0], 0.004, 0.2]], 1), 160);
    this.pool = new Stamps(scene, blot([[0.42, 13, PALETTE.blood[1], 0.004, 0.16], [0.3, 11, PALETTE.blood[0], 0.007, 0.14]], 3), 6);
    this.feet = new Stamps(scene, footprint(), 420);
    this.kinds = { snow: this.snow, tree: this.wood, log: this.wood, rock: this.rock };
  }

  impact(kind, p, n) { this.kinds[kind]?.add(p, n, Math.random() * 6.28, 0.85 + Math.random() * 0.4); }

  // Lays something flat on the snow.
  onSnow(stamps, x, z, spin, scale) {
    const n = v3(...this.world.normal(x, z));
    this[stamps].add(v3(x, this.world.height(x, z), z), n, spin, scale);
  }

  clear() { for (const s of [this.snow, this.wood, this.rock, this.blood, this.pool, this.feet]) s.clear(); }
}
