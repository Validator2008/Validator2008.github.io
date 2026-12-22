/*
 * Shard Drift — alien ship looks. One entry per type in Sim.TUNING.alien.types
 * (gameplay settings live there). Each look has its colours (debris, trail,
 * the cockpit's far dot), a display name, and a painter that draws the ship
 * seen from above at the origin, nose along +x, within about 20 px.
 *
 * paintAlienShip(g, a, t, reducedMotion): a is the sim's alien (type, age,
 * heading), t is the clock in seconds.
 */

const TAU = Math.PI * 2;

function circle(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
}

function glow(g, r0, r1, rgb, a) {
  var h = g.createRadialGradient(0, 0, r0, 0, 0, r1);
  h.addColorStop(0, 'rgba(' + rgb + ',' + a + ')');
  h.addColorStop(1, 'rgba(' + rgb + ',0)');
  g.fillStyle = h;
  circle(g, 0, 0, r1);
  g.fill();
}

// A lit cylinder seen end-on: dark rim, lighter top face.
function pod(g, x, y, r, dark, mid, edge) {
  var f = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  f.addColorStop(0, mid);
  f.addColorStop(1, dark);
  g.fillStyle = f;
  circle(g, x, y, r);
  g.fill();
  g.strokeStyle = edge;
  g.lineWidth = 0.9;
  g.stroke();
}

// ── Architect: a cluster of dark drum modules with cyan and ember rings ─────
function paintArchitect(g, a, t, rm) {
  glow(g, 4, 28, '70, 150, 255', 0.3);
  g.rotate(rm ? 0.4 : a.age * 0.45);
  var dark = '#0d1424', mid = '#2e4366', edge = '#5a7aa8';
  // Side drums.
  pod(g, -9, -8, 6, dark, mid, edge);
  pod(g, 9, -7, 6.2, dark, mid, edge);
  pod(g, -1, 11, 7, dark, mid, edge);
  pod(g, 11, 6, 4.4, dark, mid, edge);
  // Main drum.
  pod(g, -1, -1, 9.5, dark, '#3a5480', edge);
  var pulse = rm ? 1 : 0.75 + 0.25 * Math.sin(t * 3);
  g.lineCap = 'round';
  // Broken cyan ring on the main drum.
  g.strokeStyle = 'rgba(110, 215, 255,' + (0.7 + 0.3 * pulse) + ')';
  g.lineWidth = 1.6;
  for (var i = 0; i < 3; i++) {
    g.beginPath();
    g.arc(-1, -1, 6, i * TAU / 3 + 0.25, i * TAU / 3 + 1.75);
    g.stroke();
  }
  g.fillStyle = '#8fe6ff';
  for (i = 0; i < 6; i++) {
    var an = i * TAU / 6 + 0.5;
    circle(g, -1 + Math.cos(an) * 8.2, -1 + Math.sin(an) * 8.2, 0.7);
    g.fill();
  }
  // Dashed ring on the lower drum.
  g.strokeStyle = 'rgba(110, 215, 255, 0.75)';
  g.lineWidth = 1.1;
  g.setLineDash([2, 1.6]);
  circle(g, -1, 11, 4.3);
  g.stroke();
  g.setLineDash([]);
  // Ember arcs and lamps on the side drums.
  g.strokeStyle = 'rgba(255, 110, 60,' + (0.6 + 0.4 * pulse) + ')';
  g.lineWidth = 1.2;
  g.beginPath(); g.arc(-9, -8, 3.6, 0.4, 2.2); g.stroke();
  g.beginPath(); g.arc(9, -7, 3.8, 0.9, 2.7); g.stroke();
  g.fillStyle = '#ff7a4a';
  circle(g, -10, -9, 1); g.fill();
  circle(g, 10, -8, 1); g.fill();
  // Mast.
  g.strokeStyle = '#c9d6ea';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(-1, -1); g.lineTo(-3, -14); g.stroke();
  g.fillStyle = '#e8f2ff';
  circle(g, -3, -14.5, 1.1); g.fill();
}

