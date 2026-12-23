// The body every computer-controlled fighter shares: eyes, legs and a rifle. It plays by the
// same rules and through the same room API as a person. Subclasses decide what to do with it.

import { BULLET, FLAG, MOVE, STANCE, STANCES, TIMING } from '../shared/config.js';
import { clamp, damp } from '../shared/noise.js';
import { rayCapsule } from '../shared/world.js';
import { navOf } from './nav.js';

// Where a hit lands on the target's body, in bone-local space.
const SPOTS = {
  head: { bone: 'head', p: [0.03, 0.27, 0.15], n: [0, 0.2, 0.98] },
  torso: { bone: 'chest', p: [0.07, 0.12, 0.15], n: [0, 0, 1] },
  arm: { bone: 'foreArmL', p: [0.12, 0.05, 0], n: [0, 1, 0] },
  leg: { bone: 'thighR', p: [0, -0.18, 0.1], n: [0, 0, 1] },
};

let nextId = -1;

export class Gunman {
  bot = true;
  kills = 0;

  constructor(room, world, { name, look, spread, luck = 1, sight = 1 }) {
    Object.assign(this, { room, world, name, look, spread, luck, sight, id: nextId-- });
    this.nav = navOf(world);
  }

  spawn([x, y, z, yaw]) {
    Object.assign(this, {
      pos: { x, y, z }, yaw, pitch: 0, wantYaw: yaw, wantPitch: 0, stance: STANCE.stand, sprint: false, scoped: false, vel: [0, 0],
      path: [], stuck: 0, aim: 0, bolt: 0, shots: 0, pending: null, lookTimer: Math.random() * 0.2, seen: 0, target: null, spotted: false,
    });
    this.pack();
  }

  // Runs every tick: look, let the subclass decide, then move.
  think(dt) {
    if (!this.alive || !this.pos) return;
    this.bolt -= dt;
    this.#resolvePending(dt);
    this.#look(dt);
    this.act(dt);
    this.#move(dt);
    this.yaw += wrap(this.wantYaw - this.yaw) * damp(this.scoped ? 4.5 : 6, dt);
    this.pitch += (this.wantPitch - this.pitch) * damp(5, dt);
    this.pack();
  }

  // ---------------------------------------------------------------- senses

