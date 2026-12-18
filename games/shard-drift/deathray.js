/*
 * Shard Drift — the Death Ray's artwork, shared by the arena (game.js) and
 * the cockpit view (cockpit.js). Purely visual: the simulation (sim.js)
 * decides what the beam hits.
 *
 *   - Charge (TUNING.deathRay.chargeTime): a buzzing sphere of blue
 *     electricity swells round the ship, crackling with arcs that strike the
 *     hull; for the last fifth it collapses into the centre to a white point.
 *   - Beam (fireTime): from the nose to the arena's edge. A wide blue glow,
 *     a bright blue body and a white-hot core, wrapped in crackling arcs, with
 *     a flare at the muzzle and where it meets the edge. It snaps on, flickers
 *     while it lasts and fades out at the end.
 * Under reduced motion nothing flickers or jitters at random: the arcs hold
 * still and the glow is steady.
 *
 * No imports, so it can be checked under Node.
 */

export const RAY_COLORS = {
  light: '#58b8ff',                    // buoy beacon, HUD, sparks
  body: '#6fc8ff',
  core: '#ffffff',
  arc: '#cdeeff',
  glow: 'rgba(70, 150, 255, 0.22)',
  glowInner: 'rgba(110, 190, 255, 0.4)'
};

var COLLAPSE = 0.8; // share of the charge before the sphere collapses

