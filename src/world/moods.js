// Light, air and earth of each map. Colours are linear RGB unless written as hex.

export const MOODS = {
  forest: {
    fog: [0.545, 0.605, 0.675], thick: 0.0074,
    horizon: [0.62, 0.68, 0.75], zenith: [0.3, 0.37, 0.46], cloudLit: [0.7, 0.75, 0.81], cloudDark: [0.4, 0.45, 0.52],
    above: '#b4c4dc', below: '#c9d3e0', fill: 1.45, sun: '#ffe9c4', sunlight: 3.1,
    earth: [[0.115, 0.07, 0.042], [0.3, 0.19, 0.115]], green: [[0.2, 0.28, 0.1], [0.42, 0.52, 0.2]],
    walls: [[0.3, 0.39, 0.51], [0.47, 0.58, 0.7], [0.66, 0.77, 0.87]],
    settle: 0.52, frost: 1, snowfall: 1, ash: 0,
  },
  battlefield: {
    fog: [0.53, 0.47, 0.42], thick: 0.0088,
    horizon: [0.68, 0.58, 0.48], zenith: [0.3, 0.32, 0.4], cloudLit: [0.72, 0.65, 0.58], cloudDark: [0.36, 0.34, 0.37],
    above: '#b7b9c6', below: '#8d7c66', fill: 1.3, sun: '#ffd398', sunlight: 3.4,
    earth: [[0.1, 0.072, 0.05], [0.25, 0.185, 0.125]], green: [[0.15, 0.17, 0.06], [0.4, 0.37, 0.15]],
    walls: [[0.105, 0.072, 0.048], [0.18, 0.125, 0.083], [0.27, 0.195, 0.13]],
    settle: 0.22, frost: 0.72, snowfall: 0.22, ash: 1,
  },
};
