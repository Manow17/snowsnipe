// Seats people in the room this browser is hosting.

import { DEFAULT_LOOKS, sanitizeLook } from '../shared/config.js';
import { Room } from './room.js';

export class Host {
  constructor(world) {
    this.room = new Room(world);
    this.nextId = 1;
  }

  admit(link) {
    const { room } = this;
    const player = { id: this.nextId++, send: (msg) => link.send(msg) };
    let seated = false;
    link.onmessage = (msg) => {
      if (seated) return room.handle(player, msg);
      if (msg.t !== 'join') return;
      if (room.full) return link.send({ t: 'refused', why: 'That room already has two players.' });
      player.name = cleanName(msg.name);
      player.look = sanitizeLook(msg.look, DEFAULT_LOOKS[0]);
      seated = true;
      room.add(player);
    };
    link.onclose = () => {
      if (seated) room.remove(player);
      seated = false;
    };
  }

  close() { this.room.close(); }
}

export function cleanName(name) {
  const text = String(name ?? '').replace(/[^\p{L}\p{N} _.!?-]/gu, '').trim().slice(0, 14);
  return text || 'Snowman';
}
