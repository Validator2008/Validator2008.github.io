/*
 * Shard Drift — the player ship designs. The pilot picks one on the title
 * or game-over screen; it stays for the whole run.
 *
 * Every painter draws at the origin with the nose along +x, in art units
 * (the arena scales them by SHIP_SCALE). They share the same footprint, so
 * the hit radius (TUNING.ship.hitRadius) fits them all. Each design lists:
 *   engines   nozzle exits, where the exhaust particles start
 *   exhaust   colour of the flame and exhaust particles
 *   mounts    the two homing-missile hardpoints, port (−y) first
 */
import { COLORS } from './config.js';

var GUN = '#2b303a', GUN_LIGHT = '#5a6272', GUN_DARK = '#15181f';
var CYAN_FLAME = 'rgba(94, 240, 255, 0.35)', ORANGE_FLAME = 'rgba(255, 150, 80, 0.38)';

// ── Drawing helpers ─────────────────────────────────────────────────────
function poly(g, pts, mirror) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (var i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (mirror) for (i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][0], -pts[i][1]);
  g.closePath();
}
function lin(g, x0, y0, x1, y1, stops) {
  var gr = g.createLinearGradient(x0, y0, x1, y1);
  for (var i = 0; i < stops.length; i++) gr.addColorStop(stops[i][0], stops[i][1]);
  return gr;
}
function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function flame(g, x, y, w, len, flick, color) {
  g.fillStyle = color;
  g.beginPath(); g.moveTo(x, y - w); g.lineTo(x - len * flick, y); g.lineTo(x, y + w); g.fill();
  g.fillStyle = '#e9fdff';
  g.beginPath(); g.moveTo(x, y - w * 0.5); g.lineTo(x - len * 0.5 * flick, y); g.lineTo(x, y + w * 0.5); g.fill();
}
// Gun glow while rapid fire overclocks it (steady under reduced motion).
function gunGlow(g, on, o, color) {
  if (!on) return;
  g.shadowColor = color || COLORS.rapid;
  g.shadowBlur = o.rm ? 6 : 5 + 3 * Math.abs(Math.sin(o.t * Math.PI * 2));
}
function canopy(g, pts) {
  poly(g, pts, true);
  g.fillStyle = lin(g, 0, -3, 0, 3, [[0, '#2f8fa3'], [0.5, '#0f3a46'], [1, '#081c24']]);
  g.fill();
  g.strokeStyle = 'rgba(160, 250, 255, 0.55)'; g.lineWidth = 0.6; g.stroke();
}
function navLight(g, x, y, color, o) {
  var a = o.rm ? 0.9 : 0.55 + 0.45 * Math.abs(Math.sin(o.t * 3));
  g.save();
  g.fillStyle = color; g.globalAlpha *= a;
  g.beginPath(); g.arc(x, y, 0.9, 0, Math.PI * 2); g.fill();
  g.globalAlpha *= 0.35;
  g.beginPath(); g.arc(x, y, 1.7, 0, Math.PI * 2); g.fill();
  g.restore();
}

