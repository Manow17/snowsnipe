import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Host, cleanName } from '../src/match/host.js';
import { localPair } from '../src/net/link.js';
import { World } from '../src/shared/world.js';

const world = new World();
const settle = () => new Promise((r) => setTimeout(r, 5));

function visitor(host, name) {
  const [mine, theirs] = localPair(), inbox = [];
  mine.onmessage = (m) => inbox.push(m);
  host.admit(theirs);
  mine.send({ t: 'join', name });
  return { link: mine, inbox, last: (t) => inbox.findLast((m) => m.t === t) };
}

test('two people fit in a room, a third is turned away', async () => {
  const host = new Host(world);
  const [a, b, c] = ['Ann', 'Bo', 'Cy'].map((name) => visitor(host, name));
  await settle();
  assert.equal(a.last('joined').id, 1);
  assert.deepEqual(a.last('roster').players.map((p) => p.name), ['Ann', 'Bo']);
  assert.ok(b.last('joined'));
  assert.match(c.last('refused').why, /two players/);
  c.link.close();
  await settle();
  assert.equal(host.room.players.length, 2, 'the refused visitor leaving changes nothing');
  host.close();
});

test('closing the link frees the seat', async () => {
  const host = new Host(world);
  const a = visitor(host, 'Ann'), b = visitor(host, 'Bo');
  await settle();
  b.link.close();
  await settle();
  assert.equal(a.last('left').name, 'Bo');
  assert.equal(host.room.full, false);
  host.close();
});

test('a friend joining replaces the practice bot', async () => {
  const host = new Host(world);
  const a = visitor(host, 'Ann');
  a.link.send({ t: 'bot' });
  await settle();
  assert.equal(host.room.phase, 'countdown');
  visitor(host, 'Bo');
  await settle();
  assert.equal(a.last('roster').phase, 'lobby');
  assert.deepEqual(a.last('roster').players.map((p) => p.name), ['Ann', 'Bo']);
  host.close();
});

test('names are trimmed and stripped of markup', () => {
  assert.equal(cleanName('  <b>Zoë</b>  '), 'bZoëb');
  assert.equal(cleanName(''), 'Snowman');
  assert.equal(cleanName('x'.repeat(40)).length, 14);
});
