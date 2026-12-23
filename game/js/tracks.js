// AURORA APEX GP — circuit definitions, racer roster and item catalogue.
//
// A circuit is a list of road sections. Each section says how many
// segments it runs, how hard it curves (signed; positive bends right)
// and how much it climbs. The engine expands sections into individual
// segments with eased curve and height, so a section list reads like a
// hand-drawn map: straight, sweeper, hairpin, climb, descent, straight.
// Palettes carry every colour the renderer needs, which is how three
// circuits share one renderer yet look like three different worlds.

export const SEGMENT_LENGTH = 200;
export const RUMBLE = 3;
export const ROAD_WIDTH = 2100;
export const CAMERA_HEIGHT = 1150;
export const CAMERA_DEPTH = 0.84;
export const DRAW_DISTANCE = 190;
export const MAX_SPEED = 8000;
export const LAPS = 3;

function section(count, curve, hill) {
  return { count, curve, hill };
}

export const TRACKS = [
  {
    id: 'aurora-fjord',
    name: 'Aurora Fjord',
    tagline: 'Night ice, green fire in the sky',
    theme: 'aurora',
    sky: ['#050b26', '#0b1e4b', '#173a6e'],
    horizon: '#2b5f7a',
    ground: ['#dfeaf2', '#c9dcea'],
    road: ['#3d4a63', '#37435c'],
    rumble: ['#37e0b0', '#f4f8ff'],
    lane: '#bfe9ff',
    fog: 'rgba(16,42,78,',
    mountainFar: '#12294d',
    mountainNear: '#0a1a33',
    accent: '#37e0b0',
    accent2: '#b06ee8',
    sun: null,
    stars: true,
    aurora: true,
    decor: ['pine', 'lamp', 'billboard', 'rock', 'pine', 'lamp'],
    billboards: ['AURORA GP', 'FJORD COLA', 'NORTHLIGHT', 'ICE APEX'],
    sections: [
      section(28, 0, 0), section(34, 1.4, 6), section(30, 2.6, 14),
      section(26, 0.6, 22), section(38, -2.2, 10), section(30, -3.4, -6),
      section(24, -1.2, -18), section(30, 0, -24), section(36, 3.2, -8),
      section(28, 4.4, 4), section(30, 1.8, 16), section(34, -1.6, 26),
      section(30, -3.8, 12), section(26, -4.6, -4), section(32, -0.8, -16),
      section(36, 2.4, -22), section(28, 0, -10), section(34, -2.8, 2),
      section(30, -1.4, 12), section(26, 1.2, 4), section(40, 0, -4),
    ],
  },
  {
    id: 'ember-caldera',
    name: 'Ember Caldera',
    tagline: 'Ash straights over a breathing volcano',
    theme: 'ember',
    sky: ['#2a0e2e', '#6e1f3d', '#c7512f'],
    horizon: '#e8873a',
    ground: ['#4a2c2a', '#3d2426'],
    road: ['#4c4048', '#443a42'],
    rumble: ['#ff9a3c', '#2b1c20'],
    lane: '#ffd9a0',
    fog: 'rgba(90,36,32,',
    mountainFar: '#57263a',
    mountainNear: '#33182a',
    accent: '#ff9a3c',
    accent2: '#ffd23c',
    sun: '#ffb347',
    stars: false,
    aurora: false,
    decor: ['obsidian', 'torch', 'billboard', 'rock', 'torch', 'obsidian'],
    billboards: ['EMBER GP', 'MAGMA FUEL', 'CALDERA COLA', 'ASH & APEX'],
    sections: [
      section(26, 0, 4), section(30, -2.4, 16), section(34, -3.6, 26),
      section(24, -1.0, 34), section(30, 1.8, 20), section(38, 3.8, 6),
      section(26, 4.8, -8), section(30, 2.2, -20), section(28, 0, -30),
      section(34, -3.0, -18), section(28, -4.4, -4), section(32, -2.0, 10),
      section(30, 0.8, 24), section(36, 3.4, 30), section(26, 4.2, 14),
      section(30, 1.4, -2), section(34, -1.8, -14), section(28, -3.2, -24),
      section(26, -0.6, -12), section(30, 1.6, 0), section(38, 0, 2),
    ],
  },
  {
    id: 'coral-atoll',
    name: 'Coral Atoll',
    tagline: 'Turquoise noon, palms at full lean',
    theme: 'coral',
    sky: ['#2e9be6', '#6fc7f2', '#c8f0fb'],
    horizon: '#eafcff',
    ground: ['#f2dfae', '#ecd49c'],
    road: ['#5a6472', '#525c68'],
    rumble: ['#ff5d73', '#ffffff'],
    lane: '#ffffff',
    fog: 'rgba(190,235,250,',
    mountainFar: '#7fc4d8',
    mountainNear: '#4d9db8',
    accent: '#ff5d73',
    accent2: '#12b5a5',
    sun: '#fff3b0',
    stars: false,
    aurora: false,
    decor: ['palm', 'umbrella', 'billboard', 'shell', 'palm', 'lamp'],
    billboards: ['CORAL GP', 'ATOLL SODA', 'LAGOON AIR', 'REEF RACERS'],
    sections: [
      section(30, 0, 0), section(36, 2.0, 4), section(28, 3.4, 8),
      section(32, 1.2, 2), section(26, -1.8, -4), section(38, -3.6, 0),
      section(28, -4.6, 6), section(30, -2.2, 10), section(34, 0.6, 6),
      section(30, 3.0, -2), section(26, 4.4, -6), section(34, 2.4, 0),
      section(28, -0.8, 8), section(36, -3.2, 12), section(26, -4.2, 4),
      section(32, -1.6, -4), section(30, 1.4, -8), section(34, 2.8, -2),
      section(26, 0.8, 2), section(30, -1.2, 0), section(40, 0, 0),
    ],
  },
];