// A homing missile pointing along +x, centred at (cx, cy); about 22 × k
// long. Used for the missiles on the hardpoints and for those in flight.
export function paintMissile(g, cx, cy, k, flameOn, rm) {
  g.save();
  g.translate(cx, cy);
  g.scale(k, k);
  if (flameOn) {
    var fl = rm ? 1 : 0.75 + Math.random() * 0.5;
    g.fillStyle = 'rgba(255, 179, 71, 0.55)';
    g.beginPath(); g.moveTo(-10, -3); g.lineTo(-10 - 18 * fl, 0); g.lineTo(-10, 3); g.fill();
    g.fillStyle = '#fff4d6';
    g.beginPath(); g.moveTo(-10, -1.6); g.lineTo(-10 - 9 * fl, 0); g.lineTo(-10, 1.6); g.fill();
  }
  // Tail fins.
  g.fillStyle = COLORS.missileNose;
  g.beginPath();
  g.moveTo(-6, -2.4); g.lineTo(-11, -5.5); g.lineTo(-10, -2.4);
  g.moveTo(-6, 2.4); g.lineTo(-11, 5.5); g.lineTo(-10, 2.4);
  g.fill();
  // Body.
  g.fillStyle = COLORS.missileBody;
  g.strokeStyle = '#4a5160';
  g.lineWidth = 0.9;
  rrect(g, -10, -2.4, 16, 4.8, 1.2);
  g.fill();
  g.stroke();
  // Gold band and red nose cone.
  g.fillStyle = COLORS.missile;
  g.fillRect(-3, -2.4, 2.2, 4.8);
  g.fillStyle = COLORS.missileNose;
  g.beginPath();
  g.moveTo(6, -2.4); g.quadraticCurveTo(11.5, -1.2, 12, 0); g.quadraticCurveTo(11.5, 1.2, 6, 2.4);
  g.closePath();
  g.fill();
  g.restore();
}

// Missiles on the hardpoints: the port one (launched first) needs two aboard.
function mountedMissiles(g, d, s, k, o) {
  var armed = s.missiles || 0;
  if (armed >= 2) paintMissile(g, d.mounts[0][0], d.mounts[0][1], k, false, o.rm);
  if (armed >= 1) paintMissile(g, d.mounts[1][0], d.mounts[1][1], k, false, o.rm);
}

// ── Talon: swept arrowhead strike fighter, twin forward cannons ──────────
function paintTalon(g, s, o) {
  var d = DESIGNS.talon, side;
  if (s.thrusting) for (side = -1; side <= 1; side += 2) flame(g, -16, side * 3.6, 2.4, 18, o.flick, CYAN_FLAME);
  // Twin cannons under the chines; muzzles glow under rapid fire.
  g.save(); gunGlow(g, s.rapidFire > 0, o);
  for (side = -1; side <= 1; side += 2) {
    g.fillStyle = GUN_DARK; g.fillRect(0, side * 4.6 - 0.9, 15, 1.8);
    g.fillStyle = s.rapidFire > 0 ? COLORS.rapid : COLORS.copperLight; g.fillRect(13.4, side * 4.6 - 1.1, 2.6, 2.2);
  }
  g.restore();
  // Hull: swept arrowhead with a notched trailing edge.
  poly(g, [[19, 0], [10, -2.6], [4, -4.6], [-3, -10.8], [-7.5, -11.6], [-9, -8.2], [-12, -7.8], [-16.5, -4.6], [-16.5, 0]], true);
  g.fillStyle = lin(g, 0, -11, 0, 11, [[0, COLORS.copperLight], [0.45, COLORS.copper], [1, COLORS.copperDark]]); g.fill();
  g.strokeStyle = '#1e0d05'; g.lineWidth = 1.1; g.stroke();
  // Gunmetal spine.
  poly(g, [[15, 0], [7, -2.1], [-12, -2.8], [-16.5, -2.6], [-16.5, 0]], true);
  g.fillStyle = lin(g, 0, -3, 0, 3, [[0, GUN_LIGHT], [0.5, GUN], [1, GUN_DARK]]); g.fill();
  // Panel lines and wing chevrons.
  g.strokeStyle = 'rgba(40, 16, 4, 0.75)'; g.lineWidth = 0.7;
  g.beginPath();
  g.moveTo(-3, -10.8); g.lineTo(-1, -4.6); g.lineTo(6, -3.6);
  g.moveTo(-3, 10.8); g.lineTo(-1, 4.6); g.lineTo(6, 3.6);
  g.moveTo(-9, -8.2); g.lineTo(-7, -3.2); g.moveTo(-9, 8.2); g.lineTo(-7, 3.2);
  g.stroke();
  g.fillStyle = 'rgba(20, 8, 2, 0.6)';
  poly(g, [[-5.2, -9.4], [-3.6, -9.6], [-5.8, -6.4], [-7.2, -6.4]]); g.fill();
  poly(g, [[-5.2, 9.4], [-3.6, 9.6], [-5.8, 6.4], [-7.2, 6.4]]); g.fill();
  // Angular canopy.
  canopy(g, [[10, 0], [5, -1.9], [-1.5, -1.6], [-1.5, 0]]);
  g.strokeStyle = 'rgba(255, 255, 255, 0.7)'; g.lineWidth = 0.6;
  g.beginPath(); g.moveTo(8, -0.6); g.lineTo(3, -1.3); g.stroke();
  // Engine nozzles.
  for (side = -1; side <= 1; side += 2) {
    g.fillStyle = GUN_DARK; g.fillRect(-17.5, side * 3.6 - 1.8, 3, 3.6);
    g.fillStyle = COLORS.cyan; g.fillRect(-17.8, side * 3.6 - 1.1, 0.9, 2.2);
  }
  mountedMissiles(g, d, s, 0.55, o);
  navLight(g, -7.5, -11.6, '#ff4a3d', o); navLight(g, -7.5, 11.6, '#57ff8a', o);
}

