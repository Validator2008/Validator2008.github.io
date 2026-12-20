/*
 * Shard Drift — the nuke's explosion: its timing, shape and colours, shared
 * by the arena (game.js) and the cockpit view (cockpit.js) so both show the
 * same blast. Purely visual: the simulation breaks every rock at once.
 *
 * Phases, all starting together at the ship:
 *   - flash: blinding, but gone within a fraction of a second;
 *   - fireball: swells at ground zero, then cools from white-hot through
 *     yellow, orange and red to dark smoke;
 *   - fire ring: the blast front, a band of flame with a white-hot leading
 *     edge and glowing smoke behind it. It races out and slows as it grows
 *     (radius ∝ t^0.6), cooling as it goes, until it has crossed the arena.
 * The ring's edge is turbulent: its radius and flame height vary round the
 * ring with a few random waves that drift over time (held still under
 * reduced motion).
 *
 * No imports, so it can be checked under Node.
 */

export const NUKE = {
  flash: 0.3,          // s: the white flash
  ringTime: 2.2,       // s: the ring reaches the farthest corner of the arena
  ringGrowth: 0.55,    // radius ∝ (t / ringTime)^ringGrowth
  fireballTime: 2.0,   // s: the fireball has cooled away
  fireballRadius: 85,  // arena units at full size
  total: 2.2           // s: the whole effect
};

// A new explosion at (x, y) in an arena of width × height. The ring's reach
// is the distance to the farthest corner, so it sweeps the whole arena in
// ringTime wherever the ship was. Each blast gets its own turbulence.
export function createNuke(x, y, width, height) {
  var reach = 0;
  [[0, 0], [width, 0], [0, height], [width, height]].forEach(function (c) {
    reach = Math.max(reach, Math.hypot(c[0] - x, c[1] - y));
  });
  var waves = [], count = [4, 7, 11, 17, 26], amp = [0.42, 0.28, 0.2, 0.14, 0.1];
  for (var k = 0; k < count.length; k++) {
    waves.push({ n: count[k], a: amp[k], p: Math.random() * Math.PI * 2, w: (Math.random() - 0.5) * 5 });
  }
  var tongues = [];
  [[19, 0.4, 3], [29, 0.3, -4], [47, 0.2, 5], [71, 0.1, -6]].forEach(function (d) {
    tongues.push({ n: d[0], a: d[1], w: d[2], p: Math.random() * Math.PI * 2 });
  });
  return { x: x, y: y, t: 0, reach: reach * 1.08, waves: waves, tongues: tongues };
}

// Flame tongues at angle phi: 0 … 1. Four unrelated frequencies give
// irregular tongues of different heights with gaps between them, and they
// flicker over time.
export function nukeTongue(nuke, phi, t) {
  var s = 0;
  for (var k = 0; k < nuke.tongues.length; k++) {
    var w = nuke.tongues[k];
    s += w.a * Math.sin(w.n * phi + w.p + w.w * t);
  }
  return Math.min(1, 1.5 * Math.pow(Math.max(0, s), 1.2));
}

// Turbulence at angle phi round the blast centre, roughly -1 … 1.
export function nukeNoise(nuke, phi, t) {
  var sum = 0, norm = 0;
  for (var k = 0; k < nuke.waves.length; k++) {
    var w = nuke.waves[k];
    sum += w.a * Math.sin(w.n * phi + w.p + w.w * t);
    norm += w.a;
  }
  return sum / norm;
}

// Everything needed to draw the explosion at its current age.
export function nukeState(nuke, reducedMotion) {
  var t = nuke.t;
  var u = Math.min(1, t / NUKE.ringTime);
  var R = nuke.reach * Math.pow(u, NUKE.ringGrowth);
  var ring = null;
  if (u < 1 && R > 1) {
    var heat = 1 - 0.75 * u;           // white-hot at first, red by the end
    ring = {
      R: R,
      front: 12 + 0.08 * R,            // depth of the burning band
      burn: 0.3 * R,                   // glow trailing behind it
      lick: 10 + 0.06 * R,             // flame tongues reaching out ahead
      height: (20 + 0.12 * R) * (0.45 + 0.55 * heat), // flame height (cockpit view)
      heat: heat,
      alpha: 1 - Math.pow(u, 2.5)
    };
  }
  var fireball = null;
  if (t < NUKE.fireballTime) {
    var f = t / NUKE.fireballTime;
    fireball = {
      R: NUKE.fireballRadius * (1 - Math.exp(-t / 0.12)) * (1 + 0.2 * f),
      heat: Math.pow(1 - f, 0.8),
      alpha: Math.min(1, (NUKE.fireballTime - t) / 0.6)
    };
  }
  var ft = t / NUKE.flash;
  var drift = reducedMotion ? 0 : t;
  return {
    t: t,
    flash: ft < 1 ? Math.pow(1 - ft, 3) : 0,
    ring: ring,
    fireball: fireball,
    noise: function (phi) { return nukeNoise(nuke, phi, drift); },
    tongue: function (phi) { return nukeTongue(nuke, phi, drift); }
  };
}