// A steady pseudo-random number in [-1, 1] for reduced motion.
function steady(i, seed) {
  var x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function jitter(rm, i, seed) { return rm ? steady(i, seed) : Math.random() * 2 - 1; }

// The sphere's radius and brightness at charge progress p (0 to 1).
export function chargeShape(p) {
  if (p < COLLAPSE) {
    var s = p / COLLAPSE, e = 1 - (1 - s) * (1 - s);
    return { r: 20 + 22 * e, glow: 0.25 + 0.55 * s, collapse: 0 };
  }
  var c = (p - COLLAPSE) / (1 - COLLAPSE);
  return { r: 2 + 40 * (1 - c) * (1 - c), glow: 0.8 + 0.2 * c, collapse: c };
}

// The charging sphere, centred at the origin of g. p: charge progress 0–1;
// t: seconds (for the crackle); rm: reduced motion; nose: the nose's
// direction in radians.
export function paintRayCharge(g, p, t, rm, nose) {
  var sh = chargeShape(p), R = sh.r, frame = Math.floor(t * 30);
  g.save();
  g.globalCompositeOperation = 'lighter';
  // Soft blue body of the sphere.
  var grad = g.createRadialGradient(0, 0, 0, 0, 0, R * 1.35);
  grad.addColorStop(0, 'rgba(200, 235, 255, ' + (0.15 + 0.5 * sh.collapse) + ')');
  grad.addColorStop(0.55, 'rgba(70, 150, 255, ' + (0.12 * sh.glow) + ')');
  grad.addColorStop(0.85, 'rgba(90, 175, 255, ' + (0.32 * sh.glow) + ')');
  grad.addColorStop(1, 'rgba(90, 175, 255, 0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, R * 1.35, 0, Math.PI * 2);
  g.fill();
  // Crackling rings on the surface.
  var rings = 3;
  for (var k = 0; k < rings; k++) {
    var seg = 26, amp = 2.2 + 1.6 * sh.glow;
    g.strokeStyle = k === 0 ? RAY_COLORS.arc : RAY_COLORS.body;
    g.globalAlpha = (0.35 + 0.5 * sh.glow) * (k === 0 ? 1 : 0.6);
    g.lineWidth = k === 0 ? 1.6 : 1;
    g.beginPath();
    for (var i = 0; i <= seg; i++) {
      var a = (i / seg) * Math.PI * 2 + k * 0.7 + (rm ? 0 : t * (k % 2 ? -3 : 4));
      var rr = R * (1 - k * 0.12) + jitter(rm, i + k * 40, frame + k) * amp;
      if (i === 0) g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath();
    g.stroke();
  }
  // Arcs striking from the surface into the hull.
  var arcs = sh.collapse > 0 ? 6 : 3 + Math.round(3 * sh.glow);
  g.strokeStyle = RAY_COLORS.arc;
  g.lineWidth = 1.2;
  for (var n = 0; n < arcs; n++) {
    var a0 = rm ? n * 2.39996 + t * 0 : Math.random() * Math.PI * 2;
    var inner = 6, steps = 5;
    g.globalAlpha = 0.55 + 0.4 * sh.glow;
    g.beginPath();
    for (var j = 0; j <= steps; j++) {
      var u = j / steps, rad = R - (R - inner) * u;
      var off = j === 0 || j === steps ? 0 : jitter(rm, n * 9 + j, frame + 3) * 0.35;
      var aa = a0 + off;
      if (j === 0) g.moveTo(Math.cos(aa) * rad, Math.sin(aa) * rad);
      else g.lineTo(Math.cos(aa) * rad, Math.sin(aa) * rad);
    }
    g.stroke();
  }
  // The point it all collapses into, brightest at the end; then the nose lights.
  g.globalAlpha = 1;
  var cr = 3 + 9 * sh.collapse;
  var core = g.createRadialGradient(0, 0, 0, 0, 0, cr * 2.2);
  core.addColorStop(0, 'rgba(255, 255, 255, ' + (0.4 + 0.6 * sh.collapse) + ')');
  core.addColorStop(0.4, 'rgba(150, 215, 255, ' + (0.3 + 0.5 * sh.collapse) + ')');
  core.addColorStop(1, 'rgba(90, 175, 255, 0)');
  g.fillStyle = core;
  g.beginPath();
  g.arc(0, 0, cr * 2.2, 0, Math.PI * 2);
  g.fill();
  if (sh.collapse > 0.6 && nose != null) {
    var nx = Math.cos(nose) * 22, ny = Math.sin(nose) * 22, q = (sh.collapse - 0.6) / 0.4;
    var ng = g.createRadialGradient(nx, ny, 0, nx, ny, 14);
    ng.addColorStop(0, 'rgba(255, 255, 255, ' + q + ')');
    ng.addColorStop(1, 'rgba(110, 190, 255, 0)');
    g.fillStyle = ng;
    g.beginPath();
    g.arc(nx, ny, 14, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

// How bright the beam is at fire progress f (0–1): it snaps on, holds,
// then fades over the last fifth.
export function beamLevel(f) {
  if (f < 0.04) return f / 0.04;
  if (f > 0.8) return Math.max(0, (1 - f) / 0.2);
  return 1;
}

// The beam along +x from the origin of g, len long. f: fire progress 0–1.
export function paintRayBeam(g, len, f, t, rm) {
  var lv = beamLevel(f);
  if (lv <= 0) return;
  var frame = Math.floor(t * 40);
  var flick = rm ? 1 : 0.85 + 0.3 * Math.random();
  var w = lv * flick;
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  // Glow, body and core.
  [[46, RAY_COLORS.glow, 1], [24, RAY_COLORS.glowInner, 1], [11, RAY_COLORS.body, 0.95], [4.5, RAY_COLORS.core, 1]].forEach(function (L) {
    g.strokeStyle = L[1];
    g.globalAlpha = L[2] * lv;
    g.lineWidth = L[0] * w;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(len, 0);
    g.stroke();
  });
  // Arcs crackling round the beam.
  g.lineCap = 'butt';
  g.strokeStyle = RAY_COLORS.arc;
  for (var k = 0; k < 3; k++) {
    g.globalAlpha = (0.5 + 0.3 * (k === 0)) * lv;
    g.lineWidth = k === 0 ? 1.6 : 1;
    g.beginPath();
    g.moveTo(0, 0);
    var stepLen = 16 + k * 6;
    for (var x = stepLen, i = 0; x < len; x += stepLen, i++) {
      g.lineTo(x, jitter(rm, i + k * 500, frame + k * 7) * (9 + 4 * k) * lv);
    }
    g.lineTo(len, 0);
    g.stroke();
  }
  // Flares at the muzzle and where it meets the edge.
  g.globalAlpha = lv;
  [[0, 30], [len, 22]].forEach(function (F) {
    var r = F[1] * (rm ? 1 : 0.9 + 0.2 * Math.random());
    var fg = g.createRadialGradient(F[0], 0, 0, F[0], 0, r);
    fg.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    fg.addColorStop(0.35, 'rgba(140, 210, 255, 0.6)');
    fg.addColorStop(1, 'rgba(70, 150, 255, 0)');
    g.fillStyle = fg;
    g.beginPath();
    g.arc(F[0], 0, r, 0, Math.PI * 2);
    g.fill();
  });
  g.restore();
}

// The buoy's emblem: a forked lightning bolt, centred on (0, cy).
export function paintRayEmblem(g, cy, color) {
  g.save();
  g.fillStyle = color || RAY_COLORS.light;
  g.beginPath();
  g.moveTo(1.6, cy - 5);
  g.lineTo(-2.6, cy + 0.6);
  g.lineTo(-0.2, cy + 0.6);
  g.lineTo(-1.6, cy + 5);
  g.lineTo(2.8, cy - 0.8);
  g.lineTo(0.4, cy - 0.8);
  g.closePath();
  g.fill();
  g.restore();
}
