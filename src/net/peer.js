// Finds a friend by room code. PeerJS's free public service introduces the two browsers;
// after that the match data flows straight between them, encrypted.

import { Peer } from 'peerjs';
import { peerLink } from './link.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const address = (code) => `snowsnipe-room-${code}`;
const newCode = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');

// Resolves on the emitter's event; rejects on an error from any of the watched emitters.
function first(emitter, event, seconds, watch = [emitter]) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error('Timed out'), { type: 'timeout' })), seconds * 1000);
    emitter.once(event, () => { clearTimeout(timer); resolve(); });
    for (const w of watch) w.once('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

// Opens a room other people can join. onFriend gets a link for everyone who connects.
export async function openDoor(onFriend) {
  for (let tries = 0; tries < 5; tries++) {
    const code = newCode();
    const peer = new Peer(address(code));
    try {
      await first(peer, 'open', 8);
    } catch (e) {
      peer.destroy();
      if (e.type === 'unavailable-id') continue;
      throw e;
    }
    peer.on('connection', (conn) => conn.on('open', () => onFriend(peerLink(conn))));
    // Stay findable if the introduction service hiccups. A running match is not affected.
    peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000));
    return { code, close: () => peer.destroy() };
  }
  throw new Error('No free room code');
}

// Connects to a friend's room and returns the link to it.
export async function knock(code) {
  const peer = new Peer();
  try {
    await first(peer, 'open', 8);
    const conn = peer.connect(address(code), { reliable: true, serialization: 'json' });
    await first(conn, 'open', 15, [conn, peer]);
    const link = peerLink(conn), { close } = link;
    link.close = () => { close(); peer.destroy(); };
    return link;
  } catch (e) {
    peer.destroy();
    throw e;
  }
}