// ── Wraith: needle-nosed delta interceptor, graphite with energy seams ───
function paintWraith(g, s, o) {
  var d = DESIGNS.wraith, side;
  if (s.thrusting) {
    flame(g, -15, -2.4, 2, 20, o.flick, CYAN_FLAME); flame(g, -15, 2.4, 2, 20, o.flick, CYAN_FLAME);
    g.fillStyle = 'rgba(94, 240, 255, 0.12)';
    g.beginPath(); g.ellipse(-20, 0, 9 * o.flick, 5, 0, 0, Math.PI * 2); g.fill();
  }
  // Delta wings with copper leading edges.
  poly(g, [[6, -2.2], [-10, -12.5], [-13, -12.5], [-11.5, -8], [-14, -4], [-14, 0]], true);
  g.fillStyle = lin(g, 0, -12, 0, 12, [[0, '#6a7384'], [0.5, '#3a414e'], [1, '#262b35']]); g.fill();
  g.strokeStyle = 'rgba(170, 190, 220, 0.55)'; g.lineWidth = 0.7; g.stroke();
  g.strokeStyle = COLORS.copperLight; g.lineWidth = 1.1; g.lineCap = 'round';
  g.beginPath(); g.moveTo(6, -2.2); g.lineTo(-10, -12.5); g.moveTo(6, 2.2); g.lineTo(-10, 12.5); g.stroke();
  // Serrated trailing edges.
  g.fillStyle = '#262b35';
  for (side = -1; side <= 1; side += 2) {
    poly(g, [[-13, side * 12.5], [-12.2, side * 10.2], [-13.6, side * 10.6], [-12.4, side * 8.4], [-11.5, side * 8]]); g.fill();
  }
  // Needle fuselage.
  poly(g, [[21, 0], [12, -1.4], [2, -3], [-12, -3.4], [-16, -2.6], [-16, 0]], true);
  g.fillStyle = lin(g, 0, -3.4, 0, 3.4, [[0, COLORS.copperLight], [0.5, COLORS.copper], [1, COLORS.copperDark]]); g.fill();
  g.strokeStyle = '#1e0d05'; g.lineWidth = 0.9; g.stroke();
  // Canards.
  g.fillStyle = '#4a5262';
  poly(g, [[12, -1.4], [8, -5.6], [6.8, -5.2], [8.5, -1.8]]); g.fill();
  poly(g, [[12, 1.4], [8, 5.6], [6.8, 5.2], [8.5, 1.8]]); g.fill();
  // Energy seams along the wings.
  var pulse = o.rm ? 0.7 : 0.55 + 0.45 * Math.sin(o.t * 2.5);
  g.strokeStyle = 'rgba(94, 240, 255,' + (0.45 + 0.4 * pulse).toFixed(3) + ')'; g.lineWidth = 0.7;
  g.beginPath();
  g.moveTo(1, -3.4); g.lineTo(-8, -9.6); g.lineTo(-11, -9.6);
  g.moveTo(1, 3.4); g.lineTo(-8, 9.6); g.lineTo(-11, 9.6);
  g.stroke();
  // Twin-rail gun along the spine.
  g.save(); gunGlow(g, s.rapidFire > 0, o);
  g.strokeStyle = s.rapidFire > 0 ? COLORS.rapid : 'rgba(94, 240, 255, 0.8)'; g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(17, -0.7); g.lineTo(6, -0.7); g.moveTo(17, 0.7); g.lineTo(6, 0.7); g.stroke();
  g.restore();
  // Slit canopy, set back.
  canopy(g, [[6, 0], [2, -1.5], [-5, -1.3], [-5, 0]]);
  // Engine block.
  g.fillStyle = GUN_DARK; rrect(g, -17, -3.6, 3.4, 7.2, 1); g.fill();
  g.fillStyle = COLORS.cyan; g.fillRect(-17.3, -3.2, 0.9, 1.8); g.fillRect(-17.3, 1.4, 0.9, 1.8);
  mountedMissiles(g, d, s, 0.55, o);
  navLight(g, -11.5, -12.5, '#ff4a3d', o); navLight(g, -11.5, 12.5, '#57ff8a', o);
}

