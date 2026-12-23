// The conductor: owns the map, everyone in the match, the match flow and every frame.

import * as THREE from 'three';
import { COOP, GAMES, HEALTH, STANCES, TIMING } from './shared/config.js';
import { clamp, damp } from './shared/noise.js';
import { Audio } from './engine/audio.js';
import { Renderer } from './engine/renderer.js';
import { OWN_LAYER } from './fx/particles.js';
import { LobbyStage } from './lobby-stage.js';
import { Net } from './net/net.js';
import { packFlags } from './net/remote.js';
import { Fighter } from './play/fighter.js';
import { Gunfire } from './play/gunfire.js';
import { Spectator } from './play/spectator.js';
import { Controller } from './player/controller.js';
import { Input } from './player/input.js';
import { Viewmodel } from './player/viewmodel.js';
import { UI } from './ui/ui.js';
import { levelOf } from './world/index.js';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Game {
  constructor(canvas, uiRoot) {
    this.renderer = new Renderer(canvas);
    this.audio = new Audio();
    this.input = new Input(canvas);
    this.controller = new Controller();
    this.controller.camera.layers.enable(OWN_LAYER);
    this.stage = new LobbyStage(canvas);
    this.ui = new UI(uiRoot, this);
    this.viewmodel = new Viewmodel(this.ui.look, this.renderer.scopeTarget.texture);
    this.net = new Net(this.#handlers());
    this.gunfire = new Gunfire(this);
    this.spectator = new Spectator();

    this.fighters = new Map();
    this.mode = 'menu';
    this.phase = 'lobby';
    this.watched = null;
    this.timers = [];
    this.sendIn = this.black = this.flash = this.dying = 0;
    this.#setGame('forest');
    this.stage.preview(this.ui.look);
    this.#wireController();
    this.input.onLock = (locked) => { if (this.mode === 'match' && this.phase !== 'result') this.ui.setPaused(!locked); };
    addEventListener('pointerdown', () => this.audio.start(), { once: true });
    addEventListener('keydown', () => this.audio.start(), { once: true });
  }

  get coop() { return GAMES[this.kind].coop; }
  get me() { return this.fighters.get(this.net.id); }
  get players() { return [...this.fighters.values()].filter((f) => !f.soldier); }
  get soldiers() { return [...this.fighters.values()].filter((f) => f.soldier); }
  // The other person: your rival in a duel, your teammate against the Germans.
  get other() { return this.players.find((p) => p.id !== this.net.id); }
  get foes() { return this.coop ? this.soldiers : this.players.filter((p) => p.id !== this.net.id); }

  later(seconds, run) { this.timers.push({ left: seconds, run }); }

  #setGame(kind) {
    if (kind === this.kind) return;
    this.kind = kind;
    this.level = levelOf(GAMES[kind].map);
    this.controller.world = this.level.world;
    this.viewmodel.light.set(this.level.mood);
    this.stage.move(this.level);
  }

  // ---------------------------------------------------------------- network

  #handlers() {
    return {
      joined: ({ code }) => { this.mode = 'lobby'; this.ui.showLobby(code); },
      refused: ({ why }) => { this.net.close(); this.ui.showMenu(why); },
      closed: () => this.leave('Lost the connection to your friend.'),
      left: ({ name }) => this.ui.toast(`${name} left`),
      roster: (msg) => this.#roster(msg),
      phase: (msg) => this.#phase(msg),
      s: ({ id, s }) => this.fighters.get(id)?.remote.push(s),
      bots: ({ s }) => { for (const id in s) this.fighters.get(Number(id))?.remote.push(s[id]); },
      fire: ({ id, o, d }) => this.#with(id, (f) => this.gunfire.others(f, o, d)),
      hurt: (msg) => this.#with(msg.id, (f) => this.#hurt(f, msg)),
      kill: (msg) => this.#with(msg.victim, (f) => this.#kill(f, msg)),
      back: ({ id, at }) => this.#with(id, (f) => this.#comeBack(f, at)),
      bandage: ({ id, on, bone }) => this.#with(id, (f) => { if (on) f.wrap(bone); else f.bandage = null; }),
      healed: (msg) => this.#with(msg.id, (f) => {
        const at = f.healed(msg);
        if (f === this.me || f === this.watched) this.viewmodel.addBandage(msg.bone, at);
      }),
      alarm: ({ level }) => this.ui.hud.alarm(level),
    };
  }

  #with(id, run) {
    const fighter = this.fighters.get(id);
    if (fighter?.avatar) run(fighter);
  }

  join(name, code) { this.net.connect({ name, code, look: this.ui.look }); }

  leave(why = '') {
    this.net.close();
    this.#endMatch();
    this.fighters.clear();
    this.mode = 'menu';
    this.stage.show([]);
    this.stage.preview(this.ui.look);
    this.ui.showMenu(why);
  }

  #roster({ players, phase, game }) {
    const here = new Set(players.map((p) => p.id));
    for (const info of players) {
      const f = this.fighters.get(info.id);
      if (!f) this.fighters.set(info.id, new Fighter(info));
      else { Object.assign(f, info); f.avatar?.setLook(info.look); }
    }
    for (const f of this.players) if (!here.has(f.id)) { f.leave(); this.fighters.delete(f.id); }
    if (phase !== 'lobby') return;
    if (this.mode === 'match') this.#endMatch();
    this.mode = this.phase = 'lobby';
    this.#setGame(game);
    this.stage.show(players, this.net.id);
    this.ui.updateLobby(players, this.net.id, game);
  }

  // ---------------------------------------------------------------- match flow

  #phase(msg) {
    this.phase = msg.phase;
    this.clock = msg.clock;
    for (const [id, n] of Object.entries(msg.kills)) if (this.fighters.has(Number(id))) this.fighters.get(Number(id)).kills = n;
    if (msg.phase === 'countdown') this.#startRound(msg);
    if (msg.phase === 'live') {
      this.ui.hud.banner(this.coop ? 'Move out' : 'Hunt', '', 1.1);
      this.audio.play('go', { gain: 0.5, vary: 0 });
    }
    if (msg.phase === 'result') this.#showResult(msg);
    this.#score();
  }

  #score() {
    this.ui.hud.score(this.me, this.other, this.coop ? this.soldiers.filter((s) => s.alive).length : null);
  }

  #startRound({ round, spawns, soldiers, left }) {
    if (this.mode !== 'match') {
      this.mode = 'match';
      this.stage.show([]);
      this.ui.showHud(this.coop);
      this.input.lock();
    }
    this.level.clear();
    this.timers = [];
    this.#dismissSoldiers();
    for (const info of soldiers) this.fighters.set(info.id, new Fighter({ ...info, soldier: true }));
    for (const f of this.fighters.values()) this.#enter(f, spawns[f.id]);
    this.flash = this.dying = 0;
    this.ui.hud.alarm(0);
    if (this.coop) this.ui.hud.banner('Behind their lines', 'Take out every German, unseen if you can', left - 0.4);
    else this.ui.hud.banner(`Round ${round}`, 'Get ready', left - 0.4);
    for (let i = 0; i < 3; i++) this.later(left - 3 + i, () => this.audio.play('beep', { gain: 0.35, vary: 0 }));
  }

  #enter(fighter, spawn) {
    const mine = fighter === this.me;
    fighter.enter(this.level, spawn, { mine, bandages: this.coop ? COOP.bandages : HEALTH.bandages, onStep: (f, s) => this.#theirStep(f, s) });
    if (!mine) return;
    this.controller.spawn(spawn);
    this.viewmodel.reset();
    this.viewmodel.setLook(fighter.look);
    this.watched = null;
    this.black = 1;
  }

  #comeBack(fighter, spawn) {
    this.#enter(fighter, spawn);
    if (fighter === this.me) this.ui.hud.banner('Back on your feet', '', 1.8);
    else this.ui.hud.say(`${fighter.name} is back`);
  }

  #dismissSoldiers() {
    for (const s of this.soldiers) { s.leave(); this.fighters.delete(s.id); }
  }

  #showResult({ winner, left }) {
    const won = winner === this.net.id || winner === 'allies';
    this.input.unlock();
    this.ui.showResult({
      outcome: winner === null ? 'draw' : won ? 'win' : 'lose', coop: this.coop, me: this.me, other: this.other, wait: left, clock: this.clock,
      standing: this.soldiers.filter((s) => s.alive).length, germans: this.soldiers.length,
    });
    this.audio.play(won ? 'win' : 'lose', { gain: 0.6, vary: 0 });
  }

  #endMatch() {
    this.input.unlock();
    this.level.clear();
    this.timers = [];
    this.#dismissSoldiers();
    for (const p of this.players) p.leave();
    this.watched = null;
    this.black = this.flash = this.dying = 0;
    for (const loop of ['breath', 'heart']) this.audio.level(loop, 0);
  }

  // ---------------------------------------------------------------- getting hurt

  bleed(at, dir, big = false) {
    this.level.particles.blood(at, dir, big, ({ pos }) => {
      if (Math.random() < 0.55) this.level.marks.onGround('blood', pos.x, pos.z, Math.random() * 6, 0.5 + Math.random() * 0.8);
    });
  }

  #hurt(who, { by, hp, part, bone, p, n, dir }) {
    const { rig } = who.avatar, { audio, viewmodel, controller, ui } = this;
    who.hp = hp;
    who.wounds.push({ part, bone, p });
    rig.addWound(bone, p, n);
    who.avatar.hurt();
    const at = v3(...p).applyMatrix4(rig.bones[bone]?.matrixWorld ?? new THREE.Matrix4());
    if (by !== this.net.id) this.bleed(at, v3(...dir));

    if (who === this.me) {
      viewmodel.addWound(bone, p, n);
      viewmodel.jolt(3.4);
      controller.hit();
      this.flash = 1;
      audio.play(['hit_flesh1', 'hit_flesh2'], { gain: 0.9 });
      if (hp > 0) audio.play(['grunt1', 'grunt2'], { gain: 0.8 });
      if (hp > 0) ui.hud.wound(part);
      return;
    }
    audio.play(['hit_flesh1', 'hit_flesh2'], { at, gain: 1.8, near: 6 });
    if (hp > 0) audio.play(['grunt1', 'grunt2'], { at, gain: 1.6, near: 5 });
    if (by !== this.net.id) return;
    ui.hud.hitmarker(part === 'head');
    audio.play(part === 'head' ? 'headshot' : 'hitmarker', { gain: 0.55 });
  }

  #kill(dead, { killer, part, bone, dir, kills, left }) {
    const winner = this.fighters.get(killer), mine = dead === this.me, { level, audio } = this, chest = dead.avatar.rig.bones.chest.getWorldPosition(v3());
    winner.kills = kills;
    const ragdoll = dead.die(mine ? this.controller.vel.clone() : v3(dead.last?.vx ?? 0, 0, dead.last?.vz ?? 0), { dir, bone });
    this.bleed(chest, v3(...dir), true);
    audio.play('death', mine ? { gain: 0.6 } : { at: chest, gain: 1.6, near: 7 });
    ragdoll.onLand = (p) => {
      level.particles.bodyFall(v3(p.x, level.world.height(p.x, p.z) + 0.05, p.z));
      audio.play('bodyfall', { at: p, gain: 1.7, near: 6 });
      this.later(0.7, () => { if (dead.ragdoll) level.marks.onGround('pool', ragdoll.center.x, ragdoll.center.z, Math.random() * 6, 1); });
    };
    this.#score();
    this.#announce(dead, winner, part, left);
    if (mine) this.#watch(this.coop && this.other?.alive ? this.other : winner);
    else if (dead === this.watched) this.watched = null;
  }

  #announce(dead, winner, part, left) {
    const { hud } = this.ui, headshot = part === 'head' ? 'Headshot' : '';
    if (dead.soldier) return hud.say(`${winner === this.me ? 'You' : winner.name} got ${dead.name}${headshot && ' in the head'}. ${left ? `${left} left` : 'That was the last one'}`);
    if (dead !== this.me) {
      if (this.coop) return hud.say(`${winner.name} got ${dead.name}. Hold out until they are back`);
      return hud.banner(`You got ${dead.name}`, headshot, 3);
    }
    const next = !this.coop ? headshot || 'Watching through their eyes' : this.other?.alive ? `Back in ${COOP.back} seconds if ${this.other.name} holds out` : headshot;
    hud.banner(`${winner.name} got you`, next, 4.4);
  }

  #watch(fighter) {
    this.black = 1;
    this.watched = fighter;
    this.spectator.start();
    this.viewmodel.reset();
    this.viewmodel.setLook(fighter.look);
    for (const w of fighter.wounds) this.viewmodel.addWound(w.bone, w.p, [0, 1, 0]);
  }

  // ---------------------------------------------------------------- your own body

  #wireController() {
    const { controller: c, audio } = this;
    c.events = {
      step: (stance, sprint, phase) => {
        audio.step(sprint ? 1.2 : STANCES[stance].loud);
        this.#printFoot(c.pos, c.yaw, Math.floor(phase / Math.PI) % 2, stance, sprint);
      },
      stance: () => audio.play('rustle', { gain: 0.45 }),
      scope: (on) => { if (on) audio.play('scope_in', { gain: 0.5 }); else audio.play('rustle', { gain: 0.2 }); },
      jump: () => audio.step(0.8),
      land: (speed) => {
        audio.step(1);
        this.level.particles.step(c.pos, speed > 3);
      },
    };
    this.viewmodel.onCasing = () => {
      const cam = c.camera;
      this.level.particles.casing(cam.localToWorld(v3(0.12, -0.1, -0.3)), v3(1, 0, 0.1).applyQuaternion(cam.quaternion));
    };
  }

  #theirStep({ avatar }, s) {
    const at = v3(s.x, s.y, s.z);
    this.audio.step(s.sprint ? 1.25 : STANCES[s.stance].loud, at, at.distanceTo(this.controller.camera.position));
    this.#printFoot(s, s.yaw, Math.floor(avatar.phase / Math.PI) % 2, s.stance, s.sprint);
  }

  #printFoot(pos, yaw, left, stance, sprint) {
    const side = (left ? -1 : 1) * 0.11, x = pos.x + Math.cos(yaw) * side, z = pos.z - Math.sin(yaw) * side, ground = this.level.world.height(x, z);
    // Boards and bunker roofs take no footprints.
    if (pos.y - ground > 0.12) return;
    if (stance < 2) this.level.marks.onGround('feet', x, z, yaw, 1);
    this.level.particles.step(v3(x, ground + 0.02, z), sprint);
  }

  #toggleBandage() {
    const { me } = this;
    if (me.bandage) this.net.send('bandage', { on: false });
    else if (me.wounds.length && me.bandages > 0 && !this.controller.air) this.net.send('bandage', { on: true });
  }

  // ---------------------------------------------------------------- frame

  frame(dt) {
    const input = this.input.take();
    this.timers = this.timers.filter((t) => { t.left -= dt; if (t.left <= 0) t.run(); return t.left > 0; });
    if (this.mode === 'match' && this.me?.avatar) this.#matchFrame(dt, input);
    else this.#lobbyFrame(dt);
    this.renderer.adapt(dt);
  }

  #lobbyFrame(dt) {
    const camera = this.stage.update(dt), { fx } = this.renderer;
    fx.time.value += dt;
    for (const key of ['hurt', 'dying', 'eyelid', 'scope']) fx[key].value = 0;
    this.black = Math.max(0, this.black - dt * 2);
    fx.black.value = this.black;
    this.audio.listen(camera);
    this.#draw(dt, camera, null);
  }

  #matchFrame(dt, input) {
    const { me, controller: c, viewmodel: vm, watched } = this;
    if (this.phase === 'live') this.clock = this.coop ? this.clock + dt : Math.max(0, this.clock - dt);
    for (const f of this.fighters.values()) {
      if (!f.avatar) continue;
      f.tickBandage(dt, (sound, gain) => this.#bandageSound(f, sound, gain));
      if (f !== me) f.update(dt);
      f.avatar.object.visible = f !== watched || !f.alive;
    }
    if (me.alive) this.#myTurn(dt, input);
    else {
      me.update(dt);
      if (watched?.last) this.spectator.update(dt, watched, c, vm);
    }

    this.level.bullets.update(dt, c.camera.position);
    this.#feel(dt);
    this.ui.hud.update({ me, controller: c, clock: this.clock, phase: this.phase });
    this.audio.listen(c.camera);
    this.#draw(dt, c.camera, vm);
  }

  #myTurn(dt, input) {
    const { me, controller: c, viewmodel: vm } = this;
    const frozen = this.phase === 'countdown' || this.phase === 'result' || !this.input.locked, hurt = me.debuffs;
    if (input.pressed.has('bandage') && this.phase === 'live') this.#toggleBandage();
    c.update(dt, input, this.input.sensitivity, { frozen, ...hurt });
    if (input.held.has('fire') && !frozen) this.gunfire.tryFire();

    // Your body stands a little behind your eyes, or you would look into your own chest.
    const back = c.stance === 2 ? -0.1 : 0.2, speed = Math.hypot(c.vel.x, c.vel.z);
    const body = { yaw: c.yaw, pitch: c.pitch, stance: c.stance, scoped: c.scoped, air: c.air, exhausted: c.exhausted, ...hurt };
    me.avatar.update(dt, { ...body, x: c.pos.x + Math.sin(c.yaw) * back, y: c.pos.y, z: c.pos.z + Math.cos(c.yaw) * back, vx: c.vel.x, vz: c.vel.z, sprint: c.sprint });
    me.avatar.rig.setGhost('body', c.stance === 2 || c.scopeK > 0.3 || !!me.bandage);
    vm.update(dt, { ...body, turnX: c.turnX, turnY: c.turnY, speed, strafe: c.strafe, phase: c.phase, sprint: c.sprint && speed > 1, fall: c.air ? -c.vel.y : 0 }, c.camera);

    this.sendIn -= dt;
    if (this.sendIn > 0) return;
    this.sendIn = 1 / TIMING.stateHz;
    const s = [c.pos.x, c.pos.y, c.pos.z, c.yaw, c.pitch, packFlags(c, me.bandage), c.vel.x, c.vel.z, c.sway.x * c.scopeK, c.sway.y * c.scopeK];
    this.net.send('s', { s: s.map((n) => Math.round(n * 1000) / 1000) });
  }

  #bandageSound(f, sound, gain) {
    const own = f === this.me || f === this.watched;
    this.audio.play(sound, own ? { gain } : { gain, at: f.avatar.rig.bones.hips.getWorldPosition(v3()), near: 2 });
  }

  // Everything your body tells you: red edges, tunnel vision, heartbeat, breath.
  #feel(dt) {
    const { me, controller: c, viewmodel: vm } = this, { fx } = this.renderer;
    this.flash = Math.max(0, this.flash - dt * 1.3);
    const low = me.alive ? 1 - me.hp / HEALTH.max : 0;
    const critical = me.alive && me.hp <= 20 ? 1 : 0;
    this.dying += (critical - this.dying) * damp(critical ? 1.6 : 4, dt);
    this.black = Math.max(0, this.black - dt * 1.5);
    fx.time.value += dt;
    fx.hurt.value = clamp(this.flash * 0.75 + low * 0.5);
    fx.dying.value = this.dying;
    fx.black.value = this.black * this.black * (3 - 2 * this.black);
    fx.eyelid.value = vm.k.scope;
    fx.scope.value = clamp((vm.k.scope - 0.35) / 0.5);
    fx.scopeRadius.value = vm.scopeCircle(fx.scopeCenter.value);
    this.audio.level('heart', critical ? 0.95 : 0);
    this.audio.level('breath', me.alive ? (c.exhausted ? 0.75 : clamp((35 - c.stamina) / 35) * 0.35) : 0);
  }

  #draw(dt, camera, vm) {
    const { renderer, level } = this;
    level.weather.setViewHeight(renderer.target.height);
    camera.aspect = renderer.aspect;
    camera.updateProjectionMatrix();
    level.update(dt);
    if (vm && vm.k.scope > 0.45) {
      const eye = this.controller.scopeCamera, dir = eye.getWorldDirection(v3());
      const range = level.world.raycast(eye.position.toArray(), dir.toArray(), 130)?.t ?? 90;
      level.prepare(eye, { distance: clamp(range, 12, 110), zoom: 3.2 });
      renderer.renderScope(level.scene, eye);
    }
    level.prepare(camera, { distance: 22, focus: camera.position });
    renderer.render(level.scene, camera, vm);
  }
}
