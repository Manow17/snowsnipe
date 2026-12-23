// Chunky low-poly bullets you can actually see, dragging a yellow trail.

import * as THREE from 'three';
import { BULLET } from '../shared/config.js';
import { PALETTE } from '../palette.js';
import { MeshKit, v3 } from '../character/mesh-kit.js';

const TRAIL = 15, FADE = 0.55;

const bulletGeometry = (() => {
  const kit = new MeshKit();
  const at = (z, r, color) => ({ at: v3(0, 0, z), rx: r, color });
  kit.loft([at(0.05, 0.016, '#b9772c'), at(0.0, 0.017, '#e0a63e'), at(-0.045, 0.012, '#f0c766'), at(-0.075, 0.002, '#f0c766')], { sides: 6, u: v3(1, 0, 0), v: v3(0, 1, 0) });
  return kit.geometry(false);
})();

// A thin square prism that tapers to nothing at the tail (z = 1).
const trailGeometry = new THREE.CylinderGeometry(0.06, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);

export class Bullets {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.live = [];
    this.trails = [];
    this.bulletMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3, emissive: '#ffb020', emissiveIntensity: 0.5 });
  }

  // from: muzzle, where the trail starts. o/d: the true line the bullet flies.
  fire({ o, d, from, mine, onPlayer, onImpact, onNear }) {
    const origin = v3(...o), dir = v3(...d).normalize();
    const wall = this.world.raycast(o, [dir.x, dir.y, dir.z], BULLET.range);
    const mesh = new THREE.Mesh(bulletGeometry, this.bulletMat);
    mesh.scale.setScalar(1.7);
    const trail = new THREE.Mesh(trailGeometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.trail).multiplyScalar(1.9), transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
    this.scene.add(mesh, trail);
    this.live.push({ origin, dir, from: from.clone(), t: 0, end: wall?.t ?? BULLET.range, wall, mesh, trail, mine, onPlayer, onImpact, onNear, passed: false });
  }

  // The visible path bends from the muzzle onto the true line over the first few metres.
  #at(b, t, out) {
    out.copy(b.origin).addScaledVector(b.dir, t);
    const k = Math.max(0, 1 - t / 14);
    return out.addScaledVector(_off.copy(b.from).sub(b.origin).addScaledVector(b.dir, -b.from.clone().sub(b.origin).dot(b.dir)), k * k);
  }

  update(dt, ear) {
    this.live = this.live.filter((b) => {
      const t0 = b.t;
      b.t = Math.min(b.end, b.t + BULLET.speed * dt);
      const struck = b.onPlayer?.(b.origin, b.dir, t0, b.t);
      if (struck) b.t = struck;

      if (!b.mine && !b.passed) {
        const near = _w.copy(ear).sub(b.origin).dot(b.dir);
        if (near >= t0 && near <= b.t) {
          b.passed = true;
          const at = b.origin.clone().addScaledVector(b.dir, near);
          const miss = at.distanceTo(ear);
          if (miss < BULLET.whizRadius) b.onNear?.(at, miss);
        }
      }

      const head = this.#at(b, b.t, _p), tail = this.#at(b, Math.max(0.4, b.t - TRAIL), _t);
      b.mesh.position.copy(head);
      b.mesh.lookAt(_w.copy(head).sub(b.dir));
      this.#stretch(b.trail, head, tail, 0.017);

      const done = struck || b.t >= b.end;
      if (!done) return true;
      b.mesh.removeFromParent();
      this.trails.push({ mesh: b.trail, age: 0, head: head.clone(), tail: this.#at(b, Math.max(0.4, b.t - TRAIL * 2.2), v3(0, 0, 0)) });
      if (!struck && b.wall) b.onImpact(b.wall, b.origin.clone().addScaledVector(b.dir, b.wall.t));
      return false;
    });

    this.trails = this.trails.filter((s) => {
      s.age += dt;
      const k = 1 - s.age / FADE;
      if (k <= 0) { s.mesh.removeFromParent(); s.mesh.material.dispose(); return false; }
      this.#stretch(s.mesh, s.head, s.tail, 0.015 * k);
      s.mesh.material.opacity = 0.75 * k;
      return true;
    });
  }

  #stretch(mesh, head, tail, width) {
    mesh.position.copy(head);
    mesh.lookAt(tail);
    mesh.scale.set(width, width, Math.max(0.01, head.distanceTo(tail)));
  }

  clear() {
    for (const b of this.live) { b.mesh.removeFromParent(); b.trail.removeFromParent(); }
    this.live = [];
  }
}

const _off = v3(0, 0, 0), _p = v3(0, 0, 0), _t = v3(0, 0, 0), _w = v3(0, 0, 0);