// ── Hunter: a black dagger hull with pincer blades, serrated wings, red
// slit eyes and twin exhausts. Its pincers glow and a plasma orb swells
// between them while it charges a bolt.
function paintHunter(g, a, t, rm) {
  var charge = a.charge > 0 && a.chargeTotal ? 1 - a.charge / a.chargeTotal : 0;
  var hunting = a.mode === 'stalk' || a.mode === 'evade';
  var throb = rm ? 0.5 : 0.5 + 0.5 * Math.sin(t * (hunting ? 9 : 4));
  glow(g, 3, 28 + charge * 6, '255, 30, 50', 0.22 + 0.12 * throb + charge * 0.3);
  g.rotate(a.heading);
  g.lineJoin = 'miter';
  var edge = '#a3202e';

  // Serrated swept wings.
  [-1, 1].forEach(function (s) {
    var wing = g.createLinearGradient(0, 0, -15, s * 18);
    wing.addColorStop(0, '#4a121a');
    wing.addColorStop(1, '#1c1c22');
    g.fillStyle = wing;
    g.strokeStyle = edge;
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(1, s * 4.5);
    g.lineTo(-16, s * 19);
    g.lineTo(-13, s * 14.5);
    g.lineTo(-15.5, s * 13);
    g.lineTo(-11.5, s * 10);
    g.lineTo(-13.5, s * 8);
    g.lineTo(-9, s * 4);
    g.closePath();
    g.fill(); g.stroke();
    g.strokeStyle = '#ff2236';
    g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(-1, s * 5.5); g.lineTo(-14, s * 17); g.stroke();
  });

  // Pincer blades reaching past the nose.
  [-1, 1].forEach(function (s) {
    g.fillStyle = '#2e2e36';
    g.strokeStyle = edge;
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(0, s * 5);
    g.quadraticCurveTo(10, s * 12, 19, s * 7.5);
    g.lineTo(13.5, s * 6.2);
    g.quadraticCurveTo(8, s * 7.5, 3, s * 3);
    g.closePath();
    g.fill(); g.stroke();
    g.strokeStyle = 'rgba(255, 40, 60,' + (0.55 + 0.45 * Math.max(throb * 0.6, charge)) + ')';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(3, s * 6); g.quadraticCurveTo(10, s * 10.5, 17.5, s * 7.6); g.stroke();
    g.fillStyle = 'rgba(255, 120, 130,' + (0.6 + 0.4 * charge) + ')';
    circle(g, 19, s * 7.5, 1.1 + charge * 0.9); g.fill();
  });

  // Dagger hull.
  var body = g.createLinearGradient(-10, -6, 14, 6);
  body.addColorStop(0, '#16161b');
  body.addColorStop(0.55, '#45454f');
  body.addColorStop(1, '#1a1a20');
  g.fillStyle = body;
  g.strokeStyle = '#3c3c46';
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(16, 0);
  g.lineTo(3, -6);
  g.lineTo(-11, -4.2);
  g.lineTo(-8, 0);
  g.lineTo(-11, 4.2);
  g.lineTo(3, 6);
  g.closePath();
  g.fill(); g.stroke();
  // Spine and seams.
  g.strokeStyle = '#ff2236';
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(13, 0); g.lineTo(-6, 0);
  g.moveTo(3, -4.6); g.lineTo(-8, -3.2);
  g.moveTo(3, 4.6); g.lineTo(-8, 3.2);
  g.stroke();
  // Slit eyes.
  g.fillStyle = 'rgba(255, 60, 70,' + (0.75 + 0.25 * throb) + ')';
  [-1, 1].forEach(function (s) {
    g.beginPath();
    g.moveTo(10.5, s * 0.9); g.lineTo(5.5, s * 3.4); g.lineTo(6.5, s * 1.4);
    g.closePath(); g.fill();
  });
  // Twin exhausts.
  var ex = rm ? 0.8 : 0.6 + 0.4 * Math.sin(t * 25);
  g.fillStyle = 'rgba(255, 70, 50,' + ex + ')';
  circle(g, -11, -2.4, 1.3); g.fill();
  circle(g, -11, 2.4, 1.3); g.fill();

  // Charging plasma between the pincers.
  if (charge > 0) {
    var R = 1.5 + charge * 4.5;
    var orb = g.createRadialGradient(20, 0, 0, 20, 0, R * 2.2);
    orb.addColorStop(0, 'rgba(255, 235, 240, 1)');
    orb.addColorStop(0.35, 'rgba(255, 60, 80, 0.9)');
    orb.addColorStop(1, 'rgba(255, 30, 50, 0)');
    g.fillStyle = orb;
    circle(g, 20, 0, R * 2.2); g.fill();
  }
}

