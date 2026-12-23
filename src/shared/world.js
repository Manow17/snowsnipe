// The ground and everything solid on it, as pure data: heights, cracks, trees, props, plants
// and colliders. No rendering here, so the match rules and the bots can use it too.
// Each map extends this, fills in plan() and dress(), and calls build().

import { makeRng, noise2, clamp, lerp, smoothstep } from './noise.js';
import { SOLIDS } from './solids.js';

export const WORLD = { size: 220, cell: 0.5, playRadius: 90 };

const HASH_CELL = 5;
// How tall a person is when squeezing under or past something.
const BODY = 1.6;

export class World {
  constructor(seed) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.half = WORLD.size / 2;
    this.n = Math.round(WORLD.size / WORLD.cell) + 1;
    // Spawn pockets, then ditches you can hide in.
    this.hideouts = [];
    this.cracks = [];
    this.trees = [];
    this.props = [];
    this.plants = [];
    // Flames and smoke: { x, y, z, size, smoke }, and where you stand in the lobby.
    this.fires = [];
    this.stage = { x: 0, z: 0, turn: 0 };
    this.colliders = [];
    this.hash = new Map();
    this.stamp = 0;
  }

  // Called by every map's constructor, once its own methods exist.
  build() {
    this.plan();
    this.heights = this.#bakeHeights();
    this.dress();
    this.#buildColliders();
  }

  // Subclasses: baseHeight(x, z), plan(), carve(x, z, h), dress(), and how the ground looks:
  // dirt 0 (snow) to 1 (bare earth), grassy 0 to 1.
  dirt() { return 0; }
  grassy() { return 0; }
  surface(x, z) { return this.dirt(x, z) > 0.5 ? 'dirt' : 'snow'; }

  // ---------------------------------------------------------------- terrain

  carve(x, z, h) {
    let dig = 0, rim = 0;
    for (const crack of this.cracks) {
      if (Math.hypot(x - crack.cx, z - crack.cz) > crack.reach) continue;
      const { d, t } = distToPath(crack.pts, x, z);
      const width = crack.width * (crack.even ? 1 : 0.85 + 0.25 * noise2(x / 3, z / 3, this.seed + 31));
      if (d > width * 2.6) continue;
      const ramp = crack.ramp ?? 0.26;
      const taper = smoothstep(0, ramp, t) * smoothstep(1, 1 - ramp, t);
      dig = Math.max(dig, crack.depth * taper * (1 - smoothstep(crack.even ? 0.72 : 0.52, 1, d / width)));
      rim = Math.max(rim, 0.24 * taper * smoothstep(0.9, 1.25, d / width) * smoothstep(2.4, 1.4, d / width));
    }
    return h - dig + rim * (1 - smoothstep(0, 0.4, dig));
  }

  #bakeHeights() {
    const { n, half } = this;
    for (const s of this.hideouts) s.y = this.baseHeight(s.x, s.z);
    const heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = i * WORLD.cell - half, z = j * WORLD.cell - half;
        heights[j * n + i] = this.carve(x, z, this.baseHeight(x, z));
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

  // ---------------------------------------------------------------- placing things

  // turn is a rotation around Y; scale is one number or [x, y, z]; tilt pitches it (logs on slopes).
  addProp(model, x, z, { turn = 0, scale = 1, lift = 0, y = this.height(x, z) + lift, tilt = 0 } = {}) {
    const prop = { model, x, y, z, turn, tilt, scale: Array.isArray(scale) ? scale : [scale, scale, scale] };
    this.props.push(prop);
    return prop;
  }

  addRock(x, z, size, squash = 0.75, sink = 0.25) {
    const sx = size * (0.85 + this.rng() * 0.4), sz = size * (0.85 + this.rng() * 0.4), sy = size * squash;
    return this.addProp(`rock${Math.floor(this.rng() * 4)}`, x, z, { lift: sy * (1 - sink * 2) * 0.55, scale: [sx, sy, sz], turn: this.rng() * Math.PI * 2 });
  }

  addLog(x, z, turn, length, r) {
    const dx = Math.sin(turn) * length * 0.5, dz = Math.cos(turn) * length * 0.5;
    const a = [x - dx, 0, z - dz], b = [x + dx, 0, z + dz];
    for (const end of [a, b]) end[1] = this.height(end[0], end[2]) + r * 0.72;
    const rise = b[1] - a[1], long = Math.hypot(length, rise);
    const log = this.addProp(this.rng() < 0.5 ? 'log0' : 'log1', x, z, {
      y: (a[1] + b[1]) / 2, turn, tilt: -Math.asin(rise / long), scale: [r / 0.35, r / 0.35, long / 4],
    });
    return Object.assign(log, { a, b, r });
  }

  addTree(x, z, kind, height, r) {
    const tree = { x, z, y: this.height(x, z) - 0.12, kind, height, r, rot: this.rng() * Math.PI * 2, variant: this.rng(), tint: this.rng() };
    this.trees.push(tree);
    return tree;
  }

  addFire(x, z, { lift = 0, size = 0, smoke = 0 }) { this.fires.push({ x, y: this.height(x, z) + lift, z, size, smoke }); }

  addPlant(model, x, z, scale) {
    this.plants.push({ model, x, y: this.height(x, z) - 0.03, z, turn: this.rng() * Math.PI * 2, scale, tint: this.rng() });
  }

  // ---------------------------------------------------------------- colliders

  #buildColliders() {
    this.trees.forEach((t, index) => {
      if (t.kind === 'young') return;
      this.#insert({ type: 'cyl', kind: 'tree', index, x: t.x, z: t.z, r: t.r, y0: t.y - 0.5, y1: t.y + t.height }, t.r);
    });
    this.props.forEach((p, index) => {
      const c = Math.cos(p.turn), s = Math.sin(p.turn);
      if (p.a) {
        this.#insert({ type: 'cap', kind: 'log', index, x: p.x, z: p.z, a: p.a, b: p.b, r: p.r }, Math.hypot(p.b[0] - p.a[0], p.b[2] - p.a[2]) / 2 + p.r);
      } else if (/^(rock|rubble|stump)/.test(p.model)) {
        const [rx, ry, rz] = p.model === 'rubble' ? [1.45, 0.65, 1.45] : p.model === 'stump0' ? [0.4, 0.5, 0.4] : [0.94, 0.94, 0.94];
        const size = { rx: rx * p.scale[0], ry: ry * p.scale[1], rz: rz * p.scale[2] };
        this.#insert({ type: 'ell', kind: p.model === 'stump0' ? 'log' : 'rock', index, x: p.x, y: p.y, z: p.z, ...size, c, s }, Math.max(size.rx, size.rz));
      }
      for (const [x0, x1, y0, y1, z0, z1, turn = 0] of SOLIDS[p.model]?.boxes ?? []) {
        const { kind, thin = false } = SOLIDS[p.model];
        const mx = ((x0 + x1) / 2) * p.scale[0], mz = ((z0 + z1) / 2) * p.scale[2], a = p.turn + turn;
        const hx = ((x1 - x0) / 2) * p.scale[0], hz = ((z1 - z0) / 2) * p.scale[2];
        this.#insert({
          type: 'box', kind, thin, index, x: p.x + mx * c + mz * s, z: p.z - mx * s + mz * c, hx, hz,
          y0: p.y + y0 * p.scale[1], y1: p.y + y1 * p.scale[1], c: Math.cos(a), s: Math.sin(a),
        }, Math.hypot(hx, hz));
      }
    });
    // Bushes hide you from eyes. Bullets and legs go straight through.
    for (const p of this.plants) {
      if (!p.model.startsWith('bush')) continue;
      const r = 0.7 * p.scale;
      this.#insert({ type: 'ell', kind: 'bush', leafy: true, index: -1, x: p.x, y: p.y + r * 0.9, z: p.z, rx: r, ry: r * 0.95, rz: r, c: 1, s: 0 }, r);
    }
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
      if (c.leafy || c.thin) return;
      let top = -Infinity;
      if (c.type === 'box') {
        const dx = x - c.x, dz = z - c.z;
        if (Math.abs(dx * c.c - dz * c.s) < c.hx && Math.abs(dx * c.s + dz * c.c) < c.hz) top = c.y1;
      } else if (c.type === 'ell') {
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
      if (c.leafy) return;
      if (c.type === 'cyl') {
        pushOut(pos, c.x, c.z, c.r + radius);
      } else if (c.type === 'box') {
        if (c.y1 > pos.y + step && c.y0 < pos.y + BODY) pushOutOfBox(pos, c, radius);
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

  // First solid thing along a ray, or null. Bushes only count when asking what an eye can see.
  raycast(o, d, maxT, sight = false) {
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
            if (!c.thin && (sight || !c.leafy)) rayCollider(c, o, d, hit);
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
    return !this.raycast(a, [dx / len, dy / len, dz / len], len - 0.35, true);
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

function pushOutOfBox(pos, c, radius) {
  const dx = pos.x - c.x, dz = pos.z - c.z;
  const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
  const px = clamp(lx, -c.hx, c.hx), pz = clamp(lz, -c.hz, c.hz);
  let ox = lx - px, oz = lz - pz;
  const d = Math.hypot(ox, oz);
  if (d >= radius) return;
  if (d > 1e-5) {
    ox = px + (ox / d) * radius;
    oz = pz + (oz / d) * radius;
  } else if (c.hx - Math.abs(lx) < c.hz - Math.abs(lz)) {
    ox = Math.sign(lx || 1) * (c.hx + radius);
    oz = lz;
  } else {
    ox = lx;
    oz = Math.sign(lz || 1) * (c.hz + radius);
  }
  pos.x = c.x + ox * c.c + oz * c.s;
  pos.z = c.z - ox * c.s + oz * c.c;
}

function rayBox(c, o, d, hit) {
  const wx = o[0] - c.x, wz = o[2] - c.z;
  const from = [wx * c.c - wz * c.s, o[1] - (c.y0 + c.y1) / 2, wx * c.s + wz * c.c];
  const dir = [d[0] * c.c - d[2] * c.s, d[1], d[0] * c.s + d[2] * c.c];
  const half = [c.hx, (c.y1 - c.y0) / 2, c.hz];
  let near = -Infinity, far = Infinity, axis = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-9) {
      if (Math.abs(from[i]) > half[i]) return;
      continue;
    }
    const a = (-Math.sign(dir[i]) * half[i] - from[i]) / dir[i], b = (Math.sign(dir[i]) * half[i] - from[i]) / dir[i];
    if (a > near) { near = a; axis = i; }
    far = Math.min(far, b);
  }
  if (near > far || near < 0) return;
  const n = [0, 0, 0];
  n[axis] = -Math.sign(dir[axis]);
  hit(near, c.kind, c.index, n[0] * c.c + n[2] * c.s, n[1], -n[0] * c.s + n[2] * c.c);
}

function rayCollider(c, o, d, hit) {
  if (c.type === 'box') {
    rayBox(c, o, d, hit);
  } else if (c.type === 'cyl') {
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
