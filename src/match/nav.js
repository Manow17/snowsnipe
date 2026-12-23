// Finds walking routes round walls, craters and trees: A* over a one-metre grid of the map.

import { MOVE } from '../shared/config.js';
import { WORLD } from '../shared/world.js';

const REACH = WORLD.playRadius - 2, SIZE = REACH * 2 + 1;
const STEPS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.42], [1, -1, 1.42], [-1, 1, 1.42], [-1, -1, 1.42]];

const grids = new WeakMap();
export function navOf(world) {
  if (!grids.has(world)) grids.set(world, new Nav(world));
  return grids.get(world);
}

class Nav {
  constructor(world) {
    this.world = world;
    this.open = new Uint8Array(SIZE * SIZE);
    this.high = new Float32Array(SIZE * SIZE);
    const p = { x: 0, y: 0, z: 0 };
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const x = i - REACH, z = j - REACH;
        if (Math.hypot(x, z) > REACH) continue;
        Object.assign(p, { x, y: world.height(x, z), z });
        this.high[j * SIZE + i] = p.y;
        world.collide(p, MOVE.radius);
        this.open[j * SIZE + i] = Math.hypot(p.x - x, p.z - z) < 0.3 ? 1 : 0;
      }
    }
  }

  // The closest free cell to a point.
  #cell(x, z) {
    const ci = Math.round(x) + REACH, cj = Math.round(z) + REACH;
    for (let r = 0; r < 9; r++) {
      let best = -1, bestD = Infinity;
      for (let j = cj - r; j <= cj + r; j++) {
        for (let i = ci - r; i <= ci + r; i++) {
          if (i < 0 || j < 0 || i >= SIZE || j >= SIZE || !this.open[j * SIZE + i]) continue;
          const d = (i - ci) ** 2 + (j - cj) ** 2;
          if (d < bestD) { bestD = d; best = j * SIZE + i; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  #spot(cell) { return { x: (cell % SIZE) - REACH, z: Math.floor(cell / SIZE) - REACH }; }

  nearest(x, z) {
    const cell = this.#cell(x, z);
    return cell < 0 ? { x, z } : this.#spot(cell);
  }

  // Points to walk through, or an empty list when there is no way.
  route(from, to) {
    const start = this.#cell(from.x, from.z), goal = this.#cell(to.x, to.z);
    if (start < 0 || goal < 0) return [];
    const gi = goal % SIZE, gj = Math.floor(goal / SIZE);
    const cost = new Map([[start, 0]]), came = new Map(), heap = [[0, start]];
    while (heap.length) {
      const [, at] = pop(heap);
      if (at === goal) return this.#walk(came, goal);
      const i = at % SIZE, j = Math.floor(at / SIZE);
      for (const [di, dj, long] of STEPS) {
        const ni = i + di, nj = j + dj, next = nj * SIZE + ni;
        if (ni < 0 || nj < 0 || ni >= SIZE || nj >= SIZE || !this.open[next]) continue;
        if (di && dj && !(this.open[j * SIZE + ni] && this.open[nj * SIZE + i])) continue;
        const climb = Math.abs(this.high[next] - this.high[at]);
        const total = cost.get(at) + long + (climb > 0.5 ? climb * 9 : climb);
        if (total >= (cost.get(next) ?? Infinity)) continue;
        cost.set(next, total);
        came.set(next, at);
        push(heap, [total + Math.hypot(ni - gi, nj - gj), next]);
      }
    }
    return [];
  }

  // Drops every point you could skip by walking straight.
  #walk(came, goal) {
    const cells = [goal];
    while (came.has(cells[0])) cells.unshift(came.get(cells[0]));
    const path = [];
    for (let i = 0; i < cells.length - 1;) {
      let far = i + 1;
      while (far + 1 < cells.length && far - i < 12 && this.#straight(cells[i], cells[far + 1])) far++;
      path.push(this.#spot(cells[far]));
      i = far;
    }
    return path;
  }

  #straight(a, b) {
    const p = this.#spot(a), q = this.#spot(b), steps = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) * 2);
    let last = this.high[a];
    for (let k = 1; k <= steps; k++) {
      const i = Math.round(p.x + ((q.x - p.x) * k) / steps) + REACH, j = Math.round(p.z + ((q.z - p.z) * k) / steps) + REACH, at = j * SIZE + i;
      if (!this.open[at] || Math.abs(this.high[at] - last) > 0.5) return false;
      last = this.high[at];
    }
    return true;
  }
}

function push(heap, item) {
  let i = heap.push(item) - 1;
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (heap[up][0] <= item[0]) break;
    heap[i] = heap[up];
    i = up;
  }
  heap[i] = item;
}

function pop(heap) {
  const top = heap[0], last = heap.pop();
  if (!heap.length) return top;
  let i = 0;
  for (;;) {
    let kid = i * 2 + 1;
    if (kid >= heap.length) break;
    if (kid + 1 < heap.length && heap[kid + 1][0] < heap[kid][0]) kid++;
    if (heap[kid][0] >= last[0]) break;
    heap[i] = heap[kid];
    i = kid;
  }
  heap[i] = last;
  return top;
}
