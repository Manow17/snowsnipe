// A 1940s battlefield. You start in the south; a German trench line cuts across the middle and a
// ruined village with a church lies behind it. Woods in the west and ruins in the east let you sneak round.

import { fbm, lerp, noise2, smoothstep } from './noise.js';
import { SOLIDS } from './solids.js';
import { World, distToPath } from './world.js';

const SOUTH = Math.PI;
const FRONT = [[-64, 9], [-53, 14], [-42, 9], [-31, 13], [-20, 9], [-9, 14], [2, 10], [13, 15], [24, 10], [35, 14], [46, 9], [57, 13], [66, 9]];
const WEST = [[-31, 12], [-35, 2], [-29, -8], [-33, -18], [-28, -26]], EAST = [[35, 13], [39, 1], [33, -11], [37, -22]];
const ALLIED = [[-20, 71], [-10, 76], [0, 73], [10, 76], [20, 71]];

const BUILDINGS = [
  ['church', 0, -64, SOUTH, 11], ['house', -26, -42, 2.6, 7], ['house', 25, -45, -2.7, 7], ['house', -30, -68, 1.2, 7], ['house', 32, -70, -1.3, 7],
  ['bunker', -13, 1, SOUTH, 6], ['bunker', 50, -2, SOUTH - 0.3, 6],
];

export class BattlefieldWorld extends World {
  constructor() {
    super(1944);
    this.build();
  }

  baseHeight(x, z) {
    const r = Math.hypot(x, z);
    let h = 2.1 * fbm(x / 58, z / 58, 2, this.seed) + 0.5 * fbm(x / 16, z / 16, 2, this.seed + 5) + 0.07 * noise2(x / 2.3, z / 2.3, this.seed + 9);
    h = lerp(h, 0.4, smoothstep(40, 16, Math.hypot(x, z + 52)) * 0.85);
    return h + 17 * (0.7 + 0.5 * noise2(x / 34, z / 34, this.seed + 21)) * smoothstep(88, 170, r) + 3.4 * smoothstep(87, 97, r);
  }

  carve(x, z, h) {
    for (const p of this.pads) h = lerp(p.y, h, smoothstep(p.r * 0.85, p.r * 1.5, Math.hypot(x - p.x, z - p.z)));
    for (const c of this.craters) {
      const d = Math.hypot(x - c.x, z - c.z) / c.r;
      if (d < 1.7) h += c.depth * (0.22 * smoothstep(0.75, 1, d) * smoothstep(1.7, 1, d) - (1 - smoothstep(0.15, 0.98, d)));
    }
    return super.carve(x, z, h);
  }

  // Churned mud with the last of the snow lying in patches. Boots keep the trenches bare.
  dirt(x, z) { return Math.max(this.#trodden(x, z), smoothstep(-0.42, -0.12, fbm(x / 13, z / 13, 3, this.seed + 60))); }
  grassy(x, z) {
    const torn = this.craters.some((c) => Math.hypot(x - c.x, z - c.z) < c.r * 1.3) ? 0 : 1;
    return torn * (1 - this.#trodden(x, z)) * smoothstep(-0.05, 0.35, fbm(x / 17, z / 17, 3, this.seed + 80));
  }

  #trodden(x, z) {
    const near = this.crackAt(x, z);
    return near ? 1 - smoothstep(1, 1.5, near.d / near.crack.width) : 0;
  }

  plan() {
    const trench = (pts, { width = 1.3, depth = 1.35, ramp = 0.05 } = {}) => {
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const reach = Math.max(...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cz))) + 5;
      this.cracks.push({ pts, cx, cz, reach, width, depth, ramp, even: true });
    };
    trench(FRONT);
    trench(WEST, { ramp: 0.12 });
    trench(EAST, { ramp: 0.12 });
    trench(ALLIED, { depth: 1.2, ramp: 0.2 });

    this.stage = { x: 4, z: 50, turn: 0.42 };
    this.pads = [...BUILDINGS.map(([, x, z, , r]) => [x, z, r]), [4, 50, 5]].map(([x, z, r]) => ({ x, z, r, y: this.baseHeight(x, z) }));
    this.craters = [];
    for (let guard = 0; this.craters.length < 34 && guard < 600; guard++) {
      const field = this.craters.length < 22;
      const x = (this.rng() - 0.5) * 150, z = field ? 21 + this.rng() * 44 : (this.rng() - 0.5) * 150;
      const r = 1.8 + this.rng() ** 2 * 3.6;
      if (Math.hypot(x, z) > 84 || this.craters.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + r + 1)) continue;
      if (this.pads.some((p) => Math.hypot(p.x - x, p.z - z) < p.r * 1.5 + r) || this.#inTrench(x, z, r + 1.5)) continue;
      this.craters.push({ x, z, r, depth: 0.45 + r * 0.24 });
    }

    const spots = [[0, 73.5], [-54, 57], [55, 55], [-77, 4], [78, -8], [0, -81], [-52, -58], [55, -55]];
    this.hideouts = spots.map(([x, z]) => ({ x, z, y: 0, yaw: Math.atan2(x, z) }));
    // Where the two of you start in co-op, facing the enemy.
    this.starts = [[-2.6, 73.6, 0], [2.6, 73.8, 0]];
  }

