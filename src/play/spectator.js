// Once you are down you borrow somebody else's eyes: their place, their aim, their hands, their scope.

import { STANCES } from '../shared/config.js';
import { clamp, damp, lerp } from '../shared/noise.js';

export class Spectator {
  start() { this.yaw = undefined; }

  update(dt, fighter, controller, viewmodel) {
    const s = fighter.last, { avatar } = fighter, { camera, scopeCamera } = controller, scope = viewmodel.k.scope;
    Object.assign(controller, { scopeK: scope, stamina: 100, exhausted: false });
    const speed = Math.hypot(s.vx, s.vz);
    controller.eye += (STANCES[s.stance].eye - controller.eye) * damp(8, dt);
    const bob = -Math.abs(Math.cos(avatar.phase)) * 0.026 * clamp(speed / 3.3) * (1 - scope * 0.75);
    const turnX = this.yaw === undefined ? 0 : wrap(this.yaw - s.yaw), turnY = this.yaw === undefined ? 0 : this.pitch - s.pitch;
    this.yaw = s.yaw;
    this.pitch = s.pitch;
    camera.position.set(s.x, s.y + controller.eye + bob, s.z);
    camera.rotation.set(s.pitch + s.swayY, s.yaw + s.swayX, -Math.sin(scope * Math.PI) * 0.07, 'YXZ');
    camera.fov = lerp(74 + avatar.k.sprint * 5, 56, scope);
    camera.updateMatrixWorld(true);
    scopeCamera.position.copy(camera.position);
    scopeCamera.quaternion.copy(camera.quaternion);
    scopeCamera.updateProjectionMatrix();
    scopeCamera.updateMatrixWorld(true);
    viewmodel.update(dt, { ...s, turnX, turnY, speed, strafe: 0, phase: avatar.phase, fall: 0, ...fighter.debuffs }, camera);
  }
}

const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
