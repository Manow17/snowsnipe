// Needles, leaves and grass: cards cut out of one painted atlas that sway in the wind and carry
// snow. In the models, uv1 holds how much snow a spot catches and how far it swings.

import * as THREE from 'three';
import { WIND, noiseTexture } from './materials.js';

const CUT = 0.42;

let atlas = null;
function foliageAtlas() {
  if (atlas) return atlas;
  atlas = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}models/foliage.png`);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.flipY = false;
  atlas.anisotropy = 8;
  return atlas;
}

// frost: how eagerly snow sticks, from 0 to 1.
export function foliageMaterial({ frost = 1 } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, map: foliageAtlas(), alphaTest: CUT, alphaToCoverage: true,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { noiseTex: { value: noiseTexture() }, wind: WIND, frost: { value: frost } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 uv1; uniform float wind; varying vec2 vLeaf; varying vec3 vSpot;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vLeaf = uv1;
        vec2 home = instanceMatrix[3].xz;
        vSpot = position + vec3(home.x, 0.0, home.y) * 0.37;
        float gust = sin(wind * 0.9 + home.x * 0.11 + home.y * 0.07) * 0.5 + 0.5;
        transformed.y += sin(wind * 2.3 + home.x + position.x * 1.7 + position.z * 1.3) * 0.035 * uv1.y * (0.5 + gust);
        transformed.xz += vec2(0.9, 0.35) * uv1.y * (0.03 * sin(wind * 1.7 + home.y * 3.0 + position.y * 2.0) + 0.02 * gust);
        transformed.xz += vec2(0.9, 0.35) * position.y * position.y * 0.0011 * (gust + 0.25 * sin(wind * 1.7 + home.y));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D noiseTex; uniform float frost; varying vec2 vLeaf; varying vec3 vSpot;')
      .replace('#include <alphatest_fragment>', /* glsl */`#include <alphatest_fragment>
        vec4 clump = texture2D(noiseTex, vSpot.xz * 0.31 + vSpot.y * 0.23);
        vec4 fine = texture2D(noiseTex, vSpot.xz * 1.9 + vSpot.y * 1.3);
        diffuseColor.rgb *= 0.86 + 0.28 * clump.r;
        float settled = smoothstep(0.5, 0.62, vLeaf.x * frost + (fine.g - 0.5) * 0.5 + (clump.b - 0.5) * 0.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.72, 0.81, 0.91), vec3(0.94, 0.96, 0.985), fine.r), settled);`)
      // Leaves are lit by the shape of the whole bush, so their backs never go black.
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(vNormal);')
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.1, 0.09, 0.05);`);
  };
  return mat;
}

// Drawn into the shadow map only, with the same cut-out shape.
export const foliageShadow = () => new THREE.MeshBasicMaterial({ map: foliageAtlas(), alphaTest: CUT, side: THREE.DoubleSide });
