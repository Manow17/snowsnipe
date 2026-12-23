// Practice opponent. It plays by the same rules and through the same room API as a person.

import { BULLET, DEFAULT_LOOKS, FLAG, MOVE, STANCE, STANCES, TIMING } from '../shared/config.js';
import { clamp, damp } from '../shared/noise.js';
import { rayCapsule } from '../shared/world.js';

const NAMES = ['Goofbert', 'Wonkyeye', 'Dumbo Dan', 'Sir Teeth', 'Gary'];
const SPREAD = 0.0068;

// Where a hit lands on the target's body, in bone-local space.
const SPOTS = {
  head: { bone: 'head', p: [0.03, 0.27, 0.15], n: [0, 0.2, 0.98] },
  torso: { bone: 'chest', p: [0.07, 0.12, 0.15], n: [0, 0, 1] },
  arm: { bone: 'foreArmL', p: [0.12, 0.05, 0], n: [0, 1, 0] },
  leg: { bone: 'thighR', p: [0, -0.18, 0.1], n: [0, 0, 1] },
};

let nextBot = -1;

export class Bot {
  bot = true;
  ready = true;
  kills = 0;
  pose = 'ready';

  constructor(room, world) {
    this.room = room;
    this.world = world;
    this.id = nextBot--;
    this.name = NAMES[Math.floor(Math.random() * NAMES.length)];
    this.look = DEFAULT_LOOKS[1];
  }

  spawn([x, y, z, yaw]) {
    Object.assign(this, {
      pos: { x, y, z }, yaw, pitch: 0, stance: STANCE.stand, vel: [0, 0], goal: null, mode: 'roam',
      seen: 0, aim: 0, scoped: false, lookTimer: 0, stuck: 0, calm: 1.5, pending: null, shots: 0, bolt: 0, sendTimer: 0,
      wantYaw: yaw, wantPitch: 0, sprint: false,
    });
  }

  hear(shooter) {
    if (!shooter.state || this.mode === 'flee') return;
    this.#face(shooter.state, 0.3);
    this.calm = 1;
  }

  hurt() {
    this.mode = 'flee';
    this.goal = this.#hidingSpot();
    this.calm = 5;
  }

  think(dt) {
    if (!this.alive || !this.pos) return;
    this.bolt -= dt;
    const foe = this.room.opponent(this);
    const live = this.room.phase === 'live' && foe?.alive && foe.state;
    this.#resolvePending(dt);

    this.lookTimer -= dt;
    if (this.lookTimer <= 0) {
      this.lookTimer = 0.2;
      this.spotted = live ? this.#spot(foe.state) : false;
    }
    this.seen = clamp(this.seen + (this.spotted ? dt : -dt * 0.6), 0, 3);

    if (live && this.mode !== 'flee' && this.seen > 0.7) this.mode = 'fight';
    else if (this.mode === 'fight' && this.seen <= 0) this.mode = 'roam';

    if (this.mode === 'fight' && live) this.#fight(foe.state, dt);
    else this.#travel(dt);
    this.#move(dt);

    this.yaw += wrap(this.wantYaw - this.yaw) * damp(this.scoped ? 4.5 : 6, dt);
    this.pitch += (this.wantPitch - this.pitch) * damp(5, dt);
    this.sendTimer -= dt;
    if (this.sendTimer <= 0) {
      this.sendTimer = 1 / 20;
      this.#sendState();
    }
  }

  // ---------------------------------------------------------------- behaviour

