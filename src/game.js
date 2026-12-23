// The conductor: owns the scene, both players, the match flow and every frame.

import * as THREE from 'three';
import { HEALTH, STANCES, TIMING } from './shared/config.js';
import { clamp, damp, lerp } from './shared/noise.js';
import { Audio } from './engine/audio.js';
import { Renderer } from './engine/renderer.js';
import { Avatar } from './character/avatar.js';
import { Ragdoll } from './character/ragdoll.js';
import { Bullets } from './fx/bullets.js';
import { Marks } from './fx/marks.js';
import { OWN_LAYER, Particles } from './fx/particles.js';
import { Controller } from './player/controller.js';
import { Input } from './player/input.js';
import { Viewmodel } from './player/viewmodel.js';
import { Forest } from './world/index.js';
import { LobbyStage } from './lobby-stage.js';
import { Net } from './net/net.js';
import { Remote, packFlags } from './net/remote.js';
import { UI } from './ui/ui.js';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const PART = [[/head|neck/, 'head'], [/Arm|hand|finger|thumb/, 'arm'], [/thigh|shin|foot/, 'leg'], [/./, 'torso']];
const partOf = (bone) => PART.find(([test]) => test.test(bone))[1];
const BIG_SPHERE = new THREE.Sphere(v3(), 1e4);

export class Game {
  constructor(canvas, uiRoot) {
    this.renderer = new Renderer(canvas);
    this.forest = new Forest();
    this.world = this.forest.data;
    this.audio = new Audio();
    this.input = new Input(canvas);
    this.controller = new Controller(this.world);
    this.controller.camera.layers.enable(OWN_LAYER);
    this.particles = new Particles(this.forest.scene, this.world);
    this.marks = new Marks(this.forest.scene, this.world);
    this.bullets = new Bullets(this.forest.scene, this.world);
    this.stage = new LobbyStage(this.forest, canvas);
    this.ui = new UI(uiRoot, this);
    this.viewmodel = new Viewmodel(this.ui.look, this.renderer.scopeTarget.texture);
    this.net = new Net(this.#handlers(), this.world);
    this.raycaster = new THREE.Raycaster();

    this.players = new Map();
    this.mode = 'menu';
    this.phase = 'lobby';
    this.timers = [];
    this.shot = 0;
    this.sendIn = 0;
    this.black = 0;
    this.flash = 0;
    this.dying = 0;
    this.stage.preview(this.ui.look);
    this.#wireController();
    this.input.onLock = (locked) => { if (this.mode === 'match' && this.phase !== 'result') this.ui.setPaused(!locked); };
    addEventListener('pointerdown', () => this.audio.start(), { once: true });
    addEventListener('keydown', () => this.audio.start(), { once: true });
  }

  get me() { return this.players.get(this.net.id); }
  get foe() { return [...this.players.values()].find((p) => p.id !== this.net.id); }

  later(seconds, run) { this.timers.push({ left: seconds, run }); }

  // ---------------------------------------------------------------- network

  #handlers() {
    return {
      joined: ({ code }) => { this.mode = 'lobby'; this.ui.showLobby(code); },
      refused: ({ why }) => { this.net.close(); this.ui.showMenu(why); },
      closed: () => this.leave('Lost the connection to your friend.'),
      left: ({ name }) => this.ui.toast(`${name} left`),
      roster: (msg) => this.#roster(msg),
      phase: (msg) => this.#phase(msg),
      s: ({ id, s }) => this.players.get(id)?.remote.push(s),
      fire: (msg) => this.#remoteFire(msg),
      hurt: (msg) => this.#hurt(msg),
      kill: (msg) => this.#kill(msg),
      bandage: (msg) => this.#bandage(msg),
      healed: (msg) => this.#healed(msg),
    };
  }

  join(name, code) { this.net.connect({ name, code, look: this.ui.look }); }

