// Every shot in the game: yours, other people's, what they hit and what that looks and sounds like.

import * as THREE from 'three';
import { clamp } from '../shared/noise.js';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const PART = [[/head|neck/, 'head'], [/Arm|hand|finger|thumb/, 'arm'], [/thigh|shin|foot/, 'leg'], [/./, 'torso']];
const partOf = (bone) => PART.find(([test]) => test.test(bone))[1];
const BIG_SPHERE = new THREE.Sphere(v3(), 1e4);
const NEAR_MISS = ['whiz1', 'whiz2', 'whiz3'];

export class Gunfire {
  constructor(game) {
    this.game = game;
    this.raycaster = new THREE.Raycaster();
    this.shot = 0;
  }

  // ---------------------------------------------------------------- your shots

  tryFire() {
    const { game } = this, { controller: c, viewmodel: vm, me, level, audio } = game;
    if (game.phase !== 'live' || vm.boltT < 1 || vm.k.sprint > 0.35 || me.bandage || c.mantle) return;
    const o = c.camera.position.toArray(), d = c.aim().toArray(), shot = ++this.shot, from = vm.muzzle(c.camera, v3());
    game.net.send('fire', { o, d, shot });
    level.bullets.fire({
      o, d, from, mine: true, onImpact: (hit, p) => this.#impact(hit, p, d),
      onPlayer: (origin, dir, t0, t1) => this.#strike(origin, dir, t0, t1, shot),
    });
    c.fired();
    vm.fired();
    me.avatar.fired();
    audio.play('shot', { gain: 0.9, vary: 0.03 });
    game.later(0.24, () => audio.play('bolt', { gain: 0.55 }));
    level.particles.muzzle(from, v3(...d), true);
    if (c.stance > 0) level.particles.groundBlast(v3(from.x, level.world.height(from.x, from.z) + 0.05, from.z));
  }

  // The nearest enemy on this stretch of the bullet's path, if any.
  #strike(origin, dir, t0, t1, shot) {
    let best = null;
    for (const foe of this.game.foes) {
      const hit = foe.alive && foe.avatar && this.#skinHit(foe, origin, dir, t0, t1);
      if (hit && (!best || hit.distance < best.hit.distance)) best = { foe, hit };
    }
    if (!best) return null;
    const { foe, hit } = best, { rig } = foe.avatar;

    let bone = 'head';
    if (hit.object.isSkinnedMesh) {
      const { skinIndex, skinWeight } = hit.object.geometry.attributes;
      let most = 0;
      for (let i = 1; i < 4; i++) if (skinWeight.getComponent(hit.face.a, i) > skinWeight.getComponent(hit.face.a, most)) most = i;
      bone = rig.skeleton.bones[skinIndex.getComponent(hit.face.a, most)].name.replace(/^(finger|thumb)([LR]).*/, 'hand$2').replace('bagFlap', 'hips');
    }
    const node = rig.bones[bone], p = node.worldToLocal(hit.point.clone());
    // Skinned normals are not in the raycast result, so face the wound back along the shot.
    const n = dir.clone().negate().applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).invert());
    if (/Arm|hand/.test(bone)) n.x *= 0.15; else if (/thigh|shin/.test(bone)) n.y *= 0.1;
    n.normalize();
    this.game.net.send('hit', { shot, target: foe.id, part: partOf(bone), bone, p: p.toArray(), n: n.toArray(), dir: dir.toArray() });
    this.game.bleed(hit.point, dir);
    return hit.distance;
  }

  // Tests the bullet against the exact skinned mesh you see, so what looks hit is hit.
  #skinHit(foe, origin, dir, t0, t1) {
    const { rig, object } = foe.avatar, centre = rig.bones.spine.getWorldPosition(v3());
    const along = clamp(centre.clone().sub(origin).dot(dir), t0, t1);
    if (origin.clone().addScaledVector(dir, along).distanceTo(centre) > 1.9) return null;
    object.updateMatrixWorld(true);
    this.raycaster.set(origin, dir);
    this.raycaster.near = t0;
    this.raycaster.far = t1;
    const meshes = Object.values(rig.meshes);
    for (const m of meshes) m.boundingSphere = BIG_SPHERE;
    return this.raycaster.intersectObjects([...meshes, rig.eyes.L.eye, rig.eyes.R.eye], true)[0];
  }

  // ---------------------------------------------------------------- everyone else's

  // shooter: a fighter. When you are watching through their eyes, it sounds and looks like your own.
  others(shooter, o, d) {
    const { game } = this, { audio, level, controller: c } = game, eye = c.camera.position;
    shooter.avatar.fired();
    const muzzle = v3(0, 0.058, -0.86).applyMatrix4(shooter.avatar.gun.root.matrixWorld), dist = eye.distanceTo(muzzle);
    const borrowed = game.watched === shooter, from = borrowed ? game.viewmodel.muzzle(c.camera, v3()) : muzzle;
    if (borrowed) {
      game.viewmodel.fired();
      audio.play('shot', { gain: 0.8 });
      game.later(0.24, () => audio.play('bolt', { gain: 0.5 }));
    } else {
      audio.play('shot', { at: muzzle, gain: 1.6, near: 9, travel: dist });
      if (dist > 25) audio.play('shot_far', { at: muzzle, gain: 1.3, near: 30, travel: dist });
      if (dist < 30) game.later(0.24, () => audio.play('bolt', { at: muzzle, gain: 0.8, near: 2 }));
    }
    level.particles.muzzle(from, v3(...d), borrowed);
    level.bullets.fire({
      o, d, from, mine: false, onImpact: (hit, at) => this.#impact(hit, at, d),
      onNear: (at, miss) => {
        if (borrowed) return;
        audio.play(NEAR_MISS, { at, gain: 1.4 + 2.2 * (1 - miss / 5), near: 2.4 });
        if (miss < 2) c.punch = Math.max(c.punch, 0.35);
      },
    });
  }

  // ---------------------------------------------------------------- where a bullet ends

  #impact({ kind, index, normal }, p, d) {
    const { level, audio } = this.game, { world } = level;
    let n = v3(...normal);
    if (kind === 'snow') {
      kind = world.surface(p.x, p.z);
    } else if (kind === 'tree') {
      const t = world.trees[index], r = t.r * (1 - 0.72 * clamp((p.y - t.y) / t.height)) * 0.955;
      p = v3(t.x + n.x * r, p.y, t.z + n.z * r);
    } else {
      // Snap the mark onto the real facet instead of the simple collision shape.
      this.raycaster.set(p.clone().addScaledVector(v3(...d), -0.8), v3(...d));
      this.raycaster.near = 0;
      this.raycaster.far = 2.4;
      const exact = level.props.surface(index, this.raycaster);
      if (exact) ({ point: p, normal: n } = exact);
    }
    const at = p.clone().addScaledVector(n, 0.03);
    level.marks.impact(kind, p, n);
    level.particles.hit(kind, at, n);
    audio.impact(kind, at);
  }
}