// ── Mantis: heavy brawler, twin mandible booms round an armoured core ────
function paintMantis(g, s, o) {
  var d = DESIGNS.mantis, side, k;
  if (s.thrusting) for (side = -1; side <= 1; side += 2) flame(g, -15, side * 5, 3.2, 17, o.flick, CYAN_FLAME);
  // Rear engine block.
  poly(g, [[-6, -9], [-14, -8.6], [-16, -6.6], [-16, -3.4], [-14, -1.6], [-14, 0]], true);
  g.fillStyle = lin(g, 0, -9, 0, 9, [[0, GUN_LIGHT], [0.5, GUN], [1, GUN_DARK]]); g.fill();
  g.strokeStyle = '#05070a'; g.lineWidth = 1; g.stroke();
  for (side = -1; side <= 1; side += 2) {
    g.fillStyle = '#0a0c10'; g.beginPath(); g.ellipse(-16, side * 5, 1.4, 2.6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = COLORS.cyan; g.beginPath(); g.ellipse(-16.4, side * 5, 0.6, 1.8, 0, 0, Math.PI * 2); g.fill();
  }
  // Mandible booms: heavy curved arms ending in inward hooks.
  for (side = -1; side <= 1; side += 2) {
    g.beginPath();
    g.moveTo(-8, side * 3.2);
    g.lineTo(-6, side * 9.6);
    g.quadraticCurveTo(8, side * 11, 16, side * 7.4);
    g.lineTo(19, side * 3.2);
    g.lineTo(15.6, side * 4.4);
    g.quadraticCurveTo(8, side * 6.6, 2, side * 4.6);
    g.closePath();
    g.fillStyle = lin(g, 0, side * 11, 0, side * 3, [[0, COLORS.copperDark], [0.5, COLORS.copper], [1, COLORS.copperLight]]); g.fill();
    g.strokeStyle = '#1e0d05'; g.lineWidth = 1; g.stroke();
    // Hazard chevrons.
    g.fillStyle = 'rgba(20, 10, 4, 0.8)';
    for (k = 0; k < 3; k++) {
      var x = 3 + k * 3.4;
      poly(g, [[x, side * 6.1], [x + 1.4, side * 6.2], [x + 2.6, side * 8.6], [x + 1.2, side * 8.7]]); g.fill();
    }
  }
  // Armoured core pod.
  poly(g, [[11, 0], [7, -3.4], [-2, -4.4], [-9, -3.4], [-9, 0]], true);
  g.fillStyle = lin(g, 0, -4.4, 0, 4.4, [[0, GUN_LIGHT], [0.5, GUN], [1, GUN_DARK]]); g.fill();
  g.strokeStyle = '#05070a'; g.lineWidth = 0.9; g.stroke();
  g.strokeStyle = 'rgba(200, 210, 230, 0.25)'; g.lineWidth = 0.6;
  g.beginPath(); g.moveTo(-2, -4.4); g.lineTo(-3, 4.4); g.moveTo(-6, -3.8); g.lineTo(-6, 3.8); g.stroke();
  mantisCore(g, -4, 0, o);
  // Energy coil between the hooks: the gun.
  var rapid = s.rapidFire > 0;
  g.save(); gunGlow(g, true, o, rapid ? COLORS.rapid : COLORS.cyan);
  g.strokeStyle = rapid ? COLORS.rapid : COLORS.cyan; g.lineWidth = 0.9;
  for (k = 0; k < 3; k++) { g.beginPath(); g.ellipse(13 + k * 1.6, 0, 0.7, 2.2 - k * 0.3, 0, 0, Math.PI * 2); g.stroke(); }
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(17.4, 0, 0.9, 0, Math.PI * 2); g.fill();
  g.restore();
  // Visor slit.
  g.fillStyle = '#0a0c10'; poly(g, [[9, 0], [6, -1.6], [1, -1.6], [1, 0]], true); g.fill();
  g.fillStyle = rapid ? COLORS.rapid : '#ff5a3a'; g.fillRect(2, -0.5, 6, 1);
  mountedMissiles(g, d, s, 0.55, o);
}

// The Mantis's magenta gravity core: a round hatch of four armour plates
// on the pod with a faint glow in the seams. o.core (0–1) opens it: the
// plates slide apart and the core swells, pulsing (Gravity Crush).
function mantisCore(g, cx, cy, o) {
  var k = o.core || 0, beat = o.rm ? 0.6 : 0.5 + 0.5 * Math.sin(o.t * (10 + 14 * k));
  var r = 2.9, q;
  g.save();
  g.translate(cx, cy);
  if (k > 0) {
    var orb = 1.3 + 2.4 * k * (0.85 + 0.15 * beat);
    g.shadowColor = '#ff3df0'; g.shadowBlur = 6 + 10 * k * beat;
    var grad = g.createRadialGradient(0, 0, 0, 0, 0, orb);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.35, '#ff8af6'); grad.addColorStop(1, 'rgba(255, 40, 220, 0.15)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(0, 0, orb, 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0;
  }
  // The plates: quarter discs pushed out along their diagonals.
  for (q = 0; q < 4; q++) {
    var a0 = q * Math.PI / 2, mid = a0 + Math.PI / 4, push = 1.5 * k;
    g.save();
    g.translate(Math.cos(mid) * push, Math.sin(mid) * push);
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, a0 + 0.08, a0 + Math.PI / 2 - 0.08); g.closePath();
    g.fillStyle = '#2a2e38'; g.fill();
    g.strokeStyle = '#05070a'; g.lineWidth = 0.4; g.stroke();
    g.restore();
  }
  // The seams' glow (brighter as it opens).
  g.strokeStyle = 'rgba(255, 70, 230,' + (0.35 + 0.3 * beat * (o.rm ? 0.5 : 1) + 0.35 * k).toFixed(3) + ')';
  g.lineWidth = 0.5;
  g.beginPath(); g.arc(0, 0, r + 0.15, 0, Math.PI * 2); g.stroke();
  g.restore();
}

