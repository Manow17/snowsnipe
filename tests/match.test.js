import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { COOP, DEFAULT_LOOKS, MATCH, TIMING } from '../src/shared/config.js';
import { worldOf } from '../src/shared/maps.js';
import { Room } from '../src/match/room.js';


function setup({ names = ['Ann', 'Bo'] } = {}) {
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
  let shots = 0;
  const shoot = (who, part, bone, target = players.find((p) => p !== who)) => {
    const shot = ++shots;
    wait(TIMING.bolt);
    room.handle(who, { t: 'fire', o: [0, 1, 0], d: [0, 0, 1], shot });
    room.handle(who, { t: 'hit', shot, target: target.id, part, bone, p: [0, 0, 0], n: [0, 0, 1], dir: [0, 0, 1] });
  };
  return { room, players, wait, shoot, stop: () => { players.forEach((p) => room.remove(p)); mock.timers.reset(); } };
}

const begin = ({ room, players, wait }) => {
  players.forEach((p) => room.handle(p, { t: 'ready', on: true }));
  assert.equal(room.phase, 'countdown');
  wait(MATCH.countdown + 0.1);
  assert.equal(room.phase, 'live');
};

test('three body shots kill, a headshot kills at once, first to three wins', () => {
  const game = setup(), { room, players: [a, b], wait, shoot } = game;
  begin(game);

  shoot(a, 'leg', 'thighL');
  assert.equal(b.last('hurt').hp, 55);
  shoot(a, 'arm', 'foreArmR');
  assert.equal(b.last('hurt').hp, 10);
  shoot(a, 'torso', 'chest');
  assert.equal(b.last('kill').victim, b.id);
  assert.equal(room.phase, 'roundEnd');

  for (let i = 2; i <= MATCH.killsToWin; i++) {
    wait(MATCH.roundEnd + MATCH.countdown + 0.2);
    assert.equal(room.phase, 'live');
    shoot(a, 'head', 'head');
    assert.equal(a.kills, i);
  }
  wait(MATCH.roundEnd + 0.1);
  assert.equal(room.phase, 'result');
  assert.equal(b.last('phase').winner, a.id);
  wait(MATCH.resultScreen + 0.1);
  assert.equal(room.phase, 'lobby');
  game.stop();
});

test('bandaging heals once finished, and stops when you are hit', () => {
  const game = setup(), { room, players: [a, b], wait, shoot } = game;
  begin(game);
  shoot(a, 'arm', 'handL');
  room.handle(b, { t: 'bandage', on: true });
  wait(1);
  shoot(a, 'leg', 'shinR');
  assert.equal(b.last('bandage').on, false);
  assert.equal(b.last('healed'), undefined);

  room.handle(b, { t: 'bandage', on: true });
  wait(TIMING.bandage + 0.1);
  assert.equal(b.last('healed').hp, 50);
  assert.equal(b.last('healed').bone, 'shinR');
  assert.equal(b.last('healed').bandages, 1);
  game.stop();
});

test('hits that never had a shot, or shots faster than the bolt, are ignored', () => {
  const game = setup(), { room, players: [a, b] } = game;
  begin(game);
  const hit = { t: 'hit', target: b.id, part: 'head', bone: 'head', p: [0, 0, 0], n: [0, 0, 1], dir: [0, 0, 1] };
  room.handle(a, { ...hit, shot: 9 });
  room.handle(a, { t: 'fire', o: [0, 1, 0], d: [0, 0, 1], shot: 1 });
  room.handle(a, { t: 'fire', o: [0, 1, 0], d: [0, 0, 1], shot: 2 });
  room.handle(a, { ...hit, shot: 2 });
  room.handle(a, { ...hit, shot: 1, p: ['x', 0, 0] });
  assert.equal(b.last('hurt'), undefined);
  game.stop();
});

test('the match ends after five minutes with whoever is ahead', () => {
  const game = setup(), { room, players: [a, b], wait, shoot } = game;
  begin(game);
  shoot(b, 'head', 'head');
  wait(MATCH.roundEnd + MATCH.countdown + MATCH.seconds + 1);
  assert.equal(room.phase, 'result');
  assert.equal(a.last('phase').winner, b.id);
  game.stop();
});

test('a friend leaving sends you back to the lobby', () => {
  const game = setup(), { room, players: [a, b] } = game;
  begin(game);
  room.remove(b);
  assert.equal(room.phase, 'lobby');
  assert.equal(a.last('left').name, 'Bo');
  game.stop();
});

test('the bot hunts down a player who stands still', () => {
  const game = setup({ names: ['Ann'] }), { room, players: [a], wait } = game;
  room.handle(a, { t: 'bot' });
  wait(MATCH.countdown + 0.1);
  const [x, y, z, yaw] = a.last('phase').spawns?.[a.id] ?? a.inbox.findLast((m) => m.spawns).spawns[a.id];
  for (let i = 0; i < 600 && !a.last('kill') && room.phase === 'live'; i++) {
    room.handle(a, { t: 's', s: [x, y, z, yaw, 0, 0, 0, 0, 0, 0] });
    wait(0.5);
  }
  assert.ok(a.last('bots'), 'bot reports where it is');
  assert.ok(a.last('fire') || room.phase === 'result', 'bot shoots or time runs out');
  game.stop();
});

test('spawns are far apart and out of sight of each other on both maps', () => {
  for (const world of [worldOf('forest'), worldOf('battlefield')]) {
    for (let i = 0; i < 25; i++) {
      const [p, q] = world.pickSpawns([]).map((n) => world.hideouts[n]);
      assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 75);
      const eye = (s) => [s.x, world.height(s.x, s.z) + 1.6, s.z];
      assert.equal(world.canSee(eye(p), eye(q)), false);
    }
  }
});

test('a slow timer, as in a hidden tab, still keeps real time', () => {
  const game = setup(), { room } = game;
  begin(game);
  const before = room.clock;
  mock.timers.setTime(Date.now() + 2000);
  mock.timers.tick(50);
  assert.ok(before - room.clock > 1.9);
  game.stop();
});
