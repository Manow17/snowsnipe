// The snowy spruce forest: hideouts round the edge, cracks in the snow, wooden screens to
// aim through, dirt banks with ferns and grass, and trees everywhere.

import { fbm, lerp, noise2, smoothstep } from './noise.js';
import { World, distToPath } from './world.js';

const HIDEOUTS = 8, CRACKS = 13, SCREENS = 9, LOGS = 20;

export class ForestWorld extends World {
  constructor() {
    super(4207);
    this.build();
  }

  baseHeight(x, z) {
    const r = Math.hypot(x, z);
    let h = 3.6 * fbm(x / 52, z / 52, 3, this.seed) + 0.8 * fbm(x / 15, z / 15, 2, this.seed + 5);
    h += 0.12 * noise2(x / 2.7, z / 2.7, this.seed + 9);
    h = lerp(0, h, smoothstep(6, 22, r));
    const ridge = 0.75 + 0.45 * noise2(x / 30, z / 30, this.seed + 21);
    h += 30 * ridge * Math.pow(smoothstep(88, 175, r), 1.05) + 5 * smoothstep(88, 98, r);
    return h;
  }

  carve(x, z, h) {
    for (const spot of this.hideouts) {
      const d = Math.hypot(x - spot.x, z - spot.z);
      if (d < 9) h = lerp(spot.y - 0.35, h, smoothstep(3.2, 9, d));
    }
    return super.carve(x, z, h);
  }

  // Bare earth where the snow has slid away. The clearing round the campfire stays white.
  dirt(x, z) {
    const patch = smoothstep(0.1, 0.4, fbm(x / 11, z / 11, 3, this.seed + 60));
    return patch * smoothstep(7, 14, Math.hypot(x, z));
  }

