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
      //   ricochet     shots still hit it, then glance off the struck face
      //                and fly on for the rest of their range
      //   cloud        a hit on it leaves a radioactive cloud (see cloud)
      //   cloudProof   unharmed by radioactive clouds
      materialDefaults: {
        weight: 1, fromWave: 1, hits: 1, pointsScale: 1, repairScale: 1,
        speedScale: 1, spinScale: 1, splitCount: 2, ricochet: false,
        cloud: false, cloudProof: false
      },
      materials: {
        stone:    { weight: 1 },
        iron:     { weight: 1 },
        copper:   { weight: 1 },
        diamond:  { weight: 0.35, hits: 2, pointsScale: 1.5, repairScale: 1.5, ricochet: true, cloudProof: true }, // rarest (waves.minDiamonds tops it up)
        uranium:  { weight: 0.5, cloud: true },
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
      fromWave: 2,            // first wave with alien flybys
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
        maxLifetime: 25,      // safety net if it lingers (seconds at dwell 1)
        // How it moves and fights: 'flyby' weaves across once and leaves;
        // 'stalk' hunts the ship and fires bolts (settings in alien.stalk).
        // 'scavenge' steals buoys (settings in alien.scavenge).
        // 'sabotage' weaves across like a flyby and plants proximity mines
        // along its way (settings in alien.mines).
        behavior: 'flyby'
      },
      types: {
        architect: {},
        hunter:    { behavior: 'stalk', dwell: 1, maxLifetime: 45 },
        specter:   {},
        saboteur:  { behavior: 'sabotage' },
        scavenger: { behavior: 'scavenge' }
      },

      // Stalk behaviour (the Hunter). It sneaks up on the ship from behind,
      // hopping between rocks that hide it from the ship's nose. If the ship
      // turns towards it with no rock in between, it breaks off and runs for
      // cover. Once in, it wraps around the edges like the ship, so it can't
      // be cornered. Within fireRange it charges and fires a bolt at the point the
      // ship will have drifted to. It leaves after its shots are spent
      // without a kill, after a kill, or when its time runs out.
      stalk: {
        speed: 95,            // u/s while sneaking (× speedScale × wave scale)
        evadeSpeed: 170,      // u/s while running for cover
        leaveSpeed: 150,      // u/s while leaving
        accel: 320,           // u/s² of steering
        sightCone: 0.42,      // rad either side of the ship's nose that counts as being looked at
        hideTime: 0.5,        // seconds out of sight before it stops running
        rethink: 0.35,        // seconds between choices of where to go
        fireRange: 400,       // units: fires from this distance or closer (with a clear line of fire)
        keepAway: 120,        // units: backs off if closer than this
        ambushDistance: 192,  // units behind the ship's tail: where it heads
        coverGap: 14,         // extra distance behind a rock's edge when hiding
        chargeTime: 0.35,     // seconds its guns glow before a bolt leaves
        firstShotDelay: 1.2,  // seconds after it appears before it may charge
        cooldown: 1.6,        // seconds between bolts
        shots: 2,             // bolts it fires before leaving (if none kills)
        weave: 0.45,          // rad of side-to-side weave while sneaking
        weaveFrequency: 1.3   // rad/s of that weave
      },
      // The stalker's bolt. A rock in its way stops it (the rock is unharmed);
      // an electric shield absorbs it; a halo diamond or a homing missile
      // destroys it.
      bolt: {
        speed: 210,           // u/s
        radius: 4,
        life: 3               // seconds before it fizzles out (reaches past fireRange)
      },

      // Scavenge behaviour (the Scavenger). Its loot is buoys and the
      // shield and halo pickups diamonds drop. It enters from a random edge
      // like the other aliens, and flies to the closest loot it can reach
      // before a buoy's timer runs out (pickups have none; the closest of
      // all if none can be);
      // within beamRange (twice its size) it hovers and its tractor beam
      // pulls the buoy in. With the buoy aboard it runs away from the ship
      // and leaves with it. Shot down with a buoy aboard, it drops that buoy
      // plus the usual random one. With no buoy to steal it flies by.
      scavenge: {
        speed: 140,           // u/s towards a buoy
        beamTime: 1.2,        // seconds allowed for the beam when judging if a buoy can be reached in time
        fleeSpeed: 150,       // u/s running away with one
        accel: 240,           // u/s² steering
        beamRange: 68,        // tractor beam reach (2 × its 34-unit size), centre to centre
        pullSpeed: 70,        // u/s the beam drags the buoy
        captureRadius: 18,    // buoy taken aboard this close
        loadTime: 0.4,        // seconds the hull takes to turn red
        dropMinTimer: 8,      // a dropped stolen buoy has at least this long left
        dropSpread: 16        // the two dropped buoys sit this far either side
      },

      // Sabotage behaviour (the Saboteur): its usual weaving pass, planting
      // proximity mines along the way. The mines stay after it has gone
      // (flown off or shot down) until they go off or are destroyed.
      // Asleep, a mine blinks yellow and beeps softly once a second, all
      // mines together (one beep, however many there are). Within wakeRadius
      // of the ship it wakes: for wakeTime it blinks red, then its magnet
      // pulls it at the ship, faster than the ship can fly, beeping louder
      // and faster. Touching the ship it goes off: an electric shield
      // absorbs it (and is used up), otherwise the ship is lost (no harm
      // during the post-respawn grace). A halo diamond that touches a mine
      // is used up and destroys it. Shots, the death ray, the nuke and buoy
      // blasts destroy mines (no points); rocks pass over them.
      mines: {
        perPass: 5,           // mines a Saboteur plants on one pass
        firstDrop: 60,        // units it travels inside the arena before the first
        spacing: 120,         // units it travels between drops
        edgeMargin: 60,       // drops only this far inside the arena's edges
        max: 12,              // live at once; past it, the oldest sleeping mine fizzles out
        radius: 7,            // drawn size
        hitRadius: 8,         // collision radius (ship, shots, halo, ray, blasts)
        armTime: 1.0,         // seconds after planting before it can wake
        wakeRadius: 100,      // wakes when the ship comes this close (centre to centre)
        wakeTime: 0.35,       // seconds it blinks red before the pull starts
        pullAccel: 900,       // u/s² towards the ship
        pullSpeed: 520,       // u/s top speed (the ship's top speed is 430)
        coastDrag: 2.5,       // per second, slowing it when the ship is gone
        sleepSpeed: 8,        // u/s: slower than this with no ship, it falls asleep again
        beepPeriod: 1.0,      // seconds between the sleeping mines' blink and beep
        alarmPeriod: 0.2,     // seconds between an awake mine's blink and beep
        blink: 0.15           // seconds a sleeping mine's lamp stays lit on each beat
      }
    },

    // Points for collecting a drop, flat (not multiplied by the streak).
    // Drops without a timer (shield and halo pickups) are worth less than
    // buoys, which must be reached before their timer runs out. Every
    // pickup scores, including one that adds nothing (already full).
    pickupPoints: {
      untimed: 1000,          // electric shield and kinetic halo pickups
      timed: 2000             // buoys: nuke, rapid fire, homing missiles, death ray
    },

    // Proximity alert (cockpit lights): how close the nearest damaging
    // object is. Gaps are edge to edge (the object's hit radius to the
    // ship's). Buoys, pickups, shots and missiles never count.
    proximity: {
      yellowGap: 150,         // closer than this: yellow
      redGap: 60,             // closer than this: red
      collisionTime: 1.0      // on course to hit within this many seconds: blinking red
    },

    // Radioactive cloud: left where a uranium rock is hit (by anything that
    // counts as a hit: shot, ricochet, halo, missile, blast, nuke or another
    // cloud). It stays put, and everything that touches it takes one hit,
    // once per cloud: rocks (except cloudProof ones: diamonds), the ship
    // (the shield absorbs it), the alien and buoys. The rock it came from
    // and that rock's fragments are spared, so one shot isn't a chain wipe.
    cloud: {
      radius: 30,             // touch radius, the same for its whole life
      life: 2                 // seconds it stays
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
      kinds: { nuke: 1, rapid: 1, missiles: 1, deathray: 1 }
    },

    // Death Ray: an alien weapon in a buoy. Fired with key 3: it charges for
    // chargeTime (the ship can still turn to aim), then a straight beam
    // leaves the nose for fireTime and the ship can't turn. The beam reaches
    // the edge of the arena (it doesn't wrap) and destroys everything that
    // touches it: the alien, buoys, shield and halo pickups and bolts. A
    // rock takes two hits (a large one ends up as small fragments; medium
    // and small ones are gone). Each rock, and what it breaks into, is hit
    // only once per firing; drops it makes are spared.
    deathRay: {
      perPickup: 1,           // ray shots a buoy gives
      max: 2,                 // most ray shots the ship can hold
      chargeTime: 0.75,       // seconds of charging before it fires
      fireTime: 0.8,          // seconds the beam lasts
      halfWidth: 9,           // beam reach either side of its centre line
      noseOffset: 22,         // the beam starts this far ahead of the ship's centre
      rockHits: 2             // shot-equivalent hits a rock takes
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

    // Super powers: one per ship design, charged during play and set off
    // with Q at 100%. Using it empties the meter, which starts filling again
    // once the effect is over. A design without an entry here has none.
    power: {
      full: 100,              // % for a charged power
      firstCharge: 50,        // % preloaded at the start of a run
      passiveRate: 0.5,       // %/s while the ship flies: 100 s to the first, 200 s per cycle after
      designs: {
        // Wraith: Chrono Drive. The world slows to worldScale (rocks, aliens
        // and their bolts, rock spin) while the ship, its shots, missiles and
        // gun rate keep normal time. Collisions stay lethal.
        wraith: {
          id: 'chrono', name: 'Chrono Drive',
          duration: 10,        // seconds of slowed time
          worldScale: 0.25,
          charge: {
            fastShare: 0.65,      // flying above this share of ship.maxSpeed…
            fastRate: 0.5,        // …adds this %/s on top of the passive rate
            nearSpeedShare: 0.6,  // a near miss counts at this share of maxSpeed or faster
            nearGap: 36,          // a pass with the hulls this close (gap between hit circles)…
            nearMiss: 6,          // …adds this %
            closeGap: 8,          // this close…
            closeMiss: 12,        // …adds this % instead
            clearGap: 44,         // the pass is over (and scored) once the gap opens past this
            threadReach: 70,      // rocks within this gap of the ship form a gate…
            threadGap: 80,        // …when their own surfaces are at most this far apart
            thread: 10,           // % for flying through such a gate
            threadCooldown: 2,    // seconds before the same pair scores again
            killSpeedShare: 0.92, // destroying a rock at this share of maxSpeed or faster…
            fastKill: 3           // …adds this %
          }
        },
        // Mantis: Gravity Crush. Up to maxTargets rocks and aliens within
        // reach are dragged onto a ring just outside the hull and held there
        // (they can't touch it) for `duration`; then a shockwave hits each
        // of them once and flings the survivors and fragments outwards.
        // Everything else stays as lethal as ever.
        mantis: {
          id: 'crush', name: 'Gravity Crush',
          duration: 1,          // seconds of compression before the shockwave
          reach: 200,           // caught if its edge is this close to the ship's centre
          maxTargets: 10,       // nearest first
          holdGap: 10,          // the ring: a caught target's edge sits this far outside the hull (ship.radius)
          gatherTime: 0.7,      // seconds to drag a target onto the ring
          swirl: 1.2,           // rad/s the caught targets circle the ship meanwhile
          push: 380,            // u/s outward kick for the survivors and fragments…
          pushDecay: 1.4,       // …fading (per second) back to their own speed
          charge: {
            nearReach: 100,       // destroying a rock whose edge is this close to the ship's centre…
            nearKill: 3,          // …adds this %
            closeReach: 50,       // this close…
            closeKill: 6,         // …adds this % instead
            haloKill: 5,          // % when the kinetic halo destroys a rock (instead of the above)
            shieldAbsorb: 15,     // % when the electric shield absorbs a hit
            crowdReach: 150,      // rocks whose edge is this close to the ship's centre…
            crowdCount: 4,        // …this many or more…
            crowdRate: 1          // …add this %/s on top of the passive rate
          }
        },
        // Talon: Sentinels. Two stationary dual-barrelled turrets set down
        // either side of the ship. Each turns to the target closest to it
        // (a rock or the alien in range), leads it, and fires its rounds
        // as ordinary shots: they score like the ship's own, and a rock in
        // the way stops them. They stay where they were set down, are not
        // hit by anything, and keep firing if the ship is lost. The power
        // ends after `duration`, or sooner once both are out of rounds.
        talon: {
          id: 'sentinels', name: 'Sentinels',
          duration: 8,          // seconds the sentinels stay
          count: 2,
          spread: 64,           // set down this far to each side of the ship
          deployTime: 0.45,     // seconds to land and unfold before the first round
          shots: 10,            // rounds each one carries (the barrels take turns)
          interval: 0.4,        // seconds between one sentinel's rounds
          turnRate: 7,          // rad/s the turret turns
          aimTolerance: 0.06,   // fires once it points this close to the lead (rad)
          range: 520,           // a target's edge must be this close to the sentinel
          muzzle: 15,           // rounds leave this far out from its centre…
          barrelGap: 3.5,       // …from barrels this far either side of its axis
          charge: {
            longReach: 320,       // a rock the ship's gun destroys this far from the ship (edge)…
            longKill: 2,          // …adds this %
            alienKill: 10,        // % for shooting the alien down with the gun
            chainHits: 5,         // this many gun shots in a row that hit something…
            chainBonus: 4         // …add this % (a shot that runs out unspent breaks the chain;
                                  // rapid-fire shots neither add to it nor break it)
          }
        },
        // Corsair: Phantom Shift. The ship slips into a parallel dimension:
        // time stops for everything but the ship (rocks, the alien, bolts,
        // shots, missiles, buoy timers, clouds, blasts, energy shards), and
        // the ship passes through everything (no hits, no pickups) with its
        // weapons off. Its specter sweeps out from it in a clockwise spiral,
        // from the nearest target round to the rest, passing through up to
        // maxTargets rocks and the alien and marking each. When time
        // returns, each marked target takes one hit from within (its
        // fragments are spared).
        corsair: {
          id: 'phantom', name: 'Phantom Shift',
          duration: 3,          // seconds of stopped time
          worldScale: 0,        // the world's clock meanwhile
          maxTargets: 10,       // the nearest, wherever they are
          depart: 0.25,         // seconds before the specter sets out…
          settle: 0.3,          // …and it is back this long before the end
          exitGrace: 0.6,       // invulnerable seconds as the ship returns (it may be inside a rock)
          charge: {
            passiveRate: 1,       // %/s while the ship flies, instead of power.passiveRate
            buoy: 20,             // % for collecting a buoy (any kind)…
            buoyLate: 10,         // …plus this with under lateTime seconds left on it
            lateTime: 3,
            shield: 12,           // % for collecting an electric shield
            halo: 12              // % for collecting a kinetic halo
          }
        }
      },
      // Energy shards: a rock destroyed for points may leave one, a small
      // glowing crystal that drifts, slows and fades. Flying into it charges
      // the ship's power, whichever ship it is.
      shards: {
        enabled: true,        // dropped on every ship's runs (false: none at all)
        chance: { large: 0.35, medium: 0.25, small: 0.15 },
        charge: 3,            // % of the power meter per shard collected
        life: 7,              // seconds before it fades away
        speed: 40,            // u/s it drifts off at, at most…
        drag: 0.6,            // …slowing at this rate per second
        radius: 5,
        pickupRadius: 12      // added to the ship's hit radius
      }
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
      // What the score is made of, sent with it to the leaderboard, which
      // checks the two agree (supabase/leaderboard.sql, run_consistent()).
      // rocks / diamonds: scored destructions by size (diamonds apart, as
      // they score 1.5×); aliens: shot down; buoys, pickups: collected
      // (timed buoys; shield and halo pickups); bonuses: repair bonuses.
      stats: {
        rocks: { large: 0, medium: 0, small: 0 },
        diamonds: { large: 0, medium: 0, small: 0 },
        aliens: 0, buoys: 0, pickups: 0, bonuses: 0
      },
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
      clouds: [],
      shards: [],             // energy shards (power.shards): { id, x, y, vx, vy, life }
      nukes: 0,
      shieldPickups: [],
      missiles: [],          // homing missiles in flight
      bolts: [],             // alien bolts in flight
      mines: [],             // the Saboteur's proximity mines (see alien.mines)
      mineClock: 0,          // world seconds, shared by every mine's blink and beep
      repair: { value: 0, target: TUNING.repair.firstTarget, earned: 0 },
      gameOverTimer: -1,
      design: opts.ship || null, // the ship design flown (ships.js id)
      killSource: null,      // what is hitting a rock right now: 'halo', 'shot' (the ship's gun), 'sentinel' (see powerOnKill)
      power: makePower(opts.ship),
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
      missiles: 0,            // homing missiles ready to launch (0–2)
      deathRays: 0,           // death ray shots ready (0–deathRay.max)
      ray: null               // { phase: 'charge' | 'fire', t, angle, done } while in use
    };
  }

  // ── Super powers ──────────────────────────────────────────────────────────
  function powerDef(design) {
    var d = TUNING.power.designs;
    return design && Object.prototype.hasOwnProperty.call(d, design) ? d[design] : null;
  }

  // The meter: charge 0–100, ready once full, active = seconds of effect left.
  // near / pairs / gates are the Wraith's trackers (see chargeWraith);
  // crowded and crush are the Mantis's (see chargeMantis, startCrush);
  // chain and sentinels the Talon's (see powerOnShot, startSentinels);
  // phantom the Corsair's (see startPhantom).
  function makePower(design) {
    var def = powerDef(design);
    if (!def) return null;
    return {
      id: def.id, name: def.name, design: design,
      charge: TUNING.power.firstCharge, ready: false, active: 0, duration: def.duration,
      near: {}, pairs: {}, gates: {}, crowded: 0, crush: null, chain: 0, sentinels: null, phantom: null
    };
  }

  function clearPowerTrackers(p) { p.near = {}; p.pairs = {}; p.gates = {}; p.chain = 0; }

  // Adds charge; reason (with x, y) marks a reward the game shows.
  function addCharge(state, amount, reason, x, y) {
    var p = state.power, full = TUNING.power.full;
    if (!p || p.active > 0 || !state.ship.alive || p.charge >= full) return;
    p.charge = Math.min(full, p.charge + amount);
    if (reason) state.events.push({ type: 'powerGain', reason: reason, amount: amount, x: x, y: y, charge: p.charge });
    if (p.charge >= full && !p.ready) {
      p.ready = true;
      state.events.push({ type: 'powerReady', id: p.id, name: p.name });
    }
  }

  // The world's clock under the active power: 1 normally, worldScale while
  // Chrono Drive runs.
  function worldScale(state) {
    var p = state.power;
    if (!p || !(p.active > 0)) return 1;
    var def = powerDef(p.design);
    return def && def.worldScale != null ? def.worldScale : 1;
  }

  function shipSpeed(s) { return Math.sqrt(s.vx * s.vx + s.vy * s.vy); }

  // A rock flung by Gravity Crush slows back to its own speed (cruise).
  function easeFlung(r, dt) {
    var sp = Math.sqrt(r.vx * r.vx + r.vy * r.vy), def = powerDef('mantis');
    var ns = r.cruise + (sp - r.cruise) * Math.exp(-def.pushDecay * dt);
    if (ns - r.cruise < 1) { ns = r.cruise; r.cruise = null; }
    if (sp > 1e-6) { r.vx *= ns / sp; r.vy *= ns / sp; }
  }

  // Q: sets off a charged power. Returns true if it started.
  function activatePower(state) {
    var p = state.power, s = state.ship;
    if (!p || !p.ready || p.active > 0 || !s.alive || state.phase !== 'playing') return false;
    if (p.design === 'corsair' && s.ray) return false; // not while the death ray charges or fires
    p.charge = 0;
    p.ready = false;
    p.active = p.duration;
    clearPowerTrackers(p);
    var caught = p.design === 'mantis' ? startCrush(state) : null;
    var posts = p.design === 'talon' ? startSentinels(state) : null;
    if (p.design === 'corsair') caught = startPhantom(state);
    state.events.push({ type: 'powerStart', id: p.id, name: p.name, duration: p.duration, x: s.x, y: s.y,
      angle: s.angle, targets: caught, sentinels: posts });
    return true;
  }

  function endPower(state, reason) {
    var p = state.power, s = state.ship;
    if (!p || !(p.active > 0)) return;
    p.active = 0;
    if (p.crush) freeCrush(state);
    p.sentinels = null;
    if (p.phantom) freePhantom(state);
    state.events.push({ type: 'powerEnd', id: p.id, reason: reason, x: s.x, y: s.y });
  }

  // Runs the active effect's clock (in real time, not the slowed one).
  // Gravity Crush's shockwave goes off as the clock runs out (while the
  // power still counts as active, so its kills add no charge).
  function tickPower(state, dt) {
    var p = state.power;
    if (!p || !(p.active > 0)) return;
    if (p.crush && p.active - dt <= 0) releaseCrush(state);
    if (p.phantom) {
      p.phantom.t += dt;
      markPhantom(state);
      if (p.active - dt <= 0) releasePhantom(state);
    }
    p.active = Math.max(0, p.active - dt);
    if (p.active === 0) p.sentinels = null;
    if (p.active === 0) state.events.push({ type: 'powerEnd', id: p.id, reason: 'expired', x: state.ship.x, y: state.ship.y });
  }

  // After the step's collisions: passive charge, then the design's own.
  function chargePower(state, dt) {
    var p = state.power, s = state.ship;
    if (!p || !s.alive) return;
    if (p.active > 0) return;
    var def = powerDef(p.design);
    var passive = def && def.charge && def.charge.passiveRate != null ? def.charge.passiveRate : TUNING.power.passiveRate;
    addCharge(state, passive * dt);
    if (p.design === 'wraith') chargeWraith(state, def.charge, dt);
    if (p.design === 'mantis') chargeMantis(state, def.charge, dt);
  }

  // Distance from the ship's centre to an object's edge (its hit circle).
  function edgeDist(s, x, y, r) {
    return Math.sqrt(wrappedDist2(s.x, s.y, x, y)) - r;
  }

  // ── Gravity Crush (Mantis) ────────────────────────────────────────────────
  // Catches the nearest rocks and the alien within reach, up to maxTargets
  // held at once. Each target keeps its angle round the ship and its
  // distance, and is drawn in from there. Returns the targets' ids for the
  // event.
  function startCrush(state) {
    state.power.crush = { t: 0, targets: [] };
    catchTargets(state, state.power.crush);
    return state.power.crush.targets.map(function (t) { return { kind: t.kind, id: t.id }; });
  }

  // A held target that is still there (not destroyed, the alien not gone).
  function crushLive(state, t) {
    return !t.ref.dead && (t.kind !== 'alien' || state.alien === t.ref);
  }

  // Catches what is in reach and not held yet, nearest first, while there
  // is room. It runs every step of the compression, so something that
  // flies (or breaks off) into the reach later is caught too. A late one
  // is dragged in faster, so it reaches the ring before the wave.
  function catchTargets(state, c) {
    var s = state.ship, def = powerDef('mantis'), list = [], i;
    c.targets = c.targets.filter(function (t) {
      if (crushLive(state, t)) return true;
      t.ref.held = false;
      return false;
    });
    var room = def.maxTargets - c.targets.length;
    if (room <= 0) return;
    for (i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (r.dead || r.held) continue;
      var d = edgeDist(s, r.x, r.y, r.radius * TUNING.rocks.hitScale);
      if (d <= def.reach) list.push({ kind: 'rock', ref: r, d: d, R: r.radius });
    }
    var a = state.alien;
    if (a && !a.held && alienOnScreen(a, a.hitRadius)) {
      var da = edgeDist(s, a.x, a.y, a.hitRadius);
      if (da <= def.reach) list.push({ kind: 'alien', ref: a, d: da, R: a.radius });
    }
    if (!list.length) return;
    list.sort(function (p, q) { return p.d - q.d; });
    list.length = Math.min(list.length, room);
    var gather = Math.min(def.gatherTime, Math.max(0.1, state.power.duration - c.t));
    list.forEach(function (t) {
      var o = t.ref, dx = wrapDelta(o.x - s.x, W), dy = wrapDelta(o.y - s.y, H);
      o.held = true;
      if (c.t > 0) state.events.push({ type: 'crushCatch', kind: t.kind, id: o.id, x: o.x, y: o.y });
      c.targets.push({ kind: t.kind, ref: o, id: o.id, angle: Math.atan2(dy, dx), d0: Math.sqrt(dx * dx + dy * dy),
        d1: TUNING.ship.radius + def.holdGap + t.R, vx: o.vx, vy: o.vy, t0: c.t, gather: gather });
    });
  }

  // While it compresses: each caught target is dragged onto its place on
  // the ring and circles the ship there, moving with it. Runs after the
  // world has moved, so it overrides that step's own motion.
  function holdCrush(state, dt) {
    var p = state.power, c = p && p.crush, s = state.ship;
    if (!c) return;
    var def = powerDef('mantis');
    c.t += dt;
    catchTargets(state, c);
    for (var i = 0; i < c.targets.length; i++) {
      var t = c.targets[i], o = t.ref, age = c.t - t.t0;
      var u = Math.min(1, age / t.gather), e = 1 - (1 - u) * (1 - u) * (1 - u);
      var ang = t.angle + def.swirl * age, d = t.d0 + (t.d1 - t.d0) * e;
      var x = s.x + Math.cos(ang) * d, y = s.y + Math.sin(ang) * d;
      o.vx = s.vx; o.vy = s.vy; // it travels with the ship (for anything that reads it)
      o.x = wrapCoord(x, W);
      o.y = wrapCoord(y, H);
    }
  }

  // The ship is lost mid-crush: the targets go free on their old courses.
  function freeCrush(state) {
    var c = state.power.crush;
    state.power.crush = null;
    for (var i = 0; i < c.targets.length; i++) {
      var t = c.targets[i];
      t.ref.held = false;
      if (!t.ref.dead) { t.ref.vx = t.vx; t.ref.vy = t.vy; }
    }
  }

  // The shockwave: one hit on each caught target (scored as a shot), then
  // whatever is left of them, survivors and fragments, flung outwards.
  // A uranium target leaves no radioactive cloud.
  function releaseCrush(state) {
    var p = state.power, c = p.crush, s = state.ship, def = powerDef('mantis');
    p.crush = null;
    var hit = [], flung = [];
    for (var i = 0; i < c.targets.length; i++) {
      var t = c.targets[i], o = t.ref;
      o.held = false;
      if (o.dead) continue;
      if (t.kind === 'alien') {
        if (state.alien !== o) continue;
        hit.push({ kind: 'alien', x: o.x, y: o.y });
        destroyAlien(state, true);
        continue;
      }
      var ang = Math.atan2(wrapDelta(o.y - s.y, H), wrapDelta(o.x - s.x, W));
      hit.push({ kind: 'rock', x: o.x, y: o.y, material: o.material, size: o.size });
      var frags = hitRock(state, o, ang, o.x, o.y, true); // a uranium rock leaves no cloud
      // A survivor keeps its old speed to fade back to; a fragment its own.
      if (!o.dead) flung.push({ rock: o, angle: ang, cruise: Math.sqrt(t.vx * t.vx + t.vy * t.vy) });
      for (var f = 0; f < frags.length; f++) {
        var fr = frags[f];
        flung.push({ rock: fr, angle: Math.atan2(fr.vy, fr.vx), cruise: Math.sqrt(fr.vx * fr.vx + fr.vy * fr.vy) });
      }
    }
    for (i = 0; i < flung.length; i++) {
      var k = flung[i].rock;
      k.vx = Math.cos(flung[i].angle) * def.push;
      k.vy = Math.sin(flung[i].angle) * def.push;
      k.cruise = flung[i].cruise;
    }
    state.events.push({ type: 'crushWave', x: s.x, y: s.y, hits: hit, flung: flung.length });
  }

  // ── Sentinels (Talon) ─────────────────────────────────────────────────────
  function turnAngle(a) {
    a = (a + Math.PI) % (Math.PI * 2);
    if (a < 0) a += Math.PI * 2;
    return a - Math.PI;
  }

  // Sets the turrets down across the ship's heading, one each side,
  // pointing where it points. Each is { id, x, y, aim, ammo, cool, barrel,
  // target }: cool counts down to its next round (the first waits for it
  // to unfold), barrel is the side that fired last (-1, 1), target the key
  // of what it is aiming at ('r' + rock id, 'a' + alien id) or null.
  function startSentinels(state) {
    var s = state.ship, def = powerDef('talon'), list = [];
    var px = -Math.sin(s.angle), py = Math.cos(s.angle);
    for (var i = 0; i < def.count; i++) {
      var side = def.count === 1 ? 0 : (i / (def.count - 1)) * 2 - 1;
      list.push({ id: state.nextId++, side: side,
        x: wrapCoord(s.x + px * side * def.spread, W), y: wrapCoord(s.y + py * side * def.spread, H),
        aim: s.angle, ammo: def.shots, cool: def.deployTime, barrel: 1, target: null });
    }
    state.power.sentinels = list;
    return list.map(function (o) { return { id: o.id, x: o.x, y: o.y, side: o.side }; });
  }

  // Seconds until a round fired now at `speed` from the origin meets a
  // target at (dx, dy) moving at (vx, vy); -1 if it never can.
  function leadTime(dx, dy, vx, vy, speed) {
    var a = vx * vx + vy * vy - speed * speed, b = 2 * (dx * vx + dy * vy), c = dx * dx + dy * dy;
    if (Math.abs(a) < 1e-9) return b < 0 ? -c / b : -1;
    var disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    var sq = Math.sqrt(disc), t1 = (-b - sq) / (2 * a), t2 = (-b + sq) / (2 * a);
    var t = Math.min(t1, t2);
    return t > 0 ? t : Math.max(t1, t2);
  }

  // Sentinel rounds in flight, by target key: a target already owed as
  // many rounds as it takes to break is left to them.
  function sentinelClaims(state) {
    var n = {};
    for (var i = 0; i < state.shots.length; i++) {
      var sh = state.shots[i];
      if (!sh.dead && sh.target) n[sh.target] = (n[sh.target] || 0) + 1;
    }
    return n;
  }

  // The target closest to sentinel o (its edge, within range) that a round
  // can still reach in its lifetime, with the angle that leads it.
  function sentinelTarget(state, o, claims, def) {
    var list = [], i, ws = worldScale(state), sp = TUNING.shots.speed;
    function consider(key, x, y, R, vx, vy, hits) {
      if ((claims[key] || 0) >= hits) return;
      var dx = wrapDelta(x - o.x, W), dy = wrapDelta(y - o.y, H);
      var d = Math.sqrt(dx * dx + dy * dy) - R;
      if (d <= def.range) list.push({ key: key, dx: dx, dy: dy, vx: vx * ws, vy: vy * ws, d: d });
    }
    for (i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (!r.dead && !r.held) consider('r' + r.id, r.x, r.y, r.radius * TUNING.rocks.hitScale, r.vx, r.vy, r.hp || 1);
    }
    var a = state.alien;
    if (a && !a.held && alienOnScreen(a, a.hitRadius)) consider('a' + a.id, a.x, a.y, a.hitRadius, a.vx, a.vy, 1);
    list.sort(function (p, q) { return p.d - q.d; });
    for (i = 0; i < list.length; i++) {
      var tg = list[i], t = leadTime(tg.dx, tg.dy, tg.vx, tg.vy, sp);
      if (t > 0 && t <= TUNING.shots.life) {
        return { key: tg.key, angle: Math.atan2(tg.dy + tg.vy * t, tg.dx + tg.vx * t) };
      }
    }
    return null;
  }

  // A round from the barrel whose turn it is: an ordinary shot (it hits
  // the first thing in its way), marked with the sentinel and its target.
  function fireSentinel(state, o, key, def) {
    var t = TUNING.shots, cos = Math.cos(o.aim), sin = Math.sin(o.aim);
    o.barrel = -o.barrel;
    o.ammo -= 1;
    var shot = {
      id: state.nextId++,
      x: wrapCoord(o.x + cos * def.muzzle - sin * def.barrelGap * o.barrel, W),
      y: wrapCoord(o.y + sin * def.muzzle + cos * def.barrelGap * o.barrel, H),
      vx: cos * t.speed, vy: sin * t.speed, life: t.life,
      rapid: false, ricochets: 0, passing: null, dead: false,
      sentinel: o.id, target: key
    };
    state.shots.push(shot);
    state.events.push({ type: 'sentinelShot', id: o.id, x: shot.x, y: shot.y, angle: o.aim, barrel: o.barrel, ammo: o.ammo });
    if (o.ammo === 0) state.events.push({ type: 'sentinelSpent', id: o.id, x: o.x, y: o.y });
  }

  // Each step (before the shots move): every sentinel with rounds left
  // turns towards its target's lead and fires when it is on it and its
  // gun is ready. With every round fired, the power is over.
  function updateSentinels(state, dt) {
    var p = state.power, list = p && p.sentinels;
    if (!list || !(p.active > 0)) return;
    var def = powerDef('talon'), claims = sentinelClaims(state), left = 0;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o.ammo <= 0) continue;
      o.cool = Math.max(-dt, o.cool - dt);
      var tg = sentinelTarget(state, o, claims, def);
      o.target = tg ? tg.key : null;
      if (tg) {
        var diff = turnAngle(tg.angle - o.aim), turn = def.turnRate * dt;
        o.aim = turnAngle(o.aim + Math.max(-turn, Math.min(turn, diff)));
        if (o.cool <= 0 && Math.abs(turnAngle(tg.angle - o.aim)) <= def.aimTolerance) {
          fireSentinel(state, o, tg.key, def);
          claims[tg.key] = (claims[tg.key] || 0) + 1;
          o.cool += def.interval;
        }
      }
      if (o.cool < 0) o.cool = 0;
      if (o.ammo > 0) left++;
    }
    if (!left) {
      p.active = 0;
      p.sentinels = null;
      state.events.push({ type: 'powerEnd', id: p.id, reason: 'spent', x: state.ship.x, y: state.ship.y });
    }
  }

  // Talon: marksmanship. A gun shot that hits something (the first thing
  // it hits) adds to the chain; chainHits in a row add chainBonus.
  // Rapid-fire shots are left out: they neither add to it nor break it.
  function powerOnShot(state, shot) {
    var p = state.power;
    if (!p || p.design !== 'talon' || shot.sentinel || shot.scored) return;
    shot.scored = true;
    if (shot.rapid) return;
    if (p.active > 0 || !state.ship.alive) return;
    var c = powerDef('talon').charge;
    p.chain += 1;
    if (p.chain >= c.chainHits) {
      p.chain = 0;
      addCharge(state, c.chainBonus, 'chain', state.ship.x, state.ship.y);
    }
  }

  // A gun shot that ran out without hitting anything breaks the chain.
  function powerOnMiss(state, shot) {
    var p = state.power;
    if (p && p.design === 'talon' && !shot.sentinel && !shot.scored && !shot.rapid) p.chain = 0;
  }

  // The gun shot the alien down (before it is removed).
  function powerOnAlienShot(state, shot) {
    var p = state.power, a = state.alien;
    if (!p || p.design !== 'talon' || shot.sentinel || !a) return;
    addCharge(state, powerDef('talon').charge.alienKill, 'alienKill', a.x, a.y);
  }

  // ── Phantom Shift (Corsair) ────────────────────────────────────────────────
  // True while the ship is phased (time stopped for everything else).
  function phased(state) {
    var p = state.power;
    return !!(p && p.phantom && p.active > 0);
  }

  // Picks the targets, the nearest maxTargets rocks and the alien on screen
  // (by their edge, anywhere in the arena), and lays out the specter's
  // route round the ship's place (the anchor): the nearest first, then the
  // rest clockwise by bearing from it (y points down, so clockwise is a
  // growing angle; at the same bearing, nearer first). Each leg is a
  // spiral arc, radius and bearing changing together; the legs share the
  // travel time by their length, so the specter keeps one speed. A last
  // leg spirals it back to the ship, wherever the ship is by then.
  // Returns the targets ({ kind, id }) for the event.
  function startPhantom(state) {
    var s = state.ship, def = powerDef('corsair'), list = [], i;
    for (i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (r.dead) continue;
      list.push({ kind: 'rock', ref: r, d: edgeDist(s, r.x, r.y, r.radius * TUNING.rocks.hitScale) });
    }
    var a = state.alien;
    if (a && alienOnScreen(a, a.hitRadius)) list.push({ kind: 'alien', ref: a, d: edgeDist(s, a.x, a.y, a.hitRadius) });
    list.sort(function (p, q) { return p.d - q.d; });
    list.length = Math.min(list.length, def.maxTargets);
    var a0 = 0;
    list.forEach(function (t) {
      t.dx = wrapDelta(t.ref.x - s.x, W); t.dy = wrapDelta(t.ref.y - s.y, H);
      t.r = Math.sqrt(t.dx * t.dx + t.dy * t.dy);
    });
    if (list.length) {
      a0 = Math.atan2(list[0].dy, list[0].dx);
      list.forEach(function (t, k) {
        var off = k ? turnAngle(Math.atan2(t.dy, t.dx) - a0) : 0;
        t.off = off < 0 ? off + Math.PI * 2 : off;
      });
      list = [list[0]].concat(list.slice(1).sort(function (p, q) { return p.off - q.off || p.r - q.r; }));
    }
    // The legs, in polar terms round the anchor (the last one's end is
    // the ship, added in phantomAt).
    var legs = [], prev = { r: 0, th: a0 - 0.7 };
    list.forEach(function (t, k) {
      var to = { r: t.r, th: a0 + t.off };
      legs.push({ r0: prev.r, th0: prev.th, r1: to.r, th1: to.th, target: k });
      prev = to;
    });
    if (list.length) legs.push({ r0: prev.r, th0: prev.th, r1: 0, th1: prev.th + 0.9, target: -1, back: true });
    var total = 0;
    legs.forEach(function (L) { L.len = Math.max(1, arcLength(L)); total += L.len; });
    var t0 = def.depart, span = def.duration - def.depart - def.settle;
    legs.forEach(function (L) { L.t0 = t0; t0 += span * L.len / total; L.t1 = t0; });
    state.power.phantom = {
      t: 0, ax: s.x, ay: s.y, legs: legs,
      targets: list.map(function (t) { return { kind: t.kind, ref: t.ref, id: t.ref.id, marked: false }; })
    };
    return list.map(function (t) { return { kind: t.kind, id: t.ref.id }; });
  }

  function legPoint(L, u) {
    var r = L.r0 + (L.r1 - L.r0) * u, th = L.th0 + (L.th1 - L.th0) * u;
    return { x: Math.cos(th) * r, y: Math.sin(th) * r };
  }
  function arcLength(L) {
    var len = 0, a = legPoint(L, 0);
    for (var k = 1; k <= 16; k++) {
      var b = legPoint(L, k / 16);
      len += Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
      a = b;
    }
    return len;
  }

  // Where the specter is at time t (seconds since the shift began; default
  // now): { x, y, angle (its heading), out (false while it is with the
  // ship) }, or null when no shift is running.
  function phantomAt(state, t) {
    var c = state.power && state.power.phantom, s = state.ship;
    if (!c) return null;
    if (t == null) t = c.t;
    var sx = wrapDelta(s.x - c.ax, W), sy = wrapDelta(s.y - c.ay, H);
    function at(tt) {
      for (var i = 0; i < c.legs.length; i++) {
        var L = c.legs[i];
        if (tt > L.t1) continue;
        if (tt < L.t0) break;
        var u = (tt - L.t0) / (L.t1 - L.t0), p = legPoint(L, u);
        if (L.back) { p.x += sx * u; p.y += sy * u; } // home in on the ship
        return { x: p.x, y: p.y, out: true };
      }
      return { x: sx, y: sy, out: false };
    }
    var p = at(t), q = at(t + 0.01);
    var ang = q.x !== p.x || q.y !== p.y ? Math.atan2(q.y - p.y, q.x - p.x) : s.angle;
    return { x: wrapCoord(c.ax + p.x, W), y: wrapCoord(c.ay + p.y, H), angle: ang, out: p.out };
  }

  // Marks each target the specter has passed through (it reaches the
  // target's centre at the end of its leg).
  function markPhantom(state) {
    var c = state.power.phantom;
    for (var i = 0; i < c.legs.length; i++) {
      var L = c.legs[i];
      if (L.target < 0 || L.t1 > c.t) continue;
      var tg = c.targets[L.target];
      if (tg.marked) continue;
      tg.marked = true;
      tg.ref.marked = true;
      state.events.push({ type: 'phantomMark', kind: tg.kind, id: tg.id, x: tg.ref.x, y: tg.ref.y, n: L.target + 1,
        of: c.targets.length });
    }
  }

  // Time returns: every marked target takes one hit from within (scored as
  // a shot; the alien is shot down). Fragments it makes are spared. The
  // ship gets a moment of invulnerability, as it may be inside a rock.
  function releasePhantom(state) {
    var p = state.power, c = p.phantom, s = state.ship, def = powerDef('corsair');
    p.phantom = null;
    var hits = [];
    for (var i = 0; i < c.targets.length; i++) {
      var tg = c.targets[i], o = tg.ref;
      o.marked = false;
      if (!tg.marked || o.dead) continue;
      if (tg.kind === 'alien') {
        if (state.alien !== o) continue;
        hits.push({ kind: 'alien', id: o.id, x: o.x, y: o.y, r: o.radius });
        destroyAlien(state, true);
        continue;
      }
      hits.push({ kind: 'rock', id: o.id, x: o.x, y: o.y, r: o.radius, material: o.material, size: o.size });
      hitRock(state, o, Math.atan2(wrapDelta(o.y - c.ay, H), wrapDelta(o.x - c.ax, W)), o.x, o.y);
    }
    if (s.alive) s.invulnerable = Math.max(s.invulnerable, def.exitGrace);
    state.events.push({ type: 'phantomBlast', x: s.x, y: s.y, hits: hits });
  }

  // The power ended some other way: the marks are dropped.
  function freePhantom(state) {
    var c = state.power.phantom;
    state.power.phantom = null;
    c.targets.forEach(function (tg) { tg.ref.marked = false; });
  }

  // Corsair: the scavenger. Collecting buoys (more when nearly gone),
  // shields and halos. (Energy shards charge every ship: pickUpShards.)
  function powerOnPickup(state, kind, x, y, timer) {
    var p = state.power;
    if (!p || p.design !== 'corsair') return;
    var c = powerDef('corsair').charge;
    addCharge(state, c[kind], kind, x, y);
    if (kind === 'buoy' && timer < c.lateTime) addCharge(state, c.buoyLate, 'buoyLate', x, y);
  }

  // Energy shards (any ship with a power): a destroyed rock may leave one,
  // drifting off slowly.
  function dropShard(state, rock) {
    var sd = TUNING.power.shards;
    if (!sd.enabled || !state.power) return;
    if (state.rng() >= (sd.chance[rock.size] || 0)) return;
    var a = state.rng() * Math.PI * 2, sp = sd.speed * (0.4 + 0.6 * state.rng());
    var o = { id: state.nextId++, x: rock.x, y: rock.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: sd.life };
    state.shards.push(o);
    state.events.push({ type: 'shardDrop', id: o.id, x: o.x, y: o.y });
  }
  function updateShards(state, dt) {
    if (!state.shards.length) return;
    var sd = TUNING.power.shards, k = Math.exp(-sd.drag * dt);
    for (var i = 0; i < state.shards.length; i++) {
      var o = state.shards[i];
      o.vx *= k; o.vy *= k;
      o.x = wrapCoord(o.x + o.vx * dt, W);
      o.y = wrapCoord(o.y + o.vy * dt, H);
      o.life -= dt;
      if (o.life <= 0) o.dead = true;
    }
  }
  function pickUpShards(state) {
    var s = state.ship;
    if (!s.alive || !state.shards.length) return;
    var sd = TUNING.power.shards, r = TUNING.ship.hitRadius + sd.pickupRadius;
    for (var i = 0; i < state.shards.length; i++) {
      var o = state.shards[i];
      if (o.dead || wrappedDist2(s.x, s.y, o.x, o.y) > r * r) continue;
      o.dead = true;
      state.events.push({ type: 'shardPicked', id: o.id, x: o.x, y: o.y });
      addCharge(state, sd.charge, 'shard', o.x, o.y);
    }
  }

  // Mantis: brawling up close. Being surrounded (kills and the shield are
  // in powerOnKill and powerOnAbsorb).
  function chargeMantis(state, c, dt) {
    var s = state.ship, n = 0;
    for (var i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (!r.dead && edgeDist(s, r.x, r.y, r.radius * TUNING.rocks.hitScale) <= c.crowdReach) n++;
    }
    state.power.crowded = n >= c.crowdCount ? n : 0;
    if (state.power.crowded) addCharge(state, c.crowdRate * dt);
  }

  // The electric shield absorbed a hit: the Mantis's reward for taking it.
  function powerOnAbsorb(state) {
    var p = state.power, s = state.ship;
    if (!p || p.design !== 'mantis') return;
    addCharge(state, powerDef('mantis').charge.shieldAbsorb, 'shieldAbsorb', s.x, s.y);
  }

  // Wraith: speed and precision. Fast flight, high-speed near misses (rocks,
  // the alien, bolts), flying between two close rocks, and kills at top
  // speed (see powerOnKill).
  function chargeWraith(state, c, dt) {
    var s = state.ship, p = state.power, max = TUNING.ship.maxSpeed, hr = TUNING.ship.hitRadius;
    var speed = shipSpeed(s);
    if (speed > c.fastShare * max) addCharge(state, c.fastRate * dt);
    if (s.invulnerable > 0) { clearPowerTrackers(p); return; }
    var fast = speed >= c.nearSpeedShare * max, seen = {}, gateRocks = [], awards = [];
    // A pass starts when the gap drops under nearGap and keeps its closest
    // gap (and whether the ship was fast then); it scores when the gap opens
    // past clearGap with the ship still in one piece.
    function scored(key, x, y, r) {
      var dx = wrapDelta(x - s.x, W), dy = wrapDelta(y - s.y, H);
      var gap = Math.sqrt(dx * dx + dy * dy) - r - hr;
      var tr = p.near[key];
      if (gap < c.nearGap) {
        if (!tr) tr = p.near[key] = { min: Infinity, fast: false };
        if (gap < tr.min) { tr.min = gap; tr.fast = fast; }
      } else if (tr && gap > c.clearGap) {
        delete p.near[key];
        if (tr.fast) awards.push(tr.min);
      }
      if (p.near[key]) seen[key] = true;
      return { dx: dx, dy: dy, gap: gap };
    }
    var i;
    for (i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (r.dead) continue;
      var R = r.radius * TUNING.rocks.hitScale;
      var res = scored('r' + r.id, r.x, r.y, R);
      if (res.gap < c.threadReach) gateRocks.push({ id: r.id, dx: res.dx, dy: res.dy, R: R });
    }
    var al = state.alien;
    if (al && alienOnScreen(al, al.hitRadius)) scored('a' + al.id, al.x, al.y, al.hitRadius);
    for (i = 0; i < state.bolts.length; i++) {
      var bo = state.bolts[i];
      if (!bo.dead) scored('b' + bo.id, bo.x, bo.y, TUNING.alien.bolt.radius);
    }
    // Trackers whose object is gone (destroyed or left) score nothing.
    for (var k in p.near) if (!seen[k]) delete p.near[k];
    for (i = 0; i < awards.length; i++) {
      var close = awards[i] < c.closeGap;
      addCharge(state, close ? c.closeMiss : c.nearMiss, close ? 'closeMiss' : 'nearMiss', s.x, s.y);
    }

    // Gates: for each pair of close rocks with a ship-sized gap between
    // them, which side of the line through their centres the ship is on.
    // Crossing it within the gap is a pass between them.
    var pairs = {};
    for (i = 0; i < gateRocks.length; i++) {
      for (var j = i + 1; j < gateRocks.length; j++) {
        var A = gateRocks[i], B = gateRocks[j];
        var ex = B.dx - A.dx, ey = B.dy - A.dy, L = Math.sqrt(ex * ex + ey * ey);
        var surface = L - A.R - B.R;
        if (L < 1e-6 || surface <= 0 || surface > c.threadGap) continue;
        var along = (-A.dx * ex - A.dy * ey) / L;            // the ship's place along A→B
        var side = ex * -A.dy - ey * -A.dx;                   // which side of the line
        var inGap = along > A.R && along < L - B.R;
        var key = A.id < B.id ? A.id + '-' + B.id : B.id + '-' + A.id;
        var prev = p.pairs[key];
        pairs[key] = { side: side, inGap: inGap };
        if (prev && prev.side * side < 0 && (inGap || prev.inGap) && !(p.gates[key] > state.time)) {
          p.gates[key] = state.time + c.threadCooldown;
          addCharge(state, c.thread, 'thread', s.x, s.y);
        }
      }
    }
    p.pairs = pairs;
    for (var g in p.gates) if (p.gates[g] <= state.time) delete p.gates[g];
  }

  // A rock destroyed for points: the Wraith's top-speed kill, the Mantis's
  // close kill or halo kill, the Talon's long shot (state.killSource says
  // what destroyed it).
  function powerOnKill(state, rock) {
    var p = state.power, s = state.ship;
    if (!p || !s.alive || p.active > 0) return;
    var c = powerDef(p.design).charge;
    if (p.design === 'wraith') {
      if (shipSpeed(s) >= c.killSpeedShare * TUNING.ship.maxSpeed) addCharge(state, c.fastKill, 'fastKill', rock.x, rock.y);
    } else if (p.design === 'mantis') {
      if (state.killSource === 'halo') { addCharge(state, c.haloKill, 'haloKill', rock.x, rock.y); return; }
      var d = edgeDist(s, rock.x, rock.y, rock.radius * TUNING.rocks.hitScale);
      if (d <= c.closeReach) addCharge(state, c.closeKill, 'closeKill', rock.x, rock.y);
      else if (d <= c.nearReach) addCharge(state, c.nearKill, 'nearKill', rock.x, rock.y);
    } else if (p.design === 'talon') {
      if (state.killSource === 'shot' && edgeDist(s, rock.x, rock.y, rock.radius * TUNING.rocks.hitScale) >= c.longReach) {
        addCharge(state, c.longKill, 'longKill', rock.x, rock.y);
      }
    }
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
      entered: false,
      behavior: def.behavior
    };
    if (def.behavior === 'stalk') {
      // Speed comes from alien.stalk; course, weave and drift are unused.
      a.speedMul = def.speedScale * waveSpeedScale(state.wave);
      a.speed = ac.stalk.speed * a.speedMul;
      a.vx = Math.cos(base) * a.speed;
      a.vy = Math.sin(base) * a.speed;
      a.mode = 'stalk';       // 'stalk' | 'evade' | 'leave'
      a.wp = null;            // where it is heading
      a.think = 0;            // seconds until it chooses again
      a.hidden = 0;           // seconds out of sight while evading
      a.charge = 0;           // seconds left charging a bolt (0 = not charging)
      a.cooldown = ac.stalk.firstShotDelay; // seconds before it may charge
      a.shotsFired = 0;
      a.boltsOut = 0;
    }
    if (def.behavior === 'sabotage') {
      a.minesLeft = ac.mines.perPass;
      a.travel = 0;           // units flown inside the drop area
      a.nextDrop = ac.mines.firstDrop;
    }
    if (def.behavior === 'scavenge') {
      a.mode = 'seek';        // 'seek' | 'beam' | 'flee' | 'flyby'
      a.beamId = null;        // buoy in its tractor beam
      a.cargo = null;         // { kind, timer } of the buoy aboard
      a.load = 0;             // 0..1, hull colour from normal to loaded (red)
      a.vx = Math.cos(base) * ac.scavenge.speed;
      a.vy = Math.sin(base) * ac.scavenge.speed;
    }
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
    if (awardPoints) state.stats.aliens += 1;
    state.events.push({ type: 'alienDestroyed', alienType: a.type, x: a.x, y: a.y, vx: a.vx, vy: a.vy, points: points, byShip: !awardPoints,
      cargo: a.cargo ? a.cargo.kind : null });
    if (awardPoints) addRepair(state, TUNING.repair.alienUnits * a.repairScale, a.x, a.y);
    state.alien = null;
    scheduleAlien(state);
    // It leaves a buoy where it was destroyed; a scavenger also drops the
    // one it stole, side by side across its heading.
    var off = 0, px = 0, py = 0;
    if (a.cargo) {
      off = TUNING.alien.scavenge.dropSpread;
      px = -Math.sin(a.heading); py = Math.cos(a.heading);
      var cx = a.x - px * off, cy = a.y - py * off;
      if (a.cargo.source === 'pickup') {
        // A stolen shield or halo pickup goes back as one (no timer).
        var sp = { id: state.nextId++, x: wrapCoord(cx, W), y: wrapCoord(cy, H), kind: a.cargo.kind };
        state.shieldPickups.push(sp);
        state.events.push({ type: 'shieldDrop', id: sp.id, x: sp.x, y: sp.y, kind: sp.kind, stolen: true });
      } else {
        dropBuoy(state, cx, cy, a.cargo.kind, Math.max(a.cargo.timer, TUNING.alien.scavenge.dropMinTimer), true);
      }
    }
    dropBuoy(state, a.x + px * off, a.y + py * off, pickBuoyKind(state.rng), TUNING.buoy.lifetime, false);
  }

  function dropBuoy(state, x, y, kind, timer, stolen) {
    var b = { id: state.nextId++, x: wrapCoord(x, W), y: wrapCoord(y, H), timer: timer, kind: kind };
    state.buoys.push(b);
    state.events.push({ type: 'buoySpawn', id: b.id, x: b.x, y: b.y, kind: b.kind, stolen: stolen });
    return b;
  }

  // ── Buoys, shockwaves and the nuke ────────────────────────────────────────
  // A hit equivalent to one shot: chips a tough rock, otherwise destroys it
  // (scoring, streak and splitting exactly as a shot would).
  // Returns the fragments when the hit breaks the rock. A hit on a cloud
  // material (uranium) leaves a radioactive cloud at the point of impact.
  // noCloud: the hit leaves no cloud (Gravity Crush's shockwave).
  function hitRock(state, rock, heading, hx, hy, noCloud) {
    if (rock.dead) return [];
    var frags = [];
    if (rock.hp > 1) {
      rock.hp -= 1;
      state.events.push({ type: 'rockDamaged', id: rock.id, size: rock.size, material: rock.material,
        x: hx, y: hy, hp: rock.hp });
    } else {
      frags = destroyRock(state, rock, heading, true);
    }
    if (materialDef(rock.material).cloud && !noCloud) spawnCloud(state, hx, hy, [rock].concat(frags));
    return frags;
  }

  // ── Radioactive clouds ────────────────────────────────────────────────────
  function spawnCloud(state, x, y, spared) {
    var c = { id: state.nextId++, x: wrapCoord(x, W), y: wrapCoord(y, H), age: 0,
      life: TUNING.cloud.life, radius: TUNING.cloud.radius,
      touched: {},   // keys of everything it has touched ('r' + rock id, 'b' + buoy id, 'a' + alien id)
      ship: null };  // the ship it has hit (a respawned ship is a new one)
    for (var i = 0; i < spared.length; i++) c.touched['r' + spared[i].id] = true;
    state.clouds.push(c);
    state.events.push({ type: 'cloudSpawn', id: c.id, x: c.x, y: c.y, radius: c.radius, life: c.life });
    return c;
  }

  function cloudTouch(state, c, target, x, y, harmed) {
    state.events.push({ type: 'cloudTouch', id: c.id, target: target, x: x, y: y, harmed: harmed });
  }

  // Every object that touches a cloud takes one hit (once per cloud).
  function updateClouds(state, dt) {
    var cfg = TUNING, i, j, r2;
    for (i = 0; i < state.clouds.length; i++) {
      var c = state.clouds[i];
      c.age += dt;
      if (c.age >= c.life) continue;
      // Rocks (a uranium rock hit here adds a cloud, handled in this pass too).
      var n = state.rocks.length;
      for (j = 0; j < n; j++) {
        var rock = state.rocks[j];
        if (rock.dead || c.touched['r' + rock.id]) continue;
        r2 = c.radius + rock.radius * cfg.rocks.hitScale;
        if (wrappedDist2(c.x, c.y, rock.x, rock.y) > r2 * r2) continue;
        c.touched['r' + rock.id] = true;
        if (materialDef(rock.material).cloudProof) { cloudTouch(state, c, 'rock', rock.x, rock.y, false); continue; }
        var frags = hitRock(state, rock, Math.atan2(wrapDelta(rock.y - c.y, H), wrapDelta(rock.x - c.x, W)), rock.x, rock.y);
        // Its fragments start inside the cloud: spared, like the source rock's.
        for (var f = 0; f < frags.length; f++) c.touched['r' + frags[f].id] = true;
        cloudTouch(state, c, 'rock', rock.x, rock.y, true);
      }
      // Ship: the shield absorbs it; while invulnerable it waits.
      var s = state.ship;
      if (s.alive && c.ship !== s) {
        r2 = c.radius + cfg.ship.hitRadius;
        if (wrappedDist2(c.x, c.y, s.x, s.y) <= r2 * r2 && s.invulnerable <= 0) {
          c.ship = s;
          cloudTouch(state, c, 'ship', s.x, s.y, true);
          hurtShip(state, 'cloud');
        }
      }
      // Alien: counts as shot down.
      var a = state.alien;
      if (a && !c.touched['a' + a.id] && alienHits(state, c.x, c.y, c.radius)) {
        c.touched['a' + a.id] = true;
        cloudTouch(state, c, 'alien', a.x, a.y, true);
        destroyAlien(state, true);
      }
      // Buoys: set off, as by a shot.
      for (j = 0; j < state.buoys.length; j++) {
        var b = state.buoys[j];
        if (b.dead || c.touched['b' + b.id]) continue;
        r2 = c.radius + cfg.buoy.hitRadius;
        if (wrappedDist2(c.x, c.y, b.x, b.y) > r2 * r2) continue;
        c.touched['b' + b.id] = true;
        cloudTouch(state, c, 'buoy', b.x, b.y, true);
        detonateBuoy(state, b, 'cloud');
      }
    }
    state.clouds = state.clouds.filter(function (o) { return o.age < o.life; });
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
      minesInCircle(state, bl.x, bl.y, bl.radius, 'blast');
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
        powerOnPickup(state, 'buoy', b.x, b.y, b.timer);
        // Reached before its timer ran out: every buoy pickup scores.
        var pts = TUNING.pickupPoints.timed;
        state.score += pts;
        state.stats.buoys += 1;
        if (b.kind === 'missiles') {
          var mc = TUNING.missiles;
          if (s.missiles >= mc.perPickup) {
            state.events.push({ type: 'buoyPicked', kind: 'missiles', id: b.id, x: b.x, y: b.y, full: true, points: pts, missiles: s.missiles });
          } else {
            var refill = s.missiles > 0;
            s.missiles = mc.perPickup;
            state.events.push({ type: 'buoyPicked', kind: 'missiles', id: b.id, x: b.x, y: b.y, refill: refill, points: pts, missiles: s.missiles });
          }
        } else if (b.kind === 'deathray') {
          var dr = TUNING.deathRay;
          if (s.deathRays >= dr.max) {
            state.events.push({ type: 'buoyPicked', kind: 'deathray', id: b.id, x: b.x, y: b.y, full: true, points: pts, deathRays: s.deathRays });
          } else {
            s.deathRays = Math.min(dr.max, s.deathRays + dr.perPickup);
            state.events.push({ type: 'buoyPicked', kind: 'deathray', id: b.id, x: b.x, y: b.y, points: pts, deathRays: s.deathRays });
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
    if (state.phase !== 'playing' || state.nukes <= 0 || !state.ship.alive || phased(state)) return false;
    state.nukes -= 1;
    var s = state.ship;
    var targets = state.rocks.slice();
    state.events.push({ type: 'nuke', x: s.x, y: s.y, rocks: targets.length, nukes: state.nukes });
    // Every mine goes off harmlessly.
    for (var mi = 0; mi < state.mines.length; mi++) endMine(state, state.mines[mi], 'nuke');
    state.mines = state.mines.filter(function (o) { return !o.dead; });
    for (var i = 0; i < targets.length; i++) {
      var rock = targets[i];
      hitRock(state, rock, Math.atan2(wrapDelta(rock.y - s.y, H), wrapDelta(rock.x - s.x, W)), rock.x, rock.y);
    }
    state.rocks = state.rocks.filter(function (o) { return !o.dead; });
    return true;
  }

  // ── Death Ray ─────────────────────────────────────────────────────────────
  // Starts charging the ray. Returns false if it can't (none ready, the ship
  // is down, or a ray is already charging or firing).
  function fireDeathRay(state) {
    var s = state.ship;
    if (state.phase !== 'playing' || !s.alive || s.deathRays <= 0 || s.ray || phased(state)) return false;
    s.deathRays -= 1;
    s.ray = { phase: 'charge', t: 0, angle: s.angle, done: {} };
    state.events.push({ type: 'rayCharge', x: s.x, y: s.y, deathRays: s.deathRays });
    return true;
  }

  // The beam's centre line while it fires: from the nose to where it leaves
  // the arena. Null when the ray isn't firing.
  function rayGeometry(state) {
    var s = state.ship, ray = s.ray;
    if (!s.alive || !ray || ray.phase !== 'fire') return null;
    var dx = Math.cos(ray.angle), dy = Math.sin(ray.angle), dc = TUNING.deathRay;
    var x0 = s.x + dx * dc.noseOffset, y0 = s.y + dy * dc.noseOffset;
    // Distance to the arena's edge along the beam (it doesn't wrap).
    var tx = dx > 1e-9 ? (W - x0) / dx : dx < -1e-9 ? -x0 / dx : Infinity;
    var ty = dy > 1e-9 ? (H - y0) / dy : dy < -1e-9 ? -y0 / dy : Infinity;
    var len = Math.max(0, Math.min(tx, ty));
    return { x0: x0, y0: y0, x1: x0 + dx * len, y1: y0 + dy * len, dx: dx, dy: dy, len: len, angle: ray.angle };
  }

  // Does a circle at (x, y) of radius r touch the beam? Checks the copies of
  // a wrapped object across the edges too, as the beam only covers the
  // arena. Returns the point on the beam nearest the hit, or null.
  function rayTouches(g, x, y, r) {
    var reach = TUNING.deathRay.halfWidth + r;
    for (var ox = -1; ox <= 1; ox++) {
      for (var oy = -1; oy <= 1; oy++) {
        var px = x + ox * W, py = y + oy * H;
        var u = Math.max(0, Math.min(g.len, (px - g.x0) * g.dx + (py - g.y0) * g.dy));
        var cx = g.x0 + g.dx * u, cy = g.y0 + g.dy * u;
        if ((px - cx) * (px - cx) + (py - cy) * (py - cy) <= reach * reach) return { x: wrapCoord(cx, W), y: wrapCoord(cy, H) };
      }
    }
    return null;
  }

  // Everything made from here on (fragments, drops) is spared by this firing.
  function spareNew(ray, state, fromId) {
    for (var id = fromId; id < state.nextId; id++) ray.done[id] = true;
  }

  function updateDeathRay(state, dt) {
    var s = state.ship, ray = s.ray, dc = TUNING.deathRay;
    if (!ray) return;
    if (!s.alive) { s.ray = null; return; }
    ray.t += dt;
    if (ray.phase === 'charge') {
      ray.angle = s.angle;
      if (ray.t < dc.chargeTime) return;
      ray.phase = 'fire';
      ray.t = 0;
      ray.angle = s.angle;
      var g0 = rayGeometry(state);
      state.events.push({ type: 'rayFire', x: g0.x0, y: g0.y0, x1: g0.x1, y1: g0.y1, angle: ray.angle });
    }
    var g = rayGeometry(state), hit, i, from;
    // Rocks: two hits each; when the first breaks it, its fragments take the second.
    var rocks = state.rocks.slice();
    for (i = 0; i < rocks.length; i++) {
      var rock = rocks[i];
      if (rock.dead || ray.done[rock.id]) continue;
      hit = rayTouches(g, rock.x, rock.y, rock.radius * TUNING.rocks.hitScale);
      if (!hit) continue;
      ray.done[rock.id] = true;
      from = state.nextId;
      var targets = [rock];
      for (var k = 0; k < dc.rockHits; k++) {
        var next = [];
        for (var j = 0; j < targets.length; j++) {
          var tg = targets[j];
          var frags = hitRock(state, tg, g.angle, tg === rock ? hit.x : tg.x, tg === rock ? hit.y : tg.y);
          if (!tg.dead) next.push(tg); else next = next.concat(frags);
        }
        targets = next;
      }
      spareNew(ray, state, from);
      state.events.push({ type: 'rayHit', target: 'rock', x: hit.x, y: hit.y, material: rock.material });
    }
    // The alien (while on screen): shot down, its drops spared.
    var a = state.alien;
    if (a && alienOnScreen(a, a.hitRadius) && (hit = rayTouches(g, a.x, a.y, a.hitRadius))) {
      from = state.nextId;
      destroyAlien(state, true);
      spareNew(ray, state, from);
      state.events.push({ type: 'rayHit', target: 'alien', x: hit.x, y: hit.y });
    }
    // Buoys and pickups: vaporized (a buoy doesn't go off).
    var lists = [['buoy', state.buoys, TUNING.buoy.hitRadius], ['pickup', state.shieldPickups, TUNING.shield.radius]];
    for (var L = 0; L < lists.length; L++) {
      var list = lists[L][1];
      for (i = 0; i < list.length; i++) {
        var o = list[i];
        if (o.dead || ray.done[o.id]) continue;
        if (!(hit = rayTouches(g, o.x, o.y, lists[L][2]))) continue;
        o.dead = true;
        state.events.push({ type: 'rayHit', target: lists[L][0], kind: o.kind, x: o.x, y: o.y });
      }
    }
    // Alien bolts.
    for (i = 0; i < state.bolts.length; i++) {
      var bo = state.bolts[i];
      if (!bo.dead && (hit = rayTouches(g, bo.x, bo.y, TUNING.alien.bolt.radius))) endBolt(state, bo, 'ray');
    }
    // Mines.
    for (i = 0; i < state.mines.length; i++) {
      var mn = state.mines[i];
      if (!mn.dead && (hit = rayTouches(g, mn.x, mn.y, TUNING.alien.mines.hitRadius))) endMine(state, mn, 'ray');
    }
    if (ray.t >= dc.fireTime) {
      s.ray = null;
      state.events.push({ type: 'rayEnd' });
    }
  }

  // ── Homing missiles ───────────────────────────────────────────────────────
  // Launches one equipped missile: the first from the left side of the ship,
  // the second from the right. Returns false if none can be launched.
  function launchMissile(state) {
    var s = state.ship, mc = TUNING.missiles;
    if (state.phase !== 'playing' || !s.alive || s.missiles <= 0 || phased(state)) return false;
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

  // Target choice: an alien bolt in flight (the nearest), then the alien
  // while it is on screen, otherwise the largest rock, the closest one among
  // rocks of that size.
  var SIZE_RANK = { large: 3, medium: 2, small: 1 };
  var TARGET_RANK = { bolt: 3, alien: 2, rock: 1 };
  function pickMissileTarget(state, x, y) {
    var nb = null, nd = Infinity;
    for (var bi = 0; bi < state.bolts.length; bi++) {
      var bo = state.bolts[bi];
      if (bo.dead) continue;
      var bd = wrappedDist2(x, y, bo.x, bo.y);
      if (bd < nd) { nd = bd; nb = bo; }
    }
    if (nb) return { kind: 'bolt', id: nb.id };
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
    if (tgt.kind === 'bolt') {
      for (var bi = 0; bi < state.bolts.length; bi++) {
        var bo = state.bolts[bi];
        if (bo.id === tgt.id) return bo.dead ? null : { x: bo.x, y: bo.y, r: TUNING.alien.bolt.radius, bolt: bo };
      }
      return null;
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
    else if (hitKind === 'bolt') endBolt(state, rock, 'missile'); // rock holds the bolt here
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
      // Boost: re-check the target (bolt, then alien; lost targets are
      // replaced, and a higher-priority target takes over).
      var pos = missileTargetPos(state, m.target);
      var pref = pickMissileTarget(state, m.x, m.y);
      if (!pos || (pref && (!m.target || TARGET_RANK[pref.kind] > TARGET_RANK[m.target.kind]))) {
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
      } else if (pos && pos.bolt) {
        var rb = pos.r + mc.hitRadius;
        if (wrappedDist2(m.x, m.y, pos.x, pos.y) <= rb * rb) { explodeMissile(state, m, 'bolt', pos.bolt); continue; }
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
    if (a.held) return; // caught by Gravity Crush: holdCrush moves it
    if (a.behavior === 'stalk') { updateStalker(state, a, dt); return; }
    if (a.behavior === 'scavenge' && updateScavenger(state, a, dt)) return;
    if (a.behavior === 'sabotage') plantMines(state, a, dt);
    flyAlien(state, a, dt);
  }

  // The flyby: a weaving pass across the arena, gone once off the far side.
  function flyAlien(state, a, dt) {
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

  // ── Saboteur and its mines ───────────────────────────────────────────────
  function inDropArea(x, y) {
    var e = TUNING.alien.mines.edgeMargin;
    return x >= e && x <= W - e && y >= e && y <= H - e;
  }

  // Counts the Saboteur's travel inside the drop area and plants a mine
  // every 'spacing' units of it, until its mines are spent.
  function plantMines(state, a, dt) {
    var mc = TUNING.alien.mines;
    if (a.minesLeft <= 0 || !inDropArea(a.x, a.y)) return;
    a.travel += a.speed * dt;
    if (a.travel < a.nextDrop) return;
    a.nextDrop = a.travel + mc.spacing;
    a.minesLeft -= 1;
    plantMine(state, a.x, a.y, a.type, a.minesLeft === mc.perPass - 1);
  }

  // A new mine at x, y (also used by the lab). by: the alien type that
  // planted it; first: the first of its pass. Returns it.
  function plantMine(state, x, y, by, first) {
    var mc = TUNING.alien.mines;
    var m = { id: state.nextId++, x: wrapCoord(x, W), y: wrapCoord(y, H), vx: 0, vy: 0,
      mode: 'sleep',          // 'sleep' | 'wake' (blinking red) | 'pull' (flying at the ship)
      arm: mc.armTime,        // seconds before it can wake
      t: 0,                   // seconds in its current mode
      dead: false };
    state.mines.push(m);
    state.events.push({ type: 'minePlanted', id: m.id, x: m.x, y: m.y, alienType: by || null, first: !!first });
    // Too many: the oldest sleeping one fizzles out.
    var live = state.mines.filter(function (o) { return !o.dead; });
    if (live.length > mc.max) {
      for (var i = 0; i < live.length; i++) {
        if (live[i].mode === 'sleep' && live[i] !== m) { endMine(state, live[i], 'expired'); break; }
      }
    }
    return m;
  }

  // A mine is gone. reason: 'ship' (cost a life), 'shield' (took the
  // shield), 'grace' (went off on a ship in its respawn grace), 'halo',
  // 'shot', 'ray', 'nuke', 'blast' or 'expired' (fizzled out, too many).
  function endMine(state, m, reason) {
    if (m.dead) return;
    m.dead = true;
    state.events.push({ type: 'mineEnd', id: m.id, x: m.x, y: m.y, reason: reason });
  }

  function mineAwake(m) { return m.mode === 'wake' || m.mode === 'pull'; }

  // Moves the mines, wakes them, and keeps the shared beat: one 'mineBeep'
  // event per beat for all of them (loud and fast while any is awake).
  function updateMines(state, dt) {
    var mc = TUNING.alien.mines, s = state.ship;
    var before = state.mineClock;
    state.mineClock += dt;
    var asleep = false, awake = false;
    for (var i = 0; i < state.mines.length; i++) {
      var m = state.mines[i];
      if (m.dead) continue;
      m.t += dt;
      if (m.arm > 0) m.arm = Math.max(0, m.arm - dt);
      var dx = s.alive ? wrapDelta(s.x - m.x, W) : 0, dy = s.alive ? wrapDelta(s.y - m.y, H) : 0;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (m.mode === 'sleep') {
        if (s.alive && m.arm <= 0 && d <= mc.wakeRadius) {
          m.mode = 'wake'; m.t = 0;
          state.events.push({ type: 'mineWake', id: m.id, x: m.x, y: m.y });
        }
      } else if (m.mode === 'wake' && m.t >= mc.wakeTime) {
        m.mode = 'pull'; m.t = 0;
        state.events.push({ type: 'minePull', id: m.id, x: m.x, y: m.y });
      }
      if (m.mode === 'pull' && s.alive) {
        // The magnet: straight at the ship (over an edge if that's shorter).
        if (d > 0.01) {
          m.vx += dx / d * mc.pullAccel * dt;
          m.vy += dy / d * mc.pullAccel * dt;
        }
        var sp = Math.sqrt(m.vx * m.vx + m.vy * m.vy);
        if (sp > mc.pullSpeed) { m.vx *= mc.pullSpeed / sp; m.vy *= mc.pullSpeed / sp; }
      } else if (m.vx || m.vy) {
        // Nothing to pull towards: it coasts to a stop and falls asleep again.
        var k = Math.exp(-mc.coastDrag * dt);
        m.vx *= k; m.vy *= k;
        if (Math.sqrt(m.vx * m.vx + m.vy * m.vy) < mc.sleepSpeed) {
          m.vx = 0; m.vy = 0;
          if (mineAwake(m)) { m.mode = 'sleep'; m.t = 0; m.arm = mc.armTime; }
        }
      }
      if (mineAwake(m) && !s.alive && m.mode === 'wake') { m.mode = 'sleep'; m.t = 0; m.arm = mc.armTime; }
      m.x = wrapCoord(m.x + m.vx * dt, W);
      m.y = wrapCoord(m.y + m.vy * dt, H);
      if (mineAwake(m)) awake = true; else asleep = true;
    }
    // The beat: on the shared clock, so every mine blinks together.
    if (awake && Math.floor(state.mineClock / mc.alarmPeriod) > Math.floor(before / mc.alarmPeriod)) {
      state.events.push({ type: 'mineBeep', loud: true });
    } else if (!awake && asleep && Math.floor(state.mineClock / mc.beepPeriod) > Math.floor(before / mc.beepPeriod)) {
      state.events.push({ type: 'mineBeep', loud: false });
    }
  }

  // Is a mine's lamp lit now? Asleep: a short yellow flash on each beat.
  // Awake: red, on for half of each fast beat.
  function mineLit(state, m) {
    var mc = TUNING.alien.mines, c = state.mineClock;
    if (mineAwake(m)) return (c % mc.alarmPeriod) < mc.alarmPeriod / 2;
    return (c % mc.beepPeriod) < mc.blink;
  }

  // Halo diamonds stop mines: each diamond that touches one is used up and
  // destroys it.
  function haloBlocksMines(state) {
    var s = state.ship, hc = TUNING.halo, mc = TUNING.alien.mines;
    var pos = haloPositions(s);
    for (var i = 0; i < pos.length; i++) {
      var d = pos[i];
      for (var j = 0; j < state.mines.length; j++) {
        var m = state.mines[j];
        if (m.dead) continue;
        var rr = hc.hitRadius + mc.hitRadius;
        if (wrappedDist2(d.x, d.y, m.x, m.y) > rr * rr) continue;
        s.halo.slots[d.slot] = false;
        var left = s.halo.slots.filter(Boolean).length;
        state.events.push({ type: 'haloHit', x: d.x, y: d.y, rockId: null, mine: true, left: left });
        endMine(state, m, 'halo');
        break;
      }
    }
    if (s.halo && !s.halo.slots.some(Boolean)) {
      s.halo = null;
      state.events.push({ type: 'haloLost', reason: 'spent' });
    }
  }

  // A mine touching the ship goes off: the shield takes it, or the ship is
  // lost (unless it's in its respawn grace).
  function minesHitShip(state) {
    var s = state.ship, mc = TUNING.alien.mines;
    var rr = TUNING.ship.hitRadius + mc.hitRadius;
    for (var i = 0; i < state.mines.length; i++) {
      var m = state.mines[i];
      if (m.dead || wrappedDist2(s.x, s.y, m.x, m.y) > rr * rr) continue;
      if (s.invulnerable > 0) { endMine(state, m, 'grace'); continue; }
      var died = hurtShip(state, 'mine');
      endMine(state, m, died ? 'ship' : 'shield');
      if (died) return;
    }
  }

  // Mines caught in a circle (buoy blasts) go off harmlessly.
  function minesInCircle(state, x, y, r, reason) {
    var mc = TUNING.alien.mines;
    for (var i = 0; i < state.mines.length; i++) {
      var m = state.mines[i];
      if (m.dead) continue;
      var rr = r + mc.hitRadius;
      if (wrappedDist2(x, y, m.x, m.y) <= rr * rr) endMine(state, m, reason);
    }
  }

  // ── Scavenger ────────────────────────────────────────────────────────────
  // Aliens don't wrap, so it works in plain arena coordinates.
  function steerAlien(a, dvx, dvy, accel, dt) {
    var ex = dvx - a.vx, ey = dvy - a.vy, e = Math.sqrt(ex * ex + ey * ey), m = accel * dt;
    if (e > m) { ex *= m / e; ey *= m / e; }
    a.vx += ex; a.vy += ey;
  }

  // Can Scavenger a still reach this loot and beam it in, both before a
  // buoy's timer runs out and before its own time in the arena is up?
  function canReach(a, item) {
    var sc = TUNING.alien.scavenge;
    var d = Math.sqrt((item.x - a.x) * (item.x - a.x) + (item.y - a.y) * (item.y - a.y)) + (a.entered ? 0 : a.radius * 2);
    var need = Math.max(0, d - sc.beamRange) / sc.speed + sc.beamTime;
    return need < lootTimer(item) && need < a.maxLifetime - a.age;
  }

  // The loot to go for: the closest it can reach in time, skipping any it
  // has given up on. Null when there is none.
  function scavengeTarget(state, a) {
    var best = null, bd = Infinity, loot = lootList(state);
    for (var i = 0; i < loot.length; i++) {
      var b = loot[i];
      if (a.skip[b.id] || !canReach(a, b)) continue;
      var d = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  // Gives up: heads straight out over the nearest edge.
  function scavengerLeave(state, a) {
    if (a.mode === 'leave') return;
    a.mode = 'leave';
    state.events.push({ type: 'alienLeaving', alienType: a.type, x: a.x, y: a.y });
  }

  // What a Scavenger steals: buoys (timed) and the shield and halo pickups
  // that large diamonds drop (no timer). Ids are unique across both lists.
  function lootList(state) {
    var out = [], i;
    for (i = 0; i < state.buoys.length; i++) if (!state.buoys[i].dead) out.push(state.buoys[i]);
    for (i = 0; i < state.shieldPickups.length; i++) if (!state.shieldPickups[i].dead) out.push(state.shieldPickups[i]);
    return out;
  }
  function lootTimer(item) { return item.timer != null ? item.timer : Infinity; }
  function isPickup(state, item) { return state.shieldPickups.indexOf(item) >= 0; }

  function lootById(state, id) {
    var loot = lootList(state);
    for (var i = 0; i < loot.length; i++) if (loot[i].id === id) return loot[i];
    return null;
  }

  // Returns false when it has nothing to steal and never had: it then flies by.
  function updateScavenger(state, a, dt) {
    var sc = TUNING.alien.scavenge;
    if (a.cargo) a.load = Math.min(1, a.load + dt / sc.loadTime);
    a.skip = a.skip || {};
    var tgt = null;
    if (!a.cargo) {
      tgt = a.beamId != null ? lootById(state, a.beamId) : null;
      if (!tgt && a.beamId != null) {
        // What it was pulling is gone (picked up, shot, blown or timed out).
        state.events.push({ type: 'tractorLost', alienType: a.type, x: a.x, y: a.y });
        a.skip[a.beamId] = true;
        a.beamId = null;
      }
      // Keep the loot it chose while it can still get there in time; once it
      // can't, or the loot is gone, it gives up on it for good.
      if (!tgt && a.targetId != null) {
        var cur = lootById(state, a.targetId);
        if (cur && canReach(a, cur)) tgt = cur;
        else a.skip[a.targetId] = true;
      }
      // Then the next it can reach, if there is one (even while leaving).
      if (!tgt) tgt = scavengeTarget(state, a);
      if (tgt) {
        if (a.mode === 'leave') a.mode = 'seek';
        a.hunted = true;
      }
      a.targetId = tgt ? tgt.id : null;
      if (!tgt && !a.hunted) {
        // Never had anything to go for: a plain flyby from its heading.
        if (a.mode !== 'flyby') {
          a.mode = 'flyby';
          a.course = a.heading;
          a.phase = -a.weaveFrequency * a.age;
        }
        return false;
      }
      if (!tgt) scavengerLeave(state, a);
    }
    a.age += dt;
    if (a.cargo) {
      // Run straight away from the ship (or keep going if there is none).
      var s = state.ship, fx, fy;
      if (s.alive) { fx = a.x - s.x; fy = a.y - s.y; } else { fx = a.vx; fy = a.vy; }
      var fl = Math.sqrt(fx * fx + fy * fy);
      if (fl < 1e-6) { fx = Math.cos(a.heading); fy = Math.sin(a.heading); fl = 1; }
      steerAlien(a, fx / fl * sc.fleeSpeed, fy / fl * sc.fleeSpeed, sc.accel, dt);
    } else if (!tgt) {
      // Gave up with nothing left in reach: out over the nearest edge.
      var ex = Math.min(a.x, W - a.x), ey = Math.min(a.y, H - a.y);
      if (ex < ey) steerAlien(a, (a.x < W / 2 ? -1 : 1) * sc.fleeSpeed, 0, sc.accel, dt);
      else steerAlien(a, 0, (a.y < H / 2 ? -1 : 1) * sc.fleeSpeed, sc.accel, dt);
    } else {
      // Plain deltas while flying to it (aliens don't wrap); wrapped ones
      // once beamed, as the loot may be dragged across an edge.
      var held = a.beamId === tgt.id;
      var dx = held ? wrapDelta(tgt.x - a.x, W) : tgt.x - a.x, dy = held ? wrapDelta(tgt.y - a.y, H) : tgt.y - a.y;
      var d = Math.sqrt(dx * dx + dy * dy) || 1;
      if (held || d <= sc.beamRange) {
        if (a.beamId !== tgt.id) {
          a.beamId = tgt.id;
          state.events.push({ type: 'tractorBeam', alienType: a.type, x: a.x, y: a.y, buoyId: tgt.id, kind: tgt.kind,
            source: isPickup(state, tgt) ? 'pickup' : 'buoy' });
        }
        a.mode = 'beam';
        steerAlien(a, 0, 0, sc.accel, dt); // hover while it pulls
        var pull = Math.min(d, sc.pullSpeed * dt);
        tgt.x = wrapCoord(tgt.x - dx / d * pull, W); tgt.y = wrapCoord(tgt.y - dy / d * pull, H);
        if (d - pull <= sc.captureRadius) {
          var src = isPickup(state, tgt) ? 'pickup' : 'buoy';
          tgt.dead = true;
          a.cargo = { source: src, kind: tgt.kind, timer: tgt.timer };
          a.beamId = null;
          a.targetId = null;
          a.mode = 'flee';
          state.events.push({ type: 'buoyStolen', alienType: a.type, id: tgt.id, kind: tgt.kind, source: src, x: tgt.x, y: tgt.y });
        }
      } else {
        a.mode = 'seek';
        steerAlien(a, dx / d * sc.speed, dy / d * sc.speed, sc.accel, dt);
      }
    }
    a.x += a.vx * dt;
    a.y += a.vy * dt;
    if (a.vx * a.vx + a.vy * a.vy > 25) a.heading = Math.atan2(a.vy, a.vx);
    if (alienOnScreen(a, -a.radius)) a.entered = true;
    // Leaving counts once fully off-screen, even if it never got all the way in.
    var gone = (a.entered || a.mode === 'leave') && !alienOnScreen(a, a.radius + 4);
    if (gone || a.age > a.maxLifetime) {
      state.events.push({ type: 'alienLeft', alienType: a.type, cargo: a.cargo ? a.cargo.kind : null });
      state.alien = null;
      scheduleAlien(state);
    }
    return true;
  }

  // ── Stalker (the Hunter) ─────────────────────────────────────────────────
  // Geometry is worked out in the alien's frame: other objects are placed at
  // their nearest wrapped copy, so it hunts across the arena's edges too.
  function nearTo(a, x, y) {
    return { x: a.x + wrapDelta(x - a.x, W), y: a.y + wrapDelta(y - a.y, H) };
  }

  // True when a rock lies across the segment from p to q.
  function rockBetween(state, a, p, q) {
    var dx = q.x - p.x, dy = q.y - p.y, L2 = dx * dx + dy * dy || 1;
    for (var i = 0; i < state.rocks.length; i++) {
      var rock = state.rocks[i];
      if (rock.dead) continue;
      var c = nearTo(a, rock.x, rock.y), rr = rock.radius * TUNING.rocks.hitScale;
      var u = Math.max(0, Math.min(1, ((c.x - p.x) * dx + (c.y - p.y) * dy) / L2));
      var ex = p.x + dx * u - c.x, ey = p.y + dy * u - c.y;
      if (ex * ex + ey * ey < rr * rr) return true;
    }
    return false;
  }

  // Can the ship, at S facing f, see point p? Inside its nose cone with no
  // rock in between.
  function shipSees(state, a, S, f, p) {
    var vx = p.x - S.x, vy = p.y - S.y, n = Math.sqrt(vx * vx + vy * vy);
    if (n < 1) return true;
    var cos = (vx * f.x + vy * f.y) / n;
    if (cos < Math.cos(TUNING.alien.stalk.sightCone)) return false;
    return !rockBetween(state, a, S, p);
  }

  // Hiding places: just behind each medium or large rock, as seen from the ship.
  function coverPoints(state, a, S) {
    var sc = TUNING.alien.stalk, out = [];
    for (var i = 0; i < state.rocks.length; i++) {
      var rock = state.rocks[i];
      if (rock.dead || rock.size === 'small') continue;
      var c = nearTo(a, rock.x, rock.y), dx = c.x - S.x, dy = c.y - S.y, n = Math.sqrt(dx * dx + dy * dy);
      if (n < 1) continue;
      var off = rock.radius * TUNING.rocks.hitScale + a.radius + sc.coverGap;
      var p = { x: c.x + dx / n * off, y: c.y + dy / n * off };
      if (rockBetween(state, a, S, p)) out.push(p);
    }
    return out;
  }

  // How much of the straight path from p to q the ship can see.
  function exposure(state, a, S, f, p, q) {
    var n = 0;
    for (var k = 1; k <= 4; k++) {
      var u = k / 4;
      if (shipSees(state, a, S, f, { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u })) n++;
    }
    return n;
  }

  function dist(p, q) { var dx = q.x - p.x, dy = q.y - p.y; return Math.sqrt(dx * dx + dy * dy); }

  function chooseWaypoint(state, a, S, f) {
    var sc = TUNING.alien.stalk, A = { x: a.x, y: a.y };
    var range = sc.fireRange, covers = coverPoints(state, a, S), best = null, bestScore = Infinity, i, sc2;
    if (a.mode === 'evade') {
      for (i = 0; i < covers.length; i++) {
        sc2 = dist(A, covers[i]);
        if (sc2 < bestScore) { bestScore = sc2; best = covers[i]; }
      }
      if (best) return best;
      // No cover: break sideways out of the nose cone, and away. Over an
      // edge if need be: it wraps like the ship, so it can't be cornered.
      var vx = A.x - S.x, vy = A.y - S.y, n = Math.sqrt(vx * vx + vy * vy) || 1;
      var side = (f.x * vy - f.y * vx) >= 0 ? 1 : -1;
      return { x: A.x - f.y * side * 140 + vx / n * 60, y: A.y + f.x * side * 140 + vy / n * 60 };
    }
    if (!a.entered) {
      // Coming in: it doesn't wrap yet, so aim at the ambush point behind
      // the ship itself (not a wrapped copy), kept inside the arena.
      var m = a.radius + 6, s = state.ship;
      return { x: Math.max(m, Math.min(W - m, s.x - f.x * sc.ambushDistance)),
               y: Math.max(m, Math.min(H - m, s.y - f.y * sc.ambushDistance)) };
    }
    // Sneak: head for the ambush point behind the ship's tail, by way of a
    // rock when the direct route would be seen.
    var B = { x: S.x - f.x * sc.ambushDistance, y: S.y - f.y * sc.ambushDistance };
    best = B;
    bestScore = dist(A, B) + 140 * exposure(state, a, S, f, A, B);
    var here = dist(A, S);
    for (i = 0; i < covers.length; i++) {
      var c = covers[i], cs = dist(c, S);
      if (cs > here - 20 || cs < sc.keepAway) continue; // only cover that gets it closer
      sc2 = dist(A, c) + 0.8 * dist(c, B) + 140 * exposure(state, a, S, f, A, c);
      if (sc2 < bestScore) { bestScore = sc2; best = c; }
    }
    return best;
  }

  function stalkerLeave(state, a) {
    if (a.mode === 'leave') return;
    a.mode = 'leave';
    a.charge = 0;
    state.events.push({ type: 'alienLeaving', alienType: a.type, x: a.x, y: a.y });
  }

  // Aims a bolt from o at where the ship will be if it does nothing more:
  // its drift, slowed by drag. The first time the bolt can reach that point.
  function leadPoint(o, S, s) {
    var bc = TUNING.alien.bolt, k = TUNING.ship.drag;
    function at(t) { var g = (1 - Math.exp(-k * t)) / k; return { x: S.x + s.vx * g, y: S.y + s.vy * g }; }
    for (var t = 0; t <= bc.life; t += 0.01) {
      var p = at(t);
      if (dist(o, p) <= bc.speed * t) return p;
    }
    return at(dist(o, S) / bc.speed);
  }

  function fireBolt(state, a, S) {
    var bc = TUNING.alien.bolt, s = state.ship;
    var o = { x: a.x + Math.cos(a.heading) * a.radius * 0.9, y: a.y + Math.sin(a.heading) * a.radius * 0.9 };
    var p = leadPoint(o, S, s), dx = p.x - o.x, dy = p.y - o.y, n = Math.sqrt(dx * dx + dy * dy) || 1;
    var b = { id: state.nextId++, owner: a.id, x: wrapCoord(o.x, W), y: wrapCoord(o.y, H),
      vx: dx / n * bc.speed, vy: dy / n * bc.speed, life: bc.life, dead: false };
    a.heading = Math.atan2(dy, dx);
    state.bolts.push(b);
    a.shotsFired += 1;
    a.boltsOut += 1;
    a.cooldown = TUNING.alien.stalk.cooldown;
    state.events.push({ type: 'boltFired', id: b.id, x: b.x, y: b.y, vx: b.vx, vy: b.vy, alienType: a.type });
  }

  // A bolt is gone. reason: 'ship' (cost a life), 'shield', 'halo',
  // 'missile', 'rock' or 'expired'. Its stalker leaves after a kill, or once every
  // shot is spent and resolved.
  function endBolt(state, b, reason) {
    if (b.dead) return;
    b.dead = true;
    state.events.push({ type: 'boltEnd', id: b.id, x: b.x, y: b.y, reason: reason });
    var a = state.alien;
    if (!a || a.id !== b.owner) return;
    a.boltsOut = Math.max(0, a.boltsOut - 1);
    if (reason === 'ship') stalkerLeave(state, a);
    else if (a.shotsFired >= TUNING.alien.stalk.shots && a.boltsOut === 0) stalkerLeave(state, a);
  }

  function updateBolts(state, dt) {
    var br = TUNING.alien.bolt.radius;
    for (var i = 0; i < state.bolts.length; i++) {
      var b = state.bolts[i];
      if (b.dead) continue;
      b.x = wrapCoord(b.x + b.vx * dt, W);
      b.y = wrapCoord(b.y + b.vy * dt, H);
      b.life -= dt;
      if (b.life <= 0) { endBolt(state, b, 'expired'); continue; }
      for (var j = 0; j < state.rocks.length; j++) {
        var rock = state.rocks[j];
        if (rock.dead) continue;
        var rr = rock.radius * TUNING.rocks.hitScale + br;
        if (wrappedDist2(b.x, b.y, rock.x, rock.y) <= rr * rr) { endBolt(state, b, 'rock'); break; }
      }
    }
  }

  function cullBolts(state) {
    state.bolts = state.bolts.filter(function (o) { return !o.dead; });
  }

  function updateStalker(state, a, dt) {
    var sc = TUNING.alien.stalk, s = state.ship;
    a.age += dt;
    if (alienOnScreen(a, -a.radius)) a.entered = true;
    if (!s.alive || a.age > a.maxLifetime) stalkerLeave(state, a);

    var S = nearTo(a, s.x, s.y), f = { x: Math.cos(s.angle), y: Math.sin(s.angle) };
    var A = { x: a.x, y: a.y }, toShip = dist(A, S), range = sc.fireRange;
    var want, speed;

    if (a.mode === 'leave') {
      // Out by the nearest edge.
      var dl = a.x, dr = W - a.x, du = a.y, dd = H - a.y, mn = Math.min(dl, dr, du, dd), out = a.radius + 40;
      want = mn === dl ? { x: -out, y: a.y } : mn === dr ? { x: W + out, y: a.y }
        : mn === du ? { x: a.x, y: -out } : { x: a.x, y: H + out };
      speed = sc.leaveSpeed * a.speedMul;
    } else {
      // Looked at with nothing in between: run for cover until hidden a while.
      var seen = a.entered && shipSees(state, a, S, f, A);
      if (seen && a.mode !== 'evade') { a.mode = 'evade'; a.hidden = 0; a.think = 0; a.charge = 0; }
      else if (a.mode === 'evade') {
        a.hidden = seen ? 0 : a.hidden + dt;
        if (a.hidden >= sc.hideTime) { a.mode = 'stalk'; a.think = 0; }
      }
      a.think -= dt;
      if (a.think <= 0 || !a.wp) { a.wp = chooseWaypoint(state, a, S, f); a.think = sc.rethink; }
      want = a.wp;
      speed = (a.mode === 'evade' ? sc.evadeSpeed : sc.speed) * a.speedMul;

      // Fire: in range, unseen, guns cool, no bolt of its own still flying,
      // and no rock between it and where the ship is drifting.
      a.cooldown = Math.max(0, a.cooldown - dt);
      if (a.charge > 0) {
        a.charge -= dt;
        if (a.charge <= 0) { a.charge = 0; if (s.alive) fireBolt(state, a, S); }
      } else if (a.mode === 'stalk' && a.entered && s.alive && toShip <= range && a.cooldown <= 0 &&
                 a.boltsOut === 0 && a.shotsFired < sc.shots &&
                 !rockBetween(state, a, A, S) && !rockBetween(state, a, A, leadPoint(A, S, s))) {
        a.charge = a.chargeTotal = sc.chargeTime;
        state.events.push({ type: 'alienCharge', alienType: a.type, x: a.x, y: a.y });
      }
    }

    // Steering towards the waypoint, easing in near it. Once in, it wraps
    // like the ship, so the way there may be over an edge.
    var wraps = a.entered && a.mode !== 'leave';
    var dx = wraps ? wrapDelta(want.x - a.x, W) : want.x - a.x, dy = wraps ? wrapDelta(want.y - a.y, H) : want.y - a.y;
    var n = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / n, uy = dy / n;
    if (a.mode === 'stalk') {
      var w = sc.weave * Math.sin(sc.weaveFrequency * a.age), cw = Math.cos(w), sw = Math.sin(w);
      var rx = ux * cw - uy * sw; uy = ux * sw + uy * cw; ux = rx;
    }
    var sp = a.mode === 'leave' ? speed : speed * Math.min(1, n / 40);
    var dvx = ux * sp, dvy = uy * sp;
    if (a.mode !== 'leave' && toShip < sc.keepAway && toShip > 0.01) {
      // Too close: back off.
      dvx += (A.x - S.x) / toShip * speed;
      dvy += (A.y - S.y) / toShip * speed;
    }
    var ax = dvx - a.vx, ay = dvy - a.vy, am = Math.sqrt(ax * ax + ay * ay), lim = sc.accel * dt;
    if (am > lim) { ax *= lim / am; ay *= lim / am; }
    a.vx += ax; a.vy += ay;
    a.x += a.vx * dt;
    a.y += a.vy * dt;
    if (wraps) {
      // Waypoints are in the frame it was in when they were chosen: move them
      // with it when it crosses an edge.
      var wx = wrapCoord(a.x, W), wy = wrapCoord(a.y, H);
      if (a.wp) { a.wp = { x: a.wp.x + wx - a.x, y: a.wp.y + wy - a.y }; }
      a.x = wx; a.y = wy;
    }

    // Facing: at the ship while hunting near it or charging, else where it flies.
    var face = (a.mode === 'stalk' && toShip < range + 120) || a.charge > 0
      ? Math.atan2(S.y - a.y, S.x - a.x) : Math.atan2(a.vy, a.vx);
    var diff = Math.atan2(Math.sin(face - a.heading), Math.cos(face - a.heading)), tr = 7 * dt;
    a.heading += Math.max(-tr, Math.min(tr, diff));

    if (a.mode === 'leave' && !alienOnScreen(a, a.radius + 4)) {
      state.events.push({ type: 'alienLeft', alienType: a.type });
      state.alien = null;
      scheduleAlien(state);
    }
  }

  // Halo diamonds stop bolts: each diamond that touches one is used up.
  function haloBlocksBolts(state) {
    var s = state.ship, hc = TUNING.halo, bc = TUNING.alien.bolt;
    var pos = haloPositions(s);
    for (var i = 0; i < pos.length; i++) {
      var d = pos[i];
      for (var j = 0; j < state.bolts.length; j++) {
        var b = state.bolts[j];
        if (b.dead) continue;
        var rr = hc.hitRadius + bc.radius;
        if (wrappedDist2(d.x, d.y, b.x, b.y) > rr * rr) continue;
        s.halo.slots[d.slot] = false;
        var left = s.halo.slots.filter(Boolean).length;
        state.events.push({ type: 'haloHit', x: d.x, y: d.y, rockId: null, bolt: true, left: left });
        endBolt(state, b, 'halo');
        break;
      }
    }
    if (s.halo && !s.halo.slots.some(Boolean)) {
      s.halo = null;
      state.events.push({ type: 'haloLost', reason: 'spent' });
    }
  }

  // Collisions only count while part of the alien is inside the arena.
  function alienHits(state, x, y, r) {
    var a = state.alien;
    if (!a || !alienOnScreen(a, a.hitRadius)) return false;
    var rr = a.hitRadius + r;
    return wrappedDist2(x, y, a.x, a.y) <= rr * rr;
  }

  // ── Crystal outline and ricochets ─────────────────────────────────────────
  // The outline of a diamond rock in its own frame (before rotation). The
  // renderer draws this same polygon, so a shot glances off the face you see.
  var CRYSTAL_SPEC = {
    // n vertices, radius jitter range, x/y stretch, notch depth
    large:  { n: 11, min: 0.8, max: 1.0, sx: 1.0, sy: 1.0, notch: 0.62 },
    medium: { n: 7,  min: 0.72, max: 1.0, sx: 1.18, sy: 0.88, notch: 0 },
    small:  { n: 5,  min: 0.65, max: 1.0, sx: 1.4, sy: 0.68, notch: 0 }
  };
  // rng is advanced exactly as the renderer expects (it keeps drawing its
  // facets and seams from the same generator afterwards).
  function crystalOutline(size, rng, radius) {
    var spec = CRYSTAL_SPEC[size], pts = [];
    var notchAt = spec.notch ? Math.floor(rng() * spec.n) : -1;
    for (var i = 0; i < spec.n; i++) {
      var a = (i / spec.n) * Math.PI * 2 + (rng() - 0.5) * (Math.PI * 2 / spec.n) * 0.5;
      var f = i === notchAt ? spec.notch : spec.min + (spec.max - spec.min) * rng();
      pts.push([Math.cos(a) * radius * f * spec.sx, Math.sin(a) * radius * f * spec.sy]);
    }
    return pts;
  }

  function rockOutline(rock) {
    if (!rock.outline) rock.outline = crystalOutline(rock.size, mulberry32(rock.seed), rock.radius);
    return rock.outline;
  }

  // Sends a shot that has just hit a ricochet rock off the struck face: the
  // shot's path this step is traced (relative to the rock) to where it first
  // crosses the outline; the velocity is mirrored in that face, and the shot
  // keeps its speed and remaining life, so it flies on for exactly the rest
  // of its range. Returns false when it could not glance off.
  function ricochetShot(state, shot, rock, dt) {
    var pts = rockOutline(rock);
    var cr = Math.cos(rock.rot), sr = Math.sin(rock.rot);
    function toLocal(x, y) { return [x * cr + y * sr, -x * sr + y * cr]; }
    var rvx = shot.vx - rock.vx, rvy = shot.vy - rock.vy;
    var rel = toLocal(wrapDelta(shot.x - rock.x, W), wrapDelta(shot.y - rock.y, H));
    var d = toLocal(rvx, rvy);
    var travel = Math.hypot(d[0], d[1]) * dt;
    if (travel <= 0) return false;
    d = [d[0] / (travel / dt), d[1] / (travel / dt)];
    var o = [rel[0] - d[0] * travel, rel[1] - d[1] * travel]; // where it was a step ago
    var best = null, bestS = Infinity, i, p0, p1, nx, ny, len;
    for (i = 0; i < pts.length; i++) {
      p0 = pts[i]; p1 = pts[(i + 1) % pts.length];
      var ex = p1[0] - p0[0], ey = p1[1] - p0[1];
      len = Math.hypot(ex, ey) || 1;
      // Outward normal (vertices run with increasing angle).
      nx = ey / len; ny = -ex / len;
      var dn = d[0] * nx + d[1] * ny;
      if (dn >= 0) continue; // face turned away from the shot
      var den = d[0] * ey - d[1] * ex;
      if (Math.abs(den) < 1e-9) continue;
      var qx = p0[0] - o[0], qy = p0[1] - o[1];
      var sAlong = (qx * ey - qy * ex) / den;       // distance along the path
      var u = (qx * d[1] - qy * d[0]) / den;         // position along the edge
      if (sAlong < -travel || u < 0 || u > 1) continue;
      if (sAlong < bestS) { bestS = sAlong; best = { nx: nx, ny: ny, cx: o[0] + d[0] * sAlong, cy: o[1] + d[1] * sAlong }; }
    }
    if (!best) {
      // The collision circle caught a shot whose path misses the outline:
      // use the face nearest the shot.
      var bestD = Infinity;
      for (i = 0; i < pts.length; i++) {
        p0 = pts[i]; p1 = pts[(i + 1) % pts.length];
        var fx = p1[0] - p0[0], fy = p1[1] - p0[1];
        var l2 = fx * fx + fy * fy || 1;
        var t = Math.max(0, Math.min(1, ((rel[0] - p0[0]) * fx + (rel[1] - p0[1]) * fy) / l2));
        var px = p0[0] + fx * t, py = p0[1] + fy * t;
        var dd = (rel[0] - px) * (rel[0] - px) + (rel[1] - py) * (rel[1] - py);
        len = Math.sqrt(l2);
        if (dd < bestD && d[0] * (fy / len) + d[1] * (-fx / len) < 0) {
          bestD = dd; best = { nx: fy / len, ny: -fx / len, cx: px, cy: py }; bestS = travel;
        }
      }
      if (!best) return false;
    }
    // Back to world space; mirror the shot's velocity in the face.
    var wnx = best.nx * cr - best.ny * sr, wny = best.nx * sr + best.ny * cr;
    var vn = shot.vx * wnx + shot.vy * wny;
    if (vn >= 0) return false;
    shot.vx -= 2 * vn * wnx;
    shot.vy -= 2 * vn * wny;
    // From the contact point, the part of this step's travel left after it.
    var left = Math.max(0, Math.min(1, 1 - bestS / travel));
    var wcx = best.cx * cr - best.cy * sr, wcy = best.cx * sr + best.cy * cr;
    shot.x = wrapCoord(rock.x + wcx + wnx * 0.5 + shot.vx * dt * left, W);
    shot.y = wrapCoord(rock.y + wcy + wny * 0.5 + shot.vy * dt * left, H);
    shot.ricochets = (shot.ricochets || 0) + 1;
    return true;
  }

  // Forgets rocks the shot has moved clear of.
  function clearPassing(state, shot) {
    var keep = [];
    for (var i = 0; i < shot.passing.length; i++) {
      var r = rockById(state, shot.passing[i]);
      if (!r || r.dead) continue;
      var rr = r.radius * TUNING.rocks.hitScale + TUNING.shots.radius + 2;
      if (wrappedDist2(shot.x, shot.y, r.x, r.y) <= rr * rr) keep.push(r.id);
    }
    shot.passing = keep.length ? keep : null;
  }

  function rockById(state, id) {
    for (var i = 0; i < state.rocks.length; i++) if (state.rocks[i].id === id) return state.rocks[i];
    return null;
  }

  // ── Proximity alert ──────────────────────────────────────────────────────
  // Read-only: the threat level round the ship. level -1 with no ship,
  // 0 green (clear), 1 yellow, 2 red, 3 collision (an object touching, or on
  // a course that hits the hull within collisionTime at the current
  // velocities). Also the nearest gap, the soonest time to contact, and what.
  function proximity(state) {
    var s = state.ship, pc = TUNING.proximity;
    var out = { level: -1, gap: Infinity, ttc: Infinity, kind: null };
    if (!s.alive) return out;
    out.level = 0;
    if (phased(state)) return out; // in another dimension: nothing can touch it
    var ws = worldScale(state); // Chrono Drive slows everything but the ship
    function check(kind, x, y, vx, vy, r) {
      vx *= ws; vy *= ws;
      var dx = wrapDelta(x - s.x, W), dy = wrapDelta(y - s.y, H);
      var R = r + TUNING.ship.hitRadius;
      var dist = Math.sqrt(dx * dx + dy * dy), gap = dist - R;
      if (gap < out.gap) { out.gap = gap; out.kind = kind; }
      // Time until |d + v t| = R, if the paths meet at all.
      var ux = vx - s.vx, uy = vy - s.vy, a = ux * ux + uy * uy, ttc = Infinity;
      if (gap <= 0) ttc = 0;
      else if (a > 1e-9) {
        var b = dx * ux + dy * uy;
        if (b < 0) {
          var disc = b * b - a * (dx * dx + dy * dy - R * R);
          if (disc >= 0) ttc = (-b - Math.sqrt(disc)) / a;
        }
      }
      if (ttc < out.ttc) out.ttc = ttc;
    }
    var i;
    for (i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (!r.dead && !r.held) check('rock', r.x, r.y, r.vx, r.vy, r.radius * TUNING.rocks.hitScale);
    }
    var al = state.alien;
    if (al && !al.held && alienOnScreen(al, al.hitRadius)) check('alien', al.x, al.y, al.vx, al.vy, al.hitRadius);
    for (i = 0; i < state.bolts.length; i++) {
      var bo = state.bolts[i];
      if (!bo.dead) check('bolt', bo.x, bo.y, bo.vx, bo.vy, TUNING.alien.bolt.radius);
    }
    for (i = 0; i < state.clouds.length; i++) {
      var c = state.clouds[i];
      check('cloud', c.x, c.y, 0, 0, c.radius);
    }
    for (i = 0; i < state.mines.length; i++) {
      var mn = state.mines[i];
      if (!mn.dead) check('mine', mn.x, mn.y, mn.vx, mn.vy, TUNING.alien.mines.hitRadius);
    }
    out.level = out.ttc <= pc.collisionTime ? 3 : out.gap < pc.redGap ? 2 : out.gap < pc.yellowGap ? 1 : 0;
    return out;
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
      ricochets: 0,
      // Rocks it has just glanced off (and their fragments): skipped until
      // the shot is clear of them, so one impact counts once.
      passing: null,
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
      state.stats[rock.material === 'diamond' ? 'diamonds' : 'rocks'][rock.size] += 1;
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
    if (awardPoints) powerOnKill(state, rock);
    if (awardPoints) dropShard(state, rock);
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
      powerOnAbsorb(state);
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
        state.killSource = 'halo';
        hitRock(state, rock, d.angle, d.x, d.y);
        state.killSource = null;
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
      powerOnPickup(state, p.kind === 'halo' ? 'halo' : 'shield', p.x, p.y);
      // No timer on these: every pickup scores the untimed award.
      var pts = TUNING.pickupPoints.untimed;
      state.score += pts;
      state.stats.pickups += 1;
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
        state.stats.bonuses += 1;
        state.events.push({ type: 'repairBonus', x: x, y: y, points: rc.capBonus });
      }
    }
  }

  function killShip(state) {
    var s = state.ship;
    // The meter's charge is kept. Sentinels are on their own: they stay.
    if (!(state.power && state.power.sentinels)) endPower(state, 'shipLost');
    if (state.power) clearPowerTrackers(state.power);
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
    if (s.deathRays > 0 || s.ray) {
      var wasFiring = !!s.ray;
      s.deathRays = 0;
      s.ray = null;
      state.events.push({ type: 'deathRayLost', reason: 'shipLost', active: wasFiring });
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
    for (i = 0; i < state.bolts.length; i++) {
      var bo = state.bolts[i];
      if (!bo.dead && wrappedDist2(x, y, bo.x, bo.y) < safe * safe) return false;
    }
    // Not where a mine would wake straight away.
    for (i = 0; i < state.mines.length; i++) {
      var mn = state.mines[i], needM = TUNING.alien.mines.wakeRadius + 30;
      if (!mn.dead && wrappedDist2(x, y, mn.x, mn.y) < needM * needM) return false;
    }
    for (i = 0; i < state.clouds.length; i++) {
      var cl = state.clouds[i], needC = cl.radius + safe;
      if (wrappedDist2(x, y, cl.x, cl.y) < needC * needC) return false;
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
    // An active power's clock runs in real time; the world's may be slowed.
    tickPower(state, dt);
    var wdt = dt * worldScale(state);

    // Phantom Shift: time has stopped for everything but the ship.
    var stopped = phased(state);

    // Streak expiry.
    if (!stopped) state.streak.sinceKill += dt;
    if (state.streak.mult > 1 && state.streak.sinceKill > cfg.streak.window) {
      resetStreak(state);
    }

    // Ship flight.
    if (s.alive) {
      // While the death ray fires the ship can't turn, so the beam holds still.
      var turn = s.ray && s.ray.phase === 'fire' ? 0 : (input.right ? 1 : 0) - (input.left ? 1 : 0);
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

    // Phased: the ship flies on alone (the specter's route runs in
    // tickPower). Its guns are off, presses are swallowed, and nothing else
    // moves, counts down or touches anything until time returns.
    if (stopped) {
      if (typeof input.firePresses === 'number') state.firePressesSeen = input.firePresses;
      state.fireHeld = !!input.fire;
      state.fireQueued = false;
      return;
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

    // Sentinels (Talon) turn and fire; their rounds move with the rest.
    updateSentinels(state, dt);

    // Shots.
    for (var i = 0; i < state.shots.length; i++) {
      var sh = state.shots[i];
      sh.x = wrapCoord(sh.x + sh.vx * dt, W);
      sh.y = wrapCoord(sh.y + sh.vy * dt, H);
      sh.life -= dt;
      if (sh.life <= 0) { sh.dead = true; powerOnMiss(state, sh); }
    }

    // Rocks.
    for (i = 0; i < state.rocks.length; i++) {
      var r = state.rocks[i];
      if (r.cruise != null) easeFlung(r, wdt);
      r.x = wrapCoord(r.x + r.vx * wdt, W);
      r.y = wrapCoord(r.y + r.vy * wdt, H);
      r.rot += r.spin * wdt;
    }
    updateShards(state, wdt);

    // Alien, its bolts and buoys.
    // Alien and bolts on the world's clock (slowed under Chrono Drive).
    updateAlien(state, wdt);
    updateBolts(state, wdt);
    updateMines(state, wdt);
    holdCrush(state, dt);
    updateBuoys(state, dt);

    // Death ray (charging, or a beam sweeping everything in its line).
    updateDeathRay(state, dt);

    // Shots vs alien and rocks: each shot hits at most one target, each rock is destroyed
    // (and scored) at most once. Fragments join the next step's pass.
    var rockCount = state.rocks.length;
    for (i = 0; i < state.shots.length; i++) {
      var shot = state.shots[i];
      if (shot.dead) continue;
      if (alienHits(state, shot.x, shot.y, cfg.shots.radius)) {
        shot.dead = true;
        powerOnShot(state, shot);
        powerOnAlienShot(state, shot);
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
          powerOnShot(state, shot);
          detonateBuoy(state, buoy, 'shot');
          buoyHit = true;
          break;
        }
      }
      if (buoyHit) continue;
      var mineHit = false;
      for (var mi = 0; mi < state.mines.length; mi++) {
        var mine = state.mines[mi];
        if (mine.dead) continue;
        var mr = cfg.alien.mines.hitRadius + cfg.shots.radius;
        if (wrappedDist2(shot.x, shot.y, mine.x, mine.y) <= mr * mr) {
          shot.dead = true;
          powerOnShot(state, shot);
          endMine(state, mine, 'shot');
          mineHit = true;
          break;
        }
      }
      if (mineHit) continue;
      if (shot.passing) clearPassing(state, shot);
      for (var j = 0; j < rockCount; j++) {
        var rock = state.rocks[j];
        if (rock.dead || (shot.passing && shot.passing.indexOf(rock.id) >= 0)) continue;
        var rr = rock.radius * cfg.rocks.hitScale + cfg.shots.radius;
        if (wrappedDist2(shot.x, shot.y, rock.x, rock.y) <= rr * rr) {
          var hx = shot.x, hy = shot.y, heading = Math.atan2(shot.vy, shot.vx);
          // Ricochet rocks: same hit, then the shot glances off and flies on.
          var bounced = materialDef(rock.material).ricochet && ricochetShot(state, shot, rock, dt);
          if (!bounced) shot.dead = true;
          // Tough material: a shot only chips it (no score, no split).
          powerOnShot(state, shot);
          state.killSource = shot.sentinel ? 'sentinel' : 'shot';
          var frags = hitRock(state, rock, heading, hx, hy);
          state.killSource = null;
          if (bounced) {
            shot.passing = [rock.id].concat(frags.map(function (f) { return f.id; }));
            state.events.push({ type: 'ricochet', id: shot.id, rockId: rock.id, material: rock.material,
              x: hx, y: hy, angle: Math.atan2(shot.vy, shot.vx), count: shot.ricochets });
          }
          break;
        }
      }
    }

    // Homing missiles (push, lock, boost, hit).
    updateMissiles(state, dt);

    // Kinetic halo vs rocks and bolts (before the ship, so it can protect it).
    if (s.alive && s.halo) haloHits(state, rockCount);
    if (s.alive && s.halo) haloBlocksBolts(state);
    if (s.alive && s.halo) haloBlocksMines(state);

    // Ship vs bolts: a shield absorbs one, otherwise it costs a life.
    if (s.alive && s.invulnerable <= 0) {
      for (i = 0; i < state.bolts.length; i++) {
        var bolt = state.bolts[i];
        if (bolt.dead) continue;
        var brr = cfg.ship.hitRadius + cfg.alien.bolt.radius;
        if (wrappedDist2(s.x, s.y, bolt.x, bolt.y) <= brr * brr) {
          var died = hurtShip(state, 'bolt');
          endBolt(state, bolt, died ? 'ship' : 'shield');
          break;
        }
      }
    }

    // Ship vs mines: a shield takes the blast, otherwise it costs a life.
    if (s.alive) minesHitShip(state);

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

    // Super power charge (after this step's hits, so a pass is only
    // rewarded with the ship still in one piece).
    chargePower(state, dt);

    // Buoy pickup, then shockwaves.
    pickUpBuoys(state);
    pickUpShields(state);
    pickUpShards(state);
    updateBlasts(state, dt);
    updateClouds(state, dt);
    state.buoys = state.buoys.filter(function (o) { return !o.dead; });
    state.shards = state.shards.filter(function (o) { return !o.dead; });

    // Cull.
    cullBolts(state);
    state.mines = state.mines.filter(function (o) { return !o.dead; });
    state.shots = state.shots.filter(function (o) { return !o.dead; });
    state.rocks = state.rocks.filter(function (o) { return !o.dead; });
    state.shieldPickups = state.shieldPickups.filter(function (o) { return !o.dead; }); // a stolen one, too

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
        // Power-ups (shield, halo, rapid fire, missiles, death rays, nukes, uncollected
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
    plantMine: plantMine,
    mineLit: mineLit,
    mineAwake: mineAwake,
    useNuke: useNuke,
    launchMissile: launchMissile,
    fireDeathRay: fireDeathRay,
    rayGeometry: rayGeometry,
    activatePower: activatePower,
    edgeDist: edgeDist,
    phantomAt: phantomAt,
    phased: phased,
    powerDef: powerDef,
    worldScale: worldScale,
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
    mulberry32: mulberry32,
    crystalOutline: crystalOutline,
    proximity: proximity
  };
});
