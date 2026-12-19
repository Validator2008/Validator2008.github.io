/*
 * Shard Drift — the score bar and its action buttons (Nuke, Missile, Ray, Pause).
 * update() reads the run and refreshes only what changed.
 */
import { T } from './config.js';

export function createHud(root) {
  var $ = function (sel) { return root.querySelector(sel); };
  var run = null, mode = 'ready', best = 0;
  var hud = {
    score: $('[data-hud="score"]'),
    best: $('[data-hud="best"]'),
    wave: $('[data-hud="wave"]'),
    lives: $('[data-hud="lives"]'),
    repairBar: $('[data-hud="repair-bar"]'),
    streakWrap: $('[data-hud="streak-wrap"]'),
    streak: $('[data-hud="streak"]'),
    streakBar: $('[data-hud="streak-bar"]'),
    nukes: $('[data-hud="nukes"]'),
    shield: $('[data-hud="shield"]'),
    rapid: $('[data-hud="rapid"]'),
    halo: $('[data-hud="halo"]'),
    powerWrap: $('[data-hud="power-wrap"]'),
    powerName: $('[data-hud="power-name"]'),
    power: $('[data-hud="power"]'),
    powerBar: $('[data-hud="power-bar"]')
  };
  var powerBtns = Array.prototype.slice.call(root.querySelectorAll('[data-action="power"]'));
  var nukeBtns = Array.prototype.slice.call(root.querySelectorAll('[data-action="nuke"]'));
  var missileBtns = Array.prototype.slice.call(root.querySelectorAll('[data-action="missile"]'));
  var rayBtns = Array.prototype.slice.call(root.querySelectorAll('[data-action="deathray"]'));
  var pauseBtns = Array.prototype.slice.call(root.querySelectorAll('[data-action="pause"]'));
  var pauseBtn = {
    set textContent(v) { pauseBtns.forEach(function (b) { b.textContent = v; }); },
    setAttribute: function (k, v) { pauseBtns.forEach(function (b) { b.setAttribute(k, v); }); },
    set disabled(v) { pauseBtns.forEach(function (b) { b.disabled = v; }); }
  };
  var hudCache = {};

  // ── HUD ────────────────────────────────────────────────────────────────
  // Restarts a short CSS flash on the HUD (e.g. the repair meter).
  var hudFlashTimers = {};
  function flashHud(cls) {
    root.classList.remove(cls);
    void root.offsetWidth;
    root.classList.add(cls);
    clearTimeout(hudFlashTimers[cls]);
    hudFlashTimers[cls] = setTimeout(function () { root.classList.remove(cls); }, 900);
  }

  function setHud(key, el, value, attr) {
    if (hudCache[key] === value) return;
    hudCache[key] = value;
    if (attr) el.setAttribute(attr, value);
    else el.textContent = value;
  }

  function updateHud() {
    var score = run ? run.score : 0;
    setHud('score', hud.score, score.toLocaleString());
    setHud('best', hud.best, Math.max(best, score).toLocaleString());
    setHud('wave', hud.wave, run ? String(run.wave) : '–');
    var lives = run ? run.lives : T.lives.start;
    setHud('lives', hud.lives, lives > 0 ? new Array(lives + 1).join('▲ ').trim() : '0');
    var repairPct = run ? Math.floor(100 * run.repair.value / run.repair.target) : 0;
    setHud('livesLabel', hud.lives, lives + (lives === 1 ? ' life' : ' lives') + ', repair meter ' + repairPct + '%', 'aria-label');
    var repairX = run ? Math.min(1, run.repair.value / run.repair.target).toFixed(3) : '0';
    if (hudCache.repair !== repairX) {
      hudCache.repair = repairX;
      hud.repairBar.style.transform = 'scaleX(' + repairX + ')';
    }
    pauseBtn.disabled = !(mode === 'playing' || mode === 'paused');
    var nukes = run ? run.nukes : 0;
    setHud('nukes', hud.nukes, String(nukes));
    var canNuke = mode === 'playing' && nukes > 0 && run.ship.alive;
    if (hudCache.canNuke !== canNuke || hudCache.nukeLabel !== nukes) {
      hudCache.canNuke = canNuke;
      hudCache.nukeLabel = nukes;
      nukeBtns.forEach(function (b) {
        b.disabled = !canNuke;
        b.textContent = nukes > 0 ? 'Nuke ×' + nukes : 'Nuke';
      });
    }
    root.classList.toggle('sd-has-nukes', nukes > 0);
    var missiles = run && run.ship.alive ? run.ship.missiles : 0;
    var canMissile = mode === 'playing' && missiles > 0;
    if (hudCache.canMissile !== canMissile || hudCache.missileLabel !== missiles) {
      hudCache.canMissile = canMissile;
      hudCache.missileLabel = missiles;
      missileBtns.forEach(function (b) {
        b.disabled = !canMissile;
        b.textContent = missiles > 0 ? 'Missile ×' + missiles : 'Missile';
      });
    }
    root.classList.toggle('sd-has-missiles', missiles > 0);
    var rays = run && run.ship.alive ? run.ship.deathRays : 0;
    var canRay = mode === 'playing' && rays > 0 && !run.ship.ray;
    if (hudCache.canRay !== canRay || hudCache.rayLabel !== rays) {
      hudCache.canRay = canRay;
      hudCache.rayLabel = rays;
      rayBtns.forEach(function (b) {
        b.disabled = !canRay;
        b.textContent = rays > 0 ? 'Ray ×' + rays : 'Ray';
      });
    }
    root.classList.toggle('sd-has-rays', rays > 0);
    updatePower();
    var shielded = !!(run && run.ship.alive && run.ship.shield);
    setHud('shield', hud.shield, shielded ? 'ON' : '–');
    root.classList.toggle('sd-has-shield', shielded);
    var haloLeft = run && run.ship.alive && run.ship.halo ? run.ship.halo.slots.filter(Boolean).length : 0;
    setHud('halo', hud.halo, haloLeft ? new Array(haloLeft + 1).join('◆') : '–');
    setHud('haloLabel', hud.halo, haloLeft ? 'Kinetic halo, ' + haloLeft + ' left' : 'No kinetic halo', 'aria-label');
    root.classList.toggle('sd-has-halo', haloLeft > 0);
    var rapidLeft = run && run.ship.alive ? run.ship.rapidFire : 0;
    setHud('rapid', hud.rapid, rapidLeft > 0 ? Math.ceil(rapidLeft) + 's' : '–');
    root.classList.toggle('sd-has-rapid', rapidLeft > 0);
    var mult = run && mode !== 'ready' ? run.streak.mult : 1;
    setHud('streak', hud.streak, '×' + mult);
    root.classList.toggle('sd-streak-on', mult > 1);
    if (mult > 1) {
      var remain = Math.max(0, 1 - run.streak.sinceKill / T.streak.window);
      hud.streakBar.style.transform = 'scaleX(' + remain.toFixed(3) + ')';
    }
  }

  // The ship's super power: its name over the charge (or READY / the
  // seconds left while it runs), a bar, and the Q button once charged.
  // Hidden for a design without one.
  function updatePower() {
    var p = run && run.power;
    var has = !!p;
    if (hudCache.hasPower !== has) {
      hudCache.hasPower = has;
      powerBtns.forEach(function (b) { b.hidden = !has; }); // the meter is one of them
    }
    root.classList.toggle('sd-has-power', has);
    if (!has) return;
    var active = p.active > 0, ready = p.ready && !active;
    var pct = Math.floor(p.charge);
    setHud('powerName', hud.powerName, p.name.split(' ')[0]); // the full name is in its label
    setHud('power', hud.power, active ? Math.ceil(p.active) + 's' : ready ? 'READY' : pct + '%');

    var x = Math.min(1, p.charge / T.power.full).toFixed(3); // empty while it runs
    if (hudCache.powerBar !== x) {
      hudCache.powerBar = x;
      hud.powerBar.style.transform = 'scaleX(' + x + ')';
    }
    root.classList.toggle('sd-power-ready', ready);
    root.classList.toggle('sd-power-active', active);
    var canUse = mode === 'playing' && ready && run.ship.alive;
    var short = p.name.split(' ')[0];
    var label = p.name + (active ? ', active' : ready ? ', ready: press Q' : ', charging, ' + pct + '%');
    if (hudCache.canPower !== canUse || hudCache.powerLabel !== label) {
      hudCache.canPower = canUse;
      hudCache.powerLabel = label;
      powerBtns.forEach(function (b) {
        b.disabled = !canUse;
        if (b === hud.powerWrap) {
          b.setAttribute('aria-label', label);
          b.title = p.name + ': ' + (ready ? 'ready, press Q or click' : 'charges as you fly');
        } else {
          b.textContent = short;
          b.setAttribute('aria-label', 'Use ' + p.name);
        }
      });
    }
  }

  return {
    pauseBtn: pauseBtn,
    flash: flashHud,
    update: function (r, m, b) { run = r; mode = m; best = b; updateHud(); },
    destroy: function () { Object.keys(hudFlashTimers).forEach(function (k) { clearTimeout(hudFlashTimers[k]); }); }
  };
}
