// What you see through the glass: a live zoomed render, a crisp reticle, and the dark
// crescent that slides in when your eye drifts off centre.

import * as THREE from 'three';

export const LENS_RADIUS = 0.0262;

export function scopeMaterial(texture) {
  return new THREE.ShaderMaterial({
    uniforms: { image: { value: texture }, open: { value: 0 }, shift: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform sampler2D image; uniform float open; uniform vec2 shift; varying vec2 vUv;
      float line(float d, float w) { float aa = fwidth(d); return 1.0 - smoothstep(w - aa, w + aa, abs(d)); }
      void main() {
        float r = length(vUv);
        vec2 uv = vUv * (0.965 + 0.035 * r * r) * 0.5 + 0.5;
        vec3 c = texture2D(image, uv).rgb;
        // Slight colour split and tint right at the rim, like real glass.
        float rim = smoothstep(0.7, 1.0, r);
        c.r = mix(c.r, texture2D(image, uv + vUv * 0.004).r, rim);
        c.b = mix(c.b, texture2D(image, uv - vUv * 0.004).b, rim);
        c *= mix(vec3(1.0), vec3(0.82, 0.95, 1.08), rim);

        // The whole reticle is one small circle with a dot, light-edged so it reads on snow and bark.
        float ring = abs(r - 0.05);
        c = mix(c, vec3(0.85, 0.9, 0.95), (1.0 - smoothstep(0.0045, 0.0085, ring)) * 0.45);
        c = mix(c, vec3(0.012, 0.016, 0.024), line(ring, 0.003) * 0.95);
        c = mix(c, vec3(2.4, 0.16, 0.1), 1.0 - smoothstep(0.0055, 0.0085, r));

        c *= 1.0 - smoothstep(0.86, 0.985, r);
        c *= 1.0 - smoothstep(0.8, 1.12, length(vUv + shift));
        vec3 idle = mix(vec3(0.05, 0.32, 0.52), vec3(0.008, 0.05, 0.1), smoothstep(0.1, 1.0, r));
        gl_FragColor = vec4(mix(idle, c, open), 1.0);
      }`,
  });
}
