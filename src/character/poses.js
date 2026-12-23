// Lobby poses. Each one says where the gun goes, which hands stay on it, where a free hand
// goes, and how the body stands. All in character space (metres, facing +Z).

import * as THREE from 'three';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
// Gun rotation from where the muzzle points and which way the scope faces.
const aim = (forward, up = v(0, 1, 0)) => {
  const m = new THREE.Matrix4().lookAt(v(0, 0, 0), forward, up);
  return new THREE.Quaternion().setFromRotationMatrix(m);
};
const DOWN = v(0, -1, 0);

const stand = { hips: [0, 0.855, 0], turn: 0, lean: 0, tilt: 0, feet: { L: [0.14, 0, 0.05], R: [-0.14, 0, -0.03] } };

export const LOBBY_POSES = {
  ready: () => ({
    ...stand, turn: -0.12,
    gun: { at: v(-0.1, 1.06, 0.25), q: aim(v(0.86, 0.46, 0.22)) },
  }),
  holdout: (t) => ({
    ...stand, turn: -0.32, lean: -0.05, head: [0.1, 0.05],
    gun: { at: v(-0.22, 1.36 + Math.sin(t * 1.4) * 0.012, 0.42), q: aim(v(-0.12, 0.06, 1), v(-0.12, 1, 0)) },
    free: { L: { at: v(0.27, 0.99, 0.06), fingers: v(-0.6, -0.5, 0.55), palm: v(-0.6, 0, -0.75), curl: 0.55, pole: v(1, 0.1, -0.7) } },
  }),
  shoulder: () => ({
    ...stand, turn: 0.16, tilt: 0.05, head: [-0.12, 0.05],
    gun: { at: v(-0.21, 1.3, 0.15), q: aim(v(-0.1, 0.63, -0.86), v(0.05, 0.8, 0.6)) },
    free: { L: { at: v(0.33, 0.98, 0.02), fingers: v(-0.55, -0.45, 0.6), palm: v(-0.6, 0, -0.75), curl: 0.6, pole: v(1, 0.1, -0.7) } },
  }),
  aim: () => ({
    ...stand, turn: -0.55, lean: 0.08, scoped: true, feet: { L: [0.12, 0, 0.24], R: [-0.13, 0, -0.2] },
    gun: null,
  }),
  kneel: () => ({
    hips: [0, 0.47, -0.05], turn: -0.2, lean: 0.06, tilt: 0,
    feet: { L: [0.15, 0, 0.27], R: [-0.13, 0.05, -0.33, true] },
    gun: { at: v(-0.12, 0.66, 0.29), q: aim(v(0.42, 0.88, 0.2), v(0, 0.2, -1)) },
  }),
  flex: (t) => ({
    ...stand, lean: -0.09, tilt: -0.05, head: [0.32, 0.12], feet: { L: [0.2, 0, 0.02], R: [-0.2, 0, 0.02] },
    gun: { at: v(-0.52, 1.52 + Math.sin(t * 2.2) * 0.02, 0.12), q: aim(v(0.06, 1, 0.1), v(0, 0.1, -1)) },
    free: { L: { at: v(0.36, 1.53 + Math.sin(t * 4.4) * 0.012, 0.05), fingers: v(-0.35, 0.9, -0.05), palm: v(-0.9, -0.3, 0), curl: 1, pole: v(1, -0.6, 0) } },
  }),
  lean: (t) => ({
    ...stand, hips: [0.05, 0.845, 0.02], tilt: -0.13, turn: 0.1, head: [0.2, 0.05 + Math.sin(t) * 0.03], feet: { L: [0.09, 0, 0.12], R: [-0.13, 0, -0.02] },
    gun: { at: v(-0.36, 0.41, 0.25), q: aim(v(0.02, 1, -0.05), v(0, 0, -1)), handR: { along: -0.42 } },
    free: { L: { at: v(0.22, 0.93, 0.1), fingers: v(-0.7, -0.35, 0.55), palm: v(-0.5, 0, -0.8), curl: 0.5, pole: v(1, 0.2, -0.6) } },
  }),
  dance: (t) => {
    const b = t * 7.2, s = Math.sin(b), c = Math.cos(b * 0.5);
    return {
      hips: [s * 0.055, 0.8 + Math.abs(Math.cos(b)) * 0.045, 0], turn: c * 0.28, lean: 0.05, tilt: s * 0.13, head: [-s * 0.3, 0.1],
      feet: { L: [0.16, Math.max(0, s) * 0.1, 0.04], R: [-0.16, Math.max(0, -s) * 0.1, 0.04] },
      gun: { at: v(-0.02 + s * 0.05, 1.33 + Math.abs(s) * 0.13, 0.24), q: aim(v(1, 0.1 + s * 0.22, 0.05)) },
    };
  },
};

export { aim, DOWN };