// The Hunter's bolt at the origin: a red plasma orb with a streak behind it.
export function paintBolt(g, b, t, rm) {
  var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1, ux = b.vx / sp, uy = b.vy / sp;
  var pulse = rm ? 1 : 0.85 + 0.15 * Math.sin(t * 30);
  g.save();
  g.lineCap = 'round';
  var tail = g.createLinearGradient(0, 0, -ux * 22, -uy * 22);
  tail.addColorStop(0, 'rgba(255, 60, 80, 0.85)');
  tail.addColorStop(1, 'rgba(255, 30, 50, 0)');
  g.strokeStyle = tail;
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(-ux * 22, -uy * 22); g.stroke();
  var h = g.createRadialGradient(0, 0, 0, 0, 0, 11 * pulse);
  h.addColorStop(0, 'rgba(255, 240, 245, 1)');
  h.addColorStop(0.3, 'rgba(255, 70, 90, 0.95)');
  h.addColorStop(1, 'rgba(255, 30, 50, 0)');
  g.fillStyle = h;
  circle(g, 0, 0, 11 * pulse); g.fill();
  g.fillStyle = '#ffffff';
  circle(g, 0, 0, 2.2); g.fill();
  g.restore();
}

// ── The Saboteur's proximity mine ───────────────────────────────────────────
// A spider-like mine: six angular, dark mauve claw plates with red seams
// round a domed hub, and a lamp at its heart. Drawn from a 140-unit design
// (legs reach 51 from the centre), scaled down to MINE_SCALE.
// m: the sim's mine; lit: its lamp is on this instant (the sim's mineLit,
// on the shared clock); awake: woken (red) rather than asleep (yellow);
// wake: the wake radius, drawn as a faint dashed circle round a sleeping
// mine while its lamp flashes; t: seconds; rm: reduced motion (the lamp
// then glows steadily and nothing turns).
var MINE_SCALE = 0.28;                 // legs reach about 14 units
var MINE_LEG = [[-9, -17], [-16, -32], [-8, -47], [0, -51], [-2, -34], [7, -23], [9, -17]];
var MINE_SEAM = [[-6, -23], [-10, -32], [-5, -39]];
function polyPath(g, pts, close) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (var i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (close) g.closePath();
}
export function paintMine(g, m, lit, awake, wake, t, rm) {
  var on = rm ? 0.75 : lit ? 1 : 0.2;
  // Lamp colours: [glow rgb, core, centre].
  var lamp = awake ? ['255, 84, 54', '#ff5436', '#ffe5ab'] : ['255, 205, 60', '#ffc73a', '#fff6cf'];
  g.save();
  // The wake ring: a faint dashed circle on each yellow flash.
  if (!awake && on > 0.5 && wake) {
    g.strokeStyle = 'rgba(247, 121, 77, ' + (rm ? 0.12 : 0.22) + ')';
    g.lineWidth = 1;
    g.setLineDash([3, 6]);
    circle(g, 0, 0, wake); g.stroke();
    g.setLineDash([]);
  }
  g.scale(MINE_SCALE, MINE_SCALE);
  // Glow: the design's red haze, brightened by the lamp.
  var haze = g.createRadialGradient(0, 0, 0, 0, 0, 63);
  haze.addColorStop(0, 'rgba(255, 97, 59, ' + (0.3 * (0.5 + 0.5 * on)) + ')');
  haze.addColorStop(1, 'rgba(255, 97, 59, 0)');
  g.fillStyle = haze;
  circle(g, 0, 0, 63); g.fill();
  if (on > 0.5) glow(g, 10, awake ? 70 : 52, lamp[0], 0.45 * on);
  // Claw plates, turning slowly (fast once awake).
  g.save();
  g.rotate(rm ? 0 : t * (awake ? 4 : 0.35) + m.id);
  g.lineJoin = 'round';
  for (var i = 0; i < 6; i++) {
    g.save();
    g.rotate(i * TAU / 6);
    g.fillStyle = '#54434a';
    g.strokeStyle = '#a27e76';
    g.lineWidth = 1.5;
    polyPath(g, MINE_LEG, true); g.fill(); g.stroke();
    g.strokeStyle = awake && on > 0.5 ? '#ffb08a' : '#ff6946';
    g.lineWidth = 2;
    polyPath(g, MINE_SEAM, false); g.stroke();
    g.restore();
  }
  g.restore();
  // Hub and lamp.
  g.fillStyle = '#392f35'; g.strokeStyle = '#a08075'; g.lineWidth = 2;
  circle(g, 0, 0, 24); g.fill(); g.stroke();
  g.fillStyle = '#601f26'; g.strokeStyle = awake ? '#ff643e' : '#e0a040'; g.lineWidth = 2;
  circle(g, 0, 0, 16); g.fill(); g.stroke();
  g.globalAlpha = 0.3 + 0.7 * on;
  g.fillStyle = lamp[1];
  circle(g, 0, 0, 10); g.fill();
  g.fillStyle = lamp[2];
  circle(g, 0, 0, 5); g.fill();
  g.restore();
}

