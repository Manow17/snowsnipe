// What you bump into and what stops a bullet, for every placed model. Boxes are in the
// model's own space: [x0, x1, y0, y1, z0, z1, turn]. Numbers match the Blender models exactly.

// An upright panel with rectangular holes [x0, x1, y0, y1], cut into solid boxes.
function panel(width, height, z0, z1, holes = [], base = 0) {
  const half = width / 2;
  const cuts = [...new Set([base, height, ...holes.flatMap((h) => [h[2], h[3]])])].filter((y) => y >= base && y <= height).sort((a, b) => a - b);
  const boxes = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const y0 = cuts[i], y1 = cuts[i + 1];
    let x = -half;
    for (const [hx0, hx1] of holes.filter((h) => h[2] < y1 && h[3] > y0).sort((a, b) => a[0] - b[0])) {
      if (hx0 > x) boxes.push([x, hx0, y0, y1, z0, z1]);
      x = hx1;
    }
    if (x < half) boxes.push([x, half, y0, y1, z0, z1]);
  }
  return boxes;
}

// Lie down and aim through the low gap, crouch for the high one.
export const GAPS = { low: [-0.6, 0.6, 0.2, 0.52], high: [-0.4, 0.4, 0.9, 1.16] };
const screen = panel(3, 1.5, -0.12, 0.12, [GAPS.low, GAPS.high], -0.3);

const nest = Array.from({ length: 7 }, (_, i) => {
  const a = Math.PI * (1 + (i + 0.5) / 7), x = Math.cos(a) * 1.6, z = Math.sin(a) * 1.6;
  return [x - 0.38, x + 0.38, 0, 0.95, z - 0.3, z + 0.3, Math.PI / 2 - a];
});

const door = (half, height) => [-half, half, 0, height];

export const SOLIDS = {
  screen0: { kind: 'wood', boxes: screen },
  screen1: { kind: 'wood', boxes: screen },
  sandbags: { kind: 'sand', boxes: [[-1.2, 1.2, 0, 0.95, -0.3, 0.3]] },
  sandbag_nest: { kind: 'sand', boxes: nest },
  hedgehog: { kind: 'metal', boxes: [[-0.35, 0.35, 0, 1.1, -0.35, 0.35]] },
  // Barbed wire stops legs, not bullets.
  wire: { kind: 'metal', thin: true, boxes: [[-1.5, 1.5, 0, 0.9, -0.4, 0.4]] },
  trench_wall: { kind: 'wood', boxes: [[-1, 1, 0, 1.7, -0.06, 0.06]] },
  crate: { kind: 'wood', boxes: [[-0.4, 0.4, 0, 0.8, -0.4, 0.4]] },
  ammo_box: { kind: 'wood', boxes: [[-0.35, 0.35, 0, 0.36, -0.18, 0.18]] },
  barrel: { kind: 'metal', boxes: [[-0.27, 0.27, 0, 0.9, -0.27, 0.27]] },
  wall_window: { kind: 'brick', boxes: panel(5, 3.3, -0.2, 0.2, [[-0.6, 0.6, 1, 2.2]]) },
  wall_door: { kind: 'brick', boxes: panel(5, 3.3, -0.2, 0.2, [door(0.55, 2.1)]) },
  wall_broken: { kind: 'brick', boxes: [[-2.5, -0.8, 0, 1.65, -0.2, 0.2], [-0.8, 0.9, 0, 1.2, -0.2, 0.2], [0.9, 2.5, 0, 0.75, -0.2, 0.2]] },
  bunker: {
    kind: 'rock',
    boxes: [
      ...panel(6, 2.2, -2.5, -2, [[-1.7, 1.7, 1.2, 1.62]]), ...panel(6, 2.2, 2, 2.5, [door(0.55, 2.05)]),
      [-3, -2.5, 0, 2.2, -2, 2], [2.5, 3, 0, 2.2, -2, 2], [-3, 3, 2.2, 2.6, -2.5, 2.5],
    ],
  },
  tank: { kind: 'metal', boxes: [[-1.45, 1.45, 0, 1.6, -2.5, 2.7], [-0.9, 0.9, 1.6, 2.5, -1.1, 1.2]] },
  field_gun: { kind: 'metal', boxes: [[-0.95, 0.95, 0, 1.35, -0.45, 0.25]] },
  truck: { kind: 'metal', boxes: [[-1.05, 1.05, 0, 2.2, -2.7, -0.7], [-1.05, 1.05, 0, 1.3, -0.7, 2.7]] },
  church: { kind: 'brick', boxes: [[-4.5, 4.5, 0, 8, -7, 7], [-2.2, 2.2, 8, 14, -7, -2.6]] },
  house: {
    kind: 'brick',
    boxes: [...panel(8, 5.5, -3.5, -3.1, [door(0.6, 2.1)]), [-4, 4, 0, 5.5, 3.1, 3.5], [-4, -3.6, 0, 5.5, -3.1, 3.1], [3.6, 4, 0, 5.5, -3.1, 3.1]],
  },
};
