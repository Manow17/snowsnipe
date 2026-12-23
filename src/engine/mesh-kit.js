// Builds the few small flat-shaded shapes that cannot come from Blender, because the game
// shapes them on the spot: wounds, bandages, footprints and bullets.

import * as THREE from 'three';

export const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

const JITTER = 0.045;
const _a = v3(0, 0, 0), _b = v3(0, 0, 0), _c = v3(0, 0, 0);

export class MeshKit {
  constructor() {
    this.pos = []; this.nor = []; this.col = [];
    this.count = 0;
  }

  // A flat face. Every one gets its own tiny shade of the colour.
  face(points, hex) {
    const c = new THREE.Color(hex);
    this.count++;
    const k = 1 + (((this.count * 7919) % 100) / 100 - 0.5) * 2 * JITTER;
    for (let i = 1; i < points.length - 1; i++) {
      const tri = [points[0], points[i], points[i + 1]];
      const n = _b.copy(tri[1]).sub(tri[0]).cross(_c.copy(tri[2]).sub(tri[0]));
      if (n.lengthSq() < 1e-14) continue;
      n.normalize();
      for (const p of tri) {
        this.pos.push(p.x, p.y, p.z);
        this.nor.push(n.x, n.y, n.z);
        this.col.push(c.r * k, c.g * k, c.b * k);
      }
    }
  }

  // Joins rings of points into a closed shape.
  // rings: [{ at, rx, rz, color, lift(angle) }], u and v: the two directions every ring lies in.
  loft(rings, { sides, u, v, color }) {
    const loops = rings.map((r) => Array.from({ length: sides }, (_, i) => {
      const a = ((i + 0.5) / sides) * Math.PI * 2, at = r.at.clone();
      if (r.lift) at.add(r.lift(a));
      return at.addScaledVector(u, Math.cos(a) * r.rx).addScaledVector(v, Math.sin(a) * (r.rz ?? r.rx));
    }));
    for (let k = 0; k < rings.length - 1; k++) {
      const middle = rings[k].at.clone().lerp(rings[k + 1].at, 0.5);
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.#faceAway([loops[k][i], loops[k + 1][i], loops[k + 1][j], loops[k][j]], middle, rings[k].color ?? color);
      }
    }
    this.#faceAway(loops[0], rings[1].at, rings[0].color ?? color);
    this.#faceAway(loops.at(-1), rings.at(-2).at, rings.at(-1).color ?? color);
  }

  // A box with bevelled corners.
  box(center, [sx, sy, sz], hex, bevel = 0.18) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, b = Math.min(hx, hy, hz) * bevel * 2;
    const ring = (y, inset) => {
      const X = hx - inset, Z = hz - inset;
      return [[X, Z - b], [X - b, Z], [-X + b, Z], [-X, Z - b], [-X, -Z + b], [-X + b, -Z], [X - b, -Z], [X, -Z + b]].map(([x, z]) => v3(x, y, z).add(center));
    };
    const levels = [ring(-hy, b * 0.7), ring(-hy + b, 0), ring(hy - b, 0), ring(hy, b * 0.7)];
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        this.#faceAway([levels[k][i], levels[k][j], levels[k + 1][j], levels[k + 1][i]], center, hex);
      }
    }
    this.#faceAway(levels[0], center, hex);
    this.#faceAway(levels[3], center, hex);
  }

  // Turns a face so that it points away from the given inside point.
  #faceAway(points, inside, hex) {
    const mid = points.reduce((sum, p) => sum.add(p), v3(0, 0, 0)).divideScalar(points.length);
    const n = v3(0, 0, 0);
    points.forEach((p, i) => n.add(_a.copy(p).sub(mid).cross(_b.copy(points[(i + 1) % points.length]).sub(mid))));
    this.face(n.dot(mid.sub(inside)) < 0 ? [...points].reverse() : points, hex);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}