// ── Specter: a glowing violet dart, forked tail, wavering like a mirage ────
function paintSpecter(g, a, t, rm) {
  var shimmer = rm ? 1 : 0.72 + 0.28 * Math.sin(t * 2.3) * Math.sin(t * 5.1 + 1);
  glow(g, 3, 30, '190, 90, 255', 0.38 * shimmer + 0.1);
  g.rotate(a.heading);
  g.globalAlpha *= 0.65 + 0.35 * shimmer;
  // Nose beam.
  var beam = g.createLinearGradient(12, 0, 26, 0);
  beam.addColorStop(0, 'rgba(240, 200, 255, 0.8)');
  beam.addColorStop(1, 'rgba(200, 120, 255, 0)');
  g.fillStyle = beam;
  g.beginPath(); g.moveTo(12, -1.5); g.lineTo(26, 0); g.lineTo(12, 1.5); g.closePath(); g.fill();
  g.lineJoin = 'round';
  var hull = g.createLinearGradient(0, -7, 0, 7);
  hull.addColorStop(0, '#f1d8ff');
  hull.addColorStop(0.5, '#b57bff');
  hull.addColorStop(1, '#5b2a9e');
  g.fillStyle = hull;
  g.strokeStyle = 'rgba(250, 230, 255, 0.85)';
  g.lineWidth = 0.9;
  // Forked tail prongs.
  [-1, 1].forEach(function (s) {
    g.beginPath();
    g.moveTo(-2, s * 1.5);
    g.lineTo(-17, s * 4.5);
    g.quadraticCurveTo(-19, s * 6.5, -17, s * 7.5);
    g.lineTo(-1, s * 6);
    g.closePath();
    g.fill(); g.stroke();
  });
  // Body teardrop.
  g.beginPath();
  g.moveTo(13, 0);
  g.quadraticCurveTo(11, -6, 0, -6.5);
  g.quadraticCurveTo(-5, -5, -6, 0);
  g.quadraticCurveTo(-5, 5, 0, 6.5);
  g.quadraticCurveTo(11, 6, 13, 0);
  g.closePath();
  g.fill(); g.stroke();
  // Dome and lights.
  g.fillStyle = 'rgba(120, 60, 200, 0.8)';
  circle(g, 1, 0, 3.2); g.fill();
  g.strokeStyle = 'rgba(255, 240, 255, 0.7)';
  circle(g, 1, 0, 3.2); g.stroke();
  g.fillStyle = '#ff9cff';
  circle(g, 5, -3.6, 1); g.fill();
  g.fillStyle = '#9ff4ff';
  circle(g, -3, 4.8, 0.9); g.fill();
  g.fillStyle = '#ffffff';
  circle(g, 12.5, 0, 1.3); g.fill();
}

