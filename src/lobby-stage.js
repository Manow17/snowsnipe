// Where you and your friend stand around before a match, rifles in hand, on the map you picked.

import * as THREE from 'three';
import { Avatar } from './character/avatar.js';
import { damp } from './shared/noise.js';

const SPOTS = { alone: [[0, 1.7]], pair: [[-0.72, 1.7], [0.72, 1.7]] };

export class LobbyStage {
  constructor(canvas) {
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1500);
    this.actors = new Map();
    this.time = 0;
    this.spin = 0;
    this.spinTo = 0;
    this.fill = new THREE.DirectionalLight('#dfe8f5', 0);

    let dragging = false;
    canvas.addEventListener('pointerdown', () => { dragging = this.actors.size > 0; });
    addEventListener('pointerup', () => { dragging = false; });
    addEventListener('pointermove', (e) => { if (dragging) this.spinTo += e.movementX * 0.009; });
  }

  move(level) {
    this.#clear();
    this.level = level;
    level.scene.add(this.fill, this.fill.target);
  }

  #clear() {
    for (const { avatar } of this.actors.values()) avatar.dispose();
    this.actors.clear();
  }

  preview(look, pose = 'ready') { this.show([{ id: 'me', look, pose }], 'me'); }

  show(players, me) {
    this.me = me;
    const keep = new Set(players.map((p) => p.id));
    for (const [id, a] of this.actors) if (!keep.has(id)) { a.avatar.dispose(); this.actors.delete(id); }
    // You always stand on the left, your friend on the right.
    [...players].sort((a, b) => (b.id === me) - (a.id === me)).forEach((p, i) => {
      const spot = (players.length > 1 ? SPOTS.pair : SPOTS.alone)[i];
      if (!this.actors.has(p.id)) {
        const avatar = new Avatar(p.look, this.level.world);
        this.level.scene.add(avatar.object);
        this.actors.set(p.id, { avatar, x: spot[0] });
      }
      const actor = this.actors.get(p.id);
      actor.avatar.setLook(p.look);
      Object.assign(actor, { pose: p.pose, spot });
    });
    this.fill.intensity = players.length ? 1.15 : 0;
  }

  update(dt) {
    this.time += dt;
    this.spin += (this.spinTo - this.spin) * damp(9, dt);
    const { world } = this.level, { stage } = world, c = Math.cos(stage.turn), s = Math.sin(stage.turn);
    const place = (x, z) => [stage.x + x * c + z * s, stage.z - x * s + z * c];

    for (const [id, a] of this.actors) {
      a.x += (a.spot[0] - a.x) * damp(5, dt);
      const [x, z] = place(a.x, a.spot[1]);
      const yaw = stage.turn - a.x * 0.2 + (id === this.me ? this.spin : 0);
      a.avatar.updateLobby(dt, { x, y: world.height(x, z), z, yaw, pose: a.pose });
    }

    const [cx, cz] = place(Math.sin(this.time * 0.17) * 0.16, 6.05), [tx, tz] = place(0, 1.6);
    const base = Math.max(world.height(cx, cz), world.height(tx, tz) - 0.3);
    this.camera.position.set(cx, base + 1.12 + Math.sin(this.time * 0.23) * 0.03, cz);
    this.camera.lookAt(tx, world.height(tx, tz) + 0.92, tz);
    this.camera.updateMatrixWorld(true);
    this.fill.position.copy(this.camera.position).add(new THREE.Vector3(1.5, 2.6, 0));
    this.fill.target.position.set(tx, base + 1, tz);
    return this.camera;
  }
}
