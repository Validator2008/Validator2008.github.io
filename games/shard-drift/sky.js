/*
 * Shard Drift — the backdrop body: each wave has one planet, star or other
 * celestial object far behind the play, drawn dimly so it never competes
 * with the rocks. A run visits the bodies in a shuffled order, a new one
 * fading in as each wave starts. The same body shows in the cockpit view,
 * low in the sky at the bearing of where it sits in the arena.
 *
 * Bodies: a rust-red desert world, an ocean world with clouds and city
 * lights, a banded gas giant with a storm, a ringed giant, an ice giant, a
 * cratered moon, a lava world, a red giant star, a pulsar in its supernova
 * remnant, a comet, an alien cube megastructure and a black hole.
 *
 * Each body is painted once into an offscreen canvas (planets shaded per
 * pixel from 3D noise, so nothing tiles), a few milliseconds per frame so
 * play never stutters, then drawn each frame with a few live touches:
 * pulsar beams, the cube's blinking lights, the black hole's orbiting
 * clumps, a star's breathing corona. Reduced motion holds these still.
 *
 * Light comes from the upper left, as it does for the rocks.
 * Arena units throughout; no imports.
 */

export const SKY_KINDS = ['rust', 'ocean', 'gas', 'ringed', 'ice', 'moon', 'lava', 'redgiant', 'pulsar', 'comet', 'cube', 'blackhole'];

var DIM = 0.5;          // how strongly a body is painted over the dark sky
var FADE_IN = 2.5;      // s
var FADE_OUT = 1.5;     // s
var RES = 2;            // bake pixels per arena unit (capped for big bodies)
var MAX_BAKE = 560;     // px: longest side of a baked canvas
var PARALLAX = 0.004;   // drift with the ship, far less than the stars
var DRIFT_MAX = 24;     // units

