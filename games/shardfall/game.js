/*
 * Shardfall — a vertical-scrolling sibling of Shard Drift.
 *
 * The same four fighters, super powers, rocks, aliens, buoys and pickups,
 * turned into a top-down shooter: the ship flies up through the belt while
 * everything falls towards it. All artwork and sound come from Shard
 * Drift's modules (ships, rocks, aliens, effects, audio), imported as they
 * are and never changed from here; the rules and the drawing of the play
 * live in this file.
 *
 * Arena: W × H units (portrait), y down. The loop runs on a fixed step.
 */
import { Sim, COLORS, FX, MATERIALS, SURFACES } from '/games/shard-drift/config.js';
import { createAudio } from '/games/shard-drift/audio.js';
import { makeRockShape, bakeRockTexture } from '/games/shard-drift/rocks.js';
import { createSky } from '/games/shard-drift/sky.js';
import { alienLook, paintAlienShip, paintBolt, paintMine, paintTractorBeam } from '/games/shard-drift/aliens.js';
import { SHIP_ORDER, shipDesign, paintPlayerShip, paintMissile, paintSentinel } from '/games/shard-drift/ships.js';
import { RAY_COLORS, paintRayCharge, paintRayBeam, paintRayEmblem } from '/games/shard-drift/deathray.js';
import { createLeaderboardUI } from '/games/shardfall/leaderboard-ui.js';
import { createNuke, nukeState, fireColor, createBlastFire, blastFireState, createPlasma, plasmaState, plasmaColor } from '/games/shard-drift/nuke.js';

// ── Tuning ──────────────────────────────────────────────────────────────
var W = 600, H = 900, STEP = 1 / 120, TAU = Math.PI * 2;
var SHIP_SCALE = 1.35;

var TUNE = {
  ship: { speed: 400, accel: 3200, hitRadius: 13, startY: H - 130, top: 90, bottom: H - 80, side: 24 },
  lives: { start: 3, respawn: 1.3, invulnerable: 2, extraEvery: 20000 },
  gun: { rate: 7, speed: 880, life: 1.2, rapidRate: 20, rapidTime: 10, rapidSpread: 0.11 },
  rocks: {
    sizes: {
      large:  { radius: 46, vMin: 80, vMax: 120, spin: 0.45, points: 30,  split: 'medium' },
      medium: { radius: 26, vMin: 110, vMax: 160, spin: 1.0, points: 75,  split: 'small' },
      small:  { radius: 14, vMin: 140, vMax: 200, spin: 1.7, points: 150, split: null }
    },
    hitScale: 0.9,
    // weight, first sector, hits to break, points scale
    materials: {
      stone:    { weight: 1,    from: 1, hits: 1, pts: 1 },
      iron:     { weight: 1,    from: 1, hits: 1, pts: 1 },
      copper:   { weight: 1,    from: 1, hits: 1, pts: 1 },
      diamond:  { weight: 0.35, from: 1, hits: 2, pts: 1.5 },
      uranium:  { weight: 0.5,  from: 2, hits: 1, pts: 1 },
      obsidian: { weight: 0.5,  from: 3, hits: 1, pts: 1 }
    }
  },
  sector: { length: 40, firstGap: 1.2, gapStart: 1.7, gapStep: 0.12, gapMin: 0.7, speedStep: 0.07, speedCap: 1.7,
    clearWait: 7, bonus: 500 },
  streak: { window: 2, per: 4, step: 0.5, max: 3 },
  buoy: { every: [10, 16], fall: 34, life: 11, warn: 3, blastRadius: 90, hitRadius: 11, pickup: 13,
    kinds: { nuke: 1, rapid: 1, missiles: 1, deathray: 1 } },
  pickup: { every: [16, 26], fall: 42, pickup: 13 },
  shards: { chance: { large: 0.35, medium: 0.25, small: 0.15 }, charge: 3, life: 7, fall: 30, pickup: 12 },
  cloud: { radius: 34, life: 5, fall: 40 },
  halo: { gems: 3, orbit: 36, spin: Math.PI, gemRadius: 9 },
  shield: { radius: 27 },
  nuke: { max: 3 },
  missiles: { perPickup: 2, max: 6, speed0: 140, speed: 560, accel: 1300, turn: 5.5, life: 5, hit: 5 },
  ray: { max: 2, charge: 0.7, fire: 1.6, halfWidth: 9 },
  aliens: { from: 2, first: [7, 13], every: [11, 20], points: { hunter: 500, scavenger: 400, saboteur: 600 } },
  hunter: { hp: 3, speed: 120, hold: 14, aim: 0.6, every: 1.7, bolt: 300, radius: 16 },
  scavenger: { hp: 2, speed: 170, reach: 70, pull: 1.2, flee: 220, radius: 16 },
  saboteur: { hp: 2, speed: 140, perPass: 5, firstDrop: 60, spacing: 110, radius: 16, edge: 30 },
  mines: { radius: 7, hit: 8, arm: 1, wake: 100, pull: 900, pullSpeed: 520, fall: 30, beep: 1, alarm: 0.2 },
  bolts: { radius: 5, life: 4 },
  power: { full: 100, first: 50, passive: 0.5 }
};

// The four super powers, charged as in Shard Drift (balanced Dec 2026).
var POWERS = {
  talon:   { name: 'Sentinels', voice: 'Sentinels are ready.', color: COLORS.amber, passive: 0.5,
             chainHits: 5, chainBonus: 4, longReach: 320, longKill: 2, alienKill: 10,
             duration: 8, shots: 10, interval: 0.4, spread: 64, deploy: 0.45, range: 520, turn: 7, aimTol: 0.06,
             blurb: 'Two auto-turrets cover you for 8 s.', charge: 'Accurate shooting: hits in a row, long-range kills, downed aliens.' },
  wraith:  { name: 'Chrono Drive', voice: 'Chrono Drive ready.', color: COLORS.cyan, passive: 0.5,
             fastShare: 0.65, fastRate: 0.5, nearSpeed: 0.6, nearGap: 36, nearMiss: 6, closeGap: 8, closeMiss: 12,
             clearGap: 44, killSpeed: 0.92, fastKill: 3, duration: 10, scale: 0.25,
             blurb: 'The world slows to a quarter speed for 10 s.', charge: 'Speed and nerve: near misses while flying fast.' },
  mantis:  { name: 'Gravity Crush', voice: 'Gravity Crush is ready.', color: '#ff5af0', passive: 0.5,
             nearReach: 100, nearKill: 3, closeReach: 50, closeKill: 6, haloKill: 5, shieldAbsorb: 15,
             crowdReach: 150, crowdCount: 4, crowdRate: 1, duration: 1, reach: 200, maxTargets: 10, gather: 0.7,
             swirl: 1.2, push: 380, pushDecay: 1.4,
             blurb: 'Drags up to 10 targets in, then a plasma shockwave.', charge: 'Brawling up close: point-blank kills, shield hits, crowds.' },
  corsair: { name: 'Phantom Shift', voice: 'Phantom Shift is ready.', color: '#7affd9', passive: 1,
             buoy: 20, buoyLate: 10, lateTime: 3, shield: 12, halo: 12, duration: 3, maxTargets: 10,
             depart: 0.25, settle: 0.3, exitGrace: 0.6,
             blurb: 'Time stops for 3 s; your specter marks 10 targets.', charge: 'Scavenging: buoys, shields and halos; charges twice as fast.' }
};
var GAIN_WORDS = { nearMiss: 'NEAR MISS', closeMiss: 'CLOSE CALL', fastKill: 'TOP SPEED',
  nearKill: 'CLOSE KILL', closeKill: 'POINT BLANK', haloKill: 'HALO KILL', shieldAbsorb: 'SHIELD SOAK',
  chain: 'SHARPSHOOTER', longKill: 'LONG SHOT', alienKill: 'ALIEN DOWN',
  buoy: 'SALVAGE', buoyLate: 'LAST SECOND', shield: 'SHIELD', halo: 'HALO', shard: 'ENERGY' };

var KEYS = { best: 'shardfall.best', ship: 'shardfall.ship', muted: 'shardfall.muted' };
var MINT = '#7affd9';

