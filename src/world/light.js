// The low sun and the soft light from the sky, in the mood of the current map.

import * as THREE from 'three';

export class Daylight {
  constructor(scene) {
    this.sky = new THREE.HemisphereLight();
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true;
    scene.add(this.sky, this.sun, this.sun.target);
  }

  set(mood) {
    this.sky.color.set(mood.above);
    this.sky.groundColor.set(mood.below);
    this.sky.intensity = mood.fill;
    this.sun.color.set(mood.sun);
    this.sun.intensity = mood.sunlight;
  }
}