// ── Corsair: forward-swept stealth raider, wingtip gun pods ──────────────
function paintCorsair(g, s, o) {
  var d = DESIGNS.corsair, side, rapid = s.rapidFire > 0;
  if (s.thrusting) for (side = -1; side <= 1; side += 2) flame(g, -15.5, side * 3.4, 2.4, 18, o.flick, ORANGE_FLAME);
  // Forward-swept wings with copper facets and gun pods on the tips.
  for (side = -1; side <= 1; side += 2) {
    poly(g, [[-9, side * 3.6], [-4, side * 3.6], [9, side * 12.6], [6.4, side * 13.8], [-1, side * 11.2], [-9, side * 9.8], [-12, side * 6.8]]);
    g.fillStyle = lin(g, 0, side * 3.6, 0, side * 13.8, [[0, '#5a6272'], [1, '#2b303a']]); g.fill();
    g.strokeStyle = 'rgba(170, 190, 220, 0.55)'; g.lineWidth = 0.7; g.stroke();
    poly(g, [[-6, side * 4.6], [-2, side * 4.6], [6, side * 11], [3.5, side * 11.6], [-5, side * 8.6]]);
    g.fillStyle = lin(g, 0, side * 4, 0, side * 12, [[0, COLORS.copper], [1, COLORS.copperDark]]); g.fill();
    g.save(); gunGlow(g, rapid, o);
    g.fillStyle = GUN_DARK; g.fillRect(5, side * 13 - 0.9, 9, 1.8);
    g.fillStyle = rapid ? COLORS.rapid : '#ff8a3a'; g.fillRect(12.6, side * 13 - 1.1, 2, 2.2);
    g.restore();
  }
  // Faceted two-tone fuselage.
  poly(g, [[18, 0], [9, -3.6], [-3, -4.8], [-14, -4.4], [-16, -2.4], [-16, 0]], true);
  g.fillStyle = '#3a414e'; g.fill();
  g.strokeStyle = 'rgba(170, 190, 220, 0.5)'; g.lineWidth = 0.8; g.stroke();
  g.fillStyle = lin(g, 0, -4.8, 0, 0, [[0, COLORS.copperLight], [1, COLORS.copper]]);
  poly(g, [[18, 0], [9, -3.6], [-3, -4.8], [-3, 0]]); g.fill();
  g.fillStyle = lin(g, 0, 0, 0, 4.8, [[0, COLORS.copper], [1, COLORS.copperDark]]);
  poly(g, [[18, 0], [9, 3.6], [-3, 4.8], [-3, 0]]); g.fill();
  g.strokeStyle = 'rgba(30, 12, 4, 0.8)'; g.lineWidth = 0.6;
  g.beginPath(); g.moveTo(18, 0); g.lineTo(-3, 0); g.moveTo(9, -3.6); g.lineTo(9, 3.6); g.stroke();
  canopy(g, [[7, 0], [3.5, -1.8], [-2.5, -1.8], [-2.5, 0]]);
  // Engines with orange afterburner rings.
  for (side = -1; side <= 1; side += 2) {
    g.fillStyle = GUN_DARK; rrect(g, -17, side * 3.4 - 1.8, 3.4, 3.6, 0.8); g.fill();
    g.fillStyle = '#ff8a3a'; g.fillRect(-17.3, side * 3.4 - 1, 0.9, 2);
  }
  mountedMissiles(g, d, s, 0.52, o);
  navLight(g, 6.4, -13.8, '#ff4a3d', o); navLight(g, 6.4, 13.8, '#57ff8a', o);
}

