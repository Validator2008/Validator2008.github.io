/*
 * Shard Drift — entry module: mounts the game and runs it (input, modes,
 * simulation events, the loop and canvas rendering).
 *
 * Gameplay rules live in sim.js. The other pieces are modules:
 *   config.js          shared constants (FX, COLORS, materials, storage keys)
 *   storage.js         localStorage wrapper
 *   audio.js           synthesised sound effects and title music
 *   rocks.js           rock shapes and procedural textures
 *   template.js        the game's markup
 *   hud.js             score bar and action buttons
 *   leaderboard-ui.js  leaderboard panels (client: leaderboard.js)
 *   cockpit.js         live first-person view under the arena
 *   nuke.js            the nuke's explosion (shared by both views)
 *
 * All artwork is drawn procedurally on a canvas and all sound is synthesised
 * with the Web Audio API at runtime: there are no third-party assets.
 *
 * Usage: import { mount } from './game.js'; mount(containerElement) → { destroy() }
 * (also available as window.ShardDrift.mount).
 */
import './markdown.js';
import { Sim, T, W, H, README_URL, FX, COLORS, SHIP_SCALE, STORAGE_KEYS, MATERIALS, SURFACES } from './config.js';
import { storage } from './storage.js';
import { createAudio } from './audio.js';
import { makeNoise, bakeRockTexture, makeLumpyShape, makeRockShape } from './rocks.js';
import { TEMPLATE } from './template.js';
import { createHud } from './hud.js';
import { createLeaderboardUI } from './leaderboard-ui.js';
import { createCockpit } from './cockpit.js';
import { NUKE, createNuke, nukeState, fireColor, BLAST, createBlastFire, blastFireState, PLASMA, createPlasma, plasmaState, plasmaColor } from './nuke.js';
import { createSky } from './sky.js';
import { ALIEN_LOOKS, alienLook, paintAlienShip, paintBolt, paintMine, paintTractorBeam } from './aliens.js';
import { SHIP_ORDER, DEFAULT_SHIP, shipDesign, paintPlayerShip, paintMissile, paintSentinel } from './ships.js';
import { RAY_COLORS, paintRayCharge, paintRayBeam, paintRayEmblem, beamLevel, chargeShape } from './deathray.js';

