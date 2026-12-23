// Rocks, logs, hideout shelters, the campfire and little mossy sprigs.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from '../shared/noise.js';
import { propMaterial, lowPoly, color, WIND } from '../engine/materials.js';
import { PALETTE } from '../palette.js';

const UP = new THREE.Vector3(0, 1, 0);

export function paint(geo, hex, jitter = 0.08, rng = Math.random) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  const c = color(hex), n = g.attributes.position.count, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const k = 1 + (rng() - 0.5) * 2 * jitter;
    for (let v = 0; v < 3; v++) out.set([c.r * k, c.g * k, c.b * k], (i + v) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

export class Props {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.rng = makeRng(5150);
    this.solid = [];
    this.stone = propMaterial({ snow: 0.55, strata: 1 });
    this.wood = propMaterial({ snow: 0.4 });
    this.#rocks();
    this.#logs();
    this.#shelters();
    this.#sprigs();
    this.#campfire();
  }

  #rocks() {
    const { world, rng } = this;
    for (let v = 0; v < 4; v++) {
      const base = new THREE.IcosahedronGeometry(1, 1);
      const p = base.attributes.position, seen = new Map();
      for (let i = 0; i < p.count; i++) {
        const key = [p.getX(i), p.getY(i), p.getZ(i)].map((n) => n.toFixed(3)).join();
        if (!seen.has(key)) seen.set(key, 0.86 + rng() * 0.24);
        const k = seen.get(key);
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * (p.getY(i) > 0.7 ? 0.9 : 1), p.getZ(i) * k);
      }
      const geo = paint(base, PALETTE.rock, 0.14, rng);
      const list = world.rocks.filter((r) => r.variant === v);
      const mesh = new THREE.InstancedMesh(geo, this.stone, list.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion();
      list.forEach((r, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(r.x, r.y, r.z), q.setFromAxisAngle(UP, r.rot), new THREE.Vector3(r.sx, r.sy, r.sz))));
      this.#add(mesh);
      this.solid.push(mesh);
    }
  }

  #logs() {
    const parts = this.world.logs.map((l) => logGeometry(new THREE.Vector3(...l.a), new THREE.Vector3(...l.b), l.r, this.rng));
    const mesh = new THREE.Mesh(mergeGeometries(parts), this.wood);
    this.#add(mesh);
    this.solid.push(mesh);
  }

  // Decoration only, always behind the spawn, so nothing here can eat a bullet by surprise.
  #shelters() {
    const wood = [], boughs = [], ice = [];
    for (const s of this.world.hideouts) {
      const frame = new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y - 0.4, s.z), new THREE.Quaternion().setFromAxisAngle(UP, s.yaw), new THREE.Vector3(1, 1, 1));
      const at = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(frame);
      if (s.kind === 'leanto') {
        wood.push(logGeometry(at(-1.7, 1.75, 1.7), at(1.7, 1.8, 1.7), 0.07, this.rng));
        wood.push(logGeometry(at(-1.5, 0, 1.6), at(-1.5, 1.95, 1.75), 0.08, this.rng), logGeometry(at(1.5, 0, 1.6), at(1.5, 1.95, 1.75), 0.08, this.rng));
        for (let i = 0; i < 9; i++) {
          const x = -1.6 + i * 0.4;
          wood.push(logGeometry(at(x, 1.82, 1.6), at(x + (this.rng() - 0.5) * 0.2, -0.1, 3.4), 0.05, this.rng));
        }
        for (let i = 0; i < 7; i++) {
          for (let k = 0; k < 4; k++) {
            const slab = new THREE.BoxGeometry(0.6, 0.09, 0.62);
            slab.rotateX(0.8).rotateY((this.rng() - 0.5) * 0.4).translate(-1.45 + i * 0.48, 1.75 - k * 0.5, 1.85 + k * 0.48).applyMatrix4(frame);
            boughs.push(paint(slab, k % 2 ? PALETTE.needle : PALETTE.moss, 0.2, this.rng));
          }
        }
      }
      if (s.kind === 'den') {
        for (let i = 0; i <= 8; i++) {
          const a = (i / 8) * Math.PI;
          for (const z of [1.5, 2.15]) {
            const block = new THREE.BoxGeometry(0.62, 0.46, 0.7);
            block.rotateZ(a + Math.PI / 2 + (this.rng() - 0.5) * 0.08).translate(Math.cos(a) * 1.5, 0.15 + Math.sin(a) * 1.75, z).applyMatrix4(frame);
            ice.push(paint(block, i % 2 ? '#a9c3dc' : '#c6d8e8', 0.06, this.rng));
          }
        }
      }
    }
    this.#add(new THREE.Mesh(mergeGeometries(wood), this.wood));
    this.#add(new THREE.Mesh(mergeGeometries(boughs), propMaterial({ snow: 0.42 })));
    this.#add(new THREE.Mesh(mergeGeometries(ice), propMaterial({ snow: 0.3 })));
  }

  #sprigs() {
    const { world, rng } = this;
    const blades = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.28 + rng(), h = 0.14 + rng() * 0.16, lean = 0.05 + rng() * 0.09;
      const g = new THREE.BufferGeometry();
      const c = Math.cos(a), s = Math.sin(a), w = 0.017;
      g.setAttribute('position', new THREE.Float32BufferAttribute([
        -s * w + c * 0.02, 0, c * w + s * 0.02, s * w + c * 0.02, 0, -c * w + s * 0.02, c * lean, h, s * lean], 3));
      blades.push(paint(g, i % 3 ? PALETTE.moss : '#a9b85c', 0.2, rng));
    }
    const spots = [];
    for (const t of world.trees) {
      const count = t.kind === 'young' ? 1 : 3;
      for (let i = 0; i < count; i++) {
        const a = rng() * 6.28, d = t.r + 0.12 + rng() * 0.75;
        spots.push([t.x + Math.cos(a) * d, t.z + Math.sin(a) * d]);
      }
    }
    const mat = lowPoly({ side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(mergeGeometries(blades), mat, spots.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    spots.forEach(([x, z], i) => {
      const k = 0.7 + rng() * 0.8;
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, world.height(x, z) - 0.02, z), q.setFromAxisAngle(UP, rng() * 6.28), new THREE.Vector3(k, k, k)));
    });
    this.#add(mesh, false);
  }

  #campfire() {
    const y = this.world.height(0, 0);
    const wood = [], stones = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.28;
      wood.push(logGeometry(new THREE.Vector3(Math.cos(a) * 0.42, y + 0.05, Math.sin(a) * 0.42), new THREE.Vector3(-Math.cos(a) * 0.05, y + 0.42, -Math.sin(a) * 0.05), 0.055, this.rng));
    }
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28;
      const s = new THREE.IcosahedronGeometry(0.13 + this.rng() * 0.05, 0);
      s.scale(1, 0.75, 1).rotateY(this.rng() * 6).translate(Math.cos(a) * 0.62, y + 0.05, Math.sin(a) * 0.62);
      stones.push(paint(s, PALETTE.rockDark, 0.12, this.rng));
    }
    this.#add(new THREE.Mesh(mergeGeometries(wood), lowPoly()));
    this.#add(new THREE.Mesh(mergeGeometries(stones), this.stone));

    this.flames = [['#ff7a1f', 0.21, 0.62], ['#ffb02e', 0.15, 0.46], ['#fff0a8', 0.08, 0.28]].map(([hex, r, h], i) => {
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(r, h, 6).translate(0, h / 2, 0),
        new THREE.MeshBasicMaterial({ color: color(hex).multiplyScalar(1.05 + i * 0.12), transparent: true, opacity: 0.9, fog: false }),
      );
      flame.position.set(0, y + 0.1, 0);
      this.scene.add(flame);
      return flame;
    });
    this.fireLight = new THREE.PointLight('#ff9a4a', 4, 9, 1.8);
    this.fireLight.position.set(0, y + 0.8, 0);
    this.scene.add(this.fireLight);
  }

  update() {
    const t = WIND.value;
    this.flames.forEach((f, i) => {
      const k = 1 + 0.16 * Math.sin(t * (9 + i * 3.1) + i) + 0.1 * Math.sin(t * 17.3 + i * 2);
      f.scale.set(2 - k, k, 2 - k);
      f.rotation.set(0.09 * Math.sin(t * 5 + i), t * (1.3 + i), 0.1 * Math.cos(t * 4.1 + i));
    });
    this.fireLight.intensity = 4 + 0.7 * Math.sin(t * 11) + 0.5 * Math.sin(t * 23.7);
  }

  #add(mesh, shadow = true) {
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }
}

function logGeometry(a, b, r, rng) {
  const dir = b.clone().sub(a), len = dir.length();
  const bark = new THREE.CylinderGeometry(r * 0.94, r, len, 9, Math.max(1, Math.round(len / 0.9)), true);
  const p = bark.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const wob = 1 + 0.06 * Math.sin(i * 12.9);
    p.setX(i, p.getX(i) * wob);
    p.setZ(i, p.getZ(i) * wob);
  }
  const caps = [1, -1].map((s) => {
    const cap = new THREE.CircleGeometry(r * 0.96, 9).rotateX(-s * Math.PI / 2).translate(0, (s * len) / 2, 0);
    return paint(cap, '#b98d5f', 0.05, rng);
  });
  const g = mergeGeometries([paint(bark, PALETTE.bark, 0.16, rng), ...caps]);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