var DESIGNS = {
  talon:   { id: 'talon',   name: 'Talon',   role: 'Strike fighter',     paint: paintTalon,
             engines: [[-17.5, -3.6], [-17.5, 3.6]], exhaust: COLORS.cyan, mounts: [[-4, -7.6], [-4, 7.6]] },
  wraith:  { id: 'wraith',  name: 'Wraith',  role: 'Needle interceptor', paint: paintWraith,
             engines: [[-17, -2.4], [-17, 2.4]], exhaust: COLORS.cyan, mounts: [[-3, -7], [-3, 7]] },
  mantis:  { id: 'mantis',  name: 'Mantis',  role: 'Heavy brawler',      paint: paintMantis,
             engines: [[-16.5, -5], [-16.5, 5]], exhaust: COLORS.cyan, mounts: [[-9.5, -11.6], [-9.5, 11.6]] },
  corsair: { id: 'corsair', name: 'Corsair', role: 'Stealth raider',     paint: paintCorsair,
             engines: [[-17, -3.4], [-17, 3.4]], exhaust: '#ff9a4a', mounts: [[-6, -7.2], [-6, 7.2]] }
};

// Picker order; the first is the default.
export var SHIP_ORDER = ['talon', 'wraith', 'mantis', 'corsair'];
export var DEFAULT_SHIP = SHIP_ORDER[0];

