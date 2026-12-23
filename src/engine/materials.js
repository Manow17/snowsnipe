// Shared look: patched fog, a tileable noise texture and the flat-shaded low-poly materials.

import * as THREE from 'three';
import { makeRng, smoothstep } from '../shared/noise.js';
import { PALETTE } from '../palette.js';

export const SUN_DIR = new THREE.Vector3(-0.52, 0.42, -0.62).normalize();
export const WIND = { value: 0 };

const vec = (v) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;

// Fog glows warm toward the sun and settles thicker in low ground.
export function installFog() {
  THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogRay;\n#endif';
  THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogRay = mvPosition.xyz * mat3(viewMatrix);\n#endif';
  THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor;\n uniform float fogDensity;\n varying vec3 vFogRay;\n#endif';
  THREE.ShaderChunk.fog_fragment = /* glsl */`
  #ifdef USE_FOG
    float fogDist = length(vFogRay);
    float fogSun = pow(max(dot(vFogRay / fogDist, ${vec(SUN_DIR)}), 0.0), 7.0);
    float fogLow = 1.0 + 0.55 * smoothstep(5.0, -4.0, cameraPosition.y + vFogRay.y);
    float fogAmount = 1.0 - exp(-pow(fogDist * fogDensity * fogLow, 1.45));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor + vec3(0.42, 0.3, 0.13) * fogSun, clamp(fogAmount, 0.0, 1.0));
  #endif`;
}

// RGBA value noise that tiles, one independent field per channel.
export function makeNoiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let ch = 0; ch < 4; ch++) {
    const rng = makeRng(900 + ch);
    for (const [cells, amp] of [[8, 0.5], [16, 0.27], [32, 0.15], [64, 0.08]]) {
      const grid = Array.from({ length: cells * cells }, rng);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const gx = (x / size) * cells, gy = (y / size) * cells;
          const i = Math.floor(gx), j = Math.floor(gy);
          const u = smoothstep(0, 1, gx - i), v = smoothstep(0, 1, gy - j);
          const at = (a, b) => grid[(b % cells) * cells + (a % cells)];
          const n = (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
          data[(y * size + x) * 4 + ch] += n * amp * 255;
        }
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

let shared = null;
export const noiseTexture = () => (shared ??= makeNoiseTexture());

export function lowPoly(options = {}) {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, ...options });
}

// Props get painterly value variation and snow that settles on anything facing up.
export function propMaterial({ snow = 0.62, strata = 0 } = {}) {
  const mat = lowPoly({ roughness: 0.92 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.noiseTex = { value: noiseTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vProp; varying vec3 vPropN;')
      .replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
        vec4 propPos = vec4(transformed, 1.0); vec3 propN = objectNormal;
        #ifdef USE_INSTANCING
          propPos = instanceMatrix * propPos; propN = mat3(instanceMatrix) * propN;
        #endif
        vProp = (modelMatrix * propPos).xyz; vPropN = normalize(mat3(modelMatrix) * propN);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D noiseTex; varying vec3 vProp; varying vec3 vPropN;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 blend = abs(vPropN); blend /= blend.x + blend.y + blend.z;
        vec4 grain = texture2D(noiseTex, vProp.zy * 0.33) * blend.x + texture2D(noiseTex, vProp.xz * 0.33) * blend.y + texture2D(noiseTex, vProp.xy * 0.33) * blend.z;
        diffuseColor.rgb *= 0.8 + 0.42 * grain.r;
        diffuseColor.rgb *= 1.0 - ${strata.toFixed(2)} * smoothstep(0.52, 0.6, fract(vProp.y * 2.4 + grain.g * 1.3)) * 0.35;
        float settle = smoothstep(${(1 - snow).toFixed(2)}, ${(1 - snow + 0.16).toFixed(2)}, vPropN.y + (grain.b - 0.5) * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.905, 0.955), settle);`);
  };
  return mat;
}

export const color = (hex) => new THREE.Color(hex);
export const snowColor = () => color(PALETTE.snow);
