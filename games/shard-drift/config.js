/*
 * Shard Drift — shared constants: visual tuning (FX), colours, rock
 * materials and surfaces, storage keys, and where the README lives.
 * Gameplay tuning stays in sim.js (Sim.TUNING).
 */
import './sim.js';

export const Sim = globalThis.ShardDriftSim;
export const T = Sim.TUNING;
export const W = T.arena.width;
export const H = T.arena.height;

// The rules panel loads the README that sits next to the game's modules.
export const README_URL = new URL('README.md', import.meta.url).href;

// Visual-only settings (gameplay tuning lives in sim.js).
export const FX = {
  stars: [
    { count: 90, depth: 0.015, size: 0.8, alpha: 0.45 },
    { count: 45, depth: 0.04,  size: 1.2, alpha: 0.65 },
    { count: 18, depth: 0.08,  size: 1.7, alpha: 0.9 }
  ],
  exhaustRate: 70,          // particles per second per thruster
  maxParticles: 450,
  reducedParticleScale: 0.3,
  debris: { large: 16, medium: 11, small: 7, ship: 30, alien: 26, shield: 22 },
  shieldRadius: 27,         // drawn radius of the equipped shield
  alienTrailRate: 30,       // trail particles per second
  chipFlash: 0.14,          // seconds a chipped rock flashes
  chipSparks: 8,
  shake: { rock: 2.5, ship: 9, decay: 6 },
  popupTime: 0.8,
  waveBannerTime: 1.8
};

export const COLORS = {
  space: '#05070d',
  copper: '#c8733a',
  copperLight: '#efa673',
  copperDark: '#6e3518',
  cyan: '#5ef0ff',
  amber: '#ffb347',
  amberDeep: '#e07b1a',
  shotCore: '#f4f8ff',
  alien: '#9b5cff',
  alienLight: '#dcc4ff',
  alienCore: '#c6ff6b',
  buoyShell: '#3a2a5c',
  buoyLight: '#c6ff6b',
  buoyWarn: '#ff5a4f',
  blast: 'rgba(214, 190, 255, 0.9)',
  shield: '#7ab8ff',
  shieldArc: '#e4f3ff',
  shotGlow: 'rgba(140, 190, 255, 0.55)',
  cloudSpeck: '#b8ffb0',   // radioactive cloud specks and sparks
  halo: '#9fe8ff',
  haloRim: '#ffffff',
  rapid: '#ff6bd6',
  rapidCore: '#ffe3f6',
  rapidGlow: 'rgba(255, 107, 214, 0.5)',
  missile: '#ff8a2a',
  crate: '#4b5a2e',
  crateDark: '#2c3519',
  crateEdge: '#9aa86a',
  missileBody: '#e9edf5',
  missileNose: '#ff4a3d',
  crosshair: '#ff4a3d',
  smoke: '#b9c0cc'
};

export const SHIP_SCALE = 1.35; // ship artwork scale (hitbox is TUNING.ship.hitRadius)

export const STORAGE_KEYS = {
  best: 'shardDrift.best', muted: 'shardDrift.muted', music: 'shardDrift.titleMusic',
  ship: 'shardDrift.ship',          // chosen player ship design (ships.js)
  player: 'shardDrift.playerId',     // random id for the global leaderboard
  pilot: 'shardDrift.pilotName',     // pilot name the leaderboard assigned
  pending: 'shardDrift.boardPending' // { run, score, stats } not yet sent (offline)
};

// ── Rock materials: facet shading, seam and rim colours ──────────────────
// The look of each rock type; its gameplay is in TUNING.rocks.materials
// (sim.js). Every type needs an entry here; lumpy types also need SURFACES.
// facet: hue / saturation / lightness range (+ alpha) for the faceted body,
// also used for debris shards. seam / spark: debris and chip colours.
// dot: colour of the rock as a far dot in the cockpit view (optional).
export const MATERIALS = {
  stone: {   // charcoal with amber mineral seams
    hue: 220, sat: 7, lMin: 22, lRange: 16, alpha: 1,
    seam: '#ffb347', seamGlow: 'rgba(224, 123, 26, 0.35)',
    rim: 'rgba(175, 182, 196, 0.55)', ridge: 'rgba(150, 156, 170, 0.18)',
    spark: '#ffb347', crack: 'rgba(255, 225, 170, 0.9)'
  },
  iron: {    // dark polished meteoritic iron, thumbprint dimples, rust spots
    hue: 218, sat: 8, lMin: 16, lRange: 34, alpha: 1,
    seam: '#c0562b', seamGlow: 'rgba(150, 60, 25, 0.4)',
    rim: 'rgba(200, 208, 222, 0.75)', ridge: 'rgba(210, 222, 240, 0.25)',
    spark: '#ffd2a8', crack: 'rgba(255, 210, 180, 0.9)'
  },
  copper: {  // bright salmon native copper, granular, malachite-green patches
    hue: 14, sat: 62, lMin: 38, lRange: 26, alpha: 1,
    seam: '#46d6a8', seamGlow: 'rgba(40, 170, 130, 0.35)',
    rim: 'rgba(250, 175, 140, 0.6)', ridge: 'rgba(255, 190, 150, 0.2)',
    spark: '#ffc9a8', crack: 'rgba(200, 255, 235, 0.9)', dot: '#e8987a'
  },
  diamond: { // aquamarine crystal, white seams and glints
    hue: 190, sat: 66, lMin: 54, lRange: 30, alpha: 0.86,
    seam: '#ffffff', seamGlow: 'rgba(150, 230, 255, 0.55)',
    rim: 'rgba(225, 250, 255, 0.95)', ridge: 'rgba(255, 255, 255, 0.45)',
    spark: '#e8fbff', crack: 'rgba(255, 255, 255, 0.95)', dot: '#bff3ff'
  },
  uranium: { // dark ore lit from inside by a radioactive green glow
    hue: 122, sat: 70, lMin: 14, lRange: 34, alpha: 1,
    seam: '#5dff7a', seamGlow: 'rgba(60, 255, 100, 0.4)',
    rim: 'rgba(120, 255, 140, 0.6)', ridge: 'rgba(160, 255, 170, 0.2)',
    spark: '#c8ffc8', crack: 'rgba(200, 255, 200, 0.9)', dot: '#5dff7a'
  },
  obsidian: { // black volcanic glass split by violet lightning cracks
    hue: 255, sat: 30, lMin: 6, lRange: 16, alpha: 1,
    seam: '#b98cff', seamGlow: 'rgba(160, 100, 255, 0.4)',
    rim: 'rgba(170, 140, 255, 0.55)', ridge: 'rgba(190, 170, 255, 0.2)',
    spark: '#f2d8ff', crack: 'rgba(240, 220, 255, 0.9)', dot: '#a77bff'
  }
};

