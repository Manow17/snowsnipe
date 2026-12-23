// HDR render pipeline: world -> viewmodel -> bloom mips -> one composite pass that does
// tone mapping, grading and every "through your own eyes" effect.

import * as THREE from 'three';
import { BLOOM_DOWN, BLOOM_UP, COMPOSITE, FULLSCREEN_VERT } from './post-shaders.js';

const MIPS = 5;
const SCOPE_SIZE = 1024;

export class Renderer {
  constructor(canvas) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.autoClear = false;

    const hdr = { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace };
    this.target = new THREE.WebGLRenderTarget(4, 4, { ...hdr, samples: 4 });
    this.scopeTarget = new THREE.WebGLRenderTarget(SCOPE_SIZE, SCOPE_SIZE, { ...hdr, samples: 4 });
    this.mips = Array.from({ length: MIPS }, () => ({
      down: new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false }),
      up: new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: false }),
    }));

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false,
    });
    this.downMat = pass(BLOOM_DOWN, { tex: { value: null }, texel: { value: new THREE.Vector2() } });
    this.upMat = pass(BLOOM_UP, { tex: { value: null }, base: { value: null }, texel: { value: new THREE.Vector2() } });
    this.fx = {
      scene: { value: this.target.texture }, bloom: { value: this.mips[0].up.texture }, blurred: { value: this.mips[1].down.texture },
      aspect: { value: 1 }, time: { value: 0 },
      hurt: { value: 0 }, dying: { value: 0 }, black: { value: 0 }, eyelid: { value: 0 },
      scope: { value: 0 }, scopeCenter: { value: new THREE.Vector2(0.5, 0.5) }, scopeRadius: { value: 0.4 },
    };
    this.compositeMat = pass(COMPOSITE, this.fx);

    this.scale = 1;
    this.frameAvg = 1 / 60;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const ratio = Math.min(devicePixelRatio, 1.75) * this.scale;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h);
    const pw = Math.max(2, Math.floor(w * ratio)), ph = Math.max(2, Math.floor(h * ratio));
    this.target.setSize(pw, ph);
    this.mips.forEach((m, i) => {
      const mw = Math.max(1, pw >> (i + 1)), mh = Math.max(1, ph >> (i + 1));
      m.down.setSize(mw, mh);
      m.up.setSize(mw, mh);
    });
    this.fx.aspect.value = w / h;
    this.aspect = w / h;
  }

  // Drops resolution a little when a machine cannot keep up, and restores it when it can.
  adapt(dt) {
    if (document.hidden || dt > 0.25) return;
    this.frameAvg += (dt - this.frameAvg) * 0.03;
    this.cooldown = (this.cooldown ?? 3) - dt;
    if (this.cooldown > 0) return;
    const next = this.frameAvg > 1 / 42 ? Math.max(0.7, this.scale - 0.1)
      : this.frameAvg < 1 / 57 ? Math.min(1, this.scale + 0.06) : this.scale;
    if (next === this.scale) return;
    this.scale = next;
    this.cooldown = 3;
    this.resize();
  }

  renderScope(scene, camera) {
    this.gl.setRenderTarget(this.scopeTarget);
    this.gl.clear();
    this.gl.render(scene, camera);
  }

  render(scene, camera, overlay) {
    this.gl.setRenderTarget(this.target);
    this.gl.clear();
    this.gl.render(scene, camera);
    if (overlay) {
      this.gl.clearDepth();
      this.gl.render(overlay.scene, overlay.camera);
    }
    this.#bloom();
    this.#blit(this.compositeMat, null);
    this.gl.info.reset();
  }

  #blit(material, target) {
    this.quad.material = material;
    this.gl.setRenderTarget(target);
    this.gl.render(this.quad, this.quadCamera);
  }

  #bloom() {
    let source = this.target;
    for (const mip of this.mips) {
      this.downMat.uniforms.tex.value = source.texture;
      this.downMat.uniforms.texel.value.set(1 / source.width, 1 / source.height);
      this.#blit(this.downMat, mip.down);
      source = mip.down;
    }
    for (let i = MIPS - 2; i >= 0; i--) {
      this.upMat.uniforms.tex.value = source.texture;
      this.upMat.uniforms.base.value = this.mips[i].down.texture;
      this.upMat.uniforms.texel.value.set(1 / source.width, 1 / source.height);
      this.#blit(this.upMat, this.mips[i].up);
      source = this.mips[i].up;
    }
  }
}
