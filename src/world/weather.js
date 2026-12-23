// Everything floating in the air: snowfall, ash, sunlit dust motes and crisp little flakes skipping over the ground.
// All motion happens on the GPU inside boxes that wrap around the camera.

import * as THREE from 'three';
import { makeRng } from '../shared/noise.js';
import { WORLD } from '../shared/world.js';
import { SUN_DIR, WIND } from '../engine/materials.js';

const VERT = /* glsl */`
attribute vec4 seed;
uniform float time, box, tall, size, viewHeight, speed;
uniform vec3 drift;
uniform sampler2D heights;
varying float vAlpha; varying float vSpin; varying float vSun;
void main() {
  vec3 p = position * vec3(box, tall, box);
  p += drift * time * (0.7 + 0.6 * seed.x);
  p.x += sin(time * (0.5 + seed.y) + seed.z * 6.28) * SWIRL;
  p.z += cos(time * (0.4 + seed.z) + seed.x * 6.28) * SWIRL;
  vec3 half3 = vec3(box, tall, box) * 0.5;
  #ifdef GROUND
    p.xz = mod(p.xz - cameraPosition.xz + half3.xz, half3.xz * 2.0) - half3.xz + cameraPosition.xz;
    ivec2 cell = ivec2(clamp((p.xz + ${(WORLD.size / 2).toFixed(1)}) / ${WORLD.cell.toFixed(2)}, 0.0, ${(WORLD.size / WORLD.cell).toFixed(1)}));
    p.y = texelFetch(heights, cell, 0).r + 0.05 + seed.w * seed.w * tall * (0.6 + 0.4 * sin(time + seed.x * 9.0));
  #else
    p = mod(p - cameraPosition + half3, half3 * 2.0) - half3 + cameraPosition;
  #endif
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float dist = length(mv.xyz);
  vec3 dir = normalize(p - cameraPosition);
  vSun = pow(max(dot(dir, vec3(${SUN_DIR.x.toFixed(4)}, ${SUN_DIR.y.toFixed(4)}, ${SUN_DIR.z.toFixed(4)})), 0.0), 3.0);
  vSpin = seed.w * 6.28 + time * (seed.x - 0.5) * 3.0;
  vAlpha = smoothstep(1.2, 3.0, dist) * smoothstep(box * 0.5, box * 0.36, dist);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(size * (0.55 + seed.y) * projectionMatrix[1][1] * viewHeight * 0.5 / max(dist, 0.1), 1.0, 13.0);
}`;

const FRAG = /* glsl */`
uniform vec3 tint; uniform float opacity;
varying float vAlpha; varying float vSpin; varying float vSun;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  q = mat2(cos(vSpin), -sin(vSpin), sin(vSpin), cos(vSpin)) * q;
  float shape = smoothstep(0.5, 0.4, length(q * vec2(1.0, 1.18)));
  gl_FragColor = vec4(tint * (1.0 + vSun * 0.9) + vec3(0.5, 0.34, 0.14) * vSun, shape * vAlpha * opacity * GLOW);
}`;

function layer({ count, box, tall, size, tint, opacity, drift, swirl, ground, sunOnly, heights, seed }) {
  const rng = makeRng(seed);
  const pos = new Float32Array(count * 3).map(rng), seeds = new Float32Array(count * 4).map(rng);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  const defines = { SWIRL: swirl.toFixed(2), GLOW: sunOnly ? '(0.25 + vSun)' : '1.0' };
  if (ground) defines.GROUND = '';
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, defines, transparent: true, depthWrite: false,
    uniforms: {
      time: WIND, box: { value: box }, tall: { value: tall }, size: { value: size }, viewHeight: { value: 900 }, speed: { value: 1 },
      drift: { value: new THREE.Vector3(...drift) }, tint: { value: new THREE.Color(...tint) }, opacity: { value: opacity }, heights: { value: heights },
    },
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;
  return points;
}

export class Weather {
  constructor(scene, world, mood) {
    const heights = new THREE.DataTexture(world.heights, world.n, world.n, THREE.RedFormat, THREE.FloatType);
    heights.needsUpdate = true;
    const fall = (n) => Math.round(n * mood.snowfall);
    this.layers = [
      layer({ seed: 1, count: fall(6500), box: 30, tall: 22, size: 0.034, tint: [0.95, 0.97, 1], opacity: 0.92, drift: [1.5, -1.25, 0.55], swirl: 0.35 }),
      layer({ seed: 2, count: fall(7000), box: 84, tall: 44, size: 0.075, tint: [0.9, 0.93, 0.98], opacity: 0.72, drift: [2.1, -1.7, 0.8], swirl: 0.6 }),
      layer({ seed: 3, count: 700, box: 16, tall: 10, size: 0.022, tint: [1.1, 0.98, 0.78], opacity: 0.85, drift: [0.22, 0.05, 0.12], swirl: 0.5, sunOnly: true }),
      layer({ seed: 4, count: fall(2600), box: 40, tall: 0.55, size: 0.03, tint: [0.96, 0.98, 1], opacity: 0.95, drift: [3.4, 0, 1.2], swirl: 0.5, ground: true, heights }),
    ];
    if (mood.ash) this.layers.push(layer({ seed: 5, count: 2600, box: 46, tall: 24, size: 0.045, tint: [0.09, 0.08, 0.08], opacity: 0.8, drift: [0.9, -0.42, 0.35], swirl: 0.8 }));
    scene.add(...this.layers);
  }

  setViewHeight(pixels) {
    for (const l of this.layers) l.material.uniforms.viewHeight.value = pixels;
  }
}
