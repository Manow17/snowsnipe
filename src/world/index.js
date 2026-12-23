// A playable map on screen: ground, sky, trees, props, weather and everything bullets leave behind.
// Each map is built once, the first time somebody picks it.

import * as THREE from 'three';
import { foliageMaterial, foliageShadow } from '../engine/foliage.js';
import { SUN_DIR, WIND, propMaterial } from '../engine/materials.js';
import { Bullets } from '../fx/bullets.js';
import { Marks } from '../fx/marks.js';
import { Particles } from '../fx/particles.js';
import { worldOf } from '../shared/maps.js';
import { Fire, Smoke } from './fire.js';
import { Daylight } from './light.js';
import { MOODS } from './moods.js';
import { Plants } from './plants.js';
import { Props } from './props.js';
import { Sky } from './sky.js';
import { Terrain } from './terrain.js';
import { Trees } from './trees.js';
import { Weather } from './weather.js';

const SHADOW_HALF = 40, SHADOW_MAP = 3072;

const levels = new Map();
export function levelOf(name) {
  if (!levels.has(name)) levels.set(name, new Level(name));
  return levels.get(name);
}

class Level {
  constructor(name) {
    const mood = this.mood = MOODS[name], world = this.world = worldOf(name), scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(new THREE.Color(...mood.fog), mood.thick);
    const light = new Daylight(scene);
    light.set(mood);
    this.sun = light.sun;
    const { shadow } = this.sun;
    shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    Object.assign(shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 190 });
    Object.assign(shadow, { bias: -0.0004, normalBias: 0.05, radius: 2.2 });

    const leaves = foliageMaterial({ frost: mood.frost }), wood = propMaterial({ snow: mood.settle });
    this.sky = new Sky(scene, mood);
    this.terrain = new Terrain(scene, world, mood);
    this.props = new Props(scene, world, wood);
    this.scatter = [this.props, new Trees(scene, world, { leaves, leafShadow: foliageShadow(), wood }), new Plants(scene, world, leaves)];
    this.weather = new Weather(scene, world, mood);
    this.fires = world.fires.filter((f) => f.size).map((f) => new Fire(scene, f));
    this.smoke = new Smoke(scene, world.fires.filter((f) => f.smoke), mood.cloudDark);

    this.particles = new Particles(scene, world);
    this.marks = new Marks(scene, world);
    this.bullets = new Bullets(scene, world);
    this.anchor = new THREE.Vector3();
  }

  update(dt) {
    WIND.value += dt;
    this.sky.update(dt);
    this.particles.update(dt);
    for (const f of this.fires) f.update();
    this.smoke.update();
  }

  clear() {
    this.marks.clear();
    this.bullets.clear();
  }

  // Gets the scene ready for one camera: shadows around what it looks at, and only what it can see.
  // zoom > 1 keeps detail further out, for the scope.
  prepare(camera, { distance, zoom = 1, focus = this.anchor }) {
    const step = ((SHADOW_HALF * 2) / SHADOW_MAP) * 8;
    camera.updateMatrixWorld();
    camera.getWorldDirection(this.anchor).multiplyScalar(distance).add(camera.position);
    // Snap to whole texels so shadow edges never crawl.
    this.sun.target.position.set(Math.round(this.anchor.x / step) * step, 0, Math.round(this.anchor.z / step) * step);
    this.sun.position.copy(SUN_DIR).multiplyScalar(95).add(this.sun.target.position);
    for (const s of this.scatter) s.update(camera, zoom, focus);
  }
}
