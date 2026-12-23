// Things that stay behind: bullet craters, bark holes, blood on the snow and footprints.

import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { MeshKit, v3 } from '../engine/mesh-kit.js';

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
    pts.forEach((p, i) => kit.face([v3(0, 0, h + 0.002), p, pts[(i + 1) % sides]], hex));
  }
  return kit.geometry();
}

function footprint(edge, sole) {
  const kit = new MeshKit();
  const plate = (cy, rx, ry, hex, z) => {
    const pts = Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return v3(Math.cos(a) * rx, cy + Math.sin(a) * ry, z); });
    kit.face(pts, hex);
  };
  plate(0.055, 0.066, 0.11, edge, 0.001);
  plate(-0.1, 0.056, 0.06, edge, 0.001);
  plate(0.055, 0.05, 0.09, sole, 0.004);
  plate(-0.1, 0.042, 0.045, sole, 0.004);
  return kit.geometry();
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
    const hole = (max, layers, seed) => new Stamps(scene, blot(layers, seed), max);
    const wood = hole(60, [[0.052, 9, '#c79a63', 0.003, 0.3], [0.03, 8, '#8b6338', 0.006, 0.16], [0.017, 6, '#1b120d', 0.009, 0.05]], 2);
    this.holes = {
      snow: hole(60, [[0.13, 10, '#f7fafd', 0.012, 0.16], [0.085, 9, '#9fb4cf', 0.016, 0.14], [0.045, 7, '#4a5a72', 0.02, 0.1]]),
      dirt: hole(60, [[0.13, 10, '#7d6248', 0.012, 0.2], [0.085, 9, '#4e3a29', 0.016, 0.16], [0.045, 7, '#21170f', 0.02, 0.1]]),
      tree: wood, log: wood, wood,
      rock: hole(40, [[0.055, 9, '#c4ccd6', 0.003, 0.28], [0.022, 6, '#39424f', 0.006, 0.1]], 4),
      brick: hole(40, [[0.07, 9, '#c79c86', 0.003, 0.3], [0.03, 7, '#5c3a2f', 0.006, 0.14]], 5),
      sand: hole(40, [[0.045, 8, '#d9c79c', 0.003, 0.25], [0.02, 6, '#4b3d28', 0.006, 0.1]], 6),
      metal: hole(40, [[0.034, 8, '#b9c4cd', 0.003, 0.14], [0.016, 6, '#11151a', 0.006, 0.05]], 7),
    };
    this.ground = {
      blood: hole(160, [[0.06, 9, PALETTE.blood[1], 0.002, 0.3], [0.036, 8, PALETTE.blood[0], 0.004, 0.2]], 1),
      pool: hole(16, [[0.42, 13, PALETTE.blood[1], 0.004, 0.16], [0.3, 11, PALETTE.blood[0], 0.007, 0.14]], 3),
      feet: new Stamps(scene, footprint('#e6eef7', '#8fa9c8'), 420),
      mud: new Stamps(scene, footprint('#6d5540', '#35271b'), 420),
    };
  }

  impact(kind, p, n) { this.holes[kind].add(p, n, Math.random() * 6.28, 0.85 + Math.random() * 0.4); }

  // Lays something flat on the ground: blood, a pool, or a footprint in whatever is there.
  onGround(what, x, z, spin, scale) {
    const { world } = this, up = v3(...world.normal(x, z));
    // On a steep bank it would stick out like a leaf.
    if (up.y < 0.8) return;
    if (what === 'feet' && world.surface(x, z) === 'dirt') what = 'mud';
    this.ground[what].add(v3(x, world.height(x, z), z), up, spin, scale);
  }

  clear() { for (const s of [...Object.values(this.holes), ...Object.values(this.ground)]) s.clear(); }
}
