// Tiny modelling kit for flat-shaded, skinned low-poly shapes. Everything is built from
// "lofts": rings of points joined into facets, each ring tied to one or two bones.

import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

export class MeshKit {
  constructor(boneIndex = {}) {
    this.boneIndex = boneIndex;
    this.pos = []; this.nor = []; this.col = []; this.skinI = []; this.skinW = [];
    this.jitter = 0.045;
    this.count = 0;
  }

  // weights: { boneName: weight } with one or two entries.
  face(points, hex, weights) {
    const c = hex instanceof THREE.Color ? hex : new THREE.Color(hex);
    this.count++;
    const k = 1 + (((this.count * 7919) % 100) / 100 - 0.5) * 2 * this.jitter;
    for (let i = 1; i < points.length - 1; i++) {
      const tri = [0, i, i + 1];
      _a.copy(points[tri[0]]); _b.copy(points[tri[1]]); _c.copy(points[tri[2]]);
      const n = _b.sub(_a).cross(_c.sub(_a));
      if (n.lengthSq() < 1e-14) continue;
      n.normalize();
      for (const t of tri) {
        const p = points[t];
        this.pos.push(p.x, p.y, p.z);
        this.nor.push(n.x, n.y, n.z);
        this.col.push(c.r * k, c.g * k, c.b * k);
        this.#weigh(Array.isArray(weights) ? weights[t] : weights);
      }
    }
  }

  #weigh(w) {
    const entries = Object.entries(w ?? {}).slice(0, 4);
    const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
    for (let i = 0; i < 4; i++) {
      this.skinI.push(entries[i] ? this.boneIndex[entries[i][0]] : 0);
      this.skinW.push(entries[i] ? entries[i][1] / total : 0);
    }
  }

  /**
   * rings: [{ at: Vector3, rx, rz, w: weights, color, box, shape }]
   *   box 0 = round, 1 = squarish. shape(angle) scales the radius, lift(angle) offsets the point.
   * axis u/v: the two directions spanning every ring (default X and Z, so lofts run along Y).
   */
  loft(rings, { sides = 8, u = new THREE.Vector3(1, 0, 0), v = new THREE.Vector3(0, 0, 1), capStart = true, capEnd = true, twist = 0, color } = {}) {
    const loops = rings.map((r) => Array.from({ length: sides }, (_, i) => {
      const a = ((i + 0.5) / sides) * Math.PI * 2 + twist;
      let cx = Math.cos(a), cz = Math.sin(a);
      if (r.box) {
        const m = Math.max(Math.abs(cx), Math.abs(cz));
        const k = 1 + r.box * (1 / m - 1);
        cx *= k; cz *= k;
      }
      const s = r.shape ? r.shape(a, i) : 1;
      const at = r.lift ? r.at.clone().add(r.lift(a)) : r.at.clone();
      return at.addScaledVector(r.u ?? u, cx * r.rx * s).addScaledVector(r.v ?? v, cz * (r.rz ?? r.rx) * s);
    }));
    const flip = this.#facesInward(loops, rings);
    const put = (pts, hex, w) => this.face(flip ? pts.reverse() : pts, hex, flip && Array.isArray(w) ? w.reverse() : w);
    for (let k = 0; k < rings.length - 1; k++) {
      const hex = rings[k].color ?? color;
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const paint = typeof hex === 'function' ? hex(((i + 0.5) / sides) * Math.PI * 2 + twist, i) : hex;
        const w = [rings[k].w, rings[k + 1].w, rings[k + 1].w, rings[k].w];
        put([loops[k][i], loops[k + 1][i], loops[k + 1][j], loops[k][j]], paint, w);
      }
    }
    const capColor = (r) => { const h = r.cap ?? r.color ?? color; return typeof h === 'function' ? h(0, 0) : h; };
    const last = rings.length - 1;
    if (capStart) this.#faceAway([...loops[0]], rings[1].at, capColor(rings[0]), rings[0].w);
    if (capEnd) this.#faceAway([...loops[last]], rings[last - 1].at, capColor(rings[last]), rings[last].w);
    return this;
  }

  // Emits a face wound so that it points away from the given inside point.
  #faceAway(points, inside, hex, w) {
    const mid = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length);
    const n = new THREE.Vector3();
    for (let i = 0; i < points.length; i++) {
      const p = points[i], q = points[(i + 1) % points.length];
      n.add(_a.copy(p).sub(mid).cross(_b.copy(q).sub(mid)));
    }
    this.face(n.dot(mid.sub(inside)) < 0 ? points.reverse() : points, hex, w);
  }

  // Compares every facet with its ring centres; the area-weighted majority decides the winding.
  #facesInward(loops, rings) {
    let sum = 0;
    for (let k = 0; k < rings.length - 1; k++) {
      for (let i = 0; i < loops[k].length; i++) {
        const j = (i + 1) % loops[k].length;
        const n = _a.copy(loops[k + 1][i]).sub(loops[k][i]).cross(_b.copy(loops[k][j]).sub(loops[k][i]));
        _c.copy(loops[k][i]).add(loops[k + 1][j]).sub(rings[k].at).sub(rings[k + 1].at);
        sum += n.dot(_c);
      }
    }
    return sum < 0;
  }

  // Bevelled box, optionally tapered toward the top.
  box(center, [sx, sy, sz], hex, w, { bevel = 0.18, taper = 1, rot } = {}) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, b = Math.min(hx, hy, hz) * bevel * 2;
    const q = rot ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)) : null;
    const ring = (y, dx, k) => {
      const X = (hx - dx) * k, Z = (hz - dx) * k;
      return [[X, Z - b], [X - b, Z], [-X + b, Z], [-X, Z - b], [-X, -Z + b], [-X + b, -Z], [X - b, -Z], [X, -Z + b]].map(([x, z]) => {
        const p = new THREE.Vector3(x, y, z);
        if (q) p.applyQuaternion(q);
        return p.add(center);
      });
    };
    const levels = [ring(-hy, b * 0.7, 1), ring(-hy + b, 0, 1), ring(hy - b, 0, taper), ring(hy, b * 0.7, taper)];
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        this.#faceAway([levels[k][i], levels[k][j], levels[k + 1][j], levels[k + 1][i]], center, hex, w);
      }
    }
    this.#faceAway([...levels[0]], center, hex, w);
    this.#faceAway([...levels[3]], center, hex, w);
    return this;
  }

  // Adds an existing three.js geometry, repainted and tied to a single bone.
  add(geo, hex, w, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      this.face([0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k)), typeof hex === 'function' ? hex(p.getY(i)) : hex, w);
    }
    return this;
  }

  geometry(skinned = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (skinned) {
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinI, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinW, 4));
    }
    return g;
  }
}

export const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
