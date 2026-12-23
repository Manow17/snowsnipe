// Getting a bandage out of the bag and winding it on. The whole job is described once, in the
// bag's own space, so your own hands and everyone else's do exactly the same thing.
// Bag space: the hinge is the origin, x = out of its front, y = up, z = along its width.

import * as THREE from 'three';
import { clamp, lerp } from '../shared/noise.js';
import { makeGrip, mixGrips, reach, shapeHand } from './hands.js';
import { MeshKit, v3 } from '../engine/mesh-kit.js';
import { model } from '../engine/models.js';
import { REST_FRAME, orient } from './skeleton.js';
import { ramp } from '../weapon/sniper.js';

// When each step starts and ends, as a share of the whole job.
export const STEPS = { lift: [0.09, 0.19], over: [0.19, 0.26], down: [0.25, 0.32], up: [0.36, 0.44], leave: [0.43, 0.52], wind: [0.52, 0.88], shut: [0.46, 0.54] };
const step = (t, name) => ramp(t, ...STEPS[name]);

const FLAP_EDGE = v3(0.095, -0.12, 0), FLAP_HELD = 2.3;
const Z = v3(0, 0, 1);
const ROLL = 0.035;

// flap: how far it stands open. tip: where the fingertips (or the roll) are. full: 1 = holding the roll.
// from: the way the fingers point while they lift the flap, into: while they reach inside.
export function bagWork(t, { from, into, open }) {
  const lift = step(t, 'lift'), over = step(t, 'over'), inside = step(t, 'down') * (1 - step(t, 'up'));
  const held = Math.min(lift * FLAP_HELD, open);
  const flap = (held + (open - Math.min(FLAP_HELD, open)) * over) * (1 - step(t, 'shut'));

  const edge = FLAP_EDGE.clone().setZ(-from.z * 0.05).applyAxisAngle(Z, held);
  const deep = v3(0.05, lerp(0.17, -0.115, inside), 0);
  return {
    flap, over, inside,
    tip: edge.lerp(deep, over),
    fingers: from.clone().lerp(into, over).normalize(),
    palm: v3(0, 1, 0).applyAxisAngle(Z, held * 0.35).lerp(v3(1, 0.2, 0), over).normalize(),
    full: ramp(t, 0.32, 0.36),
    leave: step(t, 'leave'),
    wind: clamp((t - STEPS.wind[0]) / (STEPS.wind[1] - STEPS.wind[0])),
  };
}

const HOOK = { curls: [[0.25, 0.75], [0.25, 0.8], [0.3, 0.8], [0.35, 0.8]] };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = v3(1, 1, 1);

// The roll of cloth, the hand that holds it, and the strip that runs from it to the wound.
export class Bandage {
  constructor() {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    this.roll = new THREE.Mesh(model('bandage_roll'), material);
    this.strip = new THREE.Mesh(stripGeometry(), material);
    this.object = new THREE.Group();
    this.object.add(this.roll, this.strip);
    for (const m of this.object.children) { m.castShadow = true; m.receiveShadow = true; }
    const hold = (side, x) => makeGrip(side, { at: v3(0, 0.076, -0.053), fingers: v3(0, -1, 0), palm: v3(0, 0, 1), thumb: [v3(x * 0.1, -0.55, 0.8), v3(-x * 0.55, -0.7, 0.5)] }, this.roll.geometry);
    const hook = (side, x) => makeGrip(side, { at: v3(0, 0, 0), fingers: v3(0, -1, 0), palm: v3(0, 0, 1), thumb: [v3(x * 0.3, -0.6, 0.75), v3(0, -0.8, 0.6)], ...HOOK });
    this.grips = { L: hold('L', 1), R: hold('R', -1) };
    this.hooks = { L: hook('L', 1), R: hook('R', -1) };
    this.object.visible = false;
  }

  // Works the bag. space: the bag's matrix. Returns the wrist so the caller can blend it onwards.
  atBag(side, work, space) {
    const turn = _q.setFromRotationMatrix(_m.extractRotation(space));
    const fingers = work.fingers.clone().applyQuaternion(turn), palm = work.palm.clone().applyQuaternion(turn);
    const wrist = work.tip.clone().applyMatrix4(space)
      .addScaledVector(fingers, -lerp(0.15, 0.076, work.over)).addScaledVector(palm, -lerp(0.012, 0.053, work.over));
    return { wrist, fingers, palm };
  }

  // Puts the hand down and the roll into it. spin: how far the roll has turned, size: what is left of it.
  carry(bones, side, { wrist, fingers, palm }, pole, { full, spin = 0, size = 1 }) {
    const turn = orient(REST_FRAME[`hand${side}`], fingers, palm, new THREE.Quaternion());
    reach(bones, side, wrist, turn, pole);
    const grip = this.grips[side];
    shapeHand(bones, side, mixGrips(this.hooks[side], grip, full));
    this.object.visible = full > 0.5;
    if (!this.object.visible) return;

    // The hand knows where it is; the roll follows from how the hand holds it.
    const hand = bones[`hand${side}`];
    const q = hand.getWorldQuaternion(new THREE.Quaternion()).multiply(grip.turn.clone().invert());
    const at = grip.at.clone().negate().applyQuaternion(q).add(hand.getWorldPosition(v3(0, 0, 0)));
    this.roll.quaternion.copy(q).multiply(_q.setFromAxisAngle(v3(1, 0, 0), spin));
    this.roll.position.copy(at);
    this.roll.scale.set(1, size, size);
    this.axis = v3(1, 0, 0).applyQuaternion(q);
    this.size = size;
  }

  // A flat strip of cloth from the wound to the roll, or nothing.
  stretch(from) {
    this.strip.visible = !!from;
    if (!from) return;
    const to = this.roll.position, along = to.clone().sub(from), length = along.length();
    along.normalize();
    const side = this.axis.clone().addScaledVector(along, -this.axis.dot(along)).normalize();
    this.strip.position.copy(from).addScaledVector(side.clone().cross(along), -ROLL * this.size * 0.9);
    this.strip.quaternion.setFromRotationMatrix(_m.makeBasis(side, along, side.clone().cross(along)));
    this.strip.scale.copy(_s).setY(length);
  }

  hide() { this.object.visible = false; }
}

function stripGeometry() {
  const kit = new MeshKit();
  kit.box(v3(0, 0.5, 0), [0.058, 1, 0.004], '#fbf6e9');
  return kit.geometry();
}
