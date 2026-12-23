// Every gameplay number lives here, so the match, the game and the bot always agree.

export const MATCH = {
  seconds: 300,
  killsToWin: 3,
  countdown: 4,
  roundEnd: 5.5,
  resultScreen: 12,
};

// What you can play. Everyone starts with the forest duel.
export const GAMES = {
  forest: { map: 'forest', coop: false },
  field: { map: 'battlefield', coop: false },
  coop: { map: 'battlefield', coop: true },
};

// Two of you against the Germans. They are fewer when you go alone.
export const COOP = {
  countdown: 5,
  soldiers: [9, 14],
  bandages: 4,
  health: 60,
  // What your bullets do to them, and how much of a full wound theirs do to you.
  damage: { head: 100, torso: 100, arm: 45, leg: 45 },
  hurt: 0.6,
  // Seconds until a fallen player crawls back in, as long as the other one still stands.
  back: 20,
  // With this few left they stop hiding and come for you.
  lastFew: 3,
};

export const HEALTH = {
  max: 100,
  damage: { head: 100, torso: 45, arm: 45, leg: 45 },
  bandageHeal: 40,
  bandages: 2,
};

export const TIMING = {
  bolt: 1.45,
  bandage: 4.2,
  stateHz: 30,
  interpDelay: 0.1,
};

export const BULLET = { speed: 260, range: 320, whizRadius: 5 };

export const STANCE = { stand: 0, crouch: 1, prone: 2 };

// eye: camera height, height: collision height, loud: footstep loudness multiplier
export const STANCES = [
  { speed: 3.3, eye: 1.6, height: 1.75, loud: 0.75 },
  { speed: 1.7, eye: 1.02, height: 1.15, loud: 0.28 },
  { speed: 0.8, eye: 0.34, height: 0.5, loud: 0.05 },
];

export const MOVE = {
  sprint: 5.9,
  sprintLoud: 1.25,
  scopedFactor: 0.45,
  limpFactor: 0.62,
  accel: 11,
  gravity: 17,
  jump: 5.2,
  radius: 0.32,
  maxSlope: 1.15,
  mantleHeight: 1.9,
};

export const STAMINA = { max: 100, sprintDrain: 17, holdBreathDrain: 14, regen: 15, jumpCost: 9 };

export const SCOPE = { fov: 11, minFov: 5.5, maxFov: 18, time: 0.42 };

export const FLAG = {
  sprint: 1, scoped: 2, air: 4, exhausted: 8, bandage: 16, moving: 32,
};

export const LOOK_OPTIONS = {
  jacket: ['moss', 'rust', 'mustard', 'navy', 'plum', 'slate'],
  hat: ['none', 'beanie', 'tophat', 'cowboy', 'ushanka', 'bucket'],
  hair: ['bald', 'afro', 'flattop', 'mohawk', 'bowl', 'bun'],
  beard: ['none', 'full', 'goatee', 'moustache', 'lumberjack'],
  extra: ['none', 'shades', 'monocle', 'scarf'],
};

export const DEFAULT_LOOKS = [
  { jacket: 'mustard', hat: 'beanie', hair: 'bald', beard: 'none', extra: 'none' },
  { jacket: 'rust', hat: 'none', hair: 'afro', beard: 'full', extra: 'scarf' },
];

export const POSES = ['ready', 'holdout', 'shoulder', 'aim', 'kneel', 'flex', 'lean', 'dance'];

export function sanitizeLook(look, fallback = DEFAULT_LOOKS[0]) {
  const clean = {};
  for (const [slot, options] of Object.entries(LOOK_OPTIONS)) {
    clean[slot] = options.includes(look?.[slot]) ? look[slot] : fallback[slot];
  }
  return clean;
}