  #inTrench(x, z, gap) { return this.cracks.some((c) => Math.hypot(x - c.cx, z - c.cz) < c.reach + gap && distToPath(c.pts, x, z).d < c.width + gap); }

  // Nothing else stands within gap metres of here.
  #free(x, z, gap) {
    if (Math.hypot(x, z) > 88 || this.#inTrench(x, z, gap) || Math.hypot(x - this.stage.x, z - this.stage.z) < 5.5 + gap) return false;
    if (this.hideouts.some((s) => Math.hypot(s.x - x, s.z - z) < 2.5 + gap)) return false;
    return !this.props.some((p) => Math.hypot(p.x - x, p.z - z) < reachOf(p.model) + gap);
  }

  dress() {
    for (const [model, x, z, turn] of BUILDINGS) this.addProp(model, x, z, { turn });
    this.#fitOutTrenches();
    this.#noMansLand();
    this.#village();
    this.#guns();
    this.#dressHideouts();
    this.#woods();
    this.#growPlants();
    this.#postSentries();
    this.#burn();
  }

  // Wrecks still on fire, and smoke far behind the village.
  #burn() {
    this.addFire(21.4, 38.6, { lift: 1.5, size: 1.1, smoke: 1 });
    this.addFire(-40.6, 43.4, { lift: 1.1, size: 0.9, smoke: 0.8 });
    for (const [x, z, smoke] of [[34, -84, 1.5], [-46, -98, 2.1], [84, -70, 1.7], [-104, -30, 1.8]]) this.addFire(x, z, { smoke });
  }

  // Plank walls, duckboards, and a sandbag parapet facing south with gaps to shoot through.
  #fitOutTrenches() {
    this.cracks.forEach((trench, index) => {
      const { pts, width } = trench;
      const joins = (x, z) => this.cracks.some((c) => c !== trench && distToPath(c.pts, x, z).d < c.width + 0.9);
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1], long = Math.hypot(bx - ax, bz - az);
        const dx = (bx - ax) / long, dz = (bz - az) / long;
        for (let k = 1; k < long - 0.6; k += 2) {
          const x = ax + dx * k, z = az + dz * k, t = distToPath(pts, x, z).t;
          if (t < 0.045 || t > 0.955) continue;
          this.addProp('duckboard', x, z, { turn: Math.atan2(dx, dz) + (this.rng() - 0.5) * 0.08 });
          for (const side of [-1, 1]) {
            const wx = x - dz * side * width * 0.8, wz = z + dx * side * width * 0.8;
            if (joins(wx, wz)) continue;
            this.addProp('trench_wall', wx, wz, { turn: Math.atan2(-dz, dx) + (side > 0 ? Math.PI : 0), y: this.height(x, z) - 0.38 });
          }
        }
        if (index === 1 || index === 2) continue;
        const guard = index === 3 ? -1 : 1;
        // A bag wall, then a gap to shoot through, all along the front.
        for (let k = 1.8; k < long - 1.4; k += 3.9) {
          const sx = -dz * guard, sz = dx * guard, out = width * 1.45;
          const x = ax + dx * k + sx * out, z = az + dz * k + sz * out;
          if (joins(x, z)) continue;
          this.addProp('sandbags', x, z, { turn: Math.atan2(-dz, dx) + (this.rng() - 0.5) * 0.06, lift: -0.16, scale: [1, 0.78, 1] });
        }
      }
    });
  }

  #noMansLand() {
    this.addProp('tank', 21, 38, { turn: 0.5, lift: -0.12 });
    this.addProp('truck', -40, 43, { turn: 2.2, lift: -0.1 });
    for (const z of [22, 33]) {
      for (let x = -72; x < 74; x += 3.1) {
        const wx = x, wz = z + Math.sin(x * 0.31 + z) * 1.8;
        if (this.rng() < 0.42 || !this.#free(wx, wz, 1.5)) continue;
        this.addProp('wire', wx, wz, { turn: Math.cos(x * 0.31 + z) * -0.4, lift: -0.05 });
      }
    }
    this.#scatter('hedgehog', 16, 1.2, () => [(this.rng() - 0.5) * 140, 25 + this.rng() * 26], { lift: -0.1 });
    this.#scatter('screen1', 9, 2, () => [(this.rng() - 0.5) * 120, 28 + this.rng() * 32], { turn: () => (this.rng() - 0.5) * 0.7, lift: -0.04, flat: 0.985 });
    this.#scatter('sandbags', 8, 1.6, () => [(this.rng() - 0.5) * 130, 42 + this.rng() * 24], { lift: -0.06 });
    for (let i = 0; i < 30; i++) {
      const x = (this.rng() - 0.5) * 150, z = 20 + this.rng() * 48;
      if (this.#free(x, z, 1.3)) this.addRock(x, z, 0.4 + this.rng() * 0.7, 0.7);
    }
  }

  // Tries random places until count models stand free.
  #scatter(model, count, gap, where, { turn = () => this.rng() * 6.28, lift = 0, flat = 0 } = {}) {
    for (let guard = 0; count > 0 && guard < 300; guard++) {
      const [x, z] = where();
      if (!this.#free(x, z, gap + reachOf(model)) || this.normal(x, z)[1] < flat) continue;
      this.addProp(model, x, z, { turn: turn(), lift });
      count--;
    }
  }

  // Broken walls along the street, with rubble where the rest fell.
  #village() {
    const ruins = [
      ['wall_door', -11, -30, 0], ['wall_window', -13.7, -32.6, Math.PI / 2], ['wall_broken', -8.4, -32.7, -Math.PI / 2],
      ['wall_window', 12, -28, 0.1], ['wall_broken', 14.8, -30.6, Math.PI / 2], ['wall_door', 9.5, -31, -Math.PI / 2],
      ['wall_window', -46, -47, 1.3], ['wall_broken', -44, -52, -0.3], ['wall_window', 46, -36, -1.2], ['wall_door', 43.5, -32, 0.35],
      ['wall_broken', 60, -22, 0.8], ['wall_window', 66, 18, -1.4], ['wall_broken', 63, 23, 0.2], ['wall_broken', 60, 36, -0.5], ['wall_door', 70, 34, 1.2],
      ['wall_broken', -14, -52, 0.2], ['wall_broken', 15, -56, -0.4],
    ];
    for (const [model, x, z, turn] of ruins) this.addProp(model, x, z, { turn, lift: -0.08 });
    this.addProp('truck', 6, -39, { turn: 0.35, lift: -0.06 });
    const near = () => { const [, x, z] = ruins[Math.floor(this.rng() * ruins.length)]; return [x + (this.rng() - 0.5) * 9, z + (this.rng() - 0.5) * 9]; };
    this.#scatter('rubble', 13, 0.2, near);
    this.#scatter('crate', 14, 0.3, near);
    this.#scatter('barrel', 10, 0.2, near);
    this.#scatter('ammo_box', 8, 0.2, near);
    this.#scatter('screen1', 4, 1.4, () => [(this.rng() - 0.5) * 90, -12 - this.rng() * 50], { flat: 0.985 });
    for (const [x, z] of [[-5, -24], [4, -46], [-8, -56], [18, -36], [-18, -22]]) if (this.#free(x, z, 0.3)) this.addProp('pole', x, z, { turn: this.rng() });
  }

  #guns() {
    for (const [x, z, turn] of [[47, -17, SOUTH + 0.2], [-49, -12, SOUTH - 0.2]]) {
      this.addProp('field_gun', x, z, { turn });
      this.addProp('sandbag_nest', x - Math.sin(turn) * 1.1, z - Math.cos(turn) * 1.1, { turn, scale: [1.35, 1, 1.35] });
      for (const side of [-1, 1]) this.addProp('ammo_box', x + Math.cos(turn) * side * 2 + Math.sin(turn) * 1.6, z - Math.sin(turn) * side * 2 + Math.cos(turn) * 1.6, { turn: this.rng() });
    }
    this.addProp('sandbag_nest', 0, -20, { turn: SOUTH });
  }

  // Every spawn has something solid in front of it.
  #dressHideouts() {
    for (const s of this.hideouts.slice(1)) {
      const at = (f, r) => [s.x - Math.sin(s.yaw) * f + Math.cos(s.yaw) * r, s.z - Math.cos(s.yaw) * f - Math.sin(s.yaw) * r];
      this.addProp('screen1', ...at(2.6, 0), { turn: s.yaw, lift: -0.04 });
      this.addProp('sandbags', ...at(2.3, 2.9), { turn: s.yaw + 0.5, lift: -0.06 });
      this.addProp('sandbags', ...at(2.3, -2.9), { turn: s.yaw - 0.5, lift: -0.06 });
      this.addProp('crate', ...at(-1.6, 1.9), { turn: s.yaw + 0.3 });
    }
    this.addProp('crate', -5.5, 77.8, { turn: 0.2 });
    this.addProp('ammo_box', 4.6, 77.9, { turn: -0.4 });
  }

  // Living spruces survive in the west; shell fire left only stumps and spars elsewhere.
  #woods() {
    for (let i = 0; i < 900; i++) {
      const x = (this.rng() - 0.5) * 210, z = (this.rng() - 0.5) * 210, r = Math.hypot(x, z), roll = this.rng(), size = this.rng();
      const wood = smoothstep(-48, -66, x) * smoothstep(64, 48, Math.abs(z)), rim = r > 90 ? 0.6 : 0;
      if (r > 106 || roll > Math.max(0.045, wood * 0.62, rim)) continue;
      if (r < 90 && !this.#free(x, z, 1.1)) continue;
      if (this.trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 7)) continue;
      const alive = wood > 0.3 || (rim && size > 0.35);
      if (!alive) this.addTree(x, z, 'dead', 4.5 + size * 3, 0.2);
      else if (size < 0.4) this.addTree(x, z, 'young', 1.8 + this.rng() * 1.8, 0.09);
      else this.addTree(x, z, 'spruce', 8 + size * 6, 0.17 + size * 0.17);
    }
  }

  #growPlants() {
    const pick = (name, count) => `${name}${Math.floor(this.rng() * count)}`;
    for (let i = 0; i < 13000; i++) {
      const a = this.rng() * Math.PI * 2, r = Math.sqrt(this.rng()) * 96, x = Math.cos(a) * r, z = Math.sin(a) * r;
      const roll = this.rng(), lush = this.grassy(x, z), wood = smoothstep(-46, -60, x);
      if (roll > lush * 0.7 + wood * 0.3 || this.#inTrench(x, z, 0.1)) continue;
      const kind = this.rng();
      if (kind < 0.03 + wood * 0.05 && this.#free(x, z, 0.7)) this.addPlant(pick('bush', 2), x, z, 0.75 + this.rng() * 0.5);
      else if (kind < 0.15 + wood * 0.2) this.addPlant(pick('fern', 3), x, z, 0.7 + this.rng() * 0.6);
      else this.addPlant(pick('grass', 3), x, z, 0.8 + this.rng() * 0.9);
    }
  }

  // Where the Germans are. Several points make a patrol, one point is a guard looking along yaw.
  #postSentries() {
    const trench = (from, to) => FRONT.slice(from, to).map(([x, z]) => [x, z]);
    this.posts = [
      { route: trench(1, 6) }, { route: trench(7, 12) }, { route: [[-13, 1.2]], yaw: SOUTH }, { route: [[0, -20.3]], yaw: SOUTH },
      { route: [[-24, 19], [-6, 21], [12, 20]] }, { route: [[38, 20], [52, 24], [58, 20]] },
      { route: [[47.4, -19.8]], yaw: SOUTH }, { route: [[-49.6, -14.8]], yaw: SOUTH }, { route: [[-3, -28], [-4, -48], [12, -50], [11, -37]] },
      { route: [[-20, -30], [-38, -36], [-40, -58], [-18, -54]] }, { route: [[36, -28], [40, -50], [20, -60], [16, -40]] }, { route: [[-26, -41.5]], yaw: 2.6 + Math.PI },
      { route: [[10, -70], [-12, -72], [-15, -56], [11, -52]] }, { route: [[-33, -6], [-31, -20], [-20, -16]] },
    ];
  }
}

const reaches = new Map();
function reachOf(model) {
  if (!reaches.has(model)) reaches.set(model, Math.max(0.5, ...(SOLIDS[model]?.boxes ?? []).map((b) => Math.hypot(Math.max(-b[0], b[1]), Math.max(-b[4], b[5])))));
  return reaches.get(model);
}
