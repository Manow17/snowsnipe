// Fluffy stylized spruces: tiers of drooping, snow-laden boughs with ragged needle fringes.
// Snowy crowns fade into mossy green at the bottom. Instanced with distance LOD.

import * as THREE from 'three';
import { makeRng, lerp, clamp, smoothstep } from '../shared/noise.js';
import { WIND, noiseTexture, color } from '../engine/materials.js';
import { PALETTE } from '../palette.js';

const UNIT = { spruce: { height: 12, r: 0.368 }, young: { height: 3, r: 0.09 } };
const NEAR = 64;
const SHADOW_RANGE = 52;

const MOSS = color('#6c8443'), NEEDLE = color('#3c6b4e'), CROWN = color('#4c7d70'), DEEP = color('#22403a');
const BARK = color(PALETTE.bark), BARK_DARK = color(PALETTE.barkDark);

class Builder {
  pos = []; nor = []; col = []; leaf = [];
  tri(a, b, c) { this.vert(a); this.vert(b); this.vert(c); }
  vert(v) {
    this.pos.push(...v.p);
    this.nor.push(...v.n);
    this.col.push(v.c.r, v.c.g, v.c.b);
    this.leaf.push(v.snow, v.sway);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('leaf', new THREE.Float32BufferAttribute(this.leaf, 2));
    return g;
  }
}

const unit = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

