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
  nukeFlash: 0.45,          // seconds of the nuke's arena flash
  nukeRing: 0.5,            // seconds the nuke ring takes to cross the arena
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
  player: 'shardDrift.playerId',     // random id for the global leaderboard
  pilot: 'shardDrift.pilotName',     // pilot name the leaderboard assigned
  pending: 'shardDrift.boardPending' // best score not yet sent (offline)
};

// ── Rock materials: facet shading, seam and rim colours ──────────────────
// facet: hue / saturation / lightness range (+ alpha) for the faceted body.
export const MATERIALS = {
  stone: {   // charcoal with amber mineral seams
    hue: 220, sat: 7, lMin: 22, lRange: 16, alpha: 1,
    seam: '#ffb347', seamGlow: 'rgba(224, 123, 26, 0.35)',
    rim: 'rgba(175, 182, 196, 0.55)', ridge: 'rgba(150, 156, 170, 0.18)',
    spark: '#ffb347', crack: 'rgba(255, 225, 170, 0.9)'
  },
  iron: {    // cool blued steel with rust seams; strong metallic contrast
    hue: 212, sat: 16, lMin: 22, lRange: 28, alpha: 1,
    seam: '#d9622f', seamGlow: 'rgba(170, 60, 25, 0.4)',
    rim: 'rgba(196, 210, 230, 0.75)', ridge: 'rgba(210, 222, 240, 0.25)',
    spark: '#ffd2a8', crack: 'rgba(255, 210, 180, 0.9)'
  },
  copper: {  // reddish native copper with verdigris seams
    hue: 16, sat: 48, lMin: 22, lRange: 22, alpha: 1,
    seam: '#46d6a8', seamGlow: 'rgba(40, 170, 130, 0.35)',
    rim: 'rgba(238, 160, 120, 0.6)', ridge: 'rgba(255, 190, 150, 0.2)',
    spark: '#7cf0c8', crack: 'rgba(200, 255, 235, 0.9)'
  },
  diamond: { // pale ice-blue crystal, white seams and glints
    hue: 192, sat: 70, lMin: 56, lRange: 30, alpha: 0.86,
    seam: '#ffffff', seamGlow: 'rgba(150, 230, 255, 0.55)',
    rim: 'rgba(225, 250, 255, 0.95)', ridge: 'rgba(255, 255, 255, 0.45)',
    spark: '#e8fbff', crack: 'rgba(255, 255, 255, 0.95)'
  }
};

// Surface colours for the textured (non-crystal) rocks, in RGB 0–255.
// base: average rock colour; dark/light: the noise range around it; patch:
// a second mineral that shows through in blotches (rust, verdigris, dust);
// vein: thin mineral seams; crater: how pronounced impact craters are;
// sheen: strength of the metallic highlight drawn each frame.
export const SURFACES = {
  stone:  { dark: [44, 42, 42], light: [128, 121, 112], patch: [160, 136, 102], patchAmt: 0.3,
            vein: 'rgba(255, 179, 71, 0.5)', veinGlow: 'rgba(224, 123, 26, 0.16)',
            craters: [5, 9], crater: 1, speckle: 0.035, sheen: 0 },
  iron:   { dark: [42, 48, 58], light: [128, 140, 156], patch: [138, 70, 38], patchAmt: 0.55,
            vein: 'rgba(217, 98, 47, 0.45)', veinGlow: 'rgba(170, 60, 25, 0.16)',
            craters: [3, 6], crater: 0.7, speckle: 0.012, sheen: 0.55 },
  copper: { dark: [70, 34, 22], light: [196, 112, 72], patch: [62, 170, 132], patchAmt: 0.5,
            vein: 'rgba(70, 214, 168, 0.45)', veinGlow: 'rgba(40, 170, 130, 0.16)',
            craters: [3, 6], crater: 0.75, speckle: 0.01, sheen: 0.45 }
};
