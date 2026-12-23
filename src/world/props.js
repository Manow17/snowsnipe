// Everything solid that is not a tree: rocks, logs, screens, sandbags, ruins, wrecks.

import * as THREE from 'three';
import { model } from '../engine/models.js';
import { Scatter } from './scatter.js';

const euler = new THREE.Euler();
const turnOf = (p) => new THREE.Quaternion().setFromEuler(euler.set(p.tilt, p.turn, 0, 'YXZ'));

export class Props extends Scatter {
  constructor(scene, world, material) {
    const items = world.props.map((p) => {
      const ball = sphereOf(p.model);
      return { model: p.model, at: [p.x, p.y, p.z], turn: turnOf(p), scale: p.scale, radius: (ball.radius + ball.center.length()) * Math.max(...p.scale) };
    });
    super(scene, items, (name) => ({ near: model(name), material }), { shadows: 58 });
    this.world = world;
    this.probe = new THREE.Mesh();
    this.probe.matrixAutoUpdate = false;
  }

  // The exact surface a ray meets on one prop, instead of its simple collision box.
  surface(index, raycaster) {
    const p = this.world.props[index];
    this.probe.geometry = model(p.model);
    this.probe.matrixWorld.compose(new THREE.Vector3(p.x, p.y, p.z), turnOf(p), new THREE.Vector3(...p.scale));
    const hit = raycaster.intersectObject(this.probe)[0];
    if (!hit) return null;
    return { point: hit.point, normal: hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(this.probe.matrixWorld)) };
  }
}

function sphereOf(name) {
  const geometry = model(name);
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  return geometry.boundingSphere;
}
