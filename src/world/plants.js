// Grass, ferns and bushes. Bushes are cover for the eyes, so they stay visible far away.

import * as THREE from 'three';
import { model } from '../engine/models.js';
import { Scatter } from './scatter.js';

const UP = new THREE.Vector3(0, 1, 0);
const RANGE = { grass: 40, fern: 52, bush: 150 };

export class Plants extends Scatter {
  constructor(scene, world, material) {
    const items = world.plants.map((p) => {
      const light = 0.85 + p.tint * 0.3;
      return {
        model: p.model, at: [p.x, p.y, p.z], turn: new THREE.Quaternion().setFromAxisAngle(UP, p.turn), scale: [p.scale, p.scale, p.scale],
        color: [light, light * (0.96 + p.tint * 0.08), light], radius: 1.3 * p.scale, middle: 0.4,
      };
    });
    super(scene, items, (name) => ({ near: model(name), material, range: RANGE[name.slice(0, -1)] }));
  }
}