// Twelve racers. Skill scales top speed and cornering bravery;
// temperament scales how eagerly an AI spends items and bumps rivals.
// The player is always roster index 0, dressed in aurora teal.
export const RACERS = [
  { name: 'YOU', body: '#12c2a0', trim: '#eafff8', helmet: '#0b3d5c', skill: 1.0, temper: 0.5 },
  { name: 'VEGA', body: '#e83e6b', trim: '#ffe3ec', helmet: '#5c1030', skill: 0.985, temper: 0.8 },
  { name: 'ORION', body: '#3e7be8', trim: '#e0ecff', helmet: '#12295c', skill: 0.978, temper: 0.55 },
  { name: 'MIRA', body: '#ffb03a', trim: '#fff3dd', helmet: '#6b3a08', skill: 0.972, temper: 0.65 },
  { name: 'KODA', body: '#8a5cf6', trim: '#eee6ff', helmet: '#2e1660', skill: 0.966, temper: 0.45 },
  { name: 'SABLE', body: '#2b2f3a', trim: '#cfd6e4', helmet: '#e83e6b', skill: 0.961, temper: 0.9 },
  { name: 'JUNO', body: '#3ecf5e', trim: '#e4ffe9', helmet: '#0f4a20', skill: 0.955, temper: 0.5 },
  { name: 'PYRO', body: '#f6542e', trim: '#ffe7dd', helmet: '#5c1a08', skill: 0.95, temper: 0.85 },
  { name: 'LUNA', body: '#e8ecf6', trim: '#8a5cf6', helmet: '#3a2a6b', skill: 0.944, temper: 0.4 },
  { name: 'BRAM', body: '#8a5a2e', trim: '#ffe9cf', helmet: '#3d2408', skill: 0.938, temper: 0.7 },
  { name: 'NIXIE', body: '#2ed3e8', trim: '#e0fbff', helmet: '#083d4a', skill: 0.932, temper: 0.6 },
  { name: 'OTTO', body: '#e8d23e', trim: '#fffbe0', helmet: '#5c4d08', skill: 0.926, temper: 0.35 },
];

// Six original items. `power` orders them for the position-weighted
// roulette: leaders draw defence, trailers draw comebacks.
export const ITEMS = [
  { id: 'bubble', name: 'Bubble Shield', icon: '◯', colour: '#6fd8ff', power: 1,
    blurb: 'A soap-bright bubble that eats one hit.' },
  { id: 'oil', name: 'Oil Slick', icon: '⬤', colour: '#39404f', power: 2,
    blurb: 'Drop a glossy trap for whoever follows.' },
  { id: 'magnet', name: 'Magnet Horseshoe', icon: '∩', colour: '#ff5d5d', power: 3,
    blurb: 'Drags the kart ahead backward toward you.' },
  { id: 'rocket', name: 'Seeker Rocket', icon: '➤', colour: '#ff9a3c', power: 4,
    blurb: 'Homes in on the next kart up the road.' },
  { id: 'thunder', name: 'Thunder Drum', icon: '⚡', colour: '#ffd23c', power: 5,
    blurb: 'One drumbeat slows every kart ahead.' },
  { id: 'comet', name: 'Comet Star', icon: '★', colour: '#ffe95e', power: 6,
    blurb: 'Invincible, sparkling, and very fast.' },
];

export const GP_POINTS = [15, 12, 10, 8, 6, 5, 4, 3, 2, 1, 0, 0];

// Deterministic random source so demo scenes and screenshots stage the
// same race every time they load, while free play seeds from the clock.
export function makeRng(seed) {
  let state = (seed >>> 0) || 1;
  return function next() {
    state ^= state << 13; state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5; state >>>= 0;
    return state / 4294967296;
  };
}

export function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Ease helpers used to blend curve and height between road sections so
// the ribbon never kinks at a section boundary.
export function easeInOut(a, b, t) {
  return a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
}

export function overlap(x1, w1, x2, w2, scale = 1) {
  const half1 = (w1 * scale) / 2;
  const half2 = (w2 * scale) / 2;
  return !(x1 + half1 < x2 - half2 || x1 - half1 > x2 + half2);
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--.-';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const whole = Math.floor(rest);
  const tenth = Math.floor((rest - whole) * 10);
  return `${minutes}:${String(whole).padStart(2, '0')}.${tenth}`;
}

export function ordinal(place) {
  if (place === 1) return '1st';
  if (place === 2) return '2nd';
  if (place === 3) return '3rd';
  return `${place}th`;
}
