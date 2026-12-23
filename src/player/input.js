// Keyboard, mouse and pointer lock.

const KEYS = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyC: 'crouch', KeyZ: 'prone', KeyX: 'prone', Space: 'jump', KeyF: 'bandage',
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.held = new Set();
    this.pressed = new Set();
    this.look = { x: 0, y: 0 };
    this.zoom = 0;
    this.sensitivity = Number(localStorage.getItem('snowsnipe.sensitivity') ?? 1);
    this.onLock = null;

    addEventListener('keydown', (e) => {
      const action = KEYS[e.code];
      if (!action || !this.locked) return;
      e.preventDefault();
      if (!e.repeat) this.#down(action);
    });
    addEventListener('keyup', (e) => this.held.delete(KEYS[e.code]));
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      this.#down(e.button === 2 ? 'scope' : e.button === 0 ? 'fire' : '');
    });
    addEventListener('mouseup', (e) => this.held.delete(e.button === 2 ? 'scope' : e.button === 0 ? 'fire' : ''));
    addEventListener('contextmenu', (e) => { if (this.locked || e.target === canvas) e.preventDefault(); });
    addEventListener('mousemove', (e) => {
      // Some browsers report one huge jump right after locking; ignore those.
      if (!this.locked || Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.look.x += e.movementX;
      this.look.y += e.movementY;
    });
    addEventListener('wheel', (e) => { if (this.locked) this.zoom += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('blur', () => this.held.clear());
    document.addEventListener('pointerlockchange', () => {
      this.held.clear();
      this.onLock?.(this.locked);
    });
  }

  #down(action) { this.held.add(action); this.pressed.add(action); }

  get locked() { return document.pointerLockElement === this.canvas; }

  async lock() {
    try {
      await this.canvas.requestPointerLock({ unadjustedMovement: true });
    } catch {
      try { await this.canvas.requestPointerLock(); } catch { /* Reported below. */ }
    }
    // Browsers refuse without a recent click, so let the game offer a button to click.
    if (!this.locked) this.onLock?.(false);
  }

  unlock() { if (this.locked) document.exitPointerLock(); }

  setSensitivity(v) {
    this.sensitivity = v;
    localStorage.setItem('snowsnipe.sensitivity', v);
  }

  // Everything that happened since the last frame.
  take() {
    const frame = { held: new Set(this.held), pressed: this.pressed, look: this.look, zoom: this.zoom };
    this.pressed = new Set();
    this.look = { x: 0, y: 0 };
    this.zoom = 0;
    return frame;
  }
}