  // target is whoever is easiest to see; seen builds up while they are in view, faster up close.
  #look(dt) {
    this.lookTimer -= dt;
    if (this.lookTimer <= 0) {
      this.lookTimer = 0.2;
      let best = 0;
      this.spotted = false;
      for (const foe of this.room.foes(this)) {
        const clarity = foe.state ? this.#clarity(foe.state) : 0;
        if (clarity <= best) continue;
        best = clarity;
        this.target = foe;
        this.spotted = true;
      }
      this.clarity = best;
    }
    if (!this.target?.alive) this.target = null;
    this.seen = clamp(this.seen + (this.spotted ? dt * (0.6 + this.clarity * 2.4) : -dt * 0.5), 0, 3);
  }

  // 0 when hidden, up to 1 when right in front. Standing and running give you away; lying down hides you.
  #clarity(foe) {
    const [x, y, z] = foe, flags = foe[5] | 0, stance = (flags >> 8) & 3;
    const dist = Math.hypot(x - this.pos.x, z - this.pos.z);
    let range = [85, 48, 17][stance];
    if (flags & FLAG.sprint) range = 110;
    else if (flags & FLAG.moving) range *= 1.2;
    range *= this.sight;
    if (dist > range) return 0;
    const bearing = Math.atan2(-(x - this.pos.x), -(z - this.pos.z));
    if (dist > 5 && Math.abs(wrap(bearing - this.yaw)) > 1.15) return 0;
    return this.world.canSee(this.eye(), [x, y + STANCES[stance].eye - 0.1, z]) ? 1 - (dist / range) * 0.85 : 0;
  }

  eye() { return [this.pos.x, this.pos.y + STANCES[this.stance].eye, this.pos.z]; }

  face([x, y, z, , , flags], sloppy = 0) {
    const eye = this.eye(), dx = x - eye[0], dz = z - eye[2];
    this.wantYaw = Math.atan2(-dx, -dz) + (Math.random() - 0.5) * sloppy;
    this.wantPitch = Math.atan2(y + STANCES[(flags >> 8) & 3].eye - 0.28 - eye[1], Math.hypot(dx, dz));
  }

  // ---------------------------------------------------------------- legs

  walkTo(spot) {
    this.path = this.nav.route(this.pos, spot);
    this.stuck = 0;
  }

  get arrived() { return this.path.length === 0; }

  halt() {
    this.vel = [0, 0];
    this.sprint = false;
  }

  // Heads for the next point on the path at the given speed.
  follow(speed) {
    while (this.path.length && Math.hypot(this.path[0].x - this.pos.x, this.path[0].z - this.pos.z) < 0.7) this.path.shift();
    if (!this.path.length) return this.halt();
    const dx = this.path[0].x - this.pos.x, dz = this.path[0].z - this.pos.z, long = Math.hypot(dx, dz);
    this.vel = [(dx / long) * speed, (dz / long) * speed];
    this.wantYaw = Math.atan2(-dx, -dz);
    this.wantPitch = 0;
    if (this.stuck > 1.2) this.walkTo(this.path.at(-1));
  }

  #move(dt) {
    const { pos, world } = this, ox = pos.x, oz = pos.z, speed = Math.hypot(...this.vel);
    pos.x += this.vel[0] * dt;
    pos.z += this.vel[1] * dt;
    world.collide(pos, MOVE.radius);
    pos.y = world.ground(pos.x, pos.z, pos.y + 0.6);
    const moved = Math.hypot(pos.x - ox, pos.z - oz);
    this.stuck = speed > 0.1 && moved < speed * dt * 0.4 ? this.stuck + dt : Math.max(0, this.stuck - dt * 0.5);
  }

  // ---------------------------------------------------------------- rifle

  // Holds still on the target and fires once the aim has settled for `patience` seconds.
  takeAim(foe, dt, patience) {
    this.halt();
    this.scoped = true;
    this.face(foe);
    const steady = Math.abs(wrap(this.wantYaw - this.yaw)) < 0.012;
    this.aim = this.spotted && steady ? this.aim + dt : Math.max(0, this.aim - dt);
    if (this.aim < patience || this.bolt > 0) return false;
    this.#shoot(foe);
    return true;
  }

  #shoot(foe) {
    this.bolt = TIMING.bolt + 0.5 + Math.random();
    this.aim = 0;
    const shot = ++this.shots, o = this.eye(), wobble = this.spread * (this.wounds.length ? 1.7 : 1);
    const yaw = this.yaw + gauss() * wobble, pitch = this.pitch + gauss() * wobble;
    const d = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    this.room.fire(this, { o, d, shot });
    const struck = strikeBody(o, d, foe), wall = this.world.raycast(o, d, BULLET.range);
    if (!struck || (wall && wall.t < struck.t)) return;
    // Lucky headshots are only as common as this gunman deserves.
    const part = struck.part === 'head' && Math.random() > this.luck ? 'torso' : struck.part;
    this.pending = { left: struck.t / BULLET.speed, msg: { shot, target: this.target.id, part, ...SPOTS[part], dir: d } };
  }

  #resolvePending(dt) {
    if (!this.pending) return;
    this.pending.left -= dt;
    if (this.pending.left > 0) return;
    const { msg } = this.pending;
    this.pending = null;
    this.room.hit(this, msg);
  }

  // ---------------------------------------------------------------- what others see

  pack() {
    const moving = Math.hypot(...this.vel) > 0.1;
    const flags = (this.sprint && moving ? FLAG.sprint : 0) | (this.scoped ? FLAG.scoped : 0)
      | (this.bandaging ? FLAG.bandage : 0) | (moving ? FLAG.moving : 0) | (this.stance << 8);
    this.state = [this.pos.x, this.pos.y, this.pos.z, this.yaw, this.pitch, flags, this.vel[0], this.vel[1], 0, 0].map((v) => Math.round(v * 1000) / 1000);
  }
}

// Rough capsules for whichever stance the target is in.
function strikeBody(o, d, [x, y, z, yaw, , flags]) {
  const stance = (flags >> 8) & 3, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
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

export const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(Math.random() * Math.PI * 2);
export const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