  #travel(dt) {
    this.scoped = false;
    this.aim = 0;
    this.calm -= dt;
    const fleeing = this.mode === 'flee';
    if (!this.goal) this.goal = this.#nextGoal();
    const dx = this.goal.x - this.pos.x, dz = this.goal.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.6 || this.stuck > 1.6) {
      this.vel = [0, 0];
      this.sprint = false;
      this.stance = STANCE.crouch;
      if (fleeing) {
        this.room.bandage(this, true);
        if (!this.bandaging && this.calm < 0) { this.mode = 'roam'; this.goal = null; }
        return;
      }
      if (this.calm < 0 || this.stuck > 1.6) {
        this.goal = this.#nextGoal();
        this.calm = 2 + Math.random() * 4;
        this.stuck = 0;
      } else {
        this.wantYaw += Math.sin(Date.now() / 900) * 0.02;
        this.wantPitch = 0;
      }
      return;
    }
    this.sprint = fleeing || dist > 28;
    this.stance = !fleeing && dist < 7 ? STANCE.crouch : STANCE.stand;
    const speed = this.sprint ? MOVE.sprint * 0.9 : STANCES[this.stance].speed;
    const weave = Math.sin(Date.now() / 1300 + this.id) * 0.3 + (this.stuck > 0.4 ? 1.2 : 0);
    const a = Math.atan2(-dx, -dz) + weave;
    this.vel = [-Math.sin(a) * speed, -Math.cos(a) * speed];
    this.wantYaw = a;
    this.wantPitch = 0;
  }

  #fight(foe, dt) {
    this.sprint = false;
    this.vel = [0, 0];
    this.stance = STANCE.crouch;
    this.scoped = true;
    this.#face(foe, 0);
    const steady = Math.abs(wrap(this.wantYaw - this.yaw)) < 0.012;
    this.aim = this.spotted && steady ? this.aim + dt : Math.max(0, this.aim - dt);
    if (this.aim > 0.9 + Math.random() * 1.3 && this.bolt <= 0) this.#shoot(foe);
  }

  #shoot(foe) {
    this.bolt = TIMING.bolt + 0.5 + Math.random();
    this.aim = 0;
    this.shots++;
    const o = this.#eye();
    const wobble = SPREAD * (this.wounds.length ? 1.7 : 1);
    const yaw = this.yaw + gauss() * wobble, pitch = this.pitch + gauss() * wobble;
    const d = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    const shot = this.shots;
    this.room.fire(this, { o, d, shot });
    const wall = this.world.raycast(o, d, BULLET.range);
    const struck = strikeBody(o, d, foe);
    if (struck && (!wall || struck.t < wall.t)) {
      const { bone, p, n } = SPOTS[struck.part];
      this.pending = { left: struck.t / BULLET.speed, msg: { shot, part: struck.part, bone, p, n, dir: d } };
    }
    if (Math.random() < 0.4) { this.mode = 'roam'; this.goal = this.#hidingSpot(); this.seen = 0; }
  }

  #resolvePending(dt) {
    if (!this.pending) return;
    this.pending.left -= dt;
    if (this.pending.left > 0) return;
    const { msg } = this.pending;
    this.pending = null;
    this.room.hit(this, msg);
  }

  #spot(foe) {
    const [x, y, z] = foe;
    const flags = foe[5] | 0, stance = (foe[5] >> 8) & 3;
    const dist = Math.hypot(x - this.pos.x, z - this.pos.z);
    let range = [85, 48, 17][stance];
    if (flags & FLAG.sprint) range = 110;
    else if (flags & FLAG.moving) range *= 1.2;
    if (dist > range) return false;
    const bearing = Math.atan2(-(x - this.pos.x), -(z - this.pos.z));
    if (dist > 9 && Math.abs(wrap(bearing - this.yaw)) > 1.15) return false;
    return this.world.canSee(this.#eye(), [x, y + STANCES[stance].eye - 0.1, z]);
  }

  #face([x, y, z, , , flags], sloppy) {
    const eye = this.#eye();
    const chest = y + STANCES[(flags >> 8) & 3].eye - 0.28;
    const dx = x - eye[0], dz = z - eye[2];
    this.wantYaw = Math.atan2(-dx, -dz) + (Math.random() - 0.5) * sloppy;
    this.wantPitch = Math.atan2(chest - eye[1], Math.hypot(dx, dz));
  }

  #nextGoal() {
    const { cracks, hideouts } = this.world;
    const foe = this.room.opponent(this)?.state;
    if (foe && Math.random() < 0.45) {
      const a = Math.random() * Math.PI * 2, r = 22 + Math.random() * 22;
      return this.#clampGoal(foe[0] + Math.cos(a) * r, foe[2] + Math.sin(a) * r);
    }
    if (Math.random() < 0.6) {
      const c = cracks[Math.floor(Math.random() * cracks.length)];
      return { x: c.pts[1][0], z: c.pts[1][1] };
    }
    const h = hideouts[Math.floor(Math.random() * hideouts.length)];
    return { x: h.x, z: h.z };
  }

  #hidingSpot() {
    const spots = [...this.world.cracks.map((c) => ({ x: c.pts[2][0], z: c.pts[2][1] })), ...this.world.hideouts];
    const near = (s) => Math.hypot(s.x - this.pos.x, s.z - this.pos.z);
    return spots.filter((s) => near(s) > 5).sort((a, b) => near(a) - near(b))[Math.floor(Math.random() * 2)];
  }

  #clampGoal(x, z) {
    const r = Math.hypot(x, z), k = r > 82 ? 82 / r : 1;
    return { x: x * k, z: z * k };
  }

  // ---------------------------------------------------------------- body

  #move(dt) {
    const { pos, world } = this;
    const ox = pos.x, oz = pos.z;
    const speed = Math.hypot(...this.vel);
    pos.x += this.vel[0] * dt;
    pos.z += this.vel[1] * dt;
    world.collide(pos, MOVE.radius);
    pos.y = world.ground(pos.x, pos.z, pos.y + 0.6);
    const moved = Math.hypot(pos.x - ox, pos.z - oz);
    this.stuck = speed > 0.1 && moved < speed * dt * 0.4 ? this.stuck + dt : Math.max(0, this.stuck - dt * 0.5);
  }

  #eye() { return [this.pos.x, this.pos.y + STANCES[this.stance].eye, this.pos.z]; }

  #sendState() {
    const moving = Math.hypot(...this.vel) > 0.1;
    const flags = (this.sprint && moving ? FLAG.sprint : 0) | (this.scoped ? FLAG.scoped : 0)
      | (this.bandaging ? FLAG.bandage : 0) | (moving ? FLAG.moving : 0) | (this.stance << 8);
    const s = [this.pos.x, this.pos.y, this.pos.z, this.yaw, this.pitch, flags, this.vel[0], this.vel[1], 0, 0]
      .map((v) => Math.round(v * 1000) / 1000);
    this.state = s;
    this.room.broadcast({ t: 's', id: this.id, s });
  }
}

