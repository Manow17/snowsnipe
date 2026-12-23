// Grey overcast dome with a pale sun burning through, plus chunky low clouds drifting overhead.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from '../shared/noise.js';
import { SUN_DIR, WIND, noiseTexture } from '../engine/materials.js';

const DOME_FRAG = /* glsl */`
uniform sampler2D noiseTex; uniform float time; uniform vec3 sunDir, horizon, zenith, cloudLit, cloudDark, fog; varying vec3 vDir;
float cloud(vec2 uv) {
  return texture2D(noiseTex, uv).r * 0.5 + texture2D(noiseTex, uv * 2.3 + 0.31).g * 0.32 + texture2D(noiseTex, uv * 5.1 - 0.17).b * 0.18;
}
void main() {
  vec3 dir = normalize(vDir);
  float up = max(dir.y, 0.0);
  vec3 col = mix(horizon, zenith, pow(up, 0.55));
  float sun = max(dot(dir, sunDir), 0.0);

  vec2 uv = dir.xz / (up + 0.16) * 0.075;
  float high = cloud(uv + vec2(time * 0.0016, time * 0.0007));
  float low = cloud(uv * 1.9 + vec2(-time * 0.0034, time * 0.0012) + 0.4);
  float cover = smoothstep(0.38, 0.62, high);
  float dense = smoothstep(0.46, 0.68, low);
  float gap = pow(sun, 26.0);

  col = mix(col, cloudLit, cover * 0.55 * (1.0 - gap * 0.5));
  col = mix(col, cloudDark, dense * 0.55 * smoothstep(0.02, 0.3, up) * (1.0 - gap * 0.75));
  float rim = smoothstep(0.44, 0.52, low) * smoothstep(0.64, 0.52, low);
  col += vec3(1.0, 0.88, 0.68) * rim * pow(sun, 5.0) * 0.55;

  col += vec3(1.0, 0.83, 0.58) * (pow(sun, 5.0) * 0.2 + pow(sun, 42.0) * 0.6);
  col += vec3(1.0, 0.93, 0.78) * smoothstep(0.99885, 0.9992, sun) * 7.0 * (1.0 - dense * 0.45);

  vec3 haze = fog + vec3(0.42, 0.3, 0.13) * pow(sun, 7.0);
  gl_FragColor = vec4(mix(haze, col, smoothstep(-0.02, 0.2, dir.y)), 1.0);
}`;

const CLOUD_FRAG = /* glsl */`
uniform vec3 sunDir, horizon, zenith, cloudLit, cloudDark; varying vec3 vN; varying vec3 vPos; varying float vFade;
void main() {
  vec3 n = normalize(vN);
  vec3 view = normalize(vPos - cameraPosition);
  float lit = smoothstep(-0.7, 0.9, dot(n, normalize(sunDir + vec3(0.0, 0.7, 0.0))));
  vec3 col = mix(cloudDark, cloudLit * 1.04, lit);
  col = mix(col, cloudDark, smoothstep(0.1, -0.7, n.y) * 0.7);
  col += vec3(0.5, 0.4, 0.26) * pow(max(dot(view, sunDir), 0.0), 6.0);
  // Solid shapes that melt into the sky with distance, so no blob ever shows through another.
  vec3 sky = mix(horizon, zenith, pow(max(view.y, 0.0), 0.55));
  gl_FragColor = vec4(mix(sky, col, 0.62 * vFade), 1.0);
}`;

export class Sky {
  constructor(scene, mood) {
    const tones = Object.fromEntries(['horizon', 'zenith', 'cloudLit', 'cloudDark', 'fog'].map((k) => [k, { value: new THREE.Vector3(...mood[k]) }]));
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(900, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
        uniforms: { noiseTex: { value: noiseTexture() }, time: WIND, sunDir: { value: SUN_DIR }, ...tones },
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }',
        fragmentShader: DOME_FRAG,
      }),
    );
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.#addClouds(scene, tones);
  }

  #addClouds(scene, tones) {
    const rng = makeRng(77);
    const shapes = Array.from({ length: 4 }, () => cloudGeometry(rng));
    const material = new THREE.ShaderMaterial({
      fog: false,
      uniforms: { sunDir: { value: SUN_DIR }, ...tones },
      vertexShader: /* glsl */`
        varying vec3 vN; varying vec3 vPos; varying float vFade;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vPos = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
          vFade = smoothstep(430.0, 250.0, length(w.xz));
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: CLOUD_FRAG,
    });
    this.clouds = Array.from({ length: 24 }, (_, i) => {
      const mesh = new THREE.Mesh(shapes[i % 4], material);
      mesh.position.set((rng() - 0.5) * 760, 74 + rng() * 46, (rng() - 0.5) * 760);
      mesh.scale.set(20 + rng() * 17, 8 + rng() * 6, 17 + rng() * 13);
      mesh.rotation.y = rng() * 6.28;
      mesh.userData.speed = 1.3 + rng() * 1.5;
      scene.add(mesh);
      return mesh;
    });
  }

  update(dt) {
    for (const c of this.clouds) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 400) c.position.x = -400;
    }
  }
}

function cloudGeometry(rng) {
  const blobs = Array.from({ length: 13 }, (_, i) => {
    const g = new THREE.IcosahedronGeometry(1, 3);
    const t = (i / 12) * 2 - 1;
    const s = (1 - t * t * 0.55) * (0.55 + rng() * 0.4);
    g.scale(s, s * (0.8 + rng() * 0.45), s);
    g.translate(t * 1.9, (rng() - 0.35) * 0.5, (rng() - 0.5) * 1.1);
    return g;
  });
  const merged = mergeGeometries(blobs);
  const p = merged.attributes.position, n = merged.attributes.normal;
  // Bend normals toward the whole cloud's shape so the blobs melt into one puffy form.
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3(p.getX(i) * 0.4, p.getY(i) * 1.2, p.getZ(i) * 0.8).normalize();
    v.multiplyScalar(0.75).add(new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).multiplyScalar(0.45)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.2) p.setY(i, -0.2 + (p.getY(i) + 0.2) * 0.6);
  return merged;
}
