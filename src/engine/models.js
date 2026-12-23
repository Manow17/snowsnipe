// Loads everything made in Blender once and hands out the pieces by name.

import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const FILES = ['forest', 'battlefield', 'guy', 'sniper'];
const parts = new Map();

export async function loadModels(onProgress) {
  const loader = new GLTFLoader().setPath(`${import.meta.env.BASE_URL}models/`);
  let done = 0;
  await Promise.all(FILES.map(async (file) => {
    const { scene } = await loader.loadAsync(`${file}.glb`);
    scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.isSkinnedMesh) o.geometry.userData.joints = o.skeleton.bones.map((b) => b.name);
      parts.set(o.name, o.geometry);
    });
    onProgress?.(++done / FILES.length);
  }));
}

export function model(name) {
  const geometry = parts.get(name);
  if (!geometry) throw new Error(`There is no model called ${name}`);
  return geometry;
}
