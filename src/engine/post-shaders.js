export const FULLSCREEN_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const BLOOM_DOWN = /* glsl */`
uniform sampler2D tex; uniform vec2 texel; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tex, vUv).rgb * 0.25;
  c += (texture2D(tex, vUv + texel * vec2( 1.0,  1.0)).rgb + texture2D(tex, vUv + texel * vec2(-1.0,  1.0)).rgb
      + texture2D(tex, vUv + texel * vec2( 1.0, -1.0)).rgb + texture2D(tex, vUv + texel * vec2(-1.0, -1.0)).rgb) * 0.125;
  c += (texture2D(tex, vUv + texel * vec2( 2.0, 0.0)).rgb + texture2D(tex, vUv + texel * vec2(-2.0, 0.0)).rgb
      + texture2D(tex, vUv + texel * vec2( 0.0, 2.0)).rgb + texture2D(tex, vUv + texel * vec2( 0.0,-2.0)).rgb) * 0.0625;
  gl_FragColor = vec4(min(c, vec3(24.0)), 1.0);
}`;

export const BLOOM_UP = /* glsl */`
uniform sampler2D tex; uniform sampler2D base; uniform vec2 texel; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tex, vUv).rgb * 4.0;
  c += (texture2D(tex, vUv + texel * vec2(1.0, 0.0)).rgb + texture2D(tex, vUv - texel * vec2(1.0, 0.0)).rgb
      + texture2D(tex, vUv + texel * vec2(0.0, 1.0)).rgb + texture2D(tex, vUv - texel * vec2(0.0, 1.0)).rgb) * 2.0;
  c += texture2D(tex, vUv + texel).rgb + texture2D(tex, vUv - texel).rgb
     + texture2D(tex, vUv + texel * vec2(1.0, -1.0)).rgb + texture2D(tex, vUv + texel * vec2(-1.0, 1.0)).rgb;
  gl_FragColor = vec4(mix(texture2D(base, vUv).rgb, c / 16.0, 0.68), 1.0);
}`;

export const COMPOSITE = /* glsl */`
uniform sampler2D scene, bloom, blurred;
uniform float aspect, time, hurt, dying, black, eyelid, scope, scopeRadius;
uniform vec2 scopeCenter;
varying vec2 vUv;

// Khronos PBR Neutral: leaves palette colours alone and only rolls off bright highlights.
vec3 neutral(vec3 c) {
  float low = min(c.r, min(c.g, c.b));
  c -= low < 0.08 ? low - 6.25 * low * low : 0.04;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float d = 0.24, squeezed = 1.0 - d * d / (peak + d - 0.76);
  return mix(c * squeezed / peak, vec3(squeezed), 1.0 - 1.0 / (0.15 * (peak - squeezed) + 1.0));
}
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }

void main() {
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
  vec3 col = texture2D(scene, vUv).rgb;
  vec3 glow = texture2D(bloom, vUv).rgb;

  // Everything outside the scope falls out of focus and into shade.
  float away = length((vUv - scopeCenter) * vec2(aspect, 1.0)) - scopeRadius;
  float outside = scope * smoothstep(0.0, 0.055, away);
  col = mix(col, texture2D(blurred, vUv).rgb, outside);
  glow *= 1.0 - 0.7 * scope;
  col = mix(col, glow, 0.055) + max(glow - 1.0, 0.0) * 0.2;
  col = mix(col, vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.9, 1.0, 1.12), outside);
  col *= 1.0 - outside * (0.6 + 0.34 * smoothstep(0.0, 0.4, away));

  // Tone + grade: cool lifted shadows, warm highlights, a touch of extra colour.
  col = neutral(col * 1.1);
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(luma), col, 1.06), 0.0);
  col += vec3(-0.004, 0.0, 0.008) * (1.0 - luma);

  float edge = length(p * vec2(0.78 / max(aspect, 1.0) * 1.6, 1.0));
  col *= 1.0 - 0.3 * smoothstep(0.42, 1.02, edge);

  // Clean red frame when you are hurt, then darkness creeping in when you are nearly dead.
  vec2 q = abs(vUv - 0.5) * 2.0;
  float frame = pow(pow(q.x, 5.0) + pow(q.y, 5.0), 0.2);
  float pulse = 0.88 + 0.12 * sin(time * 5.2);
  float red = smoothstep(1.02 - 0.42 * hurt, 1.1, frame) * hurt;
  col = mix(col, vec3(0.62, 0.02, 0.035), clamp(red * pulse, 0.0, 0.92));
  float dark = smoothstep(1.0 - 0.78 * dying * pulse, 1.18, edge + 0.32 * dying);
  col *= 1.0 - dark * min(1.0, dying * 1.25);

  // Closed left eye: plain darkness folds over the left of your view.
  float lid = smoothstep(-0.02, -0.62, p.x + 0.16 * p.y * p.y - mix(-1.25, 0.1, eyelid) * 0.62);
  col = mix(col, vec3(0.006, 0.008, 0.012), lid * eyelid);

  col *= 1.0 - black;
  col = toSRGB(clamp(col, 0.0, 1.0)) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;
