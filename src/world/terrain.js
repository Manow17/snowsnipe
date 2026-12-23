// Snow ground: chunked mesh of the shared heightfield with a stylized snow/ice shader,
// plus a coarse ring of hills outside the play area.

import * as THREE from 'three';
import { WORLD } from '../shared/world.js';
import { clamp, smoothstep } from '../shared/noise.js';
import { SUN_DIR, noiseTexture } from '../engine/materials.js';

const CHUNK = 44;

export class Terrain {
  constructor(scene, world) {
    this.world = world;
    this.material = snowMaterial();
    const shade = bakeShade(world);
    const chunks = (world.n - 1) / CHUNK;
    for (let cz = 0; cz < chunks; cz++) {
      for (let cx = 0; cx < chunks; cx++) {
        const mesh = new THREE.Mesh(chunkGeometry(world, shade, cx * CHUNK, cz * CHUNK), this.material);
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        mesh.matrixAutoUpdate = false;
        scene.add(mesh);
      }
    }
    const ring = new THREE.Mesh(ringGeometry(world), this.material);
    ring.matrixAutoUpdate = false;
    scene.add(ring);
  }
}

// shade: r = soft contact shadow near trunks, rocks and cracks. g = mossy patches at tree roots.
function bakeShade(world) {
  const { n, half } = world;
  const shade = new Float32Array(n * n * 2);
  const splat = (x, z, radius, dark, moss) => {
    const r = Math.ceil(radius / WORLD.cell);
    const ci = Math.round((x + half) / WORLD.cell), cj = Math.round((z + half) / WORLD.cell);
    for (let j = Math.max(0, cj - r); j <= Math.min(n - 1, cj + r); j++) {
      for (let i = Math.max(0, ci - r); i <= Math.min(n - 1, ci + r); i++) {
        const k = 1 - Math.hypot(i - ci, j - cj) * WORLD.cell / radius;
        if (k <= 0) continue;
        const at = (j * n + i) * 2;
        shade[at] = 1 - (1 - shade[at]) * (1 - dark * k * k);
        shade[at + 1] = Math.max(shade[at + 1], moss * k);
      }
    }
  };
  for (const t of world.trees) {
    if (t.kind === 'young') splat(t.x, t.z, 1.1, 0.5, 0.5);
    else { splat(t.x, t.z, 2.9, 0.42, 0); splat(t.x, t.z, 0.75 + t.tint * 0.5, 0.35, 1); }
  }
  for (const r of world.rocks) splat(r.x, r.z, r.sx * 1.7, 0.5, 0.35);
  for (const l of world.logs) {
    for (let k = 0; k <= 8; k++) splat(l.a[0] + (l.b[0] - l.a[0]) * k / 8, l.a[2] + (l.b[2] - l.a[2]) * k / 8, 0.9, 0.28, 0.4);
  }
  return shade;
}

function chunkGeometry(world, shade, i0, j0) {
  const { n, half, heights } = world;
  const side = CHUNK + 1;
  const pos = new Float32Array(side * side * 3), nor = new Float32Array(side * side * 3), tint = new Float32Array(side * side * 3);
  const H = (i, j) => heights[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)];
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const gi = i0 + i, gj = j0 + j, k = (j * side + i) * 3;
      const h = H(gi, gj);
      pos.set([gi * WORLD.cell - half, h, gj * WORLD.cell - half], k);
      const nx = H(gi - 1, gj) - H(gi + 1, gj), nz = H(gi, gj - 1) - H(gi, gj + 1), ny = WORLD.cell * 2;
      const len = Math.hypot(nx, ny, nz);
      nor.set([nx / len, ny / len, nz / len], k);
      const around = (H(gi - 4, gj) + H(gi + 4, gj) + H(gi, gj - 4) + H(gi, gj + 4)) / 4;
      const pit = smoothstep(0.12, 1.3, around - h);
      const at = (gj * n + gi) * 2;
      tint.set([1 - (1 - shade[at]) * (1 - pit * 0.62), shade[at + 1], pit], k);
    }
  }
  const index = [];
  for (let j = 0; j < CHUNK; j++) {
    for (let i = 0; i < CHUNK; i++) {
      const a = j * side + i, b = a + 1, c = a + side, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  return geometry(pos, nor, tint, index);
}

function ringGeometry(world) {
  const inner = world.half - 1.5, outer = 420, rings = 22, sides = 128;
  const pos = [], tint = [], index = [];
  for (let r = 0; r <= rings; r++) {
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const c = Math.cos(a), d = Math.sin(a);
      const square = inner / Math.max(Math.abs(c), Math.abs(d));
      const k = (r / rings) ** 1.5;
      const rad = square + (outer - square) * k;
      const x = c * rad, z = d * rad;
      pos.push(x, world.baseHeight(x, z) - (r === 0 ? 0.6 : 0), z);
      tint.push(0, 0, 0);
      if (r && s) {
        const p = r * (sides + 1) + s, q = p - sides - 1;
        index.push(q - 1, q, p - 1, q, p, p - 1);
      }
    }
  }
  const geo = geometry(new Float32Array(pos), null, new Float32Array(tint), index);
  geo.computeVertexNormals();
  if (geo.attributes.normal.getY(5) < 0) {
    geo.setIndex(index.map((_, i) => index[i - (i % 3) + (2 - (i % 3))]));
    geo.computeVertexNormals();
  }
  return geo;
}