export function shipDesign(id) { return DESIGNS[id] || DESIGNS[DEFAULT_SHIP]; }

// Draws design `id` at the origin, nose along +x, in art units.
// s: { thrusting, rapidFire, missiles }; o: { t (seconds), rm (reduced motion),
// core (0–1: the Mantis's gravity core opening, Gravity Crush) }.
export function paintPlayerShip(g, id, s, o) {
  var opts = { t: o.t, rm: o.rm, core: o.core || 0, flick: o.rm ? 1 : 0.8 + Math.random() * 0.4 };
  g.save();
  g.lineJoin = 'round';
  shipDesign(id).paint(g, s, opts);
  g.restore();
}

// ── Talon's Sentinels ────────────────────────────────────────────────────
// One turret, drawn at the origin in art units; at the game's 1.3 scale
// its barrels end 15 out and sit 3.5 either side of its axis, where the
// sim fires its rounds from.
// o: { aim, ammo, barrel (−1, 1: the side that fired last), recoil, flash
// (1 → 0) }; k: how far it has unfolded (0 folded … 1 deployed);
// opts: { t (seconds), rm (reduced motion), shots (rounds when full),
// live (false once it is out of rounds or shutting down) }. The caller
// sets the position, scale and alpha.
var SENTRY = { base: '#272c36', baseLight: '#69738a', rim: '#a3adc2', gun: '#c4ccda', gunDark: '#4b5262',
  amber: '#ffb347', amberDeep: '#e07b1a' };
