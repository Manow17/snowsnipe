// One duel: lobby -> countdown -> live -> round end -> ... -> result.
// Runs in the host's browser and owns health, wounds, score and the clock. Shooters report their own hits.

import { HEALTH, MATCH, POSES, TIMING, sanitizeLook } from '../shared/config.js';
import { Bot } from './bot.js';

const TICK = 50;
// Longest gap to catch up on, for example after the host's PC slept.
const MAX_GAP = 3000;
const PARTS = Object.keys(HEALTH.damage);

export class Room {
  constructor(world, code = null) {
    this.world = world;
    this.code = code;
    this.players = [];
    this.phase = 'lobby';
    this.phaseLeft = 0;
    this.clock = MATCH.seconds;
    this.round = 0;
    this.lastSpawns = [];
    this.last = Date.now();
    this.timer = setInterval(() => this.#catchUp(), TICK);
  }

  get humans() { return this.players.filter((p) => !p.bot); }
  get empty() { return this.humans.length === 0; }
  get full() { return this.humans.length >= 2; }

  // ---------------------------------------------------------------- roster

  add(player) {
    if (this.players.some((p) => p.bot)) this.#dropBot();
    Object.assign(player, { pose: 'ready', ready: false, kills: 0 });
    this.#resetBody(player);
    this.players.push(player);
    player.send({ t: 'joined', id: player.id, code: this.code });
    this.#sendRoster();
  }

  remove(player) {
    this.players = this.players.filter((p) => p !== player);
    if (this.empty) return this.close();
    this.broadcast({ t: 'left', id: player.id, name: player.name });
    this.#toLobby();
  }

  close() { clearInterval(this.timer); }

  #dropBot() {
    this.players = this.players.filter((p) => !p.bot);
    if (this.phase !== 'lobby') this.#toLobby();
  }