// ── Saboteur: an orange four-armed cross round a domed hub ─────────────────
function paintSaboteur(g, a, t, rm) {
  glow(g, 4, 27, '255, 170, 40', 0.24);
  g.rotate(rm ? Math.PI / 4 : a.age * 0.7 + Math.PI / 4);
  g.lineJoin = 'round';
  for (var i = 0; i < 4; i++) {
    g.save();
    g.rotate(i * TAU / 4);
    // Arm: broad, widening to a paler tip.
    var arm = g.createLinearGradient(4, 0, 19, 0);
    arm.addColorStop(0, '#c86f10');
    arm.addColorStop(0.65, '#f4a12a');
    arm.addColorStop(1, '#dcc887');
    g.fillStyle = arm;
    g.strokeStyle = '#6b3d08';
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(4, -3);
    g.lineTo(15, -4.2);
    g.quadraticCurveTo(20, -3.5, 19.5, 0);
    g.quadraticCurveTo(20, 3.5, 15, 4.2);
    g.lineTo(4, 3);
    g.closePath();
    g.fill(); g.stroke();
    // Panel ridges.
    g.strokeStyle = 'rgba(110, 60, 8, 0.8)';
    g.lineWidth = 0.7;
    g.beginPath();
    for (var k = 0; k < 3; k++) { g.moveTo(7 + k * 2.6, -2.8); g.lineTo(7 + k * 2.6, -1); }
    g.stroke();
    g.fillStyle = '#5f6670';
    g.fillRect(14.5, 1, 2.2, 1.6);
    g.restore();
  }
  // Hub.
  pod(g, 0, 0, 7, '#a65a08', '#f6ad3c', '#6b3d08');
  // Red target marks.
  g.strokeStyle = '#ff2e2e';
  g.lineWidth = 0.9;
  circle(g, 0, 0, 2.2); g.stroke();
  g.fillStyle = '#ff3a3a';
  for (i = 0; i < 4; i++) {
    var an = i * TAU / 4 + Math.PI / 4;
    g.save();
    g.rotate(an);
    g.fillRect(3.6, -0.8, 1.6, 1.6);
    g.restore();
  }
  // Green eyes and the yellow lamp.
  var blink = rm ? 1 : (Math.sin(t * 1.7) > 0.96 ? 0.2 : 1);
  g.fillStyle = 'rgba(80, 255, 110,' + blink + ')';
  circle(g, -2.2, 5.4, 1.1); g.fill();
  circle(g, 2.2, 5.4, 1.1); g.fill();
  var lamp = rm ? 1 : 0.6 + 0.4 * Math.sin(t * 4);
  g.fillStyle = 'rgba(255, 200, 40,' + lamp + ')';
  circle(g, 0, -5.6, 1.4); g.fill();
}

