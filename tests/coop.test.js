import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { COOP, DEFAULT_LOOKS, FLAG, TIMING } from '../src/shared/config.js';
import { Room } from '../src/match/room.js';

function setup(names = ['Ann', 'Bo']) {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1e6 });
  const room = new Room();
  const players = names.map((name, i) => {
    const p = { id: i + 1, name, look: DEFAULT_LOOKS[0], inbox: [] };
    p.send = (m) => p.inbox.push(structuredClone(m));
    p.last = (t) => p.inbox.findLast((m) => m.t === t);
    room.add(p);
    return p;
  });
  const wait = (s) => { for (let i = 0; i < s * 20; i++) mock.timers.tick(50); };
  room.handle(players[0], { t: 'game', game: 'coop' });
  players.forEach((p) => room.handle(p, { t: 'ready', on: true }));
  wait(COOP.countdown + 0.1);
  let shots = 0;
  const shoot = (who, target, part = 'head') => {
    wait(TIMING.bolt);
    room.handle(who, { t: 'fire', o: [0, 1, 0], d: [0, 0, 1], shot: ++shots });
    room.handle(who, { t: 'hit', shot: shots, target: target.id, part, bone: 'chest', p: [0, 0, 0], n: [0, 0, 1], dir: [0, 0, 1] });
  };
  return { room, players, wait, shoot, stop: () => { players.forEach((p) => room.remove(p)); mock.timers.reset(); } };
}

test('killing every German wins, and friends cannot hurt each other', () => {
  const game = setup(), { room, players: [a, b], shoot } = game;
  assert.equal(room.phase, 'live');
  assert.equal(room.soldiers.length, COOP.soldiers[1]);
  shoot(a, b);
  assert.equal(b.hp, 100);
  for (const [i, s] of room.soldiers.entries()) {
    assert.equal(room.phase, 'live');
    shoot(i % 2 ? a : b, s);
    assert.equal(a.last('kill').left, room.soldiers.length - i - 1);
  }
  assert.equal(room.phase, 'result');
  assert.equal(a.last('phase').winner, 'allies');
  game.stop();
});

test('a fallen player returns while the other holds out; both down loses', () => {
  const game = setup(), { room, players: [a, b], shoot, wait } = game;
  shoot(room.soldiers[0], a);
  assert.equal(a.alive, false);
  assert.equal(room.phase, 'live');
  wait(COOP.back + 0.1);
  assert.equal(a.alive, true);
  assert.equal(b.last('back').id, a.id);
  shoot(room.soldiers[1], a);
  shoot(room.soldiers[2], b);
  assert.equal(room.phase, 'result');
  assert.equal(a.last('phase').winner, 'germans');
  game.stop();
});

test('alone you face fewer, and lying still at the start keeps you hidden', () => {
  const game = setup(['Ann']), { room, players: [a], wait } = game;
  assert.equal(room.soldiers.length, COOP.soldiers[0]);
  const [x, y, z, yaw] = a.inbox.findLast((m) => m.spawns).spawns[a.id];
  for (let i = 0; i < 40; i++) { room.handle(a, { t: 's', s: [x, y, z, yaw, 0, 2 << 8, 0, 0, 0, 0] }); wait(0.5); }
  assert.equal(a.last('alarm'), undefined);
  assert.equal(a.hp, 100);
  game.stop();
});

test('standing in front of them gets you spotted and shot', () => {
  const game = setup(['Ann']), { room, players: [a], wait } = game;
  const s = room.soldiers[0], [x, , z, yaw] = s.state;
  const px = x - Math.sin(yaw) * 9, pz = z - Math.cos(yaw) * 9;
  for (let i = 0; i < 60 && !a.last('hurt'); i++) {
    room.handle(a, { t: 's', s: [px, room.world.height(px, pz), pz, 0, 0, FLAG.sprint, 4, 0, 0, 0] });
    wait(0.5);
  }
  assert.ok(a.inbox.some((m) => m.t === 'alarm' && m.level === 2));
  assert.ok(a.last('fire'));
  game.stop();
});

test('patrols walk their routes without getting stuck', () => {
  const game = setup(), { room, wait } = game;
  const walked = new Map(room.soldiers.map((s) => [s, 0]));
  for (let i = 0; i < 120; i++) {
    const before = room.soldiers.map((s) => [s.pos.x, s.pos.z]);
    wait(1);
    room.soldiers.forEach((s, k) => walked.set(s, walked.get(s) + Math.hypot(s.pos.x - before[k][0], s.pos.z - before[k][1])));
  }
  for (const [s, metres] of walked) if (s.post.route.length > 1) assert.ok(metres > 40, `${s.name} at ${s.pos.x.toFixed()},${s.pos.z.toFixed()} only walked ${metres.toFixed()} m`);
  game.stop();
});
