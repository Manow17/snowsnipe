// Ready-made sound files (see public/sfx/CREDITS.md) through one small Web Audio mixer.

const ONE_SHOTS = [
  'shot', 'shot_far', 'bolt', 'whiz1', 'whiz2', 'whiz3', 'step_snow1', 'step_snow2', 'step_snow3', 'step_snow4', 'step_snow5', 'step_snow6',
  'crawl1', 'crawl2', 'hit_flesh1', 'hit_flesh2', 'hit_snow1', 'hit_snow2', 'hit_wood1', 'hit_wood2', 'hit_rock1', 'grunt1', 'grunt2',
  'death', 'bodyfall', 'bag_open', 'cloth_wrap', 'scope_in', 'rustle', 'ui_click', 'ui_hover', 'beep', 'go', 'hitmarker', 'headshot', 'win', 'lose',
];
const LOOPS = { wind: 'wind_loop', breath: 'breath_heavy', heart: 'heartbeat' };

const SPEED_OF_SOUND = 343;

export class Audio {
  constructor() {
    this.buffers = new Map();
    this.loops = {};
    this.volume = Number(localStorage.getItem('snowsnipe.volume') ?? 0.8);
    this.last = {};
  }

  // Browsers only allow sound after a click, so this runs on the first one.
  async start() {
    if (this.ctx) { this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 9;
    limiter.attack.value = 0.002;
    this.master.connect(limiter).connect(this.ctx.destination);
    await Promise.all([...ONE_SHOTS, ...Object.values(LOOPS)].map(async (name) => {
      const res = await fetch(`${import.meta.env.BASE_URL}sfx/${name}.mp3`);
      this.buffers.set(name, await this.ctx.decodeAudioData(await res.arrayBuffer()));
    }));
    for (const [key, name] of Object.entries(LOOPS)) {
      const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
      src.buffer = this.buffers.get(name);
      src.loop = true;
      if (key === 'heart') src.playbackRate.value = 1.6;
      gain.gain.value = 0;
      src.connect(gain).connect(this.master);
      src.start();
      this.loops[key] = gain;
    }
    this.level('wind', 0.4);
  }

  setVolume(v) {
    this.volume = v;
    localStorage.setItem('snowsnipe.volume', v);
    if (this.master) this.master.gain.value = v;
  }

  level(loop, value) {
    this.loops[loop]?.gain.setTargetAtTime(value, this.ctx.currentTime, 0.18);
  }

  listen(camera) {
    if (!this.ctx) return;
    const l = this.ctx.listener, e = camera.matrixWorld.elements;
    const set = (param, v) => { param.value = v; };
    if (!l.positionX) {
      l.setPosition(e[12], e[13], e[14]);
      l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
      return;
    }
    set(l.positionX, e[12]); set(l.positionY, e[13]); set(l.positionZ, e[14]);
    set(l.forwardX, -e[8]); set(l.forwardY, -e[9]); set(l.forwardZ, -e[10]);
    set(l.upX, e[4]); set(l.upY, e[5]); set(l.upZ, e[6]);
  }

  // options: at (world position) makes it 3D. name may be a list; it never repeats back to back.
  play(name, { at, gain = 1, rate = 1, vary = 0.05, near = 3, rolloff = 1, travel = 0 } = {}) {
    if (!this.ctx || this.buffers.size === 0) return;
    if (Array.isArray(name)) {
      const options = name.filter((n) => n !== this.last[name[0]]);
      const chosen = options[Math.floor(Math.random() * options.length)];
      this.last[name[0]] = chosen;
      name = chosen;
    }
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    const src = this.ctx.createBufferSource(), vol = this.ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = rate * (1 + (Math.random() - 0.5) * 2 * vary);
    vol.gain.value = gain;
    src.connect(vol);
    if (at) {
      const pan = this.ctx.createPanner();
      Object.assign(pan, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: near, rolloffFactor: rolloff, maxDistance: 400 });
      pan.positionX.value = at.x; pan.positionY.value = at.y; pan.positionZ.value = at.z;
      vol.connect(pan).connect(this.master);
    } else {
      vol.connect(this.master);
    }
    src.start(this.ctx.currentTime + travel / SPEED_OF_SOUND);
  }

  step(loud, at) {
    if (loud < 0.1) this.play(['crawl1', 'crawl2'], { at, gain: loud * 1.6, near: 1.4, vary: 0.1 });
    else this.play(['step_snow1', 'step_snow2', 'step_snow3', 'step_snow4', 'step_snow5', 'step_snow6'], { at, gain: loud * (at ? 1.5 : 0.42), near: 2.6, rolloff: 1.15, vary: 0.09 });
  }
}
