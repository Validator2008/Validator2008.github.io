/*
 * Shard Drift — cockpit view: a live first-person view from the ship,
 * drawn on its own canvas under the arena (same width, 20% of its height).
 *
 * The camera sits at the ship's centre, a little above the plane the game is
 * played in, and looks along the ship's nose. Every object is drawn where it
 * really is relative to the ship:
 *   - Bearing: an object straight ahead is at the centre, one at 90° to the
 *     side is at the panel's edge. The panel shows the whole front half.
 *   - Distance: apparent size falls off as 1 / distance, and because the eye
 *     is above the plane, near objects sit lower and far ones close in on
 *     the horizon.
 *   - Projection: a Panini projection (d = 1), which keeps round objects
 *     round across the whole 180° field. That matters on a panel this wide
 *     and short; a flat-lens projection would smear objects near the edges.
 *   - Wraparound: the arena wraps, so each object is shown at its nearest
 *     copy. Objects fade out with distance and are gone by half the arena's
 *     height. The nearest copy can only switch past that distance, so
 *     nothing pops in or out.
 *
 * Stars and the warm nebula glow are infinitely far away: they move only
 * when the ship turns. Rocks are lit by that same nebula "sun", so their lit
 * side swings round as the ship turns.
 *
 * The artwork for rocks, the alien, buoys, pickups, halo diamonds and
 * missiles is the game's own (passed in as `art`), so both views match.
 * This module has no imports, so its projection can be checked under Node.
 */

// Bearing or angle difference wrapped into (-π, π].
export function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

// ── Camera and projection ────────────────────────────────────────────────
// opts: W, H (arena size), wrapDelta (the sim's shortest delta on a wrapping
// axis), width, height (panel, in panel units), eye (camera height above
// the plane), horizon (horizon line, panel units from the top), fogNear,
// fogFar (fade-out range, arena units).
export function createCamera(opts) {
  var W = opts.W, H = opts.H, wrapDelta = opts.wrapDelta;
  var cw = opts.width, ch = opts.height;
  var K = cw / 4;                 // Panini scale: ±90° lands on the panel edges
  var eye = opts.eye, horizon = opts.horizon;
  var fogNear = opts.fogNear, fogFar = opts.fogFar;
  var HALF = Math.PI / 2;
  var LIM = Math.PI - 0.2;        // keep tan(θ/2) finite for edge-on objects
  var RMAX = cw * 2;              // largest radius drawn (very close objects)
  var cam = { x: 0, y: 0, a: 0, cos: 1, sin: 0 };

  function set(x, y, a) {
    cam.x = x; cam.y = y; cam.a = a;
    cam.cos = Math.cos(a); cam.sin = Math.sin(a);
  }

  // Horizontal panel offset of bearing θ (0 = centre, ±π/2 = edges).
  function px(theta) { return 2 * K * Math.tan(theta / 2); }
  // Vertical stretch at bearing θ. Equals the horizontal scale, which is
  // what keeps small objects round.
  function sv(theta) { return 2 / (1 + Math.cos(theta)); }

  // Camera frame of the nearest copy of a world point: f ahead, l to the
  // right (canvas angles grow clockwise, so +90° from the nose is right).
  function toCam(wx, wy) {
    var dx = wrapDelta(wx - cam.x, W), dy = wrapDelta(wy - cam.y, H);
    return { f: dx * cam.cos + dy * cam.sin, l: -dx * cam.sin + dy * cam.cos };
  }

  // A point in the camera frame, z above the plane → panel position and
  // pixels per arena unit at that distance. null when behind the view.
  function projectCam(f, l, z) {
    var theta = Math.atan2(l, f);
    if (Math.abs(theta) >= HALF + 0.05) return null;
    var rho = Math.sqrt(f * f + l * l);
    var dz = (z || 0) - eye;
    var dist = Math.sqrt(rho * rho + dz * dz);
    var s = sv(theta);
    var tanPhi = clamp(dz / Math.max(rho, 0.001), -3, 3);
    return {
      x: cw / 2 + px(theta),
      y: horizon - K * tanPhi * s,
      ppu: K * s / Math.max(dist, 0.001),
      rho: rho, dist: dist, theta: theta
    };
  }

  function point(wx, wy, z) {
    var c = toCam(wx, wy);
    return projectCam(c.f, c.l, z);
  }

  // A ball of radius R whose centre is z above the plane. Its horizontal
  // extent is exact: the two bearings that graze the ball. Returns the
  // circle to draw, or null when none of it is in view.
  function sphere(wx, wy, z, R) {
    var c = toCam(wx, wy);
    return sphereCam(c.f, c.l, z, R);
  }
  function sphereCam(f, l, z, R) {
    var rho = Math.sqrt(f * f + l * l);
    var dz = (z || 0) - eye;
    var dist = Math.sqrt(rho * rho + dz * dz);
    var theta = Math.atan2(l, f);
    var alpha = Math.asin(Math.min(R / Math.max(dist, 1e-6), 0.98));
    var t1 = theta - alpha, t2 = theta + alpha;
    if (t1 >= HALF || t2 <= -HALF) return null;
    var x1 = px(clamp(t1, -LIM, LIM)), x2 = px(clamp(t2, -LIM, LIM));
    var x = (x1 + x2) / 2, r = (x2 - x1) / 2;
    if (r > RMAX) {
      // Very close and off to one side: keep the edge that faces the
      // centre where it really is.
      if (x1 > -cw / 2) x = x1 + RMAX;
      else if (x2 < cw / 2) x = x2 - RMAX;
      else x = 0;
      r = RMAX;
    }
    var tc = clamp(theta, -HALF, HALF);
    var tanPhi = clamp(dz / Math.max(rho, 0.001), -3, 3);
    var y = horizon - K * tanPhi * sv(tc);
    if (y - r > ch || y + r < 0) return null;
    return { x: cw / 2 + x, y: y, r: r, rho: rho, dist: dist, theta: theta, inside: dist <= R };
  }

  // Opacity by distance: full near, smoothly gone by fogFar.
  function fog(rho) {
    if (rho <= fogNear) return 1;
    if (rho >= fogFar) return 0;
    var u = (rho - fogNear) / (fogFar - fogNear);
    return 1 - u * u * (3 - 2 * u);
  }

  return {
    set: set, toCam: toCam, projectCam: projectCam, point: point,
    sphere: sphere, sphereCam: sphereCam, fog: fog, px: px, sv: sv,
    K: K, eye: eye, horizon: horizon, width: cw, height: ch, state: cam
  };
}

// Earliest object a shot fired now would hit, assuming straight flight:
// { kind, obj, t } or null. Uses the same rule as the simulation (shot
// radius plus the object's hit radius), from the muzzle, with the shot's
// inherited ship velocity and the target's own drift.
export function predictShotTarget(run, T, wrapDelta) {
  var s = run.ship, st = T.shots;
  if (!s || !s.alive) return null;
  var W = T.arena.width, H = T.arena.height;
  var cos = Math.cos(s.angle), sin = Math.sin(s.angle);
  var mx = s.x + cos * st.muzzleOffset, my = s.y + sin * st.muzzleOffset;
  var vx = cos * st.speed + s.vx * st.inheritVelocity, vy = sin * st.speed + s.vy * st.inheritVelocity;
  var best = null;
  // Under Chrono Drive the world moves at its slowed pace.
  var pw = run.power, pd = pw && pw.active > 0 && T.power ? T.power.designs[pw.design] : null;
  var ws = pd && pd.worldScale != null ? pd.worldScale : 1;
  function test(kind, obj, ovx, ovy, R) {
    var qx = wrapDelta(obj.x - mx, W), qy = wrapDelta(obj.y - my, H);
    var wx = ovx * ws - vx, wy = ovy * ws - vy;
    var ww = wx * wx + wy * wy;
    var t = ww > 0 ? clamp(-(qx * wx + qy * wy) / ww, 0, st.life) : 0;
    var cx = qx + wx * t, cy = qy + wy * t;
    var rr = R + st.radius;
    if (cx * cx + cy * cy > rr * rr) return;
    if (!best || t < best.t) best = { kind: kind, obj: obj, t: t };
  }
  for (var i = 0; i < run.rocks.length; i++) {
    var r = run.rocks[i];
    if (!r.dead) test('rock', r, r.vx, r.vy, r.radius * T.rocks.hitScale);
  }
  var a = run.alien;
  if (a && a.x >= 0 && a.x <= W && a.y >= 0 && a.y <= H) test('alien', a, a.vx, a.vy, a.hitRadius);
  for (i = 0; i < run.buoys.length; i++) {
    var b = run.buoys[i];
    if (!b.dead) test('buoy', b, 0, 0, T.buoy.hitRadius);
  }
  var mines = run.mines || [];
  for (i = 0; i < mines.length; i++) {
    var mn = mines[i];
    if (!mn.dead) test('mine', mn, mn.vx, mn.vy, T.alien.mines.hitRadius);
  }
  return best;
}

