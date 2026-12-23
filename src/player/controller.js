// Your own body: movement, stances, stamina, limping, aim sway, recoil and the camera.

import * as THREE from 'three';
import { MOVE, SCOPE, STAMINA, STANCE, STANCES } from '../shared/config.js';
import { clamp, damp, lerp } from '../shared/noise.js';

const LOOK_SPEED = 0.0021;
const HIP_FOV = 74, ADS_FOV = 56;

export class Controller {
  // world is set by the game whenever the map changes.
  world = null;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(HIP_FOV, 1, 0.05, 1500);
    this.scopeCamera = new THREE.PerspectiveCamera(SCOPE.fov, 1, 0.3, 1500);
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.events = {};
    this.spawn([0, 0, 0, 0]);
  }

  spawn([x, y, z, yaw]) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    Object.assign(this, {
      yaw, pitch: 0, stance: STANCE.stand, sprint: false, scoped: false, air: false, stamina: STAMINA.max, exhausted: false,
      eye: STANCES[0].eye, phase: 0, roll: 0, punch: 0, recoil: 0, recoilV: 0, scopeK: 0, zoom: SCOPE.fov, time: 0, mantle: null,
      sway: { x: 0, y: 0 }, turnX: 0, turnY: 0, dip: 0, dipV: 0, steady: false, glance: 0, runK: 0,
    });
  }

  // status: { frozen, legHurt, armHurt, bandage }
  update(dt, input, sensitivity, status) {
    this.time += dt;
    const { held, pressed } = input;
    this.#look(input, sensitivity);
    if (status.frozen) {
      this.scoped = this.sprint = false;
      this.vel.set(0, 0, 0);
    } else {
      this.#stances(pressed, held, status);
      this.#move(dt, held, pressed, status);
    }
    this.#stamina(dt, held);
    this.#view(dt, input, status);
  }

  #look({ look }, sensitivity) {
    const zoomed = lerp(1, this.zoom / 46, this.scopeK);
    const s = LOOK_SPEED * sensitivity * zoomed;
    this.turnX = look.x * s;
    this.turnY = look.y * s;
    this.yaw -= this.turnX;
    this.pitch = clamp(this.pitch - this.turnY, -1.45, 1.45);
  }

  #stances(pressed, held, { bandage }) {
    const before = this.stance;
    if (pressed.has('crouch')) this.stance = this.stance === STANCE.crouch ? STANCE.stand : STANCE.crouch;
    if (pressed.has('prone')) this.stance = this.stance === STANCE.prone ? STANCE.stand : STANCE.prone;
    if (pressed.has('jump') && this.stance !== STANCE.stand) {
      this.stance = STANCE.stand;
      pressed.delete('jump');
    }
    const wantsSprint = held.has('sprint') && held.has('forward') && !held.has('scope');
    if (wantsSprint && !this.exhausted && !bandage && this.stance !== STANCE.stand) this.stance = STANCE.stand;
    if (before !== this.stance) this.events.stance?.(this.stance);

    const scoping = held.has('scope') && !bandage && !this.mantle;
    if (scoping !== this.scoped) this.events.scope?.(scoping);
    this.scoped = scoping;
    this.sprint = wantsSprint && !this.exhausted && !bandage && !this.mantle;
  }

  #move(dt, held, pressed, { legHurt, bandage }) {
    const { world, pos, vel } = this;
    if (this.mantle) return this.#climb(dt);

    const x = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
    const z = (held.has('back') ? 1 : 0) - (held.has('forward') ? 1 : 0);
    const len = Math.hypot(x, z) || 1;
    let speed = this.sprint ? MOVE.sprint : STANCES[this.stance].speed;
    if (this.scoped) speed *= MOVE.scopedFactor;
    if (bandage) speed *= 0.4;
    if (legHurt) speed *= MOVE.limpFactor;
    if (z > 0) speed *= 0.8;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = ((x * cos + z * sin) / len) * speed, wz = ((-x * sin + z * cos) / len) * speed;

    // Too steep to walk up: strip the uphill part of the move.
    const n = world.normal(pos.x + wx * 0.12, pos.z + wz * 0.12);
    const slope = Math.hypot(n[0], n[2]) / n[1];
    if (!this.air && slope > MOVE.maxSlope) {
      const gx = n[0] / Math.hypot(n[0], n[2]), gz = n[2] / Math.hypot(n[0], n[2]);
      const uphill = wx * gx + wz * gz;
      if (uphill < 0) { wx -= gx * uphill; wz -= gz * uphill; }
      wx += gx * 0.8; wz += gz * 0.8;
    }

    const grip = damp(this.air ? 1.6 : MOVE.accel, dt);
    vel.x += (wx - vel.x) * grip;
    vel.z += (wz - vel.z) * grip;

    if (pressed.has('jump') && !this.air && !bandage) {
      if (this.#tryMantle()) return;
      if (this.stamina > STAMINA.jumpCost && !legHurt) {
        vel.y = MOVE.jump;
        this.air = true;
        this.stamina -= STAMINA.jumpCost;
        this.events.jump?.();
      }
    }

    pos.x += vel.x * dt;
    pos.z += vel.z * dt;
    world.collide(pos, MOVE.radius);
    const ground = world.ground(pos.x, pos.z, pos.y);
    if (this.air) {
      vel.y -= MOVE.gravity * dt;
      pos.y += vel.y * dt;
      if (pos.y <= ground) {
        this.dipV -= clamp(-vel.y * 0.16, 0, 1.3);
        this.events.land?.(-vel.y);
        pos.y = ground;
        vel.y = 0;
        this.air = false;
      }
    } else if (pos.y - ground > 0.55) {
      this.air = true;
      vel.y = 0;
    } else {
      pos.y += (ground - pos.y) * damp(24, dt);
    }

    const pace = Math.hypot(vel.x, vel.z);
    const before = Math.floor(this.phase / Math.PI);
    if (!this.air) this.phase += (pace * dt * Math.PI) / (this.sprint ? 1.12 : this.stance ? 0.46 : 0.66);
    if (Math.floor(this.phase / Math.PI) !== before && pace > 0.2) this.events.step?.(this.stance, this.sprint, this.phase);
  }

  // Space at a ledge climbs it, which is how you get out of a crack.
  #tryMantle() {
    const { pos, world } = this;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    for (const reach of [0.8, 1.15, 1.5]) {
      const x = pos.x + fx * reach, z = pos.z + fz * reach;
      const top = world.ground(x, z, pos.y + MOVE.mantleHeight, 0);
      const rise = top - pos.y;
      if (rise > 0.6 && rise < MOVE.mantleHeight) {
        const to = world.collide({ x, y: top, z }, MOVE.radius);
        this.mantle = { from: pos.clone(), to: new THREE.Vector3(to.x, world.ground(to.x, to.z, top), to.z), t: 0, time: 0.42 + rise * 0.16 };
        this.events.stance?.(this.stance);
        return true;
      }
    }
    return false;
  }

  #climb(dt) {
    const m = this.mantle;
    m.t = Math.min(1, m.t + dt / m.time);
    const up = 1 - (1 - Math.min(1, m.t * 1.35)) ** 2, over = clamp((m.t - 0.35) / 0.65);
    this.pos.lerpVectors(m.from, m.to, over * over * (3 - 2 * over));
    this.pos.y = lerp(m.from.y, m.to.y, up);
    this.vel.set(0, 0, 0);
    if (m.t >= 1) { this.mantle = null; this.dipV -= 0.4; }
  }

  #stamina(dt, held) {
    const running = this.sprint && Math.hypot(this.vel.x, this.vel.z) > 3;
    this.steady = this.scoped && held.has('sprint') && !this.exhausted;
    const drain = running ? STAMINA.sprintDrain : this.steady ? STAMINA.holdBreathDrain : -STAMINA.regen;
    this.stamina = clamp(this.stamina - drain * dt, 0, STAMINA.max);
    if (this.stamina <= 0 && !this.exhausted) { this.exhausted = true; this.events.exhausted?.(true); }
    if (this.exhausted && this.stamina >= STAMINA.max) { this.exhausted = false; this.events.exhausted?.(false); }
  }

  fired() { this.recoilV += this.scoped ? 0.85 : 1.5; }
  hit() { this.punch = 1; }

  // ---------------------------------------------------------------- camera

  #view(dt, { zoom }, { legHurt, armHurt, bandage }) {
    const { camera, time } = this;
    this.scopeK += ((this.scoped ? 1 : 0) - this.scopeK) * damp(this.scoped ? 9 : 11, dt);
    if (this.scoped && zoom) this.zoom = clamp(this.zoom + zoom * 1.6, SCOPE.minFov, SCOPE.maxFov);

    this.eye += (STANCES[this.stance].eye - this.eye) * damp(this.stance === STANCE.prone ? 5.5 : 8, dt);
    this.recoilV += (-this.recoil * 120 - this.recoilV * 15) * dt;
    this.recoil += this.recoilV * dt;
    this.dipV += (-this.dip * 130 - this.dipV * 15) * dt;
    this.dip += this.dipV * dt;
    this.punch = Math.max(0, this.punch - dt * 3);

    const tired = 1 - this.stamina / STAMINA.max;
    const base = [0.0036, 0.0019, 0.0008][this.stance];
    const size = base * (1 + tired * 1.6) * (armHurt ? 3.4 : 1) * (this.steady ? 0.18 : 1) * (1 + Math.min(1, Math.hypot(this.vel.x, this.vel.z)) * 2.2);
    const soft = damp(6, dt);
    this.sway.x += ((Math.sin(time * 0.93) * 0.65 + Math.sin(time * 1.71 + 1.3) * 0.35 + (armHurt ? Math.sin(time * 5.3) * 0.3 : 0)) * size - this.sway.x) * soft;
    this.sway.y += ((Math.sin(time * 1.27 + 0.6) * 0.6 + Math.sin(time * 2.1) * 0.25 + (armHurt ? Math.sin(time * 6.7) * 0.3 : 0)) * size - this.sway.y) * soft;

    const pace = clamp(Math.hypot(this.vel.x, this.vel.z) / 3.3, 0, 1.6) * (this.air ? 0.2 : 1) * (1 - this.scopeK * 0.75);
    // Running is smoother than walking: the head stays level while the legs work.
    this.runK += ((this.sprint ? 1 : 0) - this.runK) * damp(6, dt);
    const bob = -Math.abs(Math.cos(this.phase)) * lerp(0.026, 0.011, this.runK) * pace * (this.stance === STANCE.prone ? 0.35 : 1);
    const side = Math.sin(this.phase) * lerp(0.013, 0.006, this.runK) * pace;
    // A limp: every second step drops and tips you toward the bad leg.
    const bad = legHurt === 'L' ? -1 : 1;
    const limp = legHurt ? Math.max(0, Math.sin(this.phase)) ** 2 * pace : 0;

    // Bringing your face to the scope: slide across and tilt onto the stock.
    const lean = Math.sin(this.scopeK * Math.PI) * 0.035 + this.scopeK * 0.03;
    const strafe = (this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw)) / MOVE.sprint;
    this.strafe = strafe;
    this.roll += (-strafe * 0.028 + limp * bad * -0.045 - this.roll) * damp(9, dt);
    const tilt = this.roll - Math.sin(this.scopeK * Math.PI) * 0.075 - this.scopeK * 0.012 + this.punch * this.punch * 0.09;

    const legs = /thigh|shin|foot/.test(bandage?.bone ?? ''), torso = /chest|spine|hips/.test(bandage?.bone ?? '');
    this.glance += ((bandage ? (legs ? 0.5 : torso ? 0.42 : 0.12) : 0) - this.glance) * damp(6, dt);

    const y = this.pos.y + this.eye + bob - limp * 0.075 + this.dip - Math.sin(this.scopeK * Math.PI) * 0.012;
    const off = side + lean;
    camera.position.set(this.pos.x + Math.cos(this.yaw) * off, y, this.pos.z - Math.sin(this.yaw) * off);
    const floor = this.world.height(camera.position.x, camera.position.z) + 0.2;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.rotation.set(
      clamp(this.pitch + this.sway.y * this.scopeK + this.recoil * 0.55 - this.glance - this.punch * this.punch * 0.05, -1.5, 1.5),
      this.yaw + this.sway.x * this.scopeK, tilt, 'YXZ',
    );
    const fov = lerp(HIP_FOV + (this.sprint ? 5 : 0), ADS_FOV, this.scopeK);
    camera.fov += (fov - camera.fov) * damp(10, dt);
    camera.updateMatrixWorld(true);

    const s = this.scopeCamera;
    s.position.copy(camera.position);
    s.rotation.set(camera.rotation.x, camera.rotation.y, tilt * 0.5, 'YXZ');
    s.fov += (this.zoom - s.fov) * damp(12, dt);
    s.updateProjectionMatrix();
    s.updateMatrixWorld(true);
  }

  // Where a bullet goes right now. Hip shots scatter, scoped shots go exactly to the dot.
  aim() {
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const spread = (1 - this.scopeK) * 0.032;
    if (spread > 0.001) d.add(new THREE.Vector3().randomDirection().multiplyScalar(spread * Math.random())).normalize();
    return d;
  }
}