// ── Scavenger: a chrome saucer with a glass dome, a green pilot and claws ──
// The Scavenger's two colour schemes: greenish yellow while empty, dark red
// with a stolen buoy aboard (a.load blends between them, 0..1).
var SCAV = {
  empty:  { glow: [200, 240, 60], rim: [205, 245, 70], port: [214, 255, 74], claw: [138, 146, 96], tip: [226, 236, 170],
            disc0: [232, 238, 196], disc1: [150, 158, 92], disc2: [50, 54, 30], beacon: [220, 255, 80] },
  loaded: { glow: [200, 30, 30], rim: [255, 64, 48], port: [255, 72, 56], claw: [110, 40, 40], tip: [220, 120, 110],
            disc0: [200, 96, 96], disc1: [120, 26, 26], disc2: [40, 6, 6], beacon: [255, 60, 40] }
};
function scavColor(key, k, alpha) {
  var c0 = SCAV.empty[key], c1 = SCAV.loaded[key];
  var c = [0, 1, 2].map(function (i) { return Math.round(c0[i] + (c1[i] - c0[i]) * k); });
  return alpha == null ? 'rgb(' + c.join(',') + ')' : 'rgba(' + c.join(',') + ',' + alpha + ')';
}

function paintScavenger(g, a, t, rm) {
  var k = a.load || 0;
  glow(g, 4, 27, scavColor('glow', k).slice(4, -1), 0.26 + 0.14 * k);
  g.rotate(a.heading);
  // Claw arms reaching out either side (clamped shut on a stolen buoy).
  g.lineCap = 'round';
  var reach = rm ? 0 : Math.sin(t * 2.4) * 1.2 * (1 - k);
  [-1, 1].forEach(function (s) {
    var hx = 5 + reach, hy = s * (19.5 - 4 * k);
    g.strokeStyle = scavColor('claw', k);
    g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(-1, s * 12); g.lineTo(1.5, s * 16.5); g.lineTo(hx, hy); g.stroke();
    g.strokeStyle = scavColor('tip', k);
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(hx, hy); g.lineTo(hx + 3, hy - s * 0.6);
    g.moveTo(hx, hy); g.lineTo(hx + 2.2, hy + s * 2);
    g.stroke();
  });
  // Disc.
  var disc = g.createRadialGradient(-4, -4, 2, 0, 0, 14.5);
  disc.addColorStop(0, scavColor('disc0', k));
  disc.addColorStop(0.6, scavColor('disc1', k));
  disc.addColorStop(1, scavColor('disc2', k));
  g.fillStyle = disc;
  circle(g, 0, 0, 14.5); g.fill();
  g.strokeStyle = '#1f2228';
  g.lineWidth = 1;
  g.stroke();
  // Rim band and portholes, turning.
  g.strokeStyle = scavColor('rim', k, 0.9);
  g.lineWidth = 1.2;
  circle(g, 0, 0, 9.6); g.stroke();
  var spin = rm ? 0 : a.age * 1.8;
  g.fillStyle = scavColor('port', k);
  for (var i = 0; i < 8; i++) {
    var an = spin + i * TAU / 8;
    circle(g, Math.cos(an) * 12.3, Math.sin(an) * 12.3, 1.35); g.fill();
  }
  // Glass dome with the pilot.
  var dome = g.createRadialGradient(-2, -2, 1, 0, 0, 7.5);
  dome.addColorStop(0, 'rgba(210, 225, 245, 0.55)');
  dome.addColorStop(1, 'rgba(60, 70, 95, 0.75)');
  g.fillStyle = dome;
  circle(g, 0, 0, 7.5); g.fill();
  var blob = g.createRadialGradient(-1, -1, 0.5, 0, 0, 5);
  blob.addColorStop(0, '#d4ff9a');
  blob.addColorStop(1, '#4fd12a');
  g.fillStyle = blob;
  circle(g, 0.5, 0, 4.6); g.fill();
  g.fillStyle = '#ffb52a';
  circle(g, 2.4, -1.6, 0.95); g.fill();
  circle(g, 2.4, 1.6, 0.95); g.fill();
  g.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  g.lineWidth = 0.8;
  g.beginPath(); g.arc(0, 0, 6.3, 3.6, 4.6); g.stroke();
  // Antenna tip.
  var beacon = rm ? 1 : 0.5 + 0.5 * Math.sin(t * (6 + 6 * k));
  g.fillStyle = scavColor('beacon', k, beacon);
  circle(g, -1.5, -1.5, 0.9); g.fill();
}

