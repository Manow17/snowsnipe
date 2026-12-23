// Every tree on a map: fluffy snowy spruces, their young, and the shattered trunks of the battlefield.

import * as THREE from 'three';
import { model } from '../engine/models.js';
import { Scatter } from './scatter.js';

const UP = new THREE.Vector3(0, 1, 0);
// The size each model was built at, and how many versions of it there are.
const KINDS = {
  spruce: { name: 'spruce', height: 12, r: 0.368, versions: 4 },
  young: { name: 'young', height: 3, r: 0.09, versions: 2 },
  dead: { name: 'dead_tree', height: 6, r: 0.22, versions: 2 },
};

export class Trees extends Scatter {
  constructor(scene, world, { leaves, leafShadow, wood }) {
    const items = world.trees.map((t) => {
      const { name, height, r, versions } = KINDS[t.kind];
      const tall = t.height / height, wide = t.kind === 'young' ? tall * (0.85 + t.tint * 0.4) : t.r / r;
      const light = 0.9 + t.tint * 0.2;
      return {
        model: name + Math.floor(t.variant * versions), at: [t.x, t.y, t.z], turn: new THREE.Quaternion().setFromAxisAngle(UP, t.rot), scale: [wide, tall, wide],
        color: [light, light * (0.98 + t.tint * 0.05), light], radius: t.height / 2 + 1.4, middle: t.height / 2,
      };
    });
    super(scene, items, (name) => {
      if (name.startsWith('dead')) return { near: model(name), material: wood };
      const far = model(`${name}_far`);
      return { near: model(name), far, shadow: far, material: leaves, caster: leafShadow };
    }, { detail: 48, shadows: 52 });
  }
}
