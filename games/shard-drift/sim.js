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
      rate: 6,              // max shots per second (one shot per Fire press)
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
      // Rock types. Each large rock gets one, picked by weight; fragments
      // inherit it. Every field is optional except weight; a missing field
      // takes its value from materialDefaults, so a new quality can be added
      // there once and then tuned per type.
      //   weight       relative chance in the draw for a wave's large rocks
      //   fromWave     first wave the type can be drawn in
      //   hits         shots needed to break a rock (and each of its fragments)
      //   pointsScale  multiplies the size's base points (before the streak)
      //   repairScale  multiplies the repair-meter units a kill earns
      //   speedScale   multiplies the drift speed (fragments too)
      //   spinScale    multiplies the spin
      //   splitCount   fragments a large or medium rock breaks into
      materialDefaults: {
        weight: 1, fromWave: 1, hits: 1, pointsScale: 1, repairScale: 1,
        speedScale: 1, spinScale: 1, splitCount: 2
      },
      materials: {
        stone:    { weight: 1 },
        iron:     { weight: 1 },
        copper:   { weight: 1 },
        diamond:  { weight: 0.35, hits: 2, pointsScale: 1.5, repairScale: 1.5 }, // rarest (waves.minDiamonds tops it up)
        uranium:  { weight: 0.5 },
        obsidian: { weight: 0.5 }
      },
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
      clearDelay: 2.0,        // pause between a wave clear and the next wave
      minDiamonds: 1          // guaranteed diamond rocks per wave, if the draw gives fewer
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
      // Speed is drawn from the small rock's range (and wave scaling), then
      // multiplied by the type's speedScale and divided by its dwell.
      speedFrom: 'small',
      entryJitter: 0.35,      // radians of random entry angle
      spawnClearance: 220,    // entry point must be this far from the ship

      // Alien ship types. Each flyby draws one by weight among the types
      // allowed in the wave. A type lists only what differs from
      // typeDefaults; alienDef(name) gives its full settings. The look of
      // each type lives in aliens.js.
      typeDefaults: {
        weight: 1,            // relative chance of being drawn
        fromWave: 1,          // first wave this type can appear in (flybys start at alien.fromWave)
        points: 1000,         // flat bonus, not multiplied by the streak
        repairScale: 1,       // × repair.alienUnits when shot down
        radius: 17,           // visual radius
        hitRadius: 14,
        speedScale: 1,        // × the drawn speed
        // How long it stays: the same path flown 'dwell' times slower, so it
        // is on screen that many times longer (1 = the original flyby).
        dwell: 2,
        weaveAmplitude: 0.75, // radians either side of its course
        weaveFrequency: 1.7,  // rad/s of the weave oscillation (at dwell 1)
        courseDrift: 0.08,    // max rad/s its underlying course bends (at dwell 1)
        maxLifetime: 25       // safety net if it lingers (seconds at dwell 1)
      },
      types: {
        architect: {},
        hunter:    {},
        phantom:   {},
        saboteur:  {},
        scavenger: {}
      }
    },

    // Points for collecting a drop, flat (not multiplied by the streak).
    // Drops without a timer (shield and halo pickups) are worth less than
    // buoys, which must be reached before their timer runs out. Every
    // pickup scores, including one that adds nothing (already full).
    pickupPoints: {
      untimed: 1000,          // electric shield and kinetic halo pickups
      timed: 2000             // buoys: nuke, rapid fire, homing missiles
    },

    // Buoy: artifact dropped where an alien is destroyed.
    buoy: {
      lifetime: 20,           // seconds to pick it up before it detonates
      radius: 11,             // visual radius
      hitRadius: 11,          // shots that touch it set it off
      pickupRadius: 13,       // added to the ship's hitRadius for pickup
      // Shockwave grows from the buoy to blastRadius over blastDuration.
      // Default: the large rock's diameter (2 × its radius).
      blastRadius: 92,
      blastDuration: 0.4,
      warnTime: 5,            // final seconds flagged as urgent
      // What a buoy holds, drawn by weight when the alien is destroyed. The
      // timer, shot and blast rules are the same for every kind.
      kinds: { nuke: 1, rapid: 1, missiles: 1 }
    },

    // Homing missiles: an alien device in a buoy. Each launch pushes a missile
    // out to the side, then it locks on and boosts towards its target.
    missiles: {
      perPickup: 2,           // missiles equipped by a pickup (also the max)
      ejectDistance: 76,      // sideways push: two ship sizes (2 × 2 × ship.radius)
      ejectTime: 0.45,        // seconds of the sideways push before ignition
      boostStart: 140,        // u/s at ignition, along the ship's heading
      speed: 560,             // top speed, u/s
      accel: 1300,            // u/s²
      turnRate: 5.5,          // rad/s, doubled when close to the target
      lifetime: 5,            // seconds of boosted flight before it fizzles out
      hitRadius: 5            // added to the target's radius
    },

    // Rapid fire: an alien device in a buoy that overclocks the ship's gun.
    rapidFire: {
      duration: 10,           // seconds; picking up another restarts it
      rateMultiplier: 5       // × shots.rate while active (6/s → 30/s)
    },

    // Shield: artifact dropped the first time a large diamond rock breaks.
    shield: {
      dropMaterial: 'diamond',
      dropSize: 'large',      // only the original rock drops it, not its shards
      radius: 10,             // pickup visual radius
      pickupRadius: 13,       // added to the ship's hitRadius for pickup
      graceAfterAbsorb: 0.75, // brief invulnerability after the shield pops
      // Which shield the diamond drops, by weight: the electric shield or the
      // kinetic halo.
      kinds: { electric: 1, halo: 1 }
    },

    // Kinetic halo: small diamonds orbiting the ship. Each one delivers a
    // shot-equivalent hit to the first rock it touches, then is used up.
    halo: {
      count: 3,               // diamonds, spaced evenly around the orbit
      orbitRadius: 36,        // close orbit, just outside the electric shield
      period: 2,              // seconds per revolution
      hitRadius: 6            // each diamond's collision radius
    },

    // Repair meter: kills fill it; when full the player gains a life.
    repair: {
      sizeUnits: { large: 3, medium: 2, small: 1 }, // per scored rock, × streak
                              // × the rock type's repairScale (diamonds 1.5×)
      alienUnits: 25,         // shooting down an alien
      firstTarget: 200,       // units for the first extra life
      targetGrowth: 1.25,     // each earned life makes the next meter longer
      lossOnDeath: 0.5,       // share of the meter lost when a life is lost
      maxLives: 5,            // cap; a full meter at the cap gives points
      capBonus: 2000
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
      fireHeld: false,       // Fire was down last step (to detect new presses)
      fireQueued: false,     // a press waiting for the cooldown to allow a shot
      firePressesSeen: null, // last input.firePresses counted (see step)
      streak: { mult: 1, sinceKill: Infinity },
      respawnTimer: 0,
      waitingForClear: false,
      waveTimer: -1,         // >= 0 while counting down to the next wave
      alien: null,
      alienTimer: -1,        // >= 0 while counting down to the next flyby
      buoys: [],
      blasts: [],
      nukes: 0,
      shieldPickups: [],
      missiles: [],          // homing missiles in flight
      repair: { value: 0, target: TUNING.repair.firstTarget, earned: 0 },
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
      thrusting: false,
      shield: false,
      rapidFire: 0,           // seconds of rapid fire left
      halo: null,             // { angle, slots: [true, …] } while equipped
      missiles: 0             // homing missiles ready to launch (0–2)
    };
  }

  function resetStreak(state) {
    var hadStreak = state.streak.mult > 1;
    state.streak.mult = 1;
    state.streak.sinceKill = Infinity;
    if (hadStreak) state.events.push({ type: 'streakEnd' });
  }

  // A rock type's full settings: its own entry over materialDefaults.
  // Built on each call (it is cheap), so a change to TUNING applies at once.
  function materialDef(name) {
    var own = TUNING.rocks.materials[name] || TUNING.rocks.materials.stone, def = {}, k;
    for (k in TUNING.rocks.materialDefaults) def[k] = TUNING.rocks.materialDefaults[k];
    for (k in own) def[k] = own[k];
    return def;
  }

  // Draws a type by weight among those allowed in this wave (all of them
  // when wave is left out).
  function pickMaterial(rng, wave) {
    var pool = [], total = 0, k;
    for (k in TUNING.rocks.materials) {
      var def = materialDef(k);
      if (wave && def.fromWave > wave) continue;
      pool.push(k, def.weight);
      total += def.weight;
    }
    var roll = rng() * total;
    for (var i = 0; i < pool.length; i += 2) {
      roll -= pool[i + 1];
      if (roll < 0) return pool[i];
    }
    return pool.length ? pool[pool.length - 2] : 'stone';
  }

  // Full settings of an alien type: typeDefaults with the type's own fields
  // on top. Built on each call, so changes to TUNING apply at once.
  function alienDef(name) {
    var ac = TUNING.alien, own = ac.types[name] || {}, def = {}, k;
    for (k in ac.typeDefaults) def[k] = ac.typeDefaults[k];
    for (k in own) def[k] = own[k];
    return def;
  }

  // Draws an alien type by weight among those allowed in this wave.
  function pickAlienType(rng, wave) {
    var pool = [], total = 0, k;
    for (k in TUNING.alien.types) {
      var def = alienDef(k);
      if (wave && def.fromWave > wave) continue;
      pool.push(k, def.weight);
      total += def.weight;
    }
    var roll = rng() * total;
    for (var i = 0; i < pool.length; i += 2) {
      roll -= pool[i + 1];
      if (roll < 0) return pool[i];
    }
    return pool.length ? pool[pool.length - 2] : Object.keys(TUNING.alien.types)[0];
  }

  function addRock(state, size, x, y, heading, speedScale, material) {
    var def = TUNING.rocks.sizes[size];
    material = material || pickMaterial(state.rng, state.wave);
    var mat = materialDef(material);
    var hits = mat.hits;
    var speed = rand(state.rng, def.speedMin, def.speedMax) * speedScale * mat.speedScale;
    var rock = {
      id: state.nextId++,
      size: size,
      radius: def.radius,
      x: wrapCoord(x, W),
      y: wrapCoord(y, H),
      vx: Math.cos(heading) * speed,
      vy: Math.sin(heading) * speed,
      rot: state.rng() * Math.PI * 2,
      spin: (state.rng() < 0.5 ? -1 : 1) * def.spin * mat.spinScale * rand(state.rng, 0.6, 1.2),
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
    // Materials are drawn first; if the draw gives too few diamonds, random
    // non-diamond rocks are upgraded so every wave has its guaranteed share.
    var materials = [];
    for (var m = 0; m < count; m++) materials.push(pickMaterial(state.rng, state.wave));
    var need = Math.min(count, TUNING.waves.minDiamonds) -
      materials.filter(function (k) { return k === 'diamond'; }).length;
    while (need > 0) {
      var pick = Math.floor(state.rng() * count);
      if (materials[pick] !== 'diamond') { materials[pick] = 'diamond'; need--; }
    }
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
      addRock(state, 'large', best.x, best.y, state.rng() * Math.PI * 2, scale, materials[i]);
    }
    state.events.push({ type: 'waveStart', wave: state.wave, rocks: count });
  }

  // ── Alien flyby ───────────────────────────────────────────────────────────
  // Enters from just outside one edge and weaves across. It does not wrap:
  // it leaves for good once it exits the arena.
  function alienSpeed(state, def) {
    var sz = TUNING.rocks.sizes[TUNING.alien.speedFrom];
    return rand(state.rng, sz.speedMin, sz.speedMax) * waveSpeedScale(state.wave) * def.speedScale / def.dwell;
  }

  // type: optional, otherwise drawn by weight for the wave.
  function spawnAlien(state, type) {
    var ac = TUNING.alien;
    type = type && ac.types[type] ? type : pickAlienType(state.rng, state.wave);
    var def = alienDef(type);
    var m = def.radius + 2;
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
    // The type's settings are copied onto the alien, so the rest of the
    // game reads them from the alien itself.
    var a = {
      id: state.nextId++,
      type: type,
      radius: def.radius,
      hitRadius: def.hitRadius,
      points: def.points,
      repairScale: def.repairScale,
      x: entry.x, y: entry.y, vx: 0, vy: 0,
      course: base,
      heading: base,
      speed: alienSpeed(state, def),
      // Weave and drift slowed by dwell, so the path keeps its shape.
      weaveAmplitude: def.weaveAmplitude,
      weaveFrequency: def.weaveFrequency / def.dwell,
      maxLifetime: def.maxLifetime * def.dwell,
      // Start the weave at zero offset so it enters heading inwards.
      phase: 0,
      curve: rand(state.rng, -def.courseDrift, def.courseDrift) / def.dwell,
      age: 0,
      entered: false
    };
    state.alien = a;
    state.events.push({ type: 'alienSpawn', alienType: type, x: a.x, y: a.y });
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
    var points = awardPoints ? a.points : 0;
    state.score += points;
    state.events.push({ type: 'alienDestroyed', alienType: a.type, x: a.x, y: a.y, vx: a.vx, vy: a.vy, points: points, byShip: !awardPoints });
    if (awardPoints) addRepair(state, TUNING.repair.alienUnits * a.repairScale, a.x, a.y);
    state.alien = null;
    scheduleAlien(state);
    // It leaves a buoy where it was destroyed.
    var b = { id: state.nextId++, x: wrapCoord(a.x, W), y: wrapCoord(a.y, H), timer: TUNING.buoy.lifetime,
      kind: pickBuoyKind(state.rng) };
    state.buoys.push(b);
    state.events.push({ type: 'buoySpawn', id: b.id, x: b.x, y: b.y, kind: b.kind });
  }

  // ── Buoys, shockwaves and the nuke ────────────────────────────────────────
  // A hit equivalent to one shot: chips a tough rock, otherwise destroys it
  // (scoring, streak and splitting exactly as a shot would).
  function hitRock(state, rock, heading, hx, hy) {
    if (rock.dead) return;
    if (rock.hp > 1) {
      rock.hp -= 1;
      state.events.push({ type: 'rockDamaged', id: rock.id, size: rock.size, material: rock.material,
        x: hx, y: hy, hp: rock.hp });
    } else {
      destroyRock(state, rock, heading, true);
    }
  }

  function detonateBuoy(state, buoy, cause) {
    if (buoy.dead) return;
    buoy.dead = true;
    state.blasts.push({
      id: state.nextId++, x: buoy.x, y: buoy.y, age: 0, radius: 0,
      // Rocks created after this point (its own fragments) are not hit by it.
      idLimit: state.nextId,
      hit: {}
    });
    state.events.push({ type: 'buoyExploded', id: buoy.id, x: buoy.x, y: buoy.y, cause: cause });
  }

  function updateBuoys(state, dt) {
    for (var i = 0; i < state.buoys.length; i++) {
      var b = state.buoys[i];
      if (b.dead) continue;
      var before = b.timer;
      b.timer -= dt;
      // One tick event per second during the final warning seconds.
      if (b.timer > 0 && Math.ceil(b.timer) < Math.ceil(before) && b.timer <= TUNING.buoy.warnTime) {
        state.events.push({ type: 'buoyTick', id: b.id, secondsLeft: Math.ceil(b.timer) });
      }
      if (b.timer <= 0) detonateBuoy(state, b, 'timer');
    }
  }

  function updateBlasts(state, dt) {
    var bc = TUNING.buoy;
    for (var i = 0; i < state.blasts.length; i++) {
      var bl = state.blasts[i];
      bl.age += dt;
      bl.radius = bc.blastRadius * Math.min(1, bl.age / bc.blastDuration);
      var r2;
      // Rocks.
      for (var j = 0; j < state.rocks.length; j++) {
        var rock = state.rocks[j];
        if (rock.dead || rock.id >= bl.idLimit || bl.hit[rock.id]) continue;
        r2 = bl.radius + rock.radius * TUNING.rocks.hitScale;
        if (wrappedDist2(bl.x, bl.y, rock.x, rock.y) <= r2 * r2) {
          bl.hit[rock.id] = true;
          hitRock(state, rock, Math.atan2(wrapDelta(rock.y - bl.y, H), wrapDelta(rock.x - bl.x, W)), rock.x, rock.y);
        }
      }
      // Ship.
      var s = state.ship;
      if (s.alive && s.invulnerable <= 0) {
        r2 = bl.radius + TUNING.ship.hitRadius;
        if (wrappedDist2(bl.x, bl.y, s.x, s.y) <= r2 * r2) hurtShip(state, 'blast');
      }
      // Alien (counts as shot down) and other buoys (chain reaction).
      if (alienHits(state, bl.x, bl.y, bl.radius)) destroyAlien(state, true);
      for (j = 0; j < state.buoys.length; j++) {
        var ob = state.buoys[j];
        if (ob.dead) continue;
        r2 = bl.radius + bc.radius;
        if (wrappedDist2(bl.x, bl.y, ob.x, ob.y) <= r2 * r2) detonateBuoy(state, ob, 'chain');
      }
    }
    state.blasts = state.blasts.filter(function (b) { return b.age < bc.blastDuration; });
  }

  function pickBuoyKind(rng) {
    return pickWeighted(rng, TUNING.buoy.kinds);
  }


  function pickUpBuoys(state) {
    var s = state.ship;
    if (!s.alive) return;
    var r = TUNING.ship.hitRadius + TUNING.buoy.pickupRadius;
    for (var i = 0; i < state.buoys.length; i++) {
      var b = state.buoys[i];
      if (b.dead) continue;
      if (wrappedDist2(s.x, s.y, b.x, b.y) <= r * r) {
        b.dead = true;
        // Reached before its timer ran out: every buoy pickup scores.
        var pts = TUNING.pickupPoints.timed;
        state.score += pts;
        if (b.kind === 'missiles') {
          var mc = TUNING.missiles;
          if (s.missiles >= mc.perPickup) {
            state.events.push({ type: 'buoyPicked', kind: 'missiles', id: b.id, x: b.x, y: b.y, full: true, points: pts, missiles: s.missiles });
          } else {
            var refill = s.missiles > 0;
            s.missiles = mc.perPickup;
            state.events.push({ type: 'buoyPicked', kind: 'missiles', id: b.id, x: b.x, y: b.y, refill: refill, points: pts, missiles: s.missiles });
          }
        } else if (b.kind === 'rapid') {
          var refresh = s.rapidFire > 0;
          s.rapidFire = TUNING.rapidFire.duration;
          state.events.push({ type: 'buoyPicked', kind: 'rapid', id: b.id, x: b.x, y: b.y, refresh: refresh, points: pts, nukes: state.nukes });
        } else {
          state.nukes += 1;
          state.events.push({ type: 'buoyPicked', kind: 'nuke', id: b.id, x: b.x, y: b.y, points: pts, nukes: state.nukes });
        }
      }
    }
  }

  // Player's nuke: one shot-equivalent hit on every rock present right now.
  // Fragments it creates are not hit. Returns false if it could not fire.
  function useNuke(state) {
    if (state.phase !== 'playing' || state.nukes <= 0 || !state.ship.alive) return false;
    state.nukes -= 1;
    var s = state.ship;
    var targets = state.rocks.slice();
    state.events.push({ type: 'nuke', x: s.x, y: s.y, rocks: targets.length, nukes: state.nukes });
    for (var i = 0; i < targets.length; i++) {
      var rock = targets[i];
      hitRock(state, rock, Math.atan2(wrapDelta(rock.y - s.y, H), wrapDelta(rock.x - s.x, W)), rock.x, rock.y);
    }
    state.rocks = state.rocks.filter(function (o) { return !o.dead; });
    return true;
  }

  // ── Homing missiles ───────────────────────────────────────────────────────
  // Launches one equipped missile: the first from the left side of the ship,
  // the second from the right. Returns false if none can be launched.
  function launchMissile(state) {
    var s = state.ship, mc = TUNING.missiles;
    if (state.phase !== 'playing' || !s.alive || s.missiles <= 0) return false;
    var side = s.missiles >= 2 ? -1 : 1; // -1 = left (port), 1 = right
    s.missiles -= 1;
    var px = Math.cos(s.angle + side * Math.PI / 2), py = Math.sin(s.angle + side * Math.PI / 2);
    var off = TUNING.ship.hitRadius;
    var m = {
      id: state.nextId++, phase: 'eject', t: 0, side: side,
      ox: s.x + px * off, oy: s.y + py * off,     // start, beside the hull
      dx: px, dy: py,                                // push direction
      svx: s.vx, svy: s.vy,                          // carries the ship's drift
      x: wrapCoord(s.x + px * off, W), y: wrapCoord(s.y + py * off, H),
      angle: s.angle, speed: 0, vx: s.vx, vy: s.vy,
      target: null, dead: false
    };
    state.missiles.push(m);
    state.events.push({ type: 'missileLaunch', id: m.id, x: m.x, y: m.y, side: side, missiles: s.missiles });
    return true;
  }

  // Target choice: the alien while it is on screen, otherwise the largest
  // rock, the closest one among rocks of that size.
  var SIZE_RANK = { large: 3, medium: 2, small: 1 };
  function pickMissileTarget(state, x, y) {
    var a = state.alien;
    if (a && alienOnScreen(a, 0)) return { kind: 'alien' };
    var best = null, bestRank = 0, bestD = Infinity;
    for (var i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (r.dead) continue;
      var rank = SIZE_RANK[r.size], d = wrappedDist2(x, y, r.x, r.y);
      if (rank > bestRank || (rank === bestRank && d < bestD)) { best = r; bestRank = rank; bestD = d; }
    }
    return best ? { kind: 'rock', id: best.id } : null;
  }

  function missileTargetPos(state, tgt) {
    if (!tgt) return null;
    if (tgt.kind === 'alien') {
      var a = state.alien;
      return a && alienOnScreen(a, 0) ? { x: a.x, y: a.y, r: a.hitRadius } : null;
    }
    for (var i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (r.id === tgt.id) return r.dead ? null : { x: r.x, y: r.y, r: r.radius * TUNING.rocks.hitScale, rock: r };
    }
    return null;
  }

  function sameTarget(a, b) {
    return !!a && !!b && a.kind === b.kind && (a.kind === 'alien' || a.id === b.id);
  }

  function lockMissile(state, m, retarget) {
    // The alien takes priority whenever it is on screen.
    var tgt = pickMissileTarget(state, m.x, m.y);
    if (sameTarget(tgt, m.target)) return;
    m.target = tgt;
    if (tgt) {
      var p = missileTargetPos(state, tgt);
      state.events.push({ type: 'missileLock', id: m.id, target: tgt.kind, x: p.x, y: p.y, retarget: !!retarget });
    }
  }

  function explodeMissile(state, m, hitKind, rock) {
    m.dead = true;
    state.events.push({ type: 'missileHit', id: m.id, x: m.x, y: m.y, target: hitKind });
    if (hitKind === 'alien') destroyAlien(state, true);
    else if (rock) hitRock(state, rock, m.angle, m.x, m.y);
  }

  function updateMissiles(state, dt) {
    var mc = TUNING.missiles;
    for (var i = 0; i < state.missiles.length; i++) {
      var m = state.missiles[i];
      if (m.dead) continue;
      m.t += dt;
      if (m.phase === 'eject') {
        // Pushed out sideways, easing to a stop, while drifting with the ship.
        var u = Math.min(1, m.t / mc.ejectTime);
        var push = mc.ejectDistance * (1 - (1 - u) * (1 - u));
        m.x = wrapCoord(m.ox + m.svx * m.t + m.dx * push, W);
        m.y = wrapCoord(m.oy + m.svy * m.t + m.dy * push, H);
        if (u >= 1) {
          m.phase = 'boost';
          m.t = 0;
          m.speed = mc.boostStart;
          lockMissile(state, m, false);
          state.events.push({ type: 'missileBoost', id: m.id, x: m.x, y: m.y });
        }
        continue;
      }
      // Boost: re-check the target (alien first; lost targets are replaced).
      var alienUp = state.alien && alienOnScreen(state.alien, 0);
      var pos = missileTargetPos(state, m.target);
      if (!pos || (alienUp && (!m.target || m.target.kind !== 'alien'))) {
        lockMissile(state, m, true);
        pos = missileTargetPos(state, m.target);
      }
      m.speed = Math.min(mc.speed, m.speed + mc.accel * dt);
      if (pos) {
        var dx = wrapDelta(pos.x - m.x, W), dy = wrapDelta(pos.y - m.y, H);
        var want = Math.atan2(dy, dx);
        var diff = Math.atan2(Math.sin(want - m.angle), Math.cos(want - m.angle));
        var close = dx * dx + dy * dy < 160 * 160;
        var turn = mc.turnRate * (close ? 2 : 1) * dt;
        m.angle += Math.max(-turn, Math.min(turn, diff));
      }
      m.vx = Math.cos(m.angle) * m.speed;
      m.vy = Math.sin(m.angle) * m.speed;
      m.x = wrapCoord(m.x + m.vx * dt, W);
      m.y = wrapCoord(m.y + m.vy * dt, H);
      // Hits: only the locked target. Missiles fly over everything else, so
      // a rock in the way never steals a shot meant for the alien.
      if (m.target && m.target.kind === 'alien') {
        if (alienHits(state, m.x, m.y, mc.hitRadius)) { explodeMissile(state, m, 'alien'); continue; }
      } else if (pos && pos.rock) {
        var rr = pos.r + mc.hitRadius;
        if (wrappedDist2(m.x, m.y, pos.x, pos.y) <= rr * rr) explodeMissile(state, m, 'rock', pos.rock);
      }
      if (!m.dead && m.t >= mc.lifetime) {
        m.dead = true;
        state.events.push({ type: 'missileFizzle', id: m.id, x: m.x, y: m.y });
      }
    }
    state.missiles = state.missiles.filter(function (o) { return !o.dead; });
  }

  function updateAlien(state, dt) {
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
    a.heading = a.course + a.weaveAmplitude * Math.sin(a.weaveFrequency * a.age + a.phase);
    a.vx = Math.cos(a.heading) * a.speed;
    a.vy = Math.sin(a.heading) * a.speed;
    a.x += a.vx * dt;
    a.y += a.vy * dt;
    if (alienOnScreen(a, -a.radius)) a.entered = true; // fully inside once
    var gone = a.entered && !alienOnScreen(a, a.radius + 4);
    if (gone || a.age > a.maxLifetime) {
      state.events.push({ type: 'alienLeft', alienType: a.type });
      state.alien = null;
      scheduleAlien(state);
    }
  }

  // Collisions only count while part of the alien is inside the arena.
  function alienHits(state, x, y, r) {
    var a = state.alien;
    if (!a || !alienOnScreen(a, a.hitRadius)) return false;
    var rr = a.hitRadius + r;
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
      rapid: s.rapidFire > 0,
      dead: false
    };
    state.shots.push(shot);
    state.events.push({ type: 'shot', x: shot.x, y: shot.y, angle: s.angle, rapid: shot.rapid });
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
      var base = Math.round(def.points * materialDef(rock.material).pointsScale);
      points = base * mult;
      state.score += points;
    }
    var rockUnits = 0;
    if (awardPoints) {
      var rc = TUNING.repair;
      rockUnits = rc.sizeUnits[rock.size] * mult * materialDef(rock.material).repairScale;
    }
    state.events.push({
      type: 'rockDestroyed', id: rock.id, size: rock.size, material: rock.material,
      x: rock.x, y: rock.y, vx: rock.vx, vy: rock.vy,
      points: points, mult: mult, byShip: !awardPoints
    });
    if (rockUnits) addRepair(state, rockUnits, rock.x, rock.y);
    var sc = TUNING.shield;
    if (rock.material === sc.dropMaterial && rock.size === sc.dropSize) {
      var sp = { id: state.nextId++, x: rock.x, y: rock.y, kind: pickWeighted(state.rng, sc.kinds) };
      state.shieldPickups.push(sp);
      state.events.push({ type: 'shieldDrop', id: sp.id, x: sp.x, y: sp.y, kind: sp.kind });
    }

    var children = [];
    if (def.splitInto) {
      var childDef = TUNING.rocks.sizes[def.splitInto];
      var cfgR = TUNING.rocks;
      var base = heading != null ? heading : Math.atan2(rock.vy, rock.vx);
      var scale = waveSpeedScale(state.wave);
      var split = materialDef(rock.material).splitCount;
      for (var i = 0; i < split; i++) {
        var side = split === 1 ? 0 : (i / (split - 1)) * 2 - 1;
        var h = base + side * cfgR.childSpread / 2 + rand(state.rng, -cfgR.childJitter, cfgR.childJitter);
        var off = childDef.radius * 0.6;
        children.push(addRock(state, def.splitInto,
          rock.x + Math.cos(h) * off, rock.y + Math.sin(h) * off, h, scale, rock.material));
      }
    }
    return children;
  }

  // Something lethal touched the ship: a shield absorbs it, otherwise a life
  // is lost. Returns true if the ship was destroyed.
  function hurtShip(state, cause) {
    var s = state.ship;
    if (s.shield) {
      s.shield = false;
      s.invulnerable = Math.max(s.invulnerable, TUNING.shield.graceAfterAbsorb);
      state.events.push({ type: 'shieldAbsorbed', cause: cause, x: s.x, y: s.y });
      return false;
    }
    killShip(state);
    return true;
  }

  function pickWeighted(rng, weights) {
    var total = 0, k;
    for (k in weights) total += weights[k];
    var roll = rng() * total;
    for (k in weights) {
      roll -= weights[k];
      if (roll < 0) return k;
    }
    return k;
  }

  // World positions of the halo's remaining diamonds (slot index kept, so
  // the survivors stay where they were on the orbit).
  function haloPositions(ship) {
    var hc = TUNING.halo, out = [];
    if (!ship.halo) return out;
    for (var k = 0; k < ship.halo.slots.length; k++) {
      if (!ship.halo.slots[k]) continue;
      var a = ship.halo.angle + k * Math.PI * 2 / ship.halo.slots.length;
      out.push({ slot: k, angle: a,
        x: wrapCoord(ship.x + Math.cos(a) * hc.orbitRadius, W),
        y: wrapCoord(ship.y + Math.sin(a) * hc.orbitRadius, H) });
    }
    return out;
  }

  // Each halo diamond that touches a rock hits it once, like a shot (scored,
  // splits it or chips a diamond), and is used up. One diamond per rock per
  // step; only rocks that existed at the start of the step are hit.
  function haloHits(state, rockCount) {
    var s = state.ship, hc = TUNING.halo;
    var pos = haloPositions(s);
    var struck = {};
    for (var i = 0; i < pos.length; i++) {
      var d = pos[i];
      for (var j = 0; j < rockCount; j++) {
        var rock = state.rocks[j];
        if (rock.dead || struck[rock.id]) continue;
        var rr = rock.radius * TUNING.rocks.hitScale + hc.hitRadius;
        if (wrappedDist2(d.x, d.y, rock.x, rock.y) > rr * rr) continue;
        struck[rock.id] = true;
        s.halo.slots[d.slot] = false;
        var left = s.halo.slots.filter(Boolean).length;
        state.events.push({ type: 'haloHit', x: d.x, y: d.y, rockId: rock.id, left: left });
        hitRock(state, rock, d.angle, d.x, d.y);
        break;
      }
    }
    if (s.halo && !s.halo.slots.some(Boolean)) {
      s.halo = null;
      state.events.push({ type: 'haloLost', reason: 'spent' });
    }
  }

  function pickUpShields(state) {
    var s = state.ship;
    if (!s.alive) return;
    var r = TUNING.ship.hitRadius + TUNING.shield.pickupRadius;
    for (var i = 0; i < state.shieldPickups.length; i++) {
      var p = state.shieldPickups[i];
      if (p.dead || wrappedDist2(s.x, s.y, p.x, p.y) > r * r) continue;
      p.dead = true;
      // No timer on these: every pickup scores the untimed award.
      var pts = TUNING.pickupPoints.untimed;
      state.score += pts;
      if (p.kind === 'halo') {
        var hc = TUNING.halo;
        var left = s.halo ? s.halo.slots.filter(Boolean).length : 0;
        if (left >= hc.count) {
          state.events.push({ type: 'shieldBonus', kind: 'halo', x: p.x, y: p.y, points: pts });
        } else {
          // New halo, or a worn one restored to full (keeping its rotation).
          var slots = [];
          for (var k = 0; k < hc.count; k++) slots.push(true);
          s.halo = { angle: s.halo ? s.halo.angle : 0, slots: slots };
          state.events.push({ type: 'haloEquipped', x: p.x, y: p.y, refill: left > 0, points: pts });
        }
      } else if (s.shield) {
        state.events.push({ type: 'shieldBonus', kind: 'electric', x: p.x, y: p.y, points: pts });
      } else {
        s.shield = true;
        state.events.push({ type: 'shieldEquipped', x: p.x, y: p.y, points: pts });
      }
    }
    state.shieldPickups = state.shieldPickups.filter(function (o) { return !o.dead; });
  }

  // Fills the repair meter; every time it fills the player gains a life
  // (or, at the lives cap, a points bonus) and the leftover carries over.
  function addRepair(state, units, x, y) {
    var r = state.repair, rc = TUNING.repair;
    if (state.lives <= 0) return; // the run is already lost
    r.value += units;
    while (r.value >= r.target) {
      r.value -= r.target;
      if (state.lives < rc.maxLives) {
        state.lives += 1;
        r.earned += 1;
        r.target = Math.round(rc.firstTarget * Math.pow(rc.targetGrowth, r.earned));
        state.events.push({ type: 'lifeGained', x: x, y: y, lives: state.lives });
      } else {
        state.score += rc.capBonus;
        state.events.push({ type: 'repairBonus', x: x, y: y, points: rc.capBonus });
      }
    }
  }

  function killShip(state) {
    var s = state.ship;
    s.alive = false;
    s.thrusting = false;
    if (s.halo) {
      s.halo = null;
      state.events.push({ type: 'haloLost', reason: 'shipLost' });
    }
    if (s.missiles > 0) {
      s.missiles = 0;
      state.events.push({ type: 'missilesLost', reason: 'shipLost' });
    }
    if (s.rapidFire > 0) {
      s.rapidFire = 0; // the overclocked gun is lost with the ship
      state.events.push({ type: 'rapidFireEnd', reason: 'shipLost' });
    }
    state.lives -= 1;
    resetStreak(state);
    var r = state.repair;
    if (r.value > 0) {
      var lost = r.value * TUNING.repair.lossOnDeath;
      r.value -= lost;
      state.events.push({ type: 'repairLost', amount: lost, value: r.value });
    }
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
    for (i = 0; i < state.blasts.length; i++) {
      var bl = state.blasts[i];
      var needB = TUNING.buoy.blastRadius + safe;
      if (wrappedDist2(x, y, bl.x, bl.y) < needB * needB) return false;
    }
    var a = state.alien;
    if (a) {
      var needA = a.radius + safe;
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
      if (s.halo) s.halo.angle = (s.halo.angle + dt * Math.PI * 2 / cfg.halo.period) % (Math.PI * 2);
      if (s.rapidFire > 0) {
        s.rapidFire = Math.max(0, s.rapidFire - dt);
        if (s.rapidFire === 0) state.events.push({ type: 'rapidFireEnd', reason: 'expired' });
      }
    }

    // Firing. The normal gun fires one shot per press of Fire, at most
    // shots.rate per second (a press during the cooldown is queued, not lost).
    // Rapid fire makes it automatic: holding Fire gives a continuous stream at
    // rateMultiplier × the rate. The cooldown carries its remainder so the
    // rate is exact regardless of step size.
    // A new press is either a rise of input.fire between steps, or (when the
    // caller counts presses in input.firePresses) a higher count than last
    // seen, which also catches taps that start and end between two steps.
    var pressed;
    if (typeof input.firePresses === 'number') {
      if (state.firePressesSeen === null) state.firePressesSeen = input.firePresses;
      pressed = input.firePresses > state.firePressesSeen;
      state.firePressesSeen = input.firePresses;
    } else {
      pressed = !!input.fire && !state.fireHeld;
    }
    state.fireHeld = !!input.fire;
    state.fireCooldown -= dt;
    if (!s.alive) {
      state.fireQueued = false;
    } else if (s.rapidFire > 0) {
      state.fireQueued = false;
      if (input.fire || pressed) {
        while (state.fireCooldown <= 0) {
          fireShot(state);
          state.fireCooldown += 1 / (cfg.shots.rate * cfg.rapidFire.rateMultiplier);
        }
      }
    } else {
      if (pressed) state.fireQueued = true;
      if (state.fireQueued && state.fireCooldown <= 0) {
        fireShot(state);
        state.fireQueued = false;
        state.fireCooldown = Math.max(state.fireCooldown, 0) + 1 / cfg.shots.rate;
      }
    }
    if (state.fireCooldown < 0 && !(s.rapidFire > 0 && input.fire)) state.fireCooldown = 0;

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

    // Alien and buoys.
    updateAlien(state, dt);
    updateBuoys(state, dt);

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
      var buoyHit = false;
      for (var bi = 0; bi < state.buoys.length; bi++) {
        var buoy = state.buoys[bi];
        if (buoy.dead) continue;
        var br = cfg.buoy.hitRadius + cfg.shots.radius;
        if (wrappedDist2(shot.x, shot.y, buoy.x, buoy.y) <= br * br) {
          shot.dead = true;
          detonateBuoy(state, buoy, 'shot');
          buoyHit = true;
          break;
        }
      }
      if (buoyHit) continue;
      for (var j = 0; j < rockCount; j++) {
        var rock = state.rocks[j];
        if (rock.dead) continue;
        var rr = rock.radius * cfg.rocks.hitScale + cfg.shots.radius;
        if (wrappedDist2(shot.x, shot.y, rock.x, rock.y) <= rr * rr) {
          shot.dead = true;
          // Tough material: a shot only chips it (no score, no split).
          hitRock(state, rock, Math.atan2(shot.vy, shot.vx), shot.x, shot.y);
          break;
        }
      }
    }

    // Homing missiles (push, lock, boost, hit).
    updateMissiles(state, dt);

    // Kinetic halo vs rocks (before the ship, so it can protect it).
    if (s.alive && s.halo) haloHits(state, rockCount);

    // Ship vs rocks.
    if (s.alive && s.invulnerable <= 0) {
      for (j = 0; j < rockCount; j++) {
        rock = state.rocks[j];
        if (rock.dead) continue;
        var sr = rock.radius * cfg.rocks.hitScale + cfg.ship.hitRadius;
        if (wrappedDist2(s.x, s.y, rock.x, rock.y) <= sr * sr) {
          destroyRock(state, rock, Math.atan2(rock.y - s.y, rock.x - s.x), false);
          hurtShip(state, 'rock');
          break;
        }
      }
    }
    if (s.alive && s.invulnerable <= 0 && alienHits(state, s.x, s.y, cfg.ship.hitRadius)) {
      destroyAlien(state, false);
      hurtShip(state, 'alien');
    }

    // Buoy pickup, then shockwaves.
    pickUpBuoys(state);
    pickUpShields(state);
    updateBlasts(state, dt);
    state.buoys = state.buoys.filter(function (o) { return !o.dead; });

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
        // Power-ups (shield, halo, rapid fire, missiles, nukes, uncollected
        // pickups) carry over to the next wave; only use or a lost ship ends them.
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
    useNuke: useNuke,
    launchMissile: launchMissile,
    detonateBuoy: detonateBuoy,
    addRock: addRock,
    pickMaterial: pickMaterial,
    materialDef: materialDef,
    alienDef: alienDef,
    pickAlienType: pickAlienType,
    destroyRock: destroyRock,
    addRepair: addRepair,
    findSafePoint: findSafePoint,
    haloPositions: haloPositions,
    waveRockCount: waveRockCount,
    waveSpeedScale: waveSpeedScale,
    wrapCoord: wrapCoord,
    wrapDelta: wrapDelta,
    wrappedDist2: wrappedDist2,
    mulberry32: mulberry32
  };
});
