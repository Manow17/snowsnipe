// The clearing where you and your friend stand around before a match, rifles in hand.

import * as THREE from 'three';
import { Avatar } from './character/avatar.js';
import { damp } from './shared/noise.js';

const FACING = -0.28;
const SPOTS = { alone: [[0, 1.7]], pair: [[-0.72, 1.7], [0.72, 1.7]] };

export class LobbyStage {
  constructor(forest, canvas) {
    this.forest = forest;
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1500);
    this.actors = new Map();
    this.time = 0;
    this.spin = 0;
    this.spinTo = 0;
    this.fill = new THREE.DirectionalLight('#dfe8f5', 0);
    forest.scene.add(this.fill, this.fill.target);

    let dragging = false;
    canvas.addEventListener('pointerdown', () => { dragging = this.actors.size > 0; });
    addEventListener('pointerup', () => { dragging = false; });
    addEventListener('pointermove', (e) => { if (dragging) this.spinTo += e.movementX * 0.009; });
  }

  preview(look, pose = 'ready') { this.show([{ id: 'me', look, pose }], 'me'); }

  show(players, me) {
    this.me = me;
    const keep = new Set(players.map((p) => p.id));
    for (const [id, a] of this.actors) if (!keep.has(id)) { a.avatar.dispose(); this.actors.delete(id); }
    // You always stand on the left, your friend on the right.
    [...players].sort((a, b) => (b.id === me) - (a.id === me)).forEach((p, i) => {
      let actor = this.actors.get(p.id);
      if (!actor) {
        actor = { avatar: new Avatar(p.look, this.forest.data), x: 0, fresh: true };
        this.forest.scene.add(actor.avatar.object);
        this.actors.set(p.id, actor);
      }
      actor.avatar.setLook(p.look);
      actor.pose = p.pose;
      actor.spot = (players.length > 1 ? SPOTS.pair : SPOTS.alone)[i];
      if (actor.fresh) { actor.x = actor.spot[0]; actor.fresh = false; }
    });
    this.fill.intensity = players.length ? 1.15 : 0;
  }

  update(dt) {
    this.time += dt;
    this.spin += (this.spinTo - this.spin) * damp(9, dt);
    const world = this.forest.data;
    const c = Math.cos(FACING), s = Math.sin(FACING);
    const place = (x, z) => [x * c + z * s, -x * s + z * c];

    for (const [id, a] of this.actors) {
      a.x += (a.spot[0] - a.x) * damp(5, dt);
      const [x, z] = place(a.x, a.spot[1]);
      const yaw = FACING - a.x * 0.2 + (id === this.me ? this.spin : 0);
      a.avatar.updateLobby(dt, { x, y: world.height(x, z), z, yaw, pose: a.pose });
    }

    const [cx, cz] = place(Math.sin(this.time * 0.17) * 0.16, 6.05);
    const base = world.height(cx, cz);
    this.camera.position.set(cx, base + 1.12 + Math.sin(this.time * 0.23) * 0.03, cz);
    const [tx, tz] = place(0, 1.6);
    this.camera.lookAt(tx, base + 0.92, tz);
    this.camera.updateMatrixWorld(true);
    this.fill.position.copy(this.camera.position).add(new THREE.Vector3(1.5, 2.6, 0));
    this.fill.target.position.set(tx, base + 1, tz);
    return this.camera;
  }
}
