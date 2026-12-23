// Hats, hair, beards and extras. Each one is a single solid object made in Blender.

import * as THREE from 'three';
import { model } from '../engine/models.js';
import { REST } from './skeleton.js';

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });

// Modelled in place on the character, so only the bone's own rest position has to come off.
function wear(name, bone, lift = 0) {
  const mesh = new THREE.Mesh(model(name), material);
  mesh.position.copy(REST[bone]).negate().y += lift;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// The meshes for a look, split by the bone they hang on.
export function dress({ soldier, hat, hair, beard, extra }) {
  if (soldier) return { head: [wear('hat_helmet', 'head')], chest: [] };
  const head = [], chest = [], hatted = hat !== 'none';
  // A hat squashes most haircuts flat. An afro refuses.
  if (hair !== 'bald' && (!hatted || hair === 'afro' || hair === 'bowl')) head.push(wear(`hair_${hair}`, 'head'));
  if (hatted) {
    const mesh = wear(`hat_${hat}`, 'head', hair === 'afro' ? 0.115 : 0);
    if (hair === 'bowl') mesh.scale.set(1.09, 1, 1.09);
    head.push(mesh);
  }
  if (beard !== 'none') head.push(wear(`beard_${beard}`, 'head'));
  if (extra === 'scarf') chest.push(wear('extra_scarf', 'chest'));
  else if (extra !== 'none') head.push(wear(`extra_${extra}`, 'head'));
  return { head, chest };
}