  plan() {
    this.lanes = Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI + this.rng() * 0.3;
      return { nx: Math.cos(a), nz: Math.sin(a), off: (this.rng() - 0.5) * 70, width: 2.4 + this.rng() * 1.8 };
    });
    const kinds = ['leanto', 'stones', 'log', 'den'];
    this.hideouts = Array.from({ length: HIDEOUTS }, (_, i) => {
      const a = (i / HIDEOUTS) * Math.PI * 2 + 0.2 + (this.rng() - 0.5) * 0.35, r = 60 + this.rng() * 19;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      // yaw uses the camera convention: forward = (-sin yaw, -cos yaw), looking to the centre
      return { x, z, y: 0, yaw: Math.atan2(x, z), kind: kinds[i % kinds.length] };
    });
    this.#placeCracks();
    this.stage = { x: 0, z: 0, turn: -0.28 };
  }

  #placeCracks() {
    for (let guard = 0; this.cracks.length < CRACKS && guard < 400; guard++) {
      const a = this.rng() * Math.PI * 2, r = 15 + Math.sqrt(this.rng()) * 62;
      const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
      if (this.hideouts.some((s) => Math.hypot(s.x - cx, s.z - cz) < 19)) continue;
      if (this.cracks.some((c) => Math.hypot(c.cx - cx, c.cz - cz) < 21)) continue;
      const length = 15 + this.rng() * 11, steps = 6;
      let dir = this.rng() * Math.PI * 2;
      const pts = [[0, 0]];
      for (let i = 0; i < steps; i++) {
        dir += (this.rng() - 0.5) * 1.15;
        const [px, pz] = pts[pts.length - 1];
        pts.push([px + (Math.cos(dir) * length) / steps, pz + (Math.sin(dir) * length) / steps]);
      }
      const mid = (k) => pts.reduce((s, p) => s + p[k], 0) / pts.length;
      const mx = mid(0), mz = mid(1);
      this.cracks.push({
        cx, cz, reach: 17, pts: pts.map(([x, z]) => [x - mx + cx, z - mz + cz]),
        width: 1.55 + this.rng() * 0.45, depth: 1.4 + this.rng() * 0.35,
      });
    }
  }

  dress() {
    this.#dressHideouts();
    this.#dressCracks();
    this.#placeScreens();
    this.#scatterRocksAndLogs();
    this.#plantTrees();
    this.#growPlants();
    this.addProp('campfire', 0, 0);
    this.addFire(0, 0, { lift: 0.06, size: 1 });
  }

  #spruce(x, z, height) { return this.addTree(x, z, 'spruce', height, 0.17 + height * 0.0165); }
  #young(x, z, height) { return this.addTree(x, z, 'young', height, 0.09); }

  // Each spawn is a little pocket: young spruces round the back and sides, cover in front.
  #dressHideouts() {
    for (const s of this.hideouts) {
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
      const at = (f, r) => [s.x + fx * f + rx * r, s.z + fz * f + rz * r];
      for (let i = 0; i < 13; i++) {
        const a = lerp(0.62, Math.PI * 2 - 0.62, i / 12), rad = 4.1 + this.rng() * 1.2;
        const [x, z] = at(Math.cos(a) * rad, Math.sin(a) * rad);
        if (i % 4 === 1) this.#spruce(x, z, 9 + this.rng() * 4); else this.#young(x, z, 2.6 + this.rng() * 1.4);
      }
      if (s.kind === 'log') this.addLog(...at(2.6, 0.2), s.yaw + Math.PI / 2, 4.4, 0.42);
      if (s.kind === 'stones') {
        for (const a of [-0.95, -0.47, 0.47, 0.95]) this.addRock(...at(Math.cos(a) * 3, Math.sin(a) * 3), 0.7 + this.rng() * 0.35, 0.95);
      }
      if (s.kind === 'leanto') {
        this.addProp('leanto', s.x, s.z, { turn: s.yaw, y: s.y - 0.4 });
        this.addProp('screen0', ...at(2.7, 0), { turn: s.yaw });
      }
      if (s.kind === 'den') {
        this.addProp('den', s.x, s.z, { turn: s.yaw, y: s.y - 0.4 });
        this.addRock(...at(2.8, 1.5), 0.95, 0.85);
        this.addRock(...at(2.7, -1.7), 0.75, 0.9);
      }
    }
  }

  // Jagged stones along the lip of every crack give you something to peek past.
  #dressCracks() {
    for (const c of this.cracks) {
      for (let i = 1; i < c.pts.length - 1; i++) {
        const [x0, z0] = c.pts[i - 1], [x1, z1] = c.pts[i + 1], len = Math.hypot(x1 - x0, z1 - z0) || 1;
        const off = c.width * 1.22 * (this.rng() < 0.5 ? 1 : -1);
        this.addRock(c.pts[i][0] - ((z1 - z0) / len) * off, c.pts[i][1] + ((x1 - x0) / len) * off, 0.42 + this.rng() * 0.4, 0.85);
      }
    }
  }

  // Log walls with a low gap for lying down and a high one for crouching, facing the middle.
  #placeScreens() {
    this.screens = [];
    for (let guard = 0; this.screens.length < SCREENS && guard < 500; guard++) {
      const a = this.rng() * Math.PI * 2, r = 20 + Math.sqrt(this.rng()) * 55;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!this.#isOpen(x, z, 2.6, 9) || this.screens.some((s) => Math.hypot(s.x - x, s.z - z) < 20)) continue;
      if (this.normal(x, z)[1] < 0.985) continue;
      const turn = Math.atan2(x, z) + (this.rng() - 0.5) * 0.9;
      this.screens.push(this.addProp('screen0', x, z, { turn, y: this.height(x, z) - 0.04 }));
    }
  }

  #isOpen(x, z, crackGap, hideoutGap) {
    if (Math.hypot(x, z) < 11) return false;
    if (this.hideouts.some((s) => Math.hypot(s.x - x, s.z - z) < hideoutGap)) return false;
    // Keep the line of fire in front of every screen clear.
    if (this.screens?.some((s) => {
      const dx = x - s.x, dz = z - s.z, ahead = -dx * Math.sin(s.turn) - dz * Math.cos(s.turn), side = Math.abs(dx * Math.cos(s.turn) - dz * Math.sin(s.turn));
      return ahead > -3 && ahead < 26 && side < 1.6 + Math.max(0, ahead) * 0.12;
    })) return false;
    return !this.cracks.some((c) => Math.hypot(c.cx - x, c.cz - z) < c.reach + 3 && distToPath(c.pts, x, z).d < c.width + crackGap);
  }

  #scatterRocksAndLogs() {
    for (let i = 0; i < 90; i++) {
      const a = this.rng() * Math.PI * 2, r = 12 + Math.sqrt(this.rng()) * 76;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!this.#isOpen(x, z, 1.4, 7)) continue;
      const big = this.rng();
      this.addRock(x, z, big > 0.82 ? 1.5 + this.rng() * 0.9 : 0.5 + this.rng() * 0.6, 0.8);
      if (big > 0.6) this.addRock(x + 1.1 + this.rng(), z + this.rng() - 0.5, 0.4 + this.rng() * 0.3, 0.7);
    }
    for (let i = 0, logs = 0; i < 80 && logs < LOGS; i++) {
      const a = this.rng() * Math.PI * 2, r = 14 + Math.sqrt(this.rng()) * 70;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!this.#isOpen(x, z, 3.4, 8)) continue;
      this.addLog(x, z, this.rng() * Math.PI, 3.5 + this.rng() * 3, 0.3 + this.rng() * 0.16);
      logs++;
    }
  }

  #plantTrees() {
    const step = 3.5, reach = 108;
    const taken = this.trees.map((t) => [t.x, t.z]);
    for (let gx = -reach; gx <= reach; gx += step) {
      for (let gz = -reach; gz <= reach; gz += step) {
        const x = gx + (this.rng() - 0.5) * step * 0.95, z = gz + (this.rng() - 0.5) * step * 0.95;
        const roll = this.rng(), size = this.rng(), r = Math.hypot(x, z);
        if (r > reach || !this.#isOpen(x, z, 0.9, 6)) continue;
        const thick = smoothstep(-0.5, 0.45, noise2(x / 21, z / 21, this.seed + 40));
        if (roll > (r > 88 ? 0.5 : 0.1 + 0.42 * thick)) continue;
        if (r < 86 && this.lanes.some((l) => Math.abs(l.nx * x + l.nz * z - l.off) < l.width)) continue;
        if (taken.some(([tx, tz]) => (tx - x) ** 2 + (tz - z) ** 2 < 5)) continue;
        if (this.props.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (Math.min(2.4, p.scale[0]) + 0.6) ** 2)) continue;
        taken.push([x, z]);
        if (r < 88 && size < 0.24) this.#young(x, z, 1.7 + this.rng() * 1.9);
        else if (r < 88 && size > 0.97) this.addProp('stump0', x, z, { turn: this.rng() * 6.28 });
        else this.#spruce(x, z, 8.5 + size * 7);
      }
    }
  }

  // Grass and ferns love bare earth and tree roots; bushes make soft cover on the banks.
  #growPlants() {
    const pick = (name, count) => `${name}${Math.floor(this.rng() * count)}`;
    const free = (x, z) => !this.trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 0.36);
    for (let i = 0; i < 15000; i++) {
      const a = this.rng() * Math.PI * 2, r = 5 + Math.sqrt(this.rng()) * 90;
      const x = Math.cos(a) * r, z = Math.sin(a) * r, roll = this.rng(), dirt = this.dirt(x, z);
      if (dirt < 0.25 && roll > 0.05) continue;
      if (roll < 0.035 && this.#isOpen(x, z, 0.4, 4) && free(x, z)) this.addPlant(pick('bush', 2), x, z, 0.75 + this.rng() * 0.5);
      else if (roll < 0.2) this.addPlant(pick('fern', 3), x, z, 0.8 + this.rng() * 0.7);
      else if (roll < 0.85) this.addPlant(pick('grass', 3), x, z, 0.7 + this.rng() * 0.8);
    }
    for (const t of this.trees) {
      for (let i = t.kind === 'young' ? 1 : 3; i > 0; i--) {
        const a = this.rng() * Math.PI * 2, d = t.r + 0.2 + this.rng() * 0.8;
        this.addPlant(this.rng() < 0.4 ? pick('fern', 3) : pick('grass', 3), t.x + Math.cos(a) * d, t.z + Math.sin(a) * d, 0.7 + this.rng() * 0.5);
      }
    }
  }
}
