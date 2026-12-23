// Low-poly effects: solid little shards and puffs, no sprites. One instanced mesh per shape.

import * as THREE from 'three';
import { PALETTE } from '../palette.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color();
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const UP = new THREE.Vector3(0, 1, 0);

export const OWN_LAYER = 1;

const DEBRIS = {
  snow: { chips: ['#ffffff', '#dfe9f5', '#b9cbe0', '#6b5a4a'], dust: ['#f4f8fc', '#dbe6f2'], big: 1.2 },
  dirt: { chips: ['#6b5138', '#4d3827', '#8a7358'], dust: ['#8d7860', '#6f5a45'], big: 1.2 },
  wood: { chips: ['#c59b69', '#a67c4d', '#5d463b'], dust: ['#cbb79c', '#e8edf3'] },
  rock: { chips: [PALETTE.rock, PALETTE.rockDark, '#eef3f8'], dust: ['#aeb8c4'], sparks: true },
  brick: { chips: ['#a4604a', '#7d4637', '#d3c3b2'], dust: ['#c9a894', '#b98f7c'] },
  sand: { chips: ['#d6c08d', '#b79d6b'], dust: ['#dccba0', '#c4ad7c'], big: 1.1 },
  metal: { chips: ['#59636d', '#2e353c'], dust: ['#8f979f'], sparks: true },
};
// Loose stuff underfoot: soft puffs, then hard crumbs.
const UNDERFOOT = {
  snow: [['#f3f7fb', '#dce6f1'], ['#ffffff', '#d5e1ee']],
  dirt: [['#8a745c', '#6f5a45'], ['#6b5138', '#4d3827']],
};