// The tractor beam from a Scavenger at the origin to a buoy at (dx, dy): a
// widening cone of light with rings running back towards the ship, and a
// glow wrapped round the buoy.
export function paintTractorBeam(g, dx, dy, t, rm) {
  var d = Math.sqrt(dx * dx + dy * dy) || 1, ang = Math.atan2(dy, dx);
  g.save();
  g.rotate(ang);
  g.globalCompositeOperation = 'lighter';
  var cone = g.createLinearGradient(0, 0, d, 0);
  cone.addColorStop(0, 'rgba(214, 255, 74, 0.55)');
  cone.addColorStop(1, 'rgba(214, 255, 74, 0.18)');
  g.fillStyle = cone;
  g.beginPath();
  g.moveTo(8, -3); g.lineTo(d, -15); g.lineTo(d, 15); g.lineTo(8, 3); g.closePath();
  g.fill();
  // Rings drifting inwards.
  g.strokeStyle = 'rgba(230, 255, 140, 0.7)';
  g.lineWidth = 1.2;
  for (var i = 0; i < 4; i++) {
    var u = rm ? (i + 0.5) / 4 : 1 - (((t * 1.6) + i / 4) % 1);
    var x = 8 + (d - 8) * u, h = 3 + 12 * u;
    g.globalAlpha = 0.3 + 0.7 * u;
    g.beginPath(); g.ellipse(x, 0, 1.6 + 2 * u, h, 0, 0, TAU); g.stroke();
  }
  g.globalAlpha = 1;
  // Glow round the buoy.
  var pulse = rm ? 1 : 0.8 + 0.2 * Math.sin(t * 9);
  var wrap = g.createRadialGradient(d, 0, 6, d, 0, 26);
  wrap.addColorStop(0, 'rgba(230, 255, 120, ' + (0.5 * pulse) + ')');
  wrap.addColorStop(1, 'rgba(214, 255, 74, 0)');
  g.fillStyle = wrap;
  circle(g, d, 0, 26); g.fill();
  g.restore();
}

// Colours: body/light/core feed debris and trail; dot is the cockpit's far
// dot; rgb is the glow used by the hit flash and trail.
export const ALIEN_LOOKS = {
  architect: { name: 'Architect', body: '#2e4366', light: '#8fe6ff', core: '#ff7a4a', dot: '#6fd3ff', paint: paintArchitect },
  hunter:    { name: 'Hunter',    body: '#1b1b21', light: '#ff5a66', core: '#ff2b3a', dot: '#ff4b5a', paint: paintHunter },
  specter:   { name: 'Specter',   body: '#b57bff', light: '#f1d8ff', core: '#ff9cff', dot: '#c48bff', paint: paintSpecter },
  saboteur:  { name: 'Saboteur',  body: '#f4a12a', light: '#ffd27a', core: '#50ff6e', dot: '#ffae3a', paint: paintSaboteur },
  scavenger: { name: 'Scavenger', body: '#8a909c', light: '#d6ff4a', core: '#7dff4a', dot: '#d6ff4a', paint: paintScavenger,
               // With a stolen buoy aboard (debris, trail and cockpit dot).
               loaded: { body: '#6e1a1a', light: '#ff4838', core: '#ff2a1a', dot: '#ff4838' } }
};

export function alienLook(type) {
  return ALIEN_LOOKS[type] || ALIEN_LOOKS.scavenger;
}

export function paintAlienShip(g, a, t, reducedMotion) {
  g.save();
  alienLook(a.type).paint(g, a, t, reducedMotion);
  g.restore();
}