function geometry(pos, nor, tint, index) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (nor) geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  geo.setIndex(index);
  return geo;
}

function snowMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.noiseTex = { value: noiseTexture() };
    shader.uniforms.sunDir = { value: SUN_DIR };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 tint; varying vec3 vTint; varying vec3 vWorld; varying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = tint; vWorld = position; vWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        uniform sampler2D noiseTex; uniform vec3 sunDir;
        varying vec3 vTint; varying vec3 vWorld; varying vec3 vWorldN;
        float snowHash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 wn = normalize(vWorldN);
        vec4 wide = texture2D(noiseTex, vWorld.xz * 0.021);
        vec4 mid = texture2D(noiseTex, vWorld.xz * 0.13 + wide.rg * 0.12);
        vec4 fine = texture2D(noiseTex, vWorld.xz * 0.61);
        // Soft brushed value steps instead of realistic grain.
        float brush = smoothstep(0.36, 0.62, mid.r * 0.7 + fine.g * 0.3);
        vec3 snow = mix(vec3(0.76, 0.83, 0.92), vec3(0.93, 0.95, 0.975), brush);
        snow = mix(snow, vec3(0.955, 0.95, 0.94), smoothstep(0.5, 0.75, wide.b) * 0.5);

        // Steep faces show layered blue ice and stone.
        float steep = smoothstep(0.84, 0.66, wn.y + (mid.g - 0.5) * 0.16);
        float band = fract(vWorld.y * 1.75 + mid.b * 0.9 + wide.r * 2.0);
        vec3 wall = mix(vec3(0.3, 0.39, 0.51), vec3(0.47, 0.58, 0.7), smoothstep(0.25, 0.32, band));
        wall = mix(wall, vec3(0.66, 0.77, 0.87), smoothstep(0.82, 0.88, band));
        wall *= 0.85 + 0.3 * fine.r;
        vec3 ground = mix(snow, wall, steep);

        float moss = smoothstep(0.32, 0.62, vTint.g * (0.55 + 0.9 * mid.a)) * (1.0 - steep);
        ground = mix(ground, mix(vec3(0.2, 0.28, 0.1), vec3(0.42, 0.52, 0.2), fine.b), moss * 0.85);
        ground = mix(ground, ground * vec3(0.5, 0.62, 0.8), vTint.r);
        diffuseColor.rgb = ground;`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        vec2 ripple = (texture2D(noiseTex, vWorld.xz * vec2(0.09, 0.19)).rg - 0.5) * 0.42
          + (texture2D(noiseTex, vWorld.xz * 0.72).gb - 0.5) * 0.24;
        normal = normalize(normal + mat3(viewMatrix) * vec3(ripple.x, 0.0, ripple.y) * (1.0 - steep));`)
      .replace('#include <opaque_fragment>', /* glsl */`
        // Tiny glints that flicker as you move, only on clean lit snow nearby.
        vec3 toEye = cameraPosition - vWorld;
        float eyeDist = length(toEye);
        vec3 cell = floor(vWorld * 48.0);
        float glint = snowHash(cell);
        vec3 facet = normalize(vec3(snowHash(cell + 3.1), 1.1, snowHash(cell + 7.7)) - vec3(0.5, 0.0, 0.5));
        float flash = pow(max(dot(facet, normalize(toEye / eyeDist + sunDir)), 0.0), 60.0);
        outgoingLight += step(0.93, glint) * flash * 2.2 * smoothstep(17.0, 2.0, eyeDist) * (1.0 - steep) * (1.0 - vTint.r) * dot(reflectedLight.directDiffuse, vec3(0.6));
        #include <opaque_fragment>`);
  };
  return mat;
}
