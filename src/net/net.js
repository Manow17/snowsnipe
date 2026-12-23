// The game's line to the match: send(type, data) out, handlers in. With a code you join a
// friend's room; without one, this browser opens a room and runs the match itself.

import { Host } from '../match/host.js';
import { localPair } from './link.js';
import { knock, openDoor } from './peer.js';

const TROUBLE = {
  'peer-unavailable': 'No room with that code. Your friend has to keep the game open.',
  timeout: 'Could not reach your friend. One of your networks may be blocking direct connections.',
};

export class Net {
  constructor(handlers, world) {
    this.handlers = handlers;
    this.world = world;
    this.id = null;
    addEventListener('pagehide', () => this.close());
  }

  async connect({ name, look, code }) {
    this.close();
    const attempt = this.attempt = {};
    const current = () => this.attempt === attempt;
    try {
      const { link, close } = await (code ? this.#visit(code) : this.#host());
      if (!current()) return close();
      this.link = link;
      this.shut = close;
      link.onmessage = (msg) => {
        if (!current()) return;
        if (msg.t === 'joined') this.id = msg.id;
        if (Object.hasOwn(this.handlers, msg.t)) this.handlers[msg.t](msg);
      };
      link.onclose = () => { if (current()) this.handlers.closed(); };
      this.send('join', { name, look });
    } catch (e) {
      if (current()) this.handlers.refused({ why: TROUBLE[e.type] ?? 'Could not connect. Check your internet and try again.' });
    }
  }

  async #visit(code) {
    const link = await knock(code);
    return { link, close: () => link.close() };
  }

  async #host() {
    const host = new Host(this.world);
    // Without internet nobody can join, but practising against the bot still works.
    const door = await openDoor((friend) => host.admit(friend)).catch(() => null);
    host.room.code = door?.code ?? null;
    const [mine, theirs] = localPair();
    host.admit(theirs);
    return { link: mine, close: () => { host.close(); door?.close(); } };
  }

  send(t, data = {}) { this.link?.send({ t, ...data }); }

  close() {
    this.attempt = null;
    this.shut?.();
    this.link = this.shut = null;
  }
}
