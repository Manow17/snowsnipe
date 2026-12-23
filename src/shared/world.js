// The forest as pure data: terrain heights, cracks, trees, rocks, logs, hideouts and
// colliders. No rendering here, so the match rules and the bot can use it too.

import { makeRng, noise2, fbm, clamp, lerp, smoothstep } from './noise.js';

export const WORLD = { size: 220, cell: 0.5, playRadius: 90, seed: 4207 };

const HASH_CELL = 5;

export class World {
  constructor(seed = WORLD.seed) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.half = WORLD.size / 2;
    this.n = Math.round(WORLD.size / WORLD.cell) + 1;

    this.hideouts = this.#placeHideouts();
    this.lanes = this.#placeLanes();
    this.cracks = this.#placeCracks();
    this.heights = this.#bakeHeights();

    this.trees = [];
    this.rocks = [];
    this.logs = [];
    this.colliders = [];
    this.hash = new Map();
    this.stamp = 0;

    this.#dressHideouts();
    this.#dressCracks();
    this.#scatterRocksAndLogs();
    this.#plantTrees();
    this.#buildColliders();
  }

  // ---------------------------------------------------------------- terrain

  baseHeight(x, z) {
    const r = Math.hypot(x, z);
    let h = 3.6 * fbm(x / 52, z / 52, 3, this.seed) + 0.8 * fbm(x / 15, z / 15, 2, this.seed + 5);
    h += 0.12 * noise2(x / 2.7, z / 2.7, this.seed + 9);
    h = lerp(0, h, smoothstep(6, 22, r));
    const ridge = 0.75 + 0.45 * noise2(x / 30, z / 30, this.seed + 21);
    h += 30 * ridge * Math.pow(smoothstep(88, 175, r), 1.05) + 5 * smoothstep(88, 98, r);
    return h;
  }

  #carve(x, z, h) {
    for (const spot of this.hideouts) {
      const d = Math.hypot(x - spot.x, z - spot.z);
      if (d < 9) h = lerp(spot.y - 0.35, h, smoothstep(3.2, 9, d));
    }
    for (const crack of this.cracks) {
      if (Math.hypot(x - crack.cx, z - crack.cz) > crack.reach) continue;
      const { d, t } = distToPath(crack.pts, x, z);
      const width = crack.width * (0.85 + 0.25 * noise2(x / 3, z / 3, this.seed + 31));
      if (d > width * 2.6) continue;
      const taper = smoothstep(0, 0.26, t) * smoothstep(1, 0.74, t);
      h -= crack.depth * taper * (1 - smoothstep(0.52, 1, d / width));
      h += 0.24 * taper * smoothstep(0.9, 1.25, d / width) * smoothstep(2.4, 1.4, d / width);
    }
    return h;
  }

  #bakeHeights() {
    const { n, half } = this;
    for (const s of this.hideouts) s.y = this.baseHeight(s.x, s.z);
    const heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = i * WORLD.cell - half, z = j * WORLD.cell - half;
        heights[j * n + i] = this.#carve(x, z, this.baseHeight(x, z));
      }
    }
    return heights;
  }

  // Matches the rendered triangles exactly (quads split along the i+j diagonal).
  height(x, z) {
    const { n, half, heights } = this;
    const gx = clamp((x + half) / WORLD.cell, 0, n - 1.001);
    const gz = clamp((z + half) / WORLD.cell, 0, n - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz);
    const u = gx - i, v = gz - j;
    const a = heights[j * n + i], b = heights[j * n + i + 1];
    const c = heights[(j + 1) * n + i], d = heights[(j + 1) * n + i + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  normal(x, z, out = [0, 1, 0]) {
    const e = 0.35;
    const nx = this.height(x - e, z) - this.height(x + e, z);
    const nz = this.height(x, z - e) - this.height(x, z + e);
    const len = Math.hypot(nx, 2 * e, nz);
    out[0] = nx / len; out[1] = (2 * e) / len; out[2] = nz / len;
    return out;
  }

  crackAt(x, z) {
    let best = null, bestD = Infinity;
    for (const crack of this.cracks) {
      const { d, t } = distToPath(crack.pts, x, z);
      if (d < bestD) { bestD = d; best = { crack, d, t }; }
    }
    return best;
  }

  // ---------------------------------------------------------------- placement

  #placeHideouts() {
    const kinds = ['leanto', 'stones', 'log', 'den'];
    const count = 8;
    return Array.from({ length: count }, (_, i) => {
      const a = (i / count) * Math.PI * 2 + 0.2 + (this.rng() - 0.5) * 0.35;
      const r = 60 + this.rng() * 19;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      // yaw uses the camera convention: forward = (-sin yaw, -cos yaw), looking to the centre
      return { x, z, y: 0, yaw: Math.atan2(x, z), kind: kinds[i % kinds.length] };
    });
  }

  #placeLanes() {
    return Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI + this.rng() * 0.3;
      const off = (this.rng() - 0.5) * 70;
      return { nx: Math.cos(a), nz: Math.sin(a), off, width: 2.4 + this.rng() * 1.8 };
    });
  }

  #placeCracks() {
    const cracks = [];
    let guard = 0;
    while (cracks.length < 13 && guard++ < 400) {
      const a = this.rng() * Math.PI * 2, r = 15 + Math.sqrt(this.rng()) * 62;
      const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
      const reach = 17;
      if (this.hideouts.some((s) => Math.hypot(s.x - cx, s.z - cz) < 19)) continue;
      if (cracks.some((c) => Math.hypot(c.cx - cx, c.cz - cz) < 21)) continue;
      const length = 15 + this.rng() * 11;
      let dir = this.rng() * Math.PI * 2;
      const steps = 6;
      const pts = [[0, 0]];
      for (let i = 0; i < steps; i++) {
        dir += (this.rng() - 0.5) * 1.15;
        const [px, pz] = pts[pts.length - 1];
        pts.push([px + (Math.cos(dir) * length) / steps, pz + (Math.sin(dir) * length) / steps]);
      }
      const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const mz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      cracks.push({
        cx, cz, reach,
        pts: pts.map(([x, z]) => [x - mx + cx, z - mz + cz]),
        width: 1.55 + this.rng() * 0.45,
        depth: 1.4 + this.rng() * 0.35,
      });
    }
    return cracks;
  }

  #addRock(x, z, size, squash = 0.75, sink = 0.25) {
    const sx = size * (0.85 + this.rng() * 0.4), sz = size * (0.85 + this.rng() * 0.4);
    const sy = size * squash;
    this.rocks.push({
      x, z, y: this.height(x, z) + sy * (1 - sink * 2) * 0.55,
      sx, sy, sz, rot: this.rng() * Math.PI * 2, variant: Math.floor(this.rng() * 4),
    });
  }

  #addTree(x, z, kind, height) {
    const young = kind === 'young';
    this.trees.push({
      x, z, y: this.height(x, z) - 0.12, kind, height,
      r: young ? 0.09 : 0.17 + height * 0.0165,
      rot: this.rng() * Math.PI * 2,
      variant: Math.floor(this.rng() * (young ? 2 : 4)),
      tint: this.rng(),
    });
  }

  #addLog(x, z, yaw, length, r) {
    const dx = Math.sin(yaw) * length * 0.5, dz = Math.cos(yaw) * length * 0.5;
    const ax = x - dx, az = z - dz, bx = x + dx, bz = z + dz;
    this.logs.push({
      a: [ax, this.height(ax, az) + r * 0.72, az],
      b: [bx, this.height(bx, bz) + r * 0.72, bz],
      r,
    });
  }

  // Each spawn is a little pocket: dense young spruces round the back and sides, cover in front.
  #dressHideouts() {
    for (const s of this.hideouts) {
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
      const rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
      const at = (f, r) => [s.x + fx * f + rx * r, s.z + fz * f + rz * r];

      for (let i = 0; i < 13; i++) {
        const a = lerp(0.62, Math.PI * 2 - 0.62, i / 12);
        const rad = 4.1 + this.rng() * 1.2;
        const [x, z] = at(Math.cos(a) * rad, Math.sin(a) * rad);
        this.#addTree(x, z, i % 4 === 1 ? 'spruce' : 'young', i % 4 === 1 ? 9 + this.rng() * 4 : 2.6 + this.rng() * 1.4);
      }
      if (s.kind === 'log') this.#addLog(...at(2.6, 0.2), s.yaw + Math.PI / 2, 4.4, 0.42);
      if (s.kind === 'stones') {
        for (let i = 0; i < 5; i++) {
          const a = lerp(-0.95, 0.95, i / 4);
          if (i === 2) continue;
          this.#addRock(...at(Math.cos(a) * 3, Math.sin(a) * 3), 0.7 + this.rng() * 0.35, 0.95);
        }
      }
      if (s.kind === 'leanto') this.#addRock(...at(2.9, -1.3), 0.85, 0.8);
      if (s.kind === 'den') {
        this.#addRock(...at(2.8, 1.5), 0.95, 0.85);
        this.#addRock(...at(2.7, -1.7), 0.75, 0.9);
      }
    }
  }

  // Jagged stones along the lip of every crack give you something to peek past.
  #dressCracks() {
    for (const c of this.cracks) {
      for (let i = 1; i < c.pts.length - 1; i++) {
        const [x0, z0] = c.pts[i - 1], [x1, z1] = c.pts[i + 1];
        const len = Math.hypot(x1 - x0, z1 - z0) || 1;
        const nx = -(z1 - z0) / len, nz = (x1 - x0) / len;
        const side = this.rng() < 0.5 ? 1 : -1;
        const off = c.width * 1.22;
        this.#addRock(c.pts[i][0] + nx * off * side, c.pts[i][1] + nz * off * side, 0.42 + this.rng() * 0.4, 0.85);
      }
    }
  }

  #isOpen(x, z, crackGap, hideoutGap) {
    if (Math.hypot(x, z) < 11) return false;
    if (this.hideouts.some((s) => Math.hypot(s.x - x, s.z - z) < hideoutGap)) return false;
    return !this.cracks.some((c) => Math.hypot(c.cx - x, c.cz - z) < c.reach + 3
      && distToPath(c.pts, x, z).d < c.width + crackGap);
  }

  #scatterRocksAndLogs() {
    for (let i = 0; i < 90; i++) {
      const a = this.rng() * Math.PI * 2, r = 12 + Math.sqrt(this.rng()) * 76;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!this.#isOpen(x, z, 1.4, 7)) continue;
      const big = this.rng();
      this.#addRock(x, z, big > 0.82 ? 1.5 + this.rng() * 0.9 : 0.5 + this.rng() * 0.6, 0.8);
      if (big > 0.6) this.#addRock(x + 1.1 + this.rng(), z + this.rng() - 0.5, 0.4 + this.rng() * 0.3, 0.7);
    }
    let logs = 0;
    for (let i = 0; i < 80 && logs < 20; i++) {
      const a = this.rng() * Math.PI * 2, r = 14 + Math.sqrt(this.rng()) * 70;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!this.#isOpen(x, z, 3.4, 8)) continue;
      this.#addLog(x, z, this.rng() * Math.PI, 3.5 + this.rng() * 3, 0.3 + this.rng() * 0.16);
      logs++;
    }
  }

  #plantTrees() {
    const step = 3.5, reach = 108;
    const taken = this.trees.map((t) => [t.x, t.z]);
    for (let gx = -reach; gx <= reach; gx += step) {
      for (let gz = -reach; gz <= reach; gz += step) {
        const x = gx + (this.rng() - 0.5) * step * 0.95, z = gz + (this.rng() - 0.5) * step * 0.95;
        const roll = this.rng(), size = this.rng();
        const r = Math.hypot(x, z);
        if (r > reach || !this.#isOpen(x, z, 0.9, 6)) continue;
        const thick = smoothstep(-0.5, 0.45, noise2(x / 21, z / 21, this.seed + 40));
        const density = r > 88 ? 0.5 : 0.1 + 0.42 * thick;
        if (roll > density) continue;
        if (r < 86 && this.lanes.some((l) => Math.abs(l.nx * x + l.nz * z - l.off) < l.width)) continue;
        if (taken.some(([tx, tz]) => (tx - x) ** 2 + (tz - z) ** 2 < 5)) continue;
        if (this.rocks.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < (k.sx + 0.6) ** 2)) continue;
        if (this.logs.some((l) => distToPath([[l.a[0], l.a[2]], [l.b[0], l.b[2]]], x, z).d < 0.9)) continue;
        taken.push([x, z]);
        const young = r < 88 && size < 0.24;
        this.#addTree(x, z, young ? 'young' : 'spruce', young ? 1.7 + this.rng() * 1.9 : 8.5 + size * 7);
      }
    }
  }

  // ---------------------------------------------------------------- colliders

  #buildColliders() {
    this.trees.forEach((t, i) => {
      if (t.kind === 'young') return;
      this.#insert({ type: 'cyl', kind: 'tree', index: i, x: t.x, z: t.z, r: t.r, y0: t.y - 0.5, y1: t.y + t.height }, t.r);
    });
    this.rocks.forEach((k, i) => {
      this.#insert({
        type: 'ell', kind: 'rock', index: i, x: k.x, y: k.y, z: k.z, rx: k.sx * 0.94, ry: k.sy * 0.94, rz: k.sz * 0.94,
        c: Math.cos(k.rot), s: Math.sin(k.rot),
      }, Math.max(k.sx, k.sz));
    });
    this.logs.forEach((l, i) => {
      const mx = (l.a[0] + l.b[0]) / 2, mz = (l.a[2] + l.b[2]) / 2;
      this.#insert({ type: 'cap', kind: 'log', index: i, x: mx, z: mz, a: l.a, b: l.b, r: l.r },
        Math.hypot(l.b[0] - l.a[0], l.b[2] - l.a[2]) / 2 + l.r);
    });
  }

  #insert(col, bound) {
    col.stamp = 0;
    this.colliders.push(col);
    const lo = (v) => Math.floor((v - bound) / HASH_CELL), hi = (v) => Math.floor((v + bound) / HASH_CELL);
    for (let i = lo(col.x); i <= hi(col.x); i++) {
      for (let j = lo(col.z); j <= hi(col.z); j++) {
        const key = i * 4096 + j;
        if (!this.hash.has(key)) this.hash.set(key, []);
        this.hash.get(key).push(col);
      }
    }
  }

  near(x, z, radius, visit) {
    const stamp = ++this.stamp;
    for (let i = Math.floor((x - radius) / HASH_CELL); i <= Math.floor((x + radius) / HASH_CELL); i++) {
      for (let j = Math.floor((z - radius) / HASH_CELL); j <= Math.floor((z + radius) / HASH_CELL); j++) {
        for (const col of this.hash.get(i * 4096 + j) ?? []) {
          if (col.stamp === stamp) continue;
          col.stamp = stamp;
          visit(col);
        }
      }
    }
  }

  // Top surface you can stand on: terrain, or a rock/log whose top is within step reach.
  ground(x, z, feetY, step = 0.42) {
    let best = this.height(x, z);
    this.near(x, z, 0.1, (c) => {
      let top = -Infinity;
      if (c.type === 'ell') {
        const lx = ((x - c.x) * c.c - (z - c.z) * c.s) / c.rx, lz = ((x - c.x) * c.s + (z - c.z) * c.c) / c.rz;
        const k = 1 - lx * lx - lz * lz;
        if (k > 0) top = c.y + c.ry * Math.sqrt(k);
      } else if (c.type === 'cap') {
        const { d, t } = distToPath([[c.a[0], c.a[2]], [c.b[0], c.b[2]]], x, z);
        if (d < c.r) top = lerp(c.a[1], c.b[1], t) + Math.sqrt(c.r * c.r - d * d);
      }
      if (top > best && top <= feetY + step) best = top;
    });
    return best;
  }

  // Pushes a standing cylinder out of solid props. Mutates and returns pos {x,y,z}.
  collide(pos, radius, step = 0.42) {
    this.near(pos.x, pos.z, radius + 0.2, (c) => {
      if (c.type === 'cyl') {
        pushOut(pos, c.x, c.z, c.r + radius);
      } else if (c.type === 'ell') {
        if (c.y + c.ry <= pos.y + step) return;
        const dx = pos.x - c.x, dz = pos.z - c.z;
        const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
        const rx = c.rx + radius, rz = c.rz + radius;
        const k = Math.hypot(lx / rx, lz / rz);
        if (k >= 1 || k < 1e-4) return;
        const topHere = c.y + c.ry * Math.sqrt(Math.max(0, 1 - Math.min(1, (lx / c.rx) ** 2 + (lz / c.rz) ** 2)));
        if (topHere <= pos.y + step && (lx / c.rx) ** 2 + (lz / c.rz) ** 2 < 1) return;
        pos.x = c.x + dx / k;
        pos.z = c.z + dz / k;
      } else {
        const path = [[c.a[0], c.a[2]], [c.b[0], c.b[2]]];
        const { t } = distToPath(path, pos.x, pos.z);
        if (lerp(c.a[1], c.b[1], t) + c.r <= pos.y + step) return;
        pushOut(pos, lerp(c.a[0], c.b[0], t), lerp(c.a[2], c.b[2], t), c.r + radius);
      }
    });
    const r = Math.hypot(pos.x, pos.z);
    if (r > WORLD.playRadius) {
      pos.x *= WORLD.playRadius / r;
      pos.z *= WORLD.playRadius / r;
    }
    return pos;
  }

  // First solid thing along a ray, or null. Foliage never blocks bullets.
  raycast(o, d, maxT) {
    let best = null, bestT = maxT;
    const hit = (t, kind, index, nx, ny, nz) => {
      if (t >= 0 && t < bestT) { bestT = t; best = { t, kind, index, normal: [nx, ny, nz] }; }
    };

    const flat = Math.hypot(d[0], d[2]);
    const stamp = ++this.stamp;
    const stepT = flat > 1e-5 ? (HASH_CELL * 0.5) / flat : maxT;
    for (let t = 0; t <= bestT + stepT; t += stepT) {
      const cx = Math.floor((o[0] + d[0] * t) / HASH_CELL), cz = Math.floor((o[2] + d[2] * t) / HASH_CELL);
      for (let i = cx - 1; i <= cx + 1; i++) {
        for (let j = cz - 1; j <= cz + 1; j++) {
          for (const c of this.hash.get(i * 4096 + j) ?? []) {
            if (c.stamp === stamp) continue;
            c.stamp = stamp;
            rayCollider(c, o, d, hit);
          }
        }
      }
      if (t > maxT) break;
    }

    let prev = 0;
    for (let t = 0; t <= bestT; t += 0.3) {
      const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
      if (y < this.height(x, z)) {
        let lo = prev, hi = t;
        for (let k = 0; k < 7; k++) {
          const m = (lo + hi) / 2;
          if (o[1] + d[1] * m < this.height(o[0] + d[0] * m, o[2] + d[2] * m)) hi = m; else lo = m;
        }
        const n = this.normal(o[0] + d[0] * hi, o[2] + d[2] * hi);
        hit(lo, 'snow', -1, n[0], n[1], n[2]);
        break;
      }
      prev = t;
    }
    return best;
  }

  canSee(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    return !this.raycast(a, [dx / len, dy / len, dz / len], len - 0.35);
  }

  // Two hideouts far apart and out of sight of each other, avoiding the pair used last round.
  pickSpawns(avoid = [], rng = Math.random) {
    const eye = (s) => [s.x, this.height(s.x, s.z) + 1.6, s.z];
    const pairs = [];
    this.hideouts.forEach((a, i) => this.hideouts.forEach((b, j) => {
      const repeat = avoid.includes(i) && avoid.includes(j);
      if (i !== j && !repeat && Math.hypot(a.x - b.x, a.z - b.z) > 75 && !this.canSee(eye(a), eye(b))) pairs.push([i, j]);
    }));
    return pairs[Math.floor(rng() * pairs.length)];
  }
}

