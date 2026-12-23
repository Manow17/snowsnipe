// Thousands of copies of a few models. Every frame each camera gets a fresh list of what it can
// see: full detail nearby, simple shapes far off, and shadow casters around the player.

import * as THREE from 'three';

const solidShadow = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

export class Scatter {
  // items: { model, at: [x, y, z], turn: Quaternion, scale: [x, y, z], color, radius, middle }
  // looks(model): { near, far, shadow, material, caster, range } where all but near and material may be left out.
  // caster is the material that cuts out the shadow.
  constructor(scene, items, looks, { detail = Infinity, shadows = 0 } = {}) {
    Object.assign(this, { detail, shadows });
    this.groups = new Map();
    const matrix = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3();
    const totals = items.reduce((m, i) => m.set(i.model, (m.get(i.model) ?? 0) + 1), new Map());
    for (const [name, total] of totals) {
      const { near, far, shadow, material, caster = solidShadow, range = Infinity } = looks(name);
      const make = (geometry, mat) => {
        const mesh = new THREE.InstancedMesh(geometry, mat, total);
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(mesh);
        return mesh;
      };
      const group = { near: make(near, material), far: far ? make(far, material) : null, shadow: null, range };
      for (const mesh of [group.near, group.far]) {
        if (!mesh) continue;
        mesh.receiveShadow = true;
        mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      }
      if (shadows) {
        const mesh = group.shadow = make(shadow ?? near, caster);
        mesh.castShadow = true;
        // Only the shadow map ever draws these.
        mesh.onBeforeShadow = () => { mesh.count = mesh.casting; };
        mesh.onBeforeRender = () => { mesh.count = 0; };
      }
      this.groups.set(name, group);
    }
    this.items = items.map((i) => ({
      group: this.groups.get(i.model), color: i.color ?? [1, 1, 1], x: i.at[0], y: i.at[1] + (i.middle ?? 0), z: i.at[2], r: i.radius,
      matrix: Float32Array.from(matrix.compose(p.set(...i.at), i.turn, s.set(...i.scale)).elements),
    }));
    this.frustum = new THREE.Frustum();
    this.sphere = new THREE.Sphere();
    this.view = new THREE.Matrix4();
  }

  // zoom > 1 keeps detail further out, as seen through the scope.
  update(camera, zoom, focus) {
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { x, z } = camera.position, detail = (this.detail * zoom) ** 2, shade = this.shadows ** 2;
    const meshes = [...this.groups.values()].flatMap((g) => [g.near, g.far, g.shadow]).filter(Boolean);
    for (const mesh of meshes) mesh.count = 0;
    for (const item of this.items) {
      const { group } = item, away = (item.x - x) ** 2 + (item.z - z) ** 2;
      if (group.shadow && (item.x - focus.x) ** 2 + (item.z - focus.z) ** 2 < shade) push(group.shadow, item);
      if (away > (group.range * zoom) ** 2) continue;
      this.sphere.center.set(item.x, item.y, item.z);
      this.sphere.radius = item.r;
      if (this.frustum.intersectsSphere(this.sphere)) push(group.far && away > detail ? group.far : group.near, item);
    }
    for (const mesh of meshes) flush(mesh);
    for (const { shadow } of this.groups.values()) if (shadow) shadow.casting = shadow.count;
  }
}

function push(mesh, item) {
  mesh.instanceMatrix.array.set(item.matrix, mesh.count * 16);
  mesh.instanceColor?.array.set(item.color, mesh.count * 3);
  mesh.count++;
}

function flush(mesh) {
  for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) {
    if (!attribute) continue;
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, Math.max(1, mesh.count) * size);
    attribute.needsUpdate = true;
  }
}