function store(key, value) {
  try {
    if (value === undefined) return window.localStorage.getItem(key);
    window.localStorage.setItem(key, String(value));
  } catch (e) { /* storage blocked */ }
  return null;
}
function rand(a, b) { return a + Math.random() * (b - a); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
function angleDiff(a, b) { var d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }
function pick(weights) {
  var total = 0, k;
  for (k in weights) total += weights[k];
  var r = Math.random() * total;
  for (k in weights) { r -= weights[k]; if (r <= 0) return k; }
  return k;
}

// ── Page markup ─────────────────────────────────────────────────────────
var TEMPLATE =
  '<div class="sf-wrap">' +
  '  <div class="sf-stage">' +
  '    <canvas class="sf-canvas" aria-label="Shardfall arena" role="img"></canvas>' +
  '    <div class="sf-overlay" data-screen="title">' +
  '      <div class="sf-panel">' +
  '        <h2 class="sf-logo">SHARDFALL</h2>' +
  '        <p class="sf-tag">Fly up through the falling belt. Break everything in your way.</p>' +
  '        <div class="sf-board" data-board hidden>' +
  '          <p class="sf-board-you" data-board-you></p>' +
  '          <ol class="sf-board-list" data-board-list></ol>' +
  '        </div>' +
  '        <div class="sf-ships" role="radiogroup" aria-label="Choose your ship"></div>' +
  '        <p class="sf-power-note"></p>' +
  '        <button class="sf-btn sf-launch" type="button">Launch</button>' +
  '        <p class="sf-best"></p>' +
  '        <button type="button" class="sf-link" data-open-board>Leaderboard</button>' +
  '      </div>' +
  '    </div>' +
  '    <div class="sf-touch" aria-hidden="true">' +
  '      <button type="button" data-act="power">Power</button>' +
  '      <button type="button" data-act="nuke">Nuke</button>' +
  '      <button type="button" data-act="missile">Missile</button>' +
  '      <button type="button" data-act="ray">Ray</button>' +
  '      <button type="button" data-act="pause">II</button>' +
  '    </div>' +
  '  </div>' +
  '  <aside class="sf-side">' +
  '    <h3>Top pilots</h3>' +
  '    <ol class="sf-board-list sf-side-board" data-title-board-list></ol>' +
  '    <button type="button" class="sf-link" data-open-board>Full leaderboard</button>' +
  '    <h3>Controls</h3>' +
  '    <dl class="sf-keys">' +
  '      <dt><kbd>←↑↓→</kbd> / <kbd>WASD</kbd></dt><dd>Fly</dd>' +
  '      <dt><kbd>Space</kbd></dt><dd>Fire (hold)</dd>' +
  '      <dt><kbd>Q</kbd></dt><dd>Ship power</dd>' +
  '      <dt><kbd>1</kbd></dt><dd>Nuke</dd>' +
  '      <dt><kbd>2</kbd></dt><dd>Missiles</dd>' +
  '      <dt><kbd>3</kbd></dt><dd>Death ray</dd>' +
  '      <dt><kbd>Esc</kbd> / <kbd>P</kbd></dt><dd>Pause</dd>' +
  '      <dt><kbd>M</kbd></dt><dd>Sound</dd>' +
  '    </dl>' +
  '    <p class="sf-hint">On touch screens, drag anywhere to fly; the gun fires on its own.</p>' +
  '    <h3>Pickups</h3>' +
  '    <ul class="sf-list">' +
  '      <li><b>Buoys</b> carry a nuke, rapid fire, missiles or a death ray. Fly into one to collect it. Shoot it and it blows up, taking nearby rocks with it. Don’t be close when its timer runs out.</li>' +
  '      <li><b>Electric shield</b> soaks one hit. <b>Kinetic halo</b>: three diamonds orbit you and smash what they touch.</li>' +
  '      <li><b>Energy shards</b> from broken rocks charge your power +3%.</li>' +
  '    </ul>' +
  '  </aside>' +
  '  <dialog class="sf-lb" aria-labelledby="sf-lb-title">' +
  '    <div class="sf-lb-head"><h3 id="sf-lb-title">Shardfall leaderboard</h3>' +
  '      <button type="button" class="sf-lb-x" data-lb-close aria-label="Close">×</button></div>' +
  '    <p class="sf-lb-you" data-lb-you></p>' +
  '    <ol class="sf-board-list sf-lb-list" data-lb-list></ol>' +
  '  </dialog>' +
  '</div>';

// opts.lab (the lab page, lab/index.html only): no leaderboard, nothing
// saved to the browser, and extra hooks for live tuning (see the end).
export function mount(root, opts) {
  var lab = !!(opts && opts.lab);
  root.innerHTML = TEMPLATE;
  var canvas = root.querySelector('.sf-canvas');
  var ctx = canvas.getContext('2d');
  var overlay = root.querySelector('.sf-overlay');
  var shipsEl = root.querySelector('.sf-ships');
  var launchBtn = root.querySelector('.sf-launch');
  var bestEl = root.querySelector('.sf-best');
  var powerNote = root.querySelector('.sf-power-note');
  var logoEl = root.querySelector('.sf-logo');
  var tagEl = root.querySelector('.sf-tag');
  var touchEl = root.querySelector('.sf-touch');
  var board = lab
    ? { startRun: function () {}, recordRun: function () {}, hide: function () {}, open: function () {},
        close: function () {}, isOpen: function () { return false; } }
    : createLeaderboardUI(root);
  // Opening the full board mid-run pauses the game first.
  root.querySelectorAll('[data-open-board]').forEach(function (b) {
    b.addEventListener('click', function () { if (mode === 'playing') pause(); });
  });

  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var muted = store(KEYS.muted) === '1';
  var audio = createAudio(muted);
  var sky = createSky({ W: W, H: H });
  sky.title();
  var shipId = SHIP_ORDER.indexOf(store(KEYS.ship)) >= 0 ? store(KEYS.ship) : SHIP_ORDER[0];
  var best = +(store(KEYS.best) || 0);

  var mode = 'title';      // title | playing | paused | over
  var run = null;
  var keys = {};
  var pointer = { down: false, id: null, ox: 0, oy: 0, x: 0, y: 0, touch: false };
  var autoFire = false;
  var scale = 1, dpr = 1;

  // Effects that live outside the rules.
  var particles = [], popups = [], blasts = [], plasmas = [], nukeFx = null, nukeNow = null;
  var banner = null, shake = 0, rockShapes = new Map(), rockFlash = new Map(), rayFlashAt = -1e9;
  var stars = [[90, 18, 0.8, 0.45], [45, 42, 1.2, 0.65], [18, 90, 1.7, 0.9]].map(function (l) {
    var list = [];
    for (var i = 0; i < l[0]; i++) list.push({ x: Math.random() * W, y: Math.random() * H, tw: Math.random() * TAU });
    return { speed: l[1], size: l[2], alpha: l[3], list: list };
  });
  var skyCam = { x: 0, y: 0 };

  // ── Layout ──────────────────────────────────────────────────────────
  function resize() {
    var stage = canvas.parentElement;
    var availW = stage.clientWidth || W;
    var availH = Math.max(420, window.innerHeight - 24);
    scale = Math.min(availW / W, availH / H);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = Math.round(W * scale) + 'px';
    canvas.style.height = Math.round(H * scale) + 'px';
    canvas.width = Math.round(W * scale * dpr);
    canvas.height = Math.round(H * scale * dpr);
    stage.style.height = Math.round(H * scale) + 'px';
  }
  window.addEventListener('resize', resize);

  // ── Ship picker ─────────────────────────────────────────────────────
  var pickCanvases = [];
  SHIP_ORDER.forEach(function (id) {
    var d = shipDesign(id), p = POWERS[id];
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'sf-ship';
    b.setAttribute('role', 'radio');
    b.dataset.ship = id;
    b.innerHTML = '<canvas width="128" height="128"></canvas><span class="sf-ship-name">' + d.name + '</span>' +
      '<span class="sf-ship-power" style="color:' + p.color + '">' + p.name + '</span>';
    b.addEventListener('click', function () { selectShip(id); });
    shipsEl.appendChild(b);
    pickCanvases.push({ id: id, g: b.querySelector('canvas').getContext('2d') });
  });
  function selectShip(id) {
    shipId = id;
    if (!lab) store(KEYS.ship, id);
    shipsEl.querySelectorAll('.sf-ship').forEach(function (b) {
      var on = b.dataset.ship === id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    var p = POWERS[id];
    powerNote.innerHTML = '<b style="color:' + p.color + '">' + p.name + ':</b> ' + p.blurb + '<br><span>Charges on ' +
      p.charge.charAt(0).toLowerCase() + p.charge.slice(1) + '</span>';
  }
  function drawPickers(t) {
    pickCanvases.forEach(function (c) {
      var g = c.g;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, 128, 128);
      g.translate(64, 70);
      g.rotate(-Math.PI / 2);
      g.scale(2.4, 2.4);
      paintPlayerShip(g, c.id, { thrusting: c.id === shipId, rapidFire: 0, missiles: 2 }, { t: t, rm: reducedMotion });
    });
  }
  selectShip(shipId);

  function showScreen(screen) {
    overlay.dataset.screen = screen;
    overlay.hidden = !screen;
    if (screen === 'title') {
      logoEl.textContent = 'SHARDFALL';
      tagEl.textContent = 'Fly up through the falling belt. Break everything in your way.';
      launchBtn.textContent = 'Launch';
    } else if (screen === 'over') {
      logoEl.textContent = 'GAME OVER';
      tagEl.innerHTML = 'Score <b>' + run.score.toLocaleString('en') + '</b> · sector ' + run.sector.n +
        (run.score >= best && run.score > 0 ? ' · <b class="sf-new">new best!</b>' : '');
      launchBtn.textContent = 'Fly again';
    } else if (screen === 'paused') {
      logoEl.textContent = 'PAUSED';
      tagEl.textContent = 'Press Esc, P or the button to carry on.';
      launchBtn.textContent = 'Resume';
    }
    shipsEl.hidden = powerNote.hidden = screen === 'paused';
    if (screen !== 'over') board.hide();
    bestEl.textContent = best > 0 ? 'Best: ' + best.toLocaleString('en') : '';
  }
  launchBtn.addEventListener('click', function () {
    audio.ensure();
    if (mode === 'paused') resume(); else startRun();
  });

  // ── Run state ───────────────────────────────────────────────────────
  var nextId = 1;
  function newRun() {
    nextId = 1;
    return {
      score: 0, lives: TUNE.lives.start, nextLife: TUNE.lives.extraEvery,
      ship: { x: W / 2, y: TUNE.ship.startY, vx: 0, vy: 0, alive: true, invulnerable: TUNE.lives.invulnerable,
        shield: false, halo: 0, haloAngle: 0, rapid: 0, cool: 0, bank: 0, ray: null, respawn: 0 },
      nukes: 1, missiles: 2, rays: 0,
      rocks: [], shots: [], aliens: [], bolts: [], mines: [], buoys: [], pickups: [], shards: [], clouds: [],
      flying: [], sentinels: [],
      streak: { count: 0, timer: 0, mult: 1 },
      sector: { n: 1, t: 0, gap: TUNE.sector.firstGap, diamonds: 0, done: false },
      alienTimer: rand(TUNE.aliens.first[0], TUNE.aliens.first[1]),
      buoyTimer: rand(TUNE.buoy.every[0], TUNE.buoy.every[1]),
      pickupTimer: rand(TUNE.pickup.every[0], TUNE.pickup.every[1]),
      mineClock: 0,
      power: { id: shipId, charge: TUNE.power.first, active: 0, chain: 0, ready: false,
        crush: null, phantom: null },
      overTimer: 0,
      time: 0,
      // What the score is made of, for the leaderboard's checks (see leaderboard.js runStats).
      stats: { cleared: 0, rocks: { large: 0, medium: 0, small: 0 }, diamonds: { large: 0, medium: 0, small: 0 },
        aliens: { hunter: 0, scavenger: 0, saboteur: 0 }, mines: 0, buoys: 0 }
    };
  }

  function startRun() {
    audio.ensure();
    run = newRun();
    board.startRun();
    particles = []; popups = []; blasts = []; plasmas = []; nukeFx = null; nukeNow = null;
    rockShapes.clear(); rockFlash.clear();
    mode = 'playing';
    showScreen(null);
    sky.newRun();
    sky.wave(1);
    banner = { text: 'Sector 1', sub: POWERS[shipId].name + ' · ' + Math.round(run.power.charge) + '% charged', t: 0, max: 2 };
    audio.musicStart();
    canvas.focus && canvas.focus();
  }
  function pause() {
    if (mode !== 'playing') return;
    mode = 'paused';
    audio.setThrust(false);
    audio.musicStop(0.3);
    showScreen('paused');
  }
  function resume() {
    if (mode !== 'paused') return;
    mode = 'playing';
    showScreen(null);
    audio.musicStart();
  }
  function gameOver() {
    mode = 'over';
    audio.musicStop(1.2);
    audio.setShield(false);
    if (run.score > best) { best = run.score; if (!lab) store(KEYS.best, best); }
    showScreen('over');
    board.recordRun(run);
  }

  // World clock: Chrono Drive slows it, Phantom Shift stops it.
  function worldScale() {
    var p = run.power;
    if (p.active > 0 && p.id === 'wraith') return POWERS.wraith.scale;
    if (p.active > 0 && p.id === 'corsair') return 0;
    return 1;
  }
  function phased() { return run.power.active > 0 && run.power.id === 'corsair'; }

  // ── Spawning ────────────────────────────────────────────────────────
  function speedScale() { return Math.min(TUNE.sector.speedCap, 1 + TUNE.sector.speedStep * (run.sector.n - 1)); }
  function pickMaterial() {
    var w = {}, m = TUNE.rocks.materials;
    for (var k in m) if (run.sector.n >= m[k].from) w[k] = m[k].weight;
    return pick(w);
  }
  function addRock(size, material, x, y, vx, vy) {
    var sz = TUNE.rocks.sizes[size], mat = TUNE.rocks.materials[material];
    var r = { id: nextId++, size: size, material: material, x: x, y: y, vx: vx, vy: vy, radius: sz.radius,
      rot: Math.random() * TAU, spin: (Math.random() < 0.5 ? -1 : 1) * sz.spin * rand(0.5, 1),
      seed: Math.floor(Math.random() * 1e9), hp: mat.hits, maxHp: mat.hits, px: 0, py: 0, dead: false, pass: null };
    run.rocks.push(r);
    return r;
  }
  function spawnLarge(material) {
    var sz = TUNE.rocks.sizes.large, k = speedScale();
    var x = rand(sz.radius, W - sz.radius);
    addRock('large', material || pickMaterial(), x, -sz.radius - 10, rand(-30, 30), rand(sz.vMin, sz.vMax) * k);
  }
  function spawnSmallGroup() {
    var size = Math.random() < 0.6 ? 'medium' : 'small', sz = TUNE.rocks.sizes[size], k = speedScale();
    var n = size === 'medium' ? 2 : 3, x0 = rand(80, W - 80), mat = pickMaterial(), dir = rand(-40, 40);
    for (var i = 0; i < n; i++) {
      addRock(size, mat, clamp(x0 + (i - (n - 1) / 2) * sz.radius * 2.6, sz.radius, W - sz.radius),
        -sz.radius - 10 - i * 30, dir + rand(-10, 10), rand(sz.vMin, sz.vMax) * k);
    }
  }

  function updateSector(dt) {
    var s = run.sector, cfg = TUNE.sector;
    s.t += dt;
    if (s.t < cfg.length) {
      s.gap -= dt;
      if (s.gap <= 0) {
        var gapBase = Math.max(cfg.gapMin, cfg.gapStart - cfg.gapStep * (s.n - 1));
        var force = s.diamonds === 0 && s.t > cfg.length * 0.45;
        if (Math.random() < 0.28 && !force) spawnSmallGroup();
        else {
          var mat = force ? 'diamond' : pickMaterial();
          if (mat === 'diamond') s.diamonds++;
          spawnLarge(mat);
        }
        s.gap = gapBase * rand(0.7, 1.3);
      }
    } else if (!s.done) {
      var onScreen = run.rocks.some(function (r) { return r.y < H + r.radius; });
      if (!onScreen || s.t > cfg.length + cfg.clearWait) {
        s.done = true;
        run.stats.cleared++;
        var bonus = cfg.bonus * s.n;
        addScore(bonus);
        banner = { text: 'Sector ' + s.n + ' clear', sub: '+' + bonus.toLocaleString('en') + ' bonus', t: 0, max: 2 };
        audio.waveClear();
        s.next = 2.2;
      }
    } else {
      s.next -= dt;
      if (s.next <= 0) {
        run.sector = { n: s.n + 1, t: 0, gap: cfg.firstGap, diamonds: 0, done: false };
        sky.wave(s.n + 1);
        banner = { text: 'Sector ' + (s.n + 1), sub: run.sector.n >= 3 ? 'Saboteurs about' : run.sector.n >= 2 ? 'Aliens ahead' : '', t: 0, max: 1.8 };
      }
    }
  }

  function updateSpawns(dt) {
    run.buoyTimer -= dt;
    if (run.buoyTimer <= 0) {
      run.buoyTimer = rand(TUNE.buoy.every[0], TUNE.buoy.every[1]);
      run.buoys.push({ id: nextId++, kind: pick(TUNE.buoy.kinds), x: rand(60, W - 60), y: -24, timer: TUNE.buoy.life,
        tick: 0, pulled: null });
      audio.buoyDrop();
    }
    run.pickupTimer -= dt;
    if (run.pickupTimer <= 0) {
      run.pickupTimer = rand(TUNE.pickup.every[0], TUNE.pickup.every[1]);
      var kind = run.ship.shield ? 'halo' : run.ship.halo ? 'shield' : Math.random() < 0.5 ? 'shield' : 'halo';
      run.pickups.push({ id: nextId++, kind: kind, x: rand(50, W - 50), y: -20 });
    }
    if (run.sector.n >= TUNE.aliens.from && !run.aliens.length) {
      run.alienTimer -= dt;
      if (run.alienTimer <= 0) {
        run.alienTimer = rand(TUNE.aliens.every[0], TUNE.aliens.every[1]);
        spawnAlien();
      }
    }
  }

  function spawnAlien(only) {
    var types = { hunter: 1 };
    if (run.buoys.length) types.scavenger = 1.6;
    if (run.sector.n >= 3) types.saboteur = 0.9;
    var type = only || pick(types);
    var a = { id: nextId++, type: type, age: 0, heading: Math.PI / 2, hp: TUNE[type].hp, mode: 'enter', charge: 0,
      chargeTotal: TUNE.hunter.aim, load: 0, cargo: null, timer: 0, hitRadius: TUNE[type].radius, x: 0, y: 0, vx: 0, vy: 0,
      flash: 0, dead: false };
    if (type === 'saboteur') {
      var fromLeft = Math.random() < 0.5;
      a.x = fromLeft ? -30 : W + 30; a.y = rand(110, 330);
      a.vx = (fromLeft ? 1 : -1) * TUNE.saboteur.speed; a.vy = 0; a.heading = fromLeft ? 0 : Math.PI;
      a.travel = 0; a.planted = 0; a.mode = 'cross';
    } else {
      a.x = rand(80, W - 80); a.y = -30; a.vy = 140; a.holdY = rand(120, 260);
      if (type === 'hunter') audio.hunterAlert();
    }
    run.aliens.push(a);
    audio.setAlien(true);
  }

  // ── Score, streak and power charge ─────────────────────────────────
  function addScore(points) {
    run.score += Math.round(points);
    while (run.score >= run.nextLife) {
      run.nextLife += TUNE.lives.extraEvery;
      run.lives++;
      audio.lifeUp();
      popups.push({ x: run.ship.x, y: run.ship.y - 50, t: 0, text: 'EXTRA LIFE', hot: true, big: true, color: COLORS.alienCore });
    }
  }
  function bumpStreak() {
    var s = run.streak, c = TUNE.streak;
    s.count = s.timer > 0 ? s.count + 1 : 1;
    s.timer = c.window;
    s.mult = Math.min(c.max, 1 + Math.floor(s.count / c.per) * c.step);
    return s.mult;
  }
  function addCharge(amount, reason, x, y) {
    var p = run.power, s = run.ship;
    if (p.active > 0 || !s.alive || p.charge >= TUNE.power.full) return;
    p.charge = Math.min(TUNE.power.full, p.charge + amount);
    if (reason && GAIN_WORDS[reason]) {
      popups.push({ x: x != null ? x : s.x, y: (y != null ? y : s.y) - 30, t: 0, text: GAIN_WORDS[reason] + ' +' + amount + '%',
        hot: true, color: POWERS[p.id].color });
    }
    if (p.charge >= TUNE.power.full && !p.ready) {
      p.ready = true;
      audio.powerReady(POWERS[p.id].voice);
      popups.push({ x: s.x, y: s.y - 46, t: 0, text: POWERS[p.id].name.toUpperCase() + ' READY', hot: true, big: true,
        color: POWERS[p.id].color });
    }
  }
  function shipSpeedShare() {
    var s = run.ship;
    return Math.hypot(s.vx, s.vy) / TUNE.ship.speed;
  }

  // ── Destroying things ──────────────────────────────────────────────
  // A hit on a rock: chips a tough one, otherwise breaks it. source: shot,
  // rapid, sentinel, missile, ray, nuke, blast, halo, shield, crush, phantom,
  // ship. Returns true if the rock broke.
  function hitRock(r, source, opts) {
    if (r.dead) return false;
    r.hp--;
    if (r.hp > 0) {
      rockFlash.set(r.id, FX.chipFlash);
      sparks(r.x, r.y, FX.chipSparks, (MATERIALS[r.material] || MATERIALS.stone).spark, 140);
      audio.chip(r.material, pan(r.x));
      return false;
    }
    destroyRock(r, source, opts);
    return true;
  }
  function destroyRock(r, source, opts) {
    opts = opts || {};
    r.dead = true;
    var sz = TUNE.rocks.sizes[r.size], mat = TUNE.rocks.materials[r.material];
    var mult = bumpStreak();
    var pts = Math.round(sz.points * mat.pts * mult);
    addScore(pts);
    (r.material === 'diamond' ? run.stats.diamonds : run.stats.rocks)[r.size]++;
    popups.push({ x: r.x, y: r.y, t: 0, text: String(Math.round(pts)) + (mult > 1 ? ' ×' + mult : '') });
    var look = MATERIALS[r.material] || MATERIALS.stone;
    debris(r.x, r.y, FX.debris[r.size], [look.spark, look.seam, '#9aa0ad'], r.size === 'large' ? 150 : 190);
    if (r.size === 'large') smoke(r.x, r.y, 5);
    audio.impact(r.size, r.material, pan(r.x));
    shake = Math.max(shake, r.size === 'large' ? FX.shake.rock : 1);
    if (sz.split && !opts.noSplit) {
      var child = TUNE.rocks.sizes[sz.split];
      for (var i = 0; i < 2; i++) {
        var side = i === 0 ? -1 : 1;
        var c = addRock(sz.split, r.material, r.x + side * child.radius * 0.6, r.y,
          r.vx * 0.5 + side * rand(50, 95), Math.max(40, r.vy * 0.75 + rand(-20, 25)));
        if (opts.push) { c.px = opts.push[0] * 0.6 + side * 40; c.py = opts.push[1] * 0.6; }
        if (opts.spare) c.spared = true;
      }
    }
    if (Math.random() < TUNE.shards.chance[r.size]) {
      run.shards.push({ id: nextId++, x: r.x, y: r.y, vx: rand(-40, 40), vy: rand(-40, 10), life: TUNE.shards.life });
    }
    if (r.material === 'uranium') {
      run.clouds.push({ id: nextId++, x: r.x, y: r.y, r: TUNE.cloud.radius * (r.size === 'large' ? 1.2 : r.size === 'medium' ? 0.9 : 0.65),
        life: TUNE.cloud.life, max: TUNE.cloud.life, seed: Math.random() * 100 });
    }
    chargeOnKill(r, source);
  }
  function chargeOnKill(r, source) {
    var p = run.power, s = run.ship, d;
    if (!s.alive || p.active > 0) return;
    if (p.id === 'talon' && (source === 'shot') ) {
      d = dist(s.x, s.y, r.x, r.y) - r.radius * TUNE.rocks.hitScale;
      if (d >= POWERS.talon.longReach) addCharge(POWERS.talon.longKill, 'longKill', r.x, r.y + 26);
    } else if (p.id === 'wraith') {
      if (shipSpeedShare() >= POWERS.wraith.killSpeed) addCharge(POWERS.wraith.fastKill, 'fastKill', r.x, r.y + 26);
    } else if (p.id === 'mantis') {
      var c = POWERS.mantis;
      if (source === 'halo') { addCharge(c.haloKill, 'haloKill', r.x, r.y + 26); return; }
      if (source === 'ship' || source === 'shield') return;
      d = dist(s.x, s.y, r.x, r.y) - r.radius;
      if (d <= c.closeReach) addCharge(c.closeKill, 'closeKill', r.x, r.y + 26);
      else if (d <= c.nearReach) addCharge(c.nearKill, 'nearKill', r.x, r.y + 26);
    }
  }

  function hitAlien(a, source) {
    if (a.dead) return;
    a.hp--;
    a.flash = 0.12;
    if (a.hp > 0 && source !== 'nuke' && source !== 'ray' && source !== 'phantom') {
      sparks(a.x, a.y, 8, alienLook(a.type).light, 160);
      audio.chip('iron', pan(a.x));
      return;
    }
    a.dead = true;
    var look = alienLook(a.type);
    debris(a.x, a.y, FX.debris.alien, [look.body, look.light, look.core], 200);
    smoke(a.x, a.y, 4);
    audio.alienDestroyed();
    shake = Math.max(shake, 5);
    var pts = TUNE.aliens.points[a.type] * bumpStreak();
    addScore(pts);
    run.stats.aliens[a.type]++;
    popups.push({ x: a.x, y: a.y, t: 0, text: String(Math.round(pts)), hot: true });
    if (a.cargo) {
      // Dropped back: shot-proof for a moment, so held fire doesn't set it off at once.
      run.buoys.push({ id: nextId++, kind: a.cargo, x: a.x, y: a.y, timer: 8, tick: 0, pulled: null, safe: 1.2 });
      a.cargo = null;
    }
    if (source === 'shot' && run.power.id === 'talon') addCharge(POWERS.talon.alienKill, 'alienKill', a.x, a.y + 26);
  }
  function endMine(m, reason) {
    if (m.dead) return;
    m.dead = true;
    var big = reason === 'ship' || reason === 'shield';
    blasts.push({ fx: createBlastFire(m.x, m.y), x: m.x, y: m.y, radius: big ? 60 : 24, grow: big ? 0.3 : 0.16 });
    sparks(m.x, m.y, big ? 24 : 12, '#ff6946', 220);
    debris(m.x, m.y, 8, ['#54434a', '#a27e76', '#ff6946'], 160);
    if (big) { audio.mineBlast(); shake = Math.max(shake, 9); } else audio.minePop();
    if (reason !== 'ship' && reason !== 'shield' && reason !== 'halo') { addScore(50); run.stats.mines++; }
  }
  function popBolt(b) {
    b.dead = true;
    sparks(b.x, b.y, 6, '#ff5a66', 120);
    audio.boltPop();
  }

  // A buoy goes up: a fireball that breaks rocks and hurts the ship nearby.
  function explodeBuoy(b) {
    if (b.dead) return;
    b.dead = true;
    var R = TUNE.buoy.blastRadius;
    blasts.push({ fx: createBlastFire(b.x, b.y), x: b.x, y: b.y, radius: R, grow: 0.25 });
    audio.blast();
    shake = Math.max(shake, 6);
    run.rocks.slice().forEach(function (r) { if (!r.dead && dist(r.x, r.y, b.x, b.y) < R + r.radius * 0.6) hitRock(r, 'blast'); });
    run.aliens.forEach(function (a) { if (!a.dead && dist(a.x, a.y, b.x, b.y) < R + a.hitRadius) hitAlien(a, 'blast'); });
    run.mines.forEach(function (m) { if (!m.dead && dist(m.x, m.y, b.x, b.y) < R + 8) endMine(m, 'blast'); });
    var s = run.ship;
    if (s.alive && dist(s.x, s.y, b.x, b.y) < R + TUNE.ship.hitRadius) hurtShip('blast', null);
  }

  // ── The ship ───────────────────────────────────────────────────────
  // Something reached the ship. Returns true if the ship absorbed it (the
  // other object should then break).
  function hurtShip(what, obj) {
    var s = run.ship;
    if (!s.alive || s.invulnerable > 0 || phased()) return false;
    if (s.shield) {
      s.shield = false;
      s.invulnerable = 0.6;
      audio.shieldDrop();
      audio.setShield(false);
      sparks(s.x, s.y, FX.debris.shield, COLORS.shield, 220);
      if (run.power.id === 'mantis') addCharge(POWERS.mantis.shieldAbsorb, 'shieldAbsorb', s.x, s.y - 10);
      return true;
    }
    killShip();
    return true;
  }
  function killShip() {
    var s = run.ship, d = shipDesign(shipId);
    s.alive = false;
    s.respawn = TUNE.lives.respawn;
    s.ray = null;
    s.rapid = 0;
    s.halo = 0;
    audio.rayStop();
    audio.setThrust(false);
    debris(s.x, s.y, FX.debris.ship, [COLORS.copperLight, d.exhaust, '#ffffff', COLORS.copper], 240);
    smoke(s.x, s.y, 8);
    blasts.push({ fx: createBlastFire(s.x, s.y), x: s.x, y: s.y, radius: 50, grow: 0.3 });
    audio.shipDestroyed();
    shake = Math.max(shake, FX.shake.ship);
    run.lives--;
    var p = run.power;
    if (p.active > 0 && p.id !== 'talon') endPower(false);
    run.streak.timer = 0;
    run.streak.mult = 1;
  }
  function respawn() {
    var s = run.ship;
    if (run.lives <= 0) return;
    s.alive = true;
    s.x = W / 2; s.y = TUNE.ship.startY; s.vx = s.vy = 0;
    s.invulnerable = TUNE.lives.invulnerable;
    audio.respawn();
  }

  function readInput() {
    var ix = 0, iy = 0;
    if (keys.ArrowLeft || keys.KeyA) ix -= 1;
    if (keys.ArrowRight || keys.KeyD) ix += 1;
    if (keys.ArrowUp || keys.KeyW) iy -= 1;
    if (keys.ArrowDown || keys.KeyS) iy += 1;
    return { ix: ix, iy: iy, fire: !!keys.Space || pointer.down || autoFire };
  }

  function updateShip(dt) {
    var s = run.ship, cfg = TUNE.ship;
    if (!s.alive) {
      if (run.lives > 0) { s.respawn -= dt; if (s.respawn <= 0) respawn(); }
      return;
    }
    var inp = readInput(), tvx, tvy;
    if (pointer.down) {
      // Follow the finger (or mouse), kept at its offset from the ship.
      var tx = clamp(pointer.x + pointer.ox, cfg.side, W - cfg.side), ty = clamp(pointer.y + pointer.oy, cfg.top, cfg.bottom);
      var dx = tx - s.x, dy = ty - s.y, d = Math.hypot(dx, dy);
      var sp = Math.min(cfg.speed * 1.4, d * 12);
      tvx = d > 0.5 ? dx / d * sp : 0; tvy = d > 0.5 ? dy / d * sp : 0;
    } else {
      var n = Math.hypot(inp.ix, inp.iy) || 1;
      tvx = inp.ix / n * cfg.speed; tvy = inp.iy / n * cfg.speed;
    }
    var k = Math.min(1, cfg.accel * dt / Math.max(1, Math.hypot(tvx - s.vx, tvy - s.vy)));
    s.vx += (tvx - s.vx) * k; s.vy += (tvy - s.vy) * k;
    s.x = clamp(s.x + s.vx * dt, cfg.side, W - cfg.side);
    s.y = clamp(s.y + s.vy * dt, cfg.top, cfg.bottom);
    s.bank += (clamp(s.vx / cfg.speed, -1, 1) - s.bank) * Math.min(1, dt * 8);
    s.invulnerable = Math.max(0, s.invulnerable - dt);
    s.rapid = Math.max(0, s.rapid - dt);
    if (s.rapid === 0 && s.wasRapid) { s.wasRapid = false; audio.rapidDown(); }
    s.haloAngle += TUNE.halo.spin * dt;
    s.cool -= dt;
    if (inp.fire && !phased() && !(s.ray && s.ray.phase === 'fire')) {
      while (s.cool <= 0) {
        fireGun();
        s.cool += 1 / (s.rapid > 0 ? TUNE.gun.rapidRate : TUNE.gun.rate);
      }
    }
    if (s.cool < 0) s.cool = 0;
    // Exhaust.
    if (!reducedMotion || Math.random() < FX.reducedParticleScale) {
      var des = shipDesign(shipId);
      des.engines.forEach(function (e) {
        if (Math.random() > dt * FX.exhaustRate) return;
        var ex = s.x + e[1] * SHIP_SCALE, ey = s.y - e[0] * SHIP_SCALE;
        particles.push({ x: ex, y: ey, vx: rand(-15, 15), vy: rand(140, 220), life: 0.28, max: 0.28, size: 2.4,
          color: des.exhaust, exhaust: true });
      });
    }
  }

  function fireGun() {
    var s = run.ship, g = TUNE.gun, rapid = s.rapid > 0;
    if (rapid) {
      for (var i = -1; i <= 1; i++) {
        var a = -Math.PI / 2 + i * g.rapidSpread;
        run.shots.push({ x: s.x + i * 5, y: s.y - 20, vx: Math.cos(a) * g.speed, vy: Math.sin(a) * g.speed, life: g.life, rapid: true, seed: Math.random() * 1000 });
      }
      audio.rapidShot();
    } else {
      run.shots.push({ x: s.x, y: s.y - 22, vx: 0, vy: -g.speed, life: g.life, rapid: false });
      audio.shot();
    }
  }

  // ── Weapons from buoys ─────────────────────────────────────────────
  function useNuke() {
    var s = run.ship;
    if (mode !== 'playing' || !s.alive || run.nukes <= 0 || nukeFx || phased()) return;
    run.nukes--;
    nukeFx = createNuke(s.x, s.y, W, H);
    nukeFx.hit = new Set();
    audio.nuke();
    shake = Math.max(shake, 14);
  }
  function useMissiles() {
    var s = run.ship;
    if (mode !== 'playing' || !s.alive || run.missiles <= 0 || phased()) return;
    var targets = allTargets().sort(function (a, b) { return dist(s.x, s.y, a.x, a.y) - dist(s.x, s.y, b.x, b.y); });
    var n = Math.min(2, run.missiles);
    for (var i = 0; i < n; i++) {
      var side = i === 0 ? -1 : 1, t = targets[i] || targets[0] || null;
      run.flying.push({ x: s.x + side * 10, y: s.y + 2, angle: -Math.PI / 2 + side * 0.5, speed: TUNE.missiles.speed0,
        target: t ? t.ref : null, life: TUNE.missiles.life, trail: 0 });
    }
    run.missiles -= n;
    audio.missileHiss();
    setTimeout(function () { audio.missileBoost(); }, 120);
  }
  function useRay() {
    var s = run.ship;
    if (mode !== 'playing' || !s.alive || run.rays <= 0 || s.ray || phased()) return;
    run.rays--;
    s.ray = { phase: 'charge', t: 0 };
    audio.rayCharge(TUNE.ray.charge, 0);
  }

  function allTargets() {
    var list = [];
    run.rocks.forEach(function (r) { if (!r.dead && r.y > -r.radius) list.push({ kind: 'rock', ref: r, x: r.x, y: r.y, r: r.radius }); });
    run.aliens.forEach(function (a) { if (!a.dead && a.y > -10) list.push({ kind: 'alien', ref: a, x: a.x, y: a.y, r: a.hitRadius }); });
    run.mines.forEach(function (m) { if (!m.dead) list.push({ kind: 'mine', ref: m, x: m.x, y: m.y, r: TUNE.mines.hit }); });
    return list;
  }
  function hitTarget(t, source, opts) {
    if (run.rocks.indexOf(t) >= 0) return hitRock(t, source, opts);
    if (run.aliens.indexOf(t) >= 0) { hitAlien(t, source); return true; }
    if (run.mines.indexOf(t) >= 0) { endMine(t, source); return true; }
    return false;
  }

  function updateMissiles(dt) {
    var c = TUNE.missiles;
    for (var i = run.flying.length - 1; i >= 0; i--) {
      var m = run.flying[i];
      m.life -= dt;
      if (m.target && m.target.dead) m.target = null;
      if (!m.target) {
        var best = null, bd = 1e9;
        allTargets().forEach(function (t) { var d = dist(m.x, m.y, t.x, t.y); if (d < bd) { bd = d; best = t.ref; } });
        m.target = best;
      }
      if (m.target) {
        var want = Math.atan2(m.target.y - m.y, m.target.x - m.x);
        var turn = c.turn * (dist(m.x, m.y, m.target.x, m.target.y) < 160 ? 2 : 1) * dt;
        m.angle += clamp(angleDiff(m.angle, want), -turn, turn);
      }
      m.speed = Math.min(c.speed, m.speed + c.accel * dt);
      m.x += Math.cos(m.angle) * m.speed * dt;
      m.y += Math.sin(m.angle) * m.speed * dt;
      m.trail -= dt;
      if (m.trail <= 0 && particles.length < FX.maxParticles) {
        m.trail = 0.02;
        particles.push({ x: m.x - Math.cos(m.angle) * 10, y: m.y - Math.sin(m.angle) * 10, vx: rand(-10, 10), vy: rand(-10, 10),
          life: 0.5, max: 0.5, size: 5, color: COLORS.smoke, smoke: true });
      }
      var hit = null;
      if (m.target) {
        var tr = m.target.radius || m.target.hitRadius || TUNE.mines.hit;
        if (dist(m.x, m.y, m.target.x, m.target.y) < tr + c.hit) hit = m.target;
      }
      if (hit || m.life <= 0 || m.x < -60 || m.x > W + 60 || m.y < -80 || m.y > H + 60) {
        if (hit) {
          if (run.rocks.indexOf(hit) >= 0) { if (!hit.dead) destroyRock(hit, 'missile'); } else hitTarget(hit, 'missile');
          blasts.push({ fx: createBlastFire(m.x, m.y), x: m.x, y: m.y, radius: 22, grow: 0.15 });
          audio.blast();
        } else if (m.life <= 0) audio.missileFizzle();
        run.flying.splice(i, 1);
      }
    }
  }

  function updateRay(dt) {
    var s = run.ship, ray = s.ray, c = TUNE.ray;
    if (!ray || !s.alive) return;
    ray.t += dt;
    if (ray.phase === 'charge') {
      if (ray.t >= c.charge) {
        ray.phase = 'fire'; ray.t = 0;
        audio.rayFire(c.fire, true);
        rayFlashAt = performance.now();
      }
      return;
    }
    if (ray.t >= c.fire) { s.ray = null; audio.rayStop(); return; }
    var x = s.x, yTop = 0, yBot = s.y - 18;
    run.rocks.slice().forEach(function (r) {
      if (!r.dead && r.y < yBot + r.radius && r.y > yTop - r.radius && Math.abs(r.x - x) < r.radius * 0.8 + c.halfWidth) {
        destroyRock(r, 'ray', { noSplit: true });
        audio.rayHit();
      }
    });
    run.aliens.forEach(function (a) { if (!a.dead && a.y < yBot && Math.abs(a.x - x) < a.hitRadius + c.halfWidth) hitAlien(a, 'ray'); });
    run.mines.forEach(function (m) { if (!m.dead && m.y < yBot && Math.abs(m.x - x) < 8 + c.halfWidth) endMine(m, 'ray'); });
    run.bolts.forEach(function (b) { if (!b.dead && b.y < yBot && Math.abs(b.x - x) < 5 + c.halfWidth) popBolt(b); });
  }

  function updateNuke(dt) {
    if (!nukeFx) return;
    nukeFx.t += dt;
    nukeNow = nukeState(nukeFx, reducedMotion);
    var R = nukeNow.ring ? nukeNow.ring.R : nukeFx.t < 1 ? 0 : 1e9;
    if (nukeNow.ring || nukeFx.t < 2.2) {
      var x = nukeFx.x, y = nukeFx.y;
      run.rocks.slice().forEach(function (r) {
        if (!r.dead && r.y > -r.radius && dist(r.x, r.y, x, y) < R + r.radius) destroyRock(r, 'nuke', { noSplit: true });
      });
      run.aliens.forEach(function (a) { if (!a.dead && a.y > -10 && dist(a.x, a.y, x, y) < R + a.hitRadius) hitAlien(a, 'nuke'); });
      run.mines.forEach(function (m) { if (!m.dead && dist(m.x, m.y, x, y) < R) endMine(m, 'nuke'); });
      run.bolts.forEach(function (b) { if (!b.dead && dist(b.x, b.y, x, y) < R) popBolt(b); });
    }
    if (nukeFx.t >= 2.2) { nukeFx = null; nukeNow = null; }
  }

  // ── Super powers ───────────────────────────────────────────────────
  function activatePower() {
    var p = run.power, s = run.ship, def = POWERS[p.id];
    if (mode !== 'playing' || !s.alive || p.active > 0 || p.charge < TUNE.power.full) return;
    p.charge = 0; p.ready = false; p.chain = 0;
    p.active = def.duration;
    if (p.id === 'talon') {
      run.sentinels = [-1, 1].map(function (side) {
        return { side: side, x: clamp(s.x + side * def.spread, 30, W - 30), y: clamp(s.y - 20, 80, H - 60),
          fromX: s.x, fromY: s.y, t: 0, ammo: def.shots, cool: def.deploy + (side > 0 ? def.interval / 2 : 0),
          aim: -Math.PI / 2, barrel: 1, recoil: 0, flash: 0, target: null, off: -1 };
      });
      audio.sentinelDeploy([-1, 1], def.deploy);
    } else if (p.id === 'wraith') {
      audio.chronoStart(def.duration);
      audio.setAlienHush(true);
    } else if (p.id === 'mantis') {
      var caught = allTargets().filter(function (t) { return dist(s.x, s.y, t.x, t.y) - t.r <= def.reach; })
        .sort(function (a, b) { return dist(s.x, s.y, a.x, a.y) - dist(s.x, s.y, b.x, b.y); })
        .slice(0, def.maxTargets);
      p.crush = { t: 0, core: 0, held: caught.map(function (t, i) {
        var ang = Math.atan2(t.y - s.y, t.x - s.x);
        return { ref: t.ref, x0: t.x, y0: t.y, ang: ang, ring: 28 + 10 + t.r };
      }) };
      audio.crushStart(def.duration, caught.length);
    } else if (p.id === 'corsair') {
      var list = allTargets().filter(function (t) { return t.y > 0 && t.y < H; })
        .sort(function (a, b) { return dist(s.x, s.y, a.x, a.y) - dist(s.x, s.y, b.x, b.y); })
        .slice(0, def.maxTargets);
      // Route: nearest first, then on round clockwise.
      var route = [], cx = s.x, cy = s.y;
      list.sort(function (a, b) {
        return Math.atan2(a.y - s.y, a.x - s.x) - Math.atan2(b.y - s.y, b.x - s.x);
      });
      if (list.length) {
        var first = 0, fd = 1e9;
        list.forEach(function (t, i) { var d = dist(s.x, s.y, t.x, t.y); if (d < fd) { fd = d; first = i; } });
        route = list.slice(first).concat(list.slice(0, first));
      }
      var legs = [], len = 0;
      route.forEach(function (t) { var d = dist(cx, cy, t.x, t.y); legs.push({ x0: cx, y0: cy, x1: t.x, y1: t.y, d: d, t: t }); len += d; cx = t.x; cy = t.y; });
      var back = dist(cx, cy, s.x, s.y); legs.push({ x0: cx, y0: cy, x1: s.x, y1: s.y, d: back, t: null, back: true }); len += back;
      p.phantom = { t: 0, legs: legs, len: Math.max(1, len), marked: [], trail: [], ax: s.x, ay: s.y };
      audio.phantomStart(def.duration);
    }
    popups.push({ x: s.x, y: s.y - 50, t: 0, text: def.name.toUpperCase(), hot: true, big: true, color: def.color });
  }

  function endPower(normal) {
    var p = run.power;
    if (p.id === 'wraith') { audio.chronoEnd(normal); audio.setAlienHush(false); }
    if (p.id === 'mantis') {
      if (normal) releaseCrush(); else audio.crushEnd(false);
      p.crush = null;
    }
    if (p.id === 'corsair') {
      if (normal) releasePhantom(); else audio.phantomStop();
      p.phantom = null;
      if (normal) run.ship.invulnerable = Math.max(run.ship.invulnerable, POWERS.corsair.exitGrace);
    }
    if (p.id === 'talon') run.sentinels.forEach(function (o) { if (o.off < 0) { o.off = 0; audio.sentinelDown(pan(o.x)); } });
    p.active = 0;
  }

  function updatePower(dt) {
    var p = run.power, s = run.ship, def = POWERS[p.id];
    if (p.active > 0) {
      p.active = Math.max(0, p.active - dt);
      if (p.id === 'mantis' && p.crush) updateCrush(dt);
      if (p.id === 'corsair' && p.phantom) updatePhantom(dt);
      if (p.active === 0) endPower(true);
    } else if (s.alive) {
      addCharge(def.passive * dt);
      if (p.id === 'wraith') chargeWraith(dt);
      if (p.id === 'mantis') {
        var near = 0;
        run.rocks.forEach(function (r) { if (!r.dead && dist(s.x, s.y, r.x, r.y) - r.radius <= def.crowdReach) near++; });
        if (near >= def.crowdCount) addCharge(def.crowdRate * dt);
      }
    }
    updateSentinels(dt);
  }

  // Wraith: fast flight and near misses (a pass scores once the gap opens).
  function chargeWraith(dt) {
    var s = run.ship, c = POWERS.wraith, share = shipSpeedShare();
    if (share > c.fastShare) addCharge(c.fastRate * dt);
    if (s.invulnerable > 0) return;
    function track(o, r) {
      var gap = dist(s.x, s.y, o.x, o.y) - r - TUNE.ship.hitRadius;
      if (gap < c.nearGap && share >= c.nearSpeed) o.pass = o.pass == null ? gap : Math.min(o.pass, gap);
      else if (o.pass != null && gap > c.clearGap) {
        var close = o.pass < c.closeGap;
        addCharge(close ? c.closeMiss : c.nearMiss, close ? 'closeMiss' : 'nearMiss', s.x, s.y);
        o.pass = null;
      }
    }
    run.rocks.forEach(function (r) { if (!r.dead) track(r, r.radius * TUNE.rocks.hitScale); });
    run.bolts.forEach(function (b) { if (!b.dead) track(b, TUNE.bolts.radius); });
  }

  function updateSentinels(dt) {
    var def = POWERS.talon;
    for (var i = run.sentinels.length - 1; i >= 0; i--) {
      var o = run.sentinels[i];
      o.t += dt;
      o.recoil = Math.max(0, o.recoil - dt * 8);
      o.flash = Math.max(0, o.flash - dt * 10);
      if (o.off >= 0) { o.off += dt; if (o.off > 0.5) run.sentinels.splice(i, 1); continue; }
      if (o.t < def.deploy) continue;
      // Nearest target in range, led.
      var best = null, bd = 1e9;
      allTargets().forEach(function (t) {
        if (t.y < 0) return;
        var d = dist(o.x, o.y, t.x, t.y) - t.r;
        if (d < def.range && d < bd) { bd = d; best = t; }
      });
      o.target = best;
      if (best) {
        var tv = best.ref, ws = worldScale(), vx = (tv.vx || 0) * ws, vy = (tv.vy || 0) * ws;
        var tt = dist(o.x, o.y, best.x, best.y) / TUNE.gun.speed;
        tt = dist(o.x, o.y, best.x + vx * tt, best.y + vy * tt) / TUNE.gun.speed;
        var want = Math.atan2(best.y + vy * tt - o.y, best.x + vx * tt - o.x);
        var d2 = angleDiff(o.aim, want);
        o.aim += clamp(d2, -def.turn * dt, def.turn * dt);
        o.cool -= dt;
        if (o.cool <= 0 && Math.abs(angleDiff(o.aim, want)) < def.aimTol && o.ammo > 0) {
          o.cool = def.interval;
          o.ammo--;
          o.barrel = -o.barrel;
          o.recoil = 1; o.flash = 1;
          var ca = Math.cos(o.aim), sa = Math.sin(o.aim);
          run.shots.push({ x: o.x + ca * 15 * 1.3 - sa * o.barrel * 3.5, y: o.y + sa * 15 * 1.3 + ca * o.barrel * 3.5,
            vx: ca * TUNE.gun.speed, vy: sa * TUNE.gun.speed, life: TUNE.gun.life, sentinel: true });
          audio.sentinelShot(pan(o.x));
        }
      } else o.cool = Math.max(o.cool - dt, 0);
    }
    if (run.power.id === 'talon' && run.power.active > 0 && run.sentinels.length &&
        run.sentinels.every(function (o) { return o.ammo <= 0; })) {
      endPower(true);
    }
  }

  function updateCrush(dt) {
    var p = run.power, c = p.crush, s = run.ship, def = POWERS.mantis;
    c.t += dt;
    c.core = Math.min(1, c.t / 0.25);
    c.held.forEach(function (h) {
      var o = h.ref;
      if (o.dead) return;
      h.ang += def.swirl * dt;
      var u = Math.min(1, c.t / def.gather), e = 1 - (1 - u) * (1 - u);
      var rx = s.x + Math.cos(h.ang) * h.ring, ry = s.y + Math.sin(h.ang) * h.ring;
      o.x = h.x0 + (rx - h.x0) * e;
      o.y = h.y0 + (ry - h.y0) * e;
    });
  }
  function releaseCrush() {
    var p = run.power, c = p.crush, s = run.ship, def = POWERS.mantis;
    if (!c) return;
    plasmas.push(createPlasma(s.x, s.y, def.reach));
    audio.crushEnd(true);
    shake = Math.max(shake, 12);
    sparks(s.x, s.y, 30, '#c58cff', 260);
    c.held.forEach(function (h) {
      var o = h.ref;
      if (o.dead) return;
      var dx = o.x - s.x, dy = o.y - s.y, d = Math.hypot(dx, dy) || 1;
      var push = [dx / d * def.push, dy / d * def.push];
      sparks(o.x, o.y, 8, '#ff5af0', 160);
      if (run.rocks.indexOf(o) >= 0) {
        if (!hitRock(o, 'crush', { push: push })) { o.px = push[0]; o.py = push[1]; }
      } else hitTarget(o, 'crush');
    });
  }

  function phantomAt(ph, t) {
    var def = POWERS.corsair, span = def.duration - def.depart - def.settle;
    var u = clamp((t - def.depart) / span, 0, 1), d = u * ph.len;
    for (var i = 0; i < ph.legs.length; i++) {
      var L = ph.legs[i];
      if (d <= L.d || i === ph.legs.length - 1) {
        var k = L.d > 0 ? clamp(d / L.d, 0, 1) : 1;
        return { x: L.x0 + (L.x1 - L.x0) * k, y: L.y0 + (L.y1 - L.y0) * k, leg: i, out: t > def.depart && u < 1,
          angle: Math.atan2(L.y1 - L.y0, L.x1 - L.x0) };
      }
      d -= L.d;
    }
    return { x: ph.ax, y: ph.ay, leg: 0, out: false, angle: 0 };
  }
  function updatePhantom(dt) {
    var ph = run.power.phantom;
    ph.t += dt;
    var at = phantomAt(ph, ph.t);
    for (var i = 0; i < at.leg; i++) {
      var L = ph.legs[i];
      if (L.t && !L.done) {
        L.done = true;
        if (!L.t.ref.dead) {
          ph.marked.push(L.t.ref);
          L.t.ref.marked = true;
          audio.phantomMark(ph.marked.length, pan(L.t.ref.x));
          sparks(L.t.ref.x, L.t.ref.y, 10, MINT, 120);
        }
      }
    }
    if (at.out) {
      ph.trail.push({ x: at.x, y: at.y, at: ph.t });
      while (ph.trail.length && ph.t - ph.trail[0].at > 0.4) ph.trail.shift();
    }
    ph.at = at;
  }
  function releasePhantom() {
    var ph = run.power.phantom;
    if (!ph) return;
    var hits = 0;
    ph.marked.forEach(function (o) {
      o.marked = false;
      if (o.dead) return;
      hits++;
      blasts.push({ fx: createBlastFire(o.x, o.y), x: o.x, y: o.y, radius: (o.radius || 16) * 0.8, grow: 0.2, mint: true });
      hitTarget(o, 'phantom', { spare: true });
    });
    audio.phantomBlast(hits);
  }

  // ── The world ──────────────────────────────────────────────────────
  function updateRocks(dt) {
    var decay = Math.exp(-POWERS.mantis.pushDecay * dt);
    for (var i = run.rocks.length - 1; i >= 0; i--) {
      var r = run.rocks[i];
      if (r.dead) { run.rocks.splice(i, 1); rockShapes.delete(r.id); continue; }
      var held = run.power.crush && run.power.crush.held.some(function (h) { return h.ref === r; });
      if (!held) {
        r.x += (r.vx + r.px) * dt;
        r.y += (r.vy + r.py) * dt;
        r.px *= decay; r.py *= decay;
        if (r.x < r.radius && r.vx < 0) r.vx = -r.vx;
        if (r.x > W - r.radius && r.vx > 0) r.vx = -r.vx;
      }
      r.rot += r.spin * dt;
      if (r.y > H + r.radius + 20 || r.y < -400 || r.x < -200 || r.x > W + 200) { run.rocks.splice(i, 1); rockShapes.delete(r.id); }
    }
  }

  function updateAliens(dt) {
    var s = run.ship;
    for (var i = run.aliens.length - 1; i >= 0; i--) {
      var a = run.aliens[i];
      a.age += dt;
      a.flash = Math.max(0, a.flash - dt);
      if (a.dead || a.y > H + 60 || a.y < -120 || a.x < -80 || a.x > W + 80) {
        if (a.mode === 'tractor' && a.pulled) a.pulled.pulled = null;
        run.aliens.splice(i, 1);
        if (!run.aliens.length) { audio.setAlien(false); audio.tractorStop(); }
        continue;
      }
      if (a.type === 'hunter') updateHunter(a, dt);
      else if (a.type === 'scavenger') updateScavenger(a, dt);
      else updateSaboteur(a, dt);
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      if (s.alive && !a.dead && dist(s.x, s.y, a.x, a.y) < a.hitRadius + TUNE.ship.hitRadius) {
        if (hurtShip('alien', a)) hitAlien(a, 'ship');
      }
    }
  }
  function updateHunter(a, dt) {
    var c = TUNE.hunter, s = run.ship;
    if (a.mode === 'enter') {
      a.vy = 140; a.vx = 0;
      if (a.y >= a.holdY) { a.mode = 'hunt'; a.vy = 0; a.vx = (Math.random() < 0.5 ? -1 : 1) * c.speed; a.timer = c.hold; a.charge = 0; a.next = 1; }
    } else if (a.mode === 'hunt') {
      a.timer -= dt;
      if (a.x < 50 && a.vx < 0) a.vx = c.speed;
      if (a.x > W - 50 && a.vx > 0) a.vx = -c.speed;
      a.vy = Math.sin(a.age * 1.3) * 30;
      if (s.alive) a.heading += clamp(angleDiff(a.heading, Math.atan2(s.y - a.y, s.x - a.x)), -4 * dt, 4 * dt);
      if (a.charge > 0) {
        a.charge -= dt;
        if (a.charge <= 0) {
          a.charge = 0;
          if (s.alive) {
            var tt = dist(a.x, a.y, s.x, s.y) / c.bolt;
            var ang = Math.atan2(s.y + s.vy * tt * 0.5 - a.y, s.x + s.vx * tt * 0.5 - a.x);
            run.bolts.push({ x: a.x + Math.cos(ang) * 20, y: a.y + Math.sin(ang) * 20, vx: Math.cos(ang) * c.bolt,
              vy: Math.sin(ang) * c.bolt, life: TUNE.bolts.life, pass: null });
            audio.boltFire();
          }
          a.next = c.every;
        }
      } else {
        a.next -= dt;
        if (a.next <= 0 && s.alive) { a.charge = c.aim; a.chargeTotal = c.aim; audio.hunterCharge(); }
      }
      if (a.timer <= 0) { a.mode = 'leave'; a.charge = 0; }
    } else {
      a.vy = -170; a.vx *= 0.98;
      a.heading += clamp(angleDiff(a.heading, -Math.PI / 2), -3 * dt, 3 * dt);
    }
  }
  function updateScavenger(a, dt) {
    var c = TUNE.scavenger;
    if (a.mode === 'enter' || a.mode === 'seek') {
      a.mode = 'seek';
      var b = null, bd = 1e9;
      run.buoys.forEach(function (o) { if (!o.dead && !o.pulled) { var d = dist(a.x, a.y, o.x, o.y); if (d < bd) { bd = d; b = o; } } });
      if (!b) { a.mode = 'leave'; return; }
      var ang = Math.atan2(b.y - a.y, b.x - a.x);
      a.heading += clamp(angleDiff(a.heading, ang), -5 * dt, 5 * dt);
      a.vx = Math.cos(a.heading) * c.speed; a.vy = Math.sin(a.heading) * c.speed;
      if (bd < c.reach) { a.mode = 'tractor'; a.pulled = b; b.pulled = a; a.timer = c.pull; a.vx = a.vy = 0; audio.tractor(); }
    } else if (a.mode === 'tractor') {
      var o = a.pulled;
      a.timer -= dt;
      a.vx = a.vy = 0;
      if (!o || o.dead) { a.mode = 'seek'; audio.tractorStop(); return; }
      o.x += (a.x - o.x) * Math.min(1, dt * 2.5);
      o.y += (a.y - o.y) * Math.min(1, dt * 2.5);
      if (a.timer <= 0) {
        o.dead = true;
        a.cargo = o.kind;
        a.mode = 'leave';
        audio.tractorStop();
        audio.stolen();
        popups.push({ x: a.x, y: a.y + 30, t: 0, text: 'STOLEN!', hot: true, color: '#ff4838' });
      }
    } else {
      if (a.cargo) a.load = Math.min(1, a.load + dt / 0.6);
      a.heading += clamp(angleDiff(a.heading, -Math.PI / 2), -4 * dt, 4 * dt);
      a.vx = Math.cos(a.heading) * c.flee; a.vy = Math.sin(a.heading) * c.flee;
    }
  }
  function updateSaboteur(a, dt) {
    var c = TUNE.saboteur;
    a.vy = Math.sin(a.age * 1.1) * 25;
    a.travel += Math.abs(a.vx) * dt;
    var due = c.firstDrop + a.planted * c.spacing;
    if (a.planted < c.perPass && a.travel >= due && a.x > 20 && a.x < W - 20) {
      a.planted++;
      // Never closer to a wall than c.edge: the ship stops 24 from each wall
      // and the gun hits about 10 either side, so every mine can be shot.
      var mx = clamp(a.x - Math.cos(a.heading) * 16, c.edge, W - c.edge);
      run.mines.push({ id: nextId++, x: mx, y: a.y, vx: 0, vy: 0, t: 0, awake: false,
        wake: 0, dead: false });
      audio.minePlant();
    }
  }

  function updateBolts(dt) {
    var s = run.ship;
    for (var i = run.bolts.length - 1; i >= 0; i--) {
      var b = run.bolts[i];
      b.life -= dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (!b.dead && s.alive && dist(s.x, s.y, b.x, b.y) < TUNE.bolts.radius + TUNE.ship.hitRadius) {
        if (hurtShip('bolt', b)) popBolt(b);
      }
      if (b.dead || b.life <= 0 || b.y > H + 20 || b.y < -20 || b.x < -20 || b.x > W + 20) run.bolts.splice(i, 1);
    }
  }

  function updateMines(dt, wdt) {
    var c = TUNE.mines, s = run.ship;
    run.mineClock += wdt;
    var anySleep = false, anyAwake = false;
    for (var i = run.mines.length - 1; i >= 0; i--) {
      var m = run.mines[i];
      if (m.dead || m.y > H + 30) { run.mines.splice(i, 1); continue; }
      m.t += wdt;
      if (!m.awake) {
        m.y += c.fall * wdt;
        if (m.y > 0) anySleep = true;
        if (m.t >= c.arm && s.alive && !phased() && dist(s.x, s.y, m.x, m.y) < c.wake) {
          m.awake = true;
          audio.mineWake();
        }
      } else {
        anyAwake = true;
        m.wake = Math.min(1, m.wake + wdt / 0.35);
        if (s.alive) {
          var dx = s.x - m.x, dy = s.y - m.y, d = Math.hypot(dx, dy) || 1;
          m.vx += dx / d * c.pull * wdt; m.vy += dy / d * c.pull * wdt;
          var sp = Math.hypot(m.vx, m.vy);
          if (sp > c.pullSpeed) { m.vx *= c.pullSpeed / sp; m.vy *= c.pullSpeed / sp; }
        } else { m.vx *= Math.exp(-2.5 * wdt); m.vy *= Math.exp(-2.5 * wdt); m.vy += c.fall * wdt; }
        m.x += m.vx * wdt; m.y += m.vy * wdt;
      }
      if (s.alive && dist(s.x, s.y, m.x, m.y) < c.hit + TUNE.ship.hitRadius) {
        if (s.invulnerable > 0 || phased()) continue;
        var shielded = s.shield;
        if (hurtShip('mine', m)) endMine(m, shielded ? 'shield' : 'ship');
      }
    }
    // One beep for all of them, on a shared beat.
    var period = anyAwake ? c.alarm : c.beep;
    if ((anySleep || anyAwake) && Math.floor(run.mineClock / period) !== Math.floor((run.mineClock - wdt) / period)) {
      audio.mineBeep(anyAwake);
    }
  }
  function mineLit(m) {
    var p = m.awake ? TUNE.mines.alarm : TUNE.mines.beep;
    return (run.mineClock % p) < (m.awake ? 0.1 : 0.15);
  }

  function updateBuoys(dt) {
    var s = run.ship, c = TUNE.buoy;
    for (var i = run.buoys.length - 1; i >= 0; i--) {
      var b = run.buoys[i];
      if (b.dead || b.y > H + 30) { run.buoys.splice(i, 1); continue; }
      if (!b.pulled) b.y += c.fall * dt;
      if (b.safe) b.safe = Math.max(0, b.safe - dt);
      var before = b.timer;
      b.timer -= dt;
      if (b.timer <= c.warn && Math.floor(b.timer) !== Math.floor(before)) audio.buoyTick(true);
      if (b.timer <= 0) { explodeBuoy(b); continue; }
      if (s.alive && !phased() && dist(s.x, s.y, b.x, b.y) < TUNE.ship.hitRadius + c.pickup) collectBuoy(b);
    }
    for (i = run.pickups.length - 1; i >= 0; i--) {
      var p = run.pickups[i];
      p.y += TUNE.pickup.fall * dt;
      if (p.y > H + 30) { run.pickups.splice(i, 1); continue; }
      if (s.alive && !phased() && dist(s.x, s.y, p.x, p.y) < TUNE.ship.hitRadius + TUNE.pickup.pickup) {
        run.pickups.splice(i, 1);
        if (p.kind === 'shield') {
          s.shield = true;
          audio.shieldUp(); audio.setShield(true);
          popups.push({ x: p.x, y: p.y, t: 0, text: 'ELECTRIC SHIELD', hot: true, color: COLORS.shield });
        } else {
          s.halo = TUNE.halo.gems;
          audio.haloUp();
          popups.push({ x: p.x, y: p.y, t: 0, text: 'KINETIC HALO', hot: true, color: COLORS.halo });
        }
        if (run.power.id === 'corsair') addCharge(POWERS.corsair[p.kind], p.kind, s.x, s.y - 20);
      }
    }
    for (i = run.shards.length - 1; i >= 0; i--) {
      var o = run.shards[i];
      o.life -= dt;
      o.vx *= Math.exp(-0.6 * dt); o.vy *= Math.exp(-0.6 * dt);
      o.x += o.vx * dt; o.y += (o.vy + TUNE.shards.fall) * dt;
      if (o.life <= 0 || o.y > H + 20) { run.shards.splice(i, 1); continue; }
      if (s.alive && !phased() && dist(s.x, s.y, o.x, o.y) < TUNE.ship.hitRadius + TUNE.shards.pickup) {
        run.shards.splice(i, 1);
        audio.shard(pan(o.x));
        if (run.power.active > 0 || run.power.charge >= TUNE.power.full) continue;
        addCharge(TUNE.shards.charge, 'shard', o.x, o.y);
      }
    }
    for (i = run.clouds.length - 1; i >= 0; i--) {
      var cl = run.clouds[i];
      cl.life -= dt;
      cl.y += TUNE.cloud.fall * dt;
      if (cl.life <= 0 || cl.y > H + cl.r) { run.clouds.splice(i, 1); continue; }
      if (s.alive && cl.life > 0.6 && dist(s.x, s.y, cl.x, cl.y) < cl.r * 0.75 + TUNE.ship.hitRadius) {
        if (hurtShip('cloud', cl)) cl.life = Math.min(cl.life, 0.6);
      }
    }
  }
  function collectBuoy(b) {
    var s = run.ship, text;
    b.dead = true;
    if (b.kind === 'nuke') { run.nukes = Math.min(TUNE.nuke.max, run.nukes + 1); text = 'NUKE'; }
    else if (b.kind === 'rapid') { s.rapid = TUNE.gun.rapidTime; s.wasRapid = true; audio.rapidUp(); text = 'RAPID FIRE'; }
    else if (b.kind === 'missiles') { run.missiles = Math.min(TUNE.missiles.max, run.missiles + TUNE.missiles.perPickup); audio.missileUp(); text = 'MISSILES +' + TUNE.missiles.perPickup; }
    else { run.rays = Math.min(TUNE.ray.max, run.rays + 1); text = 'DEATH RAY'; }
    audio.pickup();
    popups.push({ x: b.x, y: b.y, t: 0, text: text, hot: true, color: buoyColor(b.kind) });
    if (run.power.id === 'corsair') {
      addCharge(POWERS.corsair.buoy, 'buoy', s.x, s.y - 20);
      if (b.timer < POWERS.corsair.lateTime) addCharge(POWERS.corsair.buoyLate, 'buoyLate', s.x, s.y - 40);
    }
  }
  function buoyColor(kind) {
    return kind === 'rapid' ? COLORS.rapid : kind === 'missiles' ? COLORS.missile : kind === 'deathray' ? RAY_COLORS.light : COLORS.buoyLight;
  }

  // Shots against everything; the halo's diamonds; rocks into the ship.
  function updateShots(dt) {
    var p = run.power;
    for (var i = run.shots.length - 1; i >= 0; i--) {
      var sh = run.shots[i];
      sh.life -= dt;
      sh.x += sh.vx * dt; sh.y += sh.vy * dt;
      var hit = false;
      for (var j = 0; j < run.rocks.length && !hit; j++) {
        var r = run.rocks[j];
        if (r.dead || r.y < -r.radius) continue;
        if (dist(sh.x, sh.y, r.x, r.y) < r.radius * TUNE.rocks.hitScale + 2) { hit = true; hitRock(r, sh.sentinel ? 'sentinel' : 'shot'); }
      }
      for (j = 0; j < run.aliens.length && !hit; j++) {
        var a = run.aliens[j];
        if (!a.dead && a.y > -10 && dist(sh.x, sh.y, a.x, a.y) < a.hitRadius + 2) { hit = true; hitAlien(a, sh.sentinel ? 'sentinel' : 'shot'); }
      }
      for (j = 0; j < run.mines.length && !hit; j++) {
        var m = run.mines[j];
        if (!m.dead && dist(sh.x, sh.y, m.x, m.y) < TUNE.mines.hit + 2) { hit = true; endMine(m, 'shot'); }
      }
      for (j = 0; j < run.buoys.length && !hit; j++) {
        var b = run.buoys[j];
        if (!b.dead && !b.safe && dist(sh.x, sh.y, b.x, b.y) < TUNE.buoy.hitRadius + 2) { hit = true; addScore(25); run.stats.buoys++; explodeBuoy(b); }
      }
      // The Talon's chain: gun hits in a row (rapid fire left out).
      if (p.id === 'talon' && !sh.sentinel && !sh.rapid && p.active === 0 && run.ship.alive) {
        if (hit) {
          p.chain++;
          if (p.chain >= POWERS.talon.chainHits) { p.chain = 0; addCharge(POWERS.talon.chainBonus, 'chain', run.ship.x, run.ship.y - 20); }
        } else if (sh.life <= 0 || sh.y < -10) p.chain = 0;
      }
      if (hit || sh.life <= 0 || sh.y < -20 || sh.y > H + 20 || sh.x < -20 || sh.x > W + 20) run.shots.splice(i, 1);
    }
  }

  function haloGems(s) {
    var list = [];
    for (var i = 0; i < s.halo; i++) {
      var a = s.haloAngle + i * TAU / TUNE.halo.gems;
      list.push({ x: s.x + Math.cos(a) * TUNE.halo.orbit, y: s.y + Math.sin(a) * TUNE.halo.orbit, angle: a });
    }
    return list;
  }
  function updateHalo() {
    var s = run.ship;
    if (!s.alive || !s.halo) return;
    var gems = haloGems(s), R = TUNE.halo.gemRadius;
    gems.forEach(function (g) {
      if (!s.halo) return;
      var spent = false;
      run.rocks.forEach(function (r) {
        if (spent || r.dead || dist(g.x, g.y, r.x, r.y) > r.radius * TUNE.rocks.hitScale + R) return;
        spent = true; destroyRock(r, 'halo');
      });
      run.bolts.forEach(function (b) { if (!spent && !b.dead && dist(g.x, g.y, b.x, b.y) < R + 5) { spent = true; popBolt(b); } });
      run.mines.forEach(function (m) { if (!spent && !m.dead && dist(g.x, g.y, m.x, m.y) < R + 8) { spent = true; endMine(m, 'halo'); } });
      if (spent) {
        s.halo--;
        audio.haloHit();
        sparks(g.x, g.y, 10, COLORS.halo, 180);
      }
    });
  }
  function updateCollisions() {
    var s = run.ship;
    if (!s.alive) return;
    for (var i = 0; i < run.rocks.length; i++) {
      var r = run.rocks[i];
      if (r.dead) continue;
      if (dist(s.x, s.y, r.x, r.y) < r.radius * TUNE.rocks.hitScale + TUNE.ship.hitRadius) {
        var shielded = s.shield;
        if (hurtShip('rock', r)) destroyRock(r, shielded ? 'shield' : 'ship');
        if (!s.alive) return;
      }
    }
  }

  // ── Effects ────────────────────────────────────────────────────────
  function pan(x) { return clamp((x - W / 2) / (W / 2), -1, 1); }
  function room() { return particles.length < FX.maxParticles; }
  function debris(x, y, n, colors, speed) {
    if (reducedMotion) n = Math.ceil(n * FX.reducedParticleScale);
    for (var i = 0; i < n && room(); i++) {
      var a = Math.random() * TAU, v = speed * rand(0.3, 1);
      particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.5, 1.1), max: 1.1,
        size: rand(2, 5), color: colors[i % colors.length], shard: true, rot: Math.random() * TAU, spin: rand(-8, 8) });
    }
  }
  function sparks(x, y, n, color, speed) {
    if (reducedMotion) n = Math.ceil(n * FX.reducedParticleScale);
    for (var i = 0; i < n && room(); i++) {
      var a = Math.random() * TAU, v = speed * rand(0.4, 1);
      particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.2, 0.5), max: 0.5, size: rand(1.5, 2.6), color: color });
    }
  }
  function smoke(x, y, n) {
    for (var i = 0; i < n && room(); i++) {
      particles.push({ x: x + rand(-10, 10), y: y + rand(-10, 10), vx: rand(-20, 20), vy: rand(-10, 30), life: rand(0.8, 1.4), max: 1.4,
        size: rand(8, 16), color: COLORS.smoke, smoke: true });
    }
  }
  function updateEffects(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (!p.exhaust) { p.vx *= 0.985; p.vy *= 0.985; }
      if (p.rot != null) p.rot += p.spin * dt;
    }
    for (i = popups.length - 1; i >= 0; i--) { popups[i].t += dt; if (popups[i].t > FX.popupTime * (popups[i].big ? 1.6 : 1)) popups.splice(i, 1); }
    for (i = blasts.length - 1; i >= 0; i--) {
      var b = blasts[i];
      b.fx.t += dt;
      b.st = blastFireState(b.fx, b.radius, b.grow, reducedMotion);
      if (b.fx.t > b.grow + 1.1) blasts.splice(i, 1);
    }
    for (i = plasmas.length - 1; i >= 0; i--) {
      plasmas[i].t += dt;
      plasmas[i].st = plasmaState(plasmas[i], reducedMotion);
      if (plasmas[i].t > 1.2) plasmas.splice(i, 1);
    }
    rockFlash.forEach(function (v, k) { v -= dt; if (v <= 0) rockFlash.delete(k); else rockFlash.set(k, v); });
    if (banner) { banner.t += dt; if (banner.t > banner.max) banner = null; }
    shake = Math.max(0, shake - FX.shake.decay * dt * shake);
    if (shake < 0.05) shake = 0;
  }

  // ── Step ───────────────────────────────────────────────────────────
  function step(dt) {
    run.time += dt;
    var ws = worldScale(), wdt = dt * ws;
    var s = run.ship;
    if (run.streak.timer > 0) { run.streak.timer -= dt; if (run.streak.timer <= 0) { run.streak.count = 0; run.streak.mult = 1; } }
    updatePower(dt);
    updateShip(dt);
    if (!phased()) {
      updateSector(wdt);
      updateSpawns(wdt);
      updateRocks(wdt);
      updateAliens(wdt);
      updateBolts(wdt);
      updateBuoys(wdt);
      updateShots(dt);
      updateMissiles(dt);
      updateRay(dt);
      updateHalo();
      updateCollisions();
    }
    updateMines(dt, wdt);
    updateNuke(dt);
    if (!s.alive && run.lives <= 0) {
      run.overTimer += dt;
      if (run.overTimer > 1.8) gameOver();
    }
  }

  // ── Input ──────────────────────────────────────────────────────────
  var GAME_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];
  function onKeyDown(e) {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    var code = e.code;
    if (mode === 'playing' && GAME_KEYS.indexOf(code) >= 0) e.preventDefault();
    if (code === 'KeyM') { toggleMute(); return; }
    if (mode === 'title' || mode === 'over') {
      if (code === 'Enter' || (code === 'Space' && document.activeElement === document.body)) { e.preventDefault(); startRun(); }
      return;
    }
    if (code === 'Escape' || code === 'KeyP') { e.preventDefault(); if (mode === 'playing') pause(); else if (mode === 'paused') resume(); return; }
    if (mode !== 'playing') return;
    keys[code] = true;
    if (code === 'KeyQ') activatePower();
    if (code === 'Digit1') useNuke();
    if (code === 'Digit2') useMissiles();
    if (code === 'Digit3') useRay();
  }
  function onKeyUp(e) { keys[e.code] = false; }
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', function () { keys = {}; pointer.down = false; if (mode === 'playing') pause(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && mode === 'playing') pause(); });

  function toArena(e) {
    var rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width * W, y: (e.clientY - rect.top) / rect.height * H };
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (mode !== 'playing') return;
    audio.ensure();
    var p = toArena(e);
    pointer.down = true; pointer.id = e.pointerId; pointer.x = p.x; pointer.y = p.y;
    pointer.touch = e.pointerType !== 'mouse';
    if (pointer.touch) { autoFire = true; root.classList.add('sf-is-touch'); }
    pointer.ox = run.ship.x - p.x; pointer.oy = run.ship.y - p.y;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!pointer.down || e.pointerId !== pointer.id) return;
    var p = toArena(e);
    pointer.x = p.x; pointer.y = p.y;
  });
  function release(e) { if (e.pointerId === pointer.id) { pointer.down = false; pointer.id = null; } }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  touchEl.addEventListener('pointerdown', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    e.preventDefault();
    audio.ensure();
    var act = b.dataset.act;
    if (act === 'pause') { if (mode === 'playing') pause(); else if (mode === 'paused') resume(); return; }
    if (act === 'power') activatePower();
    if (act === 'nuke') useNuke();
    if (act === 'missile') useMissiles();
    if (act === 'ray') useRay();
  });
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) root.classList.add('sf-is-touch');

  function toggleMute() {
    muted = !muted;
    store(KEYS.muted, muted ? '1' : '0');
    audio.setMuted(muted);
    popups.push({ x: W / 2, y: H / 2, t: 0, text: muted ? 'SOUND OFF' : 'SOUND ON', hot: true });
  }

  // ── Drawing ────────────────────────────────────────────────────────
  function drawBackground(t, dt) {
    ctx.fillStyle = COLORS.space;
    ctx.fillRect(0, 0, W, H);
    var neb = ctx.createRadialGradient(W * 0.25, H * 0.75, 0, W * 0.25, H * 0.75, W * 0.8);
    neb.addColorStop(0, 'rgba(123, 60, 255, 0.10)');
    neb.addColorStop(1, 'rgba(123, 60, 255, 0)');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, W, H);
    sky.draw(ctx, t, reducedMotion, skyCam);
    var ws = run && mode !== 'title' ? worldScale() : 1;
    var streak = run && run.power.active > 0 && run.power.id === 'wraith';
    stars.forEach(function (layer) {
      ctx.fillStyle = '#ffffff';
      layer.list.forEach(function (s) {
        if (!reducedMotion && mode !== 'paused') {
          s.y += layer.speed * (mode === 'title' || mode === 'over' ? 0.6 : 1) * (ws === 0 ? 0 : streak ? 3 : 1) * dt;
          if (s.y > H) { s.y -= H; s.x = Math.random() * W; }
        }
        var tw = reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(t * 2 + s.tw);
        ctx.globalAlpha = layer.alpha * tw;
        if (streak) {
          ctx.fillRect(s.x, s.y - layer.speed * 0.12, layer.size, layer.speed * 0.12 + layer.size);
        } else ctx.fillRect(s.x, s.y, layer.size, layer.size);
      });
    });
    ctx.globalAlpha = 1;
  }

  function getRockShape(r) {
    var shape = rockShapes.get(r.id);
    if (!shape) { shape = makeRockShape(r.size, r.seed, r.radius, r.material); rockShapes.set(r.id, shape); }
    return shape;
  }
  function rockLighting(R, sheen) {
    var g = ctx.createRadialGradient(-R * 0.42, -R * 0.48, R * 0.05, -R * 0.2, -R * 0.25, R * 1.55);
    g.addColorStop(0, 'rgba(255, 236, 214, 0.34)');
    g.addColorStop(0.3, 'rgba(255, 236, 214, 0.05)');
    g.addColorStop(0.55, 'rgba(6, 8, 16, 0.28)');
    g.addColorStop(0.8, 'rgba(4, 6, 14, 0.7)');
    g.addColorStop(1, 'rgba(2, 3, 8, 0.9)');
    ctx.fillStyle = g;
    ctx.fillRect(-R * 1.6, -R * 1.6, R * 3.2, R * 3.2);
    if (sheen > 0) {
      var sg = ctx.createRadialGradient(-R * 0.36, -R * 0.4, 0, -R * 0.36, -R * 0.4, R * 0.42);
      sg.addColorStop(0, 'rgba(255, 255, 255, ' + (0.42 * sheen).toFixed(3) + ')');
      sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sg;
      ctx.fillRect(-R, -R, R * 2, R * 2);
    }
  }
  function glowLevel(g, seed) {
    if (reducedMotion) return 0.85;
    var t = performance.now() / 1000 + (seed % 1000) * 0.37;
    if (g.pulse === 'flicker') {
      var surge = Math.max(0, Math.sin(t * 2.3) * Math.sin(t * 5.9 + 1.3) * Math.sin(t * 0.7));
      return 0.55 + 0.12 * Math.sin(t * 31) * Math.sin(t * 17) + 0.45 * Math.min(1, surge * 3);
    }
    return 0.72 + 0.28 * Math.sin(t * 1.7);
  }
  function tracePoly(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }
  function drawRock(r) {
    var shape = getRockShape(r);
    ctx.save();
    ctx.translate(r.x, r.y);
    if (shape.textured) paintTexturedRock(r, shape); else paintCrystalRock(r, shape);
    if (r.marked) drawPhantomMark(r.radius);
    ctx.restore();
  }
  function paintTexturedRock(r, shape) {
    var want = Math.min(1.6, Math.max(1, canvas.width / W));
    if (!shape.tex) { shape.tex = bakeRockTexture(shape, r.material, r.seed, r.radius, want); }
    var tex = shape.tex, surf = SURFACES[r.material] || SURFACES.stone;
    var R = Math.max(shape.extentX, shape.extentY);
    var glow = tex.glow ? glowLevel(surf.glow, r.seed) : 0;
    if (glow && surf.glow.aura) {
      var ag = ctx.createRadialGradient(0, 0, R * 0.7, 0, 0, R * 1.45);
      ag.addColorStop(0, surf.glow.aura + ', ' + (0.2 * glow).toFixed(3) + ')');
      ag.addColorStop(1, surf.glow.aura + ', 0)');
      ctx.fillStyle = ag;
      ctx.fillRect(-R * 1.45, -R * 1.45, R * 2.9, R * 2.9);
    }
    ctx.save();
    ctx.rotate(r.rot);
    ctx.drawImage(tex.canvas, -tex.hw, -tex.hh, tex.hw * 2, tex.hh * 2);
    ctx.save();
    tracePoly(shape.pts);
    ctx.clip();
    var flash = rockFlash.get(r.id);
    if (flash) {
      ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.6 * flash / FX.chipFlash).toFixed(3) + ')';
      ctx.fillRect(-R, -R, R * 2, R * 2);
    }
    ctx.rotate(-r.rot);
    rockLighting(R, surf.sheen);
    if (glow) {
      ctx.rotate(r.rot);
      var baseAlpha = ctx.globalAlpha;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = baseAlpha * surf.glow.alpha * glow;
      ctx.drawImage(tex.glow, -tex.hw, -tex.hh, tex.hw * 2, tex.hh * 2);
      ctx.globalAlpha = baseAlpha;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    tracePoly(shape.pts);
    ctx.strokeStyle = surf.rim || 'rgba(210, 216, 228, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
  function paintCrystalRock(r, shape) {
    var baseAlpha = ctx.globalAlpha, mat = shape.mat, i, j;
    ctx.save();
    ctx.rotate(r.rot);
    for (i = 0; i < shape.facets.length; i++) {
      var f = shape.facets[i];
      ctx.beginPath();
      ctx.moveTo(shape.apex[0], shape.apex[1]);
      ctx.lineTo(f.p0[0], f.p0[1]);
      ctx.lineTo(f.p1[0], f.p1[1]);
      ctx.closePath();
      ctx.fillStyle = f.color;
      ctx.fill();
    }
    ctx.strokeStyle = mat.ridge;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (i = 0; i < shape.pts.length; i++) { ctx.moveTo(shape.apex[0], shape.apex[1]); ctx.lineTo(shape.pts[i][0], shape.pts[i][1]); }
    ctx.stroke();
    ctx.save();
    tracePoly(shape.pts);
    ctx.clip();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (i = 0; i < shape.seams.length; i++) {
      var seam = shape.seams[i];
      ctx.beginPath();
      ctx.moveTo(seam[0][0], seam[0][1]);
      for (j = 1; j < seam.length; j++) ctx.lineTo(seam[j][0], seam[j][1]);
      ctx.strokeStyle = mat.seamGlow; ctx.lineWidth = 4.5; ctx.stroke();
      ctx.strokeStyle = mat.seam; ctx.lineWidth = 1.4; ctx.stroke();
    }
    if (r.hp < r.maxHp) {
      ctx.strokeStyle = mat.crack;
      ctx.lineWidth = 1.6;
      for (i = 0; i < shape.cracks.length; i++) {
        var ck = shape.cracks[i];
        ctx.beginPath();
        ctx.moveTo(ck[0][0], ck[0][1]);
        for (j = 1; j < ck.length; j++) ctx.lineTo(ck[j][0], ck[j][1]);
        ctx.stroke();
      }
    }
    var flash = rockFlash.get(r.id);
    if (flash) {
      ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.6 * flash / FX.chipFlash).toFixed(3) + ')';
      tracePoly(shape.pts);
      ctx.fill();
    }
    var inner = ctx.createRadialGradient(shape.apex[0], shape.apex[1], 0, shape.apex[0], shape.apex[1], r.radius);
    inner.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    inner.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = inner;
    ctx.fillRect(-r.radius * 1.5, -r.radius * 1.5, r.radius * 3, r.radius * 3);
    ctx.rotate(-r.rot);
    ctx.globalAlpha = baseAlpha * 0.55;
    rockLighting(r.radius * 1.1, 0.8);
    ctx.globalAlpha = baseAlpha;
    ctx.restore();
    tracePoly(shape.pts);
    ctx.strokeStyle = mat.rim;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    var gp = shape.pts[0];
    var gs = (reducedMotion ? 1 : 0.7 + 0.3 * Math.sin(performance.now() / 260 + r.seed)) * r.radius * 0.22;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(gp[0], gp[1] - gs); ctx.lineTo(gp[0] + gs * 0.22, gp[1]);
    ctx.lineTo(gp[0], gp[1] + gs); ctx.lineTo(gp[0] - gs * 0.22, gp[1]);
    ctx.closePath();
    ctx.moveTo(gp[0] - gs, gp[1]); ctx.lineTo(gp[0], gp[1] + gs * 0.22);
    ctx.lineTo(gp[0] + gs, gp[1]); ctx.lineTo(gp[0], gp[1] - gs * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawShip(s, t) {
    ctx.save();
    ctx.translate(s.x, s.y);
    if (s.invulnerable > 0 && !phased()) {
      var frac = s.invulnerable / TUNE.lives.invulnerable;
      ctx.strokeStyle = 'rgba(94, 240, 255, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 30, 0, TAU); ctx.stroke();
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, 30, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, frac)); ctx.stroke();
      ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(t * Math.PI * 2.5));
    }
    if (s.shield) drawShieldAura(t);
    if (phased()) ctx.globalAlpha *= 0.45 + (reducedMotion ? 0 : 0.15 * Math.random());
    ctx.rotate(-Math.PI / 2 + s.bank * 0.12);
    ctx.scale(SHIP_SCALE * (1 - Math.abs(s.bank) * 0.12), SHIP_SCALE);
    var core = run.power.crush ? run.power.crush.core : 0;
    paintPlayerShip(ctx, shipId, { thrusting: true, rapidFire: s.rapid, missiles: Math.min(2, run.missiles) },
      { t: t, rm: reducedMotion, core: core });
    ctx.restore();
    if (s.halo) drawHalo(s);
    if (s.ray) drawRay(s, t);
  }
  function electricRing(radius, jitter, segments, seed) {
    ctx.beginPath();
    for (var i = 0; i <= segments; i++) {
      var a = (i / segments) * TAU;
      var j = reducedMotion ? Math.sin(a * 7 + seed) * jitter * 0.4 : (Math.random() - 0.5) * 2 * jitter;
      var r = radius + j;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  }
  function drawShieldAura(t) {
    var R = TUNE.shield.radius;
    var glow = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R + 6);
    glow.addColorStop(0, 'rgba(122, 184, 255, 0)');
    glow.addColorStop(0.8, 'rgba(122, 184, 255, 0.16)');
    glow.addColorStop(1, 'rgba(122, 184, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, R + 6, 0, TAU); ctx.fill();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(122, 184, 255, 0.55)';
    ctx.lineWidth = 3;
    electricRing(R, 2.5, 28, t);
    ctx.stroke();
    ctx.strokeStyle = COLORS.shieldArc;
    ctx.lineWidth = 1.2;
    electricRing(R, 3.5, 36, t * 1.7);
    ctx.stroke();
  }
  function haloGem(size) {
    ctx.beginPath();
    ctx.moveTo(size, 0); ctx.lineTo(0, size * 0.62); ctx.lineTo(-size * 0.75, 0); ctx.lineTo(0, -size * 0.62);
    ctx.closePath();
    var g = ctx.createLinearGradient(-size, -size, size, size);
    g.addColorStop(0, '#e8fbff'); g.addColorStop(0.5, COLORS.halo); g.addColorStop(1, '#4fb6dc');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = COLORS.haloRim;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  function drawHalo(s) {
    ctx.strokeStyle = 'rgba(159, 232, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 7]);
    ctx.beginPath(); ctx.arc(s.x, s.y, TUNE.halo.orbit, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    haloGems(s).forEach(function (d) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.angle + Math.PI / 2);
      ctx.shadowColor = COLORS.halo;
      ctx.shadowBlur = 10;
      haloGem(9);
      ctx.restore();
    });
  }
  function drawRay(s, t) {
    var ray = s.ray, c = TUNE.ray;
    ctx.save();
    if (ray.phase === 'charge') {
      ctx.translate(s.x, s.y - 4);
      paintRayCharge(ctx, Math.min(1, ray.t / c.charge), t, reducedMotion, -Math.PI / 2);
    } else {
      ctx.translate(s.x, s.y - 18);
      ctx.rotate(-Math.PI / 2);
      paintRayBeam(ctx, s.y - 18 + 20, Math.min(1, ray.t / c.fire), t, reducedMotion);
    }
    ctx.restore();
  }

  function drawShots(t) {
    ctx.lineCap = 'round';
    run.shots.forEach(function (s) {
      if (s.rapid) { drawEnergyBolt(s, t); return; }
      var tx = -s.vx * 0.016, ty = -s.vy * 0.016;
      var glow = s.sentinel ? 'rgba(255, 179, 71, 0.6)' : s.rapid ? COLORS.rapidGlow : COLORS.shotGlow;
      var core = s.sentinel ? '#fff1d6' : s.rapid ? COLORS.rapidCore : COLORS.shotCore;
      ctx.strokeStyle = glow; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(s.x + tx, s.y + ty); ctx.lineTo(s.x, s.y); ctx.stroke();
      ctx.strokeStyle = core; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(s.x + tx * 0.5, s.y + ty * 0.5); ctx.lineTo(s.x, s.y); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(s.x, s.y, 2.2, 0, TAU); ctx.fill();
    });
  }
  // Rapid fire: a bolt of pink energy rather than a tracer. A glowing teardrop
  // with a hot white head and a crackle of lightning running down its length,
  // re-drawn 30 times a second (held still for reduced motion).
  function drawEnergyBolt(s, t) {
    var L = 26, frame = reducedMotion ? 0 : Math.floor(t * 30);
    var flick = reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(t * 47 + s.seed);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(Math.atan2(s.vy, s.vx));
    ctx.globalCompositeOperation = 'lighter';
    // Halo round the head.
    var halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 11);
    halo.addColorStop(0, 'rgba(255, 150, 230, ' + (0.55 * flick) + ')');
    halo.addColorStop(1, 'rgba(255, 107, 214, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill();
    // The body: a tapered plume fading towards the tail.
    var body = ctx.createLinearGradient(-L, 0, 4, 0);
    body.addColorStop(0, 'rgba(255, 107, 214, 0)');
    body.addColorStop(0.6, 'rgba(255, 107, 214, ' + (0.5 * flick) + ')');
    body.addColorStop(1, 'rgba(255, 200, 245, ' + (0.9 * flick) + ')');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.quadraticCurveTo(1, -4.2, -L * 0.45, -2.6);
    ctx.quadraticCurveTo(-L * 0.8, -1.2, -L, 0);
    ctx.quadraticCurveTo(-L * 0.8, 1.2, -L * 0.45, 2.6);
    ctx.quadraticCurveTo(1, 4.2, 5, 0);
    ctx.fill();
    // Crackle: a jagged filament from the head down the plume.
    var r = Math.sin((frame + 1) * 12.9898 + s.seed * 78.233) * 43758.5453;
    function rnd() { r = Math.sin(r * 1.37 + 0.71) * 43758.5453; return r - Math.floor(r); }
    ctx.strokeStyle = 'rgba(255, 235, 252, 0.9)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(3, 0);
    for (var k = 1; k <= 5; k++) ctx.lineTo(3 - k * (L + 1) / 5, (rnd() - 0.5) * 4.4 * (1 - k / 7));
    ctx.stroke();
    // Hot core at the head.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(1, 0, 4.2, 2, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function drawMissiles() {
    run.flying.forEach(function (m) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);
      paintMissile(ctx, 0, 0, 1, true, reducedMotion);
      ctx.restore();
      if (m.target && !m.target.dead) {
        var r = (m.target.radius || m.target.hitRadius || 8) + 6;
        ctx.strokeStyle = 'rgba(255, 74, 61, 0.6)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(m.target.x, m.target.y, r, 0, TAU); ctx.stroke();
      }
    });
  }
  function drawAliens(t) {
    run.aliens.forEach(function (a) {
      if (a.dead) return;
      if (a.mode === 'tractor' && a.pulled) {
        ctx.save();
        ctx.translate(a.x, a.y);
        paintTractorBeam(ctx, a.pulled.x - a.x, a.pulled.y - a.y, t, reducedMotion);
        ctx.restore();
      }
      ctx.save();
      ctx.translate(a.x, a.y);
      if (a.flash > 0) { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 16; }
      ctx.scale(1.3, 1.3);
      paintAlienShip(ctx, a, t, reducedMotion);
      ctx.restore();
      if (a.marked) { ctx.save(); ctx.translate(a.x, a.y); drawPhantomMark(22); ctx.restore(); }
    });
  }
  function drawBolts(t) {
    run.bolts.forEach(function (b) {
      ctx.save(); ctx.translate(b.x, b.y); paintBolt(ctx, b, t, reducedMotion); ctx.restore();
    });
  }
  function drawMines(t) {
    run.mines.forEach(function (m) {
      ctx.save();
      ctx.translate(m.x, m.y);
      paintMine(ctx, m, mineLit(m), m.awake, m.wake, t, reducedMotion);
      ctx.restore();
      if (m.awake && run.ship.alive && !reducedMotion) {
        // The magnetic pull: a flickering arc to the ship.
        var s = run.ship, dx = s.x - m.x, dy = s.y - m.y, d = Math.hypot(dx, dy);
        if (d < 160) {
          ctx.strokeStyle = 'rgba(255, 120, 90, ' + (0.35 + 0.4 * Math.random()).toFixed(2) + ')';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(m.x, m.y);
          for (var k = 1; k < 6; k++) {
            var u = k / 6, j = (Math.random() - 0.5) * 10;
            ctx.lineTo(m.x + dx * u - dy / d * j, m.y + dy * u + dx / d * j);
          }
          ctx.lineTo(s.x, s.y);
          ctx.stroke();
        }
      }
      if (m.marked) { ctx.save(); ctx.translate(m.x, m.y); drawPhantomMark(10); ctx.restore(); }
    });
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function drawBuoys(t) {
    run.buoys.forEach(function (b) {
      var light = buoyColor(b.kind), urgent = b.timer <= TUNE.buoy.warn;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.strokeStyle = urgent ? 'rgba(255, 90, 79, 0.22)' : 'rgba(198, 255, 107, 0.1)';
      ctx.setLineDash([4, 6]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, TUNE.buoy.blastRadius, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      var frac = Math.max(0, b.timer / TUNE.buoy.life);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.beginPath(); ctx.arc(0, 0, 19, 0, TAU); ctx.stroke();
      ctx.strokeStyle = urgent ? COLORS.buoyWarn : light;
      ctx.beginPath(); ctx.arc(0, 0, 19, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
      ctx.save();
      ctx.rotate(reducedMotion ? 0 : Math.sin(t * 1.5) * 0.25);
      if (b.kind === 'missiles') {
        paintMissile(ctx, -3.5, 0, 0.55, false, reducedMotion);
        ctx.rotate(0);
        ctx.fillStyle = COLORS.crate; ctx.strokeStyle = COLORS.crateEdge; ctx.lineWidth = 1.2;
        roundRect(-9, 1, 18, 10, 2); ctx.fill(); ctx.stroke();
        ctx.save(); ctx.translate(0, -1); ctx.rotate(-Math.PI / 2);
        paintMissile(ctx, 0, -4, 0.5, false, reducedMotion); paintMissile(ctx, 0, 4, 0.5, false, reducedMotion);
        ctx.restore();
      } else {
        ctx.fillStyle = COLORS.buoyShell; ctx.strokeStyle = COLORS.alienLight; ctx.lineWidth = 1.4;
        roundRect(-7, -11, 14, 22, 6); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = light; ctx.fillStyle = light; ctx.lineWidth = 1.3;
        if (b.kind === 'rapid') {
          ctx.beginPath();
          ctx.moveTo(-3.5, 2); ctx.lineTo(0, 4.5); ctx.lineTo(3.5, 2);
          ctx.moveTo(-3.5, 5.5); ctx.lineTo(0, 8); ctx.lineTo(3.5, 5.5);
          ctx.stroke();
        } else if (b.kind === 'deathray') {
          paintRayEmblem(ctx, 5, light);
        } else {
          for (var k = 0; k < 3; k++) {
            var a0 = -Math.PI / 2 + k * TAU / 3;
            ctx.beginPath(); ctx.moveTo(0, 5.5); ctx.arc(0, 5.5, 4, a0 - 0.5, a0 + 0.5); ctx.closePath(); ctx.fill();
          }
        }
        var pulse = reducedMotion ? 1 : 0.6 + 0.4 * Math.abs(Math.sin(t * Math.PI * (urgent ? 2.5 : 1)));
        ctx.globalAlpha *= pulse;
        ctx.fillStyle = urgent ? COLORS.buoyWarn : light;
        ctx.beginPath(); ctx.arc(0, -4, 3.6, 0, TAU); ctx.fill();
      }
      ctx.restore();
      ctx.restore();
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = urgent ? COLORS.buoyWarn : '#e6ecf8';
      ctx.fillText(String(Math.ceil(b.timer)), b.x, b.y - 31);
    });
  }
  function drawPickups(t) {
    run.pickups.forEach(function (p) {
      var bob = reducedMotion ? 0 : Math.sin(t * 2.4) * 2;
      ctx.save();
      ctx.translate(p.x, p.y + bob);
      var halo = p.kind === 'halo';
      var g = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
      g.addColorStop(0, halo ? 'rgba(232, 251, 255, 0.5)' : 'rgba(228, 243, 255, 0.55)');
      g.addColorStop(1, halo ? 'rgba(159, 232, 255, 0)' : 'rgba(122, 184, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 20, 0, TAU); ctx.fill();
      if (halo) {
        ctx.strokeStyle = 'rgba(159, 232, 255, 0.4)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, 12, 0, TAU); ctx.stroke();
        var spin = reducedMotion ? 0 : t * Math.PI;
        for (var k = 0; k < 3; k++) {
          var a = spin + k * TAU / 3;
          ctx.save(); ctx.translate(Math.cos(a) * 12, Math.sin(a) * 12); ctx.rotate(a + Math.PI / 2); haloGem(5.5); ctx.restore();
        }
      } else {
        ctx.strokeStyle = COLORS.shield; ctx.lineWidth = 1.5;
        electricRing(13, 1.8, 18, t); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, -7.5); ctx.lineTo(6, -5); ctx.quadraticCurveTo(6, 4, 0, 8); ctx.quadraticCurveTo(-6, 4, -6, -5);
        ctx.closePath();
        ctx.fillStyle = '#1b3a66'; ctx.fill();
        ctx.strokeStyle = COLORS.shieldArc; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.strokeStyle = COLORS.shield;
        ctx.beginPath(); ctx.moveTo(-1.5, -4); ctx.lineTo(1.5, -0.5); ctx.lineTo(-1, 0.5); ctx.lineTo(1.5, 4.5); ctx.stroke();
      }
      ctx.restore();
    });
  }
  function drawShards(t) {
    run.shards.forEach(function (o) {
      var blink = o.life < 1.5 && !reducedMotion ? (Math.sin(t * 18) > 0 ? 1 : 0.35) : 1;
      ctx.save();
      ctx.translate(o.x, o.y);
      ctx.globalAlpha = blink * Math.min(1, o.life / 0.4);
      var g = ctx.createRadialGradient(0, 0, 0, 0, 0, 12);
      g.addColorStop(0, 'rgba(122, 255, 217, 0.5)'); g.addColorStop(1, 'rgba(122, 255, 217, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, TAU); ctx.fill();
      ctx.rotate(reducedMotion ? 0.4 : t * 2 + o.id);
      ctx.fillStyle = '#3fd6b0';
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3.6, 0); ctx.lineTo(0, 6); ctx.lineTo(-3.6, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e8fff8';
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3.6, 0); ctx.lineTo(0, 0.5); ctx.closePath(); ctx.fill();
      ctx.restore();
    });
  }
  function drawClouds(t) {
    run.clouds.forEach(function (c) {
      var a = Math.min(1, c.life / 0.8) * Math.min(1, (c.max - c.life) / 0.3 + 0.2);
      ctx.save();
      ctx.globalAlpha = a;
      for (var k = 0; k < 5; k++) {
        var ang = c.seed + k * 1.3 + (reducedMotion ? 0 : t * 0.4), off = c.r * 0.35;
        var x = c.x + Math.cos(ang) * off, y = c.y + Math.sin(ang * 1.3) * off, r = c.r * 0.75;
        var g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(110, 255, 120, 0.22)');
        g.addColorStop(1, 'rgba(60, 255, 100, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = COLORS.cloudSpeck;
      for (k = 0; k < 10; k++) {
        var sa = c.seed * 7 + k * 2.4 + (reducedMotion ? 0 : t * (0.6 + k * 0.05));
        ctx.globalAlpha = a * (0.4 + 0.4 * Math.sin(t * 6 + k));
        ctx.fillRect(c.x + Math.cos(sa) * c.r * 0.7, c.y + Math.sin(sa * 1.1) * c.r * 0.7, 1.6, 1.6);
      }
      ctx.restore();
    });
  }
  function drawSentinels(t) {
    var def = POWERS.talon;
    run.sentinels.forEach(function (o) {
      var fly = 0.25, u = Math.min(1, o.t / fly), e = 1 - (1 - u) * (1 - u);
      var x = o.fromX + (o.x - o.fromX) * e, y = o.fromY + (o.y - o.fromY) * e;
      var k = o.off >= 0 ? Math.max(0, 1 - o.off / 0.35) : Math.max(0, Math.min(1, (o.t - fly) / Math.max(0.05, def.deploy - fly)));
      var alpha = o.off >= 0 ? Math.max(0, 1 - o.off / 0.5) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (o.target && o.off < 0 && k >= 1) {
        ctx.strokeStyle = 'rgba(255, 179, 71, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.lineDashOffset = reducedMotion ? 0 : -t * 40;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(o.target.x, o.target.y); ctx.stroke();
        ctx.setLineDash([]);
        var br = o.target.r + 5, rot = reducedMotion ? 0 : t * 2;
        ctx.strokeStyle = 'rgba(255, 179, 71, 0.55)';
        ctx.lineWidth = 1.2;
        for (var q = 0; q < 4; q++) {
          var qa = rot + q * Math.PI / 2;
          ctx.beginPath(); ctx.arc(o.target.ref.x, o.target.ref.y, br, qa - 0.28, qa + 0.28); ctx.stroke();
        }
      }
      ctx.translate(x, y);
      ctx.scale(1.3, 1.3);
      paintSentinel(ctx, o, k, { t: t, rm: reducedMotion, shots: def.shots, live: o.off < 0 && o.ammo > 0 });
      ctx.restore();
    });
  }
  function drawCrush(t) {
    var c = run.power.crush, s = run.ship;
    if (!c || !s.alive) return;
    var R = POWERS.mantis.reach * (0.6 + 0.4 * c.core);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    var g = ctx.createRadialGradient(s.x, s.y, 10, s.x, s.y, R);
    g.addColorStop(0, 'rgba(255, 90, 240, 0.18)');
    g.addColorStop(0.7, 'rgba(150, 70, 255, 0.08)');
    g.addColorStop(1, 'rgba(150, 70, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, TAU); ctx.fill();
    c.held.forEach(function (h) {
      var o = h.ref;
      if (o.dead) return;
      var dx = o.x - s.x, dy = o.y - s.y, d = Math.hypot(dx, dy) || 1;
      ctx.strokeStyle = 'rgba(220, 150, 255, ' + (0.4 + 0.5 * Math.random()).toFixed(2) + ')';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(s.x, s.y);
      for (var k = 1; k < 7; k++) {
        var u = k / 7, j = reducedMotion ? 0 : (Math.random() - 0.5) * 14;
        ctx.lineTo(s.x + dx * u - dy / d * j, s.y + dy * u + dx / d * j);
      }
      ctx.lineTo(o.x, o.y);
      ctx.stroke();
    });
    ctx.restore();
  }
  function drawPhantomMark(r) {
    var t = performance.now() / 1000;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.8);
    g.addColorStop(0, 'rgba(122, 255, 217, 0.55)');
    g.addColorStop(1, 'rgba(122, 255, 217, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, TAU); ctx.fill();
    ctx.strokeStyle = MINT;
    ctx.lineWidth = 1.4;
    ctx.rotate(reducedMotion ? 0 : t * 1.5);
    var q = Math.max(6, r * 0.45);
    ctx.beginPath();
    for (var k = 0; k < 3; k++) {
      var a = k * TAU / 3;
      ctx.moveTo(Math.cos(a) * q, Math.sin(a) * q);
      ctx.lineTo(Math.cos(a + TAU / 3) * q, Math.sin(a + TAU / 3) * q);
    }
    ctx.stroke();
    ctx.restore();
  }
  function drawPhantom(t) {
    var ph = run.power.phantom;
    if (!ph) return;
    var def = POWERS.corsair, a = Math.min(1, ph.t / 0.3, (def.duration - ph.t) / 0.22 + 0.05);
    ctx.save();
    ctx.globalCompositeOperation = 'saturation';
    ctx.fillStyle = 'rgba(128, 128, 128, ' + (0.85 * a).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = 'rgba(122, 255, 217, ' + (0.28 * a).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    var v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
    v.addColorStop(0, 'rgba(0, 10, 8, 0)');
    v.addColorStop(1, 'rgba(0, 10, 8, ' + (0.6 * a).toFixed(3) + ')');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(0, 0, 0, ' + (0.12 * a).toFixed(3) + ')';
    for (var y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    // The marks show through the tint; then the specter and its trail.
    ph.marked.forEach(function (o) { if (!o.dead) { ctx.save(); ctx.translate(o.x, o.y); drawPhantomMark(o.radius || 20); ctx.restore(); } });
    if (ph.trail.length > 1) {
      ctx.strokeStyle = 'rgba(122, 255, 217, 0.5)';
      ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ph.trail[0].x, ph.trail[0].y);
      ph.trail.forEach(function (p) { ctx.lineTo(p.x, p.y); });
      ctx.stroke();
    }
    var at = ph.at;
    if (at && at.out) {
      ctx.save();
      ctx.translate(at.x, at.y);
      ctx.globalCompositeOperation = 'lighter';
      var g = ctx.createRadialGradient(0, 0, 0, 0, 0, 26);
      g.addColorStop(0, 'rgba(122, 255, 217, 0.6)'); g.addColorStop(1, 'rgba(122, 255, 217, 0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.fill();
      ctx.rotate(at.angle);
      ctx.scale(SHIP_SCALE, SHIP_SCALE);
      ctx.globalAlpha = 0.7;
      paintPlayerShip(ctx, shipId, { thrusting: true, rapidFire: 0, missiles: 0 }, { t: t, rm: reducedMotion });
      ctx.restore();
    }
    ctx.restore();
  }
  function drawChrono() {
    if (!(run.power.active > 0 && run.power.id === 'wraith')) return;
    var left = run.power.active, a = Math.min(1, (POWERS.wraith.duration - left) / 0.4, left / 0.5);
    ctx.save();
    ctx.globalCompositeOperation = 'saturation';
    ctx.fillStyle = 'rgba(128, 128, 128, ' + (0.55 * a).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    var v = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.8);
    v.addColorStop(0, 'rgba(94, 240, 255, 0)');
    v.addColorStop(1, 'rgba(94, 240, 255, ' + (0.16 * a).toFixed(3) + ')');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // Fire (nuke.js shapes): the ring and the fireball.
  function nukeOutline(x, y, r) {
    var N = 240;
    for (var i = 0; i <= N; i++) {
      var phi = i / N * TAU, rr = Math.max(0, r(phi));
      var px = x + Math.cos(phi) * rr, py = y + Math.sin(phi) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  function nukeBand(x, y, inner, outer, stops) {
    var r0 = stops[0][0], r1 = stops[stops.length - 1][0];
    var g = ctx.createRadialGradient(x, y, Math.max(0, r0), x, y, Math.max(r1, r0 + 1));
    for (var i = 0; i < stops.length; i++) {
      g.addColorStop(Math.min(1, Math.max(0, (stops[i][0] - r0) / Math.max(1, r1 - r0))), stops[i][1]);
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    nukeOutline(x, y, outer);
    nukeOutline(x, y, inner);
    ctx.fill('evenodd');
  }
  function drawFireRing(x, y, st, col) {
    col = col || fireColor;
    var ring = st.ring, R = ring.R, h = ring.heat, a = ring.alpha;
    var inner = function (phi) { return R - ring.front * (1 + 0.35 * st.noise(phi + 2.1)); };
    var edge = function (phi) { return R + ring.lick * 0.25 * st.noise(phi); };
    var tips = function (phi) { return edge(phi) + ring.lick * (0.15 + st.tongue(phi) * (0.7 + 0.3 * st.noise(phi * 1.7))); };
    var back = Math.max(0, R - ring.front * 1.35 - ring.burn), bandIn = Math.max(0, R - ring.front * 1.35);
    ctx.globalCompositeOperation = 'lighter';
    nukeBand(x, y, function () { return back; }, inner, [[back, col(h * 0.5, 0)], [bandIn, col(h * 0.6, 0.22 * a)]]);
    nukeBand(x, y, inner, edge, [[bandIn, col(h * 0.45, 0.45 * a)], [R - ring.front * 0.5, col(h * 0.7, 0.75 * a)], [R, col(h * 0.95, 0.95 * a)]]);
    nukeBand(x, y, edge, tips, [[R - ring.lick * 0.25, col(h * 0.9, 0.9 * a)], [R + ring.lick * 0.5, col(h * 0.7, 0.55 * a)], [R + ring.lick * 1.2, col(h * 0.5, 0)]]);
    ctx.strokeStyle = col(h + 0.25, 0.75 * a);
    ctx.lineWidth = 2;
    ctx.beginPath(); nukeOutline(x, y, edge); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }
  function drawFireball(x, y, st, col) {
    col = col || fireColor;
    var f = st.fireball, R = f.R, heat = f.heat, a = f.alpha;
    if (R < 1 || a <= 0) return;
    ctx.globalCompositeOperation = 'lighter';
    var glow = Math.max(0, (heat - 0.25) / 0.75);
    if (glow > 0) {
      for (var k = 0; k < 9; k++) {
        var phi = k / 9 * TAU + 0.35 * st.noise(k * 0.9);
        var off = R * (0.3 + 0.1 * st.noise(phi * 3 + 1));
        var bx = x + Math.cos(phi) * off, by = y + Math.sin(phi) * off, br = R * 0.62;
        var bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        bg.addColorStop(0, col(heat * 0.85, 0.35 * a * glow));
        bg.addColorStop(0.6, col(heat * 0.7, 0.15 * a * glow));
        bg.addColorStop(1, col(heat * 0.6, 0));
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, TAU); ctx.fill();
      }
    }
    if (heat < 0.35) ctx.globalCompositeOperation = 'source-over';
    var g = ctx.createRadialGradient(x, y, 0, x, y, R);
    var core = heat < 0.35 ? 0.6 * a : a;
    g.addColorStop(0, col(heat, core));
    g.addColorStop(0.45, col(heat * 0.85, 0.8 * core));
    g.addColorStop(1, col(heat * 0.55, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  function mintColor(heat, alpha) {
    var h = clamp(heat, 0, 1);
    return 'rgba(' + Math.round(60 + 195 * h) + ', 255, ' + Math.round(200 + 55 * h) + ', ' + clamp(alpha, 0, 1).toFixed(3) + ')';
  }
  function drawEffects() {
    blasts.forEach(function (b) { if (b.st && b.st.fireball) { ctx.save(); drawFireball(b.x, b.y, b.st, b.mint ? mintColor : null); ctx.restore(); } });
    plasmas.forEach(function (p) {
      var st = p.st;
      if (!st) return;
      ctx.save();
      if (st.ring) drawFireRing(p.x, p.y, st, plasmaColor);
      if (st.fireball) drawFireball(p.x, p.y, st, plasmaColor);
      ctx.restore();
      if (st.flash > 0) { ctx.fillStyle = 'rgba(235, 200, 255, ' + (0.25 * st.flash).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
    });
    if (nukeNow) {
      ctx.save();
      if (nukeNow.ring) drawFireRing(nukeFx.x, nukeFx.y, nukeNow);
      if (nukeNow.fireball) drawFireball(nukeFx.x, nukeFx.y, nukeNow);
      ctx.restore();
      if (nukeNow.flash > 0) {
        ctx.fillStyle = 'rgba(255, 248, 232, ' + ((reducedMotion ? 0.25 : 0.65) * nukeNow.flash).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H);
      }
    }
    var fa = 1 - (performance.now() - rayFlashAt) / 180;
    if (fa > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(140, 200, 255, ' + (fa * (reducedMotion ? 0.12 : 0.3)).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }
  function drawParticles(exhaustPass) {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      if (!!p.exhaust !== exhaustPass) continue;
      var a = p.life / p.max;
      ctx.globalAlpha = Math.min(p.exhaust ? 0.55 : 0.8, a);
      ctx.fillStyle = p.color;
      if (p.shard) {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.beginPath(); ctx.moveTo(p.size, 0); ctx.lineTo(-p.size * 0.6, p.size * 0.5); ctx.lineTo(-p.size * 0.4, -p.size * 0.6); ctx.closePath(); ctx.fill();
        ctx.restore();
      } else if (p.smoke) {
        ctx.globalAlpha = 0.35 * a;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - a), 0, TAU); ctx.fill();
      } else {
        var sz = p.size * (p.exhaust ? 0.6 + a * 0.6 : 1);
        ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawPopups() {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    popups.forEach(function (p) {
      var life = FX.popupTime * (p.big ? 1.6 : 1), a = 1 - p.t / life;
      ctx.globalAlpha = Math.max(0, a);
      ctx.font = (p.big ? '700 22px' : p.hot ? '700 15px' : '600 13px') + ' "Space Grotesk", system-ui, sans-serif';
      ctx.fillStyle = p.color || (p.big ? COLORS.alienCore : p.hot ? COLORS.amber : '#e6ecf8');
      ctx.fillText(p.text, p.x, p.y - 18 - (reducedMotion ? 0 : p.t * 28));
    });
    ctx.globalAlpha = 1;
  }
  function drawBanner() {
    if (!banner) return;
    var r = banner.t / banner.max, alpha = r < 0.15 ? r / 0.15 : r > 0.75 ? (1 - r) / 0.25 : 1;
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 40px "Space Grotesk", system-ui, sans-serif';
    ctx.fillStyle = '#f4f6fb';
    ctx.fillText(banner.text, W / 2, H * 0.38);
    if (banner.sub) {
      ctx.font = '500 16px "Inter", system-ui, sans-serif';
      ctx.fillStyle = '#c8d0e0';
      ctx.fillText(banner.sub, W / 2, H * 0.38 + 36);
    }
    ctx.globalAlpha = 1;
  }

  function drawHud(t) {
    var p = run.power, def = POWERS[p.id];
    ctx.save();
    var g = ctx.createLinearGradient(0, 0, 0, 56);
    g.addColorStop(0, 'rgba(5, 7, 13, 0.85)'); g.addColorStop(1, 'rgba(5, 7, 13, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 56);
    ctx.textBaseline = 'middle';
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f4f6fb';
    ctx.fillText(run.score.toLocaleString('en'), 16, 22);
    if (run.streak.mult > 1) {
      var sw = ctx.measureText(run.score.toLocaleString('en')).width;
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillStyle = COLORS.amber;
      ctx.fillText('×' + run.streak.mult, 24 + sw, 23);
    }
    ctx.textAlign = 'center';
    ctx.font = '600 12px "Inter", system-ui, sans-serif';
    ctx.fillStyle = '#c8d0e0';
    ctx.fillText('SECTOR ' + run.sector.n, W / 2, 16);
    var prog = clamp(run.sector.t / TUNE.sector.length, 0, 1);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(W / 2 - 50, 28, 100, 3);
    ctx.fillStyle = '#10d9a1';
    ctx.fillRect(W / 2 - 50, 28, 100 * prog, 3);
    // Lives: small ships.
    for (var i = 0; i < Math.min(run.lives, 6); i++) {
      ctx.save();
      ctx.translate(W - 20 - i * 24, 22);
      ctx.rotate(-Math.PI / 2);
      ctx.scale(0.62, 0.62);
      paintPlayerShip(ctx, shipId, { thrusting: false, rapidFire: 0, missiles: 0 }, { t: t, rm: true });
      ctx.restore();
    }
    if (run.lives > 6) {
      ctx.textAlign = 'right'; ctx.font = '600 12px "Inter", sans-serif'; ctx.fillStyle = '#c8d0e0';
      ctx.fillText('+' + (run.lives - 6), W - 160, 22);
    }
    // Bottom: power meter left, weapons right.
    var by = H - 26;
    var g2 = ctx.createLinearGradient(0, H - 60, 0, H);
    g2.addColorStop(0, 'rgba(5, 7, 13, 0)'); g2.addColorStop(1, 'rgba(5, 7, 13, 0.85)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, H - 60, W, 60);
    var ready = p.charge >= TUNE.power.full && p.active === 0;
    ctx.textAlign = 'left';
    ctx.font = '700 11px "Inter", system-ui, sans-serif';
    ctx.fillStyle = def.color;
    var label = p.active > 0 ? def.name.toUpperCase() + ' · ' + Math.ceil(p.active) + 's'
      : ready ? def.name.toUpperCase() + ' · READY [Q]' : def.name.toUpperCase() + ' · ' + Math.floor(p.charge) + '%';
    ctx.fillText(label, 16, by - 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    roundRect(16, by - 2, 170, 8, 4); ctx.fill();
    var frac = p.active > 0 ? p.active / def.duration : p.charge / TUNE.power.full;
    if (frac > 0) {
      ctx.globalAlpha = ready && !reducedMotion ? 0.7 + 0.3 * Math.sin(t * 6) : 1;
      ctx.fillStyle = def.color;
      roundRect(16, by - 2, Math.max(8, 170 * frac), 8, 4); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'right';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    var items = [['3', 'RAY', run.rays, RAY_COLORS.light], ['2', 'MSL', run.missiles, COLORS.missile], ['1', 'NUKE', run.nukes, COLORS.buoyLight]];
    var x = W - 16;
    items.forEach(function (it) {
      var txt = it[1] + ' ' + it[2];
      ctx.fillStyle = it[2] > 0 ? it[3] : 'rgba(200, 208, 224, 0.35)';
      ctx.fillText(txt, x, by + 2);
      var w = ctx.measureText(txt).width;
      ctx.fillStyle = 'rgba(200, 208, 224, 0.5)';
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillText('[' + it[0] + ']', x - w / 2 + 10, by - 14);
      ctx.font = '600 12px "JetBrains Mono", monospace';
      x -= w + 22;
    });
    if (run.ship.rapid > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = COLORS.rapid;
      ctx.font = '700 11px "Inter", sans-serif';
      ctx.fillText('RAPID FIRE ' + Math.ceil(run.ship.rapid) + 's', W / 2, 44);
    }
    if (muted) {
      ctx.textAlign = 'center'; ctx.font = '500 10px "Inter", sans-serif'; ctx.fillStyle = 'rgba(200, 208, 224, 0.5)';
      ctx.fillText('SOUND OFF [M]', W / 2, H - 10);
    }
    ctx.restore();
  }

  function render(t, dt) {
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    if (shake > 0 && !reducedMotion) ctx.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
    drawBackground(t, dt);
    if (!run || mode === 'title') {
      drawPickers(t);
      return;
    }
    if (mode === 'over') drawPickers(t);
    drawClouds(t);
    drawShards(t);
    drawPickups(t);
    drawBuoys(t);
    drawMines(t);
    run.rocks.forEach(drawRock);
    drawAliens(t);
    drawBolts(t);
    drawSentinels(t);
    drawCrush(t);
    drawShots(t);
    drawMissiles();
    drawParticles(true);
    if (run.ship.alive) drawShip(run.ship, t);
    drawEffects();
    drawParticles(false);
    drawChrono();
    drawPhantom(t);
    drawPopups();
    drawBanner();
    drawHud(t);
  }

  // ── Loop ───────────────────────────────────────────────────────────
  var last = performance.now(), acc = 0, timeScale = 1; // timeScale: the lab's slow motion
  function frame(now) {
    requestAnimationFrame(frame); // first, so a fault below can't stop the loop
    var dt = Math.min(0.1, (now - last) / 1000) * timeScale;
    last = now;
    var t = now / 1000;
    sky.update(dt, mode === 'playing' ? 3 : 6);
    if (mode === 'playing') {
      acc += dt;
      while (acc >= STEP) { step(STEP); acc -= STEP; if (mode !== 'playing') break; }
      updateEffects(dt);
      audio.musicTick();
    } else {
      acc = 0;
      if (mode === 'over') updateEffects(dt);
    }
    try { render(t, mode === 'paused' ? 0 : dt); } catch (e) {
      // A drawing fault must never stop the game: report it once and carry on.
      if (!frame.failed) { frame.failed = true; console.error(e); }
    }
  }

  resize();
  showScreen('title');
  requestAnimationFrame(frame);

  // For automated checks only: a read-only peek and a few hooks.
  return {
    get mode() { return mode; },
    get run() { return run; },
    start: startRun,
    power: activatePower,
    nuke: useNuke,
    missiles: useMissiles,
    ray: useRay,
    lab: lab ? labHooks() : null
  };

  // The lab's controls (lab/index.html). TUNE and POWERS are the live tables:
  // what the lab changes there applies from the next use of each value.
  function labHooks() {
    function onShip(make) { if (run && mode === 'playing') make(run.ship); }
    return {
      tune: TUNE,
      powers: POWERS,
      get timeScale() { return timeScale; },
      set timeScale(v) { timeScale = clamp(+v || 1, 0.05, 4); },
      ship: function (id) { if (SHIP_ORDER.indexOf(id) >= 0 && mode !== 'playing' && mode !== 'paused') selectShip(id); },
      get shipId() { return shipId; },
      pause: pause,
      resume: resume,
      rock: function (size, material, x) {
        if (!run || mode !== 'playing') return;
        var sz = TUNE.rocks.sizes[size], k = speedScale();
        addRock(size, material, x == null ? rand(sz.radius, W - sz.radius) : x, -sz.radius - 10, rand(-30, 30),
          rand(sz.vMin, sz.vMax) * k);
      },
      alien: function (type) { if (run && mode === 'playing') spawnAlien(type); },
      buoy: function (kind, atShip) {
        onShip(function (s) {
          run.buoys.push({ id: nextId++, kind: kind, x: atShip ? s.x : rand(60, W - 60), y: atShip ? s.y : -24,
            timer: TUNE.buoy.life, tick: 0, pulled: null });
        });
      },
      pickup: function (kind, atShip) {
        onShip(function (s) { run.pickups.push({ id: nextId++, kind: kind, x: atShip ? s.x : rand(50, W - 50), y: atShip ? s.y : -20 }); });
      },
      clear: function () {
        if (!run) return;
        run.rocks.length = 0; run.aliens.length = 0; run.bolts.length = 0; run.mines.length = 0;
        run.buoys.length = 0; run.clouds.length = 0;
        audio.setAlien(false);
      }
    };
  }
}
