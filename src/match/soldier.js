// A German on the battlefield. On duty he patrols or stands guard; a noise or a glimpse makes him
// search; a clear look starts a fight and brings his friends. Stay low and he may never know.

import { COOP, FLAG, MOVE, STANCE, STANCES } from '../shared/config.js';
import { Gunman, pickOne } from './gunman.js';

const NAMES = ['Karl', 'Otto', 'Emil', 'Kurt', 'Willi', 'Heinz', 'Paul', 'Georg', 'Anton', 'Bruno', 'Erich', 'Ludwig', 'Max', 'Fritz'];
const LOOK = { soldier: true, jacket: 'slate', hat: 'helmet', hair: 'bald', beard: 'none', extra: 'none' };
const BEARDS = ['none', 'none', 'moustache', 'goatee'];
// Metres. A rifle shot carries far, running boots do not.
const HEARS = { shot: 65, run: 13 }, SHOUT = 32;

class Soldier extends Gunman {
  constructor(room, world, post, index) {
    super(room, world, { name: NAMES[index % NAMES.length], look: { ...LOOK, beard: pickOne(BEARDS) }, spread: 0.0125, luck: 0.25, sight: 0.62 });
    this.post = post;
  }

  // Starts somewhere along his own patrol.
  report() {
    const { route, yaw } = this.post, leg = Math.floor(Math.random() * route.length), at = this.nav.nearest(...route[leg]);
    this.spawn([at.x, this.world.height(at.x, at.z), at.z, yaw ?? Math.random() * 6.28]);
    Object.assign(this, { mode: 'duty', leg, home: yaw, pause: Math.random() * 4, search: 0, last: null, patience: 1.4 });
  }

  // 0 unaware, 1 looking for you, 2 has you. Drives the warning on the player's screen.
  get alarm() { return this.mode === 'fight' ? 2 : this.mode === 'search' || this.seen > 0.35 ? 1 : 0; }

  hear(shooter) { this.#notice(shooter, HEARS.shot, 9); }

  hurt(shooter) {
    if (!shooter.state) return;
    this.seen = 2;
    this.#suspect(shooter.state, 4, true);
  }

  #notice(who, range, blur) {
    if (!this.alive || !who.state || this.mode === 'fight') return;
    if (Math.hypot(who.state[0] - this.pos.x, who.state[2] - this.pos.z) < range) this.#suspect(who.state, blur, false);
  }

  // Goes to look at roughly where he thinks somebody is.
  #suspect([x, , z], blur, run) {
    this.last = { x: x + (Math.random() - 0.5) * blur, z: z + (Math.random() - 0.5) * blur };
    if (this.mode === 'fight') return;
    this.mode = 'search';
    this.search = 11 + Math.random() * 7;
    this.sprint = run;
    this.pause = 0.5 + Math.random() * 1.2;
    this.wantYaw = Math.atan2(this.pos.x - this.last.x, this.pos.z - this.last.z);
    this.walkTo(this.last);
  }

  // The last few come looking for you, so a match never ends in an endless search.
  hunt(foe) { if (this.mode === 'duty') this.#suspect(foe.state, 16, false); }

  act(dt) {
    for (const foe of this.room.foes(this)) if (foe.state && (foe.state[5] & FLAG.sprint)) this.#notice(foe, HEARS.run, 3);

    if (this.target && this.spotted && this.seen > 0.9) {
      if (this.mode !== 'fight') this.#shout();
      this.mode = 'fight';
      this.last = { x: this.target.state[0], z: this.target.state[2] };
    }
    if (this.mode === 'fight') return this.#fight(dt);
    this.scoped = false;
    this.aim = 0;
    if (this.mode === 'search') return this.#searchAround(dt);

    // A half-seen shape is worth stopping for.
    if (this.target && this.spotted) {
      this.halt();
      return this.face(this.target.state, 0.05);
    }
    this.#patrol(dt);
  }

  #shout() {
    for (const mate of this.room.soldiers) {
      if (mate !== this && mate.alive && Math.hypot(mate.pos.x - this.pos.x, mate.pos.z - this.pos.z) < SHOUT) mate.#suspect(this.target.state, 7, true);
    }
  }

  #fight(dt) {
    if (!this.target || this.seen <= 0.05) {
      this.mode = 'duty';
      if (this.last) this.#suspect([this.last.x, 0, this.last.z], 5, true);
      return;
    }
    const { state } = this.target, dist = Math.hypot(state[0] - this.pos.x, state[2] - this.pos.z);
    // Far away he gets down on one knee behind whatever is there.
    this.stance = dist > 18 && this.world.canSee([this.pos.x, this.pos.y + STANCES[1].eye, this.pos.z], [state[0], state[1] + 0.9, state[2]]) ? STANCE.crouch : STANCE.stand;
    if (this.takeAim(state, dt, this.patience)) this.patience = 1 + Math.random() * 1.8;
  }

  #searchAround(dt) {
    this.stance = STANCE.stand;
    this.search -= dt;
    this.pause -= dt;
    if (this.pause > 0) return this.halt();
    if (this.search <= 0) {
      this.mode = 'duty';
      this.sprint = false;
      return this.walkTo(at(this.post.route[this.leg]));
    }
    if (!this.arrived) return this.follow(this.sprint ? MOVE.sprint * 0.75 : STANCES[0].speed * 0.8);
    this.sprint = false;
    this.pause = 0.8 + Math.random() * 1.6;
    this.wantYaw += (Math.random() - 0.5) * 2.4;
    if (Math.random() < 0.6) this.walkTo({ x: this.last.x + (Math.random() - 0.5) * 14, z: this.last.z + (Math.random() - 0.5) * 14 });
  }

  #patrol(dt) {
    this.stance = STANCE.stand;
    this.sprint = false;
    if (!this.arrived) return this.follow(1.45);
    this.halt();
    this.pause -= dt;
    const { route } = this.post;
    if (route.length === 1) {
      // A guard sweeps his eyes from side to side.
      this.wantYaw = this.home + Math.sin(this.pause * 0.5) * 0.7;
      return;
    }
    if (this.pause > 0) return;
    this.pause = 1.5 + Math.random() * 4;
    this.leg = (this.leg + 1) % route.length;
    this.walkTo(at(route[this.leg]));
  }
}

const at = ([x, z]) => ({ x, z });

// A different guard every match, sized to your team.
export function muster(room, world, players) {
  const posts = world.posts.map((post) => ({ post, order: Math.random() })).sort((a, b) => a.order - b.order).map((p) => p.post);
  return posts.slice(0, COOP.soldiers[Math.min(players, COOP.soldiers.length) - 1]).map((post, i) => new Soldier(room, world, post, i));
}