  #sendRoster() {
    this.broadcast({
      t: 'roster',
      phase: this.phase,
      players: this.players.map(({ id, name, look, pose, ready, kills, bot }) => ({ id, name, look, pose, ready, kills, bot: !!bot })),
    });
  }

  broadcast(msg, except) {
    for (const p of this.players) if (p !== except && !p.bot) p.send(msg);
  }

  opponent(player) { return this.players.find((p) => p !== player); }

  // ---------------------------------------------------------------- messages

  handle(player, msg) {
    switch (msg.t) {
      case 'look':
        if (this.phase !== 'lobby') return;
        player.look = sanitizeLook(msg.look, player.look);
        this.#sendRoster();
        break;
      case 'pose':
        if (this.phase !== 'lobby' || !POSES.includes(msg.pose)) return;
        player.pose = msg.pose;
        this.#sendRoster();
        break;
      case 'ready':
        if (this.phase !== 'lobby') return;
        player.ready = !!msg.on;
        this.#sendRoster();
        this.#maybeStart();
        break;
      case 'bot':
        if (this.phase !== 'lobby' || this.players.length > 1) return;
        this.players.push(new Bot(this, this.world));
        this.#resetBody(this.players[1]);
        player.ready = true;
        this.#sendRoster();
        this.#maybeStart();
        break;
      case 's':
        if (!isNumbers(msg.s, 10) || !player.alive) return;
        player.state = msg.s;
        this.broadcast({ t: 's', id: player.id, s: msg.s }, player);
        break;
      case 'fire':
        this.fire(player, msg);
        break;
      case 'hit':
        this.hit(player, msg);
        break;
      case 'bandage':
        this.bandage(player, !!msg.on);
        break;
      case 'lobby':
        if (this.phase === 'result') this.#toLobby();
        break;
    }
  }

  fire(player, { o, d, shot }) {
    if (this.phase !== 'live' || !player.alive || !isNumbers(o, 3) || !isNumbers(d, 3)) return;
    const now = Date.now();
    if (now - player.lastShot < TIMING.bolt * 850) return;
    player.lastShot = now;
    player.openShot = shot;
    this.#stopBandage(player);
    this.broadcast({ t: 'fire', id: player.id, o, d }, player);
    this.opponent(player)?.hear?.(player);
  }

  // hit: { shot, part, bone, p, n, dir } - p and n are in the bone's local space.
  hit(shooter, msg) {
    const target = this.opponent(shooter);
    if (this.phase !== 'live' || !target?.alive || !shooter.alive) return;
    if (shooter.openShot === null || msg.shot !== shooter.openShot || !PARTS.includes(msg.part)) return;
    if (!isNumbers(msg.p, 3) || !isNumbers(msg.n, 3) || !isNumbers(msg.dir, 3)) return;
    shooter.openShot = null;

    const { part, p, n, dir } = msg;
    const bone = String(msg.bone).slice(0, 16);
    target.hp = Math.max(0, target.hp - HEALTH.damage[part]);
    this.#stopBandage(target);
    if (target.hp > 0) target.wounds.push({ part, bone });
    this.broadcast({ t: 'hurt', id: target.id, by: shooter.id, hp: target.hp, part, bone, p, n, dir });
    if (target.hp > 0) return target.hurt?.(shooter);

    target.alive = false;
    shooter.kills++;
    this.broadcast({ t: 'kill', victim: target.id, killer: shooter.id, part, bone, dir, kills: shooter.kills });
    this.#setPhase('roundEnd', MATCH.roundEnd);
  }

  bandage(player, on) {
    if (!on) return this.#stopBandage(player);
    if (this.phase !== 'live' || !player.alive || player.bandaging || player.bandages < 1) return;
    const wound = player.wounds.at(-1);
    if (!wound) return;
    player.bandaging = { wound, left: TIMING.bandage };
    this.broadcast({ t: 'bandage', id: player.id, on: true, part: wound.part, bone: wound.bone });
  }

  #stopBandage(player) {
    if (!player.bandaging) return;
    player.bandaging = null;
    this.broadcast({ t: 'bandage', id: player.id, on: false });
  }

  // ---------------------------------------------------------------- flow

  #resetBody(player) {
    Object.assign(player, {
      alive: true, hp: HEALTH.max, wounds: [], bandages: HEALTH.bandages, bandaging: null, lastShot: 0, openShot: null, state: null,
    });
  }

  #maybeStart() {
    if (this.players.length !== 2 || !this.players.every((p) => p.ready)) return;
    this.players.forEach((p) => { p.kills = 0; });
    this.clock = MATCH.seconds;
    this.round = 0;
    this.#startRound();
  }

  #startRound() {
    this.round++;
    this.lastSpawns = this.world.pickSpawns(this.lastSpawns);
    const spawns = {};
    this.players.forEach((p, i) => {
      this.#resetBody(p);
      const s = this.world.hideouts[this.lastSpawns[i]];
      const spawn = [s.x, this.world.height(s.x, s.z), s.z, s.yaw];
      spawns[p.id] = spawn;
      p.spawn?.(spawn);
    });
    this.#setPhase('countdown', MATCH.countdown, { round: this.round, spawns });
  }

  #setPhase(phase, seconds, extra = {}) {
    this.phase = phase;
    this.phaseLeft = seconds;
    const kills = Object.fromEntries(this.players.map((p) => [p.id, p.kills]));
    this.broadcast({ t: 'phase', phase, left: seconds, clock: this.clock, kills, ...extra });
  }

  #finish() {
    const [a, b] = this.players;
    const winner = a.kills === b.kills ? null : (a.kills > b.kills ? a : b).id;
    this.#setPhase('result', MATCH.resultScreen, { winner });
  }

  #toLobby() {
    this.players = this.players.filter((p) => !p.bot);
    this.players.forEach((p) => {
      p.ready = false;
      p.kills = 0;
      this.#resetBody(p);
    });
    this.phase = 'lobby';
    this.#sendRoster();
  }

  // Browsers slow timers down in hidden tabs, so run as many steps as time really passed.
  #catchUp() {
    const now = Date.now();
    this.last = Math.max(this.last, now - MAX_GAP);
    for (; now - this.last >= TICK; this.last += TICK) this.#tick(TICK / 1000);
  }

  #tick(dt) {
    if (this.phase === 'lobby') return;
    this.phaseLeft -= dt;
    if (this.phase === 'live') {
      this.clock -= dt;
      for (const p of this.players) this.#tickBandage(p, dt);
      for (const p of this.players) p.think?.(dt);
      if (this.phase === 'live' && this.clock <= 0) this.#finish();
      return;
    }
    if (this.phase === 'roundEnd') for (const p of this.players) p.think?.(dt);
    if (this.phaseLeft > 0) return;
    if (this.phase === 'countdown') {
      this.#setPhase('live', this.clock);
    } else if (this.phase === 'roundEnd') {
      const done = this.clock <= 0 || this.players.some((p) => p.kills >= MATCH.killsToWin);
      if (done) this.#finish(); else this.#startRound();
    } else if (this.phase === 'result') {
      this.#toLobby();
    }
  }

  #tickBandage(p, dt) {
    if (!p.bandaging) return;
    p.bandaging.left -= dt;
    if (p.bandaging.left > 0) return;
    const { wound } = p.bandaging;
    p.wounds = p.wounds.filter((w) => w !== wound);
    p.bandaging = null;
    p.bandages--;
    p.hp = Math.min(HEALTH.max, p.hp + HEALTH.bandageHeal);
    this.broadcast({ t: 'healed', id: p.id, hp: p.hp, bandages: p.bandages, part: wound.part, bone: wound.bone, wounds: p.wounds });
  }
}

function isNumbers(list, count) {
  return Array.isArray(list) && list.length === count && list.every(Number.isFinite);
}