function bough(b, rng, { angle, y, length, width, droop, lift, tree, fringe }) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const place = (out, side, up) => [ca * out - sa * side, up, sa * out + ca * side];
  const green = new THREE.Color();
  // tree: 0 at the lowest bough, 1 at the top. Mossy below, cool and snowy above.
  const tone = (light) => green.copy(MOSS).lerp(NEEDLE, smoothstep(0, 0.42, tree)).lerp(CROWN, smoothstep(0.5, 1, tree)).multiplyScalar(light).clone();
  const load = lerp(0.66, 1.12, smoothstep(0, 0.55, tree));
  const rows = fringe ? [0.06, 0.34, 0.62, 0.84, 1] : [0.06, 0.55, 1];
  const wide = fringe ? [0.34, 0.8, 1, 0.74, 0.05] : [0.4, 1, 0.05];
  const jag = 1 + (rng() - 0.5) * 0.24;

  const spine = rows.map((t, i) => {
    const out = t * length * jag;
    const top = y + lift * t - droop * Math.pow(t, 1.75);
    const w = width * wide[i] * (0.9 + rng() * 0.2);
    const sag = w * 0.5 + 0.05;
    const sway = t * t;
    const n = (side) => unit(ca * 0.72 - sa * side * 0.42, 0.74, sa * 0.72 + ca * side * 0.42);
    return {
      mid: { p: place(out, 0, top + w * 0.16), n: n(0), c: tone(0.95), snow: load * lerp(0.98, 0.74, t), sway },
      left: { p: place(out, -w, top - sag), n: n(-1), c: tone(0.86 + 0.25 * t), snow: load * 0.56 - 0.12 * t, sway },
      right: { p: place(out, w, top - sag), n: n(1), c: tone(0.86 + 0.25 * t), snow: load * 0.56 - 0.12 * t, sway },
      out, w,
    };
  });

  for (let i = 0; i < spine.length - 1; i++) {
    const a = spine[i], c = spine[i + 1];
    b.tri(a.mid, c.mid, a.left); b.tri(a.left, c.mid, c.left);
    b.tri(a.mid, a.right, c.mid); b.tri(a.right, c.right, c.mid);
    if (!fringe) continue;
    for (const key of ['left', 'right']) {
      const dir = key === 'left' ? -1 : 1;
      const p = a[key], q = c[key];
      const cuts = 3;
      for (let k = 0; k < cuts; k++) {
        const mix = (t) => ({ ...p, p: p.p.map((v, m) => lerp(v, q.p[m], t)), snow: lerp(p.snow, q.snow, t) });
        const e0 = mix(k / cuts), e1 = mix((k + 1.25) / cuts > 1 ? 1 : (k + 1.25) / cuts);
        const hang = 0.12 + rng() * 0.17 + width * 0.16;
        const push = width * (0.16 + rng() * 0.22);
        const tip = {
          p: [
            (e0.p[0] + e1.p[0]) / 2 - sa * dir * push + ca * 0.1, (e0.p[1] + e1.p[1]) / 2 - hang,
            (e0.p[2] + e1.p[2]) / 2 + ca * dir * push + sa * 0.1,
          ],
          n: unit(ca * 0.8 - sa * dir * 0.5, 0.35, sa * 0.8 + ca * dir * 0.5), c: tone(1.22), snow: load * 0.2 - 0.1, sway: p.sway + 0.12,
        };
        if (dir < 0) b.tri(e0, e1, tip); else b.tri(e0, tip, e1);
      }
    }
  }
  // Loose tufts on top break up the flat planes and catch snow.
  for (let i = 0; fringe && i < 5; i++) {
    const seg = 1 + (i % 3), side = i % 2 ? 1 : -1;
    const a = spine[seg], edge = side < 0 ? a.left : a.right;
    const k = 0.25 + rng() * 0.45;
    const base = a.mid.p.map((v, m) => lerp(v, edge.p[m], k));
    const reachOut = length * (0.13 + rng() * 0.08), half = width * (0.16 + rng() * 0.1);
    const n = unit(ca * 0.8 - sa * side * 0.3, 0.7, sa * 0.8 + ca * side * 0.3);
    const v = (out, sd, up, snow, light) => ({
      p: [base[0] + ca * out - sa * sd, base[1] + up, base[2] + sa * out + ca * sd], n, c: tone(light), snow, sway: a.mid.sway,
    });
    b.tri(v(-reachOut * 0.4, half, 0.05, load * 0.9, 1), v(reachOut, side * half * 0.4, 0.015 - reachOut * 0.42, load * 0.3, 1.3), v(-reachOut * 0.4, -half, 0.05, load * 0.9, 1));
  }
  if (fringe) {
    const end = spine[spine.length - 1];
    for (const s of [-1, 0, 1]) {
      const at = (o, sd, dn) => place(end.out + o, sd, end.mid.p[1] - dn);
      const n = unit(ca - sa * s * 0.3, 0.35, sa + ca * s * 0.3);
      b.tri(
        { ...end.mid, n, snow: load * 0.5 },
        { p: at(-length * 0.13, s * width * 0.45 + width * 0.2, 0.09), n, c: tone(1.05), snow: load * 0.4, sway: 1 },
        { p: at(length * 0.11, s * width * 0.52, 0.16 + rng() * 0.12), n, c: tone(1.3), snow: 0, sway: 1.15 },
      );
    }
  }
}

function trunk(b, rng, height, r, sides, bare) {
  const rings = [[-0.6, 1.75], [0.02, 1.42], [0.34, 1.1], [bare * 0.55, 0.96], [height * 0.45, 0.62], [height * 0.93, 0.08]];
  const lobes = Array.from({ length: sides }, () => 0.9 + rng() * 0.2);
  const ringAt = ([y, k], i) => Array.from({ length: sides }, (_, s) => {
    const a = (s / sides) * Math.PI * 2 + i * 0.12;
    const rad = r * k * (i < 3 ? lobes[s] * (i < 2 ? 0.86 + 0.3 * (s % 2) : 1) : 1);
    return {
      p: [Math.cos(a) * rad, y, Math.sin(a) * rad], n: unit(Math.cos(a), i < 2 ? 0.4 : 0.05, Math.sin(a)),
      c: BARK_DARK.clone().lerp(BARK, clamp(0.35 + rng() * 0.65)), snow: i === 0 ? 1 : i === 1 ? 0.62 : -0.1, sway: -1,
    };
  });
  const built = rings.map(ringAt);
  for (let i = 0; i < built.length - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const n = (s + 1) % sides;
      b.tri(built[i][s], built[i + 1][s], built[i][n]);
      b.tri(built[i][n], built[i + 1][s], built[i + 1][n]);
    }
  }
}

