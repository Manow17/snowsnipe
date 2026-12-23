// Low-poly flames with a flickering light, and slow smoke columns for the battlefield.

import * as THREE from 'three';
import { WIND, color } from '../engine/materials.js';

const FLAMES = [['#ff7a1f', 0.21, 0.62], ['#ffb02e', 0.15, 0.46], ['#fff0a8', 0.08, 0.28]];

export class Fire {
  constructor(scene, { x, y, z, size }) {
    this.flames = FLAMES.map(([hex, r, h], i) => {
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(r, h, 6).translate(0, h / 2, 0),
        new THREE.MeshBasicMaterial({ color: color(hex).multiplyScalar(1.05 + i * 0.12), transparent: true, opacity: 0.9, fog: false }),
      );
      flame.position.set(x, y, z);
      scene.add(flame);
      return flame;
    });
    this.size = size;
    this.seed = x + z;
    this.light = new THREE.PointLight('#ff9a4a', 4, 9 * size, 1.8);
    this.light.position.set(x, y + 0.7 * size, z);
    scene.add(this.light);
  }

  update() {
    const t = WIND.value + this.seed;
    this.flames.forEach((f, i) => {
      const k = 1 + 0.16 * Math.sin(t * (9 + i * 3.1) + i) + 0.1 * Math.sin(t * 17.3 + i * 2);
      f.scale.set(2 - k, k, 2 - k).multiplyScalar(this.size);
      f.rotation.set(0.09 * Math.sin(t * 5 + i), t * (1.3 + i), 0.1 * Math.cos(t * 4.1 + i));
    });
    this.light.intensity = (4 + 0.7 * Math.sin(t * 11) + 0.5 * Math.sin(t * 23.7)) * this.size;
  }
}

const PUFFS = 34, TALL = 32;

export class Smoke {
  constructor(scene, columns, shade) {
    this.columns = columns;
    this.mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1, color: new THREE.Color(...shade).multiplyScalar(0.62) }),
      columns.length * PUFFS,
    );
    this.mesh.frustumCulled = false;
    this.dummy = new THREE.Object3D();
    scene.add(this.mesh);
  }

  update() {
    this.columns.forEach(({ x, y, z, smoke: size }, c) => {
      for (let i = 0; i < PUFFS; i++) {
        const t = (WIND.value * 0.03 + i / PUFFS + c * 0.31) % 1, wild = Math.sin(i * 7.3 + c * 3), broad = (0.8 + t * 3.4) * size;
        this.dummy.position.set(x + t * t * 15 + wild * 0.55 * broad, y + t * TALL * size, z + t * t * 6 + Math.cos(i * 5.1) * 0.55 * broad);
        this.dummy.scale.setScalar(broad * (0.75 + 0.4 * Math.sin(i * 12.9)) * Math.min(1, 0.35 + t * 9) * Math.min(1, (1 - t) * 2.2));
        this.dummy.rotation.set(i, t * 2 + i * 2, 0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(c * PUFFS + i, this.dummy.matrix);
      }
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
