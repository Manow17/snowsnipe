// Your practice opponent in a duel: roams between hiding places, hunts, shoots, flees and bandages.

import { DEFAULT_LOOKS, MOVE, STANCE, STANCES } from '../shared/config.js';
import { Gunman, pickOne } from './gunman.js';

const NAMES = ['Goofbert', 'Wonkyeye', 'Dumbo Dan', 'Sir Teeth', 'Gary'];

export class Bot extends Gunman {
  ready = true;
  pose = 'ready';

  constructor(room, world) {
    super(room, world, { name: pickOne(NAMES), look: DEFAULT_LOOKS[1], spread: 0.0068 });
  }

  spawn(at) {
    super.spawn(at);
    Object.assign(this, { mode: 'roam', calm: 1.5, patience: 1.5 });
  }

  hear(shooter) {
    if (!shooter.state || this.mode === 'flee') return;
    this.face(shooter.state, 0.3);
    this.calm = 1;
  }

  hurt() {
    this.mode = 'flee';
    this.walkTo(this.#hidingSpot());
    this.calm = 5;
  }

  act(dt) {
    if (this.mode !== 'flee' && this.target && this.seen > 0.7) this.mode = 'fight';
    else if (this.mode === 'fight' && this.seen <= 0) this.mode = 'roam';

    if (this.mode === 'fight' && this.target) {
      this.stance = STANCE.crouch;
      if (!this.takeAim(this.target.state, dt, this.patience)) return;
      this.patience = 0.9 + Math.random() * 1.3;
      if (Math.random() < 0.4) { this.mode = 'roam'; this.walkTo(this.#hidingSpot()); this.seen = 0; }
      return;
    }
    this.scoped = false;
    this.aim = 0;
    this.calm -= dt;
    const fleeing = this.mode === 'flee';
    if (!this.arrived) {
      this.sprint = fleeing || this.path.length > 5;
      this.stance = STANCE.stand;
      return this.follow(this.sprint ? MOVE.sprint * 0.9 : STANCES[0].speed);
    }
    this.halt();
    this.stance = STANCE.crouch;
    this.wantYaw += Math.sin(this.calm * 1.1) * 0.02;
    if (fleeing) {
      this.room.bandage(this, true);
      if (this.bandaging) return;
    }
    if (this.calm > 0) return;
    this.mode = 'roam';
    this.calm = 2 + Math.random() * 4;
    this.walkTo(this.#nextGoal());
  }

  #nextGoal() {
    const { cracks, hideouts } = this.world, foe = this.room.foes(this)[0]?.state;
    if (foe && Math.random() < 0.45) {
      const a = Math.random() * Math.PI * 2, r = 22 + Math.random() * 22;
      return { x: foe[0] + Math.cos(a) * r, z: foe[2] + Math.sin(a) * r };
    }
    if (Math.random() < 0.6) return spotIn(pickOne(cracks));
    return pickOne(hideouts);
  }

  #hidingSpot() {
    const near = (s) => Math.hypot(s.x - this.pos.x, s.z - this.pos.z);
    const spots = [...this.world.cracks.map(spotIn), ...this.world.hideouts].filter((s) => near(s) > 5).sort((a, b) => near(a) - near(b));
    return spots[Math.floor(Math.random() * 2)];
  }
}

const spotIn = (crack) => { const [x, z] = crack.pts[1 + Math.floor(Math.random() * (crack.pts.length - 2))]; return { x, z }; };