function spruceGeometry(seed, detail, young) {
  const rng = makeRng(seed);
  const b = new Builder();
  const { height, r } = young ? UNIT.young : UNIT.spruce;
  const tiers = young ? (detail ? 6 : 4) : (detail ? 11 : 7);
  const low = young ? 0.42 : 2.35 + rng() * 0.5;
  const high = height * 0.93;
  const reach = young ? 1.02 : 2.25 + rng() * 0.45;
  trunk(b, rng, height, r, detail ? 9 : 5, low);

  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = lerp(low, high, Math.pow(t, 0.93));
    const length = reach * lerp(1, 0.2, Math.pow(t, 0.95)) * (0.93 + rng() * 0.14);
    const count = Math.round(lerp(detail ? 12 : 8, 6, t));
    const spin = rng() * 6.28;
    const layers = detail && t < 0.9 ? 2 : 1;
    for (let layer = 0; layer < layers; layer++) {
      for (let k = 0; k < count; k++) {
        bough(b, rng, {
          angle: spin + ((k + layer * 0.5) / count) * Math.PI * 2 + (rng() - 0.5) * 0.2,
          y: y + layer * length * 0.13 + (rng() - 0.5) * 0.12,
          length: length * (layer ? 0.74 : 1),
          width: (length * Math.PI * (detail ? 0.88 : 1.05)) / count + 0.05,
          droop: length * (0.52 + rng() * 0.12),
          lift: length * 0.14,
          tree: t, fringe: detail,
        });
      }
    }
  }
  // Dark heart so you never see straight through, and a snowy leader on top.
  const cone = (y0, y1, rad, c, snow, sides = 7) => {
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * 6.283, a2 = ((s + 1) / sides) * 6.283, m = (a + a2) / 2;
      const v = (ang, rr, y) => ({ p: [Math.cos(ang) * rr, y, Math.sin(ang) * rr], n: unit(Math.cos(ang), 0.5, Math.sin(ang)), c, snow, sway: 0.1 });
      b.tri(v(a, rad, y0), v(m, 0, y1), v(a2, rad, y0));
    }
  };
  cone(low + 0.15, high, reach * 0.46, DEEP, -0.2);
  cone(high - height * 0.02, height * 0.995, reach * 0.09, CROWN, 0.95, 5);
  return b.build();
}

function treeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.noiseTex = { value: noiseTexture() };
    shader.uniforms.wind = WIND;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 leaf; uniform float wind; varying vec2 vLeaf; varying vec3 vTree;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vLeaf = leaf; vTree = position;
        vec2 home = instanceMatrix[3].xz;
        float gust = sin(wind * 0.9 + home.x * 0.11 + home.y * 0.07) * 0.5 + 0.5;
        transformed.y += sin(wind * 2.3 + home.x + position.x * 1.7 + position.z * 1.3) * 0.035 * max(leaf.y, 0.0) * (0.5 + gust);
        transformed.xz += vec2(0.9, 0.35) * position.y * position.y * 0.0011 * (gust + 0.25 * sin(wind * 1.7 + home.y));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D noiseTex; varying vec2 vLeaf; varying vec3 vTree;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        float around = atan(vTree.z, vTree.x);
        vec4 needles = texture2D(noiseTex, vec2(around * 2.6, length(vTree.xz) * 0.62 + vTree.y * 0.7));
        vec4 clump = texture2D(noiseTex, vec2(around * 0.8, vTree.y * 0.27));
        if (vLeaf.y < -0.5) {
          float groove = texture2D(noiseTex, vec2(around * 1.3, vTree.y * 0.11)).g;
          diffuseColor.rgb *= 0.62 + 0.75 * smoothstep(0.35, 0.6, groove);
          float moss = smoothstep(1.5, 0.1, vTree.y) * smoothstep(0.42, 0.6, clump.b);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.28, 0.08), moss * 0.8);
          float plaster = smoothstep(0.55, 0.62, clump.r + 0.17 * cos(around - 2.3));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.89, 0.95), max(plaster, smoothstep(0.4, 0.55, vLeaf.x)));
        } else {
          diffuseColor.rgb *= 0.74 + 0.55 * needles.r;
          float frosting = smoothstep(0.44, 0.55, vLeaf.x + (needles.g - 0.5) * 0.62 + (clump.a - 0.5) * 0.3);
          vec3 frost = mix(vec3(0.74, 0.83, 0.92), vec3(0.94, 0.96, 0.985), smoothstep(0.5, 0.95, vLeaf.x));
          diffuseColor.rgb = mix(diffuseColor.rgb, frost, frosting);
          if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.07, 0.115, 0.065) + diffuseColor.rgb * 0.3;
        }`)
      // Thin boughs let some low sun through, which keeps the shaded side alive.
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        if (vLeaf.y > -0.5) reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.1, 0.09, 0.05);`);
  };
  return mat;
}

