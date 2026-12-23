// Anyone in the match: you, your friend, the practice bot or a German. Keeps their health and
// wounds, plays back their moves, and owns their body.

import * as THREE from 'three';
import { HEALTH, TIMING } from '../shared/config.js';
import { Avatar } from '../character/avatar.js';
import { STEPS } from '../character/bandaging.js';
import { Ragdoll } from '../character/ragdoll.js';
import { Remote } from '../net/remote.js';

const shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

export class Fighter {
  kills = 0;
  soldier = false;
  avatar = null;
  remote = new Remote();

  constructor(info) { Object.assign(this, info); }

  // A fresh body on a map. mine: only its legs and shadow are drawn, the viewmodel does the rest.
  enter(level, spawn, { mine = false, bandages, onStep }) {
    this.leave();
    Object.assign(this, { level, mine, bandages, hp: HEALTH.max, wounds: [], bandage: null, alive: true, ragdoll: null, last: null });
    this.avatar = new Avatar(this.look, level.world);
    level.scene.add(this.avatar.object);
    this.remote.reset(spawn);
    if (mine) {
      for (const part of ['arms', 'head']) this.avatar.rig.setGhost(part, true);
      this.avatar.hideGun(shadowOnly);
    } else {
      this.avatar.onStep = (s) => onStep(this, s);
    }
  }

  leave() {
    this.avatar?.dispose();
    this.avatar = this.ragdoll = null;
  }

  get debuffs() {
    const leg = this.wounds.find((w) => w.part === 'leg');
    return { legHurt: leg ? leg.bone.at(-1) : null, armHurt: this.wounds.some((w) => w.part === 'arm'), bandage: this.bandage };
  }

  // Follows the network. Your own body is posed by the controller instead.
  update(dt) {
    if (this.ragdoll) return this.ragdoll.update(dt);
    this.last = this.remote.sample();
    this.avatar.update(dt, { ...this.last, ...this.debuffs });
  }

  wrap(bone) { this.bandage = { bone, t: 0, p: this.wounds.at(-1)?.p ?? [0, 0, 0], bag: false, cloth: false }; }

  // Moves the bandaging on; says when the bag opens and when the cloth starts winding.
  tickBandage(dt, onSound) {
    const b = this.bandage;
    if (!b) return;
    b.t = Math.min(1, b.t + dt / TIMING.bandage);
    if (!b.bag && b.t > STEPS.lift[0]) { b.bag = true; onSound('bag_open', 0.8); }
    if (!b.cloth && b.t > STEPS.wind[0]) { b.cloth = true; onSound('cloth_wrap', 0.9); }
  }

  healed({ hp, bandages, bone, wounds }) {
    const at = this.wounds.at(-1)?.p ?? [0, 0, 0];
    Object.assign(this, { hp, bandages, bandage: null, wounds: this.wounds.slice(0, wounds.length) });
    this.avatar.rig.addBandage(bone, at);
    return at;
  }

  // Goes limp. shot: the way the bullet flew and the bone it hit.
  die(velocity, shot) {
    this.alive = false;
    this.bandage = null;
    if (this.mine) {
      for (const part of ['body', 'arms', 'head']) this.avatar.rig.setGhost(part, false);
      this.avatar.showGun();
    }
    this.ragdoll = new Ragdoll(this.avatar, this.level.world, { velocity, ...shot });
    return this.ragdoll;
  }
}
