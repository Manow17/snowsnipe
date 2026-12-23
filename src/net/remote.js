// Smooths another player's network states into something an avatar can play back.

import { FLAG, TIMING } from '../shared/config.js';
import { lerp } from '../shared/noise.js';

export const packFlags = (c, bandage) => (c.sprint && Math.hypot(c.vel.x, c.vel.z) > 1 ? FLAG.sprint : 0) | (c.scoped ? FLAG.scoped : 0)
  | (c.air ? FLAG.air : 0) | (c.exhausted ? FLAG.exhausted : 0) | (bandage ? FLAG.bandage : 0)
  | (Math.hypot(c.vel.x, c.vel.z) > 0.3 ? FLAG.moving : 0) | (c.stance << 8);

export class Remote {
  constructor() { this.states = []; }

  reset([x, y, z, yaw]) { this.states = [{ at: 0, s: [x, y, z, yaw, 0, 0, 0, 0, 0, 0] }]; }

  push(s) {
    this.states.push({ at: performance.now() / 1000, s });
    if (this.states.length > 40) this.states.shift();
  }

  sample() {
    const list = this.states;
    if (!list.length) return null;
    const t = performance.now() / 1000 - TIMING.interpDelay;
    let i = list.length - 1;
    while (i > 0 && list[i].at > t) i--;
    const a = list[i], b = list[i + 1] ?? a;
    const k = b === a ? 0 : Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at)));
    const mix = (n) => lerp(a.s[n], b.s[n], k);
    const turn = b.s[3] - a.s[3];
    const flags = k > 0.5 ? b.s[5] : a.s[5];
    // Nobody has sent anything for a while: stop running on the spot.
    const stale = b === a && t - a.at > 0.4;
    return {
      x: mix(0), y: mix(1), z: mix(2), yaw: a.s[3] + (turn - Math.PI * 2 * Math.round(turn / (Math.PI * 2))) * k, pitch: mix(4),
      vx: stale ? 0 : mix(6), vz: stale ? 0 : mix(7), swayX: mix(8), swayY: mix(9), stance: (flags >> 8) & 3,
      sprint: !!(flags & FLAG.sprint), scoped: !!(flags & FLAG.scoped), air: !!(flags & FLAG.air), exhausted: !!(flags & FLAG.exhausted),
    };
  }
}