// ── Mount ────────────────────────────────────────────────────────────────
export function mount(root) {
  if (!root) throw new Error('ShardDrift.mount: missing container');
  if (root.__shardDrift) root.__shardDrift.destroy(); // never two instances

  root.classList.add('sd-root');
  root.innerHTML = TEMPLATE;

  var listeners = new AbortController();
  var on = function (target, type, fn, opts) {
    opts = opts || {};
    opts.signal = listeners.signal;
    target.addEventListener(type, fn, opts);
  };
  var $ = function (sel) { return root.querySelector(sel); };

  var arena = $('.sd-arena');
  var canvas = $('.sd-canvas');
  var ctx = canvas.getContext('2d');
  var cockpitEl = $('.sd-cockpit');
  var hudBar = $('.sd-hud');
  var liveRegion = $('[data-live]');
  var overlays = {
    ready: $('[data-overlay="ready"]'),
    paused: $('[data-overlay="paused"]'),
    over: $('[data-overlay="over"]')
  };
  var hudUi = createHud(root);
  var pauseBtn = hudUi.pauseBtn;
  var muteBtn = $('[data-action="mute"]');
  var silentBtn = $('[data-action="silent"]');
  var fullBtn = $('[data-action="fullview"]');

  // State.
  var best = parseInt(storage.get(STORAGE_KEYS.best), 10) || 0;
  var muted = storage.get(STORAGE_KEYS.muted) === '1';
  // The pilot's ship design: picked on the title or game-over screen only,
  // so it can't change during a run (see the ship picker).
  var shipId = SHIP_ORDER.indexOf(storage.get(STORAGE_KEYS.ship)) >= 0 ? storage.get(STORAGE_KEYS.ship) : DEFAULT_SHIP;
  var audio = createAudio(muted);
  // Title music preference (on unless the player turned it off). Browsers
  // only allow sound after a user gesture, so it starts on the first click,
  // tap or key press on the page while the title screen is showing.
  var musicOn = storage.get(STORAGE_KEYS.music) !== '0';
  var mode = 'ready';          // 'ready' | 'playing' | 'paused' | 'over'
  var run = null;
  var rafId = 0;
  var lastFrame = 0;
  var destroyed = false;
  var pageHidden = document.visibilityState === 'hidden';
  var scale = 1, dpr = 1;
  var hudCache = {};
  var overlayOpenedAt = 0;

  // firePresses counts every new press of Fire (key or touch), so a tap
  // shorter than one frame still fires a shot. It only ever increases.
  var held = { left: false, right: false, thrust: false, fire: false, firePresses: 0 };
  var keyHeld = { left: false, right: false, thrust: false, fire: false };
  var touchHeld = { left: new Set(), right: new Set(), thrust: new Set(), fire: new Set() };

  // Effects.
  var reducedMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reducedMotion = !!(reducedMotionQuery && reducedMotionQuery.matches);
  var particles = [];
  var popups = [];
  var banner = null;          // { text, sub, time, max }
  var shake = 0;
  var cam = { x: 0, y: 0 };
  var rockShapes = new Map();
  var rockFlash = new Map(); // rock id → remaining flash time
  var missileBooms = [];     // short fireballs where missiles hit
  var lockFx = [];           // crosshair "lock-on" zoom per missile
  var missileTrailCarry = {};
  var lastAcid = -1e9;        // performance.now() of the last cloud hiss
  var blastFx = [];          // buoy and mine blasts drawn as fireballs (nuke.js); each has .st (this frame's state), .radius, .grow
  var shockRings = [];       // mine explosions' shock rings and flashes: { x, y, t, life, R, big }
  var nukeFx = null;
  var exhaustCarry = 0;
  // Chrono Drive's look: amt eases 0–1 with the effect (desaturation, star
  // streaks), ghosts are the afterimages behind the ship, rings the pulses
  // at its start ('in', closing on the ship) and end ('boom').
  // pre (0–1) builds the wormhole over the effect's last seconds; burst is
  // the exit back to normal time ({ x, y, t }).
  // enter is the black hole swallowing everything as it starts ({ t, specks }).
  var chrono = { amt: 0, ghosts: [], ghostCarry: 0, rings: [], pre: 0, preFired: false, burst: null, enter: null };
  var ghostSprites = {};     // shipId → cyan silhouette canvas
  // Gravity Crush's look: core (0–1) is the Mantis's core opening; on while
  // it compresses (t: seconds in, x, y: the ship); waves are the expanding
  // shockwaves; zap holds this frame's lightning paths (redrawn every few
  // frames so they flicker).
  var crush = { core: 0, on: false, t: 0, x: 0, y: 0, waves: [], zap: null, zapAge: 0 };
  // The Talon's Sentinels as drawn: one per turret, kept until it has
  // folded away (the sim forgets them when the power ends). Each is
  // { id, side, x, y (its post), fromX, fromY (where the ship launched it),
  //   t (age), aim, ammo, target (sim key), recoil, flash (1 → 0), barrel,
  //   off (seconds since it shut down, -1 while it runs) }.
  var sentry = [];
  var SENTRY_FX = { fly: 0.32, recoil: 0.1, flash: 0.07, fold: 0.5, ring: 0.4 };
  var SENTRY_GLOW = 'rgba(255, 179, 71, 0.6)', SENTRY_CORE = '#fff1d6'; // their rounds' tracers
  // Phantom Shift's look: amt (0–1) eases the parallel dimension in and
  // out; t is seconds into the shift (x, y: where the ship was as it
  // began). trail holds the specter's recent places ({ x, y, at }),
  // ghosts its afterimages ({ x, y, a, t }), blasts the detonations from
  // within ({ x, y, r, t, seed }), snap the return to normal time ({ x, y, t }).
  var phantom = { amt: 0, on: false, t: 0, x: 0, y: 0, trail: [], ghosts: [], ghostCarry: 0, blasts: [], snap: null };
  var PHANTOM_FX = { fadeIn: 0.3, fadeOut: 0.22, spread: 0.32, trail: 0.4, ghostEvery: 0.04, ghostLife: 0.36,
    blast: 0.8, snap: 0.55 };
  var MINT = '#7affd9';
  var POWER_GAINS = { nearMiss: 'NEAR MISS', closeMiss: 'CLOSE CALL', thread: 'THREADED', fastKill: 'TOP SPEED',
    nearKill: 'CLOSE KILL', closeKill: 'POINT BLANK', haloKill: 'HALO KILL', shieldAbsorb: 'SHIELD SOAK',
    chain: 'SHARPSHOOTER', longKill: 'LONG SHOT', alienKill: 'ALIEN DOWN',
    buoy: 'SALVAGE', buoyLate: 'LAST SECOND', shield: 'SHIELD', halo: 'HALO', shard: 'ENERGY' };
  // Shown under the kill's points.
  var KILL_GAINS = { fastKill: true, nearKill: true, closeKill: true, haloKill: true, longKill: true, alienKill: true };
  var POWER_COLORS = { chrono: COLORS.cyan, crush: '#ff5af0', sentinels: COLORS.amber, phantom: MINT };
  // What the voice says once a power is charged (default: "<name> ready.").
  var POWER_VOICE = { crush: 'Gravity Crush is ready.', sentinels: 'Sentinels are ready.', phantom: 'Phantom Shift is ready.' };
  var stars = FX.stars.map(function (layer) {
    var list = [];
    for (var i = 0; i < layer.count; i++) {
      list.push({ x: Math.random() * W, y: Math.random() * H, tw: Math.random() * Math.PI * 2 });
    }
    return { cfg: layer, list: list };
  });
  var decoRocks = makeDecoRocks();
  var sky = createSky({ W: W, H: H }); // the wave's planet or star (sky.js)
  sky.title();

  if (reducedMotionQuery) {
    on(reducedMotionQuery, 'change', function (e) { reducedMotion = e.matches; });
  }

  // ── Layout ─────────────────────────────────────────────────────────────
  function resize() {
    fitFullView();
    // The score bar's real height (it can wrap onto two rows), so the
    // arena's size leaves room for it.
    var hh = Math.round(hudBar.getBoundingClientRect().height) + 'px';
    if (root.style.getPropertyValue('--sd-hud-h') !== hh) root.style.setProperty('--sd-hud-h', hh);
    var rect = arena.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cockpit) cockpit.resize(cockpitEl.getBoundingClientRect().width, dpr);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    scale = rect.width / W;
    // Small arenas have no room for the title screen's top 10 beside the
    // card, so it moves onto the page under the game instead.
    root.classList.toggle('sd-board-on-page', rect.width < 760 && !fullView);
    if (mode !== 'playing') render(); // keep static screens drawn
  }

  // ── Full view ──────────────────────────────────────────────────────────
  // The game alone fills the screen: true full screen where the browser
  // allows it, otherwise the whole browser window (e.g. iPhone Safari).
  // The layout itself is CSS (.sd-full); the arena and cockpit canvases
  // follow through the ResizeObserver.
  var fullView = false;
  var inFullscreen = false; // we hold the browser's full screen
  function fullscreenElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function canFullscreen() {
    return !!((root.requestFullscreen || root.webkitRequestFullscreen) &&
      (document.fullscreenEnabled || document.webkitFullscreenEnabled));
  }
  function syncFullButton() {
    var label = fullView ? (canFullscreen() ? 'Leave full screen' : 'Back to the page')
      : (canFullscreen() ? 'Full screen' : 'Fill the browser window');
    fullBtn.setAttribute('aria-pressed', fullView ? 'true' : 'false');
    fullBtn.setAttribute('aria-label', label + ' (F)');
    fullBtn.title = label + ' (F)';
  }
  function setFullView(on) {
    if (on === fullView) return;
    fullView = on;
    root.classList.toggle('sd-full', on);
    document.documentElement.classList.toggle('sd-full-page', on);
    if (on && canFullscreen() && !fullscreenElement()) {
      try {
        var req = root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen();
        if (req && req.catch) req.catch(function () { /* refused: the window fill stays */ });
      } catch (err) { /* the window fill stays */ }
    } else if (!on && fullscreenElement() === root) {
      inFullscreen = false; // our own exit: no pause
      try {
        var ex = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
        if (ex && ex.catch) ex.catch(function () {});
      } catch (err) { /* nothing to undo */ }
    }
    syncFullButton();
    resize();
    if (!on) bringIntoView();
    announce(on ? 'Full view.' : 'Back to the page.');
  }
  // In full view on touch screens, the space under the cockpit for the
  // control row is measured rather than estimated, so the arena never
  // runs under the score bar nor the cockpit under the arena.
  var playEl = $('.sd-play');
  function fitFullView() {
    if (!fullView) { root.style.removeProperty('--sd-controls'); return; }
    var below = 0;
    if (/"left mid right"\s*$/.test(getComputedStyle(playEl).gridTemplateAreas || '')) {
      root.querySelectorAll('.sd-touch').forEach(function (el) {
        if (getComputedStyle(el).display !== 'none') below = Math.max(below, el.getBoundingClientRect().height);
      });
      if (below) below += parseFloat(getComputedStyle(playEl).rowGap) || 0;
    }
    var want = Math.ceil(below) + 'px';
    if (root.style.getPropertyValue('--sd-controls') !== want) root.style.setProperty('--sd-controls', want);
  }
  function onFullscreenChange() {
    if (fullscreenElement() === root) {
      inFullscreen = true;
    } else if (inFullscreen) {
      // Left full screen from the browser (Esc, a gesture): leave full view
      // too, pausing first so the jump in layout costs nothing.
      inFullscreen = false;
      if (mode === 'playing') pause('user');
      setFullView(false);
    }
  }
  on(document, 'fullscreenchange', onFullscreenChange);
  on(document, 'webkitfullscreenchange', onFullscreenChange);
  syncFullButton();

  var ro = null;
  if (window.ResizeObserver) {
    ro = new ResizeObserver(resize);
    ro.observe(arena);
    ro.observe(cockpitEl);
    ro.observe(hudBar);
  } else {
    on(window, 'resize', resize);
  }

  // ── Input ──────────────────────────────────────────────────────────────
  var KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'thrust', KeyW: 'thrust',
    Space: 'fire'
  };
  function keyAction(e) {
    if (KEYMAP[e.code]) return KEYMAP[e.code];
    // Fallbacks for environments without KeyboardEvent.code.
    switch (e.key) {
      case 'ArrowLeft': case 'a': case 'A': return 'left';
      case 'ArrowRight': case 'd': case 'D': return 'right';
      case 'ArrowUp': case 'w': case 'W': return 'thrust';
      case ' ': case 'Spacebar': return 'fire';
    }
    return null;
  }

  function syncHeld() {
    var wasFiring = held.fire;
    for (var k in keyHeld) held[k] = keyHeld[k] || touchHeld[k].size > 0;
    if (held.fire && !wasFiring && mode === 'playing') held.firePresses++;
  }

  function clearInputs() {
    for (var k in keyHeld) {
      keyHeld[k] = false;
      touchHeld[k].clear();
    }
    root.querySelectorAll('.sd-touch-btn.is-held').forEach(function (b) { b.classList.remove('is-held'); });
    syncHeld();
    audio.setThrust(false);
    audio.setAlien(false);
    audio.setShield(false);
    audio.rayStop();
    prox.level = 0;
  }

  // Keys are only captured while focus is inside the game, so the rest of
  // the page keeps normal scrolling and shortcuts.
  // Typing in a text field (the pilot name) is never a game control.
  function isTyping(e) {
    var t = e.target;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }
  on(root, 'keydown', function (e) {
    if (isTyping(e)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyF' || e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      if (!e.repeat) setFullView(!fullView);
      return;
    }
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (e.repeat) return;
      if (mode === 'playing') { e.preventDefault(); pause('user'); }
      else if (mode === 'paused') { e.preventDefault(); resume(); }
      return;
    }
    if (mode === 'playing' && (e.code === 'Digit1' || e.code === 'Numpad1' || e.key === '1')) {
      e.preventDefault();
      if (!e.repeat) triggerNuke();
      return;
    }
    if ((mode === 'playing' || mode === 'paused') && (e.code === 'KeyM' || e.key === 'm' || e.key === 'M')) {
      e.preventDefault();
      if (!e.repeat) {
        setMuted(!muted);
        announce(muted ? 'Sound off.' : 'Sound on.');
      }
      return;
    }
    if (mode === 'playing' && (e.code === 'Digit2' || e.code === 'Numpad2' || e.key === '2')) {
      e.preventDefault();
      if (!e.repeat) triggerMissile();
      return;
    }
    if (mode === 'playing' && (e.code === 'Digit3' || e.code === 'Numpad3' || e.key === '3')) {
      e.preventDefault();
      if (!e.repeat) triggerDeathRay();
      return;
    }
    if (mode === 'playing' && (e.code === 'KeyQ' || e.key === 'q' || e.key === 'Q')) {
      e.preventDefault();
      if (!e.repeat) triggerPower();
      return;
    }
    if (mode !== 'playing') {
      // A key still held (auto-repeating) from play must not activate the
      // overlay button that just received focus.
      if (e.repeat) e.preventDefault();
      return; // otherwise menus keep native button behaviour
    }
    // ↓ and S do nothing (there's no brake), but players reach for them:
    // swallow them so the page doesn't scroll mid-run.
    if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
      e.preventDefault();
      return;
    }
    var act = keyAction(e);
    if (!act) return;
    e.preventDefault();
    keyHeld[act] = true;
    syncHeld();
  });
  on(root, 'keyup', function (e) {
    if (isTyping(e)) return;
    var act = keyAction(e);
    if (!act) return;
    if (mode === 'playing') e.preventDefault();
    keyHeld[act] = false;
    syncHeld();
  });
  on(root, 'focusout', function (e) {
    if (!e.relatedTarget || !root.contains(e.relatedTarget)) {
      // Focus left the game: drop held keys so nothing sticks.
      for (var k in keyHeld) keyHeld[k] = false;
      syncHeld();
      root.classList.remove('sd-has-focus');
    }
  });
  on(root, 'focusin', function () { root.classList.add('sd-has-focus'); });
  on(window, 'blur', function () {
    clearInputs();
    if (mode === 'playing') pause('blur');
  });

  // Touch / pointer buttons: each pointer is tracked separately so turn,
  // thrust and fire can be held together.
  root.querySelectorAll('[data-hold]').forEach(function (btn) {
    var action = btn.getAttribute('data-hold');
    var release = function (e) {
      if (touchHeld[action].delete(e.pointerId)) {
        if (touchHeld[action].size === 0) btn.classList.remove('is-held');
        syncHeld();
      }
    };
    on(btn, 'pointerdown', function (e) {
      e.preventDefault();
      if (mode !== 'playing') return;
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      touchHeld[action].add(e.pointerId);
      btn.classList.add('is-held');
      syncHeld();
    });
    on(btn, 'pointerup', release);
    on(btn, 'pointercancel', release);
    on(btn, 'lostpointercapture', release);
    on(btn, 'contextmenu', function (e) { e.preventDefault(); });
    // Keyboard activation of a hold button should not do anything odd.
    on(btn, 'click', function (e) { e.preventDefault(); });
  });

  on(root, 'pointerdown', function (e) {
    if (e.pointerType === 'touch' || e.pointerType === 'pen') root.classList.add('sd-touch-mode');
  });
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
    root.classList.add('sd-touch-mode');
  }

  // Clicking the arena gives it keyboard focus without scrolling the page.
  on(arena, 'pointerdown', function (e) {
    if (e.target === arena || e.target === canvas) arena.focus({ preventScroll: true });
  });

  // Buttons.
  root.querySelectorAll('[data-action]').forEach(function (btn) {
    on(btn, 'click', function () {
      switch (btn.getAttribute('data-action')) {
        case 'play':
          // Ignore activations in the first moments after an overlay opens,
          // e.g. a Space press that was meant as Fire.
          if (performance.now() - overlayOpenedAt < 450) return;
          startRun();
          break;
        case 'rules': openRules(); break;
        case 'music': toggleTitleMusic(); break;
        case 'rules-close': closeRules(); break;
        case 'leaderboard': board.open(btn); break;
        case 'leaderboard-close': board.close(); break;
        case 'resume': resume(); break;
        case 'pause':
          if (mode === 'playing') pause('user');
          else if (mode === 'paused') resume();
          break;
        case 'mute': setMuted(!muted); break;
        case 'fullview':
          setFullView(!fullView);
          if (mode === 'playing' && !root.classList.contains('sd-touch-mode')) arena.focus({ preventScroll: true });
          break;
        case 'silent':
          setMuted(!muted);
          if (mode === 'playing' && !root.classList.contains('sd-touch-mode')) arena.focus({ preventScroll: true });
          break;
        case 'nuke':
          triggerNuke();
          if (mode === 'playing' && !root.classList.contains('sd-touch-mode')) arena.focus({ preventScroll: true });
          break;
        case 'missile':
          triggerMissile();
          if (mode === 'playing' && !root.classList.contains('sd-touch-mode')) arena.focus({ preventScroll: true });
          break;
        case 'deathray':
          triggerDeathRay();
          if (mode === 'playing' && !root.classList.contains('sd-touch-mode')) arena.focus({ preventScroll: true });
          break;
        case 'power':
          triggerPower();
          if (mode === 'playing' && !root.classList.contains('sd-touch-mode')) arena.focus({ preventScroll: true });
          break;
      }
    });
  });

  // ── Ship picker ────────────────────────────────────────────────────────
  // Four tiles on the title and game-over screens, each an animated ship.
  // A radio group: arrows move the choice, Tab leaves it. The choice is
  // saved and used from the next Play; there is no picker during a run.
  var pickerTiles = [];
  root.querySelectorAll('[data-ship-picker]').forEach(function (group) {
    SHIP_ORDER.forEach(function (id) {
      var d = shipDesign(id);
      var tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'sd-ship-tile';
      tile.setAttribute('role', 'radio');
      tile.setAttribute('data-ship', id);
      tile.setAttribute('aria-label', d.name + ', ' + d.role.toLowerCase());
      tile.innerHTML = '<canvas class="sd-ship-canvas" aria-hidden="true"></canvas>' +
        '<span class="sd-ship-name">' + d.name + '</span><span class="sd-ship-role">' + d.role + '</span>';
      on(tile, 'click', function () { selectShip(id); });
      on(tile, 'keydown', function (e) {
        var step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        var next = SHIP_ORDER[(SHIP_ORDER.indexOf(shipId) + step + SHIP_ORDER.length) % SHIP_ORDER.length];
        selectShip(next);
        group.querySelector('[data-ship="' + next + '"]').focus();
      });
      group.appendChild(tile);
      pickerTiles.push({ id: id, el: tile, canvas: tile.querySelector('canvas'), seed: Math.random() * 100 });
    });
  });
  function selectShip(id) {
    if (mode === 'playing' || mode === 'paused') return; // locked for the run
    shipId = id;
    storage.set(STORAGE_KEYS.ship, id);
    syncPicker();
  }
  function syncPicker() {
    pickerTiles.forEach(function (p) {
      var chosen = p.id === shipId;
      p.el.setAttribute('aria-checked', chosen ? 'true' : 'false');
      p.el.tabIndex = chosen ? 0 : -1;
      p.el.classList.toggle('is-selected', chosen);
    });
    // The controls list names the chosen ship's power.
    var pw = Sim.powerDef(shipId);
    root.querySelectorAll('[data-guide-power]').forEach(function (el) {
      el.textContent = shipDesign(shipId).name + ': ' + (pw ? pw.name : 'none yet');
    });
  }
  syncPicker();

  // Each tile: the ship at an angle, engines lit, nav lights and seams
  // animated, both missiles aboard; the selected one also shows its gun hot.
  function drawPicker(now) {
    var t = now / 1000, dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (var i = 0; i < pickerTiles.length; i++) {
      var p = pickerTiles[i], cv = p.canvas;
      if (!cv.offsetParent) continue;                       // overlay hidden
      var w = cv.clientWidth, h = cv.clientHeight;
      if (!w || !h) continue;
      var bw = Math.round(w * dpr), bh = Math.round(h * dpr);
      if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
      var g = cv.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(255, 255, 255, 0.45)';
      for (var k = 0; k < 14; k++) {
        var sx = ((k * 37.1 + p.seed * 9) % w + (reducedMotion ? 0 : (w - (t * 18 + k * 13) % w))) % w;
        g.fillRect(sx, (k * 23.7 + p.seed * 5) % h, 1, 1);
      }
      var sel = p.id === shipId;
      var ang = -0.3 + (reducedMotion ? 0 : Math.sin(t * 0.8 + p.seed) * 0.08);
      g.save();
      g.translate(w * 0.52, h * 0.5 + (reducedMotion ? 0 : Math.sin(t * 1.4 + p.seed) * 1.5));
      g.rotate(ang);
      var sc = Math.min(w / 46, h / 34);
      g.scale(sc, sc);
      paintPlayerShip(g, p.id, { thrusting: true, rapidFire: sel ? 1 : 0, missiles: 2 }, { t: t, rm: reducedMotion });
      g.restore();
    }
  }

  // ── Rules panel ────────────────────────────────────────────────────────
  // A modal <dialog> that drops down over the page and shows README.md,
  // fetched on first open and rendered by ShardDriftMarkdown.
  var rulesDialog = $('.sd-doc');
  var rulesBody = $('[data-doc-body]');
  var rulesBtn = $('[data-action="rules"]');
  var rulesState = 'idle'; // 'idle' | 'loading' | 'loaded'
  var rulesFetch = null;

  function openRules() {
    if (rulesDialog.open) return;
    if (typeof rulesDialog.showModal === 'function') rulesDialog.showModal();
    else rulesDialog.setAttribute('open', '');
    rulesBtn.setAttribute('aria-expanded', 'true');
    rulesBody.scrollTop = 0;
    rulesBody.focus({ preventScroll: true });
    loadRules();
  }
  function closeRules() {
    if (!rulesDialog.open) return;
    if (typeof rulesDialog.close === 'function') rulesDialog.close();
    else rulesDialog.removeAttribute('open');
  }
  on(rulesDialog, 'close', function () {
    rulesBtn.setAttribute('aria-expanded', 'false');
    if (mode === 'ready' && !destroyed) rulesBtn.focus({ preventScroll: true });
  });
  // Clicking the dimmed backdrop (the dialog box itself, outside its content) closes it.
  on(rulesDialog, 'click', function (e) {
    if (e.target !== rulesDialog) return;
    var r = rulesDialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeRules();
  });
  // In-document anchors scroll the panel instead of changing the page URL.
  on(rulesBody, 'click', function (e) {
    var a = e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!a) return;
    e.preventDefault();
    var target = rulesBody.querySelector('[id="sd-doc-' + a.getAttribute('href').slice(1) + '"]');
    if (target) {
      var top = target.getBoundingClientRect().top - rulesBody.getBoundingClientRect().top + rulesBody.scrollTop - 8;
      rulesBody.scrollTo({ top: top, behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  });

  function loadRules() {
    if (rulesState !== 'idle') return;
    var Md = globalThis.ShardDriftMarkdown;
    rulesState = 'loading';
    rulesBody.innerHTML = '<p class="sd-doc-status">Loading…</p>';
    rulesFetch = new AbortController();
    fetch(README_URL, { signal: rulesFetch.signal })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (text) {
        if (destroyed) return;
        if (!Md) throw new Error('renderer missing');
        rulesBody.innerHTML = Md.render(text, {
          idPrefix: 'sd-doc-',
          link: function (href) {
            if (href.charAt(0) === '#') return { href: '#' + href.slice(1) };
            return { href: new URL(href, README_URL).href, external: true };
          }
        });
        rulesState = 'loaded';
      })
      .catch(function () {
        if (destroyed) return;
        rulesState = 'idle'; // try again next time it opens
        rulesBody.innerHTML = '<p class="sd-doc-status">The rules couldn’t be loaded. ' +
          '<a href="' + README_URL + '" target="_blank" rel="noopener">Open README.md</a> instead.</p>';
      });
  }

  // ── Page lifecycle ─────────────────────────────────────────────────────
  on(document, 'visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      pageHidden = true;
      clearInputs();
      if (mode === 'playing') pause('hidden');
      audio.suspend();
      stopLoop();
    } else {
      pageHidden = false;
      if (mode === 'ready' && audio.musicPlaying) audio.ensure(); // title music carries on
      startLoop(); // paused runs render one frame and wait for Resume
    }
  });
  // Leaving the page (navigation, close, back/forward cache): stop the loop
  // and release audio. A restored page shows the paused overlay.
  on(window, 'pagehide', function () {
    if (mode === 'playing') pause('hidden');
    saveBest();
    clearInputs();
    stopLoop();
    audio.close();
    updateMusicButton();
  });
  on(window, 'pageshow', function (e) {
    if (e.persisted) {
      pageHidden = document.visibilityState === 'hidden';
      startLoop();
    }
  });

  // ── Modes ──────────────────────────────────────────────────────────────
  function showOverlay(name) {
    for (var k in overlays) overlays[k].hidden = k !== name;
    root.classList.toggle('sd-overlay-open', !!name);
    root.classList.toggle('sd-on-title', name === 'ready');
    overlayOpenedAt = name === 'ready' ? 0 : performance.now();
    if (name) {
      var primary = overlays[name].querySelector('.sd-primary');
      if (primary) primary.focus({ preventScroll: true });
    }
  }

  function announce(text) {
    liveRegion.textContent = '';
    // Separate tick so repeated messages are re-announced.
    setTimeout(function () { if (!destroyed) liveRegion.textContent = text; }, 30);
  }

  function startRun() {
    audio.ensure(); // inside the click gesture
    audio.musicStop(0.8); // title music fades out as the run begins
    run = Sim.createRun({ ship: shipId });
    board.startRun(); // the leaderboard's ticket for this run (leaderboard-ui.js)
    audio.chronoStop();
    audio.crushStop();
    chrono.amt = 0; chrono.ghosts.length = 0; chrono.rings.length = 0; chrono.pre = 0; chrono.burst = null; chrono.enter = null;
    crush.core = 0; crush.on = false; crush.waves.length = 0; crush.zap = null;
    sentry.length = 0;
    audio.phantomStop();
    resetPhantom();
    particles.length = 0;
    popups.length = 0;
    rockShapes.clear();
    rockFlash.clear();
    blastFx.length = 0;
    shockRings.length = 0;
    missileBooms.length = 0;
    lockFx.length = 0;
    missileTrailCarry = {};
    nukeFx = null;
    shake = 0;
    banner = null;
    clearInputs();
    sky.newRun();
    mode = 'playing';
    showOverlay(null);
    pauseBtn.textContent = 'Pause';
    pauseBtn.setAttribute('aria-label', 'Pause');
    arena.focus({ preventScroll: true });
    bringIntoView();
    handleEvents(run.events.splice(0));
    lastFrame = 0;
    startLoop();
  }

  // The arena is sized so the score bar, arena and cockpit view fit the
  // window together (the page's header scrolls away): if any of them is
  // cut off, scroll the game block to the top of the window.
  function bringIntoView() {
    if (fullView) return;
    var r = root.getBoundingClientRect();
    var header = document.querySelector('header'), top = 0;
    if (header && /sticky|fixed/.test(getComputedStyle(header).position)) top = header.getBoundingClientRect().bottom;
    if (r.top < top || r.bottom > window.innerHeight) {
      window.scrollBy({ top: r.top - top - 6, behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  }

  // Flat points for collecting a drop, shown under the item's own popup.
  function pickupPointsPopup(e) {
    if (!e.points) return;
    popups.push({ x: e.x, y: e.y + 54, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
  }
  function pointsNote(e) {
    return e.points ? e.points + ' points. ' : '';
  }

  function triggerNuke() {
    if (mode !== 'playing' || !run) return;
    if (Sim.useNuke(run)) handleEvents(run.events.splice(0));
  }

  function triggerMissile() {
    if (mode !== 'playing' || !run) return;
    if (Sim.launchMissile && Sim.launchMissile(run)) handleEvents(run.events.splice(0));
  }

  function triggerDeathRay() {
    if (mode !== 'playing' || !run) return;
    if (Sim.fireDeathRay(run)) handleEvents(run.events.splice(0));
  }

  // Q: the ship's super power, once charged.
  function triggerPower() {
    if (mode !== 'playing' || !run) return;
    if (Sim.activatePower(run)) handleEvents(run.events.splice(0));
  }

  // Restarts the ray's sound where it was (after a pause).
  function resumeRaySound() {
    var ray = run && run.ship.alive && run.ship.ray, dc = T.deathRay;
    if (!ray) return;
    if (ray.phase === 'charge') audio.rayCharge(dc.chargeTime, Math.min(0.99, ray.t / dc.chargeTime));
    else if (dc.fireTime - ray.t > 0.05) audio.rayFire(dc.fireTime - ray.t, false);
  }

  function pause(reason) {
    if (mode !== 'playing') return;
    mode = 'paused';
    clearInputs();
    audio.suspend();
    $('[data-text="pause-reason"]').textContent =
      reason === 'hidden' ? 'Paused while the tab was in the background.'
      : reason === 'blur' ? 'Paused because the window lost focus.'
      : 'The belt will wait for you.';
    updateMuteButton();
    pauseBtn.textContent = 'Resume';
    pauseBtn.setAttribute('aria-label', 'Resume');
    showOverlay('paused');
    announce('Paused');
  }

  function resume() {
    if (mode !== 'paused') return;
    audio.ensure();
    mode = 'playing';
    clearInputs();
    showOverlay(null);
    pauseBtn.textContent = 'Pause';
    pauseBtn.setAttribute('aria-label', 'Pause');
    arena.focus({ preventScroll: true });
    lastFrame = 0;
    if (run) run.accumulator = 0;
    resumeRaySound();
    startLoop();
  }

  function gameOver() {
    mode = 'over';
    clearInputs();
    audio.chronoStop();
    audio.crushStop();
    audio.phantomStop();
    var isNewBest = run.score > best;
    saveBest();
    $('[data-text="final"]').textContent = run.score.toLocaleString();
    $('[data-text="best"]').textContent = best.toLocaleString();
    $('[data-text="wave"]').textContent = String(run.wave);
    $('[data-text="newbest"]').hidden = !isNewBest || run.score === 0;
    showOverlay('over');
    announce('Run over. Final score ' + run.score + '. Personal best ' + best + '.');
    board.recordRun(run); // its score, and what it's made of (run.stats)
  }

  // ── Global leaderboard ─────────────────────────────────────────────────
  // Run over board, title top 10 and the top-100 panel (leaderboard-ui.js).
  var board = createLeaderboardUI(root, on, function () { return destroyed; });

  function saveBest() {
    if (run && run.score > best) {
      best = run.score;
      storage.set(STORAGE_KEYS.best, best);
    }
  }

  // ── Title music ────────────────────────────────────────────────────────
  var musicBtn = $('[data-action="music"]');
  var musicLabel = $('[data-text="music"]');

  function startTitleMusic() {
    if (mode !== 'ready' || !musicOn || muted || destroyed || pageHidden) return;
    if (!audio.ensure()) return;
    audio.musicStart();
    updateMusicButton();
  }
  function toggleTitleMusic() {
    if (audio.musicPlaying) {
      musicOn = false;
      audio.musicStop(0.4);
    } else {
      musicOn = true;
      if (muted) setMuted(false);
      startTitleMusic();
    }
    storage.set(STORAGE_KEYS.music, musicOn ? '1' : '0');
    updateMusicButton();
  }
  function updateMusicButton() {
    var playing = audio.musicPlaying;
    musicBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    musicLabel.textContent = playing ? 'Music on' : musicOn && !muted ? 'Play music' : 'Music off';
    musicBtn.setAttribute('aria-label', playing ? 'Title music on. Turn off' : 'Title music off. Turn on');
  }
  // First interaction anywhere on the page starts the music, except a press
  // of Play itself (that starts the game, which has no music).
  function onFirstGesture(e) {
    if (mode !== 'ready' || audio.musicPlaying || !musicOn || muted) return;
    var t = e.target;
    if (t && t.closest && t.closest('[data-action="play"], [data-action="music"]')) return;
    if (e.type === 'keydown') {
      if (e.key === 'Escape' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
      var a = document.activeElement;
      if (a && a.closest && a.closest('[data-action="play"]') && (e.key === 'Enter' || e.key === ' ')) return;
    }
    startTitleMusic();
  }
  on(window, 'pointerdown', onFirstGesture, { capture: true });
  on(window, 'keydown', onFirstGesture, { capture: true });

  function setMuted(m) {
    muted = m;
    storage.set(STORAGE_KEYS.muted, m ? '1' : '0');
    audio.setMuted(m);
    updateMuteButton();
    updateMusicButton();
  }
  function updateMuteButton() {
    muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    muteBtn.textContent = muted ? 'Unmute' : 'Mute';
    silentBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    silentBtn.title = muted ? 'Sounds are off. Switch them back on (M)' : 'Switch off all sounds (M)';
  }

  // ── Sim events → effects, sound, announcements ─────────────────────────
  function handleEvents(events) {
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      switch (e.type) {
        case 'shot':
          if (e.rapid) audio.rapidShot(); else audio.shot();
          break;
        case 'rockDamaged':
          audio.chip(e.material, e.x / W * 1.4 - 0.7);
          rockFlash.set(e.id, FX.chipFlash);
          sparks(e.x, e.y, FX.chipSparks, (MATERIALS[e.material] || MATERIALS.stone).spark);
          break;
        case 'ricochet':
          // The hit itself already sounded (chip or break): add the glance.
          audio.ricochet(e.count);
          glint(e.x, e.y, e.angle, (MATERIALS[e.material] || MATERIALS.stone).spark);
          break;
        case 'rockDestroyed':
          audio.impact(e.size, e.material, e.x / W * 1.4 - 0.7);
          rockFlash.delete(e.id);
          burst(e.x, e.y, e.vx, e.vy, FX.debris[e.size], 'rock', e.material);
          if (e.size === 'large') addShake(FX.shake.rock);
          rockShapes.delete(e.id);
          if (e.points) {
            popups.push({
              x: e.x, y: e.y, t: 0,
              text: '+' + e.points + (e.mult > 1 ? '  ×' + e.mult : ''),
              hot: e.mult > 1
            });
          }
          break;
        case 'shipDestroyed':
          audio.shipDestroyed();
          burst(e.x, e.y, e.vx * 0.3, e.vy * 0.3, FX.debris.ship, 'ship');
          addShake(FX.shake.ship);
          announce(e.lives > 0 ? 'Ship lost. ' + e.lives + (e.lives === 1 ? ' life' : ' lives') + ' left.' : 'Last ship lost.');
          break;
        case 'respawn':
          audio.respawn();
          break;
        case 'lifeGained':
          audio.lifeUp();
          popups.push({ x: e.x, y: e.y - 28, t: 0, text: 'EXTRA LIFE', hot: true, big: true });
          flashHud('sd-repair-gain');
          announce('Repair meter full. Extra life! You have ' + e.lives + ' lives.');
          break;
        case 'repairBonus':
          audio.bonus();
          popups.push({ x: e.x, y: e.y, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
          flashHud('sd-repair-gain');
          announce('Repair meter full at maximum lives. ' + e.points + ' bonus points.');
          break;
        case 'repairLost':
          flashHud('sd-repair-loss');
          break;
        case 'shieldDrop':
          audio.shieldDrop();
          announce(e.kind === 'halo'
            ? 'A kinetic halo dropped. Fly into it to equip it.'
            : 'A shield dropped. Fly into it to equip it.');
          break;
        case 'haloEquipped':
          audio.haloUp();
          popups.push({ x: e.x, y: e.y, t: 0, text: e.refill ? 'HALO RESTORED' : 'KINETIC HALO', hot: true, color: COLORS.halo });
          pickupPointsPopup(e);
          announce(pointsNote(e) + (e.refill ? 'Kinetic halo restored to ' + T.halo.count + ' diamonds.'
            : 'Kinetic halo equipped. ' + T.halo.count + ' orbiting diamonds each hit one rock.'));
          break;
        case 'haloHit':
          audio.haloHit();
          sparks(e.x, e.y, 12, COLORS.haloRim);
          sparks(e.x, e.y, 8, COLORS.halo);
          if (e.left === 0) announce('Kinetic halo spent.');
          break;
        case 'shieldEquipped':
          audio.shieldUp();
          popups.push({ x: e.x, y: e.y, t: 0, text: 'SHIELD', hot: true });
          pickupPointsPopup(e);
          announce(pointsNote(e) + 'Shield equipped. It absorbs one hit.');
          break;
        case 'shieldBonus':
          audio.bonus();
          popups.push({ x: e.x, y: e.y, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
          announce((e.kind === 'halo' ? 'Kinetic halo already full. ' : 'Shield already equipped. ') + e.points + ' points.');
          break;
        case 'shieldAbsorbed':
          audio.bzzzt();
          sparks(e.x, e.y, FX.debris.shield, COLORS.shieldArc);
          sparks(e.x, e.y, Math.round(FX.debris.shield / 2), COLORS.shield);
          addShake(FX.shake.rock * 1.5);
          announce('Shield absorbed the hit.');
          break;
        case 'buoySpawn':
          audio.buoyDrop();
          announce(e.kind === 'rapid'
            ? 'A rapid-fire buoy was dropped. Fly into it within ' + T.buoy.lifetime + ' seconds to overclock your gun.'
            : e.kind === 'missiles'
              ? 'A missile buoy was dropped. Fly into it within ' + T.buoy.lifetime + ' seconds to arm two homing missiles.'
              : e.kind === 'deathray'
                ? 'A death ray buoy was dropped. Fly into it within ' + T.buoy.lifetime + ' seconds to arm the death ray.'
                : 'A nuke buoy was dropped. Fly into it within ' + T.buoy.lifetime + ' seconds to collect a nuke.');
          break;
        case 'buoyTick':
          audio.buoyTick(e.secondsLeft <= 2);
          break;
        case 'buoyPicked':
          if (e.kind === 'missiles') {
            if (e.full) {
              audio.bonus();
              popups.push({ x: e.x, y: e.y, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
              announce('Missiles already full. ' + e.points + ' points.');
            } else {
              audio.missileUp();
              popups.push({ x: e.x, y: e.y, t: 0, text: e.refill ? 'MISSILES REFILLED' : 'HOMING MISSILES', hot: true, big: true, color: COLORS.missile });
              sparks(e.x, e.y, 16, COLORS.missile);
              pickupPointsPopup(e);
              announce(pointsNote(e) + (e.refill ? 'Missiles refilled to ' : 'Homing missiles armed: ') + e.missiles + '. Press 2 to launch.');
            }
          } else if (e.kind === 'deathray') {
            if (e.full) {
              audio.bonus();
              popups.push({ x: e.x, y: e.y, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
              announce('Death ray already full. ' + e.points + ' points.');
            } else {
              audio.missileUp();
              popups.push({ x: e.x, y: e.y, t: 0, text: e.deathRays > 1 ? 'DEATH RAY ×' + e.deathRays : 'DEATH RAY', hot: true, big: true, color: RAY_COLORS.light });
              sparks(e.x, e.y, 18, RAY_COLORS.light);
              pickupPointsPopup(e);
              announce(pointsNote(e) + 'Death ray armed: ' + e.deathRays + '. Press 3 to fire.');
            }
          } else if (e.kind === 'rapid') {
            audio.rapidUp();
            popups.push({ x: e.x, y: e.y, t: 0, text: e.refresh ? 'RAPID FIRE RESET' : 'RAPID FIRE', hot: true, big: true, color: COLORS.rapid });
            sparks(e.x, e.y, 18, COLORS.rapid);
            pickupPointsPopup(e);
            announce(pointsNote(e) + 'Rapid fire for ' + T.rapidFire.duration + ' seconds. Hold Fire for a continuous stream.');
          } else {
            audio.pickup();
            popups.push({ x: e.x, y: e.y, t: 0, text: 'NUKE +1', hot: true, big: true });
            pickupPointsPopup(e);
            announce(pointsNote(e) + 'Nuke collected. You have ' + e.nukes + '. Press 1 to use.');
          }
          break;
        case 'missileLaunch':
          audio.missileHiss();
          missilePuff(e.x, e.y, 8);
          announce('Missile away. ' + e.missiles + ' left.');
          break;
        case 'missileBoost':
          audio.missileBoost();
          missilePuff(e.x, e.y, 10);
          break;
        case 'missileLock':
          audio.missileLock();
          lockFx.push({ id: e.id, t: 0 });
          if (e.retarget) announce('Missile retargeting.');
          break;
        case 'missileHit':
          audio.blast();
          addShake(e.target === 'alien' ? FX.shake.ship * 0.6 : FX.shake.rock * 1.6);
          sparks(e.x, e.y, 22, COLORS.missile);
          sparks(e.x, e.y, 12, COLORS.missileNose);
          missilePuff(e.x, e.y, 12);
          missileBooms.push({ x: e.x, y: e.y, t: 0 });
          break;
        case 'missileFizzle':
          audio.missileFizzle();
          missilePuff(e.x, e.y, 10);
          break;
        case 'missilesLost':
          break;
        case 'rayCharge':
          audio.rayCharge(T.deathRay.chargeTime, 0);
          announce('Death ray charging. ' + e.deathRays + ' left.');
          break;
        case 'rayFire':
          audio.rayFire(T.deathRay.fireTime, true);
          addShake(FX.shake.ship * 0.8);
          rayFlashAt = performance.now();
          sparks(e.x, e.y, 14, RAY_COLORS.arc || RAY_COLORS.light);
          break;
        case 'rayHit': {
          var nowR = performance.now();
          if (nowR - lastRayHit > 60) { audio.rayHit(); lastRayHit = nowR; }
          sparks(e.x, e.y, e.target === 'rock' ? 10 : 16, RAY_COLORS.light);
          sparks(e.x, e.y, 6, '#ffffff');
          if (e.target === 'buoy' || e.target === 'pickup') announce('The death ray destroyed the ' + lootName(e.kind) + '.');
          break;
        }
        case 'rayEnd':
          break;
        case 'deathRayLost':
          audio.rayStop();
          break;
        case 'rapidFireEnd':
          if (e.reason === 'expired') {
            audio.rapidDown();
            announce('Rapid fire ended.');
          }
          break;
        case 'cloudSpawn':
          sparks(e.x, e.y, 6, COLORS.cloudSpeck);
          break;
        case 'cloudTouch': {
          // The corrosive hiss, at most every 0.12 s when many things touch at once.
          var nowA = performance.now();
          if (nowA - lastAcid > 120) { audio.acid(); lastAcid = nowA; }
          if (e.harmed) sparks(e.x, e.y, 5, COLORS.cloudSpeck);
          break;
        }
        case 'buoyExploded':
          audio.blast();
          addShake(FX.shake.ship * 0.7);
          burst(e.x, e.y, 0, 0, FX.debris.alien, 'alien');
          addBlastFire(e.x, e.y, T.buoy.blastRadius, T.buoy.blastDuration);
          break;
        case 'nuke':
          audio.nuke();
          addShake(FX.shake.ship);
          nukeFx = createNuke(e.x, e.y, W, H);
          nukeDebris(e.x, e.y);
          announce('Nuke away. ' + e.nukes + ' left.');
          break;
        case 'alienSpawn':
          if (e.alienType === 'hunter') audio.hunterAlert();
          announce('Alien ' + alienLook(e.alienType).name + ' incoming.' +
            (e.alienType === 'hunter' ? ' It is stalking you. Face it to drive it off.' : ''));
          break;
        case 'alienCharge':
          audio.hunterCharge();
          break;
        case 'boltFired':
          audio.boltFire();
          sparks(e.x, e.y, 6, '#ff4b5a');
          announce('Hunter fired.');
          break;
        case 'boltEnd':
          if (e.reason !== 'ship' && e.reason !== 'shield') {
            audio.boltPop();
            sparks(e.x, e.y, 10, '#ff4b5a');
            sparks(e.x, e.y, 5, '#ffd0d6');
          }
          if (e.reason === 'missile') announce('Missile intercepted the bolt.');
          else if (e.reason === 'ray') announce('The death ray burned the bolt.');
          else if (e.reason === 'halo') announce('Halo blocked the bolt.');
          break;
        case 'minePlanted':
          audio.minePlant();
          sparks(e.x, e.y, 5, '#f4a12a');
          if (e.first) announce('The Saboteur is laying mines. Keep clear, or shoot them.');
          break;
        case 'mineBeep':
          audio.mineBeep(e.loud);
          break;
        case 'mineWake':
          audio.mineWake();
          sparks(e.x, e.y, 6, '#ff4040');
          announce('Mine activated!');
          break;
        case 'minePull':
          break;
        case 'mineEnd':
          if (e.reason === 'ship' || e.reason === 'shield' || e.reason === 'grace') {
            // On the ship: a full explosion (the ship's own loss or the
            // shield's absorb plays on top).
            audio.mineBlast();
            addShake(FX.shake.ship);
            mineExplosion(e.x, e.y, true);
            if (e.reason === 'shield') announce('A mine went off on your shield. The shield is gone.');
          } else if (e.reason === 'expired') {
            sparks(e.x, e.y, 6, '#a27e76');
          } else {
            // Destroyed at a distance: a small one.
            audio.minePop();
            addShake(FX.shake.rock * 0.5);
            mineExplosion(e.x, e.y, false);
            if (e.reason === 'halo') announce('Halo destroyed a mine.');
          }
          break;
        case 'tractorBeam':
          audio.tractor();
          announce('Scavenger is stealing the ' + lootName(e.kind) + '!');
          break;
        case 'buoyStolen':
          audio.stolen();
          sparks(e.x, e.y, 10, '#ff4838');
          popups.push({ x: e.x, y: e.y, t: 0, text: 'STOLEN' });
          announce('Scavenger stole the ' + lootName(e.kind) + '. Shoot it down to get it back.');
          break;
        case 'alienLeft':
          if (e.cargo) announce('The Scavenger escaped with the ' + lootName(e.cargo) + '.');
          break;
        case 'tractorLost':
          audio.tractorStop();
          break;
        case 'alienLeaving':
          announce('Alien ' + alienLook(e.alienType).name + ' is withdrawing.');
          break;
        case 'alienDestroyed':
          audio.alienDestroyed();
          burst(e.x, e.y, e.vx, e.vy, FX.debris.alien, 'alien', currentLook(e.alienType, e.cargo));
          if (e.cargo) announce('Scavenger down. The stolen ' + lootName(e.cargo) + ' is free again.');
          if (e.points) {
            popups.push({ x: e.x, y: e.y, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
            announce('Alien ' + alienLook(e.alienType).name + ' destroyed. ' + e.points + ' bonus points.');
          }
          break;
        case 'waveClear':
          audio.waveClear();
          banner = { text: 'Wave ' + e.wave + ' clear', sub: 'Next wave incoming', t: 0, max: T.waves.clearDelay };
          announce('Wave ' + e.wave + ' clear.');
          break;
        case 'waveStart':
          sky.wave(e.wave);
          banner = { text: 'Wave ' + e.wave, sub: e.rocks + ' large rocks', t: 0, max: FX.waveBannerTime };
          if (e.wave > 1) announce('Wave ' + e.wave + ' begins.');
          break;
        case 'powerGain':
          var gainWord = POWER_GAINS[e.reason];
          if (gainWord) {
            // A kill's reward sits under its points; the rest above the ship.
            var gy = KILL_GAINS[e.reason] ? e.y + 26 : e.y - (e.reason === 'buoyLate' ? 52 : 34);
            popups.push({ x: e.x, y: gy, t: 0, text: gainWord + ' +' + e.amount + '%', hot: true, color: powerColor() });
          }
          break;
        case 'powerReady':
          audio.powerReady(POWER_VOICE[e.id] || e.name + ' ready.');
          flashHud('sd-power-flash');
          if (run.ship.alive) popups.push({ x: run.ship.x, y: run.ship.y - 40, t: 0, text: e.name.toUpperCase() + ' READY', hot: true, big: true, color: powerColor() });
          announce((POWER_VOICE[e.id] || e.name + ' ready.') + ' Press Q.');
          break;
        case 'crushWave':
          // The shockwave: rings, flash, a punch of the view, sparks on every
          // target it hits.
          crush.waves.push(createPlasma(e.x, e.y, crushReach()));
          shake = Math.max(shake, 12);
          sparks(e.x, e.y, 30, '#c58cff');
          sparks(e.x, e.y, 16, '#ffffff');
          for (var ch = 0; ch < e.hits.length; ch++) sparks(e.hits[ch].x, e.hits[ch].y, 8, '#ff5af0');
          break;
        case 'crushCatch':
          // Something flew into the sphere: a bolt lashes out to it.
          if (run.ship.alive) {
            audio.crushZap(Math.max(-1, Math.min(1, Sim.wrapDelta(e.x - run.ship.x, W) / 200)));
            sparks(e.x, e.y, 8, '#e0a0ff');
          }
          break;
        case 'phantomMark':
          audio.phantomMark(e.n, panAt(e.x));
          sparks(e.x, e.y, 12, MINT);
          sparks(e.x, e.y, 5, '#ffffff');
          break;
        case 'phantomBlast':
          // Time returns: each marked target blows up from within.
          phantom.snap = { x: e.x, y: e.y, t: 0 };
          for (var pb = 0; pb < e.hits.length; pb++) {
            var hb = e.hits[pb];
            phantom.blasts.push({ x: hb.x, y: hb.y, r: hb.r, t: 0, seed: hb.id * 2.39 });
            sparks(hb.x, hb.y, 14, MINT);
            sparks(hb.x, hb.y, 8, '#ffffff');
          }
          audio.phantomBlast(e.hits.length);
          shake = Math.max(shake, e.hits.length ? 11 : 4);
          break;
        case 'shardPicked':
          audio.shard(panAt(e.x));
          sparks(e.x, e.y, 7, MINT);
          break;
        case 'sentinelShot':
          var so = sentryById(e.id);
          if (so) { so.recoil = 1; so.flash = 1; so.barrel = e.barrel; so.aim = e.angle; so.ammo = e.ammo; }
          audio.sentinelShot(panAt(e.x));
          muzzleSparks(e.x, e.y, e.angle, 5, COLORS.amber);
          break;
        case 'sentinelSpent':
          var sp0 = sentryById(e.id);
          if (sp0 && sp0.off < 0) {
            sp0.off = 0; sp0.ammo = 0;
            audio.sentinelDown(panAt(e.x));
            sparks(e.x, e.y, 6, COLORS.amberDeep);
          }
          break;
        case 'powerStart':
          if (e.id === 'phantom') {
            resetPhantom();
            phantom.on = true; phantom.x = e.x; phantom.y = e.y;
            audio.phantomStart(e.duration);
            audio.setAlienHush(true);
            sparks(e.x, e.y, 18, MINT);
          }
          if (e.id === 'sentinels') {
            var sdef = Sim.powerDef('talon');
            sentry = e.sentinels.map(function (o) {
              return { id: o.id, side: o.side, x: o.x, y: o.y, fromX: e.x, fromY: e.y, t: 0, aim: e.angle,
                ammo: sdef.shots, target: null, recoil: 0, flash: 0, barrel: 1, off: -1 };
            });
            audio.sentinelDeploy(e.sentinels.map(function (o) { return o.side; }), SENTRY_FX.fly);
            sparks(e.x, e.y, 10, COLORS.amber);
          }
          if (e.id === 'crush') {
            audio.crushStart(e.duration, e.targets ? e.targets.length : 0);
            crush.on = true; crush.t = 0; crush.x = e.x; crush.y = e.y; crush.zap = null; crush.specks = makeCrushSpecks();
          }
          if (e.id === 'chrono') {
            audio.chronoStart(e.duration);
            audio.setAlienHush(true);
            chrono.enter = { t: 0, x: e.x, y: e.y, specks: makeSpecks() };
            chrono.ghosts.length = 0;
            chrono.preFired = false;
          }
          announce(e.name + ' engaged.');
          break;
        case 'powerEnd':
          if (e.id === 'phantom') {
            phantom.on = false;
            audio.setAlienHush(false);
            if (e.reason !== 'expired') audio.phantomStop();
          }
          if (e.id === 'sentinels') {
            var folded = 0;
            sentry.forEach(function (o) { if (o.off < 0) { o.off = 0; folded++; } });
            if (folded) audio.sentinelDown(0);
          }
          if (e.id === 'crush') {
            crush.on = false;
            audio.crushEnd(e.reason === 'expired');
          }
          if (e.id === 'chrono') {
            var boom = e.reason === 'expired';
            audio.chronoEnd(boom);
            audio.setAlienHush(false);
            if (boom) {
              // Out of the wormhole: flash, zoom punch, rays, rings, sparks.
              chrono.rings.push({ x: e.x, y: e.y, t: 0, kind: 'boom' });
              chrono.burst = { x: e.x, y: e.y, t: 0 };
              shake = Math.max(shake, 9);
              sparks(e.x, e.y, 26, COLORS.cyan);
              sparks(e.x, e.y, 18, '#ffffff');
              sparks(e.x, e.y, 12, '#c58cff');
            }
          }
          break;
        case 'gameOver':
          // handled after the step loop
          break;
      }
    }
  }

  function particleBudget(n) {
    return Math.max(1, Math.round(n * (reducedMotion ? FX.reducedParticleScale : 1)));
  }

  function addParticle(p) {
    if (particles.length >= FX.maxParticles) particles.shift();
    particles.push(p);
  }

  // A cone of sparks out of a muzzle along `angle`.
  function muzzleSparks(x, y, angle, count, color) {
    var n = particleBudget(count);
    for (var i = 0; i < n; i++) {
      var a = angle + (Math.random() - 0.5) * 0.7, sp = 90 + Math.random() * 160, life = 0.08 + Math.random() * 0.12;
      addParticle({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life, max: life,
        size: 1.1, shard: false, rot: 0, spin: 0, color: color, drag: 6 });
    }
  }

  function sparks(x, y, count, color) {
    var n = particleBudget(count);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 140, life = 0.18 + Math.random() * 0.2;
      addParticle({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life, max: life,
        size: 1.2, shard: false, rot: 0, spin: 0, color: color, drag: 4 });
    }
  }

  // A short fan of sparks thrown along a ricochet's new heading.
  function glint(x, y, angle, color) {
    var n = particleBudget(6);
    for (var i = 0; i < n; i++) {
      var a = angle + (Math.random() - 0.5) * 0.9, sp = 120 + Math.random() * 160, life = 0.12 + Math.random() * 0.14;
      addParticle({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life, max: life,
        size: 1.1, shard: false, rot: 0, spin: 0, color: color, drag: 5 });
    }
  }

  // A fireball (nuke.js) whose edge grows to radius over grow seconds, then
  // cools to smoke.
  function addBlastFire(x, y, radius, grow) {
    var bf = createBlastFire(x, y);
    bf.fireColor = fireColor;
    bf.radius = radius;
    bf.grow = grow;
    bf.st = blastFireState(bf, radius, grow, reducedMotion);
    blastFx.push(bf);
    return bf;
  }

  // Burning embers flung out of an explosion, slowing as they cool.
  function embers(x, y, count, speed) {
    var colors = ['#fff4d6', '#ffd27a', '#ff9a3c', '#ff5a2a'];
    var n = particleBudget(count);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = speed * (0.35 + Math.random() * 0.65), life = 0.35 + Math.random() * 0.6;
      addParticle({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life, max: life,
        size: 1 + Math.random() * 1.3, shard: false, rot: 0, spin: 0, color: colors[i % colors.length], drag: 2.2 });
    }
  }

  // A mine exploding. big: it went off on the ship (a full blast: flash,
  // shock ring, fireball, hull plates and embers); otherwise it was
  // destroyed at a distance (the same, much smaller).
  var MINE_DEBRIS = { body: '#54434a', light: '#ff6946', core: '#ffe5ab' };
  function mineExplosion(x, y, big) {
    addBlastFire(x, y, big ? 60 : 24, big ? 0.3 : 0.16);
    shockRings.push({ x: x, y: y, t: 0, life: big ? 0.5 : 0.3, R: big ? 130 : 48, big: big });
    burst(x, y, 0, 0, big ? 26 : 10, 'alien', MINE_DEBRIS);
    embers(x, y, big ? 46 : 16, big ? 420 : 220);
    sparks(x, y, big ? 14 : 6, '#ffffff');
  }

  // The shock rings: a thin bright ring racing out and fading, over a brief
  // white-orange flash at the centre.
  function drawShockRings() {
    for (var i = 0; i < shockRings.length; i++) {
      var r = shockRings[i], u = r.t / r.life;
      var R = r.R * (1 - Math.pow(1 - u, 2.2));
      forWrapped(r.x, r.y, r.R + 8, function (x, y) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        if (u < 0.35) {
          var fa = (1 - u / 0.35) * (reducedMotion ? 0.35 : 0.8), fr = r.R * (r.big ? 0.45 : 0.4);
          var fl = ctx.createRadialGradient(x, y, 0, x, y, fr);
          fl.addColorStop(0, 'rgba(255, 250, 235, ' + fa + ')');
          fl.addColorStop(0.4, 'rgba(255, 190, 110, ' + (fa * 0.6) + ')');
          fl.addColorStop(1, 'rgba(255, 120, 60, 0)');
          ctx.fillStyle = fl;
          ctx.beginPath(); ctx.arc(x, y, fr, 0, Math.PI * 2); ctx.fill();
        }
        // The pressure front: a soft band, brightest at its leading edge,
        // thinning and fading as it spreads.
        var a = Math.pow(1 - u, 1.4), th = (r.big ? 0.32 : 0.38) * R + 2, out = R + 1.5;
        if (R > 2 && a > 0.01) {
          var sg = ctx.createRadialGradient(x, y, Math.max(0, out - th), x, y, out);
          sg.addColorStop(0, 'rgba(255, 150, 90, 0)');
          sg.addColorStop(0.7, 'rgba(255, 170, 110, ' + (0.16 * a) + ')');
          sg.addColorStop(0.93, 'rgba(255, 236, 210, ' + (0.55 * a) + ')');
          sg.addColorStop(1, 'rgba(255, 236, 210, 0)');
          ctx.fillStyle = sg;
          ctx.beginPath(); ctx.arc(x, y, out, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      });
    }
  }

  function burst(x, y, vx, vy, count, kind, material) {
    var mat = MATERIALS[material] || MATERIALS.stone;
    var n = particleBudget(count);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 40 + Math.random() * (kind === 'ship' ? 220 : 160);
      var isShard = Math.random() < 0.55;
      var color;
      if (kind === 'alien') {
        // A buoy blast has no type and keeps the violet buoy colours.
        // material is the alien type, or a look object (a loaded Scavenger).
        var look = typeof material === 'object' ? material
          : material ? alienLook(material) : { body: COLORS.alien, core: COLORS.alienCore, light: COLORS.alienLight };
        color = isShard ? look.body : (Math.random() < 0.5 ? look.core : look.light);
      }
      else if (kind === 'ship') color = isShard ? COLORS.copper : (Math.random() < 0.5 ? COLORS.cyan : COLORS.copperLight);
      else color = isShard
        ? 'hsl(' + mat.hue + ', ' + mat.sat + '%, ' + (mat.lMin + 4 + Math.random() * mat.lRange * 0.7) + '%)'
        : (Math.random() < 0.7 ? mat.seam : mat.spark);
      var life = 0.35 + Math.random() * (kind === 'ship' ? 0.9 : 0.5);
      addParticle({
        x: x, y: y,
        vx: vx * 0.4 + Math.cos(a) * sp,
        vy: vy * 0.4 + Math.sin(a) * sp,
        life: life, max: life,
        size: isShard ? 1.6 + Math.random() * 2.6 : 1 + Math.random() * 1.2,
        shard: isShard,
        rot: Math.random() * 6, spin: (Math.random() - 0.5) * 12,
        color: color, drag: 1.6
      });
    }
  }

  // Embers thrown out by a nuke (its smoke is the cooling fireball).
  function nukeDebris(x, y) {
    var colors = ['#fff4d6', '#ffd27a', '#ff9a3c', '#ff5a2a'];
    var n = particleBudget(70);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 220 + Math.random() * 560, life = 0.5 + Math.random() * 0.9;
      addParticle({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life, max: life,
        size: 1.3 + Math.random() * 1.4, shard: false, rot: 0, spin: 0, color: colors[i % colors.length], drag: 1.3 });
    }
  }

  function addShake(amount) {
    if (reducedMotion) return;
    shake = Math.min(14, shake + amount);
  }

  function emitExhaust(dt) {
    var s = run.ship;
    if (!s.alive || !s.thrusting) { exhaustCarry = 0; return; }
    exhaustCarry += FX.exhaustRate * (reducedMotion ? FX.reducedParticleScale : 1) * dt;
    var cos = Math.cos(s.angle), sin = Math.sin(s.angle), d = shipDesign(shipId);
    while (exhaustCarry >= 1) {
      exhaustCarry -= 1;
      for (var e = 0; e < d.engines.length; e++) {
        // Nozzle exit in ship-local coords, from the design.
        var lx = d.engines[e][0] * SHIP_SCALE, ly = d.engines[e][1] * SHIP_SCALE;
        var x = s.x + lx * cos - ly * sin;
        var y = s.y + lx * sin + ly * cos;
        var spread = (Math.random() - 0.5) * 0.35;
        var sp = 120 + Math.random() * 60;
        addParticle({
          x: x, y: y,
          vx: s.vx - Math.cos(s.angle + spread) * sp,
          vy: s.vy - Math.sin(s.angle + spread) * sp,
          life: 0.22, max: 0.22, size: 1.6, shard: false, exhaust: true,
          rot: 0, spin: 0, color: d.exhaust, drag: 3
        });
      }
    }
  }

  function missilePuff(x, y, count) {
    var n = Math.max(1, Math.round(count * (reducedMotion ? FX.reducedParticleScale : 1)));
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 15 + Math.random() * 45;
      addParticle({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.5 + Math.random() * 0.3, max: 0.8, size: 2.6 + Math.random() * 2,
        shard: false, exhaust: true, smoke: true, rot: 0, spin: 0, color: COLORS.smoke, drag: 2.5
      });
    }
  }

  // Flame and smoke behind boosting missiles.
  function emitMissileTrails(dt) {
    var live = {}, list = run.missiles || [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      live[m.id] = true;
      if (m.phase !== 'boost') continue;
      var c = (missileTrailCarry[m.id] || 0) + 90 * (reducedMotion ? FX.reducedParticleScale : 1) * dt;
      var bx = m.x - Math.cos(m.angle) * 9, by = m.y - Math.sin(m.angle) * 9;
      while (c >= 1) {
        c -= 1;
        var flame = Math.random() < 0.45;
        var j = (Math.random() - 0.5) * 0.5;
        var sp = 40 + Math.random() * 60;
        addParticle({
          x: bx + (Math.random() - 0.5) * 3, y: by + (Math.random() - 0.5) * 3,
          vx: -Math.cos(m.angle + j) * sp * (flame ? 1.6 : 0.4),
          vy: -Math.sin(m.angle + j) * sp * (flame ? 1.6 : 0.4),
          life: flame ? 0.16 : 0.55, max: flame ? 0.16 : 0.55,
          size: flame ? 2 : 2.4 + Math.random() * 1.6, shard: false, exhaust: true, smoke: !flame,
          rot: 0, spin: 0, color: flame ? COLORS.amber : COLORS.smoke, drag: flame ? 3 : 2
        });
      }
      missileTrailCarry[m.id] = c;
    }
    for (var k in missileTrailCarry) if (!live[k]) delete missileTrailCarry[k];
  }

  var alienTrailCarry = 0;
  function emitAlienTrail(dt) {
    var a = run.alien;
    if (!a) { alienTrailCarry = 0; return; }
    alienTrailCarry += FX.alienTrailRate * (reducedMotion ? FX.reducedParticleScale : 1) * dt;
    while (alienTrailCarry >= 1) {
      alienTrailCarry -= 1;
      addParticle({
        x: a.x - Math.cos(a.heading) * 10 + (Math.random() - 0.5) * 6,
        y: a.y - Math.sin(a.heading) * 10 + (Math.random() - 0.5) * 6,
        vx: -a.vx * 0.2, vy: -a.vy * 0.2,
        life: 0.45, max: 0.45, size: 1.8, shard: false, exhaust: true,
        rot: 0, spin: 0, color: currentLook(a.type, a.cargo).dot, drag: 2
      });
    }
  }

  function updateEffects(dt) {
    // Under Chrono Drive the world's debris drifts slowly too; the ship's
    // own exhaust does not.
    var wscale = run && mode === 'playing' ? Sim.worldScale(run) : 1;
    updateChrono(dt);
    updateCrush(dt);
    updateSentry(dt);
    updatePhantom(dt);
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      var pdt = p.exhaust ? dt : dt * wscale;
      p.life -= pdt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      var d = Math.exp(-p.drag * pdt);
      p.vx *= d; p.vy *= d;
      p.x = Sim.wrapCoord(p.x + p.vx * pdt, W);
      p.y = Sim.wrapCoord(p.y + p.vy * pdt, H);
      p.rot += p.spin * pdt;
    }
    for (i = popups.length - 1; i >= 0; i--) {
      popups[i].t += dt;
      if (popups[i].t >= FX.popupTime) popups.splice(i, 1);
    }
    for (i = missileBooms.length - 1; i >= 0; i--) {
      missileBooms[i].t += dt;
      if (missileBooms[i].t > 0.45) missileBooms.splice(i, 1);
    }
    for (i = lockFx.length - 1; i >= 0; i--) {
      lockFx[i].t += dt;
      if (lockFx[i].t > 0.35) lockFx.splice(i, 1);
    }
    for (i = blastFx.length - 1; i >= 0; i--) {
      blastFx[i].t += dt;
      if (blastFx[i].t > blastFx[i].grow + BLAST.cool) blastFx.splice(i, 1);
    }
    for (i = shockRings.length - 1; i >= 0; i--) {
      shockRings[i].t += dt;
      if (shockRings[i].t > shockRings[i].life) shockRings.splice(i, 1);
    }
    if (nukeFx) {
      nukeFx.t += dt;
      if (nukeFx.t > NUKE.total) nukeFx = null;
    }
    rockFlash.forEach(function (v, id) {
      if (v - dt <= 0) rockFlash.delete(id); else rockFlash.set(id, v - dt);
    });
    if (banner) {
      banner.t += dt;
      if (banner.t >= banner.max) banner = null;
    }
    shake = Math.max(0, shake - FX.shake.decay * dt * Math.max(1, shake * 0.5));
    if (run && run.ship.alive && !reducedMotion) {
      cam.x += run.ship.vx * dt;
      cam.y += run.ship.vy * dt;
    } else if (!run && !reducedMotion) {
      cam.x += 6 * dt; // gentle drift behind the ready screen
      cam.y += 2 * dt;
    }
  }

  // Chrono Drive's look over time: the fade in and out, an afterimage
  // dropped every ghostEvery seconds while the ship flies, and the rings.
  // Gravity Crush over time: the core opens fast and closes slowly after
  // the wave; the lightning is re-struck every zapEvery seconds.
  var CRUSH_FX = { open: 0.18, close: 0.8, zapEvery: 0.05, pinch: 0.06, punch: 0.08, popTime: 0.14, implode: 0.14, specks: 70 };
  // ── Phantom Shift (Corsair) ──────────────────────────────────────────────
  function resetPhantom() {
    phantom.amt = 0; phantom.on = false; phantom.t = 0; phantom.trail.length = 0; phantom.ghosts.length = 0;
    phantom.ghostCarry = 0; phantom.blasts.length = 0; phantom.snap = null;
  }
  function phantomDuration() { var d = Sim.powerDef('corsair'); return d ? d.duration : 3; }
  // Follows the specter (Sim.phantomAt): its trail and afterimages while
  // it is out; ages the blasts and the snap.
  function updatePhantom(dt) {
    var on = phantom.on && run && run.power && run.power.phantom;
    phantom.amt = on ? Math.min(1, phantom.amt + dt / PHANTOM_FX.fadeIn) : Math.max(0, phantom.amt - dt / PHANTOM_FX.fadeOut);
    var now = performance.now() / 1000, i;
    if (on) {
      phantom.t += dt;
      var sp = Sim.phantomAt(run);
      if (sp && sp.out) {
        phantom.trail.push({ x: sp.x, y: sp.y, at: now });
        phantom.ghostCarry += dt;
        while (phantom.ghostCarry >= PHANTOM_FX.ghostEvery) {
          phantom.ghostCarry -= PHANTOM_FX.ghostEvery;
          phantom.ghosts.push({ x: sp.x, y: sp.y, a: sp.angle, t: 0 });
        }
      }
    }
    while (phantom.trail.length && now - phantom.trail[0].at > PHANTOM_FX.trail) phantom.trail.shift();
    for (i = phantom.ghosts.length - 1; i >= 0; i--) {
      phantom.ghosts[i].t += dt;
      if (phantom.ghosts[i].t >= PHANTOM_FX.ghostLife) phantom.ghosts.splice(i, 1);
    }
    for (i = phantom.blasts.length - 1; i >= 0; i--) {
      phantom.blasts[i].t += dt;
      if (phantom.blasts[i].t >= PHANTOM_FX.blast) phantom.blasts.splice(i, 1);
    }
    if (phantom.snap) {
      phantom.snap.t += dt;
      if (phantom.snap.t >= PHANTOM_FX.snap) phantom.snap = null;
    }
  }

  // ── Sentinels (Talon) ────────────────────────────────────────────────────
  function sentryById(id) {
    for (var i = 0; i < sentry.length; i++) if (sentry[i].id === id) return sentry[i];
    return null;
  }
  function panAt(x) { return Math.max(-1, Math.min(1, x / W * 1.6 - 0.8)); }
  // Follows the sim's turrets (aim, rounds, target); a shut-down one folds
  // up and is dropped once it has.
  function updateSentry(dt) {
    var live = run && run.power && run.power.sentinels;
    for (var i = sentry.length - 1; i >= 0; i--) {
      var o = sentry[i];
      o.t += dt;
      o.recoil = Math.max(0, o.recoil - dt / SENTRY_FX.recoil);
      o.flash = Math.max(0, o.flash - dt / SENTRY_FX.flash);
      if (o.off >= 0) {
        o.off += dt;
        o.target = null;
        if (o.off >= SENTRY_FX.fold) sentry.splice(i, 1);
        continue;
      }
      if (live) {
        for (var j = 0; j < live.length; j++) {
          if (live[j].id !== o.id) continue;
          o.aim = live[j].aim; o.ammo = live[j].ammo; o.target = live[j].target;
        }
      }
    }
  }

  function powerColor() { return (run && run.power && POWER_COLORS[run.power.id]) || COLORS.cyan; }
  function updateCrush(dt) {
    var c = run && run.power && run.power.crush;
    if (crush.on && run.ship.alive) { crush.t += dt; crush.x = run.ship.x; crush.y = run.ship.y; }
    crush.core = crush.on ? Math.min(1, crush.core + dt / CRUSH_FX.open) : Math.max(0, crush.core - dt / CRUSH_FX.close);
    crush.zapAge += dt;
    if (!c || !crush.on) crush.zap = null;
    else if (!crush.zap || crush.zapAge >= CRUSH_FX.zapEvery) { crush.zapAge = 0; crush.zap = strikeLightning(c); }
    for (var i = crush.waves.length - 1; i >= 0; i--) {
      crush.waves[i].t += dt;
      if (crush.waves[i].t >= PLASMA.total) crush.waves.splice(i, 1);
    }
  }
  // A jagged path from the ship's core to each caught target (relative to
  // the ship), with a fork now and then.
  function strikeLightning(c) {
    var paths = [], s = run.ship;
    for (var i = 0; i < c.targets.length; i++) {
      var o = c.targets[i].ref;
      if (o.dead || (c.targets[i].kind === 'alien' && run.alien !== o)) continue;
      var dx = Sim.wrapDelta(o.x - s.x, W), dy = Sim.wrapDelta(o.y - s.y, H);
      var L = Math.sqrt(dx * dx + dy * dy), R = (o.radius || 10) * 0.6;
      if (L < 1) continue;
      var ux = dx / L, uy = dy / L, end = L - R, n = Math.max(3, Math.round(end / 14)), pts = [[ux * 6, uy * 6]];
      for (var k = 1; k < n; k++) {
        var f = k / n, j = (Math.random() - 0.5) * Math.min(22, end * 0.28);
        pts.push([ux * end * f - uy * j, uy * end * f + ux * j]);
      }
      pts.push([ux * end, uy * end]);
      paths.push(pts);
      if (Math.random() < 0.45) {
        var at = pts[1 + Math.floor(Math.random() * (pts.length - 2))], fa = Math.atan2(uy, ux) + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5);
        var fl = 10 + Math.random() * 18;
        paths.push([at, [at[0] + Math.cos(fa) * fl * 0.5 + (Math.random() - 0.5) * 6, at[1] + Math.sin(fa) * fl * 0.5 + (Math.random() - 0.5) * 6],
          [at[0] + Math.cos(fa) * fl, at[1] + Math.sin(fa) * fl]]);
      }
    }
    return paths;
  }

  var CHRONO_FX = { fadeIn: 0.25, fadeOut: 0.45, ghostEvery: 0.085, ghostLife: 0.5, maxGhosts: 6, inTime: 0.35, boomTime: 0.9,
    preTime: 0.8,    // the wormhole builds over the effect's last 0.8 s
    burstTime: 1.1,  // the exit: flash, zoom punch, rays, chromatic rings
    gulp: 0.65,      // the entry: the black hole pulls until it collapses here…
    enterTime: 1.0,  // …and the world has settled by here
    pull: 0.1,       // the world shrinks this much towards the ship…
    twist: 0.16,     // …and twists this far (radians) as it's pulled
    zoom: 0.09 };    // the world starts this much larger and settles back
  function chronoActive() {
    return !!(run && run.power && run.power.id === 'chrono' && run.power.active > 0);
  }
  function updateChrono(dt) {
    var on = chronoActive() && mode !== 'over';
    chrono.amt = on ? Math.min(1, chrono.amt + dt / CHRONO_FX.fadeIn) : Math.max(0, chrono.amt - dt / CHRONO_FX.fadeOut);
    var g = chrono.ghosts, i;
    for (i = g.length - 1; i >= 0; i--) {
      g[i].t += dt;
      if (g[i].t >= CHRONO_FX.ghostLife) g.splice(i, 1);
    }
    if (on && run.ship.alive) {
      chrono.ghostCarry += dt;
      while (chrono.ghostCarry >= CHRONO_FX.ghostEvery) {
        chrono.ghostCarry -= CHRONO_FX.ghostEvery;
        g.push({ x: run.ship.x, y: run.ship.y, a: run.ship.angle, t: 0 });
        if (g.length > CHRONO_FX.maxGhosts) g.shift();
      }
    } else chrono.ghostCarry = 0;
    // The wormhole: from preTime before the end, with its rising rush.
    var left = on ? run.power.active : 0;
    chrono.pre = on && left < CHRONO_FX.preTime ? 1 - left / CHRONO_FX.preTime : 0;
    if (chrono.pre > 0 && !chrono.preFired && run.ship.alive) {
      chrono.preFired = true;
      audio.chronoExitRise(left);
    }
    if (chrono.enter) {
      chrono.enter.t += dt;
      if (run && run.ship.alive) { chrono.enter.x = run.ship.x; chrono.enter.y = run.ship.y; }
      var wasGulp = chrono.enter.t - dt < CHRONO_FX.gulp && chrono.enter.t >= CHRONO_FX.gulp;
      if (wasGulp) { shake = Math.max(shake, 7); sparks(chrono.enter.x, chrono.enter.y, 16, '#c58cff'); }
      if (chrono.enter.t >= CHRONO_FX.enterTime || !chronoActive()) chrono.enter = null;
    }
    if (chrono.burst) {
      chrono.burst.t += dt;
      if (chrono.burst.t >= CHRONO_FX.burstTime) chrono.burst = null;
    }
    for (i = chrono.rings.length - 1; i >= 0; i--) {
      var r = chrono.rings[i];
      r.t += dt;
      if (r.t >= (r.kind === 'in' ? CHRONO_FX.inTime : CHRONO_FX.boomTime)) chrono.rings.splice(i, 1);
    }
  }

  // ── Loop ───────────────────────────────────────────────────────────────
  function startLoop() {
    if (destroyed || pageHidden || rafId) return;
    lastFrame = 0;
    rafId = requestAnimationFrame(frame);
  }
  function stopLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  // Proximity alert sounds (the lamps are in cockpit.js). Yellow chimes once
  // as something comes within range (at most every 4 s); red double-beeps on
  // entry and softly every 1.5 s while it stays red; a collision course sets
  // off the panic warble for as long as it lasts. Only rising levels sound,
  // with gaps between repeats, so a level flickering at a threshold is quiet.
  var prox = { level: 0, timer: 0, yellowAt: -1e9, redAt: -1e9, step: 0 };
  function updateProxAlarm(dt) {
    var lv = Math.max(0, Sim.proximity(run).level), was = prox.level;
    var now = performance.now() / 1000;
    if (lv === 1 && was < 1 && now - prox.yellowAt > 4) { audio.proxCaution(); prox.yellowAt = now; }
    if (lv === 2) {
      if (was < 2 && now - prox.redAt > 0.8) { audio.proxWarning(false); prox.redAt = now; prox.timer = 1.5; }
      else if (was === 3) prox.timer = 1.5;    // just out of the panic: no beep straight away
      else if ((prox.timer -= dt) <= 0) { audio.proxWarning(true); prox.redAt = now; prox.timer = 1.5; }
    }
    if (lv === 3) {
      if (was < 3) { prox.timer = 0; prox.step = 0; }
      if ((prox.timer -= dt) <= 0) { audio.proxPanic(prox.step++); prox.timer += 0.13; if (prox.timer < 0) prox.timer = 0.13; }
    }
    prox.level = lv;
  }

  function frame(now) {
    rafId = 0;
    if (destroyed) return;
    var dt = lastFrame ? Math.min((now - lastFrame) / 1000, T.maxFrameDelta) : 0;
    lastFrame = now;

    if (mode === 'playing' && run) {
      var steps = Sim.advance(run, held, dt);
      if (steps) handleEvents(run.events.splice(0));
      emitExhaust(dt);
      emitAlienTrail(dt);
      emitMissileTrails(dt);
      audio.setThrust(run.ship.alive && run.ship.thrusting);
      audio.setAlien(!!run.alien);
      audio.setShield(run.ship.alive && run.ship.shield);
      updateProxAlarm(dt);
      updateEffects(dt);
      if (run.phase === 'over') gameOver();
    } else if (mode === 'over' || mode === 'ready') {
      updateEffects(dt); // let the last debris settle
    }
    if (mode === 'ready' || mode === 'over') drawPicker(now);
    if (mode === 'ready') {
      drawHero(dt);
      audio.musicTick();
    }

    sky.update(dt, mode === 'playing' ? 3 : 6);
    render();
    updateHud();

    // Paused: draw one frame, then stay idle until Resume.
    if (mode !== 'paused') rafId = requestAnimationFrame(frame);
  }

  // ── HUD ────────────────────────────────────────────────────────────────
  // The score bar lives in hud.js; these keep the call sites short.
  function updateHud() { hudUi.update(run, mode, best); }
  function flashHud(cls) { hudUi.flash(cls); }

  // ── Start-screen hero animation ───────────────────────────────────────
  // A small scene on the ready card: the ship weaves through a star stream
  // and shoots passing shards. Purely cosmetic; it borrows drawShip() by
  // pointing the shared ctx at the hero canvas while it draws.
  var heroCanvas = $('.sd-hero');
  var heroCtx = heroCanvas.getContext('2d');
  var HERO_W = 340, HERO_H = 130, HERO_SHIP = 1.45;
  var hero = { t: 0, stars: [], shots: [], sparks: [], exhaust: [], shard: null, nextShard: 0.8, cooldown: 0, exhaustAcc: 0 };
  (function () {
    var layers = [[26, 14, 0.35], [18, 40, 0.6], [8, 95, 0.95]]; // count, speed, brightness
    layers.forEach(function (L) {
      for (var i = 0; i < L[0]; i++) {
        hero.stars.push({ x: Math.random() * HERO_W, y: Math.random() * HERO_H, v: L[1] * (0.8 + Math.random() * 0.4), a: L[2], r: L[2] > 0.9 ? 1.3 : 0.9 });
      }
    });
  })();
  var HERO_MATS = ['stone', 'iron', 'copper', 'uranium', 'obsidian', 'diamond']; // diamond last: rare

  function heroShip() {
    var t = reducedMotion ? 0.9 : hero.t;
    return {
      x: 96 + Math.sin(t * 0.7) * 10,
      y: HERO_H / 2 + Math.sin(t * 1.3) * 16,
      angle: Math.cos(t * 1.3) * 0.22,
      thrusting: true, invulnerable: 0, shield: false, alive: true
    };
  }

  function spawnHeroShard() {
    var mat = HERO_MATS[Math.random() < 0.15 ? HERO_MATS.length - 1 : Math.floor(Math.random() * (HERO_MATS.length - 1))];
    var r = 9 + Math.random() * 5, n = 7, pts = [];
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2, d = r * (0.72 + Math.random() * 0.36);
      pts.push([Math.cos(a) * d, Math.sin(a) * d]);
    }
    hero.shard = {
      x: HERO_W + r + 4, y: 26 + Math.random() * (HERO_H - 52),
      vx: -(70 + Math.random() * 40), vy: (Math.random() - 0.5) * 16,
      rot: 0, spin: (Math.random() - 0.5) * 3, r: r, pts: pts, mat: mat
    };
  }

  function updateHero(dt) {
    hero.t += dt;
    var ship = heroShip();
    hero.stars.forEach(function (st) {
      st.x -= st.v * dt;
      if (st.x < -2) { st.x += HERO_W + 4; st.y = Math.random() * HERO_H; }
    });
    // Exhaust puffs from the twin thrusters.
    hero.exhaustAcc += dt * 40;
    while (hero.exhaustAcc >= 1) {
      hero.exhaustAcc -= 1;
      var eng = shipDesign(shipId).engines, nz = eng[Math.floor(Math.random() * eng.length)];
      var c = Math.cos(ship.angle), s = Math.sin(ship.angle);
      var lx = nz[0] * SHIP_SCALE * HERO_SHIP, ly = nz[1] * SHIP_SCALE * HERO_SHIP;
      hero.exhaust.push({ x: ship.x + lx * c - ly * s, y: ship.y + lx * s + ly * c,
        vx: -90 - Math.random() * 60, vy: (Math.random() - 0.5) * 20, life: 0.35 + Math.random() * 0.2, t: 0 });
    }
    // Shards drift in; the ship fires when one is ahead of it.
    if (!hero.shard) {
      hero.nextShard -= dt;
      if (hero.nextShard <= 0) spawnHeroShard();
    } else {
      var sh = hero.shard;
      sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.rot += sh.spin * dt;
      if (sh.y < sh.r || sh.y > HERO_H - sh.r) sh.vy = -sh.vy;
      if (sh.x < -sh.r - 4) { hero.shard = null; hero.nextShard = 0.6; }
    }
    hero.cooldown -= dt;
    if (hero.shard && hero.shard.x < HERO_W - 10 && hero.shard.x > ship.x + 50 && hero.cooldown <= 0) {
      hero.cooldown = 1 / T.shots.rate;
      var nose = 24 * HERO_SHIP;
      hero.shots.push({ x: ship.x + Math.cos(ship.angle) * nose, y: ship.y + Math.sin(ship.angle) * nose,
        vx: Math.cos(ship.angle) * 420, vy: Math.sin(ship.angle) * 420, life: 0.9 });
    }
    hero.shots = hero.shots.filter(function (b) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      var k = hero.shard;
      if (k && (b.x - k.x) * (b.x - k.x) + (b.y - k.y) * (b.y - k.y) < (k.r + 2) * (k.r + 2)) {
        var pal = MATERIALS[k.mat];
        for (var i = 0; i < 16; i++) {
          var a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 110;
          hero.sparks.push({ x: k.x, y: k.y, vx: Math.cos(a) * v + k.vx * 0.4, vy: Math.sin(a) * v,
            life: 0.4 + Math.random() * 0.4, t: 0, color: i % 3 ? pal.spark : pal.rim });
        }
        hero.shard = null;
        hero.nextShard = 0.5 + Math.random() * 0.9;
        return false;
      }
      return b.life > 0 && b.x < HERO_W + 10;
    });
    [hero.sparks, hero.exhaust].forEach(function (list) {
      for (var i = list.length - 1; i >= 0; i--) {
        var p = list[i];
        p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.t >= p.life) list.splice(i, 1);
      }
    });
  }

  function drawHero(dt) {
    if (overlays.ready.hidden) return;
    var cw = heroCanvas.clientWidth, ch = heroCanvas.clientHeight;
    if (!cw || !ch) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
    if (heroCanvas.width !== bw || heroCanvas.height !== bh) { heroCanvas.width = bw; heroCanvas.height = bh; }
    if (!reducedMotion) updateHero(Math.min(dt, 0.05));

    var g = heroCtx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, bw, bh);
    g.setTransform(bw / HERO_W, 0, 0, bh / HERO_H, 0, 0);

    hero.stars.forEach(function (st) {
      g.globalAlpha = st.a;
      g.fillStyle = '#dfe8ff';
      if (st.v > 80 && !reducedMotion) g.fillRect(st.x, st.y, 6, 0.9);
      else g.fillRect(st.x, st.y, st.r, st.r);
    });
    g.globalAlpha = 1;

    hero.exhaust.forEach(function (p) {
      var k = 1 - p.t / p.life;
      g.globalAlpha = k * 0.7;
      g.fillStyle = shipDesign(shipId).exhaust;
      g.beginPath(); g.arc(p.x, p.y, 1 + k * 1.6, 0, Math.PI * 2); g.fill();
    });
    g.globalAlpha = 1;

    if (hero.shard) {
      var k = hero.shard, pal = MATERIALS[k.mat];
      g.save();
      g.translate(k.x, k.y); g.rotate(k.rot);
      g.globalAlpha = pal.alpha;
      g.fillStyle = 'hsl(' + pal.hue + ',' + pal.sat + '%,' + (pal.lMin + pal.lRange * 0.6) + '%)';
      g.strokeStyle = pal.rim;
      g.lineWidth = 1.2;
      g.beginPath();
      k.pts.forEach(function (q, i) { if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); });
      g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = pal.seam; g.lineWidth = 1; g.globalAlpha = 0.8;
      g.beginPath(); g.moveTo(k.pts[1][0] * 0.6, k.pts[1][1] * 0.6); g.lineTo(0, 0); g.lineTo(k.pts[4][0] * 0.6, k.pts[4][1] * 0.6); g.stroke();
      g.restore();
    }

    g.fillStyle = COLORS.cyan;
    hero.shots.forEach(function (b) {
      g.save();
      g.translate(b.x, b.y); g.rotate(Math.atan2(b.vy, b.vx));
      g.globalAlpha = 0.35; g.fillRect(-9, -1, 9, 2);
      g.globalAlpha = 1; g.beginPath(); g.arc(0, 0, 2, 0, Math.PI * 2); g.fill();
      g.restore();
    });

    hero.sparks.forEach(function (p) {
      g.globalAlpha = 1 - p.t / p.life;
      g.fillStyle = p.color;
      g.fillRect(p.x - 1, p.y - 1, 2, 2);
    });
    g.globalAlpha = 1;

    // The ship itself, drawn by the game's own renderer at the arena centre
    // (away from any wrap seam) and mapped onto the hero canvas.
    var ship = heroShip();
    var mainCtx = ctx;
    ctx = g;
    g.save();
    g.translate(ship.x, ship.y);
    g.scale(HERO_SHIP, HERO_SHIP);
    g.translate(-W / 2, -H / 2);
    ship.x = W / 2; ship.y = H / 2;
    try { drawShip(ship); } finally { ctx = mainCtx; g.restore(); }
  }

  // ── Rendering ──────────────────────────────────────────────────────────
  // Calls fn at every copy of an object that straddles a seam.
  function forWrapped(x, y, r, fn) {
    for (var ox = -1; ox <= 1; ox++) {
      var px = x + ox * W;
      if (px + r < 0 || px - r > W) continue;
      for (var oy = -1; oy <= 1; oy++) {
        var py = y + oy * H;
        if (py + r < 0 || py - r > H) continue;
        fn(px, py);
      }
    }
  }

  var bakeBudget = 0; // ms of texture re-baking allowed per frame
  var nukeNow = null; // this frame's nukeState(), or null
  function render() {
    bakeBudget = 6;
    if (!canvas.width) return;
    nukeNow = nukeFx ? nukeState(nukeFx, reducedMotion) : null;
    for (var bi = 0; bi < blastFx.length; bi++) {
      blastFx[bi].st = blastFireState(blastFx[bi], blastFx[bi].radius, blastFx[bi].grow, reducedMotion);
    }
    var k = scale * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.space;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    var sx = 0, sy = 0;
    if (shake > 0.05 && !reducedMotion) {
      sx = (Math.random() - 0.5) * shake * 2;
      sy = (Math.random() - 0.5) * shake * 2;
    }
    ctx.setTransform(k, 0, 0, k, sx * k, sy * k);
    // Emerging from the wormhole: the world bursts out from the ship and
    // settles back to its size.
    var bz = chrono.burst && !reducedMotion ? chrono.burst.t / 0.5 : 1;
    if (bz < 1) {
      var zs = 1 + CHRONO_FX.zoom * (1 - bz) * (1 - bz);
      ctx.translate(chrono.burst.x, chrono.burst.y);
      ctx.scale(zs, zs);
      ctx.translate(-chrono.burst.x, -chrono.burst.y);
    }
    // Swallowed by the black hole: the world shrinks and twists towards the
    // ship until the gulp, then snaps back with a small rebound.
    var en = chrono.enter;
    if (en && !reducedMotion) {
      var zf, tw;
      if (en.t < CHRONO_FX.gulp) {
        var pu = en.t / CHRONO_FX.gulp, pe = pu * pu * pu;
        zf = 1 - CHRONO_FX.pull * pe; tw = CHRONO_FX.twist * pe;
      } else {
        var ru = (en.t - CHRONO_FX.gulp) / (CHRONO_FX.enterTime - CHRONO_FX.gulp);
        zf = 1 + 0.035 * Math.sin(Math.PI * Math.min(1, ru)) * (1 - ru); tw = 0;
      }
      ctx.translate(en.x, en.y);
      ctx.rotate(tw);
      ctx.scale(zf, zf);
      ctx.translate(-en.x, -en.y);
    }

    // Gravity Crush: space pinches in towards the ship, throbbing faster as
    // it compresses; the shockwave punches it back out.
    if (!reducedMotion && run) {
      var cz = 1, cxp = 0, cyp = 0;
      if (crush.on) {
        var cu = Math.min(1, crush.t / crushDuration());
        cz = 1 - CRUSH_FX.pinch * cu * cu * (0.8 + 0.2 * Math.sin(crush.t * (14 + 30 * cu)));
        cxp = crush.x; cyp = crush.y;
      } else if (crush.waves.length) {
        var wv = crush.waves[crush.waves.length - 1], wu = Math.min(1, wv.t / 0.45);
        cz = 1 + CRUSH_FX.punch * (1 - wu) * (1 - wu);
        cxp = wv.x; cyp = wv.y;
      }
      if (cz !== 1) {
        ctx.translate(cxp, cyp);
        ctx.scale(cz, cz);
        ctx.translate(-cxp, -cyp);
      }
    }

    drawBackground();
    drawCrushField(); // the warped space under the gathering rocks
    drawParticles(false); // debris sits beneath the solid objects
    if (run) {
      for (var i = 0; i < run.rocks.length; i++) drawRock(run.rocks[i]);
      for (i = 0; i < run.buoys.length; i++) drawBuoy(run.buoys[i]);
      for (i = 0; i < run.shieldPickups.length; i++) drawShieldPickup(run.shieldPickups[i]);
      drawMines();
      drawShards();
      drawBlasts();
      drawShockRings();
      drawClouds();
      if (run.alien) drawAlien(run.alien);
      drawBolts();
      drawSentinels();
      drawChronoWorld();
      drawWormhole();
      drawBlackHole();
      drawShots();
      drawMissiles();
      drawPhantomWorld();
      drawPhantomMarks();
      drawPhantomSpecter();
      drawGhosts();
      drawLightning();
      if (run.ship.alive) {
        drawShip(run.ship);
        if (run.ship.halo) drawHalo(run.ship);
        if (run.ship.ray) drawDeathRay(run.ship);
      }
      drawMissileBooms();
      drawCrosshairs();
      drawChronoRings();
      drawCrushWaves();
      drawPhantomBlasts();
    } else {
      for (i = 0; i < decoRocks.length; i++) drawRock(decoRocks[i]);
    }
    drawParticles(true); // exhaust on top, but faint
    drawNukeFx();
    drawRayFlash();
    drawChronoBurst();
    drawPhantomSnap();
    drawPopups();
    drawBanner();
    renderCockpit();
  }

  // ── Cockpit view ───────────────────────────────────────────────────────
  // The live view from the ship, under the arena (see cockpit.js). It uses
  // the arena's own artwork, drawn by pointing the shared ctx at its canvas.
  function paintOn(g, fn) {
    var mainCtx = ctx;
    ctx = g;
    try { fn(); } finally { ctx = mainCtx; }
  }
  var cockpit = createCockpit({
    canvas: $('.sd-cockpit-canvas'), W: W, H: H, T: T, proximity: Sim.proximity, COLORS: COLORS,
    ray: { geometry: Sim.rayGeometry, level: beamLevel, charge: chargeShape }, MATERIALS: MATERIALS, ALIEN_LOOKS: ALIEN_LOOKS, wrapDelta: Sim.wrapDelta,
    art: {
      rock: function (g, rock, light) {
        paintOn(g, function () {
          var shape = getRockShape(rock);
          if (shape.textured) {
            ensureRockTexture(rock, shape);
            paintTexturedRock(rock, shape, light);
          } else {
            paintCrystalRock(rock, shape, light);
          }
        });
      },
      alien: function (g, a) { paintOn(g, function () { paintAlien(a); }); },
      bolt: function (g, b) { paintOn(g, function () { paintBolt(ctx, b, performance.now() / 1000, reducedMotion); }); },
      mine: function (g, m) {
        paintOn(g, function () {
          paintMine(ctx, m, Sim.mineLit(run, m), Sim.mineAwake(m), 0, performance.now() / 1000, reducedMotion);
        });
      },
      cloud: function (g, c) { paintOn(g, function () { paintCloud(c, performance.now() / 1000); }); },
      buoy: function (g, b) { paintOn(g, function () { paintBuoy(b); }); },
      pickup: function (g, p) {
        paintOn(g, function () {
          var t = performance.now() / 1000;
          if (p.kind === 'halo') paintHaloPickup(reducedMotion ? 0 : t * Math.PI);
          else paintShieldPickup(t);
        });
      },
      gem: function (g, size) { paintOn(g, function () { haloGem(size); }); },
      // A sentinel, turned so its aim reads against the view (turn: the
      // view's angle for "up").
      sentinel: function (g, o, turn) {
        var def = Sim.powerDef('talon');
        g.globalAlpha *= sentryAlpha(o);
        paintSentinel(g, Object.assign({}, o, { aim: o.aim - turn }), sentryUnfold(o),
          { t: performance.now() / 1000, rm: reducedMotion, shots: def ? def.shots : 10, live: o.off < 0 && o.ammo > 0 });
      },
      missile: function (g, flame) {
        paintOn(g, function () { drawMissileBody(0, 0, SHIP_SCALE * 0.62, flame); });
      }
    }
  });
  // Where the view is taken from: the ship while it flies, the spot where it
  // was lost while it is gone, and a slow look around on the title screen.
  var cockpitCam = { x: W / 2, y: H / 2, a: T.ship.startAngle };
  function renderCockpit() {
    if (!cockpit) return;
    var t = performance.now() / 1000;
    if (run) {
      if (run.ship.alive) {
        cockpitCam.x = run.ship.x;
        cockpitCam.y = run.ship.y;
        cockpitCam.a = run.ship.angle;
      }
    } else {
      cockpitCam.x = W / 2;
      cockpitCam.y = H / 2;
      cockpitCam.a = T.ship.startAngle + (reducedMotion ? 0 : t * 0.08);
    }
    cockpit.render({
      run: run, cam: cockpitCam, time: t, reducedMotion: reducedMotion, shake: shake,
      particles: particles, missileBooms: missileBooms, blastFx: blastFx, nukeFx: nukeFx,
      decoRocks: decoRocks, haloPositions: Sim.haloPositions, chrono: chrono.amt, chronoPre: chrono.pre,
      chronoEnter: chrono.enter ? chrono.enter.t : -1,
      chronoFlash: chrono.burst && chrono.burst.t < 0.4 ? 1 - chrono.burst.t / 0.4 : 0,
      crush: crush.on ? Math.min(1, crush.t / crushDuration()) : -1,
      crushWave: crush.waves.length ? crush.waves[crush.waves.length - 1].t : -1,
      sentinels: sentry.map(function (o) { var pl = sentryPlace(o); return { x: pl.x, y: pl.y, s: pl.s, o: o }; }),
      phantom: phantom.amt,
      phantomSnap: phantom.snap ? phantom.snap.t : -1,
      specter: run && phantom.on ? (function () { var q = Sim.phantomAt(run); return q && q.out ? q : null; })() : null,
      sky: sky,
      nuke: nukeNow ? { x: nukeFx.x, y: nukeFx.y, st: nukeNow, fireColor: fireColor } : null
    });
  }

  function drawBackground() {
    var g = ctx.createRadialGradient(W * 0.3, H * 0.25, 40, W * 0.5, H * 0.5, W * 0.8);
    g.addColorStop(0, 'rgba(90, 52, 20, 0.22)');
    g.addColorStop(0.5, 'rgba(30, 24, 30, 0.12)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    var t = performance.now() / 1000;
    if (chrono.amt > 0.01 || chrono.burst || chrono.enter) { drawStarStreaks(); sky.draw(ctx, t, reducedMotion, cam); return; }
    for (var l = 0; l < stars.length; l++) {
      var layer = stars[l], cfg = layer.cfg;
      var ox = reducedMotion ? 0 : cam.x * cfg.depth;
      var oy = reducedMotion ? 0 : cam.y * cfg.depth;
      ctx.fillStyle = '#dfe8ff';
      for (var i = 0; i < layer.list.length; i++) {
        var s = layer.list[i];
        var x = Sim.wrapCoord(s.x - ox, W);
        var y = Sim.wrapCoord(s.y - oy, H);
        ctx.globalAlpha = cfg.alpha * (reducedMotion ? 0.85 : 0.75 + 0.25 * Math.sin(t * 1.3 + s.tw));
        ctx.fillRect(x, y, cfg.size, cfg.size);
      }
    }
    ctx.globalAlpha = 1;
    sky.draw(ctx, t, reducedMotion, cam);
  }

  // Chrono Drive: the stars stretch into thin lines trailing back from the
  // ship's motion (its heading when it barely moves), longer for nearer
  // layers and at higher speed.
  function drawStarStreaks() {
    var s = run && run.ship, ux = 0, uy = -1, speed = 0;
    if (s) {
      speed = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
      if (speed > 40) { ux = s.vx / speed; uy = s.vy / speed; }
      else { ux = Math.cos(s.angle); uy = Math.sin(s.angle); }
    }
    var k = chrono.amt * (0.55 + 0.45 * Math.min(1, speed / T.ship.maxSpeed)) * (reducedMotion ? 0.6 : 1);
    // Into the wormhole the streaks bend to point at the ship and stretch;
    // out of it they're flung away from it, then shrink back to points.
    var en = chrono.enter, inn = en && en.t < CHRONO_FX.gulp ? Math.sin(Math.PI / 2 * en.t / CHRONO_FX.gulp) : 0;
    var pre = Math.max(chrono.pre, inn), b = chrono.burst, out = b ? Math.max(0, 1 - b.t / 0.7) : 0;
    var fx = b ? b.x : s ? s.x : W / 2, fy = b ? b.y : s ? s.y : H / 2;
    ctx.strokeStyle = '#dfe8ff';
    ctx.lineCap = 'round';
    for (var l = 0; l < stars.length; l++) {
      var layer = stars[l], cfg = layer.cfg;
      var ox = reducedMotion ? 0 : cam.x * cfg.depth, oy = reducedMotion ? 0 : cam.y * cfg.depth;
      var len = k * (10 + 1000 * cfg.depth) * (1 + 2.2 * pre);
      var outLen = out * out * (30 + 1800 * cfg.depth) * (reducedMotion ? 0.4 : 1);
      ctx.globalAlpha = Math.min(1, cfg.alpha * (0.85 - 0.25 * chrono.amt + 0.6 * pre + 0.5 * out));
      ctx.lineWidth = Math.max(0.6, cfg.size * (1 - 0.4 * chrono.amt + 0.5 * out));
      ctx.beginPath();
      for (var i = 0; i < layer.list.length; i++) {
        var st = layer.list[i];
        var x = Sim.wrapCoord(st.x - ox, W), y = Sim.wrapCoord(st.y - oy, H);
        var vx = -ux, vy = -uy, L = len;
        if (pre > 0 || out > 0) {
          var dx = Sim.wrapDelta(fx - x, W), dy = Sim.wrapDelta(fy - y, H), d = Math.sqrt(dx * dx + dy * dy) || 1;
          var rx = dx / d, ry = dy / d, m = out > 0 ? 0 : pre;
          vx = vx * (1 - m) + rx * m; vy = vy * (1 - m) + ry * m;
          if (out > 0) { ctx.moveTo(x, y); ctx.lineTo(x - rx * outLen, y - ry * outLen); continue; }
          L = Math.min(L, d * 0.9);
        }
        ctx.moveTo(x, y);
        ctx.lineTo(x + vx * L, y + vy * L);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';
  }

  // Chrono Drive: everything drawn so far (sky, debris, rocks, aliens,
  // bolts) loses its colour, under a cold vignette. Shots, missiles and the
  // ship come after, so they keep theirs.
  function drawChronoWorld() {
    var a = chrono.amt;
    if (a <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'saturation';
    ctx.globalAlpha = 0.88 * a;
    ctx.fillStyle = '#808080';
    ctx.fillRect(-40, -40, W + 80, H + 80);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = a;
    var v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.72);
    v.addColorStop(0, 'rgba(20, 60, 80, 0)');
    v.addColorStop(1, 'rgba(6, 26, 40, 0.55)');
    ctx.fillStyle = v;
    ctx.fillRect(-40, -40, W + 80, H + 80);
    ctx.restore();
  }

  // The wormhole, over the effect's last 0.8 s: a tunnel closing round the
  // ship. The edges darken inwards, and spiralling rings in cyan and violet
  // close in and spin faster.
  function drawWormhole() {
    var q = chrono.pre;
    if (q <= 0 || !run.ship.alive) return;
    var s = run.ship, t = performance.now() / 1000, e = q * q;
    ctx.save();
    // Tunnel vignette.
    var v = ctx.createRadialGradient(s.x, s.y, 60 + 260 * (1 - e), s.x, s.y, 120 + 700 * (1 - e));
    v.addColorStop(0, 'rgba(2, 6, 14, 0)');
    v.addColorStop(1, 'rgba(2, 6, 14, ' + (0.75 * e).toFixed(3) + ')');
    ctx.fillStyle = v;
    ctx.fillRect(-40, -40, W + 80, H + 80);
    ctx.globalCompositeOperation = 'lighter';
    var spin = reducedMotion ? 0 : t * (2 + 10 * e);
    for (var k = 0; k < 6; k++) {
      // Each ring starts wide and shrinks towards the ship, staggered.
      var u = ((reducedMotion ? 0 : t * (0.9 + 2 * q)) + k / 6) % 1;
      var R = 30 + (1 - u) * (420 - 260 * e);
      var col = k % 2 ? '197, 140, 255' : '94, 240, 255';
      ctx.strokeStyle = 'rgba(' + col + ', ' + (0.55 * q * u).toFixed(3) + ')';
      ctx.lineWidth = 1 + 3 * u * q;
      ctx.beginPath();
      // Broken arcs, so the rings read as a spinning spiral.
      for (var a = 0; a < 3; a++) {
        var a0 = spin * (k % 2 ? -1 : 1) + a * Math.PI * 2 / 3 + k;
        ctx.moveTo(s.x + Math.cos(a0) * R, s.y + Math.sin(a0) * R);
        ctx.arc(s.x, s.y, R, a0, a0 + 1.5 + q);
      }
      ctx.stroke();
    }
    // The ship glows as it's pulled through.
    var gl = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, 70);
    gl.addColorStop(0, 'rgba(200, 250, 255, ' + (0.45 * e).toFixed(3) + ')');
    gl.addColorStop(1, 'rgba(94, 240, 255, 0)');
    ctx.fillStyle = gl;
    ctx.fillRect(s.x - 70, s.y - 70, 140, 140);
    ctx.restore();
  }

  // Back in normal time: a flash over everything, light rays bursting out
  // from the ship, and rings split into colours like a lens (red, green,
  // blue at slightly different radii).
  function drawChronoBurst() {
    var b = chrono.burst;
    if (!b) return;
    var u = b.t / CHRONO_FX.burstTime, t = b.t;
    ctx.save();
    if (t < 0.4) {
      var f = 1 - t / 0.4;
      ctx.fillStyle = 'rgba(225, 252, 255, ' + ((reducedMotion ? 0.3 : 0.85) * f * f).toFixed(3) + ')';
      ctx.fillRect(-40, -40, W + 80, H + 80);
    }
    ctx.globalCompositeOperation = 'lighter';
    forWrapped(b.x, b.y, 700, function (x, y) {
      // Rays.
      var rays = 28, reach = 120 + 620 * (1 - (1 - u) * (1 - u));
      ctx.lineCap = 'round';
      for (var i = 0; i < rays; i++) {
        var a = i / rays * Math.PI * 2 + (i % 3) * 0.07, long = i % 2 ? 1 : 0.6;
        var r0 = reach * 0.25 * long, r1 = reach * long;
        var g = ctx.createLinearGradient(x + Math.cos(a) * r0, y + Math.sin(a) * r0, x + Math.cos(a) * r1, y + Math.sin(a) * r1);
        g.addColorStop(0, 'rgba(255, 255, 255, ' + (0.85 * (1 - u)).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(94, 240, 255, 0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = (i % 2 ? 3 : 1.6) * (1 - u) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
        ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
        ctx.stroke();
      }
      // Chromatic rings.
      var e = 1 - Math.pow(1 - Math.min(1, t / 1.0), 3), base = 20 + 460 * e, fade = Math.max(0, 1 - t / 1.0);
      [['255, 70, 90', -8], ['94, 255, 160', 0], ['90, 140, 255', 8]].forEach(function (c) {
        ctx.strokeStyle = 'rgba(' + c[0] + ', ' + (0.55 * fade).toFixed(3) + ')';
        ctx.lineWidth = 2 + 5 * fade;
        ctx.beginPath(); ctx.arc(x, y, Math.max(1, base + c[1] * (1 + 2 * e)), 0, Math.PI * 2); ctx.stroke();
      });
    });
    ctx.restore();
  }

  // Matter for the black hole to swallow: specks scattered over the arena,
  // each spiralling in on its own path.
  function makeSpecks() {
    var list = [], n = reducedMotion ? 30 : 90;
    for (var i = 0; i < n; i++) {
      list.push({ a: Math.random() * Math.PI * 2, r: 90 + Math.random() * 520, spin: (0.8 + Math.random() * 1.6) * (Math.random() < 0.85 ? 1 : -1),
        size: 0.8 + Math.random() * 1.8, hot: Math.random() < 0.35, late: Math.random() * 0.25 });
    }
    return list;
  }
  function speckAt(sp, t) {
    var u = Math.min(1, Math.max(0, (t - sp.late) / (CHRONO_FX.gulp - sp.late)));
    var r = sp.r * (1 - u * u * (3 - 2 * u)) + 6 * (1 - u);
    // Slow far out, whirling faster as it nears the horizon.
    var a = sp.a + sp.spin * (0.6 * u + 5 * u * u * u);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r, u: u };
  }

  // Chrono Drive's entry: a black hole opens round the ship and swallows
  // everything. Darkness closes in from the edges, matter spirals in, and a
  // black event horizon grows inside a hot, swirling accretion disc that
  // tightens until it collapses into the ship with a flash (the gulp).
  function drawBlackHole() {
    var en = chrono.enter;
    if (!en) return;
    var t = en.t, G = CHRONO_FX.gulp, x = en.x, y = en.y, now = performance.now() / 1000;
    var pu = Math.min(1, t / G), post = t > G ? (t - G) / (CHRONO_FX.enterTime - G) : 0;
    ctx.save();
    // Light being swallowed: the arena darkens from the edges inwards.
    var dark = t < G ? pu * pu : Math.max(0, 1 - post * 1.6);
    if (dark > 0) {
      var v = ctx.createRadialGradient(x, y, 40 + 300 * (1 - pu), x, y, 180 + 700 * (1 - pu * 0.7));
      v.addColorStop(0, 'rgba(0, 0, 0, 0)');
      v.addColorStop(1, 'rgba(0, 0, 0, ' + (0.82 * dark).toFixed(3) + ')');
      ctx.fillStyle = v;
      ctx.fillRect(-60, -60, W + 120, H + 120);
    }
    if (t < G) {
      // Matter spiralling in, as short streaks along its path.
      ctx.lineCap = 'round';
      for (var i = 0; i < en.specks.length; i++) {
        var sp = en.specks[i], p1 = speckAt(sp, t), p0 = speckAt(sp, Math.max(0, t - 0.03));
        if (p1.u >= 1) continue;
        // Keep each streak short.
        var sx = p0.x - p1.x, sy = p0.y - p1.y, sl = Math.sqrt(sx * sx + sy * sy);
        if (sl > 26) { p0 = { x: p1.x + sx / sl * 26, y: p1.y + sy / sl * 26 }; }
        ctx.strokeStyle = sp.hot ? 'rgba(255, 196, 140, ' + (0.4 + 0.5 * p1.u).toFixed(3) + ')' : 'rgba(200, 236, 255, ' + (0.35 + 0.5 * p1.u).toFixed(3) + ')';
        ctx.lineWidth = sp.size;
        ctx.beginPath();
        ctx.moveTo(x + p0.x, y + p0.y);
        ctx.lineTo(x + p1.x, y + p1.y);
        ctx.stroke();
      }
      // The accretion disc: hot rings swirling round the horizon, drawn
      // as broken arcs that tighten and spin faster.
      var R = 26 + 230 * Math.pow(1 - pu, 1.6), hz = R * (0.55 + 0.15 * pu);
      var spin = reducedMotion ? 0 : now * 3 + pu * pu * 14;
      ctx.globalCompositeOperation = 'lighter';
      var glow = ctx.createRadialGradient(x, y, hz * 0.9, x, y, R * 1.5);
      glow.addColorStop(0, 'rgba(255, 170, 110, ' + (0.55 * pu).toFixed(3) + ')');
      glow.addColorStop(0.4, 'rgba(197, 120, 255, ' + (0.3 * pu).toFixed(3) + ')');
      glow.addColorStop(1, 'rgba(94, 240, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(x, y, R * 1.5, 0, Math.PI * 2); ctx.fill();
      for (var k = 0; k < 4; k++) {
        var rr = hz + (R - hz) * (k + 1) / 4.5;
        ctx.strokeStyle = k < 2 ? 'rgba(255, 226, 190, ' + (0.85 * pu).toFixed(3) + ')' : 'rgba(197, 140, 255, ' + (0.6 * pu).toFixed(3) + ')';
        ctx.lineWidth = (3 - k * 0.5) * (0.5 + pu);
        ctx.beginPath();
        for (var a = 0; a < 3; a++) {
          var a0 = spin * (1 + k * 0.3) + a * 2.1 + k;
          ctx.moveTo(x + Math.cos(a0) * rr, y + Math.sin(a0) * rr);
          ctx.arc(x, y, rr, a0, a0 + 1.6);
        }
        ctx.stroke();
      }
      // The event horizon: pure black, with a thin bright photon ring.
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.arc(x, y, hz, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255, 245, 230, ' + (0.9 * pu).toFixed(3) + ')';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(x, y, hz + 1.5, 0, Math.PI * 2); ctx.stroke();
    } else {
      // The gulp: the horizon is gone in a flash and a dark ring bounces out.
      ctx.globalCompositeOperation = 'lighter';
      var f = Math.max(0, 1 - post * 2.2);
      var fl = ctx.createRadialGradient(x, y, 0, x, y, 120);
      fl.addColorStop(0, 'rgba(235, 220, 255, ' + (0.8 * f).toFixed(3) + ')');
      fl.addColorStop(1, 'rgba(197, 140, 255, 0)');
      ctx.fillStyle = fl;
      ctx.fillRect(x - 120, y - 120, 240, 240);
      ctx.strokeStyle = 'rgba(197, 140, 255, ' + (0.7 * (1 - post)).toFixed(3) + ')';
      ctx.lineWidth = 4 * (1 - post) + 1;
      forWrapped(x, y, 40 + 520 * post, function (cx, cy) {
        ctx.beginPath(); ctx.arc(cx, cy, 20 + 500 * post, 0, Math.PI * 2); ctx.stroke();
      });
    }
    ctx.restore();
  }

  // The ship's silhouette in translucent cyan, drawn once per design.
  // The ship's silhouette in one colour (default the Wraith's cyan), baked
  // once per design and colour.
  function ghostSprite(fill) {
    fill = fill || 'rgba(94, 240, 255, 0.82)';
    var key = shipId + '|' + fill, c = ghostSprites[key];
    if (c) return c;
    var px = 2, size = 64;
    c = document.createElement('canvas');
    c.width = c.height = size * px;
    var g = c.getContext('2d');
    g.setTransform(px * SHIP_SCALE, 0, 0, px * SHIP_SCALE, size * px / 2, size * px / 2);
    paintPlayerShip(g, shipId, { thrusting: false, rapidFire: 0, missiles: 0 }, { t: 0, rm: true });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = fill;
    g.fillRect(0, 0, c.width, c.height);
    ghostSprites[key] = c;
    return c;
  }

  // Afterimages: translucent cyan copies left behind, fading as they age.
  function drawGhosts() {
    var g = chrono.ghosts;
    if (!g.length || !run.ship.alive) return;
    var spr = ghostSprite(), half = 32;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < g.length; i++) {
      var o = g[i], u = o.t / CHRONO_FX.ghostLife;
      var alpha = 0.42 * (1 - u) * Math.max(0.3, chrono.amt);
      // Skip the newest while it still sits on the ship.
      var dx = Sim.wrapDelta(o.x - run.ship.x, W), dy = Sim.wrapDelta(o.y - run.ship.y, H);
      if (dx * dx + dy * dy < 36) continue;
      forWrapped(o.x, o.y, 40, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(o.a);
        ctx.globalAlpha = alpha;
        ctx.drawImage(spr, -half, -half, half * 2, half * 2);
        ctx.restore();
      });
    }
    ctx.restore();
  }

  // Start: a cyan ring closing in on the ship. End: the sonic boom, a
  // bright shock ring racing out with a fainter one behind it.
  function crushDuration() { var d = Sim.powerDef('mantis'); return d ? d.duration : 1; }
  function crushReach() { var d = Sim.powerDef('mantis'); return d ? d.reach : 200; }

  // Matter drawn into the sphere: each speck spirals in from the rim over
  // its own cycle (phase, speed), from its angle, at its own size and hue.
  function makeCrushSpecks() {
    var n = reducedMotion ? 24 : CRUSH_FX.specks, out = [];
    for (var i = 0; i < n; i++) {
      out.push({ a: Math.random() * Math.PI * 2, ph: Math.random(), sp: 0.9 + Math.random() * 1.1,
        spin: 2.2 + Math.random() * 2.4, size: 0.8 + Math.random() * 1.4, hot: Math.random() });
    }
    return out;
  }

  // The sphere's radius: it pops out from the core to the reach, holds
  // there (the reach is live: anything entering is caught), then implodes
  // onto the ship just before the wave.
  function crushSphere() {
    var R = crushReach(), dur = crushDuration(), t = crush.t;
    var pop = Math.min(1, t / CRUSH_FX.popTime), left = dur - t;
    var r = R * (1 - Math.pow(1 - pop, 3)) * (1 + 0.04 * Math.sin(Math.PI * pop));
    if (left < CRUSH_FX.implode) {
      var k = 1 - Math.max(0, left) / CRUSH_FX.implode;
      r *= 1 - 0.8 * k * k;
    }
    return r;
  }

  // Gravity Crush, under the rocks: the gravity sphere. A violet bubble
  // with a glowing rim (brighter at its edge, like a lit soap film), a
  // spinning lattice of meridians giving it depth, a dark well inside with
  // lensing rings rippling in, matter spiralling down into the core, and
  // sparks crawling over its surface. It implodes onto the ship just
  // before the wave.
  function drawCrushField() {
    if (!crush.on || !run) return;
    var reach = crushReach(), Rs = crushSphere(), dur = crushDuration();
    var u = Math.min(1, crush.t / dur), t = performance.now() / 1000;
    var left = dur - crush.t, imp = left < CRUSH_FX.implode ? 1 - Math.max(0, left) / CRUSH_FX.implode : 0;
    var beat = reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(crush.t * (12 + 28 * u));
    if (Rs < 2) return;
    ctx.save();
    forWrapped(crush.x, crush.y, reach + 40, function (x, y) {
      // The well: dark inside, deepest at the centre.
      var well = ctx.createRadialGradient(x, y, 0, x, y, Rs);
      well.addColorStop(0, 'rgba(14, 0, 24, 0.7)');
      well.addColorStop(0.7, 'rgba(34, 6, 60, 0.45)');
      well.addColorStop(1, 'rgba(60, 14, 100, 0.2)');
      ctx.fillStyle = well;
      ctx.beginPath(); ctx.arc(x, y, Rs, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      // The film: a glow rising to the rim, and a halo just outside it.
      var film = ctx.createRadialGradient(x, y, Rs * 0.55, x, y, Rs * 1.12);
      film.addColorStop(0, 'rgba(150, 60, 255, 0)');
      film.addColorStop(0.72, 'rgba(150, 60, 255, ' + (0.1 + 0.06 * beat).toFixed(3) + ')');
      film.addColorStop(0.89, 'rgba(255, 90, 240, ' + (0.42 + 0.25 * beat + 0.3 * imp).toFixed(3) + ')');
      film.addColorStop(1, 'rgba(255, 90, 240, 0)');
      ctx.fillStyle = film;
      ctx.beginPath(); ctx.arc(x, y, Rs * 1.12, 0, Math.PI * 2); ctx.fill();
      // The rim.
      ctx.strokeStyle = 'rgba(255, 220, 255, ' + (0.5 + 0.3 * beat + 0.2 * imp).toFixed(3) + ')';
      ctx.lineWidth = 1.4 + 1.6 * imp;
      ctx.beginPath(); ctx.arc(x, y, Rs, 0, Math.PI * 2); ctx.stroke();
      // The lattice: meridians of a tilted, spinning globe, and two
      // latitude rings; they spin faster as it compresses.
      var spin = reducedMotion ? 0.4 : crush.t * (1.5 + 5 * u), tilt = 0.45;
      ctx.lineWidth = 0.9;
      for (var m = 0; m < 6; m++) {
        var th = spin + m * Math.PI / 6, rx = Math.abs(Math.cos(th)) * Rs;
        var front = Math.sin(th) > 0;
        ctx.strokeStyle = 'rgba(210, 140, 255, ' + (front ? 0.3 : 0.12).toFixed(3) + ')';
        ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.5, rx), Rs, tilt, 0, Math.PI * 2); ctx.stroke();
      }
      [0.45, -0.45].forEach(function (lat) {
        ctx.strokeStyle = 'rgba(210, 140, 255, 0.16)';
        var cy = Math.sin(lat) * Rs, rr = Math.cos(lat) * Rs;
        ctx.beginPath();
        ctx.ellipse(x - Math.sin(tilt) * cy, y + Math.cos(tilt) * cy, rr, rr * 0.28, tilt, 0, Math.PI * 2);
        ctx.stroke();
      });
      // Lensing rings rippling in towards the core, faster and faster.
      var rings = reducedMotion ? 2 : 4, phase = crush.t * (1.2 + 2.8 * u);
      for (var k = 0; k < rings; k++) {
        var f = (phase + k / rings) % 1, R = 18 + (Rs - 18) * (1 - f) * (1 - f * 0.25);
        ctx.strokeStyle = 'rgba(197, 140, 255, ' + (0.34 * f).toFixed(3) + ')';
        ctx.lineWidth = 0.8 + 2 * f;
        ctx.beginPath();
        for (var a = 0; a <= 48; a++) {
          var ang = a / 48 * Math.PI * 2, wob = reducedMotion ? 0 : Math.sin(ang * 5 + t * 6 + k) * 3 * (1 - f);
          var px = x + Math.cos(ang) * (R + wob), py = y + Math.sin(ang) * (R + wob);
          if (a) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
      // Matter spiralling down into the core as short streaks.
      var sp = crush.specks || [];
      ctx.lineCap = 'round';
      for (var i = 0; i < sp.length; i++) {
        var q = sp[i], c0 = (crush.t * q.sp * (0.8 + 1.4 * u) + q.ph) % 1;
        var pos = function (c) {
          var rr = 16 + (Rs - 16) * Math.pow(1 - c, 1.4), an = q.a + q.spin * c * c * 2.2;
          return [x + Math.cos(an) * rr, y + Math.sin(an) * rr];
        };
        var p1 = pos(c0), p0 = pos(Math.max(0, c0 - 0.06));
        ctx.strokeStyle = q.hot > 0.7 ? 'rgba(255, 235, 255, ' + (0.85 * c0).toFixed(3) + ')'
          : q.hot > 0.35 ? 'rgba(255, 90, 240, ' + (0.7 * c0).toFixed(3) + ')' : 'rgba(170, 110, 255, ' + (0.7 * c0).toFixed(3) + ')';
        ctx.lineWidth = q.size * (0.6 + c0);
        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
      }
      // Sparks crawling over the surface: short jagged arcs along the rim.
      if (!reducedMotion) {
        ctx.strokeStyle = 'rgba(255, 225, 255, 0.85)';
        ctx.lineWidth = 1;
        for (var z = 0; z < 3; z++) {
          var a0 = Math.random() * Math.PI * 2, span = 0.25 + Math.random() * 0.35;
          ctx.beginPath();
          for (var j = 0; j <= 7; j++) {
            var aj = a0 + span * j / 7, rj = Rs + (j && j < 7 ? (Math.random() - 0.5) * 9 : 0);
            if (j) ctx.lineTo(x + Math.cos(aj) * rj, y + Math.sin(aj) * rj); else ctx.moveTo(x + Math.cos(aj) * rj, y + Math.sin(aj) * rj);
          }
          ctx.stroke();
        }
      }
      // The live reach, while the sphere is out.
      if (!imp) {
        ctx.strokeStyle = 'rgba(255, 90, 240, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 9]);
        ctx.lineDashOffset = -t * 40;
        ctx.beginPath(); ctx.arc(x, y, reach, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      // The implosion: the core flares as the sphere falls into it.
      if (imp > 0) {
        var cr = 10 + 50 * imp, cg = ctx.createRadialGradient(x, y, 0, x, y, cr);
        cg.addColorStop(0, 'rgba(255, 255, 255, ' + (0.9 * imp).toFixed(3) + ')');
        cg.addColorStop(0.4, 'rgba(255, 120, 245, ' + (0.6 * imp).toFixed(3) + ')');
        cg.addColorStop(1, 'rgba(150, 60, 255, 0)');
        ctx.fillStyle = cg;
        ctx.fillRect(x - cr, y - cr, cr * 2, cr * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
    });
    ctx.restore();
  }

  // Purple lightning from the Mantis's core to everything it holds.
  function drawLightning() {
    if (!crush.zap || !run || !run.ship.alive) return;
    var s = run.ship, paths = crush.zap;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    forWrapped(s.x, s.y, 200, function (x, y) {
      [[6, 'rgba(150, 60, 255, 0.28)'], [2.4, 'rgba(210, 120, 255, 0.75)'], [1, 'rgba(255, 235, 255, 0.95)']].forEach(function (st) {
        ctx.lineWidth = st[0]; ctx.strokeStyle = st[1];
        ctx.beginPath();
        for (var i = 0; i < paths.length; i++) {
          var pts = paths[i];
          ctx.moveTo(x + pts[0][0], y + pts[0][1]);
          for (var k = 1; k < pts.length; k++) ctx.lineTo(x + pts[k][0], y + pts[k][1]);
        }
        ctx.stroke();
      });
    });
    ctx.restore();
  }

  // The plasma blast (drawn with the nuke's fire code in plasma colours,
  // nuke.js): a dark distortion band behind a turbulent ring of violet
  // plasma with a white-hot edge and flame tongues, round a billowing
  // fireball that cools from white through pink and magenta to an indigo
  // haze. Forked lightning bursts out from the core with it, and a short
  // white-violet flash lights the arena.
  function drawCrushWaves() {
    for (var i = 0; i < crush.waves.length; i++) {
      var w = crush.waves[i], st = plasmaState(w, reducedMotion);
      if (!w.rays) w.rays = blastRays();
      ctx.save();
      var reachOut = (st.ring ? st.ring.R + st.ring.lick * 1.3 : 0) + 20;
      forWrapped(w.x, w.y, Math.max(reachOut, PLASMA.ballRadius * w.reach * 1.4), function (x, y) {
        if (st.ring) {
          // Space buckling just behind the front.
          ctx.strokeStyle = 'rgba(8, 0, 18, ' + (0.4 * st.ring.alpha).toFixed(3) + ')';
          ctx.lineWidth = st.ring.front * 1.6;
          ctx.beginPath(); ctx.arc(x, y, Math.max(1, st.ring.R - st.ring.front * 1.6), 0, Math.PI * 2); ctx.stroke();
          drawFireRing(x, y, st, plasmaColor);
        }
        if (st.fireball) drawFireball(x, y, st, plasmaColor);
        // Lightning bursting out with the blast.
        if (st.t < 0.4) {
          var k = 1 - st.t / 0.4, len = (st.ring ? st.ring.R : 40) * 0.95;
          ctx.globalCompositeOperation = 'lighter';
          ctx.lineJoin = 'round';
          [[5, 'rgba(150, 60, 255, '], [1.6, 'rgba(255, 230, 255, ']].forEach(function (L) {
            ctx.lineWidth = L[0]; ctx.strokeStyle = L[1] + (0.8 * k).toFixed(3) + ')';
            ctx.beginPath();
            for (var r = 0; r < w.rays.length; r++) {
              var ray = w.rays[r];
              ctx.moveTo(x, y);
              for (var j = 1; j < ray.length; j++) ctx.lineTo(x + ray[j][0] * len, y + ray[j][1] * len);
            }
            ctx.stroke();
          });
          ctx.globalCompositeOperation = 'source-over';
        }
      });
      ctx.restore();
      if (st.flash > 0) {
        ctx.fillStyle = 'rgba(240, 215, 255, ' + ((reducedMotion ? 0.12 : 0.35) * st.flash).toFixed(3) + ')';
        ctx.fillRect(-W, -H, W * 3, H * 3);
      }
    }
  }
  // Jagged rays for a blast's lightning (unit length; drawn × the ring).
  function blastRays() {
    var out = [], n = reducedMotion ? 5 : 9;
    for (var r = 0; r < n; r++) {
      var a = (r + Math.random() * 0.6) / n * Math.PI * 2, pts = [[0, 0]];
      for (var j = 1; j <= 7; j++) {
        var f = j / 7, jit = j < 7 ? (Math.random() - 0.5) * 0.12 : 0;
        pts.push([Math.cos(a) * f - Math.sin(a) * jit, Math.sin(a) * f + Math.cos(a) * jit]);
      }
      out.push(pts);
    }
    return out;
  }

  function drawChronoRings() {
    for (var i = 0; i < chrono.rings.length; i++) {
      var r = chrono.rings[i];
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (r.kind === 'in') {
        var u = r.t / CHRONO_FX.inTime, R = 150 * (1 - u) * (1 - u) + 20;
        ctx.strokeStyle = 'rgba(94, 240, 255, ' + (0.85 * (0.3 + 0.7 * u)).toFixed(3) + ')';
        ctx.lineWidth = 2 + 4 * u;
        forWrapped(r.x, r.y, R + 6, function (x, y) {
          ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
        });
      } else {
        var b = r.t / CHRONO_FX.boomTime, e = 1 - (1 - b) * (1 - b) * (1 - b);
        forWrapped(r.x, r.y, 18 + 300 * e + 8, function (x, y) {
          [[1, 0.9, 7], [0.72, 0.45, 3]].forEach(function (L) {
            var RR = 18 + 300 * e * L[0];
            ctx.strokeStyle = 'rgba(220, 250, 255, ' + (L[1] * (1 - b)).toFixed(3) + ')';
            ctx.lineWidth = L[2] * (1 - b) + 1;
            ctx.beginPath(); ctx.arc(x, y, RR, 0, Math.PI * 2); ctx.stroke();
          });
          if (b < 0.25) {
            var fl = ctx.createRadialGradient(x, y, 0, x, y, 90);
            fl.addColorStop(0, 'rgba(255, 255, 255, ' + (0.7 * (1 - b / 0.25)).toFixed(3) + ')');
            fl.addColorStop(1, 'rgba(94, 240, 255, 0)');
            ctx.fillStyle = fl;
            ctx.fillRect(x - 90, y - 90, 180, 180);
          }
        });
      }
      ctx.restore();
    }
  }

  function getRockShape(rock) {
    var shape = rockShapes.get(rock.id);
    if (!shape) {
      shape = makeRockShape(rock.size, rock.seed, rock.radius, rock.material);
      rockShapes.set(rock.id, shape);
    }
    return shape;
  }

  // Light from the upper left, fixed on screen: a warm highlight fading to
  // a cool shadow on the far side, so rocks read as round bodies.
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
      // Metallic glint: a tight, bright spot towards the light.
      var sg = ctx.createRadialGradient(-R * 0.36, -R * 0.4, 0, -R * 0.36, -R * 0.4, R * 0.42);
      sg.addColorStop(0, 'rgba(255, 255, 255, ' + (0.42 * sheen).toFixed(3) + ')');
      sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sg;
      ctx.fillRect(-R, -R, R * 2, R * 2);
    }
  }

  // Bake on first draw, near the canvas's pixel density (capped: the noise
  // is smooth, so a little upscaling is invisible). Re-bake only after a big
  // resize, and only within this frame's bake budget.
  function ensureRockTexture(rock, shape) {
    var want = Math.min(1.6, Math.max(1, canvas.width / W));
    if (!shape.tex || (Math.abs(shape.texScale - want) > 0.5 && bakeBudget > 0)) {
      var t0 = performance.now();
      shape.tex = bakeRockTexture(shape, rock.material, rock.seed, rock.radius, want);
      shape.texScale = want;
      bakeBudget -= performance.now() - t0;
    }
  }

  // Light from a direction that moves with the view (cockpit view). L.hx,
  // L.hy place the brightest point, in rock radii from the centre (it lies
  // beyond the rim when the light is behind the rock); L.lit is the share of
  // the visible face in light, from 0 (backlit) to 1 (lit head-on).
  function rockLightingFrom(R, sheen, L) {
    var hx = L.hx * R, hy = L.hy * R, dark = 1 - L.lit;
    var g = ctx.createRadialGradient(hx, hy, R * 0.05, hx, hy, R * 2);
    g.addColorStop(0, 'rgba(255, 236, 214, ' + (0.36 * (0.35 + 0.65 * L.lit)).toFixed(3) + ')');
    g.addColorStop(0.18, 'rgba(255, 236, 214, 0.06)');
    g.addColorStop(0.4, 'rgba(6, 8, 16, ' + (0.2 + 0.25 * dark).toFixed(3) + ')');
    g.addColorStop(0.65, 'rgba(4, 6, 14, ' + (0.62 + 0.25 * dark).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(2, 3, 8, 0.92)');
    ctx.fillStyle = g;
    ctx.fillRect(-R * 1.6, -R * 1.6, R * 3.2, R * 3.2);
    if (sheen > 0 && L.lit > 0.2) {
      var sx = hx * 0.85, sy = hy * 0.85;
      var sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, R * 0.42);
      sg.addColorStop(0, 'rgba(255, 255, 255, ' + (0.42 * sheen * L.lit).toFixed(3) + ')');
      sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sg;
      ctx.fillRect(-R, -R, R * 2, R * 2);
    }
  }

  function drawTexturedRock(rock, shape) {
    ensureRockTexture(rock, shape);
    var R = Math.max(shape.extentX, shape.extentY);
    var surf = SURFACES[rock.material] || SURFACES.stone;
    forWrapped(rock.x, rock.y, R * (surf.glow && surf.glow.aura ? 1.45 : 1) + 4, function (x, y) {
      ctx.save();
      ctx.translate(x, y);
      paintTexturedRock(rock, shape);
      ctx.restore();
    });
  }

  // A textured rock at the origin. light (cockpit view only) replaces the
  // light that is fixed on the arena: see rockLightingFrom().
  function paintTexturedRock(rock, shape, light) {
    var tex = shape.tex, surf = SURFACES[rock.material] || SURFACES.stone;
    var R = Math.max(shape.extentX, shape.extentY);
    var glow = tex.glow ? glowLevel(surf.glow, rock.seed) : 0;
    if (glow && surf.glow.aura) {
      // Soft halo just outside the rim, swelling with the glow.
      var ag = ctx.createRadialGradient(0, 0, R * 0.7, 0, 0, R * 1.45);
      ag.addColorStop(0, surf.glow.aura + ', ' + (0.2 * glow).toFixed(3) + ')');
      ag.addColorStop(1, surf.glow.aura + ', 0)');
      ctx.fillStyle = ag;
      ctx.fillRect(-R * 1.45, -R * 1.45, R * 2.9, R * 2.9);
    }
    ctx.save();
    ctx.rotate(rock.rot);
    ctx.drawImage(tex.canvas, -tex.hw, -tex.hh, tex.hw * 2, tex.hh * 2);
    ctx.save();
    tracePoly(shape.pts);
    ctx.clip();
    var flash = rockFlash.get(rock.id);
    if (flash) {
      ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.6 * flash / FX.chipFlash).toFixed(3) + ')';
      ctx.fillRect(-R, -R, R * 2, R * 2);
    }
    ctx.rotate(-rock.rot); // lighting stays fixed on screen
    if (light) rockLightingFrom(R, surf.sheen, light);
    else rockLighting(R, surf.sheen);
    if (glow) {
      // Self-lit layer: added over the shading, so it shines on the dark side too.
      ctx.rotate(rock.rot);
      var baseAlpha = ctx.globalAlpha;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = baseAlpha * surf.glow.alpha * glow;
      ctx.drawImage(tex.glow, -tex.hw, -tex.hh, tex.hw * 2, tex.hh * 2);
      ctx.globalAlpha = baseAlpha;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    // A faint rim keeps rocks readable against debris and the dark sky.
    tracePoly(shape.pts);
    ctx.strokeStyle = surf.rim || 'rgba(210, 216, 228, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  // Strength of a glowing rock's light, 0–1, at this moment. 'breathe' swells
  // slowly; 'flicker' crackles with short surges. Steady under reduced motion.
  function glowLevel(g, seed) {
    if (reducedMotion) return 0.85;
    var t = performance.now() / 1000 + (seed % 1000) * 0.37;
    if (g.pulse === 'flicker') {
      var surge = Math.max(0, Math.sin(t * 2.3) * Math.sin(t * 5.9 + 1.3) * Math.sin(t * 0.7));
      return 0.55 + 0.12 * Math.sin(t * 31) * Math.sin(t * 17) + 0.45 * Math.min(1, surge * 3);
    }
    return 0.72 + 0.28 * Math.sin(t * 1.7);
  }

  function drawRock(rock) {
    var shape = getRockShape(rock);
    if (shape.textured) { drawTexturedRock(rock, shape); return; }
    var reach = rock.radius * 1.45; // allow for stretched silhouettes
    forWrapped(rock.x, rock.y, reach, function (x, y) {
      ctx.save();
      ctx.translate(x, y);
      paintCrystalRock(rock, shape);
      ctx.restore();
    });
  }

  // A crystal (diamond) rock at the origin; light as in paintTexturedRock.
  function paintCrystalRock(rock, shape, light) {
    var baseAlpha = ctx.globalAlpha;
    ctx.save();
    ctx.rotate(rock.rot);

    // Body facets.
    for (var i = 0; i < shape.facets.length; i++) {
      var f = shape.facets[i];
      ctx.beginPath();
      ctx.moveTo(shape.apex[0], shape.apex[1]);
      ctx.lineTo(f.p0[0], f.p0[1]);
      ctx.lineTo(f.p1[0], f.p1[1]);
      ctx.closePath();
      ctx.fillStyle = f.color;
      ctx.fill();
    }
    var mat = shape.mat;
    // Facet ridges.
    ctx.strokeStyle = mat.ridge;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (i = 0; i < shape.pts.length; i++) {
      ctx.moveTo(shape.apex[0], shape.apex[1]);
      ctx.lineTo(shape.pts[i][0], shape.pts[i][1]);
    }
    ctx.stroke();

    // Amber seams, clipped to the silhouette.
    ctx.save();
    tracePoly(shape.pts);
    ctx.clip();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (i = 0; i < shape.seams.length; i++) {
      var seam = shape.seams[i];
      ctx.beginPath();
      ctx.moveTo(seam[0][0], seam[0][1]);
      for (var j = 1; j < seam.length; j++) ctx.lineTo(seam[j][0], seam[j][1]);
      ctx.strokeStyle = mat.seamGlow;
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.strokeStyle = mat.seam;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    // Chipped: fracture lines across the body.
    if (rock.hp < rock.maxHp) {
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
    // Hit flash.
    var flash = rockFlash.get(rock.id);
    if (flash) {
      ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.6 * flash / FX.chipFlash).toFixed(3) + ')';
      tracePoly(shape.pts);
      ctx.fill();
    }
    // Inner refraction glow, then the same fixed light as the other rocks
    // (lighter shadow, since the crystal is translucent).
    var inner = ctx.createRadialGradient(shape.apex[0], shape.apex[1], 0, shape.apex[0], shape.apex[1], rock.radius);
    inner.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    inner.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = inner;
    ctx.fillRect(-rock.radius * 1.5, -rock.radius * 1.5, rock.radius * 3, rock.radius * 3);
    ctx.rotate(-rock.rot);
    ctx.globalAlpha = baseAlpha * 0.55;
    if (light) rockLightingFrom(rock.radius * 1.1, 0.8, light);
    else rockLighting(rock.radius * 1.1, 0.8);
    ctx.globalAlpha = baseAlpha;
    ctx.restore();

    // Rim: a light outline keeps rocks readable against debris.
    tracePoly(shape.pts);
    ctx.strokeStyle = mat.rim;
    ctx.lineWidth = rock.material === 'diamond' ? 1.6 : 1.3;
    ctx.stroke();

    // Diamond glint: a small four-point star on one vertex.
    if (rock.material === 'diamond') {
      var gp = shape.pts[0];
      var gs = (reducedMotion ? 1 : 0.7 + 0.3 * Math.sin(performance.now() / 260 + rock.seed)) * rock.radius * 0.22;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(gp[0], gp[1] - gs); ctx.lineTo(gp[0] + gs * 0.22, gp[1]);
      ctx.lineTo(gp[0], gp[1] + gs); ctx.lineTo(gp[0] - gs * 0.22, gp[1]);
      ctx.closePath();
      ctx.moveTo(gp[0] - gs, gp[1]); ctx.lineTo(gp[0], gp[1] + gs * 0.22);
      ctx.lineTo(gp[0] + gs, gp[1]); ctx.lineTo(gp[0], gp[1] - gs * 0.22);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function tracePoly(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }

  // ── Phantom Shift (Corsair) ──────────────────────────────────────────────
  var PHANTOM_SPRITE = 'rgba(122, 255, 217, 0.85)';
  // The parallel dimension, over everything drawn so far: the world loses
  // its colour to a cold mint monochrome (spreading out from the ship as
  // the shift begins), under a dark vignette, faint scanlines and a few
  // glitching slices of the picture.
  function drawPhantomWorld() {
    var a = phantom.amt;
    if (a <= 0.01) return;
    var maxR = Math.sqrt(W * W + H * H);
    var spread = phantom.on ? Math.min(1, phantom.t / PHANTOM_FX.spread) : 1;
    var R = maxR * (1 - (1 - spread) * (1 - spread));
    ctx.save();
    if (spread < 1) {
      // A circle growing from the ship (with its wrapped copies, so it
      // spreads across the edges too).
      ctx.beginPath();
      for (var ox = -1; ox <= 1; ox++) for (var oy = -1; oy <= 1; oy++) {
        var cx = phantom.x + ox * W, cy = phantom.y + oy * H;
        ctx.moveTo(cx + R, cy);
        ctx.arc(cx, cy, Math.max(1, R), 0, Math.PI * 2);
      }
      ctx.clip();
    }
    ctx.globalCompositeOperation = 'saturation';
    ctx.globalAlpha = 0.92 * a;
    ctx.fillStyle = '#808080';
    ctx.fillRect(-40, -40, W + 80, H + 80);
    ctx.globalCompositeOperation = 'color';
    ctx.globalAlpha = 0.75 * a;
    ctx.fillStyle = '#1fa58a';
    ctx.fillRect(-40, -40, W + 80, H + 80);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = a;
    var v = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, W * 0.75);
    v.addColorStop(0, 'rgba(4, 30, 26, 0)');
    v.addColorStop(1, 'rgba(2, 16, 16, 0.6)');
    ctx.fillStyle = v;
    ctx.fillRect(-40, -40, W + 80, H + 80);
    ctx.fillStyle = 'rgba(160, 255, 230, 0.035)';
    var off = reducedMotion ? 0 : (performance.now() / 40) % 4;
    for (var y = off; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    ctx.restore();
    // The edge of the spreading dimension.
    if (spread < 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      forWrapped(phantom.x, phantom.y, R + 10, function (x, y) {
        ctx.strokeStyle = 'rgba(122, 255, 217, ' + (0.7 * (1 - spread)).toFixed(3) + ')';
        ctx.lineWidth = 3 + 6 * (1 - spread);
        ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
      });
      ctx.restore();
    }
    // Glitches: slices of the picture slid sideways.
    if (!reducedMotion && phantom.on && a > 0.5) {
      var cv = ctx.canvas, n = 2 + Math.floor(Math.random() * 3);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 0.5;
      for (var k = 0; k < n; k++) {
        var hh = Math.round(cv.height * (0.004 + Math.random() * 0.016)), yy = Math.floor(Math.random() * (cv.height - hh));
        var dx = Math.round((Math.random() - 0.5) * cv.width * 0.03);
        ctx.drawImage(cv, 0, yy, cv.width, hh, dx, yy, cv.width, hh);
      }
      ctx.restore();
    }
  }

  // Each marked target: a sigil burning inside it (a broken ring turning
  // one way, a triangle the other, cracks of light), brighter the closer
  // time is to returning.
  function drawPhantomMarks() {
    if (!run || !(phantom.amt > 0.01)) return;
    var t = performance.now() / 1000, u = Math.min(1, phantom.t / phantomDuration());
    var list = run.rocks.filter(function (r) { return r.marked && !r.dead; });
    if (run.alien && run.alien.marked) list.push(run.alien);
    if (!list.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    list.forEach(function (o) {
      var R = o.radius * 0.75, seed = o.id * 2.39, spin = reducedMotion ? 0 : t * 1.6;
      var pulse = reducedMotion ? 0.8 : 0.7 + 0.3 * Math.sin(t * (6 + 10 * u) + seed);
      forWrapped(o.x, o.y, R * 1.6, function (x, y) {
        var gl = ctx.createRadialGradient(x, y, 0, x, y, R * (0.9 + 0.5 * u));
        gl.addColorStop(0, 'rgba(235, 255, 248, ' + (0.35 + 0.45 * u) * pulse + ')');
        gl.addColorStop(0.35, 'rgba(122, 255, 217, ' + (0.25 + 0.35 * u) * pulse + ')');
        gl.addColorStop(1, 'rgba(60, 160, 255, 0)');
        ctx.fillStyle = gl;
        ctx.beginPath(); ctx.arc(x, y, R * (0.9 + 0.5 * u), 0, Math.PI * 2); ctx.fill();
        // Cracks of light from the core.
        ctx.strokeStyle = 'rgba(200, 255, 240, ' + (0.35 + 0.5 * u).toFixed(3) + ')';
        ctx.lineWidth = 1;
        for (var c = 0; c < 5; c++) {
          var ca = seed + c * 1.257, len = R * (0.55 + 0.45 * u);
          ctx.beginPath(); ctx.moveTo(x, y);
          for (var k = 1; k <= 3; k++) {
            var f = k / 3, wob = Math.sin(seed * 3 + c * 7 + k * 5) * 0.35;
            ctx.lineTo(x + Math.cos(ca + wob) * len * f, y + Math.sin(ca + wob) * len * f);
          }
          ctx.stroke();
        }
        // The sigil.
        ctx.strokeStyle = 'rgba(122, 255, 217, ' + (0.6 + 0.4 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 1.6;
        for (var q = 0; q < 3; q++) {
          var qa = spin + q * Math.PI * 2 / 3;
          ctx.beginPath(); ctx.arc(x, y, R * 0.62, qa, qa + 1.6); ctx.stroke();
        }
        ctx.beginPath();
        for (var v = 0; v <= 3; v++) {
          var va = -spin * 1.4 + v * Math.PI * 2 / 3, rr = R * 0.38;
          ctx[v ? 'lineTo' : 'moveTo'](x + Math.cos(va) * rr, y + Math.sin(va) * rr);
        }
        ctx.stroke();
      });
    });
    ctx.restore();
  }

  // The specter: its route still to come (faint dots), the glowing ribbon
  // it leaves, its afterimages, and itself, a bright mint copy of the ship.
  function drawPhantomSpecter() {
    if (!run) return;
    var c = run.power && run.power.phantom, now = performance.now() / 1000, i;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (c && phantom.on) {
      var last = c.legs.length ? c.legs[c.legs.length - 1].t1 : 0;
      ctx.fillStyle = 'rgba(122, 255, 217, 0.28)';
      for (var tt = c.t + 0.04; tt < last; tt += 0.035) {
        var q = Sim.phantomAt(run, tt);
        if (q && q.out) { ctx.beginPath(); ctx.arc(q.x, q.y, 1.1, 0, Math.PI * 2); ctx.fill(); }
      }
    }
    var tr = phantom.trail;
    ctx.lineCap = 'round';
    for (i = 1; i < tr.length; i++) {
      var a = tr[i - 1], b = tr[i];
      if (Math.abs(b.x - a.x) > W / 2 || Math.abs(b.y - a.y) > H / 2) continue;
      var k = 1 - (now - b.at) / PHANTOM_FX.trail;
      if (k <= 0) continue;
      ctx.strokeStyle = 'rgba(122, 255, 217, ' + (0.5 * k).toFixed(3) + ')';
      ctx.lineWidth = 1 + 9 * k;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = 'rgba(240, 255, 250, ' + (0.6 * k).toFixed(3) + ')';
      ctx.lineWidth = 0.5 + 2 * k;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    var spr = ghostSprite(PHANTOM_SPRITE);
    phantom.ghosts.forEach(function (o) {
      var u = o.t / PHANTOM_FX.ghostLife;
      forWrapped(o.x, o.y, 40, function (x, y) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(o.a);
        ctx.globalAlpha = 0.35 * (1 - u);
        ctx.drawImage(spr, -32, -32, 64, 64);
        ctx.restore();
      });
    });
    var sp = c && phantom.on ? Sim.phantomAt(run) : null;
    if (sp && sp.out) {
      forWrapped(sp.x, sp.y, 50, function (x, y) {
        var g = ctx.createRadialGradient(x, y, 0, x, y, 34);
        g.addColorStop(0, 'rgba(220, 255, 245, 0.55)');
        g.addColorStop(1, 'rgba(122, 255, 217, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, 34, 0, Math.PI * 2); ctx.fill();
        ctx.save(); ctx.translate(x, y); ctx.rotate(sp.angle);
        ctx.globalAlpha = 0.95;
        ctx.drawImage(spr, -36, -36, 72, 72);
        ctx.restore();
      });
    }
    ctx.restore();
  }

  // Detonations from within: a white-hot core bursting out through shafts
  // of light, a mint shock ring and a violet afterglow.
  function drawPhantomBlasts() {
    if (!phantom.blasts.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    phantom.blasts.forEach(function (b) {
      var u = b.t / PHANTOM_FX.blast, e = 1 - (1 - u) * (1 - u), f = (1 - u) * (1 - u);
      forWrapped(b.x, b.y, b.r * 4 + 70, function (x, y) {
        var R = b.r * (0.5 + 1.8 * e);
        var g = ctx.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, 'rgba(255, 255, 255, ' + f + ')');
        g.addColorStop(0.3, 'rgba(160, 255, 230, ' + 0.8 * f + ')');
        g.addColorStop(0.7, 'rgba(150, 110, 255, ' + 0.35 * f + ')');
        g.addColorStop(1, 'rgba(80, 40, 200, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
        var n = reducedMotion ? 4 : 8;
        for (var k = 0; k < n; k++) {
          var a = b.seed + k * Math.PI * 2 / n + Math.sin(b.seed + k) * 0.3, L = b.r * (0.8 + 2.6 * e) * (0.7 + 0.3 * Math.sin(b.seed * 2 + k * 3));
          var w = (3 + b.r * 0.12) * (1 - u);
          ctx.fillStyle = 'rgba(200, 255, 240, ' + (0.7 * f).toFixed(3) + ')';
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a + Math.PI / 2) * w, y + Math.sin(a + Math.PI / 2) * w);
          ctx.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L);
          ctx.lineTo(x + Math.cos(a - Math.PI / 2) * w, y + Math.sin(a - Math.PI / 2) * w);
          ctx.closePath(); ctx.fill();
        }
        ctx.strokeStyle = 'rgba(122, 255, 217, ' + (0.85 * (1 - u)).toFixed(3) + ')';
        ctx.lineWidth = 1 + 4 * (1 - u);
        ctx.beginPath(); ctx.arc(x, y, b.r + 70 * e, 0, Math.PI * 2); ctx.stroke();
      });
    });
    ctx.restore();
  }

  // Time snaps back: a flash and a pale ring racing out from the ship.
  function drawPhantomSnap() {
    var sn = phantom.snap;
    if (!sn) return;
    var u = sn.t / PHANTOM_FX.snap, f = (1 - u) * (1 - u);
    ctx.save();
    if (u < 0.4) {
      ctx.fillStyle = 'rgba(220, 255, 245, ' + ((reducedMotion ? 0.12 : 0.35) * (1 - u / 0.4) * (1 - u / 0.4)).toFixed(3) + ')';
      ctx.fillRect(-40, -40, W + 80, H + 80);
    }
    ctx.globalCompositeOperation = 'lighter';
    forWrapped(sn.x, sn.y, 40 + 700 * u, function (x, y) {
      ctx.strokeStyle = 'rgba(200, 255, 240, ' + (0.7 * f).toFixed(3) + ')';
      ctx.lineWidth = 2 + 8 * f;
      ctx.beginPath(); ctx.arc(x, y, 20 + 650 * (1 - (1 - u) * (1 - u)), 0, Math.PI * 2); ctx.stroke();
    });
    ctx.restore();
  }

  // Energy shards: small mint crystals spinning slowly, blinking as they
  // are about to fade.
  function paintShard(o, t) {
    var spin = reducedMotion ? 0.4 : t * 2 + o.id;
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, 12);
    g.addColorStop(0, 'rgba(122, 255, 217, 0.5)');
    g.addColorStop(1, 'rgba(122, 255, 217, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(spin);
    ctx.fillStyle = '#3fd6b0';
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3.6, 0); ctx.lineTo(0, 6); ctx.lineTo(-3.6, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8fff8';
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3.6, 0); ctx.lineTo(0, 0.5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3.6, 0); ctx.lineTo(0, 6); ctx.lineTo(-3.6, 0); ctx.closePath(); ctx.stroke();
  }
  function drawShards() {
    if (!run.shards || !run.shards.length) return;
    var t = performance.now() / 1000;
    run.shards.forEach(function (o) {
      var blink = o.life < 1.5 && !reducedMotion ? (Math.sin(t * 18) > 0 ? 1 : 0.35) : 1;
      forWrapped(o.x, o.y, 14, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        ctx.globalAlpha = blink * Math.min(1, o.life / 0.4);
        paintShard(o, t);
        ctx.restore();
      });
    });
  }

  // ── Sentinels (Talon) ────────────────────────────────────────────────────
  var SENTRY_SCALE = 1.3;
  // How far a turret has unfolded (0–1): it flies out folded, opens on
  // landing, and folds again when it shuts down.
  function sentryUnfold(o) {
    if (o.off >= 0) return Math.max(0, 1 - o.off / (SENTRY_FX.fold * 0.7));
    var def = Sim.powerDef('talon'), open = Math.max(0.05, (def ? def.deployTime : 0.45) - SENTRY_FX.fly);
    return Math.max(0, Math.min(1, (o.t - SENTRY_FX.fly) / open));
  }
  // Fades out over the end of its folding up.
  function sentryAlpha(o) {
    return o.off >= 0 ? Math.max(0, Math.min(1, (SENTRY_FX.fold - o.off) / (SENTRY_FX.fold * 0.45))) : 1;
  }
  // Where it is drawn: on the way out from the ship, then at its post.
  function sentryPlace(o) {
    if (o.t >= SENTRY_FX.fly) return { x: o.x, y: o.y, s: 1, spin: 0 };
    var u = o.t / SENTRY_FX.fly, e = 1 - (1 - u) * (1 - u);
    return {
      x: o.fromX + Sim.wrapDelta(o.x - o.fromX, W) * e, y: o.fromY + Sim.wrapDelta(o.y - o.fromY, H) * e,
      s: 0.55 + 0.45 * e + 0.35 * Math.sin(Math.PI * u), spin: (1 - e) * o.side * 4
    };
  }
  function sentryTargetPos(key) {
    if (!key || !run) return null;
    if (key.charAt(0) === 'a') return run.alien ? { x: run.alien.x, y: run.alien.y, r: run.alien.hitRadius } : null;
    var id = +key.slice(1);
    for (var i = 0; i < run.rocks.length; i++) {
      var r = run.rocks[i];
      if (r.id === id && !r.dead) return { x: r.x, y: r.y, r: r.radius };
    }
    return null;
  }
  function drawSentinels() {
    if (!sentry.length) return;
    var t = performance.now() / 1000, def = Sim.powerDef('talon');
    var p = run.power, left = p && p.sentinels && p.active > 0 ? p.active / p.duration : 0;
    for (var i = 0; i < sentry.length; i++) {
      var o = sentry[i], k = sentryUnfold(o), pl = sentryPlace(o), live = o.off < 0 && o.ammo > 0;
      var alpha = sentryAlpha(o);
      var tp = live && k >= 1 ? sentryTargetPos(o.target) : null;
      forWrapped(pl.x, pl.y, 30, function (x, y) {
        ctx.save();
        ctx.globalAlpha = alpha;
        // Landing: a ring pulses out from where it touches down.
        var lr = o.t - SENTRY_FX.fly;
        if (lr >= 0 && lr < SENTRY_FX.ring) {
          var v = lr / SENTRY_FX.ring;
          ctx.strokeStyle = 'rgba(255, 179, 71, ' + (0.8 * (1 - v)).toFixed(3) + ')';
          ctx.lineWidth = 2.2 * (1 - v) + 0.5;
          ctx.beginPath(); ctx.arc(x, y, 8 + 26 * v, 0, Math.PI * 2); ctx.stroke();
        }
        // In flight: a short amber streak behind it.
        if (o.t < SENTRY_FX.fly) {
          var bx = Sim.wrapDelta(o.fromX - o.x, W), by = Sim.wrapDelta(o.fromY - o.y, H), bl = Math.sqrt(bx * bx + by * by) || 1;
          ctx.strokeStyle = 'rgba(255, 179, 71, 0.45)';
          ctx.lineWidth = 3; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + bx / bl * 16, y + by / bl * 16); ctx.stroke();
        }
        // Its target: a faint dashed sight line and brackets.
        if (tp) {
          var dx = Sim.wrapDelta(tp.x - pl.x, W), dy = Sim.wrapDelta(tp.y - pl.y, H);
          var ca = Math.cos(o.aim), sa = Math.sin(o.aim), m = (def ? def.muzzle : 15);
          ctx.strokeStyle = 'rgba(255, 179, 71, 0.22)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 5]);
          ctx.lineDashOffset = reducedMotion ? 0 : -t * 40;
          ctx.beginPath(); ctx.moveTo(x + ca * m, y + sa * m); ctx.lineTo(x + dx, y + dy); ctx.stroke();
          ctx.setLineDash([]);
          var br = tp.r + 5, rot = reducedMotion ? 0 : t * 2;
          ctx.strokeStyle = 'rgba(255, 179, 71, 0.55)';
          ctx.lineWidth = 1.2;
          for (var q = 0; q < 4; q++) {
            var qa = rot + q * Math.PI / 2;
            ctx.beginPath(); ctx.arc(x + dx, y + dy, br, qa - 0.28, qa + 0.28); ctx.stroke();
          }
        }
        // Time left: a thin arc round the base.
        if (live && left > 0 && k >= 1) {
          ctx.strokeStyle = 'rgba(255, 179, 71, 0.35)';
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(x, y, 16.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
        }
        ctx.translate(x, y);
        ctx.rotate(pl.spin);
        ctx.scale(SENTRY_SCALE * pl.s, SENTRY_SCALE * pl.s);
        paintSentinel(ctx, o, k, { t: t, rm: reducedMotion, shots: def ? def.shots : 10, live: live });
        ctx.restore();
      });
    }
  }

  function drawShots() {
    ctx.lineCap = 'round';
    for (var i = 0; i < run.shots.length; i++) {
      var s = run.shots[i];
      var tailX = -s.vx * 0.016, tailY = -s.vy * 0.016;
      var glow = s.sentinel ? SENTRY_GLOW : s.rapid ? COLORS.rapidGlow : COLORS.shotGlow;
      var core = s.sentinel ? SENTRY_CORE : s.rapid ? COLORS.rapidCore : COLORS.shotCore;
      forWrapped(s.x, s.y, 14, function (x, y) {
        ctx.strokeStyle = glow;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x + tailX, y + tailY);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.strokeStyle = core;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x + tailX * 0.5, y + tailY * 0.5);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  function drawShip(s) {
    var t = performance.now() / 1000;
    var inv = s.invulnerable > 0;
    forWrapped(s.x, s.y, T.ship.radius + 20, function (x, y) {
      ctx.save();
      ctx.translate(x, y);

      if (inv) {
        // Shield ring with a draining arc: a clear, non-flashing signal.
        var frac = s.invulnerable / T.lives.invulnerable;
        ctx.strokeStyle = 'rgba(94, 240, 255, 0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 30, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = COLORS.cyan;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        ctx.stroke();
        ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(t * Math.PI * 2.5));
      }

      if (s.shield) drawShieldAura(t);

      ctx.rotate(s.angle);
      // Phased (Phantom Shift): see-through and flickering, with a mint
      // double split off to either side.
      var ph = phantom.amt;
      if (ph > 0.01) {
        var spr = ghostSprite(PHANTOM_SPRITE), jit = reducedMotion ? 0 : (Math.random() - 0.5) * 2.5;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35 * ph;
        ctx.drawImage(spr, -32, -32 - 2.5 * ph + jit, 64, 64);
        ctx.drawImage(spr, -32, -32 + 2.5 * ph - jit, 64, 64);
        ctx.restore();
        ctx.globalAlpha *= 1 - 0.45 * ph * (reducedMotion ? 1 : 0.8 + 0.2 * Math.random());
      }
      ctx.scale(SHIP_SCALE, SHIP_SCALE);
      // The chosen design (ships.js): engines, gun glow under rapid fire,
      // missiles on its hardpoints.
      paintPlayerShip(ctx, shipId, s, { t: t, rm: reducedMotion, core: crush.core });
      ctx.restore();
    });
  }

  // The death ray: the charging sphere round the ship, then the beam from
  // its nose to the arena's edge (deathray.js draws both).
  var rayFlashAt = -1e9, lastRayHit = 0;
  function drawDeathRay(s) {
    var ray = s.ray, dc = T.deathRay, t = performance.now() / 1000;
    if (ray.phase === 'charge') {
      forWrapped(s.x, s.y, 60, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        paintRayCharge(ctx, Math.min(1, ray.t / dc.chargeTime), t, reducedMotion, s.angle);
        ctx.restore();
      });
      return;
    }
    var g = Sim.rayGeometry(run);
    if (!g) return;
    ctx.save();
    ctx.translate(g.x0, g.y0);
    ctx.rotate(g.angle);
    paintRayBeam(ctx, g.len, Math.min(1, ray.t / dc.fireTime), t, reducedMotion);
    ctx.restore();
  }

  // A blue-white flash over the arena as the beam leaves (softer under
  // reduced motion), gone in under a fifth of a second.
  function drawRayFlash() {
    var a = 1 - (performance.now() - rayFlashAt) / 180;
    if (a <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(140, 200, 255, ' + (a * (reducedMotion ? 0.12 : 0.3)).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // A homing missile in the current frame, pointing along +x, centred at
  // (cx, cy). Length is about 22 × k.
  function drawMissileBody(cx, cy, k, flame) {
    paintMissile(ctx, cx, cy, k, flame, reducedMotion);
  }

  // Missile buoy: an open olive ammo crate with two missiles standing in
  // it, noses up, and an orange status lamp on the lid hinge.
  function drawMissileCrate(urgent, t) {
    // Back wall and the open lid behind it.
    ctx.fillStyle = COLORS.crateDark;
    ctx.strokeStyle = COLORS.crateEdge;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-11, -2); ctx.lineTo(-9, -8); ctx.lineTo(9, -8); ctx.lineTo(11, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Two missiles, noses up, sitting in the crate.
    ctx.save();
    ctx.rotate(-Math.PI / 2);
    drawMissileBody(1.5, -4.5, 0.86, false);
    drawMissileBody(1.5, 4.5, 0.86, false);
    ctx.restore();
    // Front wall: planks, corner brackets and a stencilled band.
    ctx.fillStyle = COLORS.crate;
    ctx.strokeStyle = COLORS.crateEdge;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.rect(-12, 0, 24, 12);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = COLORS.crateDark;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-12, 4); ctx.lineTo(12, 4);
    ctx.moveTo(-12, 8); ctx.lineTo(12, 8);
    ctx.stroke();
    ctx.fillStyle = COLORS.crateEdge;
    [[-12, 0], [9, 0], [-12, 9], [9, 9]].forEach(function (c) { ctx.fillRect(c[0], c[1], 3, 3); });
    ctx.fillStyle = COLORS.missile;
    ctx.fillRect(-5, 4.6, 10, 2.8);
    // Status lamp: steady glow, gentle pulse (under 3 Hz even when urgent).
    var pulse = reducedMotion ? 1 : 0.6 + 0.4 * Math.abs(Math.sin(t * Math.PI * (urgent ? 2.5 : 1)));
    var baseAlpha = ctx.globalAlpha;
    ctx.globalAlpha = baseAlpha * pulse;
    ctx.fillStyle = urgent ? COLORS.buoyWarn : COLORS.missile;
    ctx.beginPath();
    ctx.arc(10.5, -8.5, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = baseAlpha;
  }

  function drawMissiles() {
    var list = run.missiles || [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      forWrapped(m.x, m.y, 30, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(m.angle);
        drawMissileBody(0, 0, SHIP_SCALE * 0.62, m.phase === 'boost');
        ctx.restore();
      });
    }
  }

  // Red crosshair on every locked target (once per target).
  function missileTargetInfo(tgt) {
    if (!tgt) return null;
    if (tgt.kind === 'alien') return run.alien ? { x: run.alien.x, y: run.alien.y, r: run.alien.radius } : null;
    if (tgt.kind === 'bolt') {
      var bl = (run.bolts || []).filter(function (o) { return o.id === tgt.id && !o.dead; })[0];
      return bl ? { x: bl.x, y: bl.y, r: 8 } : null;
    }
    for (var i = 0; i < run.rocks.length; i++) {
      var r = run.rocks[i];
      if (r.id === tgt.id) return r.dead ? null : { x: r.x, y: r.y, r: r.radius };
    }
    return null;
  }

  function drawCrosshairs() {
    var seen = {};
    var t = performance.now() / 1000, list = run.missiles || [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m.target || m.phase !== 'boost') continue;
      var key = m.target.kind === 'alien' ? 'alien' : m.target.kind[0] + m.target.id;
      if (seen[key]) continue;
      seen[key] = true;
      var info = missileTargetInfo(m.target);
      if (!info) continue;
      // Fresh locks zoom in from wide.
      var zoom = 0;
      for (var j = 0; j < lockFx.length; j++) if (lockFx[j].id === m.id) zoom = Math.max(zoom, 1 - lockFx[j].t / 0.35);
      var R = info.r + 9 + zoom * 26;
      var spin = reducedMotion ? 0 : t * 1.4;
      forWrapped(info.x, info.y, R + 12, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        ctx.strokeStyle = COLORS.crosshair;
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, Math.PI * 2);
        ctx.stroke();
        ctx.rotate(spin);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (var q = 0; q < 4; q++) {
          var a = q * Math.PI / 2;
          ctx.moveTo(Math.cos(a) * (R - 6), Math.sin(a) * (R - 6));
          ctx.lineTo(Math.cos(a) * (R + 8), Math.sin(a) * (R + 8));
        }
        ctx.stroke();
        ctx.rotate(-spin);
        ctx.globalAlpha = 1;
        ctx.fillStyle = COLORS.crosshair;
        ctx.beginPath();
        ctx.arc(0, 0, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }
  }

  function drawMissileBooms() {
    for (var i = 0; i < missileBooms.length; i++) {
      var b = missileBooms[i];
      var u = b.t / 0.45;
      forWrapped(b.x, b.y, 50, function (x, y) {
        var r = 8 + u * 34;
        var g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255, 244, 214, ' + (0.9 * (1 - u)) + ')');
        g.addColorStop(0.4, 'rgba(255, 179, 71, ' + (0.7 * (1 - u)) + ')');
        g.addColorStop(1, 'rgba(255, 74, 61, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  // Alien ship: its type's look from aliens.js. It never wraps, so it is
  // drawn once at its true position.
  function drawAlien(a) {
    // A Hunter wraps like the ship once in, so draw it on both sides while
    // it crosses an edge. Other aliens fly in and out over the edges.
    if (a.behavior === 'stalk' && a.entered && a.mode !== 'leave') {
      forWrapped(a.x, a.y, a.radius * 1.6, function (x, y) { drawAlienAt(a, x, y); });
    } else drawAlienAt(a, a.x, a.y);
  }

  function drawAlienAt(a, x, y) {
    ctx.save();
    ctx.translate(x, y);
    if (a.mode === 'beam' && a.beamId != null) {
      var b = run.buoys.concat(run.shieldPickups).filter(function (o) { return o.id === a.beamId && !o.dead; })[0];
      if (b) paintTractorBeam(ctx, Sim.wrapDelta(b.x - a.x, W), Sim.wrapDelta(b.y - a.y, H), performance.now() / 1000, reducedMotion);
    }
    paintAlien(a);
    ctx.restore();
  }

  // An alien's colours; a Scavenger with a stolen buoy aboard turns red.
  function currentLook(type, cargo) {
    var look = alienLook(type);
    if (!cargo || !look.loaded) return look;
    var out = {}, k;
    for (k in look) out[k] = look[k];
    for (k in look.loaded) out[k] = look.loaded[k];
    return out;
  }

  // What a Scavenger can steal, by kind: a buoy or a diamond's shield pickup.
  function lootName(kind) {
    return kind === 'rapid' ? 'rapid-fire buoy' : kind === 'missiles' ? 'missile buoy' : kind === 'nuke' ? 'nuke buoy'
      : kind === 'deathray' ? 'death ray buoy'
      : kind === 'halo' ? 'kinetic halo' : 'electric shield';
  }

  // The alien at the origin.
  function paintAlien(a) {
    paintAlienShip(ctx, a, performance.now() / 1000, reducedMotion);
  }

  // Hunter bolts: they wrap, so they are drawn on every side they touch.
  // Radioactive clouds: overlapping green puffs that churn slowly, fading in
  // and out; their edge stays close to the touch radius.
  function drawClouds() {
    var t = performance.now() / 1000, list = run.clouds || [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      forWrapped(c.x, c.y, c.radius * 1.2, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        paintCloud(c, t);
        ctx.restore();
      });
    }
  }

  function paintCloud(c, t) {
    var R = c.radius, rm = reducedMotion;
    var alpha = Math.min(1, c.age / 0.15) * Math.min(1, (c.life - c.age) / 0.5);
    if (alpha <= 0) return;
    var rng = Sim.mulberry32(c.id * 2654435761);
    var spin = rm ? 0 : t * 0.35;
    ctx.globalAlpha = alpha;
    // Halo of the whole cloud.
    var gl = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.1);
    gl.addColorStop(0, 'rgba(120, 255, 130, 0.34)');
    gl.addColorStop(0.75, 'rgba(60, 220, 90, 0.2)');
    gl.addColorStop(1, 'rgba(40, 200, 70, 0)');
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.arc(0, 0, R * 1.1, 0, Math.PI * 2); ctx.fill();
    // Puffs.
    for (var k = 0; k < 9; k++) {
      var a = rng() * Math.PI * 2 + spin * (k % 2 ? 1 : -1), d = R * 0.48 * Math.sqrt(rng());
      var pr = R * (0.46 + 0.2 * rng()) * (rm ? 1 : 1 + 0.08 * Math.sin(t * 2.2 + k));
      var px = Math.cos(a) * d, py = Math.sin(a) * d;
      var pg = ctx.createRadialGradient(px, py, 0, px, py, pr);
      pg.addColorStop(0, 'rgba(150, 255, 150, 0.4)');
      pg.addColorStop(0.6, 'rgba(70, 230, 100, 0.24)');
      pg.addColorStop(1, 'rgba(40, 190, 70, 0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    }
    // Glinting radioactive specks.
    ctx.fillStyle = COLORS.cloudSpeck;
    for (k = 0; k < 7; k++) {
      var sa = rng() * Math.PI * 2 + spin * 1.6, sd = R * 0.85 * rng();
      var tw = rm ? 0.7 : 0.5 + 0.5 * Math.sin(t * 9 + k * 2.1);
      ctx.globalAlpha = alpha * tw;
      ctx.fillRect(Math.cos(sa) * sd - 0.8, Math.sin(sa) * sd - 0.8, 1.6, 1.6);
    }
    ctx.globalAlpha = 1;
  }

  // The Saboteur's mines: every lamp blinks on the sim's shared clock.
  function paintMineAt(m) {
    paintMine(ctx, m, Sim.mineLit(run, m), Sim.mineAwake(m), T.alien.mines.wakeRadius, performance.now() / 1000, reducedMotion);
  }
  function drawMines() {
    var list = run.mines || [];
    var s = run.ship;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      forWrapped(m.x, m.y, T.alien.mines.wakeRadius + 2, function (x, y) {
        // Locked on: the magnet's lightning reaches for the ship.
        if (s.alive && Sim.mineAwake(m)) {
          mineLightning(m, x, y, x + Sim.wrapDelta(s.x - m.x, W), y + Sim.wrapDelta(s.y - m.y, H), m.mode === 'pull');
        }
        ctx.save();
        ctx.translate(x, y);
        paintMineAt(m);
        ctx.restore();
      });
    }
  }

  // A jagged arc of lightning from a mine (x0, y0) to the ship (x1, y1):
  // a red-orange glow round a white-hot core, with a fork or two, redrawn
  // with new kinks every frame. strong: the pull (two strands, bright);
  // otherwise the moment it wakes (one thin, flickering strand). Under
  // reduced motion the shape holds still and doesn't flicker.
  function mineLightning(m, x0, y0, x1, y1, strong) {
    var dx = x1 - x0, dy = y1 - y0, d = Math.sqrt(dx * dx + dy * dy);
    if (d < 4) return;
    var rnd = reducedMotion ? Sim.mulberry32(m.id * 7919) : Math.random;
    var flicker = reducedMotion ? 0.8 : strong ? 0.75 + 0.25 * rnd() : (rnd() < 0.55 ? 0.7 : 0.15);
    var nx = -dy / d, ny = dx / d, segs = Math.max(4, Math.round(d / 11)), amp = Math.min(11, 3 + d * 0.08);
    function strand(spread) {
      var pts = [[x0, y0]];
      for (var k = 1; k < segs; k++) {
        var u = k / segs, off = (rnd() * 2 - 1) * amp * spread * Math.sin(Math.PI * u);
        pts.push([x0 + dx * u + nx * off, y0 + dy * u + ny * off]);
      }
      pts.push([x1, y1]);
      return pts;
    }
    function stroke(pts, width, color) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (var k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.stroke();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    var n = strong ? 2 : 1;
    for (var j = 0; j < n; j++) {
      var pts = strand(j ? 0.7 : 1);
      stroke(pts, strong ? 7 : 4, 'rgba(255, 90, 50, ' + (0.22 * flicker) + ')');
      stroke(pts, strong ? 3 : 2, 'rgba(255, 150, 90, ' + (0.55 * flicker) + ')');
      stroke(pts, strong ? 1.2 : 0.8, 'rgba(255, 245, 230, ' + (0.95 * flicker) + ')');
      // A fork off a kink near the middle.
      if (strong && pts.length > 4) {
        var f = pts[1 + Math.floor(rnd() * (pts.length - 3))], fl = 8 + rnd() * 10, fa = Math.atan2(dy, dx) + (rnd() < 0.5 ? 0.8 : -0.8);
        var fork = [f, [f[0] + Math.cos(fa) * fl * 0.5 + nx * 2, f[1] + Math.sin(fa) * fl * 0.5 + ny * 2], [f[0] + Math.cos(fa) * fl, f[1] + Math.sin(fa) * fl]];
        stroke(fork, 2, 'rgba(255, 150, 90, ' + (0.4 * flicker) + ')');
        stroke(fork, 0.7, 'rgba(255, 245, 230, ' + (0.8 * flicker) + ')');
      }
    }
    ctx.restore();
  }

  function drawBolts() {
    var t = performance.now() / 1000, list = run.bolts || [];
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      forWrapped(b.x, b.y, 26, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        paintBolt(ctx, b, t, reducedMotion);
        ctx.restore();
      });
    }
  }

  // Buoy: a violet capsule with a countdown ring that drains and turns red in
  // the final seconds. Its beacon colour and emblem show what it holds: lime
  // with a trefoil for a nuke, magenta with chevrons for rapid fire, electric
  // blue with a lightning bolt for the death ray.
  function drawBuoy(b) {
    var bc = T.buoy;
    var rapid = b.kind === 'rapid', missiles = b.kind === 'missiles', ray = b.kind === 'deathray';
    var urgent = b.timer <= bc.warnTime;
    forWrapped(b.x, b.y, 40, function (x, y) {
      ctx.save();
      ctx.translate(x, y);
      // Faint blast-radius hint so players can judge a safe distance.
      ctx.strokeStyle = urgent ? 'rgba(255, 90, 79, 0.22)' : rapid ? 'rgba(255, 107, 214, 0.12)'
        : missiles ? 'rgba(255, 138, 42, 0.14)' : ray ? 'rgba(88, 184, 255, 0.14)' : 'rgba(198, 255, 107, 0.1)';
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bc.blastRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      paintBuoy(b);
      ctx.restore();

      // Seconds left.
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = urgent ? COLORS.buoyWarn : '#e6ecf8';
      ctx.fillText(String(Math.ceil(b.timer)), x, y - 31);
    });
  }

  // A buoy at the origin: countdown ring and capsule (or missile crate).
  function paintBuoy(b) {
    var bc = T.buoy;
    var rapid = b.kind === 'rapid', missiles = b.kind === 'missiles', ray = b.kind === 'deathray';
    var light = rapid ? COLORS.rapid : missiles ? COLORS.missile : ray ? RAY_COLORS.light : COLORS.buoyLight;
    var t = performance.now() / 1000;
    var frac = Math.max(0, b.timer / bc.lifetime);
    var urgent = b.timer <= bc.warnTime;

    // Countdown ring.
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = urgent ? COLORS.buoyWarn : light;
    ctx.beginPath();
    ctx.arc(0, 0, 19, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();

    ctx.save();
    ctx.rotate(reducedMotion ? 0 : Math.sin(t * 1.5) * 0.25);
    if (missiles) {
      drawMissileCrate(urgent, t);
      ctx.restore();
      return;
    }
    // Capsule body.
    ctx.fillStyle = COLORS.buoyShell;
    ctx.strokeStyle = COLORS.alienLight;
    ctx.lineWidth = 1.4;
    roundRect(-7, -11, 14, 22, 6);
    ctx.fill();
    ctx.stroke();
    // Emblem on the lower half of the capsule.
    ctx.strokeStyle = light;
    ctx.fillStyle = light;
    ctx.lineWidth = 1.3;
    if (rapid) {
      ctx.beginPath();
      ctx.moveTo(-3.5, 2); ctx.lineTo(0, 4.5); ctx.lineTo(3.5, 2);
      ctx.moveTo(-3.5, 5.5); ctx.lineTo(0, 8); ctx.lineTo(3.5, 5.5);
      ctx.stroke();
    } else if (ray) {
      paintRayEmblem(ctx, 5, light);
    } else {
      for (var k = 0; k < 3; k++) {
        var a0 = -Math.PI / 2 + k * Math.PI * 2 / 3;
        ctx.beginPath();
        ctx.moveTo(0, 5.5);
        ctx.arc(0, 5.5, 4, a0 - 0.5, a0 + 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Beacon: steady glow, gentle pulse (under 3 Hz even when urgent).
    var pulse = reducedMotion ? 1 : 0.6 + 0.4 * Math.abs(Math.sin(t * Math.PI * (urgent ? 2.5 : 1)));
    var baseAlpha = ctx.globalAlpha;
    ctx.globalAlpha = baseAlpha * pulse;
    ctx.fillStyle = urgent ? COLORS.buoyWarn : light;
    ctx.beginPath();
    ctx.arc(0, -4, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = baseAlpha;
    ctx.restore();
  }

  // Jagged ring of electric arcs: redrawn with fresh jitter each frame so it
  // crackles (steadier, lower jitter under reduced motion).
  function electricRing(radius, jitter, segments, seed) {
    ctx.beginPath();
    for (var i = 0; i <= segments; i++) {
      var a = (i / segments) * Math.PI * 2;
      var j = reducedMotion
        ? Math.sin(a * 7 + seed) * jitter * 0.4
        : (Math.random() - 0.5) * 2 * jitter;
      var r = radius + j;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  }

  function drawShieldAura(t) {
    var R = FX.shieldRadius;
    var glow = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R + 6);
    glow.addColorStop(0, 'rgba(122, 184, 255, 0)');
    glow.addColorStop(0.8, 'rgba(122, 184, 255, 0.16)');
    glow.addColorStop(1, 'rgba(122, 184, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, R + 6, 0, Math.PI * 2);
    ctx.fill();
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

  // A small faceted diamond, pointing along +x, drawn at the origin.
  function haloGem(size) {
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(0, size * 0.62);
    ctx.lineTo(-size * 0.75, 0);
    ctx.lineTo(0, -size * 0.62);
    ctx.closePath();
    var g = ctx.createLinearGradient(-size, -size, size, size);
    g.addColorStop(0, '#e8fbff');
    g.addColorStop(0.5, COLORS.halo);
    g.addColorStop(1, '#4fb6dc');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = COLORS.haloRim;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.beginPath();
    ctx.moveTo(-size * 0.75, 0); ctx.lineTo(size, 0);
    ctx.stroke();
  }

  // Kinetic halo: the remaining diamonds on their orbit, with a faint orbit
  // line and a short motion trail. Positions come from the simulation.
  function drawHalo(ship) {
    var hc = T.halo;
    forWrapped(ship.x, ship.y, hc.orbitRadius + 12, function (x, y) {
      ctx.strokeStyle = 'rgba(159, 232, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 7]);
      ctx.beginPath();
      ctx.arc(x, y, hc.orbitRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    });
    Sim.haloPositions(ship).forEach(function (d) {
      forWrapped(d.x, d.y, 14, function (x, y) {
        var cx = x - Math.cos(d.angle) * hc.orbitRadius, cy = y - Math.sin(d.angle) * hc.orbitRadius;
        if (!reducedMotion) {
          ctx.strokeStyle = 'rgba(159, 232, 255, 0.35)';
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(cx, cy, hc.orbitRadius, d.angle - 0.45, d.angle - 0.08);
          ctx.stroke();
        }
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(d.angle + Math.PI / 2); // nose along the direction of travel
        ctx.shadowColor = COLORS.halo;
        ctx.shadowBlur = 10;
        haloGem(9);
        ctx.restore();
      });
    });
  }

  function drawHaloPickup(p) {
    var t = performance.now() / 1000;
    var bob = reducedMotion ? 0 : Math.sin(t * 2.4) * 2;
    var spin = reducedMotion ? 0 : t * Math.PI; // same pace as the real halo
    forWrapped(p.x, p.y, 24, function (x, y) {
      ctx.save();
      ctx.translate(x, y + bob);
      paintHaloPickup(spin);
      ctx.restore();
    });
  }

  // A halo pickup at the origin.
  function paintHaloPickup(spin) {
    ctx.save();
    var g = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
    g.addColorStop(0, 'rgba(232, 251, 255, 0.5)');
    g.addColorStop(1, 'rgba(159, 232, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(159, 232, 255, 0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.stroke();
    for (var k = 0; k < 3; k++) {
      var a = spin + k * Math.PI * 2 / 3;
      ctx.save();
      ctx.translate(Math.cos(a) * 12, Math.sin(a) * 12);
      ctx.rotate(a + Math.PI / 2);
      haloGem(5.5);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawShieldPickup(p) {
    if (p.kind === 'halo') { drawHaloPickup(p); return; }
    var t = performance.now() / 1000;
    var bob = reducedMotion ? 0 : Math.sin(t * 2.4) * 2;
    forWrapped(p.x, p.y, 24, function (x, y) {
      ctx.save();
      ctx.translate(x, y + bob);
      paintShieldPickup(t);
      ctx.restore();
    });
  }

  // An electric shield pickup at the origin.
  function paintShieldPickup(t) {
    ctx.save();
    var g = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
    g.addColorStop(0, 'rgba(228, 243, 255, 0.55)');
    g.addColorStop(1, 'rgba(122, 184, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = COLORS.shield;
    ctx.lineWidth = 1.5;
    electricRing(13, 1.8, 18, t);
    ctx.stroke();
    // Shield emblem.
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(6, -5);
    ctx.quadraticCurveTo(6, 4, 0, 8);
    ctx.quadraticCurveTo(-6, 4, -6, -5);
    ctx.closePath();
    ctx.fillStyle = '#1b3a66';
    ctx.fill();
    ctx.strokeStyle = COLORS.shieldArc;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = COLORS.shield;
    ctx.beginPath();
    ctx.moveTo(-1.5, -4); ctx.lineTo(1.5, -0.5); ctx.lineTo(-1, 0.5); ctx.lineTo(1.5, 4.5);
    ctx.stroke();
    ctx.restore();
  }

  // Buoy blasts: fireballs whose edge tracks the shockwave's hit radius
  // while it grows, then cool to smoke (see blastFireState in nuke.js).
  function drawBlasts() {
    for (var i = 0; i < blastFx.length; i++) {
      var st = blastFx[i].st;
      if (!st || !st.fireball) continue;
      forWrapped(blastFx[i].x, blastFx[i].y, st.fireball.R + 4, function (x, y) {
        ctx.save();
        drawFireball(x, y, st);
        ctx.restore();
      });
    }
  }

  // The nuke (timing, shape and colours in nuke.js): the fire ring and the
  // fireball round ground zero, then the flash over everything.
  function drawNukeFx() {
    var st = nukeNow;
    if (!st) return;
    var x = nukeFx.x, y = nukeFx.y;
    ctx.save();
    if (st.ring) drawFireRing(x, y, st);
    if (st.fireball) drawFireball(x, y, st);
    ctx.restore();
    if (st.flash > 0) {
      var peak = reducedMotion ? 0.25 : 0.65;
      ctx.fillStyle = 'rgba(255, 248, 232, ' + (peak * st.flash).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  // Adds a closed outline round (x, y) whose radius at angle phi is r(phi).
  // Fine enough for the smallest flame tongues.
  function nukeOutline(x, y, r) {
    var N = 480;
    for (var i = 0; i <= N; i++) {
      var phi = i / N * Math.PI * 2, rr = Math.max(0, r(phi));
      var px = x + Math.cos(phi) * rr, py = y + Math.sin(phi) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  // Fills the ring between two outlines with a radial gradient whose colour
  // stops are given at radii (stops: [[radius, colour], …], inner first).
  function nukeBand(x, y, inner, outer, stops) {
    var r0 = stops[0][0], r1 = stops[stops.length - 1][0];
    var g = ctx.createRadialGradient(x, y, r0, x, y, Math.max(r1, r0 + 1));
    for (var i = 0; i < stops.length; i++) {
      g.addColorStop(Math.min(1, Math.max(0, (stops[i][0] - r0) / Math.max(1, r1 - r0))), stops[i][1]);
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    nukeOutline(x, y, outer);
    nukeOutline(x, y, inner);
    ctx.fill('evenodd');
  }

  // The blast front. Inward from the leading edge: flame tongues licking
  // ahead, a white-hot edge, a burning band (yellow to deep red) and a glow
  // fading behind it. All drawn additively, so it lights what it passes over.
  function drawFireRing(x, y, st, col) {
    col = col || fireColor;
    var ring = st.ring, R = ring.R, h = ring.heat, a = ring.alpha;
    var inner = function (phi) { return R - ring.front * (1 + 0.35 * st.noise(phi + 2.1)); };
    var edge = function (phi) { return R + ring.lick * 0.25 * st.noise(phi); };
    var tips = function (phi) { return edge(phi) + ring.lick * (0.15 + st.tongue(phi) * (0.7 + 0.3 * st.noise(phi * 1.7))); };
    var back = Math.max(0, R - ring.front * 1.35 - ring.burn);
    var bandIn = Math.max(0, R - ring.front * 1.35);
    ctx.globalCompositeOperation = 'lighter';
    // Afterglow behind the front.
    nukeBand(x, y, function () { return back; }, inner, [
      [back, col(h * 0.5, 0)],
      [bandIn, col(h * 0.6, 0.22 * a)]
    ]);
    // The burning band.
    nukeBand(x, y, inner, edge, [
      [bandIn, col(h * 0.45, 0.45 * a)],
      [R - ring.front * 0.5, col(h * 0.7, 0.75 * a)],
      [R, col(h * 0.95, 0.95 * a)]
    ]);
    // Flame tongues ahead of it.
    nukeBand(x, y, edge, tips, [
      [R - ring.lick * 0.25, col(h * 0.9, 0.9 * a)],
      [R + ring.lick * 0.5, col(h * 0.7, 0.55 * a)],
      [R + ring.lick * 1.2, col(h * 0.5, 0)]
    ]);
    // White-hot leading edge.
    ctx.strokeStyle = col(h + 0.25, 0.75 * a);
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    nukeOutline(x, y, edge);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  // The fireball: billows of glowing gas round a white-hot heart, cooling
  // through orange and red to a fading pall of smoke.
  function drawFireball(x, y, st, col) {
    col = col || fireColor;
    var f = st.fireball, R = f.R, heat = f.heat, a = f.alpha;
    if (R < 1 || a <= 0) return;
    ctx.globalCompositeOperation = 'lighter';
    var glow = Math.max(0, (heat - 0.25) / 0.75);   // billows only while hot
    if (glow > 0) {
      for (var k = 0; k < 9; k++) {
        var phi = k / 9 * Math.PI * 2 + 0.35 * st.noise(k * 0.9);
        var off = R * (0.3 + 0.1 * st.noise(phi * 3 + 1));
        var bx = x + Math.cos(phi) * off, by = y + Math.sin(phi) * off, br = R * 0.62;
        var bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        bg.addColorStop(0, col(heat * 0.85, 0.35 * a * glow));
        bg.addColorStop(0.6, col(heat * 0.7, 0.15 * a * glow));
        bg.addColorStop(1, col(heat * 0.6, 0));
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (heat < 0.35) ctx.globalCompositeOperation = 'source-over'; // smoke dims what's behind it
    var g = ctx.createRadialGradient(x, y, 0, x, y, R);
    var core = heat < 0.35 ? 0.6 * a : a;
    g.addColorStop(0, col(heat, core));
    g.addColorStop(0.45, col(heat * 0.85, 0.8 * core));
    g.addColorStop(1, col(heat * 0.55, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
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

  function drawParticles(exhaustPass) {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var isExhaust = !!p.exhaust;
      if (isExhaust !== exhaustPass) continue;
      var a = p.life / p.max;
      // Effects stay translucent so they never hide ship, shots or rocks.
      ctx.globalAlpha = Math.min(isExhaust ? 0.55 : 0.8, a);
      ctx.fillStyle = p.color;
      if (p.shard) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.moveTo(p.size, 0);
        ctx.lineTo(-p.size * 0.6, p.size * 0.5);
        ctx.lineTo(-p.size * 0.4, -p.size * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (p.smoke) {
        // Smoke puffs swell and thin out as they age.
        ctx.globalAlpha = 0.35 * a;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - a), 0, Math.PI * 2);
        ctx.fill();
      } else {
        var sz = p.size * (isExhaust ? 0.6 + a * 0.6 : 1);
        ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawPopups() {
    if (!popups.length) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (var i = 0; i < popups.length; i++) {
      var p = popups[i];
      var a = 1 - p.t / FX.popupTime;
      var rise = reducedMotion ? 0 : p.t * 28;
      ctx.globalAlpha = Math.max(0, a);
      ctx.font = (p.big ? '700 24px' : p.hot ? '700 17px' : '600 14px') + ' "Space Grotesk", system-ui, sans-serif';
      ctx.fillStyle = p.color || (p.big ? COLORS.alienCore : p.hot ? COLORS.amber : '#e6ecf8');
      ctx.fillText(p.text, p.x, p.y - 18 - rise);
    }
    ctx.globalAlpha = 1;
  }

  function drawBanner() {
    var text = null, sub = null, alpha = 1;
    if (banner) {
      text = banner.text;
      sub = banner.sub;
      var r = banner.t / banner.max;
      alpha = r < 0.15 ? r / 0.15 : r > 0.75 ? (1 - r) / 0.25 : 1;
    }
    if (run && !run.ship.alive && run.lives > 0 && run.waitingForClear) {
      text = 'Holding position';
      sub = 'Waiting for a clear lane to respawn';
      alpha = 1;
    }
    if (!text) return;
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 44px "Space Grotesk", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(5, 7, 13, 0.6)';
    ctx.fillText(text, W / 2 + 2, H * 0.32 + 2);
    ctx.fillStyle = '#f4f6fb';
    ctx.fillText(text, W / 2, H * 0.32);
    if (sub) {
      ctx.font = '500 18px Inter, system-ui, sans-serif';
      ctx.fillStyle = COLORS.amber;
      ctx.fillText(sub, W / 2, H * 0.32 + 38);
    }
    ctx.globalAlpha = 1;
  }

  function makeDecoRocks() {
    var rng = Sim.mulberry32(20081979);
    var sizes = ['large', 'large', 'medium', 'small', 'medium', 'small'];
    var mats = ['stone', 'iron', 'copper', 'diamond', 'uranium', 'obsidian'];
    return sizes.map(function (size, i) {
      return {
        material: mats[i], hp: 1, maxHp: 1,
        id: -1 - i, size: size, radius: T.rocks.sizes[size].radius,
        x: rng() * W, y: rng() * H, rot: rng() * 6,
        seed: (rng() * 0xffffffff) >>> 0
      };
    });
  }

  // ── Boot ───────────────────────────────────────────────────────────────
  updateMuteButton();
  updateMusicButton();
  showOverlay('ready');
  resize();
  updateHud();
  startLoop();

  var instance = {
    destroy: function () {
      if (destroyed) return;
      saveBest();
      destroyed = true;
      stopLoop();
      listeners.abort();
      if (rulesFetch) rulesFetch.abort();
      closeRules();
      hudUi.destroy();
      if (ro) ro.disconnect();
      audio.close();
      if (fullscreenElement() === root) { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (err) {} }
      document.documentElement.classList.remove('sd-full-page');
      root.innerHTML = '';
      root.classList.remove('sd-root', 'sd-touch-mode', 'sd-overlay-open', 'sd-has-focus', 'sd-streak-on', 'sd-repair-gain', 'sd-repair-loss', 'sd-full');
      delete root.__shardDrift;
    },
    // Read-only hooks used by automated checks.
    get mode() { return mode; },
    get run() { return run; },
    get sky() { return sky; },
    get loopActive() { return rafId !== 0; }
  };
  root.__shardDrift = instance;
  return instance;
}

// Kept for automated checks and any non-module caller.
window.ShardDrift = { mount: mount };