export function paintSentinel(g, o, k, opts) {
  var i, a, t = opts.t || 0, shots = opts.shots || 10, live = opts.live !== false;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // Three landing claws, swinging out as it unfolds.
  for (i = 0; i < 3; i++) {
    a = i * Math.PI * 2 / 3 + Math.PI / 2;
    var r1 = 5 + 7.5 * k, ca = Math.cos(a), sa = Math.sin(a);
    g.strokeStyle = SENTRY.gunDark; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(ca * 4.5, sa * 4.5); g.lineTo(ca * r1, sa * r1); g.stroke();
    g.strokeStyle = SENTRY.rim; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(ca * r1 - sa * 2.2, sa * r1 + ca * 2.2); g.lineTo(ca * r1 + sa * 2.2, sa * r1 - ca * 2.2); g.stroke();
    if (k > 0.95) {
      g.fillStyle = live ? SENTRY.amber : SENTRY.amberDeep;
      g.beginPath(); g.arc(ca * r1, sa * r1, 0.9, 0, Math.PI * 2); g.fill();
    }
  }
  // The hexagonal base.
  var hex = 8.2;
  var bg = g.createRadialGradient(-2.5, -2.5, 1, 0, 0, hex + 1);
  bg.addColorStop(0, SENTRY.baseLight); bg.addColorStop(1, SENTRY.base);
  g.fillStyle = bg;
  g.beginPath();
  for (i = 0; i < 6; i++) { a = i * Math.PI / 3 + Math.PI / 6; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * hex, Math.sin(a) * hex); }
  g.closePath(); g.fill();
  g.strokeStyle = SENTRY.rim; g.lineWidth = 0.8; g.stroke();
  // Rounds left: a ring of pips round the turret ring.
  if (k > 0.4) {
    g.save();
    g.globalAlpha *= Math.min(1, (k - 0.4) / 0.4);
    for (i = 0; i < shots; i++) {
      a = -Math.PI / 2 + (i + 0.5) * Math.PI * 2 / shots;
      var lit = i < o.ammo;
      g.fillStyle = lit ? SENTRY.amber : 'rgba(255, 179, 71, 0.16)';
      g.beginPath(); g.arc(Math.cos(a) * 10.4, Math.sin(a) * 10.4, lit ? 0.95 : 0.65, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  // The turret: twin barrels (the one that just fired kicks back) on a
  // round head, an amber sensor eye.
  g.rotate(o.aim);
  for (var b = -1; b <= 1; b += 2) {
    var back = o.barrel === b ? o.recoil * 2.5 : 0, len = 3.5 + 7.5 * k - back, by = b * 2.7;
    g.fillStyle = SENTRY.gun;
    g.fillRect(1, by - 1, len, 2);
    g.fillStyle = SENTRY.gunDark;
    g.fillRect(len - 1.2, by - 1.2, 2.2, 2.4);
    g.fillStyle = live ? SENTRY.amber : SENTRY.amberDeep;
    g.fillRect(len + 0.9, by - 0.55, 0.7, 1.1);
  }
  var hg = g.createRadialGradient(-1.8, -1.8, 0.5, 0, 0, 5.6);
  hg.addColorStop(0, '#b9c2d2'); hg.addColorStop(0.55, '#6c7588'); hg.addColorStop(1, '#2c313c');
  g.fillStyle = hg;
  g.beginPath(); g.moveTo(5.2, -3); g.lineTo(5.2, 3); g.arc(0, 0, 4.8, Math.PI * 0.55, Math.PI * 1.45); g.closePath(); g.fill();
  g.strokeStyle = SENTRY.rim; g.lineWidth = 0.6; g.stroke();
  // A slit visor across the front of the head, the sensor eye in it.
  g.fillStyle = '#12151b';
  g.fillRect(2.2, -2.4, 1.8, 4.8);
  var pulse = opts.rm ? 0.8 : 0.6 + 0.4 * Math.sin(t * 9);
  g.fillStyle = live ? 'rgba(255, 179, 71, ' + (0.5 * pulse).toFixed(3) + ')' : 'rgba(224, 123, 26, 0.12)';
  g.beginPath(); g.arc(3.1, 0, 2, 0, Math.PI * 2); g.fill();
  g.fillStyle = live ? SENTRY.amber : '#5a3410';
  g.beginPath(); g.arc(3.1, 0, 0.9, 0, Math.PI * 2); g.fill();
  // Muzzle flash from the barrel that fired.
  if (o.flash > 0) {
    var fx = 11.6, fy = o.barrel * 2.7, f = o.flash;
    g.globalCompositeOperation = 'lighter';
    var mg = g.createRadialGradient(fx, fy, 0, fx, fy, 7 * f + 2);
    mg.addColorStop(0, 'rgba(255, 250, 235, ' + f.toFixed(3) + ')');
    mg.addColorStop(0.4, 'rgba(255, 179, 71, ' + (0.8 * f).toFixed(3) + ')');
    mg.addColorStop(1, 'rgba(224, 123, 26, 0)');
    g.fillStyle = mg;
    g.beginPath(); g.arc(fx, fy, 7 * f + 2, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255, 240, 210, ' + (0.9 * f).toFixed(3) + ')';
    g.beginPath(); g.moveTo(fx, fy - 1.6 * f); g.lineTo(fx + 11 * f, fy); g.lineTo(fx, fy + 1.6 * f); g.closePath(); g.fill();
    g.globalCompositeOperation = 'source-over';
  }
  g.restore();
}