// Colour of fire at a temperature, as a CSS rgba(): 1 is white-hot, then
// yellow, orange and red down to 0, dark smoke.
var FIRE = [
  [0, 46, 24, 20],
  [0.2, 140, 40, 22],
  [0.4, 228, 88, 30],
  [0.6, 255, 158, 58],
  [0.8, 255, 222, 140],
  [1, 255, 250, 236]
];
export function fireColor(heat, alpha) {
  var h = heat < 0 ? 0 : heat > 1 ? 1 : heat;
  var a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  for (var i = 1; i < FIRE.length; i++) {
    if (h <= FIRE[i][0]) {
      var p = FIRE[i - 1], q = FIRE[i], k = (h - p[0]) / (q[0] - p[0]);
      return 'rgba(' + Math.round(p[1] + (q[1] - p[1]) * k) + ', ' + Math.round(p[2] + (q[2] - p[2]) * k) + ', ' +
        Math.round(p[3] + (q[3] - p[3]) * k) + ', ' + a.toFixed(3) + ')';
    }
  }
  return 'rgba(255, 250, 236, ' + a.toFixed(3) + ')';
}

// ── Buoy blasts ─────────────────────────────────────────────────────────
// A shot or expired buoy goes up as a small fireball. While the shockwave
// grows (grow seconds) the fireball's edge follows its hit radius exactly;
// then it swells a little, cools from white-hot to red and fades as smoke.
export const BLAST = {
  cool: 1.1,           // s after the shockwave has finished
  edge: 1.15           // drawn radius / hit radius (the glow fades to its rim)
};

export function createBlastFire(x, y) {
  var fx = createNuke(x, y, 0, 0);
  fx.t = 0;
  return fx;
}

// Same shape as nukeState(), with only a fireball: drawn by the same code.
export function blastFireState(fx, radius, grow, reducedMotion) {
  var t = fx.t, fireball = null;
  if (t < grow + BLAST.cool) {
    var after = Math.max(0, t - grow), c = after / BLAST.cool;
    fireball = {
      R: radius * BLAST.edge * (t < grow ? Math.max(0.08, t / grow) : 1 + 0.18 * Math.sqrt(c)),
      heat: t < grow ? 1 : Math.pow(1 - c, 0.9),
      alpha: Math.min(1, (grow + BLAST.cool - t) / 0.45)
    };
  }
  var drift = reducedMotion ? 0 : t;
  return {
    t: t, flash: 0, ring: null, fireball: fireball,
    noise: function (phi) { return nukeNoise(fx, phi, drift); },
    tongue: function (phi) { return nukeTongue(fx, phi, drift); }
  };
}

// ── Gravity Crush's plasma blast ────────────────────────────────────────
// The Mantis's shockwave, drawn by the nuke's code in plasma colours: a
// turbulent ring of violet plasma with a white-hot edge racing out past
// the reach, round a fireball of plasma that cools from white through
// pink and magenta to violet and a fading indigo haze.
export const PLASMA = {
  ringTime: 0.9,       // s: the ring reaches ringReach × the reach
  ringReach: 1.6,
  ringGrowth: 0.55,
  ballTime: 1.15,      // s: the fireball has cooled away
  ballRadius: 0.36,    // × the reach, at full size
  flash: 0.22,         // s: the white-violet flash
  total: 1.2
};

var PLASMA_COLORS = [
  [0, 22, 6, 44],
  [0.2, 76, 22, 150],
  [0.4, 146, 54, 236],
  [0.6, 222, 84, 244],
  [0.8, 255, 166, 250],
  [1, 255, 246, 255]
];
export function plasmaColor(heat, alpha) {
  var h = heat < 0 ? 0 : heat > 1 ? 1 : heat;
  var a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  for (var i = 1; i < PLASMA_COLORS.length; i++) {
    if (h <= PLASMA_COLORS[i][0]) {
      var p = PLASMA_COLORS[i - 1], q = PLASMA_COLORS[i], k = (h - p[0]) / (q[0] - p[0]);
      return 'rgba(' + Math.round(p[1] + (q[1] - p[1]) * k) + ', ' + Math.round(p[2] + (q[2] - p[2]) * k) + ', ' +
        Math.round(p[3] + (q[3] - p[3]) * k) + ', ' + a.toFixed(3) + ')';
    }
  }
  return 'rgba(255, 246, 255, ' + a.toFixed(3) + ')';
}

export function createPlasma(x, y, reach) {
  var fx = createNuke(x, y, 0, 0);
  fx.reach = reach;
  return fx;
}

// Same shape as nukeState(), so the same code draws it.
export function plasmaState(fx, reducedMotion) {
  var t = fx.t, P = PLASMA, ring = null, fireball = null;
  var u = Math.min(1, t / P.ringTime);
  var R = fx.reach * P.ringReach * Math.pow(u, P.ringGrowth);
  if (u < 1 && R > 1) {
    var heat = 1 - 0.55 * u;
    ring = { R: R, front: 10 + 0.07 * R, burn: 0.35 * R, lick: 8 + 0.07 * R, height: 0, heat: heat, alpha: 1 - Math.pow(u, 2.2) };
  }
  if (t < P.ballTime) {
    var f = t / P.ballTime;
    fireball = {
      R: fx.reach * P.ballRadius * (1 - Math.exp(-t / 0.07)) * (1 + 0.3 * f),
      heat: Math.pow(1 - f, 0.7),
      alpha: Math.min(1, (P.ballTime - t) / 0.45)
    };
  }
  var ft = t / P.flash, drift = reducedMotion ? 0 : t * 1.6;
  return {
    t: t, u: u, flash: ft < 1 ? Math.pow(1 - ft, 3) : 0, ring: ring, fireball: fireball,
    noise: function (phi) { return nukeNoise(fx, phi, drift); },
    tongue: function (phi) { return nukeTongue(fx, phi, drift); }
  };
}
