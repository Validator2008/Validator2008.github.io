/*
 * Shard Drift — simulation core.
 *
 * Pure game logic with no DOM, canvas or audio access, so it can run in the
 * browser (window.ShardDriftSim) or under Node for headless checks
 * (module.exports). Everything advances on a fixed step, so flight and fire
 * cadence are identical at 60 Hz, 120 Hz or any other refresh rate.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShardDriftSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── Tuning ────────────────────────────────────────────────────────────────
  // All gameplay numbers live here so they can be adjusted after playtesting.
  // Distances are in arena units (the arena is a fixed logical 960×720 space
  // scaled to fit its container), times in seconds, angles in radians.
  var TUNING = {
    arena: { width: 960, height: 720 },
    step: 1 / 120,          // fixed simulation step
    maxFrameDelta: 0.1,     // longest frame we will catch up on (avoids spirals)

    ship: {
      radius: 19,           // visual radius (used for seam drawing)
      hitRadius: 13,        // collision radius: a little forgiving
      turnSpeed: 4.4,       // rad/s
      thrust: 430,          // units/s²
      drag: 0.55,           // exponential drag per second (light)
      maxSpeed: 430,        // units/s
      startAngle: -Math.PI / 2 // nose up
    },

    shots: {
      rate: 6,              // shots per second while Fire is held
      speed: 640,           // units/s, added to the ship's velocity
      inheritVelocity: 1,   // share of ship velocity the shot inherits
      life: 1.0,            // seconds before a shot expires
      radius: 2.5,
      muzzleOffset: 24      // spawn distance in front of the ship's centre
    },

    rocks: {
      sizes: {
        large:  { radius: 46, speedMin: 30, speedMax: 56,  spin: 0.45, points: 30,  splitInto: 'medium' },
        medium: { radius: 26, speedMin: 50, speedMax: 90,  spin: 1.0,  points: 75,  splitInto: 'small' },
        small:  { radius: 14, speedMin: 78, speedMax: 132, spin: 1.7,  points: 150, splitInto: null }
      },
      // Material of each large rock, picked by weight; fragments inherit it.
      // hits = shots needed to break a rock (and each of its fragments).
      // pointsScale multiplies the size's base points (before the streak).
      materials: {
        stone:   { weight: 1,    hits: 1, pointsScale: 1 },
        iron:    { weight: 1,    hits: 1, pointsScale: 1 },
        copper:  { weight: 1,    hits: 1, pointsScale: 1 },
        diamond: { weight: 0.35, hits: 2, pointsScale: 1.5 }  // rarest: ≈ 10% of large rocks
      },
      splitCount: 2,
      hitScale: 0.9,        // collision circle relative to drawn radius
      childSpread: 1.1,     // radians between the two fragments' headings
      childJitter: 0.35     // random heading variation per fragment
    },

    waves: {
      startRocks: 4,
      rocksPerWave: 1,
      maxRocks: 9,
      speedStepPerWave: 0.07, // drift speed multiplier added each wave
      speedCap: 1.6,          // drift speed multiplier ceiling
      spawnClearance: 260,    // min distance from the ship for new large rocks
      clearDelay: 2.0         // pause between a wave clear and the next wave
    },

    lives: {
      start: 3,
      respawnDelay: 1.2,    // time after a crash before respawn is attempted
      invulnerable: 1.5,    // post-respawn invulnerability
      safeRadius: 130,      // clear space required around a respawn point
      gameOverDelay: 1.6    // let the final explosion play before game over
    },

    alien: {
      fromWave: 3,            // first wave with alien flybys
      firstDelayMin: 6,       // seconds into a wave before the first flyby
      firstDelayMax: 14,
      repeatDelayMin: 12,     // gap after an alien leaves or is destroyed
      repeatDelayMax: 24,
      // Speed is drawn from the small rock's range (and wave scaling), so it
      // moves at the pace of the smallest fragments.
      speedFrom: 'small',
      radius: 17,             // visual radius
      hitRadius: 14,
      points: 1000,           // flat bonus, not multiplied by the streak
      weaveAmplitude: 0.75,   // radians either side of its course
      weaveFrequency: 1.7,    // rad/s of the weave oscillation
      courseDrift: 0.08,      // max rad/s its underlying course bends
      entryJitter: 0.35,      // radians of random entry angle
      spawnClearance: 220,    // entry point must be this far from the ship
      maxLifetime: 25         // safety net if it lingers
    },

    streak: {
      window: 2.0,          // seconds between destructions to keep a streak
      step: 1,              // multiplier increase per chained destruction
      max: 3
    }
  };

  var W = TUNING.arena.width;
  var H = TUNING.arena.height;

  // ── Helpers ───────────────────────────────────────────────────────────────
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function wrapCoord(v, size) {
    v = v % size;
    return v < 0 ? v + size : v;
  }

  // Shortest signed delta on a wrapping axis.
  function wrapDelta(d, size) {
    return d - size * Math.round(d / size);
  }

  // Squared distance between two points across the wraparound seams.
  function wrappedDist2(ax, ay, bx, by) {
    var dx = wrapDelta(ax - bx, W);
    var dy = wrapDelta(ay - by, H);
    return dx * dx + dy * dy;
  }

  function rand(rng, min, max) { return min + (max - min) * rng(); }

  // ── Run state ─────────────────────────────────────────────────────────────
  function createRun(opts) {
    opts = opts || {};
    var seed = opts.seed != null ? opts.seed : (Math.random() * 0xffffffff) >>> 0;
    var state = {
      rng: mulberry32(seed),
      seed: seed,
      nextId: 1,
      time: 0,
      accumulator: 0,
      phase: 'playing',      // 'playing' | 'over'
      score: 0,
      lives: TUNING.lives.start,
      wave: 0,
      ship: null,
      shots: [],
      rocks: [],
      fireCooldown: 0,
      streak: { mult: 1, sinceKill: Infinity },
      respawnTimer: 0,
      waitingForClear: false,
      waveTimer: -1,         // >= 0 while counting down to the next wave
      alien: null,
      alienTimer: -1,        // >= 0 while counting down to the next flyby
      gameOverTimer: -1,
      events: []
    };
    state.ship = makeShip(W / 2, H / 2);
    if (opts.startWave !== false) startWave(state);
    return state;
  }

  function makeShip(x, y) {
    return {
      x: x, y: y, vx: 0, vy: 0,
      angle: TUNING.ship.startAngle,
      alive: true,
      invulnerable: 0,
      thrusting: false
    };
  }

  function resetStreak(state) {
    var hadStreak = state.streak.mult > 1;
    state.streak.mult = 1;
    state.streak.sinceKill = Infinity;
    if (hadStreak) state.events.push({ type: 'streakEnd' });
  }

  function pickMaterial(rng) {
    var mats = TUNING.rocks.materials, total = 0, k;
    for (k in mats) total += mats[k].weight;
    var roll = rng() * total;
    for (k in mats) {
      roll -= mats[k].weight;
      if (roll < 0) return k;
    }
    return k;
  }

  function addRock(state, size, x, y, heading, speedScale, material) {
    var def = TUNING.rocks.sizes[size];
    material = material || pickMaterial(state.rng);
    var hits = TUNING.rocks.materials[material].hits;
    var speed = rand(state.rng, def.speedMin, def.speedMax) * speedScale;
    var rock = {
      id: state.nextId++,
      size: size,
      radius: def.radius,
      x: wrapCoord(x, W),
      y: wrapCoord(y, H),
      vx: Math.cos(heading) * speed,
      vy: Math.sin(heading) * speed,
      rot: state.rng() * Math.PI * 2,
      spin: (state.rng() < 0.5 ? -1 : 1) * def.spin * rand(state.rng, 0.6, 1.2),
      seed: (state.rng() * 0xffffffff) >>> 0,
      material: material,
      hp: hits,
      maxHp: hits,
      dead: false
    };
    state.rocks.push(rock);
    return rock;
  }

  function waveSpeedScale(wave) {
    var w = TUNING.waves;
    return Math.min(w.speedCap, 1 + w.speedStepPerWave * (wave - 1));
  }

  function waveRockCount(wave) {
    var w = TUNING.waves;
    return Math.min(w.maxRocks, w.startRocks + w.rocksPerWave * (wave - 1));
  }

  function startWave(state) {
    state.wave += 1;
    state.waveTimer = -1;
    resetStreak(state);
    var ac = TUNING.alien;
    state.alienTimer = state.wave >= ac.fromWave
      ? rand(state.rng, ac.firstDelayMin, ac.firstDelayMax) : -1;
    var count = waveRockCount(state.wave);
    var scale = waveSpeedScale(state.wave);
    var clearance = TUNING.waves.spawnClearance + TUNING.rocks.sizes.large.radius;
    // Keep away from the ship, or from the respawn point if it is down.
    var avoid = state.ship.alive
      ? [{ x: state.ship.x, y: state.ship.y }]
      : [{ x: state.ship.x, y: state.ship.y }, { x: W / 2, y: H / 2 }];
    for (var i = 0; i < count; i++) {
      var x = 0, y = 0, best = null, bestD = -1;
      for (var tries = 0; tries < 60; tries++) {
        x = state.rng() * W;
        y = state.rng() * H;
        var minD = Infinity;
        for (var a = 0; a < avoid.length; a++) {
          minD = Math.min(minD, wrappedDist2(x, y, avoid[a].x, avoid[a].y));
        }
        if (minD > bestD) { bestD = minD; best = { x: x, y: y }; }
        if (minD >= clearance * clearance) break;
      }
      addRock(state, 'large', best.x, best.y, state.rng() * Math.PI * 2, scale);
    }
    state.events.push({ type: 'waveStart', wave: state.wave, rocks: count });
  }

  // ── Alien flyby ───────────────────────────────────────────────────────────
  // Enters from just outside one edge and weaves across. It does not wrap:
  // it leaves for good once it exits the arena.
  function alienSpeed(state) {
    var def = TUNING.rocks.sizes[TUNING.alien.speedFrom];
    return rand(state.rng, def.speedMin, def.speedMax) * waveSpeedScale(state.wave);
  }

  function spawnAlien(state) {
    var ac = TUNING.alien;
    var m = ac.radius + 2;
    var start = Math.floor(state.rng() * 4);
    var entry = null;
    for (var k = 0; k < 4; k++) {
      var edge = (start + k) % 4;
      var along = rand(state.rng, 0.15, 0.85);
      var e = edge === 0 ? { x: -m, y: along * H, heading: 0 }
        : edge === 1 ? { x: W + m, y: along * H, heading: Math.PI }
        : edge === 2 ? { x: along * W, y: -m, heading: Math.PI / 2 }
        : { x: along * W, y: H + m, heading: -Math.PI / 2 };
      entry = e;
      var clear = ac.spawnClearance;
      if (!state.ship.alive || wrappedDist2(e.x, e.y, state.ship.x, state.ship.y) >= clear * clear) break;
    }
    var base = entry.heading + rand(state.rng, -ac.entryJitter, ac.entryJitter);
    var a = {
      id: state.nextId++,
      x: entry.x, y: entry.y, vx: 0, vy: 0,
      course: base,
      heading: base,
      speed: alienSpeed(state),
      phase: state.rng() * Math.PI * 2,
      curve: rand(state.rng, -ac.courseDrift, ac.courseDrift),
      age: 0,
      entered: false
    };
    // Start the weave at zero offset so it enters heading inwards.
    a.phase = 0;
    state.alien = a;
    state.events.push({ type: 'alienSpawn', x: a.x, y: a.y });
  }

  function alienOnScreen(a, pad) {
    return a.x >= -pad && a.x <= W + pad && a.y >= -pad && a.y <= H + pad;
  }

  function scheduleAlien(state) {
    var ac = TUNING.alien;
    state.alienTimer = state.wave >= ac.fromWave
      ? rand(state.rng, ac.repeatDelayMin, ac.repeatDelayMax) : -1;
  }

  function destroyAlien(state, awardPoints) {
    var a = state.alien;
    if (!a) return;
    var points = awardPoints ? TUNING.alien.points : 0;
    state.score += points;
    state.events.push({ type: 'alienDestroyed', x: a.x, y: a.y, vx: a.vx, vy: a.vy, points: points, byShip: !awardPoints });
    state.alien = null;
    scheduleAlien(state);
  }

  function updateAlien(state, dt) {
    var ac = TUNING.alien;
    var a = state.alien;
    if (!a) {
      if (state.alienTimer >= 0) {
        state.alienTimer -= dt;
        if (state.alienTimer <= 0) {
          // Hold off while the ship is down or between waves.
          if (state.ship.alive && state.waveTimer < 0 && state.rocks.length > 0) spawnAlien(state);
          else state.alienTimer = 1;
        }
      }
      return;
    }
    a.age += dt;
    a.course += a.curve * dt;
    a.heading = a.course + ac.weaveAmplitude * Math.sin(ac.weaveFrequency * a.age + a.phase);
    a.vx = Math.cos(a.heading) * a.speed;
    a.vy = Math.sin(a.heading) * a.speed;
    a.x += a.vx * dt;
    a.y += a.vy * dt;
    if (alienOnScreen(a, -ac.radius)) a.entered = true; // fully inside once
    var gone = a.entered && !alienOnScreen(a, ac.radius + 4);
    if (gone || a.age > ac.maxLifetime) {
      state.events.push({ type: 'alienLeft' });
      state.alien = null;
      scheduleAlien(state);
    }
  }

  // Collisions only count while part of the alien is inside the arena.
  function alienHits(state, x, y, r) {
    var a = state.alien;
    if (!a || !alienOnScreen(a, TUNING.alien.hitRadius)) return false;
    var rr = TUNING.alien.hitRadius + r;
    return wrappedDist2(x, y, a.x, a.y) <= rr * rr;
  }

  // ── Actions ───────────────────────────────────────────────────────────────
  function fireShot(state) {
    var s = state.ship, t = TUNING.shots;
    var cos = Math.cos(s.angle), sin = Math.sin(s.angle);
    var shot = {
      id: state.nextId++,
      x: wrapCoord(s.x + cos * t.muzzleOffset, W),
      y: wrapCoord(s.y + sin * t.muzzleOffset, H),
      vx: cos * t.speed + s.vx * t.inheritVelocity,
      vy: sin * t.speed + s.vy * t.inheritVelocity,
      life: t.life,
      dead: false
    };
    state.shots.push(shot);
    state.events.push({ type: 'shot', x: shot.x, y: shot.y, angle: s.angle });
  }

  // Destroys a rock, spawns its fragments and (when awarded) scores it.
  // Returns the fragments so the caller can keep them out of this step's
  // collision pass.
  function destroyRock(state, rock, heading, awardPoints) {
    if (rock.dead) return [];
    rock.dead = true;
    var def = TUNING.rocks.sizes[rock.size];
    var points = 0, mult = 1;
    if (awardPoints) {
      var st = state.streak, cfg = TUNING.streak;
      st.mult = st.sinceKill <= cfg.window ? Math.min(cfg.max, st.mult + cfg.step) : 1;
      st.sinceKill = 0;
      mult = st.mult;
      var base = Math.round(def.points * TUNING.rocks.materials[rock.material].pointsScale);
      points = base * mult;
      state.score += points;
    }
    state.events.push({
      type: 'rockDestroyed', id: rock.id, size: rock.size, material: rock.material,
      x: rock.x, y: rock.y, vx: rock.vx, vy: rock.vy,
      points: points, mult: mult, byShip: !awardPoints
    });

    var children = [];
    if (def.splitInto) {
      var childDef = TUNING.rocks.sizes[def.splitInto];
      var cfgR = TUNING.rocks;
      var base = heading != null ? heading : Math.atan2(rock.vy, rock.vx);
      var scale = waveSpeedScale(state.wave);
      for (var i = 0; i < cfgR.splitCount; i++) {
        var side = cfgR.splitCount === 1 ? 0 : (i / (cfgR.splitCount - 1)) * 2 - 1;
        var h = base + side * cfgR.childSpread / 2 + rand(state.rng, -cfgR.childJitter, cfgR.childJitter);
        var off = childDef.radius * 0.6;
        children.push(addRock(state, def.splitInto,
          rock.x + Math.cos(h) * off, rock.y + Math.sin(h) * off, h, scale, rock.material));
      }
    }
    return children;
  }

  function killShip(state) {
    var s = state.ship;
    s.alive = false;
    s.thrusting = false;
    state.lives -= 1;
    resetStreak(state);
    state.events.push({ type: 'shipDestroyed', x: s.x, y: s.y, vx: s.vx, vy: s.vy, lives: state.lives });
    if (state.lives > 0) {
      state.respawnTimer = TUNING.lives.respawnDelay;
    } else {
      state.gameOverTimer = TUNING.lives.gameOverDelay;
    }
  }

  // Candidate respawn points: centre first, then a grid ordered by distance
  // from the centre. Returns null when every candidate is crowded.
  var RESPAWN_POINTS = (function () {
    var pts = [];
    var cols = 6, rows = 5;
    for (var c = 0; c < cols; c++) {
      for (var r = 0; r < rows; r++) {
        pts.push({ x: (c + 0.5) * W / cols, y: (r + 0.5) * H / rows });
      }
    }
    pts.sort(function (a, b) {
      return wrappedDist2(a.x, a.y, W / 2, H / 2) - wrappedDist2(b.x, b.y, W / 2, H / 2);
    });
    pts.unshift({ x: W / 2, y: H / 2 });
    return pts;
  })();

  function isPointSafe(state, x, y) {
    var safe = TUNING.lives.safeRadius;
    for (var i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (r.dead) continue;
      var need = r.radius + safe;
      if (wrappedDist2(x, y, r.x, r.y) < need * need) return false;
    }
    var a = state.alien;
    if (a) {
      var needA = TUNING.alien.radius + safe;
      if (wrappedDist2(x, y, a.x, a.y) < needA * needA) return false;
    }
    return true;
  }

  function findSafePoint(state) {
    for (var i = 0; i < RESPAWN_POINTS.length; i++) {
      var p = RESPAWN_POINTS[i];
      if (isPointSafe(state, p.x, p.y)) return p;
    }
    return null;
  }

  // ── Step ──────────────────────────────────────────────────────────────────
  // input: { left, right, thrust, fire } booleans.
  function step(state, input, dt) {
    if (state.phase !== 'playing') return;
    state.time += dt;
    var cfg = TUNING;
    var s = state.ship;

    // Streak expiry.
    state.streak.sinceKill += dt;
    if (state.streak.mult > 1 && state.streak.sinceKill > cfg.streak.window) {
      resetStreak(state);
    }

    // Ship flight.
    if (s.alive) {
      var turn = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      s.angle += turn * cfg.ship.turnSpeed * dt;
      if (s.angle > Math.PI) s.angle -= Math.PI * 2;
      else if (s.angle < -Math.PI) s.angle += Math.PI * 2;
      s.thrusting = !!input.thrust;
      if (s.thrusting) {
        s.vx += Math.cos(s.angle) * cfg.ship.thrust * dt;
        s.vy += Math.sin(s.angle) * cfg.ship.thrust * dt;
      }
      var drag = Math.exp(-cfg.ship.drag * dt);
      s.vx *= drag;
      s.vy *= drag;
      var sp2 = s.vx * s.vx + s.vy * s.vy;
      if (sp2 > cfg.ship.maxSpeed * cfg.ship.maxSpeed) {
        var k = cfg.ship.maxSpeed / Math.sqrt(sp2);
        s.vx *= k;
        s.vy *= k;
      }
      s.x = wrapCoord(s.x + s.vx * dt, W);
      s.y = wrapCoord(s.y + s.vy * dt, H);
      if (s.invulnerable > 0) s.invulnerable = Math.max(0, s.invulnerable - dt);
    }

    // Fire at a fixed cadence while held. The cooldown carries its remainder
    // so the rate is exact regardless of step size.
    state.fireCooldown -= dt;
    if (input.fire && s.alive) {
      while (state.fireCooldown <= 0) {
        fireShot(state);
        state.fireCooldown += 1 / cfg.shots.rate;
      }
    } else if (state.fireCooldown < 0) {
      state.fireCooldown = 0;
    }

    // Shots.
    for (var i = 0; i < state.shots.length; i++) {
      var sh = state.shots[i];
      sh.x = wrapCoord(sh.x + sh.vx * dt, W);
      sh.y = wrapCoord(sh.y + sh.vy * dt, H);
      sh.life -= dt;
      if (sh.life <= 0) sh.dead = true;
    }

    // Rocks.
    for (i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      r.x = wrapCoord(r.x + r.vx * dt, W);
      r.y = wrapCoord(r.y + r.vy * dt, H);
      r.rot += r.spin * dt;
    }

    // Alien.
    updateAlien(state, dt);

    // Shots vs alien and rocks: each shot hits at most one target, each rock is destroyed
    // (and scored) at most once. Fragments join the next step's pass.
    var rockCount = state.rocks.length;
    for (i = 0; i < state.shots.length; i++) {
      var shot = state.shots[i];
      if (shot.dead) continue;
      if (alienHits(state, shot.x, shot.y, cfg.shots.radius)) {
        shot.dead = true;
        destroyAlien(state, true);
        continue;
      }
      for (var j = 0; j < rockCount; j++) {
        var rock = state.rocks[j];
        if (rock.dead) continue;
        var rr = rock.radius * cfg.rocks.hitScale + cfg.shots.radius;
        if (wrappedDist2(shot.x, shot.y, rock.x, rock.y) <= rr * rr) {
          shot.dead = true;
          if (rock.hp > 1) {
            // Tough material: this shot only chips it. No score, no split.
            rock.hp -= 1;
            state.events.push({ type: 'rockDamaged', id: rock.id, size: rock.size, material: rock.material,
              x: shot.x, y: shot.y, hp: rock.hp });
          } else {
            destroyRock(state, rock, Math.atan2(shot.vy, shot.vx), true);
          }
          break;
        }
      }
    }

    // Ship vs rocks.
    if (s.alive && s.invulnerable <= 0) {
      for (j = 0; j < rockCount; j++) {
        rock = state.rocks[j];
        if (rock.dead) continue;
        var sr = rock.radius * cfg.rocks.hitScale + cfg.ship.hitRadius;
        if (wrappedDist2(s.x, s.y, rock.x, rock.y) <= sr * sr) {
          destroyRock(state, rock, Math.atan2(rock.y - s.y, rock.x - s.x), false);
          killShip(state);
          break;
        }
      }
    }
    if (s.alive && s.invulnerable <= 0 && alienHits(state, s.x, s.y, cfg.ship.hitRadius)) {
      destroyAlien(state, false);
      killShip(state);
    }

    // Cull.
    state.shots = state.shots.filter(function (o) { return !o.dead; });
    state.rocks = state.rocks.filter(function (o) { return !o.dead; });

    // Respawn / game over.
    if (!s.alive) {
      if (state.lives > 0) {
        state.respawnTimer -= dt;
        if (state.respawnTimer <= 0) {
          var p = findSafePoint(state);
          if (p) {
            var ns = makeShip(p.x, p.y);
            ns.invulnerable = cfg.lives.invulnerable;
            state.ship = ns;
            s = ns;
            state.fireCooldown = 0;
            state.waitingForClear = false;
            state.events.push({ type: 'respawn', x: p.x, y: p.y });
          } else if (!state.waitingForClear) {
            state.waitingForClear = true;
            state.events.push({ type: 'respawnBlocked' });
          }
        }
      } else {
        state.gameOverTimer -= dt;
        if (state.gameOverTimer <= 0) {
          state.phase = 'over';
          state.events.push({ type: 'gameOver', score: state.score, wave: state.wave });
          return;
        }
      }
    }

    // Waves.
    if (state.rocks.length === 0 && state.lives > 0) {
      if (state.waveTimer < 0) {
        state.waveTimer = cfg.waves.clearDelay;
        state.events.push({ type: 'waveClear', wave: state.wave });
      } else {
        state.waveTimer -= dt;
        if (state.waveTimer <= 0) startWave(state);
      }
    }
  }

  // Advance by a real frame delta using the fixed step. Returns steps taken.
  function advance(state, input, frameDt) {
    state.accumulator += Math.min(Math.max(frameDt, 0), TUNING.maxFrameDelta);
    var n = 0;
    // Small epsilon so float rounding never drops a step at exact multiples.
    while (state.accumulator >= TUNING.step - 1e-9 && state.phase === 'playing') {
      step(state, input, TUNING.step);
      state.accumulator -= TUNING.step;
      n++;
    }
    return n;
  }

  return {
    TUNING: TUNING,
    createRun: createRun,
    step: step,
    advance: advance,
    startWave: startWave,
    spawnAlien: spawnAlien,
    addRock: addRock,
    pickMaterial: pickMaterial,
    destroyRock: destroyRock,
    findSafePoint: findSafePoint,
    waveRockCount: waveRockCount,
    waveSpeedScale: waveSpeedScale,
    wrapCoord: wrapCoord,
    wrapDelta: wrapDelta,
    wrappedDist2: wrappedDist2,
    mulberry32: mulberry32
  };
});