  leave(why = '') {
    this.net.close();
    this.input.unlock();
    this.#endMatch();
    this.players.clear();
    this.mode = 'menu';
    this.stage.show([]);
    this.stage.preview(this.ui.look);
    this.ui.showMenu(why);
  }

  #roster({ players, phase }) {
    const seen = new Set();
    for (const info of players) {
      seen.add(info.id);
      const p = this.players.get(info.id) ?? this.#newPlayer();
      Object.assign(p, info);
      p.avatar?.setLook(info.look);
      this.players.set(info.id, p);
    }
    for (const [id, p] of this.players) if (!seen.has(id)) { p.avatar?.dispose(); this.players.delete(id); }
    if (phase !== 'lobby') return;
    if (this.mode === 'match') this.#endMatch();
    this.mode = 'lobby';
    this.phase = 'lobby';
    this.stage.show(players, this.net.id);
    this.ui.updateLobby(players, this.net.id);
  }

  #newPlayer() {
    return { avatar: null, remote: new Remote(), hp: HEALTH.max, wounds: [], bandages: HEALTH.bandages, bandage: null, alive: true, ragdoll: null, kills: 0 };
  }

  // ---------------------------------------------------------------- match flow

  #phase({ phase, left, clock, kills, round, spawns, winner }) {
    this.phase = phase;
    this.clock = clock;
    for (const [id, n] of Object.entries(kills)) if (this.players.has(Number(id))) this.players.get(Number(id)).kills = n;
    if (phase === 'countdown') this.#startRound(round, spawns, left);
    if (phase === 'live') {
      this.ui.hud.banner('Hunt', '', 1.1);
      this.audio.play('go', { gain: 0.5, vary: 0 });
    }
    if (phase === 'result') this.#showResult(winner, left);
    this.ui.hud.score(this.me, this.foe);
  }

  #startRound(round, spawns, seconds) {
    if (this.mode !== 'match') {
      this.mode = 'match';
      this.stage.show([]);
      this.ui.showHud();
      this.input.lock();
    }
    this.marks.clear();
    this.bullets.clear();
    this.timers = [];
    for (const p of this.players.values()) {
      p.avatar?.dispose();
      p.avatar = new Avatar(p.look, this.world);
      this.forest.scene.add(p.avatar.object);
      Object.assign(p, { hp: HEALTH.max, wounds: [], bandages: HEALTH.bandages, bandage: null, alive: true, ragdoll: null });
      p.remote.reset(spawns[p.id]);
      if (p.id === this.net.id) {
        for (const part of ['arms', 'head']) p.avatar.rig.setGhost(part, true);
        p.avatar.hideGun(shadowOnly);
      } else {
        p.avatar.onStep = (s, speed) => this.#footstep(p.avatar, s, speed);
      }
    }
    this.controller.spawn(spawns[this.net.id]);
    this.viewmodel.reset();
    this.viewmodel.setLook(this.me.look);
    this.spectating = false;
    this.specYaw = undefined;
    this.black = 1;
    this.flash = this.dying = 0;
    this.countdown = seconds;
    this.ui.hud.banner(`Round ${round}`, 'Get ready', seconds - 0.4);
    for (let i = 0; i < 3; i++) this.later(seconds - 3 + i, () => this.audio.play('beep', { gain: 0.35, vary: 0 }));
  }

  #showResult(winner, left) {
    const won = winner === this.net.id;
    this.input.unlock();
    this.ui.showResult(winner === null ? 'draw' : won ? 'win' : 'lose', this.me, this.foe, left);
    this.audio.play(won ? 'win' : 'lose', { gain: 0.6, vary: 0 });
  }

  #endMatch() {
    this.input.unlock();
    this.marks.clear();
    this.bullets.clear();
    this.timers = [];
    for (const p of this.players.values()) { p.avatar?.dispose(); p.avatar = null; p.ragdoll = null; }
    this.spectating = false;
    this.black = this.flash = this.dying = 0;
    for (const loop of ['breath', 'heart']) this.audio.level(loop, 0);
  }

  // ---------------------------------------------------------------- shooting

  #tryFire() {
    const { controller: c, viewmodel: vm } = this;
    if (this.phase !== 'live' || vm.boltT < 1 || vm.k.sprint > 0.35 || this.me.bandage || c.mantle) return;
    const o = c.camera.position.toArray(), d = c.aim().toArray(), shot = ++this.shot;
    const from = vm.muzzle(c.camera, v3());
    this.net.send('fire', { o, d, shot });
    this.bullets.fire({
      o, d, from, mine: true, onImpact: (hit, p) => this.#impact(hit, p, d),
      onPlayer: (origin, dir, t0, t1) => this.#hitFoe(origin, dir, t0, t1, shot),
    });
    c.fired();
    vm.fired();
    this.me.avatar.fired();
    this.audio.play('shot', { gain: 0.9, vary: 0.03 });
    this.later(0.24, () => this.audio.play('bolt', { gain: 0.55 }));
    this.particles.muzzle(from, v3(...d), true);
    if (c.stance > 0) this.particles.groundBlast(v3(from.x, this.world.height(from.x, from.z) + 0.05, from.z));
  }

  // Tests the bullet against the exact skinned mesh you see, so what looks hit is hit.
  #hitFoe(origin, dir, t0, t1, shot) {
    const { foe } = this;
    if (!foe?.alive || !foe.avatar) return null;
    const rig = foe.avatar.rig;
    const centre = rig.bones.spine.getWorldPosition(v3());
    const along = clamp(centre.clone().sub(origin).dot(dir), t0, t1);
    if (origin.clone().addScaledVector(dir, along).distanceTo(centre) > 1.9) return null;
    foe.avatar.object.updateMatrixWorld(true);
    this.raycaster.set(origin, dir);
    this.raycaster.near = t0;
    this.raycaster.far = t1;
    const meshes = Object.values(rig.meshes);
    meshes.forEach((m) => { m.boundingSphere = BIG_SPHERE; });
    const hit = this.raycaster.intersectObjects([...meshes, rig.eyes.L.eye, rig.eyes.R.eye], true)[0];
    if (!hit) return null;

    let bone = 'head';
    if (hit.object.isSkinnedMesh) {
      const { skinIndex, skinWeight } = hit.object.geometry.attributes;
      let best = 0;
      for (let i = 1; i < 4; i++) if (skinWeight.getComponent(hit.face.a, i) > skinWeight.getComponent(hit.face.a, best)) best = i;
      bone = rig.skeleton.bones[skinIndex.getComponent(hit.face.a, best)].name.replace(/^(finger|thumb)([LR]).*/, 'hand$2').replace('bagFlap', 'hips');
    }
    const node = rig.bones[bone];
    const p = node.worldToLocal(hit.point.clone());
    // Skinned normals are not in the raycast result, so face the wound back along the shot.
    const n = dir.clone().negate().applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).invert());
    if (/Arm|hand/.test(bone)) n.x *= 0.15; else if (/thigh|shin/.test(bone)) n.y *= 0.1;
    n.normalize();
    this.net.send('hit', { shot, part: partOf(bone), bone, p: p.toArray(), n: n.toArray(), dir: dir.toArray() });
    this.particles.blood(hit.point, dir, false, (piece) => this.#bloodDrop(piece));
    return hit.distance;
  }

  #remoteFire({ id, o, d }) {
    const p = this.players.get(id);
    if (!p?.avatar) return;
    p.avatar.fired();
    const eye = this.controller.camera.position, muzzle = v3(0, 0.058, -0.86).applyMatrix4(p.avatar.gun.root.matrixWorld);
    const from = this.spectating ? this.viewmodel.muzzle(this.controller.camera, v3()) : muzzle;
    const dist = eye.distanceTo(muzzle);
    if (this.spectating) {
      this.viewmodel.fired();
      this.audio.play('shot', { gain: 0.8 });
      this.later(0.24, () => this.audio.play('bolt', { gain: 0.5 }));
    } else {
      this.audio.play('shot', { at: muzzle, gain: 1.6, near: 9, travel: dist });
      if (dist > 25) this.audio.play('shot_far', { at: muzzle, gain: 1.3, near: 30, travel: dist });
      this.later(0.24, () => this.audio.play('bolt', { at: muzzle, gain: 0.8, near: 2 }));
    }
    this.particles.muzzle(from, v3(...d), this.spectating);
    this.bullets.fire({
      o, d, from, mine: false,
      onImpact: (hit, at) => this.#impact(hit, at, d),
      onNear: (at, miss) => {
        if (this.spectating) return;
        this.audio.play(['whiz1', 'whiz2', 'whiz3'], { at, gain: 1.4 + 2.2 * (1 - miss / 5), near: 2.4 });
        if (miss < 2) this.controller.punch = Math.max(this.controller.punch, 0.35);
      },
    });
  }

  #impact(hit, p, d) {
    let n = v3(...hit.normal);
    if (hit.kind === 'tree') {
      const t = this.world.trees[hit.index];
      const r = t.r * (1 - 0.72 * clamp((p.y - t.y) / t.height)) * 0.955;
      p = v3(t.x + n.x * r, p.y, t.z + n.z * r);
    } else if (hit.kind !== 'snow') {
      // Snap the mark onto the real facet instead of the simple collision shape.
      this.raycaster.set(p.clone().addScaledVector(v3(...d), -0.8), v3(...d));
      this.raycaster.near = 0;
      this.raycaster.far = 2.4;
      const exact = this.raycaster.intersectObjects(this.forest.props.solid)[0];
      if (exact) {
        p = exact.point;
        n = exact.face.normal.clone();
        if (exact.instanceId !== undefined) {
          const m = new THREE.Matrix4();
          exact.object.getMatrixAt(exact.instanceId, m);
          n.applyMatrix3(new THREE.Matrix3().getNormalMatrix(m)).normalize();
        }
      }
    }
    this.marks.impact(hit.kind, p, n);
    const at = p.clone().addScaledVector(n, 0.03);
    if (hit.kind === 'snow') {
      this.particles.snowHit(at, n);
      this.audio.play(['hit_snow1', 'hit_snow2'], { at, gain: 1.8, near: 4 });
    } else if (hit.kind === 'rock') {
      this.particles.rockHit(at, n);
      this.audio.play('hit_rock1', { at, gain: 1.5, near: 5 });
    } else {
      this.particles.woodHit(at, n);
      this.audio.play(['hit_wood1', 'hit_wood2'], { at, gain: 1.7, near: 5 });
    }
  }

  // ---------------------------------------------------------------- getting hurt

  #hurt({ id, by, hp, part, bone, p, n, dir }) {
    const who = this.players.get(id);
    if (!who?.avatar) return;
    who.hp = hp;
    who.wounds.push({ part, bone, p });
    who.avatar.rig.addWound(bone, p, n);
    who.avatar.hurt();
    const at = v3(...p).applyMatrix4(who.avatar.rig.bones[bone]?.matrixWorld ?? new THREE.Matrix4());
    if (by !== this.net.id) this.particles.blood(at, v3(...dir), false, (piece) => this.#bloodDrop(piece));

    if (id === this.net.id) {
      this.viewmodel.addWound(bone, p, n);
      this.viewmodel.jolt(3.4);
      this.controller.hit();
      this.flash = 1;
      this.audio.play(['hit_flesh1', 'hit_flesh2'], { gain: 0.9 });
      if (hp > 0) this.audio.play(['grunt1', 'grunt2'], { gain: 0.8 });
      if (hp > 0) this.ui.hud.wound(part);
    } else {
      this.audio.play(['hit_flesh1', 'hit_flesh2'], { at, gain: 1.8, near: 6 });
      if (hp > 0) this.audio.play(['grunt1', 'grunt2'], { at, gain: 1.6, near: 5 });
      if (by === this.net.id) {
        this.ui.hud.hitmarker(part === 'head');
        this.audio.play(part === 'head' ? 'headshot' : 'hitmarker', { gain: 0.55 });
      }
    }
  }

  #bloodDrop(piece) {
    if (Math.random() < 0.55) this.marks.onSnow('blood', piece.pos.x, piece.pos.z, Math.random() * 6, 0.5 + Math.random() * 0.8);
  }

  #kill({ victim, killer, part, bone, dir, kills }) {
    const dead = this.players.get(victim), winner = this.players.get(killer);
    if (!dead?.avatar) return;
    dead.alive = false;
    dead.bandage = null;
    winner.kills = kills;
    this.ui.hud.score(this.me, this.foe);

    const mine = victim === this.net.id;
    const velocity = mine ? this.controller.vel.clone() : v3(dead.last?.vx ?? 0, 0, dead.last?.vz ?? 0);
    const { rig } = dead.avatar;
    if (mine) {
      for (const part2 of ['body', 'arms', 'head']) rig.setGhost(part2, false);
      dead.avatar.showGun();
    }
    dead.ragdoll = new Ragdoll(dead.avatar, this.world, { velocity, dir, bone });
    const place = () => dead.ragdoll.center.clone();
    this.particles.blood(rig.bones.chest.getWorldPosition(v3()), v3(...dir), true, (piece) => this.#bloodDrop(piece));
    this.audio.play('death', mine ? { gain: 0.6 } : { at: place(), gain: 1.6, near: 7 });
    dead.ragdoll.onLand = (p) => {
      this.particles.bodyFall(v3(p.x, this.world.height(p.x, p.z) + 0.05, p.z));
      this.audio.play('bodyfall', { at: p, gain: 1.7, near: 6 });
      this.later(0.7, () => { if (dead.ragdoll) this.marks.onSnow('pool', dead.ragdoll.center.x, dead.ragdoll.center.z, Math.random() * 6, 1); });
    };

    if (mine) {
      this.black = 1;
      this.spectating = true;
      this.viewmodel.reset();
      this.viewmodel.setLook(winner.look);
      winner.wounds.forEach((w) => this.viewmodel.addWound(w.bone, w.p, [0, 1, 0]));
      this.ui.hud.banner(`${winner.name} got you`, part === 'head' ? 'Headshot' : 'Watching through their eyes', 4.4);
    } else {
      this.ui.hud.banner(`You got ${dead.name}`, part === 'head' ? 'Headshot' : '', 3);
    }
  }

  // ---------------------------------------------------------------- bandaging

  #toggleBandage() {
    const { me } = this;
    if (me.bandage) this.net.send('bandage', { on: false });
    else if (me.wounds.length && me.bandages > 0 && !this.controller.air) this.net.send('bandage', { on: true });
  }

  #bandage({ id, on, bone }) {
    const p = this.players.get(id);
    if (!p) return;
    p.bandage = on ? { bone, t: 0, p: p.wounds.at(-1)?.p ?? [0, 0, 0], bag: false, wrap: false } : null;
  }

  #tickBandage(p, dt) {
    const b = p.bandage;
    if (!b) return;
    b.t = Math.min(1, b.t + dt / TIMING.bandage);
    const mine = p.id === this.net.id || this.spectating;
    const at = mine ? {} : { at: p.avatar.rig.bones.hips.getWorldPosition(v3()), near: 2 };
    if (!b.bag && b.t > 0.1) { b.bag = true; this.audio.play('bag_open', { gain: 0.8, ...at }); }
    if (!b.wrap && b.t > 0.46) { b.wrap = true; this.audio.play('cloth_wrap', { gain: 0.9, ...at, rate: 1.05 }); }
  }

  #healed({ id, hp, bandages, bone, wounds }) {
    const p = this.players.get(id);
    if (!p?.avatar) return;
    const old = p.wounds.at(-1);
    Object.assign(p, { hp, bandages, bandage: null });
    p.wounds = p.wounds.slice(0, wounds.length);
    p.avatar.addBandage(bone, old?.p ?? [0, 0, 0]);
    if (id === this.net.id || this.spectating) this.viewmodel.addBandage(bone, old?.p ?? [0, 0, 0]);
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
        this.particles.step(c.pos, speed > 3);
      },
    };
    this.viewmodel.onCasing = () => {
      const cam = c.camera;
      this.particles.casing(cam.localToWorld(v3(0.12, -0.1, -0.3)), v3(1, 0, 0.1).applyQuaternion(cam.quaternion));
    };
  }

  #footstep(avatar, s) {
    const loud = s.sprint ? 1.25 : STANCES[s.stance].loud;
    this.audio.step(loud, v3(s.x, s.y, s.z));
    this.#printFoot(s, s.yaw, Math.floor(avatar.phase / Math.PI) % 2, s.stance, s.sprint);
  }

  #printFoot(pos, yaw, left, stance, sprint) {
    const side = (left ? -1 : 1) * 0.11;
    const x = pos.x + Math.cos(yaw) * side, z = pos.z - Math.sin(yaw) * side;
    if (stance < 2) this.marks.onSnow('feet', x, z, yaw, 1);
    this.particles.step(v3(x, this.world.height(x, z) + 0.02, z), sprint);
  }

  #selfState() {
    const c = this.controller, back = c.stance === 2 ? -0.1 : 0.2;
    return {
      x: c.pos.x + Math.sin(c.yaw) * back, y: c.pos.y, z: c.pos.z + Math.cos(c.yaw) * back, yaw: c.yaw, pitch: c.pitch, stance: c.stance,
      sprint: c.sprint, scoped: c.scoped, vx: c.vel.x, vz: c.vel.z, air: c.air, exhausted: c.exhausted, ...debuffs(this.me),
    };
  }

  // ---------------------------------------------------------------- frame

  frame(dt) {
    const input = this.input.take();
    this.timers = this.timers.filter((t) => { t.left -= dt; if (t.left <= 0) t.run(); return t.left > 0; });
    if (this.mode === 'match' && this.me?.avatar && this.foe?.avatar) this.#matchFrame(dt, input);
    else this.#lobbyFrame(dt);
    this.renderer.adapt(dt);
  }

  #lobbyFrame(dt) {
    const camera = this.stage.update(dt);
    const { fx } = this.renderer;
    fx.time.value += dt;
    for (const key of ['hurt', 'dying', 'eyelid', 'scope']) fx[key].value = 0;
    this.black = Math.max(0, this.black - dt * 2);
    fx.black.value = this.black;
    this.particles.update(dt);
    this.audio.listen(camera);
    this.#draw(dt, camera, null);
  }

  #matchFrame(dt, input) {
    const { me, foe, controller: c, viewmodel: vm } = this;
    if (this.phase === 'live') this.clock = Math.max(0, this.clock - dt);
    this.#tickBandage(me, dt);
    this.#tickBandage(foe, dt);

    const theirs = foe.remote.sample();
    foe.last = theirs;
    if (foe.ragdoll) foe.ragdoll.update(dt);
    else foe.avatar.update(dt, { ...theirs, ...debuffs(foe) });

    if (me.alive) {
      const frozen = this.phase === 'countdown' || this.phase === 'result' || !this.input.locked;
      if (input.pressed.has('bandage') && this.phase === 'live') this.#toggleBandage();
      const hurt = debuffs(me);
      c.update(dt, input, this.input.sensitivity, { frozen, ...hurt });
      if (input.held.has('fire') && !frozen) this.#tryFire();
      me.avatar.update(dt, this.#selfState());
      me.avatar.rig.setGhost('body', c.stance === 2 || c.scopeK > 0.3 || !!me.bandage);
      vm.update(dt, {
        yaw: c.yaw, pitch: c.pitch, turnX: c.turnX, turnY: c.turnY, speed: Math.hypot(c.vel.x, c.vel.z), strafe: c.strafe, phase: c.phase, stance: c.stance,
        sprint: c.sprint && Math.hypot(c.vel.x, c.vel.z) > 1, scoped: c.scoped, air: c.air, exhausted: c.exhausted, fall: c.air ? -c.vel.y : 0, ...hurt,
      }, c.camera);
      this.sendIn -= dt;
      if (this.sendIn <= 0) {
        this.sendIn = 1 / TIMING.stateHz;
        const s = [c.pos.x, c.pos.y, c.pos.z, c.yaw, c.pitch, packFlags(c, me.bandage), c.vel.x, c.vel.z, c.sway.x * c.scopeK, c.sway.y * c.scopeK];
        this.net.send('s', { s: s.map((n) => Math.round(n * 1000) / 1000) });
      }
    } else {
      me.ragdoll?.update(dt);
      this.#spectate(dt, theirs);
    }
    foe.avatar.object.visible = !this.spectating || !foe.alive;

    this.bullets.update(dt, c.camera.position);
    this.particles.update(dt);
    this.#feel(dt);
    this.ui.hud.update(dt, { me, foe, controller: c, clock: this.clock, phase: this.phase });
    this.audio.listen(c.camera);
    this.#draw(dt, c.camera, vm);
  }

  // Borrow the killer's eyes: their position, their aim, their hands, their scope.
  #spectate(dt, s) {
    const { controller: c, viewmodel: vm, foe } = this, { camera, scopeCamera } = c;
    const k = foe.avatar.k;
    c.scopeK = vm.k.scope;
    c.stamina = 100;
    c.exhausted = false;
    const speed = Math.hypot(s.vx, s.vz);
    c.eye += (STANCES[s.stance].eye - c.eye) * damp(8, dt);
    const bob = -Math.abs(Math.cos(foe.avatar.phase)) * 0.036 * clamp(speed / 3.3) * (1 - c.scopeK * 0.75);
    camera.position.set(s.x, s.y + c.eye + bob, s.z);
    const turnX = this.specYaw === undefined ? 0 : wrap(this.specYaw - s.yaw), turnY = this.specYaw === undefined ? 0 : this.specPitch - s.pitch;
    this.specYaw = s.yaw;
    this.specPitch = s.pitch;
    camera.rotation.set(s.pitch + s.swayY, s.yaw + s.swayX, -Math.sin(c.scopeK * Math.PI) * 0.07, 'YXZ');
    camera.fov = lerp(74 + k.sprint * 5, 56, c.scopeK);
    camera.updateMatrixWorld(true);
    scopeCamera.position.copy(camera.position);
    scopeCamera.quaternion.copy(camera.quaternion);
    scopeCamera.updateProjectionMatrix();
    scopeCamera.updateMatrixWorld(true);
    vm.update(dt, { ...s, turnX, turnY, speed, strafe: 0, phase: foe.avatar.phase, fall: 0, ...debuffs(foe) }, camera);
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
    const { renderer, forest } = this;
    forest.weather.setViewHeight(renderer.target.height);
    camera.aspect = renderer.aspect;
    camera.updateProjectionMatrix();
    forest.update(dt, camera);
    if (vm && vm.k.scope > 0.45) {
      const eye = this.controller.scopeCamera;
      const dir = eye.getWorldDirection(v3());
      const range = this.world.raycast(eye.position.toArray(), dir.toArray(), 130)?.t ?? 90;
      forest.focus(eye, clamp(range, 12, 110));
      forest.trees.update(eye, 3.2, forest.anchor);
      renderer.renderScope(forest.scene, eye);
    }
    forest.focus(camera, 22);
    forest.trees.update(camera, 1, camera.position);
    renderer.render(forest.scene, camera, vm);
  }
}

const shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

function debuffs(p) {
  const leg = p.wounds.find((w) => w.part === 'leg');
  return { legHurt: leg ? leg.bone.at(-1) : null, armHurt: p.wounds.some((w) => w.part === 'arm'), bandage: p.bandage };
}