// Surface textures for the lumpy (non-crystal) rocks; colours in RGB 0–255.
// dark/light: the noise range of the body; patch: a second mineral showing
//   through in blotches (dust, rust, malachite), patchAmt its strength;
// vein / veinGlow: thin mineral seams;
// craters: count range; crater: depth; craterSize: radius scale (default 1);
// speckle: share of bright grains; grain: per-pixel noise (default 0.08);
// sheen: strength of the metallic or glassy highlight drawn each frame;
// rim: outline colour (optional);
// glow (optional): a self-lit layer drawn over the lighting, so the rock
//   shines from inside.
//   mode 'ore': glows through the body except where the noise is dark;
//   mode 'bolts': branching lightning cracks.
//   color / core: glow and hot-centre colours; alpha: strength;
//   pulse: 'breathe' (slow swell) or 'flicker' (crackling surges);
//   aura: a soft halo just outside the rock, as rgba with alpha left out.
export const SURFACES = {
  stone:    { dark: [44, 42, 42], light: [128, 121, 112], patch: [160, 136, 102], patchAmt: 0.3,
              vein: 'rgba(255, 179, 71, 0.5)', veinGlow: 'rgba(224, 123, 26, 0.16)',
              craters: [5, 9], crater: 1, speckle: 0.035, sheen: 0 },
  iron:     { dark: [10, 11, 14], light: [96, 99, 106], patch: [110, 52, 28], patchAmt: 0.2,
              vein: 'rgba(192, 86, 43, 0.3)', veinGlow: 'rgba(150, 60, 25, 0.1)',
              craters: [12, 18], crater: 1.1, craterSize: 0.55, speckle: 0.004, grain: 0.05, sheen: 0.75,
              rim: 'rgba(200, 208, 222, 0.28)' },
  copper:   { dark: [124, 54, 38], light: [255, 172, 140], patch: [30, 88, 56], patchAmt: 0.5,
              vein: 'rgba(110, 220, 170, 0.35)', veinGlow: 'rgba(40, 170, 130, 0.12)',
              craters: [1, 3], crater: 0.4, speckle: 0.07, grain: 0.18, sheen: 0.5,
              rim: 'rgba(250, 180, 150, 0.28)' },
  uranium:  { dark: [6, 16, 8], light: [44, 84, 46], patch: [20, 40, 22], patchAmt: 0.35,
              vein: 'rgba(120, 255, 140, 0.5)', veinGlow: 'rgba(60, 255, 100, 0.2)',
              craters: [3, 5], crater: 0.8, speckle: 0.02, sheen: 0.2,
              rim: 'rgba(120, 255, 140, 0.32)',
              glow: { mode: 'ore', color: [40, 255, 80], core: [190, 255, 190], alpha: 0.85,
                      pulse: 'breathe', aura: 'rgba(60, 255, 100' } },
  obsidian: { dark: [4, 4, 10], light: [40, 40, 70], patch: [30, 50, 90], patchAmt: 0.25,
              vein: 'rgba(0, 0, 0, 0)', veinGlow: 'rgba(0, 0, 0, 0)',
              craters: [2, 4], crater: 0.5, speckle: 0.006, grain: 0.04, sheen: 1,
              rim: 'rgba(170, 140, 255, 0.34)',
              glow: { mode: 'bolts', color: [150, 90, 255], core: [255, 215, 250], alpha: 1,
                      pulse: 'flicker', aura: 'rgba(130, 80, 255' } }
};
