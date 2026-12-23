// Assembles the forest scene and keeps sun, fog, trees and weather following the camera.

import * as THREE from 'three';
import { World } from '../shared/world.js';
import { SUN_DIR, WIND } from '../engine/materials.js';
import { PALETTE } from '../palette.js';
import { Sky } from './sky.js';
import { Terrain } from './terrain.js';
import { TreeField } from './trees.js';
import { Props } from './props.js';
import { Weather } from './weather.js';

const SHADOW_HALF = 40;

export function addLights(scene) {
  scene.add(new THREE.HemisphereLight('#b4c4dc', '#c9d3e0', 1.45));
  const sun = new THREE.DirectionalLight(PALETTE.sun, 3.1);
  scene.add(sun, sun.target);
  return sun;
}

export class Forest {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(new THREE.Color(0.545, 0.605, 0.675), 0.0074);
    this.data = new World();

    this.sun = addLights(this.scene);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(3072, 3072);
    Object.assign(s.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 190 });
    s.bias = -0.0004;
    s.normalBias = 0.05;
    s.radius = 2.2;

    this.sky = new Sky(this.scene);
    this.terrain = new Terrain(this.scene, this.data);
    this.trees = new TreeField(this.scene, this.data);
    this.props = new Props(this.scene, this.data);
    this.weather = new Weather(this.scene, this.data);
    this.anchor = new THREE.Vector3();
  }

  update(dt) {
    WIND.value += dt;
    this.sky.update(dt);
    this.props.update();
  }

  // Centres the sun's shadow map on what this camera is looking at.
  focus(camera, distance) {
    const step = ((SHADOW_HALF * 2) / 3072) * 8;
    camera.getWorldDirection(this.anchor).multiplyScalar(distance).add(camera.position);
    // Snap to whole texels so shadow edges never crawl.
    const x = Math.round(this.anchor.x / step) * step, z = Math.round(this.anchor.z / step) * step;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.copy(SUN_DIR).multiplyScalar(95).add(this.sun.target.position);
  }
}