class Pool {
  constructor(scene, geometry, material, size, world) {
    this.world = world;
    this.mesh = new THREE.InstancedMesh(geometry, material, size);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, _c.set('#fff'));
    this.size = size;
    this.live = [];
    scene.add(this.mesh);
  }

  add(p) {
    if (this.live.length >= this.size) this.live.shift();
    this.live.push({ age: 0, spin: rand(-9, 9), rx: rand(0, 6), ry: rand(0, 6), grow: 0, drag: 0.4, gravity: 9, stick: false, ...p });
  }

  update(dt) {
    this.live = this.live.filter((p) => (p.age += dt) < p.life);
    this.live.forEach((p, i) => {
      if (!p.rest) {
        p.vel.y -= p.gravity * dt;
        p.vel.multiplyScalar(Math.exp(-p.drag * dt));
        p.pos.addScaledVector(p.vel, dt);
        p.rx += p.spin * dt;
        p.ry += p.spin * 0.7 * dt;
        if (p.stick && p.pos.y < this.world.height(p.pos.x, p.pos.z) + 0.01) {
          p.pos.y = this.world.height(p.pos.x, p.pos.z) + 0.01;
          p.rest = true;
          p.onRest?.(p);
        }
      }
      const t = p.age / p.life;
      const swell = p.grow ? 1 + p.grow * (1 - (1 - t) ** 3) : 1;
      const k = p.size * swell * Math.min(1, (1 - t) * (p.grow ? 1.7 : 4));
      _m.compose(p.pos, _q.setFromEuler(_e.set(p.rx, p.ry, 0)), _s.setScalar(k));
      this.mesh.setMatrixAt(i, _m);
      this.mesh.setColorAt(i, p.color);
    });
    this.mesh.count = this.live.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

export class Particles {
  constructor(scene, world) {
    this.world = world;
    const flat = (o) => new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.85, ...o });
    this.shards = new Pool(scene, new THREE.TetrahedronGeometry(1, 0), flat(), 500, world);
    this.shards.mesh.castShadow = true;
    this.puffs = new Pool(scene, new THREE.IcosahedronGeometry(1, 1), flat({ transparent: true, opacity: 0.82, depthWrite: false }), 260, world);
    this.sparks = new Pool(scene, new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ fog: false }), 160, world);
    // Your own muzzle smoke lives on a layer the scope camera cannot see, so the glass stays clear.
    this.ownSmoke = new Pool(scene, this.puffs.mesh.geometry, this.puffs.mesh.material, 80, world);
    this.ownSmoke.mesh.layers.set(OWN_LAYER);
    this.stars = [];
    this.scene = scene;
  }

  // Sprays count pieces around a direction.
  spray(pool, { at, dir, count, speed, spread, size, colors, life, ...rest }) {
    for (let i = 0; i < count; i++) {
      const vel = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(spread).add(dir).normalize().multiplyScalar(rand(...speed));
      this[pool].add({
        pos: at.clone().addScaledVector(vel, 0.008), vel, size: rand(...size), life: rand(...life),
        color: new THREE.Color(pick(colors)).multiplyScalar(rand(0.88, 1.08)), ...rest,
      });
    }
  }

  // What flies off when a bullet hits something.
  hit(kind, at, n) {
    const { chips, dust, sparks, big = 1 } = DEBRIS[kind] ?? DEBRIS.wood;
    this.spray('shards', { at, dir: n, count: 20, speed: [1.5, 6 * big], spread: 0.62, size: [0.012, 0.042], colors: chips, life: [0.6, 1.4], stick: true });
    this.spray('puffs', { at, dir: n, count: Math.round(8 * big), speed: [0.4, 2.4 * big], spread: 0.58, size: [0.045, 0.1 * big], colors: dust, life: [0.5, 1.3], grow: 2.4, gravity: 0.6, drag: 2.6 });
    if (sparks) this.spray('sparks', { at, dir: n, count: 14, speed: [4, 11], spread: 0.55, size: [0.006, 0.014], colors: ['#ffd98a', '#ffb347'], life: [0.12, 0.38] });
    if (kind === 'tree') this.#shakeTree(at);
  }

  // Snow shaken loose from the boughs above.
  #shakeTree(at) {
    for (let i = 0; i < 16; i++) {
      this.puffs.add({
        pos: at.clone().add(new THREE.Vector3(rand(-1.4, 1.4), rand(1.6, 3.2), rand(-1.4, 1.4))), vel: new THREE.Vector3(rand(-0.3, 0.3), rand(-1.4, -0.2), rand(-0.3, 0.3)),
        size: rand(0.025, 0.075), life: rand(0.9, 1.7), color: new THREE.Color('#f3f7fb'), gravity: 4.2, drag: 0.8, grow: 0.5,
      });
    }
  }

  blood(at, dir, big, onRest) {
    const back = dir.clone().multiplyScalar(-0.55).add(new THREE.Vector3(0, 0.35, 0)).normalize();
    this.spray('shards', { at, dir, count: big ? 30 : 17, speed: [1.5, 6.5], spread: 0.42, size: [0.011, 0.034], colors: PALETTE.blood, life: [0.8, 1.9], stick: true, onRest });
    this.spray('shards', { at, dir: back, count: big ? 16 : 9, speed: [0.8, 3], spread: 0.6, size: [0.009, 0.026], colors: PALETTE.blood, life: [0.7, 1.5], stick: true, onRest });
    this.spray('puffs', { at, dir, count: 5, speed: [0.4, 1.6], spread: 0.6, size: [0.03, 0.06], colors: [PALETTE.blood[2]], life: [0.2, 0.42], grow: 1.7, gravity: 0, drag: 3 });
  }

  muzzle(at, dir, mine) {
    const star = new THREE.Mesh(flashGeometry, flashMaterial);
    star.position.copy(at);
    star.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    star.rotateZ(rand(0, 6));
    star.userData.age = 0;
    star.layers.set(mine ? OWN_LAYER : 0);
    this.scene.add(star);
    this.stars.push(star);
    this.spray(mine ? 'ownSmoke' : 'puffs', { at, dir, count: 8, speed: [0.8, 4], spread: 0.3, size: [0.022, 0.05], colors: ['#eef2f6', '#d5dce4'], life: [0.35, 0.8], grow: 2.2, gravity: -0.3, drag: 3.4 });
  }

  // The kick a shot raises when you lie or crouch close to the ground.
  groundBlast(at) {
    const [soft] = this.#underfoot(at);
    this.spray('ownSmoke', { at, dir: UP.clone().multiplyScalar(0.55), count: 13, speed: [0.8, 2.6], spread: 1.2, size: [0.05, 0.11], colors: soft, life: [0.5, 1.2], grow: 2.4, gravity: 0.6, drag: 2.8 });
  }

  step(at, strong) {
    const [soft, hard] = this.#underfoot(at);
    this.spray('puffs', { at, dir: UP, count: strong ? 4 : 2, speed: [0.3, strong ? 1.4 : 0.7], spread: 0.9, size: [0.018, 0.04], colors: soft, life: [0.35, 0.8], grow: 1.7, gravity: 1.4, drag: 2.4 });
    if (strong) this.spray('shards', { at, dir: UP, count: 5, speed: [0.8, 2.4], spread: 0.6, size: [0.008, 0.022], colors: hard, life: [0.4, 0.8], stick: true });
  }

  bodyFall(at) {
    const [soft, hard] = this.#underfoot(at);
    this.spray('puffs', { at, dir: UP.clone().multiplyScalar(0.6), count: 24, speed: [0.8, 3.2], spread: 1.3, size: [0.07, 0.17], colors: soft, life: [0.7, 1.6], grow: 2.3, gravity: 0.7, drag: 2.5 });
    this.spray('shards', { at, dir: UP, count: 24, speed: [1, 4], spread: 0.8, size: [0.012, 0.04], colors: hard, life: [0.6, 1.3], stick: true });
  }

  #underfoot({ x, z }) { return UNDERFOOT[this.world.surface(x, z)]; }

  casing(at, dir) {
    this.shards.add({ pos: at.clone(), vel: dir.clone().multiplyScalar(1.7).add(new THREE.Vector3(0, 1.6, 0)), size: 0.014, life: 2.4, color: new THREE.Color('#d8a63c'), stick: true, spin: 22 });
  }

  update(dt) {
    this.shards.update(dt);
    this.puffs.update(dt);
    this.ownSmoke.update(dt);
    this.sparks.update(dt);
    this.stars = this.stars.filter((s) => {
      s.userData.age += dt;
      const t = s.userData.age / 0.07;
      s.scale.setScalar(0.55 + t * 0.75);
      if (t < 1) return true;
      s.removeFromParent();
      return false;
    });
  }
}

const flashMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd257').multiplyScalar(3.4), fog: false, side: THREE.DoubleSide });
const flashGeometry = (() => {
  const g = new THREE.BufferGeometry(), v = [];
  const spike = (a, len, w) => {
    const c = Math.cos(a), s = Math.sin(a);
    v.push(c * len, s * len, 0.07, -s * w, c * w, 0, s * w, -c * w, 0);
  };
  for (let i = 0; i < 7; i++) spike((i / 7) * 6.283, i % 2 ? 0.13 : 0.22, 0.036);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.283, b = ((i + 1) / 5) * 6.283;
    v.push(Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0, Math.cos(b) * 0.05, Math.sin(b) * 0.05, 0, 0, 0, 0.42);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
})();