// Light direction (screen x right, y down, z towards the viewer).
var LX = -0.6, LY = -0.55, LZ = 0.58;
(function () { var l = Math.hypot(LX, LY, LZ); LX /= l; LY /= l; LZ /= l; })();
var HX = LX, HY = LY, HZ = LZ + 1;
(function () { var l = Math.hypot(HX, HY, HZ); HX /= l; HY /= l; HZ /= l; })();

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function smooth(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
function wrapA(a) { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; }

function mulberry(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 3D value noise, roughly -1 … 1, and fractal sums of it (roughly -0.6 … 0.6).
function makeNoise(rng) {
  var perm = new Uint8Array(512), vals = new Float32Array(256), p = [], i;
  for (i = 0; i < 256; i++) { p.push(i); vals[i] = rng() * 2 - 1; }
  for (i = 255; i > 0; i--) { var j = Math.floor(rng() * (i + 1)), s = p[i]; p[i] = p[j]; p[j] = s; }
  for (i = 0; i < 512; i++) perm[i] = p[i & 255];
  function noise(x, y, z) {
    var xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    var xf = x - xi, yf = y - yi, zf = z - zi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    xi &= 255; yi &= 255; zi &= 255;
    var a = perm[xi] + yi, b = perm[xi + 1] + yi;
    var aa = perm[a] + zi, ab = perm[a + 1] + zi, ba = perm[b] + zi, bb = perm[b + 1] + zi;
    var x1 = vals[perm[aa]] + (vals[perm[ba]] - vals[perm[aa]]) * u;
    var x2 = vals[perm[ab]] + (vals[perm[bb]] - vals[perm[ab]]) * u;
    var x3 = vals[perm[aa + 1]] + (vals[perm[ba + 1]] - vals[perm[aa + 1]]) * u;
    var x4 = vals[perm[ab + 1]] + (vals[perm[bb + 1]] - vals[perm[ab + 1]]) * u;
    var y1 = x1 + (x2 - x1) * v, y2 = x3 + (x4 - x3) * v;
    return y1 + (y2 - y1) * w;
  }
  function fbm(x, y, z, oct) {
    var sum = 0, amp = 0.5, norm = 0;
    for (var o = 0; o < oct; o++) {
      sum += amp * noise(x, y, z);
      norm += amp;
      x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; z = z * 2.03 + 3.3;
      amp *= 0.5;
    }
    return sum / norm;
  }
  return { noise: noise, fbm: fbm };
}

// Colour ramps: [[t, r, g, b], …] with r, g, b in 0 … 1.
function ramp(stops, t, o) {
  t = clamp(t, 0, 1);
  for (var i = 1; i < stops.length; i++) {
    if (t <= stops[i][0] || i === stops.length - 1) {
      var p = stops[i - 1], q = stops[i], k = clamp((t - p[0]) / (q[0] - p[0]), 0, 1);
      o.r = p[1] + (q[1] - p[1]) * k; o.g = p[2] + (q[2] - p[2]) * k; o.b = p[3] + (q[3] - p[3]) * k;
      return o;
    }
  }
  return o;
}
function mix(o, r, g, b, k) { o.r += (r - o.r) * k; o.g += (g - o.g) * k; o.b += (b - o.b) * k; }
function mul(o, k) { o.r *= k; o.g *= k; o.b *= k; }
function rgba(r, g, b, a) { return 'rgba(' + Math.round(r) + ', ' + Math.round(g) + ', ' + Math.round(b) + ', ' + clamp(a, 0, 1).toFixed(3) + ')'; }
function hot(t, a) { // black-body-ish: deep red → orange → yellow-white
  var o = ramp([[0, 0.55, 0.12, 0.03], [0.45, 1, 0.45, 0.12], [0.8, 1, 0.82, 0.55], [1, 1, 0.97, 0.9]], t, {});
  return rgba(o.r * 255, o.g * 255, o.b * 255, a);
}

function newCanvas(w, h) {
  var c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ── Baking ───────────────────────────────────────────────────────────────
// A bake job fills body.canvas, a little at a time: job.step(deadline)
// returns true once done. The canvas covers body.bounds ([x0, y0, x1, y1],
// arena units around the body's centre) at body.res pixels per unit.

function prepareCanvas(body) {
  var b = body.bounds, w = b[2] - b[0], h = b[3] - b[1];
  body.res = Math.min(RES, MAX_BAKE / Math.max(w, h));
  body.canvas = newCanvas(w * body.res, h * body.res);
  var g = body.canvas.getContext('2d');
  g.setTransform(body.res, 0, 0, body.res, -b[0] * body.res, -b[1] * body.res);
  return g;
}

// A shaded ball of radius body.R. opt.shade(x, y, z, o, vz) gets the point
// on the unit sphere in the body's own frame (y towards its north pole) and
// sets o.r/g/b (surface colour, 0 … 1), o.er/eg/eb (light it gives off),
// o.night (1: only on the night side, like city lights) and o.spec
// (shininess, for oceans). opt.star: self-lit, no sun shading. opt.atm:
// [r, g, b, strength] of the atmosphere's rim glow. opt.post(g, ball)
// draws the finished ball, ball(g) placing it, with anything else (rings).
function sphereJob(body, opt) {
  var g = prepareCanvas(body);
  var rp = Math.max(8, Math.round(body.R * body.res));
  var size = rp * 2, ball = newCanvas(size, size), bg = ball.getContext('2d');
  var img = bg.createImageData(size, size), d = img.data, row = 0;
  var ca = Math.cos(opt.tilt || 0), sa = Math.sin(opt.tilt || 0);
  var cb = Math.cos(opt.tip || 0), sb = Math.sin(opt.tip || 0);
  var atm = opt.atm, o = {};
  return {
    step: function (deadline) {
      while (row < size) {
        var dy = (row + 0.5 - rp) / rp;
        for (var i = 0; i < size; i++) {
          var dx = (i + 0.5 - rp) / rp, r2 = dx * dx + dy * dy;
          var edge = (1 - Math.sqrt(r2)) * rp + 0.5;
          if (edge <= 0) continue;
          var nz = Math.sqrt(Math.max(0, 1 - r2));
          var x1 = dx * ca + dy * sa, y1 = -dx * sa + dy * ca;
          var y2 = y1 * cb - nz * sb, z2 = y1 * sb + nz * cb;
          o.r = o.g = o.b = 0; o.er = o.eg = o.eb = 0; o.spec = 0; o.night = 0;
          opt.shade(x1, -y2, z2, o, nz);
          var r, gg, bb;
          if (opt.star) {
            r = o.er; gg = o.eg; bb = o.eb;
          } else {
            var ndl = dx * LX + dy * LY + nz * LZ;
            var lit = Math.pow(clamp((ndl + 0.1) / 1.1, 0, 1), 1.15);
            var amb = 0.03 + 0.97 * lit;
            r = o.r * amb; gg = o.g * amb; bb = o.b * amb;
            if (o.spec) {
              var nh = dx * HX + dy * HY + nz * HZ;
              var s = o.spec * Math.pow(Math.max(0, nh), 60) * lit;
              r += s; gg += s * 0.97; bb += s * 0.92;
            }
            var em = o.night ? Math.pow(1 - clamp(lit * 3.5, 0, 1), 2) : 1;
            r += o.er * em; gg += o.eg * em; bb += o.eb * em;
            if (atm) {
              var rim = Math.pow(1 - nz, 2.6) * atm[3] * clamp(ndl * 1.6 + 0.45, 0, 1);
              r += atm[0] * rim; gg += atm[1] * rim; bb += atm[2] * rim;
            }
          }
          var k = (row * size + i) * 4;
          d[k] = clamp(r * 255, 0, 255); d[k + 1] = clamp(gg * 255, 0, 255); d[k + 2] = clamp(bb * 255, 0, 255);
          d[k + 3] = edge >= 1 ? 255 : edge * 255;
        }
        row++;
        if ((row & 3) === 0 && performance.now() > deadline) return false;
      }
      bg.putImageData(img, 0, 0);
      var place = function (c) { c.drawImage(ball, -body.R, -body.R, body.R * 2, body.R * 2); };
      if (opt.post) opt.post(g, place); else place(g);
      return true;
    }
  };
}

// A vector-drawn body: draw(g) paints it all in one go.
function vectorJob(body, draw) {
  return {
    step: function () { draw(prepareCanvas(body)); return true; }
  };
}

// ── The bodies ───────────────────────────────────────────────────────────
// Each factory returns { kind, R, bounds, job, under?, live?, occlude? }:
// under(g, t, rm) is drawn before the baked picture (halos, coronas),
// occlude(g) is a dark shape that hides the stars behind a solid body and
// live(g, t, rm) adds the moving parts on top. All in arena units around
// the body's centre.

function ballOcclude(R) {
  return function (g) { g.beginPath(); g.arc(0, 0, R * 0.995, 0, Math.PI * 2); g.fill(); };
}
function halo(R, r, gg, b, a, reach) {
  return function (g) {
    var h = g.createRadialGradient(0, 0, R * 0.92, 0, 0, R * reach);
    h.addColorStop(0, rgba(r, gg, b, a));
    h.addColorStop(0.35, rgba(r, gg, b, a * 0.35));
    h.addColorStop(1, rgba(r, gg, b, 0));
    g.fillStyle = h;
    g.beginPath(); g.arc(0, 0, R * reach, 0, Math.PI * 2); g.fill();
  };
}
function planet(kind, R, opt, extra) {
  var body = { kind: kind, R: R, bounds: opt.bounds || [-R, -R, R, R], occlude: ballOcclude(R), dim: opt.dim };
  if (opt.atm) body.under = halo(R, opt.atm[0] * 255, opt.atm[1] * 255, opt.atm[2] * 255, 0.16 * opt.atm[3], 1.12);
  body.job = function () { return sphereJob(body, opt); };
  if (extra) extra(body);
  return body;
}

var FACTORIES = {
  // Rust-red desert world: dark basalt plains, a canyon, white polar caps.
  rust: function (rng) {
    var N = makeNoise(rng), R = 60 + rng() * 10;
    var RUST = [[0, 0.3, 0.11, 0.06], [0.4, 0.58, 0.24, 0.12], [0.7, 0.76, 0.4, 0.21], [1, 0.88, 0.62, 0.42]];
    return planet('rust', R, {
      tilt: 0.35, tip: 0.3, atm: [1, 0.55, 0.4, 0.3],
      shade: function (x, y, z, o) {
        var n = N.fbm(x * 2.2, y * 2.2, z * 2.2, 5);
        ramp(RUST, 0.5 + n * 1.3, o);
        var m = N.fbm(x * 1.4 + 5, y * 1.4, z * 1.4, 3);
        mul(o, 1 - 0.42 * smooth(0.05, 0.22, m));
        mul(o, 0.85 + 0.3 * N.fbm(x * 7 - 3, y * 7 + 4, z * 7, 3));
        mix(o, 0.93, 0.9, 0.88, smooth(0.9, 0.93, Math.abs(y) + 0.06 * n));
      }
    });
  },

  // Ocean world: continents, deserts, ice caps, swirling clouds, and city
  // lights glittering on the night side.
  ocean: function (rng) {
    var N = makeNoise(rng), R = 70 + rng() * 12;
    return planet('ocean', R, {
      tilt: -0.4, tip: 0.25, atm: [0.35, 0.6, 1, 0.9],
      shade: function (x, y, z, o) {
        var h = N.fbm(x * 1.7, y * 1.7, z * 1.7, 6) + 0.03;
        var ay = Math.abs(y);
        if (h < 0) {
          var s = smooth(-0.16, 0, h);
          o.r = 0.02 + 0.04 * s; o.g = 0.07 + 0.2 * s; o.b = 0.2 + 0.22 * s; o.spec = 0.5;
        } else {
          var dz = N.fbm(x * 3 + 5, y * 3, z * 3, 3) + (0.35 - ay) * 0.35;
          o.r = 0.12; o.g = 0.27; o.b = 0.1;
          mix(o, 0.56, 0.45, 0.27, smooth(0.02, 0.18, dz));
          mix(o, 0.42, 0.4, 0.36, smooth(0.16, 0.3, h));
          var v = N.noise(x * 46, y * 46, z * 46);
          if (v > 0.4 && h > 0.015 && ay < 0.75) {
            var c = (v - 0.4) * 2.4;
            o.er = c; o.eg = c * 0.7; o.eb = c * 0.36; o.night = 1;
          }
        }
        var ice = smooth(0.78, 0.84, ay + 0.1 * h);
        mix(o, 0.9, 0.93, 0.97, ice);
        var w = N.fbm(x * 2 + 9, y * 2, z * 2, 2);
        var cl = smooth(0.04, 0.3, N.fbm(x * 3 + w * 2.5, y * 5.5, z * 3 - w * 2.5, 5)) * 0.92;
        mix(o, 0.96, 0.97, 1, cl);
        o.spec *= 1 - cl; o.er *= 1 - cl; o.eg *= 1 - cl; o.eb *= 1 - cl;
      }
    });
  },

  // Banded gas giant with a great storm.
  gas: function (rng) {
    var N = makeNoise(rng), R = 96 + rng() * 14;
    var GAS = [[0, 0.5, 0.32, 0.22], [0.3, 0.72, 0.5, 0.34], [0.55, 0.86, 0.74, 0.58], [0.8, 0.93, 0.87, 0.74], [1, 0.75, 0.46, 0.3]];
    var SL = 0.25 + rng() * 0.4, SY = -0.34;
    return planet('gas', R, {
      tilt: 0.12, tip: 0.18, atm: [0.95, 0.85, 0.65, 0.3],
      shade: function (x, y, z, o) {
        var w = y + 0.03 * N.fbm(x * 2.5, y * 9, z * 2.5, 4);
        var b = 0.5 + 0.5 * Math.sin(w * 19 + 1.6 * Math.sin(w * 6.3 + 1));
        ramp(GAS, b * 0.85 + N.fbm(x * 5, y * 20, z * 5, 3) * 0.28, o);
        mul(o, 1 - 0.4 * smooth(0.6, 0.97, Math.abs(y)));
        var dl = wrapA(Math.atan2(x, z) - SL), dy = y - SY;
        var e = (dl / 0.3) * (dl / 0.3) + (dy / 0.11) * (dy / 0.11);
        if (e < 1.4) {
          var sw = N.noise(dl * 9 + e * 3, dy * 20, 0) * 0.15;
          mix(o, 0.95, 0.86, 0.72, 0.7 * (1 - smooth(0, 0.18, Math.abs(e - 1.05 + sw))));
          mix(o, 0.76, 0.33, 0.19, 0.85 * (1 - smooth(0.4, 0.95, e + sw)));
        }
      }
    });
  },

  // Pale gold giant inside broad rings, with a gap in them.
  ringed: function (rng) {
    var N = makeNoise(rng), R = 52 + rng() * 10;
    var angle = -0.3 - rng() * 0.15, ratio = 0.3;
    var bands = [], steps = 46, inner = 1.3, outer = 2.25;
    for (var k = 0; k < steps; k++) {
      var r = inner + (outer - inner) * (k + 0.5) / steps;
      var a = 0.25 + 0.55 * (0.5 + 0.5 * N.noise(r * 9, 0.5, 0.5));
      if (r > 1.78 && r < 1.86) a *= 0.12;          // the gap
      if (r > 2.15) a *= 1 - (r - 2.15) / 0.1 * 0.7;
      var tone = 0.5 + 0.5 * N.noise(r * 4, 3.3, 1.1);
      bands.push({ r: r * R, a: a, c: [200 + 40 * tone, 178 + 36 * tone, 136 + 40 * tone] });
    }
    var lw = (outer - inner) / steps * R * 1.25;
    function rings(g, from, to) {
      g.save();
      g.rotate(angle);
      g.scale(1, ratio);
      g.lineWidth = lw;
      for (var i = 0; i < bands.length; i++) {
        var b = bands[i];
        g.strokeStyle = rgba(b.c[0], b.c[1], b.c[2], b.a);
        g.beginPath(); g.arc(0, 0, b.r, from, to); g.stroke();
      }
      g.restore();
    }
    var ex = outer * R + 4, ey = R * 1.06;
    return planet('ringed', R, {
      tilt: angle, tip: 0.38, atm: [0.95, 0.88, 0.7, 0.2], bounds: [-ex, -ey, ex, ey],
      shade: function (x, y, z, o) {
        var w = y + 0.03 * N.fbm(x * 2, y * 8, z * 2, 3);
        var b = 0.5 + 0.5 * Math.sin(w * 14);
        o.r = 0.82; o.g = 0.74; o.b = 0.55;
        mix(o, 0.66, 0.54, 0.36, b * 0.6 + N.fbm(x * 5, y * 15, z * 5, 3) * 0.6);
        mul(o, 1 - 0.3 * smooth(0.65, 0.98, Math.abs(y)));
        // The rings' shadow across the globe, just south of the equator.
        mul(o, 1 - 0.45 * smooth(0.06, 0.0, Math.abs(y + 0.16)));
      },
      post: function (g, place) {
        rings(g, Math.PI, Math.PI * 2); // far side, behind the globe
        place(g);
        rings(g, 0, Math.PI);           // near side, across it
      }
    });
  },

  // Ice giant: deep cyan-blue, faint bands, a dark storm and bright streaks.
  ice: function (rng) {
    var N = makeNoise(rng), R = 64 + rng() * 10;
    var SL = -0.2 + rng() * 0.5, SY = -0.22;
    return planet('ice', R, {
      tilt: -0.2, tip: 0.2, atm: [0.55, 0.82, 1, 0.75],
      shade: function (x, y, z, o) {
        var w = y + 0.03 * N.fbm(x * 2, y * 7, z * 2, 3);
        o.r = 0.22; o.g = 0.42; o.b = 0.74;
        mix(o, 0.4, 0.66, 0.88, clamp(0.3 + 0.25 * Math.sin(w * 11) + N.fbm(x * 3, y * 9, z * 3, 3), 0, 1));
        var dl = wrapA(Math.atan2(x, z) - SL), dy = y - SY;
        var e = (dl / 0.24) * (dl / 0.24) + (dy / 0.09) * (dy / 0.09);
        mix(o, 0.1, 0.2, 0.45, 0.85 * (1 - smooth(0.5, 1, e)));
        var st = smooth(0.22, 0.42, N.fbm(x * 3 + 7, y * 22, z * 3, 3));
        mix(o, 0.92, 0.97, 1, st * 0.75 * (1 - smooth(0.04, 0.1, Math.abs(y - SY - 0.13))) +
          st * 0.4 * smooth(0.3, 0.32, N.fbm(x * 1.5, y * 6 + 2, z * 1.5, 2)));
      }
    });
  },

  // Airless grey moon, maria and craters.
  moon: function (rng) {
    var N = makeNoise(rng), R = 52 + rng() * 10;
    var craters = [];
    for (var i = 0; i < 120; i++) {
      var u = rng() * 2 - 1, th = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      var r = 0.03 + 0.17 * Math.pow(rng(), 3);
      craters.push({ x: s * Math.cos(th), y: u, z: s * Math.sin(th), c: Math.cos(r) });
    }
    return planet('moon', R, {
      tilt: 0.2, tip: 0.1,
      shade: function (x, y, z, o) {
        var n = N.fbm(x * 2.5, y * 2.5, z * 2.5, 5);
        var v = 0.5 + n * 0.5;
        v *= 1 - 0.38 * smooth(0.04, 0.2, N.fbm(x * 1.2 + 7, y * 1.2, z * 1.2, 3));
        for (var i = 0; i < craters.length; i++) {
          var c = craters[i], dot = x * c.x + y * c.y + z * c.z;
          if (dot > c.c) {
            var q = (1 - dot) / (1 - c.c);                   // 0 centre … 1 rim
            v *= q > 0.8 ? 1.22 : 0.8 + 0.12 * q;
          }
        }
        o.r = v * 0.96; o.g = v * 0.94; o.b = v * 0.9;
      }
    });
  },

  // Lava world: black crust split by glowing rivers and lakes of fire.
  lava: function (rng) {
    var N = makeNoise(rng), R = 58 + rng() * 10;
    return planet('lava', R, {
      dim: 0.85,
      tilt: 0.5, tip: 0.2, atm: [1, 0.42, 0.15, 0.4],
      shade: function (x, y, z, o) {
        var n = N.fbm(x * 2, y * 2, z * 2, 5);
        o.r = 0.12 + n * 0.15; o.g = 0.09 + n * 0.1; o.b = 0.08 + n * 0.08;
        var cr = 1 - Math.abs(N.fbm(x * 3.5 + 3, y * 3.5, z * 3.5, 4)) * 7;
        var lake = 0.75 * smooth(0.27, 0.36, N.fbm(x * 1.6 - 4, y * 1.6, z * 1.6, 4));
        var heat = Math.max(smooth(0.45, 1, cr) * 0.85, lake * (0.65 + 0.7 * N.fbm(x * 9, y * 9, z * 9, 3)));
        o.er = heat * 1.05; o.eg = heat * (0.28 + 0.4 * heat); o.eb = heat * heat * 0.12;
      }
    });
  },

  // Red giant star: granulated, darker at the limb, with sunspots and a
  // slowly breathing corona.
  redgiant: function (rng) {
    var N = makeNoise(rng), R = 92 + rng() * 16;
    var STAR = [[0, 0.22, 0.03, 0.02], [0.4, 0.62, 0.12, 0.04], [0.72, 0.95, 0.38, 0.1], [1, 1, 0.72, 0.38]];
    var body = planet('redgiant', R, {
      star: true,
      shade: function (x, y, z, o, vz) {
        var I = 0.3 + 0.7 * Math.pow(vz, 0.55);
        var gr = N.fbm(x * 11, y * 11, z * 11, 3), big = N.fbm(x * 3, y * 3, z * 3, 3);
        var spot = smooth(0.2, 0.3, N.fbm(x * 2.2 + 9, y * 2.2, z * 2.2, 3));
        ramp(STAR, I * (0.85 + 0.6 * gr + 0.3 * big) * (1 - 0.45 * spot), o);
        o.er = o.r; o.eg = o.g; o.eb = o.b;
      }
    });
    body.occlude = ballOcclude(R);
    body.dim = 0.75;
    body.under = function (g, t, rm) {
      var breath = rm ? 1 : 1 + 0.12 * Math.sin(t * 0.6);
      var c = g.createRadialGradient(0, 0, R * 0.9, 0, 0, R * 2.1);
      c.addColorStop(0, 'rgba(255, 110, 50, ' + (0.3 * breath).toFixed(3) + ')');
      c.addColorStop(0.3, 'rgba(200, 60, 30, ' + (0.1 * breath).toFixed(3) + ')');
      c.addColorStop(1, 'rgba(120, 30, 20, 0)');
      g.fillStyle = c;
      g.beginPath(); g.arc(0, 0, R * 2.1, 0, Math.PI * 2); g.fill();
    };
    return body;
  },

  // Pulsar: a tiny blue-white core sweeping two beams round, inside the
  // glowing filaments of the supernova that made it.
  pulsar: function (rng) {
    var N = makeNoise(rng), R = 15 + rng() * 3, E = R * 6.2;
    var body = { kind: 'pulsar', R: R, bounds: [-E, -E, E, E] };
    body.job = function () {
      return vectorJob(body, function (g) {
        var neb = g.createRadialGradient(0, 0, 0, 0, 0, R * 5.8);
        neb.addColorStop(0, 'rgba(90, 120, 255, 0.10)');
        neb.addColorStop(0.55, 'rgba(110, 90, 230, 0.07)');
        neb.addColorStop(0.85, 'rgba(200, 80, 200, 0.06)');
        neb.addColorStop(1, 'rgba(120, 60, 160, 0)');
        g.fillStyle = neb;
        g.fillRect(-E, -E, E * 2, E * 2);
        g.lineCap = 'round';
        var shell = function (a) { return R * (4 + 0.9 * N.fbm(Math.cos(a) * 1.3 + 5, Math.sin(a) * 1.3, 0.3, 3) * 2); };
        for (var k = 0; k < 150; k++) {
          var a0 = rng() * Math.PI * 2, span = 0.12 + rng() * 0.45;
          var base = shell(a0) * (0.8 + 0.35 * Math.pow(rng(), 2));
          var cyan = rng() < 0.55;
          g.strokeStyle = cyan ? rgba(120, 220, 255, 0.04 + rng() * 0.12) : rgba(235, 120, 215, 0.04 + rng() * 0.11);
          g.lineWidth = 0.5 + rng() * 1.3;
          g.beginPath();
          for (var s = 0; s <= 24; s++) {
            var a = a0 + span * s / 24;
            var rr = base * (1 + 0.1 * N.noise(Math.cos(a) * 6, Math.sin(a) * 6, k * 0.37));
            if (s) g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          g.stroke();
        }
      });
    };
    var phase = rng() * Math.PI;
    body.live = function (g, t, rm) {
      var ang = phase + (rm ? 0 : t * 0.7);
      var pulse = rm ? 0 : Math.pow(Math.max(0, Math.cos(2 * ang)), 30);
      for (var side = 0; side < 2; side++) {
        var a = ang + side * Math.PI, L = R * (4.6 + 0.8 * Math.sin(ang * 0.5 + side));
        var ex = Math.cos(a) * L, ey = Math.sin(a) * L, wd = 0.06;
        var bg = g.createLinearGradient(0, 0, ex, ey);
        bg.addColorStop(0, 'rgba(210, 238, 255, 0.5)');
        bg.addColorStop(0.4, 'rgba(140, 200, 255, 0.16)');
        bg.addColorStop(1, 'rgba(110, 160, 255, 0)');
        g.fillStyle = bg;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a - wd) * L, Math.sin(a - wd) * L);
        g.lineTo(Math.cos(a + wd) * L, Math.sin(a + wd) * L);
        g.closePath();
        g.fill();
      }
      var c = g.createRadialGradient(0, 0, 0, 0, 0, R * 1.6);
      c.addColorStop(0, 'rgba(255, 255, 255, ' + (0.85 + 0.15 * pulse).toFixed(3) + ')');
      c.addColorStop(0.12, 'rgba(170, 220, 255, ' + (0.5 + 0.3 * pulse).toFixed(3) + ')');
      c.addColorStop(0.45, 'rgba(90, 130, 255, ' + (0.12 + 0.12 * pulse).toFixed(3) + ')');
      c.addColorStop(1, 'rgba(60, 80, 255, 0)');
      g.fillStyle = c;
      g.beginPath(); g.arc(0, 0, R * 1.6, 0, Math.PI * 2); g.fill();
    };
    return body;
  },

  // Comet: an icy nucleus in a glowing coma, a broad curved dust tail and a
  // straight blue ion tail, both streaming away from the light.
  comet: function (rng) {
    var R = 9 + rng() * 2, L = R * 19;
    var dx = 0.84, dy = 0.54;               // away from the upper-left light
    var px = -dy, py = dx;
    var body = { kind: 'comet', R: R, bounds: [-R * 4, -R * 4, L * dx + R * 4, L * dy + L * 0.3] };
    body.job = function () {
      return vectorJob(body, function (g) {
        g.lineCap = 'round';
        for (var k = 0; k < 60; k++) {
          var len = L * (0.55 + 0.45 * rng()), sp = len * 0.32 * Math.pow(rng(), 0.8);
          var ex = dx * len + px * sp, ey = dy * len + py * sp;
          var grad = g.createLinearGradient(0, 0, ex, ey);
          grad.addColorStop(0, 'rgba(255, 244, 220, ' + (0.05 + 0.06 * rng()).toFixed(3) + ')');
          grad.addColorStop(1, 'rgba(255, 220, 180, 0)');
          g.strokeStyle = grad;
          g.lineWidth = R * (0.3 + 0.9 * rng());
          g.beginPath();
          g.moveTo(0, 0);
          g.quadraticCurveTo(dx * len * 0.55 + px * sp * 0.2, dy * len * 0.55 + py * sp * 0.2, ex, ey);
          g.stroke();
        }
        var ia = Math.atan2(dy, dx) - 0.1;
        for (k = 0; k < 16; k++) {
          var il = L * (0.9 + 0.35 * rng()), off = (rng() - 0.5) * R * 0.9, spread = (rng() - 0.5) * 0.05;
          var ix = Math.cos(ia + spread), iy = Math.sin(ia + spread);
          var sx = -iy * off, sy = ix * off;
          var ig = g.createLinearGradient(sx, sy, sx + ix * il, sy + iy * il);
          ig.addColorStop(0, 'rgba(150, 205, 255, ' + (0.08 + 0.1 * rng()).toFixed(3) + ')');
          ig.addColorStop(1, 'rgba(90, 150, 255, 0)');
          g.strokeStyle = ig;
          g.lineWidth = 0.6 + rng() * 1.4;
          g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + ix * il, sy + iy * il); g.stroke();
        }
        var coma = g.createRadialGradient(0, 0, 0, 0, 0, R * 3.6);
        coma.addColorStop(0, 'rgba(235, 248, 255, 0.75)');
        coma.addColorStop(0.18, 'rgba(180, 225, 255, 0.35)');
        coma.addColorStop(0.5, 'rgba(120, 190, 240, 0.1)');
        coma.addColorStop(1, 'rgba(100, 160, 230, 0)');
        g.fillStyle = coma;
        g.beginPath(); g.arc(0, 0, R * 3.6, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255, 255, 255, 0.95)';
        g.beginPath(); g.arc(0, 0, R * 0.32, 0, Math.PI * 2); g.fill();
      });
    };
    return body;
  },

  // Alien cube: a vast dark megastructure, its faces a maze of plating and
  // trenches, pricked with green lights that blink.
  cube: function (rng) {
    var R = 58 + rng() * 10, e = R * 1.08;
    var yaw = 0.55 + rng() * 0.25, pitch = 0.42 + rng() * 0.15;
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    function rot(x, y, z) {   // model (y up) → screen units (y down) + depth
      var x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
      var y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      return [x1, -y2, z2];
    }
    var faces = [];
    for (var ax = 0; ax < 3; ax++) {
      for (var s = -1; s <= 1; s += 2) {
        var n = [0, 0, 0]; n[ax] = s;
        var nr = rot(n[0], n[1], n[2]);
        if (nr[2] <= 0.02) continue;
        var j = (ax + 1) % 3, k = (ax + 2) % 3;
        var A = [0, 0, 0], U = [0, 0, 0], V = [0, 0, 0];
        A[ax] = s * e / 2; A[j] = -e / 2; A[k] = -e / 2; U[j] = e; V[k] = e;
        var a = rot(A[0], A[1], A[2]), u = rot(U[0], U[1], U[2]), v = rot(V[0], V[1], V[2]);
        var lit = Math.max(0, nr[0] * LX + nr[1] * LY + nr[2] * LZ);
        var lights = [];
        for (var q = 0; q < 14; q++) lights.push({ u: rng(), v: rng(), ph: rng() * Math.PI * 2, rate: 0.6 + rng() * 1.6 });
        faces.push({ m: [u[0], u[1], v[0], v[1], a[0], a[1]], shade: 0.3 + 0.7 * lit, seed: Math.floor(rng() * 1e9), lights: lights });
      }
    }
    function facePath(g, f) {
      var m = f.m;
      g.moveTo(m[4], m[5]);
      g.lineTo(m[4] + m[0], m[5] + m[1]);
      g.lineTo(m[4] + m[0] + m[2], m[5] + m[1] + m[3]);
      g.lineTo(m[4] + m[2], m[5] + m[3]);
      g.closePath();
    }
    var E = R * 1.05;
    var body = { kind: 'cube', R: R, bounds: [-E, -E, E, E] };
    body.occlude = function (g) {
      g.beginPath();
      faces.forEach(function (f) { facePath(g, f); });
      g.fill();
    };
    body.job = function () {
      return vectorJob(body, function (g) {
        var base = g.getTransform();
        faces.forEach(function (f) {
          var fr = mulberry(f.seed), sh = f.shade;
          var m = f.m;
          g.setTransform(base.multiply(new DOMMatrix([m[0], m[1], m[2], m[3], m[4], m[5]])));
          var tone = function (l) { var c = Math.round(l * sh); return 'rgb(' + c + ', ' + Math.round(c * 1.12) + ', ' + Math.round(c * 1.04) + ')'; };
          g.fillStyle = tone(70);
          g.fillRect(0, 0, 1, 1);
          for (var i = 0; i < 12; i++) {            // panels
            for (var j = 0; j < 12; j++) {
              g.fillStyle = tone(52 + fr() * 40);
              g.fillRect(i / 12 + 0.004, j / 12 + 0.004, 1 / 12 - 0.008, 1 / 12 - 0.008);
              var n = Math.floor(fr() * 3);
              for (var q = 0; q < n; q++) {           // greebles
                g.fillStyle = tone(fr() < 0.5 ? 30 + fr() * 20 : 90 + fr() * 40);
                g.fillRect(i / 12 + fr() * 0.06, j / 12 + fr() * 0.06, 0.006 + fr() * 0.03, 0.006 + fr() * 0.03);
              }
            }
          }
          g.fillStyle = tone(18);                     // trenches
          [0.25, 0.5, 0.75].forEach(function (p) { g.fillRect(p - 0.008, 0, 0.016, 1); g.fillRect(0, p - 0.008, 1, 0.016); });
          for (i = 0; i < 26; i++) {                  // conduits
            g.fillStyle = tone(110 + fr() * 50);
            var hz = fr() < 0.5, p0 = fr(), p1 = fr(), len = 0.1 + fr() * 0.35;
            if (hz) g.fillRect(p0 * (1 - len), p1, len, 0.004); else g.fillRect(p1, p0 * (1 - len), 0.004, len);
          }
          for (i = 0; i < 40; i++) {                  // dim standing lights
            g.fillStyle = 'rgba(110, 255, 140, ' + (0.18 + fr() * 0.3).toFixed(3) + ')';
            g.fillRect(fr(), fr(), 0.008, 0.008);
          }
        });
        g.setTransform(base);
        g.strokeStyle = 'rgba(170, 200, 185, 0.4)';
        g.lineWidth = 0.6;
        g.lineJoin = 'round';
        faces.forEach(function (f) { g.beginPath(); facePath(g, f); g.stroke(); });
      });
    };
    body.under = function (g) {
      var a = g.createRadialGradient(0, 0, R * 0.5, 0, 0, R * 1.6);
      a.addColorStop(0, 'rgba(80, 255, 130, 0.08)');
      a.addColorStop(1, 'rgba(80, 255, 130, 0)');
      g.fillStyle = a;
      g.beginPath(); g.arc(0, 0, R * 1.6, 0, Math.PI * 2); g.fill();
    };
    body.live = function (g, t, rm) {
      faces.forEach(function (f) {
        var m = f.m;
        f.lights.forEach(function (l) {
          var on = rm ? 0.6 : Math.pow(Math.max(0, Math.sin(t * l.rate + l.ph)), 4);
          if (on < 0.05) return;
          var x = m[4] + m[0] * l.u + m[2] * l.v, y = m[5] + m[1] * l.u + m[3] * l.v;
          g.fillStyle = 'rgba(140, 255, 160, ' + (0.6 * on).toFixed(3) + ')';
          g.beginPath(); g.arc(x, y, 1.1, 0, Math.PI * 2); g.fill();
          g.fillStyle = 'rgba(100, 255, 140, ' + (0.15 * on).toFixed(3) + ')';
          g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill();
        });
      });
    };
    return body;
  },

  // Black hole: a perfectly dark shadow ringed by light, its accretion disc
  // seen nearly edge-on and bent up over the top by its own gravity, the
  // side turning towards us brighter.
  blackhole: function (rng) {
    var N = makeNoise(rng), R = 18 + rng() * 4;
    var tilt = -0.08 - rng() * 0.1, ratio = 0.2, IN = 1.7, OUT = 4.6;
    var body = { kind: 'blackhole', R: R, bounds: [-R * 4.9, -R * 2.5, R * 4.9, R * 2.5], occlude: ballOcclude(R) };
    function arcs(g, r0, r1, from, to, gain, shape) {
      var steps = 26, segs = 56;
      g.lineWidth = (r1 - r0) / steps * 1.35;
      for (var k = 0; k < steps; k++) {
        var f = (k + 0.5) / steps, r = r0 + (r1 - r0) * f, temp = Math.pow(1 - f, 1.3);
        for (var s = 0; s < segs; s++) {
          var a0 = from + (to - from) * s / segs, a1 = from + (to - from) * (s + 1.05) / segs, am = (a0 + a1) / 2;
          var dop = 1 - 0.55 * Math.cos(am);
          var streak = 0.7 + 0.6 * N.noise(r * 0.35, am * 4, 0.5);
          var a = (0.06 + 0.55 * temp) * dop * streak * gain * (shape ? shape(am) : 1);
          if (a < 0.01) continue;
          g.strokeStyle = hot(temp * (0.75 + 0.25 * dop / 1.55), a);
          g.beginPath(); g.arc(0, 0, r, a0, a1); g.stroke();
        }
      }
    }
    function disc(g, from, to) {
      g.save(); g.rotate(tilt); g.scale(1, ratio);
      arcs(g, R * IN, R * OUT, from, to, 1);
      g.restore();
    }
    body.job = function () {
      return vectorJob(body, function (g) {
        disc(g, Math.PI, Math.PI * 2);                           // far side of the disc
        g.save(); g.rotate(tilt);
        arcs(g, R * 1.15, R * 2.1, Math.PI + 0.05, Math.PI * 2 - 0.05, 1.6,
          function (a) { return Math.pow(Math.max(0, -Math.sin(a)), 0.45); }); // bent over the top
        arcs(g, R * 1.1, R * 1.4, 0.2, Math.PI - 0.2, 0.6,
          function (a) { return Math.pow(Math.max(0, Math.sin(a)), 0.7); });  // and under the bottom
        g.restore();
        g.fillStyle = '#000';
        g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(255, 225, 180, 0.75)';
        g.lineWidth = R * 0.08;
        g.beginPath(); g.arc(0, 0, R * 1.05, 0, Math.PI * 2); g.stroke();
        disc(g, 0, Math.PI);                                     // near side, across the shadow
      });
    };
    var clumps = [];
    for (var i = 0; i < 6; i++) clumps.push({ r: R * (IN + 0.3 + rng() * 1.8), a: rng() * Math.PI * 2 });
    body.under = function (g) {
      var h = g.createRadialGradient(0, 0, R, 0, 0, R * 4);
      h.addColorStop(0, 'rgba(255, 150, 70, 0.08)');
      h.addColorStop(1, 'rgba(255, 120, 60, 0)');
      g.fillStyle = h;
      g.beginPath(); g.arc(0, 0, R * 4, 0, Math.PI * 2); g.fill();
    };
    body.live = function (g, t, rm) {
      var ct = Math.cos(tilt), st = Math.sin(tilt);
      clumps.forEach(function (c) {
        var a = c.a + (rm ? 0 : t * 9 / Math.pow(c.r / R, 1.5) * 0.12);
        var lx = Math.cos(a) * c.r, ly = Math.sin(a) * c.r * ratio;
        var x = lx * ct - ly * st, y = lx * st + ly * ct;
        if (Math.sin(a) < 0 && x * x + y * y < R * R * 1.1) return; // behind the shadow
        var dop = 1 - 0.55 * Math.cos(a);
        var b = g.createRadialGradient(x, y, 0, x, y, R * 0.45);
        b.addColorStop(0, 'rgba(255, 235, 200, ' + (0.18 * dop).toFixed(3) + ')');
        b.addColorStop(1, 'rgba(255, 160, 80, 0)');
        g.fillStyle = b;
        g.beginPath(); g.arc(x, y, R * 0.45, 0, Math.PI * 2); g.fill();
      });
    };
    return body;
  }
};

export function makeBody(kind, rng) {
  return FACTORIES[kind](rng || Math.random);
}

// ── The sky ──────────────────────────────────────────────────────────────
// opts: { W, H }. Call title() for the ready screen, newRun() as a run
// begins, wave(n) as wave n starts, update(dt) every frame and draw(ctx, t,
// rm, cam) in the arena's background. Each placed body is
// { body, x, y, alpha, out, cam0 }.
export function createSky(opts) {
  var W = opts.W, H = opts.H;
  var shown = [];       // on screen: the current body last
  var queue = [];       // bodies waiting to be baked, most urgent first
  var order = null, nextRunOrder = shuffled(null);
  var upcoming = null;  // { key, place }: next body, baked ahead of time
  var lastKind = null;

  function shuffled(avoidFirst) {
    var a = SKY_KINDS.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), s = a[i]; a[i] = a[j]; a[j] = s; }
    if (avoidFirst && a[0] === avoidFirst) { var t = a[0]; a[0] = a[1]; a[1] = t; }
    return a;
  }

  // Somewhere away from the middle (where the ship starts) and away from the
  // last body, as fully inside the arena as its size allows.
  function place(kind) {
    var body = makeBody(kind, mulberry(Math.floor(Math.random() * 4294967296)));
    var b = body.bounds, m = 8;
    var xMin = -b[0] + m, xMax = W - b[2] - m, yMin = -b[1] + m, yMax = H - b[3] - m;
    if (xMin > xMax) xMin = xMax = W / 2 - (b[0] + b[2]) / 2;
    if (yMin > yMax) yMin = yMax = H / 2 - (b[1] + b[3]) / 2;
    var prev = shown.length ? shown[shown.length - 1] : null;
    var best = null, bestScore = -1;
    for (var i = 0; i < 24; i++) {
      var x = xMin + Math.random() * (xMax - xMin), y = yMin + Math.random() * (yMax - yMin);
      var dc = Math.hypot(x - W / 2, y - H / 2) - body.R;
      var score = Math.min(dc, 0.3 * H) + (prev ? Math.min(Math.hypot(x - prev.x, y - prev.y), 0.4 * W) * 0.5 : 0) + Math.random() * 40;
      if (score > bestScore) { bestScore = score; best = { x: x, y: y }; }
    }
    var p = { body: body, x: best.x, y: best.y, alpha: 0, out: false, cam0: null, ready: false, job: null };
    queue.push(p);
    return p;
  }

  function show(p) {
    shown.forEach(function (s) { s.out = true; });
    if (shown.indexOf(p) < 0) shown.push(p);
    // Bake this one first.
    var i = queue.indexOf(p);
    if (i > 0) { queue.splice(i, 1); queue.unshift(p); }
    lastKind = p.body.kind;
  }

  function kindFor(n) { return order[(n - 1) % order.length]; }

  // Bake the next wave's body ahead of time.
  function prepare(key, kind) {
    if (upcoming && upcoming.key === key) return;
    if (upcoming) drop(upcoming.place);
    upcoming = { key: key, place: place(kind) };
  }
  function drop(p) {
    if (shown.indexOf(p) >= 0) return;
    var i = queue.indexOf(p);
    if (i >= 0) queue.splice(i, 1);
    p.body.canvas = null;
  }
  function take(key, kind) {
    if (upcoming && upcoming.key === key && upcoming.place.body.kind === kind) {
      var p = upcoming.place;
      upcoming = null;
      return p;
    }
    return place(kind);
  }

  function title() {
    var kinds = SKY_KINDS.filter(function (k) { return k !== nextRunOrder[0]; });
    show(place(kinds[Math.floor(Math.random() * kinds.length)]));
    prepare('run1', nextRunOrder[0]);
  }
  function newRun() {
    order = nextRunOrder;
    nextRunOrder = shuffled(lastKind);
    if (upcoming && upcoming.key !== 'run1') { drop(upcoming.place); upcoming = null; }
  }
  function wave(n) {
    if (!order) newRun();
    var kind = kindFor(n);
    var p = take(n === 1 ? 'run1' : 'wave' + n, kind);
    if (shown.length && shown[shown.length - 1] === p) return;
    show(p);
    prepare('wave' + (n + 1), kindFor(n + 1)); // the order repeats, so never the same twice running
  }

  // Fades, then bake work within the frame's budget (ms).
  function update(dt, budget) {
    for (var i = shown.length - 1; i >= 0; i--) {
      var s = shown[i];
      if (s.out) {
        s.alpha -= dt / FADE_OUT;
        if (s.alpha <= 0) {
          shown.splice(i, 1);
          var q = queue.indexOf(s);
          if (q >= 0) queue.splice(q, 1);
          s.body.canvas = null; // free the bake
        }
      } else if (s.ready) {
        s.alpha = Math.min(1, s.alpha + dt / FADE_IN);
      }
    }
    var deadline = performance.now() + (budget || 3);
    while (queue.length && performance.now() < deadline) {
      var p = queue[0];
      if (!p.job) p.job = p.body.job();
      if (p.job.step(deadline)) {
        p.ready = true;
        p.job = null;
        queue.shift();
      } else {
        break;
      }
    }
  }

  // Paint a placed body centred at (0, 0) of the current transform (arena
  // units), at opacity `alpha`.
  function paint(g, p, alpha, t, rm) {
    var body = p.body;
    if (!body.canvas || alpha <= 0) return;
    var save = g.globalAlpha;
    if (body.occlude) {
      g.globalAlpha = save * alpha;
      g.fillStyle = '#05070d';
      body.occlude(g);
    }
    g.globalAlpha = save * alpha * DIM * (body.dim || 1);
    if (body.under) body.under(g, t, rm);
    var b = body.bounds;
    g.drawImage(body.canvas, b[0], b[1], b[2] - b[0], b[3] - b[1]);
    if (body.live) body.live(g, t, rm);
    g.globalAlpha = save;
  }

  function draw(ctx, t, rm, cam) {
    for (var i = 0; i < shown.length; i++) {
      var p = shown[i];
      if (!p.ready || p.alpha <= 0) continue;
      if (!p.cam0) p.cam0 = { x: cam.x, y: cam.y };
      var ox = rm ? 0 : clamp((cam.x - p.cam0.x) * PARALLAX, -DRIFT_MAX, DRIFT_MAX);
      var oy = rm ? 0 : clamp((cam.y - p.cam0.y) * PARALLAX, -DRIFT_MAX, DRIFT_MAX);
      ctx.save();
      ctx.translate(p.x - ox, p.y - oy);
      paint(ctx, p, p.alpha, t, rm);
      ctx.restore();
    }
  }

  // For the cockpit: each visible body with where it sits in the arena.
  function visible() {
    return shown.filter(function (p) { return p.ready && p.alpha > 0; });
  }

  return { title: title, newRun: newRun, wave: wave, update: update, draw: draw, paint: paint, visible: visible,
    get current() { return shown.length ? shown[shown.length - 1] : null; },
    get pending() { return queue.length; } };
}
