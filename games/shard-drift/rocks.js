/*
 * Shard Drift — rock artwork: outlines (lumpy bodies and faceted diamonds)
 * and the procedural surface textures baked for each rock.
 */
import { Sim, MATERIALS, SURFACES } from './config.js';

// ── Procedural noise for rock textures ───────────────────────────────────
export function makeNoise(seed) {
  var rng = Sim.mulberry32(seed ^ 0x9e3779b9);
  var perm = new Uint8Array(512), vals = new Float32Array(256), i;
  for (i = 0; i < 256; i++) { perm[i] = i; vals[i] = rng(); }
  for (i = 255; i > 0; i--) {
    var j = Math.floor(rng() * (i + 1)), tmp = perm[i];
    perm[i] = perm[j]; perm[j] = tmp;
  }
  for (i = 0; i < 256; i++) perm[i + 256] = perm[i];
  function lattice(x, y) { return vals[perm[(x & 255) + perm[y & 255]]]; }
  function noise(x, y) {
    var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    var a = lattice(xi, yi), b = lattice(xi + 1, yi), c = lattice(xi, yi + 1), d = lattice(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  return function fbm(x, y, octaves) {
    var sum = 0, amp = 0.5, f = 1, norm = 0;
    for (var o = 0; o < octaves; o++) {
      sum += amp * noise(x * f, y * f);
      norm += amp; amp *= 0.5; f *= 2.03;
    }
    return sum / norm;
  };
}

// Bakes a rock's surface into an offscreen canvas: albedo from layered
// noise, impact craters, mineral patches, grain and soft edge darkening.
// Lighting that depends on direction is added per frame (see drawRock), so
// the detail turns with the rock while the light stays put.
export function bakeRockTexture(shape, material, seed, radius, texScale) {
  var surf = SURFACES[material] || SURFACES.stone;
  var rng = Sim.mulberry32(seed ^ 0x51ed270b);
  var fbm = makeNoise(seed);
  var hw = shape.extentX + 2, hh = shape.extentY + 2;
  var cw = Math.max(4, Math.ceil(hw * 2 * texScale)), ch = Math.max(4, Math.ceil(hh * 2 * texScale));

  // Craters: bowls with raised rims, a few large and several small.
  var craters = [];
  var nCr = surf.craters[0] + Math.floor(rng() * (surf.craters[1] - surf.craters[0] + 1));
  if (radius < 20) nCr = Math.max(1, Math.round(nCr / 3));
  for (var c = 0; c < nCr; c++) {
    var ca = rng() * Math.PI * 2, cd = Math.sqrt(rng()) * 0.72;
    var cr = radius * (c === 0 ? 0.26 + rng() * 0.12 : 0.07 + rng() * 0.13) * (surf.craterSize || 1);
    craters.push({ x: Math.cos(ca) * cd * shape.extentX, y: Math.sin(ca) * cd * shape.extentY, r: cr,
      depth: (0.5 + rng() * 0.5) * surf.crater });
  }

  var raw = document.createElement('canvas');
  raw.width = cw; raw.height = ch;
  var rc = raw.getContext('2d');
  var img = rc.createImageData(cw, ch), data = img.data;
  var grainAmt = surf.grain != null ? surf.grain : 0.08;
  var glow = surf.glow, ore = glow && glow.mode === 'ore';
  var glowImg = ore ? rc.createImageData(cw, ch) : null, gdata = ore ? glowImg.data : null;
  var freq = 3.2 / radius;          // feature size scales with the rock
  var ox = rng() * 100, oy = rng() * 100;
  // Silhouette radius by angle, as a lookup table (cheaper than per pixel).
  var LUT = 256, bLut = new Float32Array(LUT);
  for (var li = 0; li < LUT; li++) bLut[li] = shape.boundary((li / LUT) * Math.PI * 2 - Math.PI);
  for (var py = 0; py < ch; py++) {
    var uy = (py + 0.5) / texScale - hh;
    for (var px = 0; px < cw; px++) {
      var ux = (px + 0.5) / texScale - hw;
      var dist = Math.sqrt(ux * ux + uy * uy);
      var bnd = bLut[((Math.atan2(uy, ux) + Math.PI) / (Math.PI * 2) * LUT | 0) % LUT];
      var d = dist / bnd;
      if (d > 1.06) continue;
      // Albedo: broad mottling plus fine grain.
      var n = fbm(ux * freq + ox, uy * freq + oy, 3);
      var fine = fbm(ux * freq * 5 + oy, uy * freq * 5 + ox, 1);
      var tone = 0.18 + 0.82 * Math.min(1, Math.max(0, (n - 0.28) * 1.75));
      tone = tone * 0.8 + fine * 0.2;
      // Mineral patches (rust, verdigris, pale dust).
      var pn = fbm(ux * freq * 1.6 + 37.1, uy * freq * 1.6 - 11.7, 2);
      var patch = Math.min(1, Math.max(0, (pn - 0.55) * 5)) * surf.patchAmt;
      // Craters: darker floor, bright rim, slight shading towards one wall.
      var shade = 0;
      for (var k = 0; k < craters.length; k++) {
        var cr2 = craters[k];
        var cdx = ux - cr2.x, cdy = uy - cr2.y, rr15 = cr2.r * 1.5;
        if (cdx > rr15 || cdx < -rr15 || cdy > rr15 || cdy < -rr15) continue;
        var q = Math.sqrt(cdx * cdx + cdy * cdy) / cr2.r;
        if (q > 1.5) continue;
        if (q < 1) shade -= cr2.depth * 0.42 * (1 - q * q) * (0.75 + 0.25 * ((ux - cr2.x) + (uy - cr2.y)) / cr2.r);
        shade += cr2.depth * 0.28 * Math.exp(-((q - 1) * (q - 1)) / 0.03);
      }
      // Edge darkening (the limb of a lumpy body) and grain.
      var limb = Math.sqrt(Math.max(0, 1 - Math.min(1, d) * Math.min(1, d)));
      var lum = (tone + shade) * (0.45 + 0.55 * Math.pow(limb, 0.6));
      var grain = (rng() - 0.5) * grainAmt;
      if (rng() < surf.speckle) grain += 0.35;
      lum = Math.max(0, lum + grain);
      var i4 = (py * cw + px) * 4;
      for (var ch3 = 0; ch3 < 3; ch3++) {
        var col = surf.dark[ch3] + (surf.light[ch3] - surf.dark[ch3]) * lum;
        col = col * (1 - patch) + surf.patch[ch3] * patch * (0.55 + 0.6 * lum);
        data[i4 + ch3] = col < 0 ? 0 : col > 255 ? 255 : col;
      }
      data[i4 + 3] = 255;
      if (ore) {
        // Glowing ore: bright wherever the broad noise is light, with dark
        // rounded inclusions; brighter still towards the middle.
        var gl = Math.min(1, Math.max(0, (n - 0.36) * 3.2)) * (0.55 + 0.45 * limb) * (0.85 + fine * 0.3);
        var hot = gl * gl;
        for (ch3 = 0; ch3 < 3; ch3++) {
          var gc = glow.color[ch3] * gl + (glow.core[ch3] - glow.color[ch3]) * hot * 0.6;
          gdata[i4 + ch3] = gc < 0 ? 0 : gc > 255 ? 255 : gc;
        }
        gdata[i4 + 3] = 255;
      }
    }
  }
  rc.putImageData(img, 0, 0);

  // Final texture: the noise image clipped to the silhouette (anti-aliased),
  // with thin mineral veins drawn inside it.
  var tex = document.createElement('canvas');
  tex.width = cw; tex.height = ch;
  var tc = tex.getContext('2d');
  tc.setTransform(texScale, 0, 0, texScale, hw * texScale, hh * texScale);
  tc.beginPath();
  tc.moveTo(shape.pts[0][0], shape.pts[0][1]);
  for (var v = 1; v < shape.pts.length; v++) tc.lineTo(shape.pts[v][0], shape.pts[v][1]);
  tc.closePath();
  tc.save();
  tc.clip();
  tc.setTransform(1, 0, 0, 1, 0, 0);
  tc.drawImage(raw, 0, 0);
  tc.setTransform(texScale, 0, 0, texScale, hw * texScale, hh * texScale);
  tc.lineCap = 'round'; tc.lineJoin = 'round';
  shape.seams.forEach(function (seam) {
    tc.beginPath();
    tc.moveTo(seam[0][0], seam[0][1]);
    for (var j = 1; j < seam.length; j++) tc.lineTo(seam[j][0], seam[j][1]);
    tc.strokeStyle = surf.veinGlow; tc.lineWidth = 2.2; tc.stroke();
    tc.strokeStyle = surf.vein; tc.lineWidth = 0.6; tc.stroke();
  });
  tc.restore();
  var glowTex = glow ? bakeGlow(shape, glow, glowImg, rng, radius, cw, ch, hw, hh, texScale) : null;
  return { canvas: tex, glow: glowTex, hw: hw, hh: hh };
}

// The self-lit layer of a glowing rock, clipped to its silhouette: the ore
// glow computed with the albedo, or branching lightning cracks. Drawn with
// additive blending over the lit rock (see paintTexturedRock in game.js).
function bakeGlow(shape, glow, glowImg, rng, radius, cw, ch, hw, hh, texScale) {
  var cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  var g = cv.getContext('2d');
  g.setTransform(texScale, 0, 0, texScale, hw * texScale, hh * texScale);
  g.beginPath();
  g.moveTo(shape.pts[0][0], shape.pts[0][1]);
  for (var v = 1; v < shape.pts.length; v++) g.lineTo(shape.pts[v][0], shape.pts[v][1]);
  g.closePath();
  g.clip();
  if (glowImg) {
    var raw = document.createElement('canvas');
    raw.width = cw; raw.height = ch;
    raw.getContext('2d').putImageData(glowImg, 0, 0);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(raw, 0, 0);
    return cv;
  }
  // Lightning: a few main bolts from a hub near the middle out past the rim,
  // each throwing off shorter forks; a wide soft stroke, then a hot core.
  var bolts = [];
  function bolt(x, y, ang, len, w, depth) {
    var pts = [[x, y]], steps = Math.max(3, Math.round(len / (radius * 0.12)));
    for (var i = 1; i <= steps; i++) {
      ang += (rng() - 0.5) * 0.9;
      x += Math.cos(ang) * len / steps;
      y += Math.sin(ang) * len / steps;
      pts.push([x, y]);
      if (depth < 2 && i < steps && rng() < 0.32) {
        bolt(x, y, ang + (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.7),
          len * (0.3 + rng() * 0.3), w * 0.6, depth + 1);
      }
    }
    bolts.push({ pts: pts, w: w });
  }
  var hx = (rng() - 0.5) * radius * 0.5, hy = (rng() - 0.5) * radius * 0.5;
  var main = radius < 20 ? 2 : 3 + Math.floor(rng() * 2), a0 = rng() * Math.PI * 2;
  for (var m = 0; m < main; m++) {
    bolt(hx, hy, a0 + m * Math.PI * 2 / main + (rng() - 0.5) * 0.8, radius * (1 + rng() * 0.3),
      Math.max(0.9, radius * 0.045), 0);
  }
  var col = glow.color, core = glow.core;
  g.lineCap = 'round'; g.lineJoin = 'round';
  [[3.2, 'rgba(' + col + ', 0.22)'], [1.6, 'rgba(' + col + ', 0.7)'], [0.55, 'rgba(' + core + ', 1)']]
    .forEach(function (pass) {
      g.strokeStyle = pass[1];
      bolts.forEach(function (b) {
        g.lineWidth = b.w * pass[0];
        g.beginPath();
        g.moveTo(b.pts[0][0], b.pts[0][1]);
        for (var i = 1; i < b.pts.length; i++) g.lineTo(b.pts[i][0], b.pts[i][1]);
        g.stroke();
      });
    });
  return cv;
}

// Lumpy silhouette: a smooth radius function from a few random harmonics,
// stretched per size, with an optional impact bite on large rocks. Its mean
// radius stays close to the gameplay radius so collisions still look fair.
export function makeLumpyShape(size, seed, radius, mat) {
  var rng = Sim.mulberry32(seed);
  var spec = {
    large:  { n: 40, sx: 1.0, sy: 0.94, rough: 0.11, bite: true, seams: 2 },
    medium: { n: 30, sx: 1.16, sy: 0.86, rough: 0.13, bite: false, seams: 1 },
    small:  { n: 22, sx: 1.32, sy: 0.74, rough: 0.15, bite: false, seams: 1 }
  }[size];
  var harmonics = [];
  for (var h = 2; h <= 7; h++) {
    harmonics.push({ k: h, amp: spec.rough * (1.6 / h) * (0.5 + rng()), ph: rng() * Math.PI * 2 });
  }
  var biteAt = rng() * Math.PI * 2, biteW = 0.45 + rng() * 0.25;
  function unit(a) {
    var r = 0.93;
    for (var i = 0; i < harmonics.length; i++) r += harmonics[i].amp * Math.sin(harmonics[i].k * a + harmonics[i].ph);
    if (spec.bite) {
      var da = Math.atan2(Math.sin(a - biteAt), Math.cos(a - biteAt)) / biteW;
      if (Math.abs(da) < 1) r -= 0.16 * (1 + Math.cos(da * Math.PI)) / 2;
    }
    return Math.max(0.62, Math.min(1.12, r));
  }
  var pts = [];
  for (var i = 0; i < spec.n; i++) {
    var a = (i / spec.n) * Math.PI * 2;
    var r = unit(a) * radius;
    pts.push([Math.cos(a) * r * spec.sx, Math.sin(a) * r * spec.sy]);
  }
  // Boundary radius at a texture-space angle (accounts for the stretch).
  function boundary(theta) {
    var cx = Math.cos(theta) / spec.sx, cy = Math.sin(theta) / spec.sy;
    var a = Math.atan2(cy, cx);
    var u = unit(a) * radius;
    return u * Math.hypot(Math.cos(a) * spec.sx, Math.sin(a) * spec.sy);
  }
  var extentX = 0, extentY = 0;
  pts.forEach(function (p) { extentX = Math.max(extentX, Math.abs(p[0])); extentY = Math.max(extentY, Math.abs(p[1])); });

  var apex = [(rng() - 0.5) * radius * 0.2, (rng() - 0.5) * radius * 0.2];
  var seams = [];
  for (var s2 = 0; s2 < spec.seams; s2++) {
    var target = pts[Math.floor(rng() * pts.length)];
    var line = [[apex[0] * 0.6, apex[1] * 0.6]];
    var segs = 4 + Math.floor(rng() * 3);
    for (var k = 1; k <= segs; k++) {
      var t = k / segs;
      var jitter = k === segs ? 0 : radius * 0.1;
      line.push([
        line[0][0] + (target[0] * 1.05 - line[0][0]) * t + (rng() - 0.5) * jitter,
        line[0][1] + (target[1] * 1.05 - line[0][1]) * t + (rng() - 0.5) * jitter
      ]);
    }
    seams.push(line);
  }
  return { textured: true, pts: pts, apex: apex, seams: seams, cracks: [], mat: mat,
    boundary: boundary, extentX: extentX, extentY: extentY, tex: null, texScale: 0 };
}

// ── Rock artwork ─────────────────────────────────────────────────────────
// Every type but diamond is a lumpy body with a baked surface texture;
// diamonds are faceted crystals drawn as vectors.
export function makeRockShape(size, seed, radius, material) {
  var mat = MATERIALS[material] || MATERIALS.stone;
  var rng = Sim.mulberry32(seed);
  if (material !== 'diamond') return makeLumpyShape(size, seed, radius, mat);
  var spec = {
    // n vertices, radius jitter range, x/y stretch, notch depth
    large:  { n: 11, min: 0.8, max: 1.0, sx: 1.0, sy: 1.0, notch: 0.62, seams: 3 },
    medium: { n: 7,  min: 0.72, max: 1.0, sx: 1.18, sy: 0.88, notch: 0, seams: 2 },
    small:  { n: 5,  min: 0.65, max: 1.0, sx: 1.4, sy: 0.68, notch: 0, seams: 1 }
  }[size];

  var pts = [];
  var notchAt = spec.notch ? Math.floor(rng() * spec.n) : -1;
  for (var i = 0; i < spec.n; i++) {
    var a = (i / spec.n) * Math.PI * 2 + (rng() - 0.5) * (Math.PI * 2 / spec.n) * 0.5;
    var f = i === notchAt ? spec.notch : spec.min + (spec.max - spec.min) * rng();
    pts.push([Math.cos(a) * radius * f * spec.sx, Math.sin(a) * radius * f * spec.sy]);
  }

  // Facets: a fan from an off-centre apex, each shaded by its edge normal.
  var apex = [(rng() - 0.5) * radius * 0.3, (rng() - 0.5) * radius * 0.3];
  var facets = [];
  for (i = 0; i < pts.length; i++) {
    var p0 = pts[i], p1 = pts[(i + 1) % pts.length];
    var mx = (p0[0] + p1[0]) / 2 - apex[0], my = (p0[1] + p1[1]) / 2 - apex[1];
    var len = Math.hypot(mx, my) || 1;
    var light = (mx / len) * -0.55 + (my / len) * -0.83; // light from upper-left
    var l = Math.round(mat.lMin + mat.lRange * (light + 1) / 2 + rng() * 5);
    facets.push({ p0: p0, p1: p1, color: 'hsla(' + mat.hue + ', ' + mat.sat + '%, ' + l + '%, ' + mat.alpha + ')' });
  }

  // Amber seams: jagged cracks running from near the apex to the rim.
  var seams = [];
  for (var s = 0; s < spec.seams; s++) {
    var target = pts[Math.floor(rng() * pts.length)];
    var line = [[apex[0] * 0.6, apex[1] * 0.6]];
    var segs = 3 + Math.floor(rng() * 2);
    for (var k = 1; k <= segs; k++) {
      var t = k / segs;
      var jitter = k === segs ? 0 : radius * 0.14;
      line.push([
        line[0][0] + (target[0] * 1.05 - line[0][0]) * t + (rng() - 0.5) * jitter,
        line[0][1] + (target[1] * 1.05 - line[0][1]) * t + (rng() - 0.5) * jitter
      ]);
    }
    seams.push(line);
  }

  // Fracture lines shown once a tough rock has been chipped.
  var cracks = [];
  var crackStart = rng() * Math.PI * 2;
  for (var c = 0; c < 3; c++) {
    var ang = crackStart + c * (Math.PI * 2 / 3) + (rng() - 0.5) * 0.6;
    var crack = [[apex[0], apex[1]]];
    for (var q = 1; q <= 3; q++) {
      var d = radius * 0.9 * q / 3;
      var wob = (rng() - 0.5) * 0.5;
      crack.push([apex[0] + Math.cos(ang + wob) * d, apex[1] + Math.sin(ang + wob) * d]);
    }
    cracks.push(crack);
  }
  return { pts: pts, apex: apex, facets: facets, seams: seams, cracks: cracks, mat: mat };
}
