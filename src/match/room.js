// One session: lobby -> countdown -> live -> round end -> ... -> result. A duel is played in rounds;
// co-op is one long round against the Germans that ends when one side has nobody left standing.
// Runs in the host's browser and owns health, wounds, score and the clock. Shooters report their own hits.

import { COOP, GAMES, HEALTH, MATCH, POSES, TIMING, sanitizeLook } from '../shared/config.js';
import { worldOf } from '../shared/maps.js';
import { Bot } from './bot.js';
import { muster } from './soldier.js';

const TICK = 50;
// Longest gap to catch up on, for example after the host's PC slept.
const MAX_GAP = 3000;
const PARTS = Object.keys(HEALTH.damage);

export class Room {
  constructor(code = null) {
    this.code = code;
    this.game = 'forest';
    this.players = [];
    this.soldiers = [];
    this.phase = 'lobby';
    this.phaseLeft = 0;
    this.clock = MATCH.seconds;
    this.round = 0;
    this.lastSpawns = [];
    this.last = Date.now();
    this.timer = setInterval(() => this.#catchUp(), TICK);
  }

  get coop() { return GAMES[this.game].coop; }
  get world() { return worldOf(GAMES[this.game].map); }
  get fighters() { return [...this.players, ...this.soldiers]; }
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
      game: this.game,
      players: this.players.map(({ id, name, look, pose, ready, kills, bot }) => ({ id, name, look, pose, ready, kills, bot: !!bot })),
    });
  }

  broadcast(msg, except) {
    for (const p of this.players) if (p !== except && !p.bot) p.send(msg);
  }

  // Everyone this fighter may shoot at. In co-op the two of you cannot hurt each other.
  foes(fighter) {
    if (!this.coop) return this.players.filter((p) => p !== fighter && p.alive);
    return (this.soldiers.includes(fighter) ? this.players : this.soldiers).filter((p) => p.alive);
  }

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
      case 'game':
        if (this.phase !== 'lobby' || !Object.hasOwn(GAMES, msg.game) || msg.game === this.game) return;
        this.game = msg.game;
        // The practice bot only knows the map it was made for.
        this.players = this.humans;
        this.players.forEach((p) => { p.ready = false; });
        this.#sendRoster();
        break;
      case 'bot':
        if (this.phase !== 'lobby' || this.players.length > 1 || this.coop) return;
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
    for (const foe of this.foes(player)) foe.hear?.(player);
  }

  // hit: { shot, target, part, bone, p, n, dir } - p and n are in the bone's local space.
  hit(shooter, msg) {
    if (this.phase !== 'live' || !shooter.alive || !PARTS.includes(msg.part)) return;
    const target = this.foes(shooter).find((f) => f.id === msg.target);
    if (!target || shooter.openShot === null || msg.shot !== shooter.openShot) return;
    if (!isNumbers(msg.p, 3) || !isNumbers(msg.n, 3) || !isNumbers(msg.dir, 3)) return;
    shooter.openShot = null;

    const { part, p, n, dir } = msg;
    const bone = String(msg.bone).slice(0, 16);
    target.hp = Math.max(0, target.hp - this.#damage(shooter, target, part));
    this.#stopBandage(target);
    if (target.hp > 0) target.wounds.push({ part, bone });
    this.broadcast({ t: 'hurt', id: target.id, by: shooter.id, hp: target.hp, part, bone, p, n, dir });
    if (target.hp > 0) return target.hurt?.(shooter);

    target.alive = false;
    shooter.kills++;
    const left = this.soldiers.filter((s) => s.alive).length;
    this.broadcast({ t: 'kill', victim: target.id, killer: shooter.id, part, bone, dir, kills: shooter.kills, left });
    if (!this.coop) return this.#setPhase('roundEnd', MATCH.roundEnd);
    target.back = COOP.back;
    if (!this.players.some((q) => q.alive)) this.#finish('germans');
    else if (!left) this.#finish('allies');
  }

  #damage(shooter, target, part) {
    if (this.soldiers.includes(target)) return COOP.damage[part];
    const full = HEALTH.damage[part];
    return this.soldiers.includes(shooter) && part !== 'head' ? Math.round(full * COOP.hurt) : full;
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
      alive: true, hp: HEALTH.max, wounds: [], bandages: this.coop ? COOP.bandages : HEALTH.bandages, bandaging: null, warned: 0, lastShot: 0, openShot: null, state: null,
    });
  }

  #maybeStart() {
    if (this.players.length < (this.coop ? 1 : 2) || !this.players.every((p) => p.ready)) return;
    this.players.forEach((p) => { p.kills = 0; });
    this.clock = this.coop ? 0 : MATCH.seconds;
    this.round = 0;
    this.#startRound();
  }

  #startRound() {
    this.round++;
    const spots = this.coop ? this.world.starts : this.#duelSpawns();
    const spawns = {};
    this.players.forEach((p, i) => { spawns[p.id] = this.#deploy(p, spots[i]); });
    this.soldiers = this.coop ? muster(this, this.world, this.players.length) : [];
    this.soldiers.forEach((s) => {
      this.#resetBody(s);
      s.hp = COOP.health;
      s.report();
      spawns[s.id] = s.state.slice(0, 4);
    });
    const soldiers = this.soldiers.map(({ id, name, look }) => ({ id, name, look }));
    this.#setPhase('countdown', this.coop ? COOP.countdown : MATCH.countdown, { round: this.round, spawns, soldiers });
  }

  #duelSpawns() {
    this.lastSpawns = this.world.pickSpawns(this.lastSpawns);
    return this.lastSpawns.map((i) => { const s = this.world.hideouts[i]; return [s.x, s.z, s.yaw]; });
  }

  #deploy(player, [x, z, yaw]) {
    const spawn = [x, this.world.height(x, z), z, yaw];
    this.#resetBody(player);
    player.spawn?.(spawn);
    return spawn;
  }

  #setPhase(phase, seconds, extra = {}) {
    this.phase = phase;
    this.phaseLeft = seconds;
    const kills = Object.fromEntries(this.players.map((p) => [p.id, p.kills]));
    this.broadcast({ t: 'phase', phase, left: seconds, clock: this.clock, kills, ...extra });
  }

  // winner: a player id, 'allies', 'germans', or null for a draw.
  #finish(winner) {
    this.#setPhase('result', MATCH.resultScreen, { winner });
  }

  #duelWinner() {
    const [a, b] = this.players;
    return a.kills === b.kills ? null : (a.kills > b.kills ? a : b).id;
  }

  #toLobby() {
    this.players = this.players.filter((p) => !p.bot);
    this.soldiers = [];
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
      this.clock += this.coop ? dt : -dt;
      for (const p of this.fighters) this.#tickBandage(p, dt);
    }
    if (this.phase === 'live' || this.phase === 'roundEnd') {
      for (const p of this.fighters) p.think?.(dt);
      this.#reportBots();
    }
    if (this.phase === 'live') {
      if (this.coop) this.#tickCoop(dt);
      else if (this.clock <= 0) this.#finish(this.#duelWinner());
      return;
    }
    if (this.phaseLeft > 0) return;
    if (this.phase === 'countdown') {
      this.#setPhase('live', this.clock);
    } else if (this.phase === 'roundEnd') {
      const done = this.clock <= 0 || this.players.some((p) => p.kills >= MATCH.killsToWin);
      if (done) this.#finish(this.#duelWinner()); else this.#startRound();
    } else if (this.phase === 'result') {
      this.#toLobby();
    }
  }

  // One message with every computer-controlled fighter that moved since last time.
  #reportBots() {
    const moved = this.fighters.filter((f) => f.bot && f.alive && f.sent !== f.state.join());
    if (!moved.length) return;
    for (const f of moved) f.sent = f.state.join();
    this.broadcast({ t: 'bots', s: Object.fromEntries(moved.map((f) => [f.id, f.state])) });
  }

  #tickCoop(dt) {
    for (const p of this.players) {
      const alarm = Math.max(0, ...this.soldiers.filter((s) => s.alive && (s.target ? s.target === p : s.alarm === 1)).map((s) => s.alarm));
      if (alarm !== p.warned) p.send({ t: 'alarm', level: p.warned = alarm });
      if (p.alive) continue;
      p.back -= dt;
      if (p.back <= 0) this.broadcast({ t: 'back', id: p.id, at: this.#deploy(p, this.world.starts[this.players.indexOf(p)]) });
    }
    const left = this.soldiers.filter((s) => s.alive);
    if (left.length > COOP.lastFew) return;
    const prey = this.players.find((p) => p.alive && p.state);
    if (prey) for (const s of left) s.hunt(prey);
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