// ── The view ─────────────────────────────────────────────────────────────
// opts: canvas, W, H, T (sim tuning), wrapDelta, haloPositions, COLORS,
// MATERIALS (rock types; their dot colour), ALIEN_LOOKS (alien types; their dot colour),
// art: { rock(g, rock, light), alien(g, a), bolt(g, b), mine(g, m), cloud(g, c), buoy(g, b), pickup(g, p),
//        gem(g, size), missile(g, flame) }. Each art function draws at the
// origin of g in arena units; the view sets up position and scale.
export function createCockpit(opts) {
  var canvas = opts.canvas, g = canvas.getContext('2d');
  var W = opts.W, H = opts.H, T = opts.T, COLORS = opts.COLORS, art = opts.art;
  var MATERIALS = opts.MATERIALS || {};
  var ALIEN_LOOKS = opts.ALIEN_LOOKS || {};
  var CW = W, CH = Math.round(H * 0.2);                // 960 × 144
  var camera = createCamera({
    W: W, H: H, wrapDelta: opts.wrapDelta, width: CW, height: CH,
    eye: 8, horizon: Math.round(CH * 0.46),
    fogNear: 150, fogFar: Math.min(W, H) / 2
  });
  var K = camera.K, HZ = camera.horizon;
  var SUN = Math.atan2(-0.25 * H, -0.2 * W);            // the nebula glow's direction (see drawBackground)
  var SUN_TAN = 0.18;                                    // its height above the plane (tan of elevation)
  var SUN_COS = 1 / Math.sqrt(1 + SUN_TAN * SUN_TAN), SUN_SIN = SUN_TAN * SUN_COS;
  var scale = 1;
  var cssWidth = CW;   // on-screen width, for text that must stay legible

  var stars = [];
  for (var i = 0; i < 320; i++) {
    var bright = Math.random();
    stars.push({
      psi: Math.random() * Math.PI * 2,
      tan: (Math.random() * 2 - 1) * 0.34,
      size: bright > 0.92 ? 1.6 : bright > 0.6 ? 1.1 : 0.7,
      alpha: 0.3 + bright * 0.6,
      tw: Math.random() * Math.PI * 2
    });
  }
  var noise = document.createElement('canvas');
  noise.width = 160; noise.height = 24;
  var noiseCtx = noise.getContext('2d');
  var noiseData = noiseCtx.createImageData(noise.width, noise.height);
  var noiseFresh = false;

  function resize(width, dpr) {
    if (!width) return;
    cssWidth = width;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(width * CH / CW * dpr);
    scale = canvas.width / CW;
  }
  // Text size multiplier, so labels stay at least ~7 CSS px on small screens.
  function textScale() { return Math.max(1, CW / cssWidth * 0.75); }

  // How the nebula sun lights a ball seen at absolute bearing `bearing`:
  // hx, hy place its brightest point (in ball radii, screen axes) and lit
  // is the share of the visible face in light (0 backlit, 1 fully lit).
  function lightFor(bearing) {
    var ts = wrapAngle(SUN - bearing);
    var nx = SUN_COS * Math.sin(ts), ny = SUN_SIN, nz = SUN_COS * Math.cos(ts);
    var hx = nx, hy = -ny;
    if (nz > 0) {
      // The sun is beyond the ball: only a rim on its side is lit.
      var len = Math.sqrt(hx * hx + hy * hy) || 1;
      hx = hx / len * (1 + 0.5 * nz);
      hy = hy / len * (1 + 0.5 * nz);
    } else {
      hx *= 0.9; hy *= 0.9;
    }
    return { hx: hx, hy: hy, lit: (1 - nz) / 2 };
  }

  // ── Scene ────────────────────────────────────────────────────────────
  function render(scene) {
    if (!canvas.width) return;
    var t = scene.time, rm = scene.reducedMotion;
    var run = scene.run;
    camera.set(scene.cam.x, scene.cam.y, scene.cam.a);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = COLORS.space;
    g.fillRect(0, 0, canvas.width, canvas.height);
    var sx = 0, sy = 0;
    if (scene.shake > 0.05 && !rm) {
      sx = (Math.random() - 0.5) * scene.shake * 1.2;
      sy = (Math.random() - 0.5) * scene.shake * 1.2;
    }
    g.setTransform(scale, 0, 0, scale, sx * scale, sy * scale);

    drawSky(t, rm, scene.sky);
    var items = [];
    if (run) collectRun(run, scene, items, t, rm);
    else collectRocks(scene.decoRocks, items);
    items.sort(function (a, b) { return b.d - a.d; });
    for (var i = 0; i < items.length; i++) drawItem(items[i], t, rm);
    if (run) drawInsideTints(run, scene);
    if (run && scene.chrono > 0.01) drawChronoView(scene.chrono, run, t, rm, scene.chronoPre || 0);
    if (run && scene.chronoEnter >= 0) drawBlackHoleView(scene.chronoEnter, t, rm);
    if (run && (scene.crush >= 0 || scene.crushWave >= 0)) drawCrushView(scene.crush, scene.crushWave, t, rm);
    if (run && (scene.phantom > 0.01 || scene.phantomSnap >= 0)) drawPhantomView(run, scene, t, rm);
    if (scene.chronoFlash > 0) tint('rgba(225, 252, 255, ' + ((rm ? 0.3 : 0.85) * scene.chronoFlash * scene.chronoFlash).toFixed(3) + ')');
    if (run && run.ship.alive && run.ship.ray && opts.ray) drawRayView(run, t, rm);
    drawCompass();
    if (run && run.ship.alive) drawGunsight(run, scene, t, rm);
    else if (!run) drawReticle('rgba(94, 240, 255, 0.45)');
    if (run) drawStatus(run, scene, t, rm);
    drawFrame();
    if (run && run.power) drawPower(run.power, run.ship.alive, t, rm);
    if (run && run.alien && run.alien.behavior === 'stalk') drawThreatWarning(run.alien, t, rm);
    if (run && opts.proximity) drawProximity(opts.proximity(run), t, rm);
  }

  function drawSky(t, rm, sky) {
    var a = camera.state.a;
    // The nebula glow: warm, soft, fixed in the sky.
    var ts = wrapAngle(SUN - a);
    if (Math.abs(ts) < Math.PI - 0.25) {
      var x = CW / 2 + camera.px(ts), y = HZ - K * SUN_TAN * camera.sv(clamp(ts, -1.5, 1.5));
      var glow = g.createRadialGradient(x, y, 2, x, y, 150);
      glow.addColorStop(0, 'rgba(255, 196, 140, 0.32)');
      glow.addColorStop(0.35, 'rgba(160, 82, 36, 0.16)');
      glow.addColorStop(1, 'rgba(60, 30, 30, 0)');
      g.fillStyle = glow;
      g.fillRect(x - 150, y - 150, 300, 300);
      g.fillStyle = 'rgba(255, 236, 214, 0.85)';
      g.beginPath();
      g.arc(x, y, 1.8, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#dfe8ff';
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var th = wrapAngle(s.psi - a);
      if (Math.abs(th) >= Math.PI / 2) continue;
      var sx = CW / 2 + camera.px(th), sy = HZ - K * s.tan * camera.sv(th);
      if (sy < 0 || sy > CH) continue;
      g.globalAlpha = s.alpha * (rm ? 0.85 : 0.75 + 0.25 * Math.sin(t * 1.3 + s.tw));
      g.fillRect(sx, sy, s.size, s.size);
    }
    g.globalAlpha = 1;
    if (sky) drawSkyBodies(sky, a, t, rm);
  }

  // The wave's planet or star (sky.js), infinitely far: it sits in the sky
  // at the bearing from the arena's middle to where it is drawn there, so
  // it swings across the view as the ship turns but never comes closer.
  function drawSkyBodies(sky, a, t, rm) {
    var list = sky.visible();
    for (var i = 0; i < list.length; i++) {
      var p = list[i], b = p.body.bounds;
      var th = wrapAngle(Math.atan2(p.y - H / 2, p.x - W / 2) - a);
      if (Math.abs(th) > Math.PI / 2 + 0.4) continue;
      var tc = clamp(th, -1.5, 1.5), sv = camera.sv(tc);
      var ext = Math.max(-b[0], -b[1], b[2], b[3]);
      var k = Math.min(0.3, 26 / ext) * sv;
      g.save();
      g.translate(CW / 2 + camera.px(th), HZ - K * 0.12 * sv);
      g.scale(k, k);
      sky.paint(g, p, p.alpha, t, rm);
      g.restore();
    }
  }

  // Draw list: { d: distance (far first), kind, o: object, p: projection, … }.
  function collectRocks(rocks, items) {
    for (var i = 0; i < rocks.length; i++) {
      var r = rocks[i];
      if (r.dead) continue;
      var p = camera.sphere(r.x, r.y, 0, r.radius);
      if (p) items.push({ d: p.dist, kind: 'rock', o: r, p: p, R: r.radius });
    }
  }

  function collectRun(run, scene, items, t, rm) {
    collectRocks(run.rocks, items);
    var p, i;
    var a = run.alien;
    if (a && a.x >= -a.radius && a.x <= W + a.radius && a.y >= -a.radius && a.y <= H + a.radius) {
      p = camera.sphere(a.x, a.y, 0, a.radius);
      if (p) items.push({ d: p.dist, kind: 'alien', o: a, p: p, R: a.radius });
    }
    for (i = 0; i < run.buoys.length; i++) {
      var b = run.buoys[i];
      p = camera.sphere(b.x, b.y, 0, T.buoy.radius);
      if (p) items.push({ d: p.dist, kind: 'buoy', o: b, p: p, R: T.buoy.radius });
    }
    var bob = rm ? 0 : Math.sin(t * 2.4) * 2;
    for (i = 0; i < run.shieldPickups.length; i++) {
      var sp = run.shieldPickups[i];
      p = camera.sphere(sp.x, sp.y, bob, T.shield.radius);
      if (p) items.push({ d: p.dist, kind: 'pickup', o: sp, p: p, R: T.shield.radius });
    }
    // Energy shards (every ship's runs).
    var shards = run.shards || [];
    for (i = 0; i < shards.length; i++) {
      p = camera.sphere(shards[i].x, shards[i].y, 0, 6);
      if (p && !p.inside) items.push({ d: p.dist, kind: 'shard', o: shards[i], p: p, R: 6 });
    }
    // The Talon's sentinels (scene.sentinels: { x, y, s (size), o }).
    var sens = scene.sentinels || [];
    for (i = 0; i < sens.length; i++) {
      var se = sens[i], R = 15 * se.s;
      p = camera.sphere(se.x, se.y, 0, R);
      if (p && !p.inside) items.push({ d: p.dist, kind: 'sentinel', o: se.o, p: p, R: R / se.s });
    }
    for (i = 0; i < run.shots.length; i++) {
      var s = run.shots[i];
      var c = camera.toCam(s.x, s.y);
      p = camera.projectCam(c.f, c.l, 0);
      if (p) items.push({ d: p.dist, kind: 'shot', o: s, p: p, c: c });
    }
    var bolts = run.bolts || [];
    for (i = 0; i < bolts.length; i++) {
      var bo = bolts[i];
      p = camera.sphere(bo.x, bo.y, 0, 8);
      if (p) items.push({ d: p.dist, kind: 'bolt', o: bo, p: p, R: 8 });
    }
    // The Saboteur's mines (drawn with their claw plates, so wider than they hit).
    var mines = run.mines || [];
    for (i = 0; i < mines.length; i++) {
      var mn = mines[i];
      p = camera.sphere(mn.x, mn.y, 0, 14);
      if (p && !p.inside) items.push({ d: p.dist, kind: 'mine', o: mn, p: p, R: 14 });
    }
    var clouds = run.clouds || [];
    for (i = 0; i < clouds.length; i++) {
      var cl = clouds[i];
      p = camera.sphere(cl.x, cl.y, 0, cl.radius);
      if (p && !p.inside) items.push({ d: p.dist, kind: 'cloud', o: cl, p: p, R: cl.radius });
    }
    var ms = run.missiles || [];
    for (i = 0; i < ms.length; i++) {
      var m = ms[i];
      var mc = camera.toCam(m.x, m.y);
      p = camera.projectCam(mc.f, mc.l, 0);
      if (p) items.push({ d: p.dist, kind: 'missile', o: m, p: p, c: mc });
    }
    if (run.ship.alive && run.ship.halo) {
      var hp = scene.haloPositions(run.ship);
      for (i = 0; i < hp.length; i++) {
        var hc = camera.toCam(hp[i].x, hp[i].y);
        p = camera.projectCam(hc.f, hc.l, 0);
        if (p) items.push({ d: p.dist, kind: 'gem', o: hp[i], p: p, c: hc });
      }
    }
    var parts = scene.particles;
    for (i = 0; i < parts.length; i++) {
      var q = parts[i];
      if (q.exhaust) continue;
      p = camera.point(q.x, q.y, 0);
      if (p) items.push({ d: p.dist, kind: 'particle', o: q, p: p });
    }
    for (i = 0; i < scene.missileBooms.length; i++) {
      var mb = scene.missileBooms[i], u = mb.t / 0.45;
      p = camera.sphere(mb.x, mb.y, 0, 8 + u * 34);
      if (p) items.push({ d: p.dist, kind: 'boom', o: mb, p: p, u: u });
    }
    // The nuke: its fire wall (sorted by how far the blast front is) and,
    // once the ship has left it, the fireball.
    var nk = scene.nuke;
    if (nk) {
      var fb = nk.st.fireball;
      if (fb && fb.R > 1 && fb.alpha > 0) {
        var fc = toCamPlain(nk.x, nk.y);
        p = camera.sphereCam(fc.f, fc.l, 0, fb.R);
        if (p && !p.inside) items.push({ d: p.dist, kind: 'fireball', o: nk, p: p });
      }
      if (nk.st.ring) items.push({ d: nk.st.ring.R, kind: 'firewall', o: nk });
    }
    // Buoy blasts: fireballs, the same as the nuke's (each carries .st).
    for (i = 0; i < scene.blastFx.length; i++) {
      var fx = scene.blastFx[i], bfb = fx.st && fx.st.fireball;
      if (!bfb || bfb.R < 1 || bfb.alpha <= 0) continue;
      p = camera.sphere(fx.x, fx.y, 0, bfb.R);
      if (p && !p.inside) items.push({ d: p.dist, kind: 'fireball', o: fx, p: p });
    }
  }

  // A far object shrinks to a dot of its key colour, so it never vanishes
  // below a pixel.
  var DOT = { rock: '#a9a294', alien: COLORS.alien, buoy: COLORS.buoyLight, pickup: COLORS.shield };

  function drawItem(it, t, rm) {
    if (it.kind === 'firewall') { drawFireWall(it.o); return; }
    if (it.kind === 'fireball') { drawFireball(it); return; }
    var p = it.p, o = it.o;
    var fade = camera.fog(p.rho);
    if (fade <= 0.01) return;
    g.globalAlpha = fade;
    switch (it.kind) {
      case 'rock':
      case 'alien':
      case 'bolt':
      case 'mine':
      case 'cloud':
      case 'buoy':
      case 'pickup': {
        var dotColor = it.kind === 'rock' ? ((MATERIALS[o.material] || {}).dot || DOT.rock)
          : it.kind === 'buoy' ? (o.kind === 'rapid' ? COLORS.rapid : o.kind === 'missiles' ? COLORS.missile : o.kind === 'deathray' ? '#58b8ff' : COLORS.buoyLight)
          : it.kind === 'alien' ? ((o.cargo && (ALIEN_LOOKS[o.type] || {}).loaded || ALIEN_LOOKS[o.type] || {}).dot || DOT.alien)
          : it.kind === 'bolt' ? '#ff4b5a'
          : it.kind === 'mine' ? (o.mode === 'sleep' ? '#ffd23c' : '#ff3232')
          : it.kind === 'cloud' ? COLORS.cloudSpeck
          : it.kind === 'pickup' && o.kind === 'halo' ? COLORS.halo : DOT[it.kind];
        if (p.r < 1.6) {
          g.fillStyle = dotColor;
          g.beginPath();
          g.arc(p.x, p.y, 1.3, 0, Math.PI * 2);
          g.fill();
          break;
        }
        var k = p.r / it.R;
        g.save();
        g.translate(p.x, p.y);
        g.scale(k, k);
        if (it.kind === 'rock') art.rock(g, o, lightFor(camera.state.a + p.theta));
        else if (it.kind === 'alien') art.alien(g, o);
        else if (it.kind === 'bolt') art.bolt(g, o);
        else if (it.kind === 'mine') art.mine(g, o);
        else if (it.kind === 'cloud') art.cloud(g, o);
        else if (it.kind === 'buoy') art.buoy(g, o);
        else art.pickup(g, o);
        g.restore();
        if (it.kind === 'buoy' && p.r >= 4) {
          // Seconds left, as on the arena.
          var urgent = o.timer <= T.buoy.warnTime;
          g.font = '700 ' + Math.round(clamp(p.r * 0.9, 9, 14) * textScale()) + 'px "JetBrains Mono", monospace';
          g.textAlign = 'center';
          g.textBaseline = 'bottom';
          g.fillStyle = urgent ? COLORS.buoyWarn : '#e6ecf8';
          g.fillText(String(Math.ceil(o.timer)), p.x, p.y - p.r * 1.9 - 2);
        }
        break;
      }
      case 'shot': drawShot(it, fade); break;
      case 'shard': {
        var sr = Math.max(1.4, p.r);
        var sg = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, sr * 2.2);
        sg.addColorStop(0, 'rgba(235, 255, 248, 0.95)');
        sg.addColorStop(0.35, 'rgba(122, 255, 217, 0.7)');
        sg.addColorStop(1, 'rgba(122, 255, 217, 0)');
        g.fillStyle = sg;
        g.beginPath(); g.arc(p.x, p.y, sr * 2.2, 0, Math.PI * 2); g.fill();
        break;
      }
      case 'sentinel': {
        if (p.r < 1.6) {
          g.fillStyle = COLORS.amber;
          g.beginPath(); g.arc(p.x, p.y, 1.3, 0, Math.PI * 2); g.fill();
          break;
        }
        var ks = p.r / it.R;
        g.save();
        g.translate(p.x, p.y);
        g.scale(ks, ks);
        // Seen from the cockpit, "ahead" is up the panel.
        art.sentinel(g, o, camera.state.a + Math.PI / 2);
        g.restore();
        break;
      }
      case 'missile': drawMissile(it, rm); break;
      case 'gem': drawGem(it); break;
      case 'particle': drawParticle(it, fade); break;
      case 'boom': {
        var u = it.u, R = p.r;
        var gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
        gr.addColorStop(0, 'rgba(255, 244, 214, ' + (0.9 * (1 - u)) + ')');
        gr.addColorStop(0.4, 'rgba(255, 179, 71, ' + (0.7 * (1 - u)) + ')');
        gr.addColorStop(1, 'rgba(255, 74, 61, 0)');
        g.fillStyle = gr;
        g.beginPath();
        g.arc(p.x, p.y, R, 0, Math.PI * 2);
        g.fill();
        break;
      }
    }
    g.globalAlpha = 1;
  }

  // Shots: a tracer from where the shot was a moment ago to where it is.
  // Fired straight ahead, they rise from the bottom of the view towards
  // the gunsight and shrink into the distance.
  function drawShot(it, fade) {
    var s = it.o, c = it.c, p = it.p;
    var cos = camera.state.cos, sin = camera.state.sin;
    var vf = s.vx * cos + s.vy * sin, vl = -s.vx * sin + s.vy * cos;
    var back = 0.03;
    var tf = c.f - vf * back, tl = c.l - vl * back;
    if (tf < 3) {
      // Keep the tail in front of the camera.
      var k = vf !== 0 ? (c.f - 3) / (vf * back) : 0;
      k = clamp(k, 0, 1);
      tf = c.f - vf * back * k; tl = c.l - vl * back * k;
    }
    var tail = camera.projectCam(tf, tl, 0) || p;
    var w = clamp(T.shots.radius * 2 * p.ppu, 0.8, 7);
    g.lineCap = 'round';
    g.strokeStyle = s.sentinel ? 'rgba(255, 179, 71, 0.6)' : s.rapid ? COLORS.rapidGlow : COLORS.shotGlow;
    g.lineWidth = w * 1.8;
    g.beginPath();
    g.moveTo(tail.x, tail.y);
    g.lineTo(p.x, p.y);
    g.stroke();
    g.strokeStyle = s.sentinel ? '#fff1d6' : s.rapid ? COLORS.rapidCore : COLORS.shotCore;
    g.lineWidth = Math.max(0.7, w * 0.7);
    g.beginPath();
    g.moveTo((tail.x + p.x) / 2, (tail.y + p.y) / 2);
    g.lineTo(p.x, p.y);
    g.stroke();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(p.x, p.y, clamp(2.2 * p.ppu, 0.8, 5), 0, Math.PI * 2);
    g.fill();
  }

  // Screen direction and foreshortening of a heading seen from the camera:
  // where a point `len` units ahead of the object along `angle` lands.
  function aim(it, angle, len) {
    var c = it.c, p = it.p;
    var rel = angle - camera.state.a;
    var n = camera.projectCam(c.f + Math.cos(rel) * len, c.l + Math.sin(rel) * len, 0);
    if (!n) return { angle: Math.cos(rel) > 0 ? -Math.PI / 2 : Math.PI / 2, fore: 0.15 };
    var vx = n.x - p.x, vy = n.y - p.y;
    var full = len * p.ppu;
    return { angle: Math.atan2(vy, vx), fore: clamp(Math.sqrt(vx * vx + vy * vy) / Math.max(full, 0.001), 0.15, 1) };
  }

  function drawMissile(it, rm) {
    var m = it.o, p = it.p;
    var dir = aim(it, m.angle, 10);
    var k = p.ppu;
    if (k * 12 < 1.5) {
      g.fillStyle = m.phase === 'boost' ? COLORS.amber : COLORS.missileBody;
      g.fillRect(p.x - 1, p.y - 1, 2, 2);
      return;
    }
    // Flying away: the rocket's flame faces the camera.
    var away = Math.cos(m.angle - camera.state.a - p.theta) > 0;
    if (m.phase === 'boost' && away) {
      var R = clamp(7 * k, 2, 26) * (rm ? 1 : 0.85 + Math.random() * 0.3);
      var fg = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
      fg.addColorStop(0, 'rgba(255, 244, 214, 0.95)');
      fg.addColorStop(0.4, 'rgba(255, 179, 71, 0.6)');
      fg.addColorStop(1, 'rgba(255, 74, 61, 0)');
      g.fillStyle = fg;
      g.beginPath();
      g.arc(p.x, p.y, R, 0, Math.PI * 2);
      g.fill();
    }
    g.save();
    g.translate(p.x, p.y);
    g.rotate(dir.angle);
    g.scale(k * dir.fore, k);
    art.missile(g, m.phase === 'boost');
    g.restore();
  }

  function drawGem(it) {
    var d = it.o, p = it.p;
    var dir = aim(it, d.angle + Math.PI / 2, 6);
    var k = clamp(p.ppu, 0, 8);
    g.save();
    g.globalAlpha *= 0.85;
    g.translate(p.x, p.y);
    g.rotate(dir.angle);
    g.scale(k * dir.fore, k);
    art.gem(g, 9);
    g.restore();
  }

  function drawParticle(it, fade) {
    var q = it.o, p = it.p;
    // Right in front of the eye a particle would just be a blot: skip it.
    if (p.dist < (q.smoke ? 45 : 20)) return;
    var a = q.life / q.max;
    var size = clamp(q.size * p.ppu, 0.8, q.shard ? 14 : 6);
    g.fillStyle = q.color;
    if (q.smoke) {
      g.globalAlpha = fade * 0.35 * a;
      g.beginPath();
      g.arc(p.x, p.y, clamp(q.size * (1.6 - a) * p.ppu, 0.8, 30), 0, Math.PI * 2);
      g.fill();
      return;
    }
    g.globalAlpha = fade * Math.min(0.8, a);
    if (q.shard) {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(q.rot);
      g.beginPath();
      g.moveTo(size, 0);
      g.lineTo(-size * 0.6, size * 0.5);
      g.lineTo(-size * 0.4, -size * 0.6);
      g.closePath();
      g.fill();
      g.restore();
    } else {
      g.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    }
  }

  // The death ray from the pilot's seat. Charging: blue electricity crackles
  // in from the edges of the view and draws in to the centre as the sphere
  // collapses. Firing: the beam runs straight ahead from below the view to
  // the vanishing point, and the view glows blue.
  // opts.ray: { geometry(run), level(f), charge(p) } (sim.js, deathray.js).
  function drawRayView(run, t, rm) {
    var ray = run.ship.ray, dc = T.deathRay, frame = Math.floor(t * 30);
    function jit(i, k) {
      if (!rm) return Math.random() * 2 - 1;
      var x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
      return (x - Math.floor(x)) * 2 - 1;
    }
    g.save();
    g.globalCompositeOperation = 'lighter';
    if (ray.phase === 'charge') {
      var sh = opts.ray.charge(Math.min(1, ray.t / dc.chargeTime));
      // Glow closing in from the edges, then to the centre.
      var reach = sh.collapse > 0 ? (1 - sh.collapse) * CW * 0.5 + 20 : CW * 0.5;
      var vg = g.createRadialGradient(CW / 2, HZ, Math.max(1, reach * 0.35), CW / 2, HZ, reach + 40);
      vg.addColorStop(0, 'rgba(80, 160, 255, ' + (0.06 + 0.4 * sh.collapse).toFixed(3) + ')');
      vg.addColorStop(1, 'rgba(80, 160, 255, ' + (0.22 * sh.glow).toFixed(3) + ')');
      g.fillStyle = vg;
      g.fillRect(0, 0, CW, CH);
      // Arcs from the edges towards the centre.
      g.strokeStyle = '#cdeeff';
      g.lineWidth = 1.2;
      var n = 2 + Math.round(4 * sh.glow);
      for (var a = 0; a < n; a++) {
        var left = a % 2 === 0, y0 = CH * (0.15 + 0.7 * (jit(a, frame) * 0.5 + 0.5));
        var x0 = left ? 0 : CW, x1 = CW / 2 + (left ? -1 : 1) * (CW * 0.5 - reach * 0.9 + 30);
        g.globalAlpha = 0.4 + 0.5 * sh.glow;
        g.beginPath();
        g.moveTo(x0, y0);
        for (var k = 1; k <= 6; k++) {
          var u = k / 6;
          g.lineTo(x0 + (x1 - x0) * u, y0 + (HZ - y0) * u + jit(a * 10 + k, frame + 5) * 9);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
      if (sh.collapse > 0) {
        var cg = g.createRadialGradient(CW / 2, HZ, 0, CW / 2, HZ, 26);
        cg.addColorStop(0, 'rgba(255, 255, 255, ' + sh.collapse.toFixed(3) + ')');
        cg.addColorStop(1, 'rgba(110, 190, 255, 0)');
        g.fillStyle = cg;
        g.fillRect(CW / 2 - 26, HZ - 26, 52, 52);
      }
    } else {
      var geo = opts.ray.geometry(run);
      var lv = opts.ray.level(Math.min(1, ray.t / dc.fireTime));
      if (geo && lv > 0) {
        tint('rgba(90, 170, 255, ' + (0.14 * lv).toFixed(3) + ')');
        var near = camera.projectCam(dc.noseOffset, 0, 0) || { x: CW / 2, y: CH * 2, ppu: 4 };
        var far = camera.projectCam(Math.max(dc.noseOffset + 1, geo.len + dc.noseOffset), 0, 0) || { x: CW / 2, y: HZ, ppu: 0.1 };
        var flick = rm ? 1 : 0.85 + 0.3 * Math.random();
        var wn = clamp(dc.halfWidth * near.ppu, 8, 70) * lv * flick, wf = Math.max(0.6, dc.halfWidth * far.ppu) * lv;
        [[3, 'rgba(70, 150, 255, 0.25)'], [1.8, 'rgba(110, 190, 255, 0.45)'], [1, 'rgba(111, 200, 255, 0.9)'], [0.4, 'rgba(255, 255, 255, 1)']].forEach(function (L) {
          g.fillStyle = L[1];
          g.beginPath();
          g.moveTo(near.x - wn * L[0], near.y);
          g.lineTo(far.x - wf * L[0], far.y);
          g.lineTo(far.x + wf * L[0], far.y);
          g.lineTo(near.x + wn * L[0], near.y);
          g.closePath();
          g.fill();
        });
        g.strokeStyle = '#cdeeff';
        g.lineWidth = 1.1;
        for (var b = 0; b < 2; b++) {
          g.globalAlpha = 0.6 * lv;
          g.beginPath();
          for (var j = 0; j <= 8; j++) {
            var v = j / 8, w = wn + (wf - wn) * v;
            var px = near.x + (far.x - near.x) * v + jit(b * 20 + j, frame) * w * 1.6;
            var py = near.y + (far.y - near.y) * v;
            if (j === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
          g.stroke();
        }
        g.globalAlpha = 1;
        var fg = g.createRadialGradient(far.x, far.y, 0, far.x, far.y, 18);
        fg.addColorStop(0, 'rgba(255, 255, 255, ' + (0.9 * lv).toFixed(3) + ')');
        fg.addColorStop(1, 'rgba(110, 190, 255, 0)');
        g.fillStyle = fg;
        g.fillRect(far.x - 18, far.y - 18, 36, 36);
      }
    }
    g.restore();
  }

  // Inside a fireball or shockwave: the whole view takes its colour. A nuke
  // flashes the view and its ring races out towards the horizon.
  function drawInsideTints(run, scene) {
    var cam = camera.state, i, d2;
    for (i = 0; i < run.blasts.length; i++) {
      var bl = run.blasts[i];
      d2 = dist2(bl.x, bl.y);
      if (d2 < bl.radius * bl.radius) tint('rgba(155, 92, 255, 0.22)');
    }
    // Inside a radioactive cloud: a sickly green haze.
    var cls = run.clouds || [];
    for (i = 0; i < cls.length; i++) {
      var cl = cls[i];
      if (dist2(cl.x, cl.y) < cl.radius * cl.radius) {
        tint('rgba(70, 230, 100, ' + (0.2 * Math.min(1, (cl.life - cl.age) / 0.5)).toFixed(3) + ')');
      }
    }
    for (i = 0; i < scene.missileBooms.length; i++) {
      var mb = scene.missileBooms[i], u = mb.t / 0.45, R = 8 + u * 34;
      d2 = dist2(mb.x, mb.y);
      if (d2 < R * R) tint('rgba(255, 179, 71, ' + (0.35 * (1 - u)).toFixed(3) + ')');
    }
    var nk = scene.nuke;
    if (nk) {
      var fb = nk.st.fireball, fc = nk.fireColor;
      if (fb && fb.R > 1 && fb.alpha > 0) {
        // Inside the fireball: the whole view burns, hottest at its heart.
        var c = toCamPlain(nk.x, nk.y), d = Math.sqrt(c.f * c.f + c.l * c.l);
        if (d < fb.R) {
          var hot = fb.heat > 0.35;
          g.globalCompositeOperation = hot ? 'lighter' : 'source-over';
          tint(fc(fb.heat * (1 - 0.3 * d / fb.R), (hot ? 0.4 : 0.25) * fb.heat * fb.heat * fb.alpha * (1 - 0.5 * d / fb.R)));
          g.globalCompositeOperation = 'source-over';
        }
      }
      if (nk.st.flash > 0) {
        var peak = scene.reducedMotion ? 0.25 : 0.65;
        tint('rgba(255, 248, 232, ' + (peak * nk.st.flash).toFixed(3) + ')');
      }
    }
    function dist2(x, y) {
      var dx = opts.wrapDelta(x - cam.x, W), dy = opts.wrapDelta(y - cam.y, H);
      return dx * dx + dy * dy;
    }
  }
  // Camera frame of a point without wrapping: the nuke is drawn round its
  // true centre on the arena, so the cockpit view does the same.
  function toCamPlain(wx, wy) {
    var cam = camera.state, dx = wx - cam.x, dy = wy - cam.y;
    return { f: dx * cam.cos + dy * cam.sin, l: -dx * cam.sin + dy * cam.cos };
  }

  // The nuke's fire ring seen from the ship: a wall of flame on the blast
  // front, over glowing smoke on the near side of it. For each bearing the
  // front is where the view line meets the ring, so the wall recedes
  // towards the horizon and shrinks as the ring grows. Its flame tongues
  // follow the same turbulence as the ring on the arena.
  function drawFireWall(nk) {
    var st = nk.st, ring = st.ring, fc = nk.fireColor, cam = camera.state;
    var ox = cam.x - nk.x, oy = cam.y - nk.y;    // the ship, from the blast centre
    var R = ring.R, heat = ring.heat, a = ring.alpha, eye = camera.eye;
    var segs = [], cur = null, N = 200;  // fine enough for the flame tongues
    for (var j = 0; j <= N; j++) {
      var th = -Math.PI / 2 - 0.04 + (Math.PI + 0.08) * j / N;
      var ux = Math.cos(cam.a + th), uy = Math.sin(cam.a + th);
      var b = ox * ux + oy * uy, c = ox * ox + oy * oy - R * R, disc = b * b - c;
      var s = disc < 0 ? -1 : c < 0 ? -b + Math.sqrt(disc) : -b - Math.sqrt(disc);
      if (s <= 0.5) { cur = null; continue; }
      if (!cur) { cur = []; segs.push(cur); }
      var phi = Math.atan2(oy + s * uy, ox + s * ux);   // where on the ring, as on the arena
      var k = K * camera.sv(th);
      var top = ring.height * (0.45 + 0.25 * st.noise(phi) + 0.6 * st.tongue(phi));
      cur.push({
        x: CW / 2 + camera.px(th),
        ground: clamp(HZ + k * eye / s, -400, CH + 400),
        top: clamp(HZ - k * (top - eye) / s, -400, CH + 400),
        near: clamp(HZ + k * eye / Math.max(s - ring.burn, 3), -400, CH + 400)
      });
    }
    for (var q = 0; q < segs.length; q++) {
      var pts = segs[q];
      if (pts.length < 2) continue;
      // The flame colour runs from the base up to the tallest tongue tip.
      var yG = 0, yT = Infinity;
      for (j = 0; j < pts.length; j++) { yG += pts[j].ground; yT = Math.min(yT, pts[j].top); }
      yG /= pts.length;
      // A dull red glow between the ship and the front.
      g.globalCompositeOperation = 'lighter';
      band(pts, 'ground', 'near');
      g.fillStyle = fc(heat * 0.4, 0.22 * a);
      g.fill();
      // The wall of flame.
      var wg = g.createLinearGradient(0, yG, 0, Math.min(yT, yG - 1));
      wg.addColorStop(0, fc(heat * 0.95, 0.95 * a));
      wg.addColorStop(0.4, fc(heat * 0.72, 0.8 * a));
      wg.addColorStop(1, fc(heat * 0.45, 0));
      band(pts, 'top', 'ground');
      g.fillStyle = wg;
      g.fill();
      g.strokeStyle = fc(heat + 0.25, 0.8 * a);
      g.lineWidth = 2;
      g.beginPath();
      for (j = 0; j < pts.length; j++) {
        if (j) g.lineTo(pts[j].x, pts[j].ground); else g.moveTo(pts[j].x, pts[j].ground);
      }
      g.stroke();
      g.globalCompositeOperation = 'source-over';
    }
  }
  // Path between two edges of a sampled band, left to right then back.
  function band(pts, upper, lower) {
    g.beginPath();
    for (var j = 0; j < pts.length; j++) {
      if (j) g.lineTo(pts[j].x, pts[j][upper]); else g.moveTo(pts[j].x, pts[j][upper]);
    }
    for (j = pts.length - 1; j >= 0; j--) g.lineTo(pts[j].x, pts[j][lower]);
    g.closePath();
  }

  // The fireball seen from outside it, once the ship has flown clear.
  function drawFireball(it) {
    var fb = it.o.st.fireball, fc = it.o.fireColor, p = it.p;
    g.globalCompositeOperation = fb.heat > 0.35 ? 'lighter' : 'source-over';
    var fg = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    fg.addColorStop(0, fc(fb.heat, fb.alpha));
    fg.addColorStop(0.45, fc(fb.heat * 0.85, 0.85 * fb.alpha));
    fg.addColorStop(1, fc(fb.heat * 0.55, 0));
    g.fillStyle = fg;
    g.beginPath();
    g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';
  }

  function tint(color) {
    g.fillStyle = color;
    g.fillRect(0, 0, CW, CH);
  }

  // Compass tape along the top: ticks every 15°, N / E / S / W, and the
  // ship's heading (0° = up on the arena, clockwise). On narrow screens the
  // lettering would be too small to read, so only the ticks are drawn.
  function drawCompass() {
    var a = camera.state.a;
    var lettering = cssWidth >= 560;
    g.strokeStyle = 'rgba(200, 214, 240, 0.35)';
    g.fillStyle = 'rgba(200, 214, 240, 0.6)';
    g.lineWidth = 1;
    g.font = '600 9px "JetBrains Mono", monospace';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    var NAMES = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
    g.beginPath();
    for (var deg = 0; deg < 360; deg += 15) {
      var th = wrapAngle(deg * Math.PI / 180 - Math.PI / 2 - a);
      if (Math.abs(th) >= Math.PI / 2 - 0.02) continue;
      var x = CW / 2 + camera.px(th);
      var major = deg % 45 === 0;
      g.moveTo(x, 0);
      g.lineTo(x, major ? 6 : 3);
      if (lettering && NAMES[deg] !== undefined) g.fillText(NAMES[deg], x, 7);
    }
    g.stroke();
    if (!lettering) return;
    var hdg = Math.round(((a + Math.PI / 2) * 180 / Math.PI % 360 + 360) % 360) % 360;
    var label = ('00' + hdg).slice(-3) + '°';
    g.fillStyle = 'rgba(5, 7, 13, 0.75)';
    g.fillRect(CW / 2 - 19, 0, 38, 13);
    g.fillStyle = '#e6ecf8';
    g.fillText(label, CW / 2, 2);
    g.fillStyle = 'rgba(200, 214, 240, 0.45)';
    g.textAlign = 'left';
    g.fillText('COCKPIT', 8, 4);
  }

  function drawReticle(color) {
    var x = CW / 2, y = HZ;
    g.strokeStyle = color;
    g.lineWidth = 1.4;
    g.beginPath();
    g.arc(x, y, 9, 0, Math.PI * 2);
    g.moveTo(x - 18, y); g.lineTo(x - 5, y);
    g.moveTo(x + 5, y); g.lineTo(x + 18, y);
    g.moveTo(x, y - 16); g.lineTo(x, y - 5);
    g.moveTo(x, y + 5); g.lineTo(x, y + 16);
    g.stroke();
    g.fillStyle = color;
    g.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
  }

  // Gunsight on the nose line, a flight-path marker where the ship is
  // drifting, amber brackets on whatever a shot fired now would hit, and
  // red brackets on each homing missile's target (as on the arena).
  function drawGunsight(run, scene, t, rm) {
    var s = run.ship;
    var target = predictShotTarget(run, T, opts.wrapDelta);
    var base = s.rapidFire > 0 ? COLORS.rapid : COLORS.cyan;
    drawReticle(target ? COLORS.amber : base);
    if (target) {
      var tp = camera.sphere(target.obj.x, target.obj.y, 0,
        target.kind === 'rock' ? target.obj.radius : target.kind === 'alien' ? target.obj.radius : T.buoy.radius);
      if (tp && camera.fog(tp.rho) > 0.05) brackets(tp.x, tp.y, Math.max(tp.r + 4, 7), COLORS.amber);
    }

    var speed = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
    if (speed > 20) {
      var tv = wrapAngle(Math.atan2(s.vy, s.vx) - s.angle);
      if (Math.abs(tv) < Math.PI / 2 - 0.02) {
        var fx = CW / 2 + camera.px(tv), fy = HZ;
        g.strokeStyle = 'rgba(198, 255, 107, 0.85)';
        g.lineWidth = 1.3;
        g.beginPath();
        g.arc(fx, fy, 4, 0, Math.PI * 2);
        g.moveTo(fx - 11, fy); g.lineTo(fx - 4, fy);
        g.moveTo(fx + 4, fy); g.lineTo(fx + 11, fy);
        g.moveTo(fx, fy - 4); g.lineTo(fx, fy - 9);
        g.stroke();
      }
    }

    var seen = {}, ms = run.missiles || [];
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      if (!m.target || m.phase !== 'boost') continue;
      var key = m.target.kind === 'alien' ? 'alien' : m.target.kind[0] + m.target.id;
      if (seen[key]) continue;
      seen[key] = true;
      var info = missileTarget(run, m.target);
      if (!info) continue;
      var mp = camera.sphere(info.x, info.y, 0, info.r);
      if (!mp || camera.fog(mp.rho) <= 0.05) continue;
      var R = Math.max(mp.r + 6, 9), spin = rm ? 0 : t * 1.4;
      g.save();
      g.translate(mp.x, mp.y);
      g.strokeStyle = COLORS.crosshair;
      g.globalAlpha = 0.9;
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(0, 0, R, 0, Math.PI * 2);
      g.stroke();
      g.rotate(spin);
      g.lineWidth = 2;
      g.beginPath();
      for (var q = 0; q < 4; q++) {
        var qa = q * Math.PI / 2;
        g.moveTo(Math.cos(qa) * (R - 4), Math.sin(qa) * (R - 4));
        g.lineTo(Math.cos(qa) * (R + 6), Math.sin(qa) * (R + 6));
      }
      g.stroke();
      g.restore();
    }
  }

  function missileTarget(run, tgt) {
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

  function brackets(x, y, R, color) {
    var L = Math.min(8, R * 0.6);
    g.strokeStyle = color;
    g.lineWidth = 1.6;
    g.beginPath();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
      var cx = x + c[0] * R, cy = y + c[1] * R;
      g.moveTo(cx, cy - c[1] * L); g.lineTo(cx, cy); g.lineTo(cx - c[0] * L, cy);
    });
    g.stroke();
  }

  // Ship status on the glass: a cyan edge while invulnerable after a
  // respawn, a blue one with the electric shield, and static with "Signal
  // lost" while there is no ship.
  function drawStatus(run, scene, t, rm) {
    var s = run.ship;
    if (s.alive && s.shield) edge('rgba(122, 184, 255, ' + (rm ? 0.5 : 0.4 + 0.15 * Math.sin(t * 9)).toFixed(3) + ')', 3);
    if (s.alive && s.invulnerable > 0) edge('rgba(94, 240, 255, ' + (0.7 * s.invulnerable / T.lives.invulnerable).toFixed(3) + ')', 2);
    if (s.alive) return;
    if (!noiseFresh || !rm) {
      var d = noiseData.data;
      for (var i = 0; i < d.length; i += 4) {
        var v = Math.random() * 200;
        d[i] = v; d[i + 1] = v; d[i + 2] = v * 1.08; d[i + 3] = 255;
      }
      noiseCtx.putImageData(noiseData, 0, 0);
      noiseFresh = true;
    }
    g.globalAlpha = rm ? 0.35 : 0.5;
    g.imageSmoothingEnabled = false;
    g.drawImage(noise, 0, 0, CW, CH);
    g.imageSmoothingEnabled = true;
    g.globalAlpha = 1;
    tint('rgba(5, 7, 13, 0.55)');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    var ts = textScale(), big = Math.round(20 * ts), small = Math.round(12 * ts);
    g.fillStyle = '#e6ecf8';
    g.font = '700 ' + big + 'px "Space Grotesk", system-ui, sans-serif';
    g.fillText('SIGNAL LOST', CW / 2, CH / 2 - small * 0.7);
    g.font = '600 ' + small + 'px "JetBrains Mono", monospace';
    g.fillStyle = 'rgba(230, 236, 248, 0.7)';
    g.fillText(run.phase === 'playing' && run.lives > 0 ? 'Respawning…' : 'Run over', CW / 2, CH / 2 + big * 0.7);
  }

  // Chrono Drive from the cockpit: the view loses its colour under a cold
  // cast, and a cyan frame breathes slowly at the edge.
  function drawChronoView(a, run, t, rm, pre) {
    g.save();
    g.globalCompositeOperation = 'saturation';
    g.globalAlpha = 0.88 * a;
    g.fillStyle = '#808080';
    g.fillRect(0, 0, CW, CH);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    tint('rgba(8, 34, 52, ' + (0.28 * a).toFixed(3) + ')');
    var pulse = rm ? 0.7 : 0.55 + 0.3 * Math.sin(t * Math.PI * 1.1);
    edge('rgba(94, 240, 255, ' + (0.6 * a * pulse).toFixed(3) + ')', 3);
    if (pre > 0) {
      // The wormhole closing in: the view narrows to a bright point ahead.
      var e = pre * pre, cx = CW / 2, cy = HZ;
      var v = g.createRadialGradient(cx, cy, 10 + 300 * (1 - e), cx, cy, 60 + 520 * (1 - e));
      v.addColorStop(0, 'rgba(2, 6, 14, 0)');
      v.addColorStop(1, 'rgba(2, 6, 14, ' + (0.85 * e).toFixed(3) + ')');
      g.fillStyle = v;
      g.fillRect(0, 0, CW, CH);
      var p0 = g.createRadialGradient(cx, cy, 0, cx, cy, 40 + 60 * e);
      p0.addColorStop(0, 'rgba(220, 252, 255, ' + (0.7 * e).toFixed(3) + ')');
      p0.addColorStop(1, 'rgba(94, 240, 255, 0)');
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = p0;
      g.fillRect(0, 0, CW, CH);
    }
    g.restore();
  }

  // Chrono Drive's entry from the cockpit: a black hole seen edge-on dead
  // ahead. The view darkens to it, a hot flattened accretion ring tightens
  // round a black horizon, then collapses with a violet flash (gulp at 0.65 s).
  function drawBlackHoleView(et, t, rm) {
    var G = 0.65, cx = CW / 2, cy = HZ;
    g.save();
    if (et < G) {
      var pu = et / G, R = 30 + 260 * Math.pow(1 - pu, 1.5);
      var v = g.createRadialGradient(cx, cy, 20 + 200 * (1 - pu), cx, cy, 80 + 560 * (1 - pu * 0.6));
      v.addColorStop(0, 'rgba(0, 0, 0, 0)');
      v.addColorStop(1, 'rgba(0, 0, 0, ' + (0.85 * pu * pu).toFixed(3) + ')');
      g.fillStyle = v;
      g.fillRect(0, 0, CW, CH);
      g.globalCompositeOperation = 'lighter';
      for (var k = 0; k < 3; k++) {
        var rx = R * (1 - k * 0.18), ry = rx * 0.22;
        g.strokeStyle = k ? 'rgba(197, 140, 255, ' + (0.6 * pu).toFixed(3) + ')' : 'rgba(255, 220, 180, ' + (0.9 * pu).toFixed(3) + ')';
        g.lineWidth = 2.5 - k * 0.6;
        g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#000';
      var hz = R * 0.3;
      g.beginPath(); g.arc(cx, cy, hz, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255, 245, 230, ' + (0.85 * pu).toFixed(3) + ')';
      g.lineWidth = 1.2;
      g.beginPath(); g.arc(cx, cy, hz + 1, 0, Math.PI * 2); g.stroke();
    } else {
      var f = Math.max(0, 1 - (et - G) / 0.25);
      if (f > 0) tint('rgba(220, 200, 255, ' + ((rm ? 0.25 : 0.6) * f * f).toFixed(3) + ')');
    }
    g.restore();
  }

  // Gravity Crush from the cockpit: a violet well darkens the view and
  // throbs faster as the field tightens, with lightning crawling in from
  // the frame; then the shockwave, a flash and a front racing outwards
  // across the horizon. u: 0–1 through the compression (−1 when not);
  // wt: seconds since the wave (−1 when none).
  function drawCrushView(u, wt, t, rm) {
    var cx = CW / 2, cy = HZ;
    g.save();
    if (u >= 0) {
      var beat = rm ? 0.6 : 0.5 + 0.5 * Math.sin(t * (12 + 30 * u));
      var v = g.createRadialGradient(cx, cy, 60 + 120 * (1 - u), cx, cy, 300 + 400 * (1 - u * 0.5));
      v.addColorStop(0, 'rgba(40, 0, 60, 0)');
      v.addColorStop(1, 'rgba(40, 0, 60, ' + ((0.35 + 0.35 * u) * (0.8 + 0.2 * beat)).toFixed(3) + ')');
      g.fillStyle = v;
      g.fillRect(0, 0, CW, CH);
      edge('rgba(255, 90, 240, ' + ((0.25 + 0.5 * u) * beat).toFixed(3) + ')', 3);
      // Lightning crawling in from the frame towards the centre.
      g.globalCompositeOperation = 'lighter';
      g.lineJoin = 'round';
      var n = rm ? 2 : 5;
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2 + t * 0.7, sx = cx + Math.cos(a) * CW * 0.6, sy = cy + Math.sin(a) * CH * 0.6;
        var ex = cx + Math.cos(a) * CW * (0.42 - 0.3 * u), ey = cy + Math.sin(a) * CH * (0.42 - 0.3 * u);
        [[4, 'rgba(150, 60, 255, 0.25)'], [1.2, 'rgba(240, 200, 255, 0.85)']].forEach(function (st) {
          g.lineWidth = st[0]; g.strokeStyle = st[1];
          g.beginPath(); g.moveTo(sx, sy);
          for (var k = 1; k <= 6; k++) {
            var f = k / 6, j = k < 6 ? (Math.random() - 0.5) * 26 : 0;
            g.lineTo(sx + (ex - sx) * f - Math.sin(a) * j, sy + (ey - sy) * f + Math.cos(a) * j);
          }
          g.stroke();
        });
      }
      g.globalCompositeOperation = 'source-over';
    }
    if (wt >= 0 && wt < 0.7) {
      var w = wt / 0.7, fade = 1 - w;
      if (wt < 0.3) tint('rgba(235, 200, 255, ' + ((rm ? 0.25 : 0.7) * (1 - wt / 0.3) * (1 - wt / 0.3)).toFixed(3) + ')');
      g.globalCompositeOperation = 'lighter';
      var rx = 30 + CW * 0.9 * (1 - (1 - w) * (1 - w)), ry = rx * 0.16;
      [[9, 'rgba(197, 140, 255, ', 0.8], [2, 'rgba(255, 240, 255, ', 0.9]].forEach(function (L) {
        g.lineWidth = L[0] * fade + 0.8;
        g.strokeStyle = L[1] + (L[2] * fade).toFixed(3) + ')';
        g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.stroke();
      });
      g.globalCompositeOperation = 'source-over';
    }
    g.restore();
  }

  // Phantom Shift: the view drained to a mint monochrome with scanlines and
  // a mint frame; marked targets burn from within, the specter streaks
  // through as a bright glow; a white flash as time returns.
  function drawPhantomView(run, scene, t, rm) {
    var a = scene.phantom;
    g.save();
    if (a > 0.01) {
      g.globalCompositeOperation = 'saturation';
      g.globalAlpha = 0.92 * a;
      g.fillStyle = '#808080';
      g.fillRect(0, 0, CW, CH);
      g.globalCompositeOperation = 'color';
      g.globalAlpha = 0.75 * a;
      g.fillStyle = '#1fa58a';
      g.fillRect(0, 0, CW, CH);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = a;
      g.fillStyle = 'rgba(160, 255, 230, 0.05)';
      for (var y = rm ? 0 : (t * 25) % 3; y < CH; y += 3) g.fillRect(0, y, CW, 1);
      edge('rgba(122, 255, 217, ' + (0.6 * a).toFixed(3) + ')', 3);
      g.globalCompositeOperation = 'lighter';
      var glow = function (x, y, R, core) {
        var p = camera.sphere(x, y, 0, R);
        if (!p || p.inside || camera.fog(p.rho) <= 0.02) return;
        var r = Math.max(2, p.r * 1.4);
        var gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        gr.addColorStop(0, core);
        gr.addColorStop(0.4, 'rgba(122, 255, 217, ' + (0.55 * a).toFixed(3) + ')');
        gr.addColorStop(1, 'rgba(122, 255, 217, 0)');
        g.fillStyle = gr;
        g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
      };
      run.rocks.forEach(function (o) { if (o.marked && !o.dead) glow(o.x, o.y, o.radius * 0.7, 'rgba(235, 255, 248, ' + (0.5 * a).toFixed(3) + ')'); });
      if (run.alien && run.alien.marked) glow(run.alien.x, run.alien.y, run.alien.radius * 0.7, 'rgba(235, 255, 248, 0.5)');
      if (scene.specter) glow(scene.specter.x, scene.specter.y, 14, 'rgba(255, 255, 255, 0.95)');
    }
    if (scene.phantomSnap >= 0 && scene.phantomSnap < 0.4) {
      var f = 1 - scene.phantomSnap / 0.4;
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      tint('rgba(220, 255, 245, ' + ((rm ? 0.25 : 0.7) * f * f).toFixed(3) + ')');
    }
    g.restore();
  }

  // The ship's power, bottom centre: its name and charge over a segmented
  // bar; READY · Q glows once charged; the seconds left while it runs.
  function drawPower(p, alive, t, rm) {
    var ts = Math.min(textScale(), 1.6);
    var bw = Math.round(150 * Math.min(ts, 1.3)), bh = Math.max(4, Math.round(4 * ts));
    var x = Math.round(CW / 2 - bw / 2), y = CH - bh - Math.round(7 * ts);
    var active = p.active > 0, ready = p.ready && !active;
    var share = Math.min(1, p.charge / T.power.full);
    var glow = ready ? (rm ? 1 : 0.7 + 0.3 * Math.sin(t * 5)) : 0;
    g.save();
    g.fillStyle = 'rgba(5, 10, 18, 0.6)';
    g.fillRect(x - 1, y - 1, bw + 2, bh + 2);
    g.fillStyle = ready ? 'rgba(94, 240, 255, ' + (0.75 + 0.25 * glow).toFixed(3) + ')' : 'rgba(94, 240, 255, 0.7)';
    if (ready) { g.shadowColor = 'rgba(94, 240, 255, 0.9)'; g.shadowBlur = 8 * glow; }
    g.fillRect(x, y, bw * share, bh);
    g.shadowBlur = 0;
    // Ten segments.
    g.fillStyle = 'rgba(5, 10, 18, 0.7)';
    for (var i = 1; i < 10; i++) g.fillRect(x + Math.round(bw * i / 10) - 0.5, y, 1, bh);
    var small = Math.round(9 * ts);
    g.font = '700 ' + small + 'px "JetBrains Mono", monospace';
    g.textBaseline = 'bottom';
    g.textAlign = 'left';
    g.fillStyle = ready || active ? '#9ff6ff' : 'rgba(200, 236, 255, 0.75)';
    g.fillText(p.name.toUpperCase(), x, y - 3);
    g.textAlign = 'right';
    var right = active ? 'ACTIVE ' + p.active.toFixed(1) + 'S' : ready ? (alive ? 'READY · Q' : 'READY') : Math.floor(p.charge) + '%';
    if (ready) { g.shadowColor = 'rgba(94, 240, 255, 0.9)'; g.shadowBlur = 6 * glow; }
    g.fillText(right, x + bw, y - 3);
    g.restore();
  }

  function edge(color, w) {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.strokeRect(w / 2, w / 2, CW - w, CH - w);
  }

  // Soft vignette, like looking out through the canopy.
  function drawFrame() {
    var v = g.createLinearGradient(0, 0, 0, CH);
    v.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
    v.addColorStop(0.2, 'rgba(0, 0, 0, 0)');
    v.addColorStop(0.8, 'rgba(0, 0, 0, 0)');
    v.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
    g.fillStyle = v;
    g.fillRect(0, 0, CW, CH);
    var h = g.createLinearGradient(0, 0, CW, 0);
    h.addColorStop(0, 'rgba(0, 0, 0, 0.4)');
    h.addColorStop(0.08, 'rgba(0, 0, 0, 0)');
    h.addColorStop(0.92, 'rgba(0, 0, 0, 0)');
    h.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
    g.fillStyle = h;
    g.fillRect(0, 0, CW, CH);
  }

  // Threat warning while a stalker (the Hunter) is in the arena, until it is
  // gone: a red frame pulsing slowly round the view, and on the right a
  // blinking red HUD block with the ship's outline and "<NAME> DETECTED",
  // drawn as glowing line art like a fighter's head-up display. Under
  // reduced motion both hold steady.
  var HUD_RED = '255, 59, 74';
  function drawThreatWarning(a, t, rm) {
    var pulse = rm ? 0.6 : 0.5 + 0.5 * Math.sin(t * Math.PI * 0.9); // about a 2.2 s cycle
    // Frame: a soft inner glow plus a crisp line.
    var glowA = 0.18 + 0.32 * pulse;
    var gl = 14;
    [[0, 0, CW, gl, 0, 0, 0, gl], [0, CH - gl, CW, gl, 0, CH, 0, CH - gl],
     [0, 0, gl, CH, 0, 0, gl, 0], [CW - gl, 0, gl, CH, CW, 0, CW - gl, 0]].forEach(function (r) {
      var gr = g.createLinearGradient(r[4], r[5], r[6], r[7]);
      gr.addColorStop(0, 'rgba(' + HUD_RED + ',' + glowA.toFixed(3) + ')');
      gr.addColorStop(1, 'rgba(' + HUD_RED + ',0)');
      g.fillStyle = gr;
      g.fillRect(r[0], r[1], r[2], r[3]);
    });
    edge('rgba(' + HUD_RED + ',' + (0.45 + 0.45 * pulse).toFixed(3) + ')', 2);

    // HUD block, blinking: on for 0.55 s, off for 0.25 s.
    var on = rm || (t % 0.8) < 0.55;
    if (!on) return;
    var ts = textScale();
    var size = Math.round(40 * Math.min(ts, 1.6));         // glyph box
    var right = CW - 16, cy = CH / 2 + 6;
    var bx = right - size, by = cy - size / 2;
    g.save();
    g.strokeStyle = 'rgb(' + HUD_RED + ')';
    g.fillStyle = 'rgb(' + HUD_RED + ')';
    g.shadowColor = 'rgba(' + HUD_RED + ', 0.9)';
    g.shadowBlur = 6;
    g.lineWidth = 1.4;
    g.lineJoin = 'miter';
    // Corner brackets round the glyph.
    var c = size * 0.22;
    g.beginPath();
    g.moveTo(bx, by + c); g.lineTo(bx, by); g.lineTo(bx + c, by);
    g.moveTo(bx + size - c, by); g.lineTo(bx + size, by); g.lineTo(bx + size, by + c);
    g.moveTo(bx + size, by + size - c); g.lineTo(bx + size, by + size); g.lineTo(bx + size - c, by + size);
    g.moveTo(bx + c, by + size); g.lineTo(bx, by + size); g.lineTo(bx, by + size - c);
    g.stroke();
    // The Hunter's outline, nose up: dagger hull, pincers, swept wings.
    g.save();
    g.translate(bx + size / 2, by + size / 2 + 1);
    var k = size / 40;
    g.scale(k, k);
    g.lineWidth = 1.4 / k;
    g.beginPath();
    g.moveTo(0, -14); g.lineTo(5, -2); g.lineTo(3.5, 11); g.lineTo(0, 8); g.lineTo(-3.5, 11); g.lineTo(-5, -2); g.closePath();
    g.moveTo(-4, -4); g.quadraticCurveTo(-9, -9, -7, -16);
    g.moveTo(4, -4); g.quadraticCurveTo(9, -9, 7, -16);
    g.moveTo(-4.5, 1); g.lineTo(-15, 13); g.lineTo(-11, 12); g.lineTo(-12.5, 9.5); g.lineTo(-4, 6);
    g.moveTo(4.5, 1); g.lineTo(15, 13); g.lineTo(11, 12); g.lineTo(12.5, 9.5); g.lineTo(4, 6);
    g.moveTo(0, -9); g.lineTo(0, 4);
    g.stroke();
    g.restore();
    // Wording, right-aligned beside the glyph.
    var name = ((ALIEN_LOOKS[a.type] || {}).name || 'Hostile').toUpperCase();
    var big = Math.round(14 * ts), small = Math.round(10 * ts);
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    g.font = '700 ' + big + 'px "JetBrains Mono", monospace';
    g.fillText(name, bx - 10, cy - small * 0.6);
    g.font = '700 ' + small + 'px "JetBrains Mono", monospace';
    g.fillText('DETECTED', bx - 10, cy + big * 0.55);
    // A thin rule under the wording, like a HUD callout.
    var tw = Math.max(g.measureText('DETECTED').width, big * 0.62 * name.length);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(bx - 10 - tw, cy + big * 0.55 + small * 0.85);
    g.lineTo(bx - 4, cy + big * 0.55 + small * 0.85);
    g.stroke();
    g.restore();
  }

  // Proximity alert: a stack of four lamps at the left edge, lit from the
  // bottom as the nearest damaging object closes in. Green (clear), yellow,
  // red, then all four blinking red when something is on course to hit.
  var PROX = [
    { rgb: '80, 255, 140', word: 'CLEAR' },
    { rgb: '255, 214, 64', word: 'CAUTION' },
    { rgb: HUD_RED, word: 'WARNING' },
    { rgb: HUD_RED, word: 'COLLISION' }
  ];
  function drawProximity(p, t, rm) {
    if (!p || p.level < 0) return;
    var lv = PROX[p.level], ts = Math.min(textScale(), 1.6);
    // Collision blinks fast (steady under reduced motion, where the word says it).
    var on = p.level < 3 || rm || (t % 0.36) < 0.22;
    var lw = Math.round(20 * ts), lh = Math.round(8 * ts), gap = Math.round(4 * ts);
    var stackH = 4 * lh + 3 * gap;
    var x = 16, top = Math.round(CH / 2 + 6 - stackH / 2);
    g.save();
    g.lineJoin = 'miter';
    // Corner brackets round the stack.
    var pad = Math.round(5 * ts), c = Math.round(6 * ts);
    var bx = x - pad, by = top - pad, bw = lw + pad * 2, bh = stackH + pad * 2;
    g.strokeStyle = 'rgba(' + lv.rgb + ', 0.75)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(bx, by + c); g.lineTo(bx, by); g.lineTo(bx + c, by);
    g.moveTo(bx + bw - c, by); g.lineTo(bx + bw, by); g.lineTo(bx + bw, by + c);
    g.moveTo(bx + bw, by + bh - c); g.lineTo(bx + bw, by + bh); g.lineTo(bx + bw - c, by + bh);
    g.moveTo(bx + c, by + bh); g.lineTo(bx, by + bh); g.lineTo(bx, by + bh - c);
    g.stroke();
    // Lamps, bottom up: lit ones take the level's colour.
    for (var i = 0; i < 4; i++) {
      var ly = top + (3 - i) * (lh + gap);
      var lit = i <= p.level && on;
      if (lit) {
        g.shadowColor = 'rgba(' + lv.rgb + ', 0.9)';
        g.shadowBlur = 8;
        g.fillStyle = 'rgba(' + lv.rgb + ', 0.95)';
        g.fillRect(x, ly, lw, lh);
        g.shadowBlur = 0;
        g.fillStyle = 'rgba(255, 255, 255, 0.35)';      // glass highlight
        g.fillRect(x + 1, ly + 1, lw - 2, Math.max(1, Math.round(lh * 0.3)));
      } else {
        g.fillStyle = 'rgba(10, 16, 28, 0.55)';
        g.fillRect(x, ly, lw, lh);
        g.strokeStyle = 'rgba(' + PROX[i].rgb + ', 0.28)';
        g.lineWidth = 1;
        g.strokeRect(x + 0.5, ly + 0.5, lw - 1, lh - 1);
      }
    }
    // Wording beside the stack: the state, then the gap or time to impact.
    if (on) {
      var big = Math.round(11 * ts), small = Math.round(9 * ts), tx = bx + bw + Math.round(8 * ts), cy = CH / 2 + 6;
      g.fillStyle = 'rgb(' + lv.rgb + ')';
      g.shadowColor = 'rgba(' + lv.rgb + ', 0.8)';
      g.shadowBlur = p.level >= 2 ? 6 : 3;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = '700 ' + small + 'px "JetBrains Mono", monospace';
      g.fillText('PROX', tx, cy - big * 0.95);
      g.font = '700 ' + big + 'px "JetBrains Mono", monospace';
      g.fillText(lv.word, tx, cy + 1);
      var info = p.level === 3 ? (p.ttc <= 0.05 ? 'IMPACT' : 'IMPACT ' + p.ttc.toFixed(1) + 'S')
        : isFinite(p.gap) ? 'GAP ' + Math.max(0, Math.round(p.gap)) : 'NO CONTACT';
      g.font = '600 ' + small + 'px "JetBrains Mono", monospace';
      g.globalAlpha = 0.85;
      g.fillText(info, tx, cy + big * 1.05);
    }
    g.restore();
  }

  return { resize: resize, render: render, camera: camera, width: CW, height: CH };
}