// Rough capsules for whichever stance the target is in.
function strikeBody(o, d, [x, y, z, yaw, , flags]) {
  const stance = (flags >> 8) & 3;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const at = (f, h) => [x + fx * f, y + h, z + fz * f];
  const shapes = [
    [['head', at(0, 1.52), at(0, 1.66), 0.17], ['torso', at(0, 0.98), at(0, 1.32), 0.2], ['leg', at(0, 0.1), at(0, 0.85), 0.16]],
    [['head', at(0.1, 0.95), at(0.1, 1.1), 0.17], ['torso', at(0, 0.5), at(0, 0.8), 0.22], ['leg', at(0.1, 0.12), at(0, 0.45), 0.2]],
    [['head', at(0.1, 0.28), at(0.1, 0.36), 0.16], ['torso', at(-0.25, 0.2), at(-0.7, 0.18), 0.18], ['leg', at(-0.85, 0.12), at(-1.5, 0.1), 0.14]],
  ][stance];
  let best = null;
  for (const [part, a, b, r] of shapes) {
    const t = rayCapsule(o, d, a, b, r);
    if (t > 0 && (!best || t < best.t)) best = { t, part };
  }
  if (best?.part === 'torso' && Math.random() < 0.35) best.part = 'arm';
  return best;
}

const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(Math.random() * Math.PI * 2);