export class TreeField {
  constructor(scene, world) {
    this.material = treeMaterial();
    const shadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
    this.groups = new Map();
    const matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    this.trees = world.trees.map((t) => {
      const u = UNIT[t.kind], young = t.kind === 'young';
      const sy = t.height / u.height, sx = young ? sy * (0.85 + t.tint * 0.4) : t.r / u.r;
      matrix.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rot), new THREE.Vector3(sx, sy, sx));
      const v = 0.9 + t.tint * 0.2;
      return {
        key: `${t.kind}${t.variant}`, m: Float32Array.from(matrix.elements), c: [v, v * (0.98 + t.tint * 0.05), v],
        x: t.x, y: t.y + t.height / 2, z: t.z, r: t.height / 2 + 1.4,
      };
    });
    for (const tree of this.trees) {
      if (this.groups.has(tree.key)) continue;
      const young = tree.key.startsWith('young');
      const variant = Number(tree.key.at(-1));
      const total = this.trees.filter((t) => t.key === tree.key).length;
      const seed = 31 + variant * 13 + (young ? 700 : 0);
      const make = (detail, material, shadow) => {
        const mesh = new THREE.InstancedMesh(spruceGeometry(seed, detail, young), material, total);
        mesh.frustumCulled = false;
        mesh.castShadow = shadow;
        mesh.receiveShadow = !shadow;
        if (!shadow) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
        scene.add(mesh);
        return mesh;
      };
      this.groups.set(tree.key, { near: make(true, this.material, false), far: make(false, this.material, false), shadow: make(false, shadowMat, true) });
    }
    this.frustum = new THREE.Frustum();
    this.sphere = new THREE.Sphere();
    this.vp = new THREE.Matrix4();
  }

  // Rebuilds instance lists for one camera. zoom > 1 keeps detail further out (scope view),
  // and trees around `focus` cast shadows.
  update(camera, zoom, focus) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { x, z } = camera.position;
    const near = (NEAR * zoom) ** 2;
    for (const g of this.groups.values()) { g.near.count = 0; g.far.count = 0; g.shadow.count = 0; }
    for (const t of this.trees) {
      const g = this.groups.get(t.key);
      const d2 = (t.x - x) ** 2 + (t.z - z) ** 2;
      if ((t.x - focus.x) ** 2 + (t.z - focus.z) ** 2 < SHADOW_RANGE ** 2) push(g.shadow, t);
      this.sphere.center.set(t.x, t.y, t.z);
      this.sphere.radius = t.r;
      if (this.frustum.intersectsSphere(this.sphere)) push(d2 < near ? g.near : g.far, t);
    }
    for (const g of this.groups.values()) for (const mesh of [g.near, g.far, g.shadow]) flush(mesh);
  }
}

function push(mesh, tree) {
  mesh.instanceMatrix.array.set(tree.m, mesh.count * 16);
  if (mesh.instanceColor) mesh.instanceColor.array.set(tree.c, mesh.count * 3);
  mesh.count++;
}

function flush(mesh) {
  for (const [attr, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) {
    if (!attr) continue;
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, Math.max(1, mesh.count) * size);
    attr.needsUpdate = true;
  }
}