export function distToPath(pts, x, z) {
  let best = Infinity, bestT = 0;
  const seg = pts.length - 1;
  for (let i = 0; i < seg; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; bestT = (i + t) / seg; }
  }
  return { d: best, t: bestT };
}

function pushOut(pos, x, z, r) {
  const dx = pos.x - x, dz = pos.z - z;
  const d = Math.hypot(dx, dz);
  if (d >= r || d < 1e-5) return;
  pos.x = x + (dx / d) * r;
  pos.z = z + (dz / d) * r;
}

function rayCollider(c, o, d, hit) {
  if (c.type === 'cyl') {
    const ox = o[0] - c.x, oz = o[2] - c.z;
    const a = d[0] * d[0] + d[2] * d[2];
    const b = ox * d[0] + oz * d[2];
    const disc = b * b - a * (ox * ox + oz * oz - c.r * c.r);
    if (a < 1e-8 || disc < 0) return;
    const t = (-b - Math.sqrt(disc)) / a;
    const y = o[1] + d[1] * t;
    if (y < c.y0 || y > c.y1) return;
    hit(t, c.kind, c.index, (ox + d[0] * t) / c.r, 0, (oz + d[2] * t) / c.r);
  } else if (c.type === 'ell') {
    const wx = o[0] - c.x, wy = o[1] - c.y, wz = o[2] - c.z;
    const ox = (wx * c.c - wz * c.s) / c.rx, oy = wy / c.ry, oz = (wx * c.s + wz * c.c) / c.rz;
    const dx = (d[0] * c.c - d[2] * c.s) / c.rx, dy = d[1] / c.ry, dz = (d[0] * c.s + d[2] * c.c) / c.rz;
    const a = dx * dx + dy * dy + dz * dz, b = ox * dx + oy * dy + oz * dz;
    const disc = b * b - a * (ox * ox + oy * oy + oz * oz - 1);
    if (disc < 0) return;
    const t = (-b - Math.sqrt(disc)) / a;
    const lx = (ox + dx * t) / c.rx, ly = (oy + dy * t) / c.ry, lz = (oz + dz * t) / c.rz;
    const len = Math.hypot(lx, ly, lz);
    hit(t, c.kind, c.index, (lx * c.c + lz * c.s) / len, ly / len, (-lx * c.s + lz * c.c) / len);
  } else {
    const t = rayCapsule(o, d, c.a, c.b, c.r);
    if (t < 0) return;
    const p = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    const ab = [c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]];
    const k = clamp(((p[0] - c.a[0]) * ab[0] + (p[1] - c.a[1]) * ab[1] + (p[2] - c.a[2]) * ab[2])
      / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2));
    hit(t, c.kind, c.index, ...[0, 1, 2].map((i) => (p[i] - c.a[i] - ab[i] * k) / c.r));
  }
}

export function rayCapsule(o, d, a, b, r) {
  const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], oa = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const baba = dot(ba, ba), bard = dot(ba, d), baoa = dot(ba, oa), rdoa = dot(d, oa), oaoa = dot(oa, oa);
  const A = baba - bard * bard;
  let B = baba * rdoa - baoa * bard;
  let C = baba * oaoa - baoa * baoa - r * r * baba;
  let h = B * B - A * C;
  if (h < 0) return -1;
  if (A > 1e-7) {
    const t = (-B - Math.sqrt(h)) / A;
    const y = baoa + t * bard;
    if (y > 0 && y < baba) return t;
    const oc = y <= 0 ? oa : [o[0] - b[0], o[1] - b[1], o[2] - b[2]];
    B = dot(d, oc);
    C = dot(oc, oc) - r * r;
    h = B * B - C;
    if (h > 0) return -B - Math.sqrt(h);
  }
  return -1;
}
