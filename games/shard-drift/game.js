/*
 * Shard Drift — page shell: rendering, audio, input, overlays and lifecycle.
 * Gameplay rules live in sim.js (window.ShardDriftSim).
 *
 * All artwork is drawn procedurally on a canvas and all sound is synthesised
 * with the Web Audio API at runtime: there are no third-party assets.
 *
 * Usage: ShardDrift.mount(containerElement) → { destroy() }
 */
(function () {
  'use strict';

  var Sim = window.ShardDriftSim;
  var T = Sim.TUNING;
  // The rules panel loads the README that sits next to this script.
  var README_URL = (function () {
    try { return new URL('README.md', document.currentScript.src).href; }
    catch (e) { return '/games/shard-drift/README.md'; }
  })();
  var W = T.arena.width;
  var H = T.arena.height;

  // Visual-only settings (gameplay tuning lives in sim.js).
  var FX = {
    stars: [
      { count: 90, depth: 0.015, size: 0.8, alpha: 0.45 },
      { count: 45, depth: 0.04,  size: 1.2, alpha: 0.65 },
      { count: 18, depth: 0.08,  size: 1.7, alpha: 0.9 }
    ],
    exhaustRate: 70,          // particles per second per thruster
    maxParticles: 450,
    reducedParticleScale: 0.3,
    debris: { large: 16, medium: 11, small: 7, ship: 30, alien: 26, shield: 22 },
    shieldRadius: 27,         // drawn radius of the equipped shield
    alienTrailRate: 30,       // trail particles per second
    chipFlash: 0.14,          // seconds a chipped rock flashes
    nukeFlash: 0.45,          // seconds of the nuke's arena flash
    nukeRing: 0.5,            // seconds the nuke ring takes to cross the arena
    chipSparks: 8,
    shake: { rock: 2.5, ship: 9, decay: 6 },
    popupTime: 0.8,
    waveBannerTime: 1.8
  };

  var COLORS = {
    space: '#05070d',
    copper: '#c8733a',
    copperLight: '#efa673',
    copperDark: '#6e3518',
    cyan: '#5ef0ff',
    amber: '#ffb347',
    amberDeep: '#e07b1a',
    shotCore: '#f4f8ff',
    alien: '#9b5cff',
    alienLight: '#dcc4ff',
    alienCore: '#c6ff6b',
    buoyShell: '#3a2a5c',
    buoyLight: '#c6ff6b',
    buoyWarn: '#ff5a4f',
    blast: 'rgba(214, 190, 255, 0.9)',
    shield: '#7ab8ff',
    shieldArc: '#e4f3ff',
    shotGlow: 'rgba(140, 190, 255, 0.55)',
    halo: '#9fe8ff',
    haloRim: '#ffffff',
    rapid: '#ff6bd6',
    rapidCore: '#ffe3f6',
    rapidGlow: 'rgba(255, 107, 214, 0.5)',
    missile: '#ff8a2a',
    crate: '#4b5a2e',
    crateDark: '#2c3519',
    crateEdge: '#9aa86a',
    missileBody: '#e9edf5',
    missileNose: '#ff4a3d',
    crosshair: '#ff4a3d',
    smoke: '#b9c0cc'
  };

  var SHIP_SCALE = 1.35; // ship artwork scale (hitbox is TUNING.ship.hitRadius)

  var STORAGE_KEYS = {
    best: 'shardDrift.best', muted: 'shardDrift.muted', music: 'shardDrift.titleMusic',
    player: 'shardDrift.playerId',     // random id for the global leaderboard
    pilot: 'shardDrift.pilotName',     // pilot name the leaderboard assigned
    pending: 'shardDrift.boardPending' // best score not yet sent (offline)
  };
  var Board = window.ShardDriftLeaderboard || null;

  // ── Storage (survives being unavailable, e.g. blocked or private mode) ──
  var storage = (function () {
    var memory = {};
    var ls = null;
    try {
      ls = window.localStorage;
      var probe = '__sd_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
    } catch (e) { ls = null; }
    return {
      get: function (k) {
        try { if (ls) return ls.getItem(k); } catch (e) { /* fall through */ }
        return Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null;
      },
      set: function (k, v) {
        memory[k] = String(v);
        try { if (ls) ls.setItem(k, String(v)); } catch (e) { /* memory only */ }
      }
    };
  })();

  // ── Audio: all sounds synthesised, started only after Play ───────────────
  function createAudio(initiallyMuted) {
    var ctx = null, master = null, noiseBuf = null, thrustGain = null, alienGain = null, shieldGain = null;
    var muted = initiallyMuted;
    var VOLUME = 0.5;

    function ensure() {
      if (ctx) {
        if (ctx.state === 'suspended') ctx.resume().catch(function () {});
        return true;
      }
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try { ctx = new AC(); } catch (e) { ctx = null; return false; }
      master = ctx.createGain();
      master.gain.value = muted ? 0 : VOLUME;
      master.connect(ctx.destination);

      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var data = noiseBuf.getChannelData(0);
      for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      // Continuous thruster rumble, gated by a gain node.
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      var lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      thrustGain = ctx.createGain();
      thrustGain.gain.value = 0;
      src.connect(lp); lp.connect(thrustGain); thrustGain.connect(master);
      src.start();

      // Alien presence: a warbling two-tone hum, gated like the thruster.
      var hum = ctx.createOscillator();
      hum.type = 'triangle';
      hum.frequency.value = 330;
      var lfo = ctx.createOscillator();
      lfo.frequency.value = 6;
      var lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 45;
      lfo.connect(lfoDepth); lfoDepth.connect(hum.frequency);
      var hum2 = ctx.createOscillator();
      hum2.type = 'sine';
      hum2.frequency.value = 497;
      lfoDepth.connect(hum2.frequency);
      alienGain = ctx.createGain();
      alienGain.gain.value = 0;
      hum.connect(alienGain); hum2.connect(alienGain); alienGain.connect(master);
      hum.start(); hum2.start(); lfo.start();

      // Shield: low electric buzz (sawtooth through a bandpass, chopped by a
      // fast tremolo), gated like the thruster.
      var buzz = ctx.createOscillator();
      buzz.type = 'sawtooth';
      buzz.frequency.value = 96;
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 1.4;
      var trem = ctx.createGain();
      trem.gain.value = 0.6;
      var tremLfo = ctx.createOscillator();
      tremLfo.type = 'square';
      tremLfo.frequency.value = 23;
      var tremDepth = ctx.createGain();
      tremDepth.gain.value = 0.4;
      tremLfo.connect(tremDepth); tremDepth.connect(trem.gain);
      shieldGain = ctx.createGain();
      shieldGain.gain.value = 0;
      buzz.connect(bp); bp.connect(trem); trem.connect(shieldGain); shieldGain.connect(master);
      buzz.start(); tremLfo.start();
      return true;
    }

    function live() { return ctx && ctx.state === 'running' && !muted; }

    function env(g, t0, peak, attack, decay) {
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    }

    function noiseBurst(t0, filterType, freq, q, peak, decay) {
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      var f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.setValueAtTime(freq, t0);
      f.Q.value = q;
      var g = ctx.createGain();
      env(g, t0, peak, 0.004, decay);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t0, Math.random() * 0.5);
      src.stop(t0 + decay + 0.05);
      return f;
    }

    // ── Title music ─────────────────────────────────────────────────────
    // An original looping "alien action" track, synthesised like everything
    // else. Notes are scheduled a little ahead of the audio clock from the
    // page's animation loop (musicTick), so it needs no timers and stops
    // with the loop. 132 BPM, 16th-note grid, 8 bars in E Phrygian/minor.
    var M = {
      bpm: 132,
      volume: 0.42,           // relative to the master volume
      lookahead: 0.3,         // seconds scheduled ahead of the audio clock
      steps: 128,             // 8 bars × 16
      // Per bar: bass root and arpeggio chord (MIDI notes).
      roots: [40, 40, 41, 38, 36, 36, 33, 35],            // E E F D C C A B
      chords: [[64, 67, 71, 76], [64, 67, 71, 76], [65, 69, 72, 77], [62, 65, 69, 74],
               [60, 64, 67, 72], [60, 64, 67, 72], [57, 60, 64, 69], [59, 63, 66, 71]],
      // Theremin lead: [step in bar, MIDI note, length in steps].
      lead: [
        [[0, 71, 6], [6, 72, 2], [8, 71, 4], [12, 67, 4]],
        [[0, 64, 10], [12, 65, 4]],
        [[0, 69, 6], [6, 72, 2], [8, 77, 8]],
        [[0, 74, 4], [4, 72, 4], [8, 69, 8]],
        [[0, 67, 6], [6, 71, 2], [8, 72, 8]],
        [[0, 76, 4], [4, 74, 4], [8, 72, 4], [12, 71, 4]],
        [[0, 69, 12], [12, 72, 4]],
        [[0, 71, 8], [8, 75, 4], [12, 78, 4]]
      ],
      kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
      bassOct: [0, 0, 12, 0, 0, 12, 0, 12, 0, 0, 12, 0, 0, 12, 7, 12]
    };
    var music = null; // { gain, arpFilter, leadOsc, leadGain, vibDepth, step, time, loop }

    function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

    function mVoice(t0, type, freq, peak, decay, dest, glideTo) {
      var o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t0 + decay);
      var g = ctx.createGain();
      env(g, t0, peak, 0.004, decay);
      o.connect(g); g.connect(dest);
      o.start(t0);
      o.stop(t0 + decay + 0.05);
      return o;
    }

    function mNoise(t0, type, freq, q, peak, decay, dest) {
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      var f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      var g = ctx.createGain();
      env(g, t0, peak, 0.002, decay);
      src.connect(f); f.connect(g); g.connect(dest);
      src.start(t0, Math.random() * 0.5);
      src.stop(t0 + decay + 0.05);
    }

    function scheduleStep(n, t) {
      var stepDur = 60 / M.bpm / 4;
      var bar = Math.floor(n / 16), s = n % 16, out = music.gain;
      var intro = music.loop === 0 && bar < 2; // first two bars: bass and hats only

      // Drums.
      if (M.kick[s] && !intro) {
        mVoice(t, 'sine', 150, 0.9, 0.22, out, 42);
        mNoise(t, 'lowpass', 900, 0.7, 0.12, 0.02, out);
      }
      if (M.snare[s] && !intro) {
        mNoise(t, 'bandpass', 1900, 0.8, s === 15 ? 0.18 : 0.42, 0.15, out);
        mVoice(t, 'triangle', 230, 0.16, 0.08, out, 160);
      }
      if (s % 2 === 0 || s === 15) mNoise(t, 'highpass', 7500, 0.8, s === 14 ? 0.12 : 0.06, s === 14 ? 0.16 : 0.035, out);

      // Bass: pulsing 16ths with octave jumps, through a resonant lowpass.
      var bf = mtof(M.roots[bar] + M.bassOct[s]);
      var bo = ctx.createOscillator();
      bo.type = 'sawtooth';
      bo.frequency.value = bf;
      var lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = 7;
      lp.frequency.setValueAtTime(1400, t);
      lp.frequency.exponentialRampToValueAtTime(220, t + stepDur * 0.9);
      var bg = ctx.createGain();
      env(bg, t, s % 4 === 0 ? 0.3 : 0.2, 0.003, stepDur * 0.95);
      bo.connect(lp); lp.connect(bg); bg.connect(out);
      bo.start(t); bo.stop(t + stepDur + 0.05);

      // Arpeggio: up-down through the bar's chord, swept by a slow filter.
      var chord = M.chords[bar];
      var order = [0, 1, 2, 3, 2, 1, 2, 3];
      var sweep = 1500 + 1300 * Math.sin(n / M.steps * Math.PI * 2);
      music.arpFilter.frequency.setValueAtTime(sweep, t);
      if (!intro) mVoice(t, 'square', mtof(chord[order[s % 8]] + (s >= 8 ? 12 : 0)), 0.045, stepDur * 0.8, music.arpFilter);

      // Theremin lead: one oscillator gliding between notes, with vibrato.
      if (!intro) {
        var notes = M.lead[bar];
        for (var i = 0; i < notes.length; i++) {
          if (notes[i][0] !== s) continue;
          var f = mtof(notes[i][1]);
          music.leadOsc.frequency.setTargetAtTime(f, t, 0.035);
          music.vibDepth.gain.setTargetAtTime(f * 0.014, t, 0.1);
          music.leadGain.gain.setTargetAtTime(0.16, t, 0.03);
          music.leadGain.gain.setTargetAtTime(0.05, t + notes[i][2] * stepDur - 0.06, 0.05);
        }
      }

      // Alien warble every four bars.
      if (s === 0 && bar % 4 === 0 && !intro) {
        var w = mVoice(t, 'sine', 2600, 0.05, 1.3, out, 260);
        var wl = ctx.createOscillator(); wl.frequency.value = 11;
        var wd = ctx.createGain(); wd.gain.value = 140;
        wl.connect(wd); wd.connect(w.frequency);
        wl.start(t); wl.stop(t + 1.4);
      }
    }

    function musicStart() {
      if (!ctx || music) return;
      var t = ctx.currentTime;
      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(M.volume, t + 1.2);
      gain.connect(master);
      var arpFilter = ctx.createBiquadFilter();
      arpFilter.type = 'lowpass'; arpFilter.Q.value = 4; arpFilter.frequency.value = 1500;
      arpFilter.connect(gain);
      var leadOsc = ctx.createOscillator();
      leadOsc.type = 'sine';
      leadOsc.frequency.value = mtof(71);
      var vib = ctx.createOscillator(); vib.frequency.value = 5.6;
      var vibDepth = ctx.createGain(); vibDepth.gain.value = 6;
      vib.connect(vibDepth); vibDepth.connect(leadOsc.frequency);
      var leadTone = ctx.createBiquadFilter();
      leadTone.type = 'lowpass'; leadTone.frequency.value = 2600;
      var leadGain = ctx.createGain(); leadGain.gain.value = 0;
      leadOsc.connect(leadTone); leadTone.connect(leadGain); leadGain.connect(gain);
      leadOsc.start(t); vib.start(t);
      music = { gain: gain, arpFilter: arpFilter, leadOsc: leadOsc, vib: vib, leadGain: leadGain,
        vibDepth: vibDepth, step: 0, time: t + 0.06, loop: 0 };
    }

    function musicStop(fade) {
      if (!music) return;
      fade = fade == null ? 0.8 : fade;
      if (ctx) {
        var t = ctx.currentTime;
        music.gain.gain.cancelScheduledValues(t);
        music.gain.gain.setValueAtTime(Math.max(music.gain.gain.value, 0.0001), t);
        music.gain.gain.exponentialRampToValueAtTime(0.0001, t + fade);
        try { music.leadOsc.stop(t + fade + 0.05); music.vib.stop(t + fade + 0.05); } catch (e) { /* stopped */ }
      }
      music = null;
    }

    function musicTick() {
      if (!music || !ctx || ctx.state !== 'running') return;
      var stepDur = 60 / M.bpm / 4;
      var now = ctx.currentTime;
      // After a long stall, skip ahead rather than play a burst of late notes.
      if (music.time < now - 0.1) music.time = now + 0.05;
      while (music.time < now + M.lookahead) {
        scheduleStep(music.step, music.time);
        music.time += stepDur;
        music.step = (music.step + 1) % M.steps;
        if (music.step === 0) music.loop++;
      }
    }

    function tone(t0, type, f0, f1, peak, decay) {
      var o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + decay);
      var g = ctx.createGain();
      env(g, t0, peak, 0.005, decay);
      o.connect(g); g.connect(master);
      o.start(t0);
      o.stop(t0 + decay + 0.05);
    }

    return {
      ensure: ensure,
      musicStart: musicStart,
      musicStop: musicStop,
      musicTick: musicTick,
      get musicPlaying() { return !!music; },
      get running() { return !!ctx && ctx.state === 'running'; },
      shot: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Crisp descending "tick": distinct from the noisy impacts.
        tone(t, 'triangle', 1900, 520, 0.16, 0.075);
        tone(t, 'sine', 3800, 2400, 0.04, 0.03);
      },
      impact: function (size, material) {
        if (!live()) return;
        var t = ctx.currentTime;
        var p = { large: [240, 0.42, 110], medium: [520, 0.3, 160], small: [1100, 0.2, 240] }[size];
        noiseBurst(t, 'bandpass', p[0], 1.1, 0.55, p[1]);
        tone(t, 'sine', p[2], p[2] * 0.5, 0.35, p[1] * 0.8);
        // Material colour on top of the base crunch.
        if (material === 'iron') {
          tone(t, 'square', p[2] * 1.6, p[2] * 1.1, 0.07, 0.18);      // dull clank
        } else if (material === 'copper') {
          tone(t, 'triangle', p[2] * 4, p[2] * 3.8, 0.1, 0.35);       // soft bell
        } else if (material === 'diamond') {
          [2093, 2637, 3136].forEach(function (f, i) {                 // glassy shimmer
            tone(t + i * 0.035, 'sine', f, f * 0.98, 0.07, 0.22);
          });
        }
      },
      rapidShot: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Lighter, shorter tick so 30 shots a second read as a buzzing stream.
        tone(t, 'square', 2600, 900, 0.05, 0.035);
      },
      rapidUp: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Overclock: a sawtooth whine spinning up, then a bright lock-in.
        tone(t, 'sawtooth', 180, 1400, 0.09, 0.45);
        tone(t + 0.02, 'square', 360, 2800, 0.04, 0.45);
        tone(t + 0.45, 'triangle', 1760, 1760, 0.14, 0.18);
        tone(t + 0.52, 'triangle', 2349, 2349, 0.12, 0.22);
      },
      rapidDown: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone(t, 'sawtooth', 1400, 160, 0.07, 0.5);
      },
      buoyDrop: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone(t + 0.35, 'sine', 1200, 1200, 0.1, 0.18);
        tone(t + 0.55, 'sine', 1200, 1200, 0.08, 0.18);
      },
      buoyTick: function (urgent) {
        if (!live()) return;
        var t = ctx.currentTime;
        tone(t, 'square', urgent ? 1400 : 1000, urgent ? 1400 : 1000, 0.06, 0.06);
      },
      pickup: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        [660, 880, 1175, 1568].forEach(function (f, i) {
          tone(t + i * 0.06, 'triangle', f, f, 0.15, 0.2);
        });
      },
      blast: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        var f = noiseBurst(t, 'lowpass', 2200, 0.8, 0.75, 0.7);
        f.frequency.exponentialRampToValueAtTime(160, t + 0.6);
        tone(t, 'sine', 160, 45, 0.45, 0.6);
      },
      nuke: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        var f = noiseBurst(t, 'lowpass', 5000, 0.6, 0.9, 1.4);
        f.frequency.exponentialRampToValueAtTime(90, t + 1.3);
        tone(t, 'sawtooth', 220, 30, 0.3, 1.2);
        tone(t, 'sine', 90, 28, 0.5, 1.3);
      },
      bzzzt: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Harsh crackling discharge: square + sawtooth chopped at ~45 Hz.
        var g = ctx.createGain();
        env(g, t, 0.32, 0.005, 0.45);
        var chop = ctx.createGain();
        chop.gain.value = 0.5;
        var lfo = ctx.createOscillator();
        lfo.type = 'square';
        lfo.frequency.value = 45;
        var depth = ctx.createGain();
        depth.gain.value = 0.5;
        lfo.connect(depth); depth.connect(chop.gain);
        var o1 = ctx.createOscillator(); o1.type = 'sawtooth';
        o1.frequency.setValueAtTime(180, t); o1.frequency.exponentialRampToValueAtTime(70, t + 0.45);
        var o2 = ctx.createOscillator(); o2.type = 'square';
        o2.frequency.setValueAtTime(187, t); o2.frequency.exponentialRampToValueAtTime(74, t + 0.45);
        o1.connect(chop); o2.connect(chop); chop.connect(g); g.connect(master);
        [o1, o2, lfo].forEach(function (o) { o.start(t); o.stop(t + 0.5); });
        noiseBurst(t, 'highpass', 2500, 0.8, 0.25, 0.3);
      },
      missileHiss: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Compressed-air push: a bright noise hiss sweeping down.
        var f = noiseBurst(t, 'bandpass', 7000, 1.2, 0.32, 0.42);
        f.frequency.exponentialRampToValueAtTime(2200, t + 0.4);
        noiseBurst(t, 'highpass', 5000, 0.7, 0.1, 0.25);
      },
      missileBoost: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Rocket ignition: a thump, then a rising roar and whoosh.
        tone(t, 'sine', 110, 50, 0.35, 0.25);
        var f = noiseBurst(t, 'lowpass', 400, 0.9, 0.42, 0.75);
        f.frequency.exponentialRampToValueAtTime(3200, t + 0.55);
        tone(t + 0.02, 'sawtooth', 90, 260, 0.08, 0.6);
      },
      missileLock: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone(t, 'square', 1760, 1760, 0.05, 0.06);
        tone(t + 0.08, 'square', 2350, 2350, 0.05, 0.08);
      },
      missileUp: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Two mechanical "clunks" locking the missiles onto the hull.
        [0, 0.12].forEach(function (d) {
          tone(t + d, 'square', 320, 160, 0.09, 0.08);
          noiseBurst(t + d, 'bandpass', 1800, 2, 0.12, 0.05);
        });
        tone(t + 0.26, 'triangle', 880, 1320, 0.1, 0.18);
      },
      missileFizzle: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        noiseBurst(t, 'lowpass', 900, 0.7, 0.12, 0.3);
      },
      haloUp: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Three crystalline pings spinning up, one per diamond.
        [1318.5, 1760, 2349].forEach(function (f, i) {
          tone(t + i * 0.08, 'sine', f, f * 1.01, 0.12, 0.3);
          tone(t + i * 0.08, 'triangle', f * 2, f * 2, 0.03, 0.12);
        });
      },
      haloHit: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Bright glassy "clink" on top of the rock impact.
        tone(t, 'triangle', 3200, 2400, 0.12, 0.12);
        tone(t, 'sine', 4800, 4100, 0.05, 0.08);
        noiseBurst(t, 'highpass', 4000, 1, 0.12, 0.08);
      },
      shieldUp: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone(t, 'sawtooth', 220, 880, 0.1, 0.25);
        tone(t + 0.05, 'sine', 660, 1320, 0.12, 0.25);
      },
      shieldDrop: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone(t, 'sine', 1568, 1568, 0.08, 0.14);
        tone(t + 0.1, 'sine', 2093, 2093, 0.08, 0.2);
      },
      shieldFade: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone(t, 'sawtooth', 300, 60, 0.07, 0.4);
      },
      lifeUp: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
          tone(t + i * 0.07, 'triangle', f, f, 0.14, i === 4 ? 0.45 : 0.16);
        });
        tone(t + 0.28, 'sine', 261.6, 523.25, 0.1, 0.4);
      },
      bonus: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        [1046.5, 1318.5, 1568, 2093].forEach(function (f, i) {
          tone(t + i * 0.05, 'square', f, f, 0.06, 0.12);
        });
      },
      setShield: function (on) {
        if (!ctx || !shieldGain) return;
        shieldGain.gain.setTargetAtTime(on ? 0.05 : 0, ctx.currentTime, 0.05);
      },
      chip: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        // Hard crystalline "tink": clearly not a break.
        tone(t, 'sine', 2600, 2500, 0.16, 0.12);
        tone(t, 'sine', 3900, 3850, 0.07, 0.08);
        noiseBurst(t, 'highpass', 4000, 0.7, 0.12, 0.05);
      },
      shipDestroyed: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        var f = noiseBurst(t, 'lowpass', 1600, 0.7, 0.7, 1.0);
        f.frequency.exponentialRampToValueAtTime(110, t + 0.9);
        tone(t, 'sawtooth', 120, 38, 0.22, 0.8);
      },
      waveClear: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
          tone(t + i * 0.09, 'triangle', f, f, 0.18, 0.32);
        });
      },
      respawn: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone(t, 'sine', 320, 760, 0.14, 0.32);
      },
      setThrust: function (on) {
        if (!ctx || !thrustGain) return;
        thrustGain.gain.setTargetAtTime(on ? 0.22 : 0, ctx.currentTime, 0.04);
      },
      alienDestroyed: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        noiseBurst(t, 'highpass', 900, 0.8, 0.45, 0.35);
        // Bright falling chirp, then a rising bonus chime.
        tone(t, 'square', 1400, 180, 0.12, 0.3);
        [880, 1318.5, 1760].forEach(function (f, i) {
          tone(t + 0.12 + i * 0.07, 'sine', f, f, 0.16, 0.25);
        });
      },
      setAlien: function (on) {
        if (!ctx || !alienGain) return;
        alienGain.gain.setTargetAtTime(on ? 0.07 : 0, ctx.currentTime, 0.08);
      },
      setMuted: function (m) {
        muted = m;
        if (master) master.gain.setTargetAtTime(m ? 0 : VOLUME, ctx.currentTime, 0.02);
      },
      suspend: function () {
        if (ctx && ctx.state === 'running') ctx.suspend().catch(function () {});
      },
      close: function () {
        if (ctx) {
          try { ctx.close(); } catch (e) { /* already closed */ }
        }
        ctx = null; master = null; thrustGain = null; alienGain = null; shieldGain = null;
        music = null;
      }
    };
  }

  // ── Rock materials: facet shading, seam and rim colours ──────────────────
  // facet: hue / saturation / lightness range (+ alpha) for the faceted body.
  var MATERIALS = {
    stone: {   // charcoal with amber mineral seams
      hue: 220, sat: 7, lMin: 22, lRange: 16, alpha: 1,
      seam: '#ffb347', seamGlow: 'rgba(224, 123, 26, 0.35)',
      rim: 'rgba(175, 182, 196, 0.55)', ridge: 'rgba(150, 156, 170, 0.18)',
      spark: '#ffb347', crack: 'rgba(255, 225, 170, 0.9)'
    },
    iron: {    // cool blued steel with rust seams; strong metallic contrast
      hue: 212, sat: 16, lMin: 22, lRange: 28, alpha: 1,
      seam: '#d9622f', seamGlow: 'rgba(170, 60, 25, 0.4)',
      rim: 'rgba(196, 210, 230, 0.75)', ridge: 'rgba(210, 222, 240, 0.25)',
      spark: '#ffd2a8', crack: 'rgba(255, 210, 180, 0.9)'
    },
    copper: {  // reddish native copper with verdigris seams
      hue: 16, sat: 48, lMin: 22, lRange: 22, alpha: 1,
      seam: '#46d6a8', seamGlow: 'rgba(40, 170, 130, 0.35)',
      rim: 'rgba(238, 160, 120, 0.6)', ridge: 'rgba(255, 190, 150, 0.2)',
      spark: '#7cf0c8', crack: 'rgba(200, 255, 235, 0.9)'
    },
    diamond: { // pale ice-blue crystal, white seams and glints
      hue: 192, sat: 70, lMin: 56, lRange: 30, alpha: 0.86,
      seam: '#ffffff', seamGlow: 'rgba(150, 230, 255, 0.55)',
      rim: 'rgba(225, 250, 255, 0.95)', ridge: 'rgba(255, 255, 255, 0.45)',
      spark: '#e8fbff', crack: 'rgba(255, 255, 255, 0.95)'
    }
  };

  // Surface colours for the textured (non-crystal) rocks, in RGB 0–255.
  // base: average rock colour; dark/light: the noise range around it; patch:
  // a second mineral that shows through in blotches (rust, verdigris, dust);
  // vein: thin mineral seams; crater: how pronounced impact craters are;
  // sheen: strength of the metallic highlight drawn each frame.
  var SURFACES = {
    stone:  { dark: [44, 42, 42], light: [128, 121, 112], patch: [160, 136, 102], patchAmt: 0.3,
              vein: 'rgba(255, 179, 71, 0.5)', veinGlow: 'rgba(224, 123, 26, 0.16)',
              craters: [5, 9], crater: 1, speckle: 0.035, sheen: 0 },
    iron:   { dark: [42, 48, 58], light: [128, 140, 156], patch: [138, 70, 38], patchAmt: 0.55,
              vein: 'rgba(217, 98, 47, 0.45)', veinGlow: 'rgba(170, 60, 25, 0.16)',
              craters: [3, 6], crater: 0.7, speckle: 0.012, sheen: 0.55 },
    copper: { dark: [70, 34, 22], light: [196, 112, 72], patch: [62, 170, 132], patchAmt: 0.5,
              vein: 'rgba(70, 214, 168, 0.45)', veinGlow: 'rgba(40, 170, 130, 0.16)',
              craters: [3, 6], crater: 0.75, speckle: 0.01, sheen: 0.45 }
  };

  // ── Procedural noise for rock textures ───────────────────────────────────
  function makeNoise(seed) {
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
  function bakeRockTexture(shape, material, seed, radius, texScale) {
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
      var cr = radius * (c === 0 ? 0.26 + rng() * 0.12 : 0.07 + rng() * 0.13);
      craters.push({ x: Math.cos(ca) * cd * shape.extentX, y: Math.sin(ca) * cd * shape.extentY, r: cr,
        depth: (0.5 + rng() * 0.5) * surf.crater });
    }

    var raw = document.createElement('canvas');
    raw.width = cw; raw.height = ch;
    var rc = raw.getContext('2d');
    var img = rc.createImageData(cw, ch), data = img.data;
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
        var grain = (rng() - 0.5) * 0.08;
        if (rng() < surf.speckle) grain += 0.35;
        lum = Math.max(0, lum + grain);
        var i4 = (py * cw + px) * 4;
        for (var ch3 = 0; ch3 < 3; ch3++) {
          var col = surf.dark[ch3] + (surf.light[ch3] - surf.dark[ch3]) * lum;
          col = col * (1 - patch) + surf.patch[ch3] * patch * (0.55 + 0.6 * lum);
          data[i4 + ch3] = col < 0 ? 0 : col > 255 ? 255 : col;
        }
        data[i4 + 3] = 255;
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
    return { canvas: tex, hw: hw, hh: hh };
  }

  // Lumpy silhouette: a smooth radius function from a few random harmonics,
  // stretched per size, with an optional impact bite on large rocks. Its mean
  // radius stays close to the gameplay radius so collisions still look fair.
  function makeLumpyShape(size, seed, radius, mat) {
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
  // Stone, iron and copper rocks are lumpy bodies with a baked surface
  // texture; diamonds are faceted crystals drawn as vectors.
  function makeRockShape(size, seed, radius, material) {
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

  // ── DOM template ─────────────────────────────────────────────────────────
  var TEMPLATE =
    '<div class="sd-hud" role="group" aria-label="Game status">' +
      '<div class="sd-stat"><span class="sd-label">Score</span><span class="sd-val" data-hud="score">0</span></div>' +
      '<div class="sd-stat"><span class="sd-label">Best</span><span class="sd-val" data-hud="best">0</span></div>' +
      '<div class="sd-stat"><span class="sd-label">Wave</span><span class="sd-val" data-hud="wave">–</span></div>' +
      '<div class="sd-stat sd-lives-stat"><span class="sd-label">Lives</span><span class="sd-val sd-lives" data-hud="lives" aria-label="3 lives">3</span>' +
        '<span class="sd-repair-bar" title="Repair meter: fills with kills, a full meter gives an extra life"><span data-hud="repair-bar"></span></span>' +
      '</div>' +
      '<div class="sd-stat sd-streak" data-hud="streak-wrap" aria-hidden="true">' +
        '<span class="sd-label">Streak</span><span class="sd-val" data-hud="streak">×1</span>' +
        '<span class="sd-streak-bar"><span data-hud="streak-bar"></span></span>' +
      '</div>' +
      '<div class="sd-stat sd-shield-stat"><span class="sd-label">Shield</span><span class="sd-val" data-hud="shield">–</span></div>' +
      '<div class="sd-stat sd-halo-stat"><span class="sd-label">Halo</span><span class="sd-val" data-hud="halo">–</span></div>' +
      '<div class="sd-stat sd-rapid-stat"><span class="sd-label">Rapid</span><span class="sd-val" data-hud="rapid">–</span></div>' +
      '<div class="sd-stat sd-nukes"><span class="sd-label">Nukes</span><span class="sd-val" data-hud="nukes">0</span></div>' +
      '<div class="sd-hud-actions">' +
        '<button type="button" class="sd-btn sd-btn-small sd-nuke-btn" data-action="nuke" aria-label="Use nuke (key 1)" disabled>Nuke</button>' +
        '<button type="button" class="sd-btn sd-btn-small sd-missile-btn" data-action="missile" aria-label="Launch homing missile (key 2)" disabled>Missile</button>' +
        '<button type="button" class="sd-btn sd-btn-small sd-pause-btn" data-action="pause" aria-label="Pause">Pause</button>' +
      '</div>' +
    '</div>' +
    '<div class="sd-play">' +
      '<div class="sd-touch sd-touch-left">' +
        '<button type="button" class="sd-touch-btn" data-hold="left" tabindex="-1" aria-label="Rotate left"><span aria-hidden="true">◀</span> Left</button>' +
        '<button type="button" class="sd-touch-btn" data-hold="right" tabindex="-1" aria-label="Rotate right">Right <span aria-hidden="true">▶</span></button>' +
      '</div>' +
      '<div class="sd-arena" tabindex="0" role="application" aria-roledescription="game" ' +
        'aria-label="Shard Drift arena. Arrow keys or W A D to fly, Space to fire, Escape to pause.">' +
        '<canvas class="sd-canvas" aria-hidden="true"></canvas>' +
        '<div class="sd-focus-hint" aria-hidden="true">Click the arena to use the keyboard</div>' +
        '<button type="button" class="sd-btn sd-btn-small sd-silent-btn" data-action="silent" aria-pressed="false" title="Switch off all sounds (M)">' +
          '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M3 7.5h3l4-3.5v12l-4-3.5H3z" fill="currentColor"/>' +
          '<path class="sd-silent-on" d="M13 7.5l5 5M18 7.5l-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>' +
          '<path class="sd-silent-off" d="M13 7a4 4 0 0 1 0 6M15.2 5a7 7 0 0 1 0 10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>' +
          '<span>Silent</span></button>' +

        '<div class="sd-overlay" data-overlay="ready" role="dialog" aria-modal="false" aria-labelledby="sd-title-ready">' +
          '<button type="button" class="sd-btn sd-btn-small sd-music-btn" data-action="music" aria-pressed="false">' +
            '<span aria-hidden="true">♪</span> <span data-text="music">Play music</span></button>' +
          '<div class="sd-card">' +
            '<h2 class="sd-title" id="sd-title-ready">Shard Drift</h2>' +
            '<canvas class="sd-hero" aria-hidden="true"></canvas>' +
            '<div class="sd-guide">' +
              '<div><span class="sd-keys"><kbd>←</kbd><kbd>→</kbd> / <kbd>A</kbd><kbd>D</kbd></span> Rotate</div>' +
              '<div><span class="sd-keys"><kbd>↑</kbd> / <kbd>W</kbd></span> Thrust</div>' +
              '<div><span class="sd-keys"><kbd>Space</kbd></span> Fire (tap)</div>' +
              '<div><span class="sd-keys"><kbd>1</kbd> / <kbd>2</kbd></span> Nuke / Missile</div>' +
              '<div><span class="sd-keys"><kbd>Esc</kbd></span> Pause</div>' +
            '</div>' +
            '<p class="sd-touch-note">On touch screens, use the buttons beside the arena. You can hold several at once.</p>' +
            '<div class="sd-row">' +
              '<button type="button" class="sd-btn sd-primary" data-action="play">Play</button>' +
              '<button type="button" class="sd-btn sd-rules-btn" data-action="rules" aria-haspopup="dialog" aria-expanded="false">Rules &amp; guide <span aria-hidden="true">▾</span></button>' +
            '</div>' +

          '</div>' +
        '<section class="sd-title-board" data-title-board aria-labelledby="sd-title-board-h" hidden>' +
            '<h3 class="sd-board-title" id="sd-title-board-h">Global top 10</h3>' +
            '<ol class="sd-board-list" data-title-board-list><li class="sd-board-empty">Loading…</li></ol>' +
            '<button type="button" class="sd-btn sd-btn-small sd-board-more" data-action="leaderboard" aria-haspopup="dialog">View top 100</button>' +
          '</section>' +
        '</div>' +

        '<div class="sd-overlay" data-overlay="paused" role="dialog" aria-modal="false" aria-labelledby="sd-title-paused" hidden>' +
          '<div class="sd-card">' +
            '<h2 class="sd-title" id="sd-title-paused">Paused</h2>' +
            '<p class="sd-sub" data-text="pause-reason">The belt will wait for you.</p>' +
            '<div class="sd-row">' +
              '<button type="button" class="sd-btn sd-primary" data-action="resume">Resume</button>' +
              '<button type="button" class="sd-btn" data-action="mute" aria-pressed="false">Mute</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="sd-overlay" data-overlay="over" role="dialog" aria-modal="false" aria-labelledby="sd-title-over" hidden>' +
          '<div class="sd-card">' +
            '<h2 class="sd-title" id="sd-title-over">Run over</h2>' +
            '<p class="sd-newbest" data-text="newbest" hidden>New personal best!</p>' +
            '<dl class="sd-results">' +
              '<div><dt>Final score</dt><dd data-text="final">0</dd></div>' +
              '<div><dt>Personal best</dt><dd data-text="best">0</dd></div>' +
              '<div><dt>Reached wave</dt><dd data-text="wave">1</dd></div>' +
            '</dl>' +
            '<button type="button" class="sd-btn sd-primary" data-action="play">Play again</button>' +
            '<section class="sd-board" data-board aria-labelledby="sd-board-title" hidden>' +
              '<h3 class="sd-board-title" id="sd-board-title">Global leaderboard</h3>' +
              '<p class="sd-board-you" data-board-you aria-live="polite"></p>' +
              '<ol class="sd-board-list" data-board-list></ol>' +
              '<button type="button" class="sd-btn sd-btn-small sd-board-more" data-action="leaderboard" aria-haspopup="dialog">View top 100</button>' +
            '</section>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sd-touch sd-touch-mid">' +
        '<button type="button" class="sd-touch-btn sd-touch-pause" data-action="pause" aria-label="Pause">Pause</button>' +
        '<button type="button" class="sd-touch-btn sd-touch-nuke" data-action="nuke" aria-label="Use nuke" disabled>Nuke</button>' +
        '<button type="button" class="sd-touch-btn sd-touch-missile" data-action="missile" aria-label="Launch homing missile" disabled>Missile</button>' +
      '</div>' +
    '<div class="sd-touch sd-touch-right">' +
        '<button type="button" class="sd-touch-btn" data-hold="thrust" tabindex="-1" aria-label="Thrust">Thrust</button>' +
        '<button type="button" class="sd-touch-btn sd-fire" data-hold="fire" tabindex="-1" aria-label="Fire">Fire</button>' +
      '</div>' +
    '</div>' +
    '<section class="sd-title-board sd-title-board-page" data-title-board aria-labelledby="sd-title-board-h2" hidden>' +
      '<h3 class="sd-board-title" id="sd-title-board-h2">Global top 10</h3>' +
      '<ol class="sd-board-list" data-title-board-list><li class="sd-board-empty">Loading…</li></ol>' +
      '<button type="button" class="sd-btn sd-btn-small sd-board-more" data-action="leaderboard" aria-haspopup="dialog">View top 100</button>' +
    '</section>' +
    '<p class="sd-visually-hidden" aria-live="polite" data-live></p>' +
    '<dialog class="sd-doc" aria-labelledby="sd-doc-title">' +
      '<div class="sd-doc-head">' +
        '<h2 class="sd-doc-title" id="sd-doc-title">Rules &amp; guide</h2>' +
        '<button type="button" class="sd-btn sd-btn-small" data-action="rules-close" aria-label="Close rules">Close</button>' +
      '</div>' +
      '<div class="sd-doc-body" tabindex="0" data-doc-body><p class="sd-doc-status">Loading…</p></div>' +
    '</dialog>' +
    '<dialog class="sd-doc sd-lb-doc" aria-labelledby="sd-lb-title">' +
      '<div class="sd-doc-head">' +
        '<h2 class="sd-doc-title" id="sd-lb-title">Global leaderboard · top 100</h2>' +
        '<button type="button" class="sd-btn sd-btn-small" data-action="leaderboard-close" aria-label="Close leaderboard">Close</button>' +
      '</div>' +
      '<div class="sd-doc-body" tabindex="0" data-lb-body>' +
        '<p class="sd-board-you" data-lb-you aria-live="polite"></p>' +
        '<ol class="sd-board-list sd-board-full" data-lb-list></ol>' +
      '</div>' +
    '</dialog>';

  // ── Mount ────────────────────────────────────────────────────────────────
  function mount(root) {
    if (!root) throw new Error('ShardDrift.mount: missing container');
    if (root.__shardDrift) root.__shardDrift.destroy(); // never two instances

    root.classList.add('sd-root');
    root.innerHTML = TEMPLATE;

    var listeners = new AbortController();
    var on = function (target, type, fn, opts) {
      opts = opts || {};
      opts.signal = listeners.signal;
      target.addEventListener(type, fn, opts);
    };
    var $ = function (sel) { return root.querySelector(sel); };

    var arena = $('.sd-arena');
    var canvas = $('.sd-canvas');
    var ctx = canvas.getContext('2d');
    var liveRegion = $('[data-live]');
    var overlays = {
      ready: $('[data-overlay="ready"]'),
      paused: $('[data-overlay="paused"]'),
      over: $('[data-overlay="over"]')
    };
    var hud = {
      score: $('[data-hud="score"]'),
      best: $('[data-hud="best"]'),
      wave: $('[data-hud="wave"]'),
      lives: $('[data-hud="lives"]'),
      repairBar: $('[data-hud="repair-bar"]'),
      streakWrap: $('[data-hud="streak-wrap"]'),
      streak: $('[data-hud="streak"]'),
      streakBar: $('[data-hud="streak-bar"]'),
      nukes: $('[data-hud="nukes"]'),
      shield: $('[data-hud="shield"]'),
      rapid: $('[data-hud="rapid"]'),
      halo: $('[data-hud="halo"]')
    };
    var nukeBtns = Array.prototype.slice.call(root.querySelectorAll('[data-action="nuke"]'));
    var missileBtns = Array.prototype.slice.call(root.querySelectorAll('[data-action="missile"]'));
    var pauseBtns = Array.prototype.slice.call(root.querySelectorAll('[data-action="pause"]'));
    var pauseBtn = {
      set textContent(v) { pauseBtns.forEach(function (b) { b.textContent = v; }); },
      setAttribute: function (k, v) { pauseBtns.forEach(function (b) { b.setAttribute(k, v); }); },
      set disabled(v) { pauseBtns.forEach(function (b) { b.disabled = v; }); }
    };
    var muteBtn = $('[data-action="mute"]');
    var silentBtn = $('[data-action="silent"]');

    // State.
    var best = parseInt(storage.get(STORAGE_KEYS.best), 10) || 0;
    var muted = storage.get(STORAGE_KEYS.muted) === '1';
    var audio = createAudio(muted);
    // Title music preference (on unless the player turned it off). Browsers
    // only allow sound after a user gesture, so it starts on the first click,
    // tap or key press on the page while the title screen is showing.
    var musicOn = storage.get(STORAGE_KEYS.music) !== '0';
    var mode = 'ready';          // 'ready' | 'playing' | 'paused' | 'over'
    var run = null;
    var rafId = 0;
    var lastFrame = 0;
    var destroyed = false;
    var pageHidden = document.visibilityState === 'hidden';
    var scale = 1, dpr = 1;
    var hudCache = {};
    var overlayOpenedAt = 0;

    // firePresses counts every new press of Fire (key or touch), so a tap
    // shorter than one frame still fires a shot. It only ever increases.
    var held = { left: false, right: false, thrust: false, fire: false, firePresses: 0 };
    var keyHeld = { left: false, right: false, thrust: false, fire: false };
    var touchHeld = { left: new Set(), right: new Set(), thrust: new Set(), fire: new Set() };

    // Effects.
    var reducedMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var reducedMotion = !!(reducedMotionQuery && reducedMotionQuery.matches);
    var particles = [];
    var popups = [];
    var banner = null;          // { text, sub, time, max }
    var shake = 0;
    var cam = { x: 0, y: 0 };
    var rockShapes = new Map();
    var rockFlash = new Map(); // rock id → remaining flash time
    var missileBooms = [];     // short fireballs where missiles hit
    var lockFx = [];           // crosshair "lock-on" zoom per missile
    var missileTrailCarry = {};
    var blastFx = [];          // fading after-glow of buoy shockwaves
    var nukeFx = null;
    var exhaustCarry = 0;
    var stars = FX.stars.map(function (layer) {
      var list = [];
      for (var i = 0; i < layer.count; i++) {
        list.push({ x: Math.random() * W, y: Math.random() * H, tw: Math.random() * Math.PI * 2 });
      }
      return { cfg: layer, list: list };
    });
    var decoRocks = makeDecoRocks();

    if (reducedMotionQuery) {
      on(reducedMotionQuery, 'change', function (e) { reducedMotion = e.matches; });
    }

    // ── Layout ─────────────────────────────────────────────────────────────
    function resize() {
      var rect = arena.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      scale = rect.width / W;
      // Small arenas have no room for the title screen's top 10 beside the
      // card, so it moves onto the page under the game instead.
      root.classList.toggle('sd-board-on-page', rect.width < 760);
      if (mode !== 'playing') render(); // keep static screens drawn
    }
    var ro = null;
    if (window.ResizeObserver) {
      ro = new ResizeObserver(resize);
      ro.observe(arena);
    } else {
      on(window, 'resize', resize);
    }

    // ── Input ──────────────────────────────────────────────────────────────
    var KEYMAP = {
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
      ArrowUp: 'thrust', KeyW: 'thrust',
      Space: 'fire'
    };
    function keyAction(e) {
      if (KEYMAP[e.code]) return KEYMAP[e.code];
      // Fallbacks for environments without KeyboardEvent.code.
      switch (e.key) {
        case 'ArrowLeft': case 'a': case 'A': return 'left';
        case 'ArrowRight': case 'd': case 'D': return 'right';
        case 'ArrowUp': case 'w': case 'W': return 'thrust';
        case ' ': case 'Spacebar': return 'fire';
      }
      return null;
    }

    function syncHeld() {
      var wasFiring = held.fire;
      for (var k in keyHeld) held[k] = keyHeld[k] || touchHeld[k].size > 0;
      if (held.fire && !wasFiring && mode === 'playing') held.firePresses++;
    }

    function clearInputs() {
      for (var k in keyHeld) {
        keyHeld[k] = false;
        touchHeld[k].clear();
      }
      root.querySelectorAll('.sd-touch-btn.is-held').forEach(function (b) { b.classList.remove('is-held'); });
      syncHeld();
      audio.setThrust(false);
      audio.setAlien(false);
      audio.setShield(false);
    }

    // Keys are only captured while focus is inside the game, so the rest of
    // the page keeps normal scrolling and shortcuts.
    on(root, 'keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' || e.key === 'Esc') {
        if (e.repeat) return;
        if (mode === 'playing') { e.preventDefault(); pause('user'); }
        else if (mode === 'paused') { e.preventDefault(); resume(); }
        return;
      }
      if (mode === 'playing' && (e.code === 'Digit1' || e.code === 'Numpad1' || e.key === '1')) {
        e.preventDefault();
        if (!e.repeat) triggerNuke();
        return;
      }
      if ((mode === 'playing' || mode === 'paused') && (e.code === 'KeyM' || e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        if (!e.repeat) {
          setMuted(!muted);
          announce(muted ? 'Sound off.' : 'Sound on.');
        }
        return;
      }
      if (mode === 'playing' && (e.code === 'Digit2' || e.code === 'Numpad2' || e.key === '2')) {
        e.preventDefault();
        if (!e.repeat) triggerMissile();
        return;
      }
      if (mode !== 'playing') {
        // A key still held (auto-repeating) from play must not activate the
        // overlay button that just received focus.
        if (e.repeat) e.preventDefault();
        return; // otherwise menus keep native button behaviour
      }
      var act = keyAction(e);
      if (!act) return;
      e.preventDefault();
      keyHeld[act] = true;
      syncHeld();
    });
    on(root, 'keyup', function (e) {
      var act = keyAction(e);
      if (!act) return;
      if (mode === 'playing') e.preventDefault();
      keyHeld[act] = false;
      syncHeld();
    });
    on(root, 'focusout', function (e) {
      if (!e.relatedTarget || !root.contains(e.relatedTarget)) {
        // Focus left the game: drop held keys so nothing sticks.
        for (var k in keyHeld) keyHeld[k] = false;
        syncHeld();
        root.classList.remove('sd-has-focus');
      }
    });
    on(root, 'focusin', function () { root.classList.add('sd-has-focus'); });
    on(window, 'blur', function () {
      clearInputs();
      if (mode === 'playing') pause('blur');
    });

    // Touch / pointer buttons: each pointer is tracked separately so turn,
    // thrust and fire can be held together.
    root.querySelectorAll('[data-hold]').forEach(function (btn) {
      var action = btn.getAttribute('data-hold');
      var release = function (e) {
        if (touchHeld[action].delete(e.pointerId)) {
          if (touchHeld[action].size === 0) btn.classList.remove('is-held');
          syncHeld();
        }
      };
      on(btn, 'pointerdown', function (e) {
        e.preventDefault();
        if (mode !== 'playing') return;
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        touchHeld[action].add(e.pointerId);
        btn.classList.add('is-held');
        syncHeld();
      });
      on(btn, 'pointerup', release);
      on(btn, 'pointercancel', release);
      on(btn, 'lostpointercapture', release);
      on(btn, 'contextmenu', function (e) { e.preventDefault(); });
      // Keyboard activation of a hold button should not do anything odd.
      on(btn, 'click', function (e) { e.preventDefault(); });
    });

    on(root, 'pointerdown', function (e) {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') root.classList.add('sd-touch-mode');
    });
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      root.classList.add('sd-touch-mode');
    }

    // Clicking the arena gives it keyboard focus without scrolling the page.
    on(arena, 'pointerdown', function (e) {
      if (e.target === arena || e.target === canvas) arena.focus({ preventScroll: true });
    });

    // Buttons.
    root.querySelectorAll('[data-action]').forEach(function (btn) {
      on(btn, 'click', function () {
        switch (btn.getAttribute('data-action')) {
          case 'play':
            // Ignore activations in the first moments after an overlay opens,
            // e.g. a Space press that was meant as Fire.
            if (performance.now() - overlayOpenedAt < 450) return;
            startRun();
            break;
          case 'rules': openRules(); break;
          case 'music': toggleTitleMusic(); break;
          case 'rules-close': closeRules(); break;
          case 'leaderboard': openLeaderboard(btn); break;
          case 'leaderboard-close': closeLeaderboard(); break;
          case 'resume': resume(); break;
          case 'pause':
            if (mode === 'playing') pause('user');
            else if (mode === 'paused') resume();
            break;
          case 'mute': setMuted(!muted); break;
          case 'silent':
            setMuted(!muted);
            if (mode === 'playing' && !root.classList.contains('sd-touch-mode')) arena.focus({ preventScroll: true });
            break;
          case 'nuke':
            triggerNuke();
            if (mode === 'playing' && !root.classList.contains('sd-touch-mode')) arena.focus({ preventScroll: true });
            break;
          case 'missile':
            triggerMissile();
            if (mode === 'playing' && !root.classList.contains('sd-touch-mode')) arena.focus({ preventScroll: true });
            break;
        }
      });
    });

    // ── Rules panel ────────────────────────────────────────────────────────
    // A modal <dialog> that drops down over the page and shows README.md,
    // fetched on first open and rendered by ShardDriftMarkdown.
    var rulesDialog = $('.sd-doc');
    var rulesBody = $('[data-doc-body]');
    var rulesBtn = $('[data-action="rules"]');
    var rulesState = 'idle'; // 'idle' | 'loading' | 'loaded'
    var rulesFetch = null;

    function openRules() {
      if (rulesDialog.open) return;
      if (typeof rulesDialog.showModal === 'function') rulesDialog.showModal();
      else rulesDialog.setAttribute('open', '');
      rulesBtn.setAttribute('aria-expanded', 'true');
      rulesBody.scrollTop = 0;
      rulesBody.focus({ preventScroll: true });
      loadRules();
    }
    function closeRules() {
      if (!rulesDialog.open) return;
      if (typeof rulesDialog.close === 'function') rulesDialog.close();
      else rulesDialog.removeAttribute('open');
    }
    on(rulesDialog, 'close', function () {
      rulesBtn.setAttribute('aria-expanded', 'false');
      if (mode === 'ready' && !destroyed) rulesBtn.focus({ preventScroll: true });
    });
    // Clicking the dimmed backdrop (the dialog box itself, outside its content) closes it.
    on(rulesDialog, 'click', function (e) {
      if (e.target !== rulesDialog) return;
      var r = rulesDialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeRules();
    });
    // In-document anchors scroll the panel instead of changing the page URL.
    on(rulesBody, 'click', function (e) {
      var a = e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!a) return;
      e.preventDefault();
      var target = rulesBody.querySelector('[id="sd-doc-' + a.getAttribute('href').slice(1) + '"]');
      if (target) {
        var top = target.getBoundingClientRect().top - rulesBody.getBoundingClientRect().top + rulesBody.scrollTop - 8;
        rulesBody.scrollTo({ top: top, behavior: reducedMotion ? 'auto' : 'smooth' });
      }
    });

    function loadRules() {
      if (rulesState !== 'idle') return;
      var Md = window.ShardDriftMarkdown;
      rulesState = 'loading';
      rulesBody.innerHTML = '<p class="sd-doc-status">Loading…</p>';
      rulesFetch = new AbortController();
      fetch(README_URL, { signal: rulesFetch.signal })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.text();
        })
        .then(function (text) {
          if (destroyed) return;
          if (!Md) throw new Error('renderer missing');
          rulesBody.innerHTML = Md.render(text, {
            idPrefix: 'sd-doc-',
            link: function (href) {
              if (href.charAt(0) === '#') return { href: '#' + href.slice(1) };
              return { href: new URL(href, README_URL).href, external: true };
            }
          });
          rulesState = 'loaded';
        })
        .catch(function () {
          if (destroyed) return;
          rulesState = 'idle'; // try again next time it opens
          rulesBody.innerHTML = '<p class="sd-doc-status">The rules couldn’t be loaded. ' +
            '<a href="' + README_URL + '" target="_blank" rel="noopener">Open README.md</a> instead.</p>';
        });
    }

    // ── Page lifecycle ─────────────────────────────────────────────────────
    on(document, 'visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        pageHidden = true;
        clearInputs();
        if (mode === 'playing') pause('hidden');
        audio.suspend();
        stopLoop();
      } else {
        pageHidden = false;
        if (mode === 'ready' && audio.musicPlaying) audio.ensure(); // title music carries on
        startLoop(); // paused runs render one frame and wait for Resume
      }
    });
    // Leaving the page (navigation, close, back/forward cache): stop the loop
    // and release audio. A restored page shows the paused overlay.
    on(window, 'pagehide', function () {
      if (mode === 'playing') pause('hidden');
      saveBest();
      clearInputs();
      stopLoop();
      audio.close();
      updateMusicButton();
    });
    on(window, 'pageshow', function (e) {
      if (e.persisted) {
        pageHidden = document.visibilityState === 'hidden';
        startLoop();
      }
    });

    // ── Modes ──────────────────────────────────────────────────────────────
    function showOverlay(name) {
      for (var k in overlays) overlays[k].hidden = k !== name;
      root.classList.toggle('sd-overlay-open', !!name);
      root.classList.toggle('sd-on-title', name === 'ready');
      overlayOpenedAt = name === 'ready' ? 0 : performance.now();
      if (name) {
        var primary = overlays[name].querySelector('.sd-primary');
        if (primary) primary.focus({ preventScroll: true });
      }
    }

    function announce(text) {
      liveRegion.textContent = '';
      // Separate tick so repeated messages are re-announced.
      setTimeout(function () { if (!destroyed) liveRegion.textContent = text; }, 30);
    }

    function startRun() {
      audio.ensure(); // inside the click gesture
      audio.musicStop(0.8); // title music fades out as the run begins
      run = Sim.createRun();
      particles.length = 0;
      popups.length = 0;
      rockShapes.clear();
      rockFlash.clear();
      blastFx.length = 0;
      missileBooms.length = 0;
      lockFx.length = 0;
      missileTrailCarry = {};
      nukeFx = null;
      shake = 0;
      banner = null;
      clearInputs();
      mode = 'playing';
      showOverlay(null);
      pauseBtn.textContent = 'Pause';
      pauseBtn.setAttribute('aria-label', 'Pause');
      arena.focus({ preventScroll: true });
      bringIntoView();
      handleEvents(run.events.splice(0));
      lastFrame = 0;
      startLoop();
    }

    // If the HUD or arena is cut off, scroll the game block into view.
    function bringIntoView() {
      var r = root.getBoundingClientRect();
      var header = document.querySelector('header');
      var top = header ? header.getBoundingClientRect().bottom : 0;
      if (r.top < top || r.bottom > window.innerHeight) {
        window.scrollBy({ top: r.top - top - 8, behavior: reducedMotion ? 'auto' : 'smooth' });
      }
    }

    // Flat points for collecting a drop, shown under the item's own popup.
    function pickupPointsPopup(e) {
      if (!e.points) return;
      popups.push({ x: e.x, y: e.y + 54, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
    }
    function pointsNote(e) {
      return e.points ? e.points + ' points. ' : '';
    }

    function triggerNuke() {
      if (mode !== 'playing' || !run) return;
      if (Sim.useNuke(run)) handleEvents(run.events.splice(0));
    }

    function triggerMissile() {
      if (mode !== 'playing' || !run) return;
      if (Sim.launchMissile && Sim.launchMissile(run)) handleEvents(run.events.splice(0));
    }

    function pause(reason) {
      if (mode !== 'playing') return;
      mode = 'paused';
      clearInputs();
      audio.suspend();
      $('[data-text="pause-reason"]').textContent =
        reason === 'hidden' ? 'Paused while the tab was in the background.'
        : reason === 'blur' ? 'Paused because the window lost focus.'
        : 'The belt will wait for you.';
      updateMuteButton();
      pauseBtn.textContent = 'Resume';
      pauseBtn.setAttribute('aria-label', 'Resume');
      showOverlay('paused');
      announce('Paused');
    }

    function resume() {
      if (mode !== 'paused') return;
      audio.ensure();
      mode = 'playing';
      clearInputs();
      showOverlay(null);
      pauseBtn.textContent = 'Pause';
      pauseBtn.setAttribute('aria-label', 'Pause');
      arena.focus({ preventScroll: true });
      lastFrame = 0;
      if (run) run.accumulator = 0;
      startLoop();
    }

    function gameOver() {
      mode = 'over';
      clearInputs();
      var isNewBest = run.score > best;
      saveBest();
      $('[data-text="final"]').textContent = run.score.toLocaleString();
      $('[data-text="best"]').textContent = best.toLocaleString();
      $('[data-text="wave"]').textContent = String(run.wave);
      $('[data-text="newbest"]').hidden = !isNewBest || run.score === 0;
      showOverlay('over');
      announce('Run over. Final score ' + run.score + '. Personal best ' + best + '.');
      recordRun(run.score);
    }

    // ── Global leaderboard ─────────────────────────────────────────────────
    // Each finished run is sent to the board (which keeps the player's best);
    // then the top of the board is shown on the Run over screen. Failures
    // only affect this panel: the game never waits for the network.
    var boardEl = $('[data-board]');
    var boardYou = $('[data-board-you]');
    var boardList = $('[data-board-list]');
    var boardToken = 0;

    function playerId() {
      var id = storage.get(STORAGE_KEYS.player);
      if (!Board.isPlayerId(id)) {
        id = Board.newPlayerId();
        storage.set(STORAGE_KEYS.player, id);
      }
      return id;
    }

    function recordRun(score) {
      if (!Board) return;
      var token = ++boardToken;
      var id = playerId();
      // A run that couldn't be sent earlier (offline) rides along: the board
      // only keeps the best, so sending the higher of the two is enough.
      var pending = parseInt(storage.get(STORAGE_KEYS.pending), 10) || 0;
      var send = Math.max(score, pending);
      boardEl.hidden = false;
      boardYou.textContent = 'Saving your score…';
      boardList.textContent = '';
      var me = null;
      Board.submit(id, send).then(function (res) {
        me = res;
        storage.set(STORAGE_KEYS.pilot, res.name);
        storage.set(STORAGE_KEYS.pending, 0);
      }, function () {
        storage.set(STORAGE_KEYS.pending, send);
      }).then(function () {
        return Board.top(10);
      }).then(function (rows) {
        if (token !== boardToken || destroyed) return;
        renderBoard(rows, me);
      }, function () {
        if (token !== boardToken || destroyed) return;
        boardYou.textContent = 'The leaderboard is unavailable right now.' +
          (me ? '' : ' Your score will be sent after your next run.');
      });
    }

    function renderBoard(rows, me) {
      var pilot = me ? me.name : storage.get(STORAGE_KEYS.pilot);
      if (me) {
        boardYou.textContent = '';
        boardYou.appendChild(document.createTextNode('You fly as '));
        var b = document.createElement('strong');
        b.textContent = me.name;
        boardYou.appendChild(b);
        boardYou.appendChild(document.createTextNode(' · best ' + me.best.toLocaleString() + ' · #' + me.place));
      } else {
        boardYou.textContent = "Your score couldn't be saved right now. It will be sent after your next run.";
      }
      fillBoardList(boardList, rows, pilot, false);
      loadTitleBoard(rows); // keep the title panel in step
    }

    // Rows of a board list: place, pilot, score (and date in the full list).
    // Text goes in with textContent only.
    function fillBoardList(list, rows, pilot, withDate) {
      list.textContent = '';
      if (!rows.length) {
        var empty = document.createElement('li');
        empty.className = 'sd-board-empty';
        empty.textContent = 'No scores yet. Be the first!';
        list.appendChild(empty);
        return;
      }
      rows.forEach(function (r, i) {
        var li = document.createElement('li');
        if (pilot && r.name === pilot) li.className = 'is-you';
        var cells = [['sd-board-rank', String(i + 1)], ['sd-board-name', r.name], ['sd-board-score', r.score.toLocaleString()]];
        if (withDate) cells.push(['sd-board-date', formatBoardDate(r.updatedAt)]);
        cells.forEach(function (c) {
          var span = document.createElement('span');
          span.className = c[0];
          span.textContent = c[1];
          li.appendChild(span);
        });
        list.appendChild(li);
      });
    }

    function formatBoardDate(iso) {
      var d = iso ? new Date(iso) : null;
      if (!d || isNaN(d.getTime())) return '';
      try { return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
      catch (e) { return d.toISOString().slice(0, 10); }
    }

    function boardStatus(list, text) {
      list.textContent = '';
      var li = document.createElement('li');
      li.className = 'sd-board-empty';
      li.textContent = text;
      list.appendChild(li);
    }

    // Title screen: the top 10, fetched when the game loads (or reused from
    // the Run over screen's fetch).
    // Two copies: in the arena beside the title card, and on the page under
    // the game for small arenas. CSS shows whichever fits.
    var titleBoards = Array.prototype.slice.call(root.querySelectorAll('[data-title-board]'));
    var titleBoardLists = Array.prototype.slice.call(root.querySelectorAll('[data-title-board-list]'));
    var titleBoardToken = 0;
    function loadTitleBoard(rows) {
      if (!Board) return;
      titleBoards.forEach(function (el) { el.hidden = false; });
      var token = ++titleBoardToken;
      var pilot = storage.get(STORAGE_KEYS.pilot);
      var fill = function (r) { titleBoardLists.forEach(function (l) { fillBoardList(l, r.slice(0, 10), pilot, false); }); };
      if (rows) { fill(rows); return; }
      Board.top(10).then(function (r) {
        if (token !== titleBoardToken || destroyed) return;
        fill(r);
      }, function () {
        if (token !== titleBoardToken || destroyed) return;
        titleBoardLists.forEach(function (l) { boardStatus(l, 'The leaderboard is unavailable right now.'); });
      });
    }

    // Top 100 in a drop-down panel, like Rules & guide. Fetched fresh on
    // every open.
    var lbDialog = $('.sd-lb-doc');
    var lbBody = $('[data-lb-body]');
    var lbYou = $('[data-lb-you]');
    var lbList = $('[data-lb-list]');
    var lbOpener = null;
    var lbToken = 0;
    function openLeaderboard(opener) {
      if (!Board || lbDialog.open) return;
      lbOpener = opener || null;
      if (typeof lbDialog.showModal === 'function') lbDialog.showModal();
      else lbDialog.setAttribute('open', '');
      lbBody.scrollTop = 0;
      lbBody.focus({ preventScroll: true });
      var pilot = storage.get(STORAGE_KEYS.pilot);
      lbYou.textContent = pilot ? 'You fly as ' + pilot + '.' : 'Finish a run to get your pilot name and a place on the board.';
      boardStatus(lbList, 'Loading…');
      var token = ++lbToken;
      Board.top(100).then(function (rows) {
        if (token !== lbToken || destroyed) return;
        fillBoardList(lbList, rows, pilot, true);
        var mine = pilot ? rows.filter(function (r) { return r.name === pilot; })[0] : null;
        if (pilot) {
          lbYou.textContent = mine
            ? 'You fly as ' + pilot + ': #' + (rows.indexOf(mine) + 1) + ' with ' + mine.score.toLocaleString() + '.'
            : 'You fly as ' + pilot + '. You’re not in the top 100 yet.';
        }
      }, function () {
        if (token !== lbToken || destroyed) return;
        boardStatus(lbList, 'The leaderboard couldn’t be loaded. Try again later.');
      });
    }
    function closeLeaderboard() {
      if (!lbDialog.open) return;
      if (typeof lbDialog.close === 'function') lbDialog.close();
      else lbDialog.removeAttribute('open');
    }
    on(lbDialog, 'close', function () {
      lbToken++;
      if (lbOpener && !destroyed && lbOpener.offsetParent) lbOpener.focus({ preventScroll: true });
    });
    on(lbDialog, 'click', function (e) {
      if (e.target !== lbDialog) return;
      var r = lbDialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeLeaderboard();
    });
    loadTitleBoard();

    function saveBest() {
      if (run && run.score > best) {
        best = run.score;
        storage.set(STORAGE_KEYS.best, best);
      }
    }

    // ── Title music ────────────────────────────────────────────────────────
    var musicBtn = $('[data-action="music"]');
    var musicLabel = $('[data-text="music"]');

    function startTitleMusic() {
      if (mode !== 'ready' || !musicOn || muted || destroyed || pageHidden) return;
      if (!audio.ensure()) return;
      audio.musicStart();
      updateMusicButton();
    }
    function toggleTitleMusic() {
      if (audio.musicPlaying) {
        musicOn = false;
        audio.musicStop(0.4);
      } else {
        musicOn = true;
        if (muted) setMuted(false);
        startTitleMusic();
      }
      storage.set(STORAGE_KEYS.music, musicOn ? '1' : '0');
      updateMusicButton();
    }
    function updateMusicButton() {
      var playing = audio.musicPlaying;
      musicBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
      musicLabel.textContent = playing ? 'Music on' : musicOn && !muted ? 'Play music' : 'Music off';
      musicBtn.setAttribute('aria-label', playing ? 'Title music on. Turn off' : 'Title music off. Turn on');
    }
    // First interaction anywhere on the page starts the music, except a press
    // of Play itself (that starts the game, which has no music).
    function onFirstGesture(e) {
      if (mode !== 'ready' || audio.musicPlaying || !musicOn || muted) return;
      var t = e.target;
      if (t && t.closest && t.closest('[data-action="play"], [data-action="music"]')) return;
      if (e.type === 'keydown') {
        if (e.key === 'Escape' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
        var a = document.activeElement;
        if (a && a.closest && a.closest('[data-action="play"]') && (e.key === 'Enter' || e.key === ' ')) return;
      }
      startTitleMusic();
    }
    on(window, 'pointerdown', onFirstGesture, { capture: true });
    on(window, 'keydown', onFirstGesture, { capture: true });

    function setMuted(m) {
      muted = m;
      storage.set(STORAGE_KEYS.muted, m ? '1' : '0');
      audio.setMuted(m);
      updateMuteButton();
      updateMusicButton();
    }
    function updateMuteButton() {
      muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      muteBtn.textContent = muted ? 'Unmute' : 'Mute';
      silentBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      silentBtn.title = muted ? 'Sounds are off. Switch them back on (M)' : 'Switch off all sounds (M)';
    }

    // ── Sim events → effects, sound, announcements ─────────────────────────
    function handleEvents(events) {
      for (var i = 0; i < events.length; i++) {
        var e = events[i];
        switch (e.type) {
          case 'shot':
            if (e.rapid) audio.rapidShot(); else audio.shot();
            break;
          case 'rockDamaged':
            audio.chip();
            rockFlash.set(e.id, FX.chipFlash);
            sparks(e.x, e.y, FX.chipSparks, (MATERIALS[e.material] || MATERIALS.stone).spark);
            break;
          case 'rockDestroyed':
            audio.impact(e.size, e.material);
            rockFlash.delete(e.id);
            burst(e.x, e.y, e.vx, e.vy, FX.debris[e.size], 'rock', e.material);
            if (e.size === 'large') addShake(FX.shake.rock);
            rockShapes.delete(e.id);
            if (e.points) {
              popups.push({
                x: e.x, y: e.y, t: 0,
                text: '+' + e.points + (e.mult > 1 ? '  ×' + e.mult : ''),
                hot: e.mult > 1
              });
            }
            break;
          case 'shipDestroyed':
            audio.shipDestroyed();
            burst(e.x, e.y, e.vx * 0.3, e.vy * 0.3, FX.debris.ship, 'ship');
            addShake(FX.shake.ship);
            announce(e.lives > 0 ? 'Ship lost. ' + e.lives + (e.lives === 1 ? ' life' : ' lives') + ' left.' : 'Last ship lost.');
            break;
          case 'respawn':
            audio.respawn();
            break;
          case 'lifeGained':
            audio.lifeUp();
            popups.push({ x: e.x, y: e.y - 28, t: 0, text: 'EXTRA LIFE', hot: true, big: true });
            flashHud('sd-repair-gain');
            announce('Repair meter full. Extra life! You have ' + e.lives + ' lives.');
            break;
          case 'repairBonus':
            audio.bonus();
            popups.push({ x: e.x, y: e.y, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
            flashHud('sd-repair-gain');
            announce('Repair meter full at maximum lives. ' + e.points + ' bonus points.');
            break;
          case 'repairLost':
            flashHud('sd-repair-loss');
            break;
          case 'shieldDrop':
            audio.shieldDrop();
            announce(e.kind === 'halo'
              ? 'A kinetic halo dropped. Fly into it to equip it.'
              : 'A shield dropped. Fly into it to equip it.');
            break;
          case 'haloEquipped':
            audio.haloUp();
            popups.push({ x: e.x, y: e.y, t: 0, text: e.refill ? 'HALO RESTORED' : 'KINETIC HALO', hot: true, color: COLORS.halo });
            pickupPointsPopup(e);
            announce(pointsNote(e) + (e.refill ? 'Kinetic halo restored to ' + T.halo.count + ' diamonds.'
              : 'Kinetic halo equipped. ' + T.halo.count + ' orbiting diamonds each hit one rock.'));
            break;
          case 'haloHit':
            audio.haloHit();
            sparks(e.x, e.y, 12, COLORS.haloRim);
            sparks(e.x, e.y, 8, COLORS.halo);
            if (e.left === 0) announce('Kinetic halo spent.');
            break;
          case 'haloLost':
            if (e.reason === 'waveClear') audio.shieldFade();
            break;
          case 'shieldEquipped':
            audio.shieldUp();
            popups.push({ x: e.x, y: e.y, t: 0, text: 'SHIELD', hot: true });
            pickupPointsPopup(e);
            announce(pointsNote(e) + 'Shield equipped. It absorbs one hit.');
            break;
          case 'shieldBonus':
            audio.bonus();
            popups.push({ x: e.x, y: e.y, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
            announce((e.kind === 'halo' ? 'Kinetic halo already full. ' : 'Shield already equipped. ') + e.points + ' points.');
            break;
          case 'shieldAbsorbed':
            audio.bzzzt();
            sparks(e.x, e.y, FX.debris.shield, COLORS.shieldArc);
            sparks(e.x, e.y, Math.round(FX.debris.shield / 2), COLORS.shield);
            addShake(FX.shake.rock * 1.5);
            announce('Shield absorbed the hit.');
            break;
          case 'shieldLost':
            audio.shieldFade();
            break;
          case 'buoySpawn':
            audio.buoyDrop();
            announce(e.kind === 'rapid'
              ? 'A rapid-fire buoy was dropped. Fly into it within ' + T.buoy.lifetime + ' seconds to overclock your gun.'
              : e.kind === 'missiles'
                ? 'A missile buoy was dropped. Fly into it within ' + T.buoy.lifetime + ' seconds to arm two homing missiles.'
                : 'A nuke buoy was dropped. Fly into it within ' + T.buoy.lifetime + ' seconds to collect a nuke.');
            break;
          case 'buoyTick':
            audio.buoyTick(e.secondsLeft <= 2);
            break;
          case 'buoyPicked':
            if (e.kind === 'missiles') {
              if (e.full) {
                audio.bonus();
                popups.push({ x: e.x, y: e.y, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
                announce('Missiles already full. ' + e.points + ' points.');
              } else {
                audio.missileUp();
                popups.push({ x: e.x, y: e.y, t: 0, text: e.refill ? 'MISSILES REFILLED' : 'HOMING MISSILES', hot: true, big: true, color: COLORS.missile });
                sparks(e.x, e.y, 16, COLORS.missile);
                pickupPointsPopup(e);
                announce(pointsNote(e) + (e.refill ? 'Missiles refilled to ' : 'Homing missiles armed: ') + e.missiles + '. Press 2 to launch.');
              }
            } else if (e.kind === 'rapid') {
              audio.rapidUp();
              popups.push({ x: e.x, y: e.y, t: 0, text: e.refresh ? 'RAPID FIRE RESET' : 'RAPID FIRE', hot: true, big: true, color: COLORS.rapid });
              sparks(e.x, e.y, 18, COLORS.rapid);
              pickupPointsPopup(e);
              announce(pointsNote(e) + 'Rapid fire for ' + T.rapidFire.duration + ' seconds. Hold Fire for a continuous stream.');
            } else {
              audio.pickup();
              popups.push({ x: e.x, y: e.y, t: 0, text: 'NUKE +1', hot: true, big: true });
              pickupPointsPopup(e);
              announce(pointsNote(e) + 'Nuke collected. You have ' + e.nukes + '. Press 1 to use.');
            }
            break;
          case 'missileLaunch':
            audio.missileHiss();
            missilePuff(e.x, e.y, 8);
            announce('Missile away. ' + e.missiles + ' left.');
            break;
          case 'missileBoost':
            audio.missileBoost();
            missilePuff(e.x, e.y, 10);
            break;
          case 'missileLock':
            audio.missileLock();
            lockFx.push({ id: e.id, t: 0 });
            if (e.retarget) announce('Missile retargeting.');
            break;
          case 'missileHit':
            audio.blast();
            addShake(e.target === 'alien' ? FX.shake.ship * 0.6 : FX.shake.rock * 1.6);
            sparks(e.x, e.y, 22, COLORS.missile);
            sparks(e.x, e.y, 12, COLORS.missileNose);
            missilePuff(e.x, e.y, 12);
            missileBooms.push({ x: e.x, y: e.y, t: 0 });
            break;
          case 'missileFizzle':
            audio.missileFizzle();
            missilePuff(e.x, e.y, 10);
            break;
          case 'missilesLost':
            break;
          case 'rapidFireEnd':
            if (e.reason === 'expired') {
              audio.rapidDown();
              announce('Rapid fire ended.');
            } else if (e.reason === 'waveClear') {
              audio.rapidDown();
            }
            break;
          case 'buoyExploded':
            audio.blast();
            addShake(FX.shake.ship * 0.7);
            burst(e.x, e.y, 0, 0, FX.debris.alien, 'alien');
            blastFx.push({ x: e.x, y: e.y, t: 0 });
            break;
          case 'nuke':
            audio.nuke();
            addShake(FX.shake.ship);
            nukeFx = { x: e.x, y: e.y, t: 0 };
            announce('Nuke away. ' + e.nukes + ' left.');
            break;
          case 'alienSpawn':
            announce('Alien scout incoming.');
            break;
          case 'alienDestroyed':
            audio.alienDestroyed();
            burst(e.x, e.y, e.vx, e.vy, FX.debris.alien, 'alien');
            if (e.points) {
              popups.push({ x: e.x, y: e.y, t: 0, text: '+' + e.points.toLocaleString(), hot: true, big: true });
              announce('Alien scout destroyed. ' + e.points + ' bonus points.');
            }
            break;
          case 'waveClear':
            audio.waveClear();
            banner = { text: 'Wave ' + e.wave + ' clear', sub: 'Next wave incoming', t: 0, max: T.waves.clearDelay };
            announce('Wave ' + e.wave + ' clear.');
            break;
          case 'waveStart':
            banner = { text: 'Wave ' + e.wave, sub: e.rocks + ' large rocks', t: 0, max: FX.waveBannerTime };
            if (e.wave > 1) announce('Wave ' + e.wave + ' begins.');
            break;
          case 'gameOver':
            // handled after the step loop
            break;
        }
      }
    }

    function particleBudget(n) {
      return Math.max(1, Math.round(n * (reducedMotion ? FX.reducedParticleScale : 1)));
    }

    function addParticle(p) {
      if (particles.length >= FX.maxParticles) particles.shift();
      particles.push(p);
    }

    function sparks(x, y, count, color) {
      var n = particleBudget(count);
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 140, life = 0.18 + Math.random() * 0.2;
        addParticle({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life, max: life,
          size: 1.2, shard: false, rot: 0, spin: 0, color: color, drag: 4 });
      }
    }

    function burst(x, y, vx, vy, count, kind, material) {
      var mat = MATERIALS[material] || MATERIALS.stone;
      var n = particleBudget(count);
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2;
        var sp = 40 + Math.random() * (kind === 'ship' ? 220 : 160);
        var isShard = Math.random() < 0.55;
        var color;
        if (kind === 'alien') color = isShard ? COLORS.alien : (Math.random() < 0.5 ? COLORS.alienCore : COLORS.alienLight);
        else if (kind === 'ship') color = isShard ? COLORS.copper : (Math.random() < 0.5 ? COLORS.cyan : COLORS.copperLight);
        else color = isShard
          ? 'hsl(' + mat.hue + ', ' + mat.sat + '%, ' + (mat.lMin + 4 + Math.random() * mat.lRange * 0.7) + '%)'
          : (Math.random() < 0.7 ? mat.seam : mat.spark);
        var life = 0.35 + Math.random() * (kind === 'ship' ? 0.9 : 0.5);
        addParticle({
          x: x, y: y,
          vx: vx * 0.4 + Math.cos(a) * sp,
          vy: vy * 0.4 + Math.sin(a) * sp,
          life: life, max: life,
          size: isShard ? 1.6 + Math.random() * 2.6 : 1 + Math.random() * 1.2,
          shard: isShard,
          rot: Math.random() * 6, spin: (Math.random() - 0.5) * 12,
          color: color, drag: 1.6
        });
      }
    }

    function addShake(amount) {
      if (reducedMotion) return;
      shake = Math.min(14, shake + amount);
    }

    function emitExhaust(dt) {
      var s = run.ship;
      if (!s.alive || !s.thrusting) { exhaustCarry = 0; return; }
      exhaustCarry += FX.exhaustRate * (reducedMotion ? FX.reducedParticleScale : 1) * dt;
      var cos = Math.cos(s.angle), sin = Math.sin(s.angle);
      while (exhaustCarry >= 1) {
        exhaustCarry -= 1;
        for (var side = -1; side <= 1; side += 2) {
          // Thruster nozzle in ship-local coords: (-15, ±5.5)
          var lx = -15 * SHIP_SCALE, ly = side * 5.5 * SHIP_SCALE;
          var x = s.x + lx * cos - ly * sin;
          var y = s.y + lx * sin + ly * cos;
          var spread = (Math.random() - 0.5) * 0.35;
          var sp = 120 + Math.random() * 60;
          addParticle({
            x: x, y: y,
            vx: s.vx - Math.cos(s.angle + spread) * sp,
            vy: s.vy - Math.sin(s.angle + spread) * sp,
            life: 0.22, max: 0.22, size: 1.6, shard: false, exhaust: true,
            rot: 0, spin: 0, color: COLORS.cyan, drag: 3
          });
        }
      }
    }

    function missilePuff(x, y, count) {
      var n = Math.max(1, Math.round(count * (reducedMotion ? FX.reducedParticleScale : 1)));
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, sp = 15 + Math.random() * 45;
        addParticle({
          x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 0.5 + Math.random() * 0.3, max: 0.8, size: 2.6 + Math.random() * 2,
          shard: false, exhaust: true, smoke: true, rot: 0, spin: 0, color: COLORS.smoke, drag: 2.5
        });
      }
    }

    // Flame and smoke behind boosting missiles.
    function emitMissileTrails(dt) {
      var live = {}, list = run.missiles || [];
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        live[m.id] = true;
        if (m.phase !== 'boost') continue;
        var c = (missileTrailCarry[m.id] || 0) + 90 * (reducedMotion ? FX.reducedParticleScale : 1) * dt;
        var bx = m.x - Math.cos(m.angle) * 9, by = m.y - Math.sin(m.angle) * 9;
        while (c >= 1) {
          c -= 1;
          var flame = Math.random() < 0.45;
          var j = (Math.random() - 0.5) * 0.5;
          var sp = 40 + Math.random() * 60;
          addParticle({
            x: bx + (Math.random() - 0.5) * 3, y: by + (Math.random() - 0.5) * 3,
            vx: -Math.cos(m.angle + j) * sp * (flame ? 1.6 : 0.4),
            vy: -Math.sin(m.angle + j) * sp * (flame ? 1.6 : 0.4),
            life: flame ? 0.16 : 0.55, max: flame ? 0.16 : 0.55,
            size: flame ? 2 : 2.4 + Math.random() * 1.6, shard: false, exhaust: true, smoke: !flame,
            rot: 0, spin: 0, color: flame ? COLORS.amber : COLORS.smoke, drag: flame ? 3 : 2
          });
        }
        missileTrailCarry[m.id] = c;
      }
      for (var k in missileTrailCarry) if (!live[k]) delete missileTrailCarry[k];
    }

    var alienTrailCarry = 0;
    function emitAlienTrail(dt) {
      var a = run.alien;
      if (!a) { alienTrailCarry = 0; return; }
      alienTrailCarry += FX.alienTrailRate * (reducedMotion ? FX.reducedParticleScale : 1) * dt;
      while (alienTrailCarry >= 1) {
        alienTrailCarry -= 1;
        addParticle({
          x: a.x - Math.cos(a.heading) * 10 + (Math.random() - 0.5) * 6,
          y: a.y - Math.sin(a.heading) * 10 + (Math.random() - 0.5) * 6,
          vx: -a.vx * 0.2, vy: -a.vy * 0.2,
          life: 0.45, max: 0.45, size: 1.8, shard: false, exhaust: true,
          rot: 0, spin: 0, color: COLORS.alien, drag: 2
        });
      }
    }

    function updateEffects(dt) {
      for (var i = particles.length - 1; i >= 0; i--) {
        var p = particles[i];
        p.life -= dt;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        var d = Math.exp(-p.drag * dt);
        p.vx *= d; p.vy *= d;
        p.x = Sim.wrapCoord(p.x + p.vx * dt, W);
        p.y = Sim.wrapCoord(p.y + p.vy * dt, H);
        p.rot += p.spin * dt;
      }
      for (i = popups.length - 1; i >= 0; i--) {
        popups[i].t += dt;
        if (popups[i].t >= FX.popupTime) popups.splice(i, 1);
      }
      for (i = missileBooms.length - 1; i >= 0; i--) {
        missileBooms[i].t += dt;
        if (missileBooms[i].t > 0.45) missileBooms.splice(i, 1);
      }
      for (i = lockFx.length - 1; i >= 0; i--) {
        lockFx[i].t += dt;
        if (lockFx[i].t > 0.35) lockFx.splice(i, 1);
      }
      for (i = blastFx.length - 1; i >= 0; i--) {
        blastFx[i].t += dt;
        if (blastFx[i].t > T.buoy.blastDuration + 0.35) blastFx.splice(i, 1);
      }
      if (nukeFx) {
        nukeFx.t += dt;
        if (nukeFx.t > Math.max(FX.nukeFlash, FX.nukeRing)) nukeFx = null;
      }
      rockFlash.forEach(function (v, id) {
        if (v - dt <= 0) rockFlash.delete(id); else rockFlash.set(id, v - dt);
      });
      if (banner) {
        banner.t += dt;
        if (banner.t >= banner.max) banner = null;
      }
      shake = Math.max(0, shake - FX.shake.decay * dt * Math.max(1, shake * 0.5));
      if (run && run.ship.alive && !reducedMotion) {
        cam.x += run.ship.vx * dt;
        cam.y += run.ship.vy * dt;
      } else if (!run && !reducedMotion) {
        cam.x += 6 * dt; // gentle drift behind the ready screen
        cam.y += 2 * dt;
      }
    }

    // ── Loop ───────────────────────────────────────────────────────────────
    function startLoop() {
      if (destroyed || pageHidden || rafId) return;
      lastFrame = 0;
      rafId = requestAnimationFrame(frame);
    }
    function stopLoop() {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    }

    function frame(now) {
      rafId = 0;
      if (destroyed) return;
      var dt = lastFrame ? Math.min((now - lastFrame) / 1000, T.maxFrameDelta) : 0;
      lastFrame = now;

      if (mode === 'playing' && run) {
        var steps = Sim.advance(run, held, dt);
        if (steps) handleEvents(run.events.splice(0));
        emitExhaust(dt);
        emitAlienTrail(dt);
        emitMissileTrails(dt);
        audio.setThrust(run.ship.alive && run.ship.thrusting);
        audio.setAlien(!!run.alien);
        audio.setShield(run.ship.alive && run.ship.shield);
        updateEffects(dt);
        if (run.phase === 'over') gameOver();
      } else if (mode === 'over' || mode === 'ready') {
        updateEffects(dt); // let the last debris settle
      }
      if (mode === 'ready') {
        drawHero(dt);
        audio.musicTick();
      }

      render();
      updateHud();

      // Paused: draw one frame, then stay idle until Resume.
      if (mode !== 'paused') rafId = requestAnimationFrame(frame);
    }

    // ── HUD ────────────────────────────────────────────────────────────────
    // Restarts a short CSS flash on the HUD (e.g. the repair meter).
    var hudFlashTimers = {};
    function flashHud(cls) {
      root.classList.remove(cls);
      void root.offsetWidth;
      root.classList.add(cls);
      clearTimeout(hudFlashTimers[cls]);
      hudFlashTimers[cls] = setTimeout(function () { root.classList.remove(cls); }, 900);
    }

    function setHud(key, el, value, attr) {
      if (hudCache[key] === value) return;
      hudCache[key] = value;
      if (attr) el.setAttribute(attr, value);
      else el.textContent = value;
    }

    function updateHud() {
      var score = run ? run.score : 0;
      setHud('score', hud.score, score.toLocaleString());
      setHud('best', hud.best, Math.max(best, score).toLocaleString());
      setHud('wave', hud.wave, run ? String(run.wave) : '–');
      var lives = run ? run.lives : T.lives.start;
      setHud('lives', hud.lives, lives > 0 ? new Array(lives + 1).join('▲ ').trim() : '0');
      var repairPct = run ? Math.floor(100 * run.repair.value / run.repair.target) : 0;
      setHud('livesLabel', hud.lives, lives + (lives === 1 ? ' life' : ' lives') + ', repair meter ' + repairPct + '%', 'aria-label');
      var repairX = run ? Math.min(1, run.repair.value / run.repair.target).toFixed(3) : '0';
      if (hudCache.repair !== repairX) {
        hudCache.repair = repairX;
        hud.repairBar.style.transform = 'scaleX(' + repairX + ')';
      }
      pauseBtn.disabled = !(mode === 'playing' || mode === 'paused');
      var nukes = run ? run.nukes : 0;
      setHud('nukes', hud.nukes, String(nukes));
      var canNuke = mode === 'playing' && nukes > 0 && run.ship.alive;
      if (hudCache.canNuke !== canNuke || hudCache.nukeLabel !== nukes) {
        hudCache.canNuke = canNuke;
        hudCache.nukeLabel = nukes;
        nukeBtns.forEach(function (b) {
          b.disabled = !canNuke;
          b.textContent = nukes > 0 ? 'Nuke ×' + nukes : 'Nuke';
        });
      }
      root.classList.toggle('sd-has-nukes', nukes > 0);
      var missiles = run && run.ship.alive ? run.ship.missiles : 0;
      var canMissile = mode === 'playing' && missiles > 0;
      if (hudCache.canMissile !== canMissile || hudCache.missileLabel !== missiles) {
        hudCache.canMissile = canMissile;
        hudCache.missileLabel = missiles;
        missileBtns.forEach(function (b) {
          b.disabled = !canMissile;
          b.textContent = missiles > 0 ? 'Missile ×' + missiles : 'Missile';
        });
      }
      root.classList.toggle('sd-has-missiles', missiles > 0);
      var shielded = !!(run && run.ship.alive && run.ship.shield);
      setHud('shield', hud.shield, shielded ? 'ON' : '–');
      root.classList.toggle('sd-has-shield', shielded);
      var haloLeft = run && run.ship.alive && run.ship.halo ? run.ship.halo.slots.filter(Boolean).length : 0;
      setHud('halo', hud.halo, haloLeft ? new Array(haloLeft + 1).join('◆') : '–');
      setHud('haloLabel', hud.halo, haloLeft ? 'Kinetic halo, ' + haloLeft + ' left' : 'No kinetic halo', 'aria-label');
      root.classList.toggle('sd-has-halo', haloLeft > 0);
      var rapidLeft = run && run.ship.alive ? run.ship.rapidFire : 0;
      setHud('rapid', hud.rapid, rapidLeft > 0 ? Math.ceil(rapidLeft) + 's' : '–');
      root.classList.toggle('sd-has-rapid', rapidLeft > 0);
      var mult = run && mode !== 'ready' ? run.streak.mult : 1;
      setHud('streak', hud.streak, '×' + mult);
      root.classList.toggle('sd-streak-on', mult > 1);
      if (mult > 1) {
        var remain = Math.max(0, 1 - run.streak.sinceKill / T.streak.window);
        hud.streakBar.style.transform = 'scaleX(' + remain.toFixed(3) + ')';
      }
    }

    // ── Start-screen hero animation ───────────────────────────────────────
    // A small scene on the ready card: the ship weaves through a star stream
    // and shoots passing shards. Purely cosmetic; it borrows drawShip() by
    // pointing the shared ctx at the hero canvas while it draws.
    var heroCanvas = $('.sd-hero');
    var heroCtx = heroCanvas.getContext('2d');
    var HERO_W = 340, HERO_H = 130, HERO_SHIP = 1.45;
    var hero = { t: 0, stars: [], shots: [], sparks: [], exhaust: [], shard: null, nextShard: 0.8, cooldown: 0, exhaustAcc: 0 };
    (function () {
      var layers = [[26, 14, 0.35], [18, 40, 0.6], [8, 95, 0.95]]; // count, speed, brightness
      layers.forEach(function (L) {
        for (var i = 0; i < L[0]; i++) {
          hero.stars.push({ x: Math.random() * HERO_W, y: Math.random() * HERO_H, v: L[1] * (0.8 + Math.random() * 0.4), a: L[2], r: L[2] > 0.9 ? 1.3 : 0.9 });
        }
      });
    })();
    var HERO_MATS = ['stone', 'iron', 'copper', 'diamond'];

    function heroShip() {
      var t = reducedMotion ? 0.9 : hero.t;
      return {
        x: 96 + Math.sin(t * 0.7) * 10,
        y: HERO_H / 2 + Math.sin(t * 1.3) * 16,
        angle: Math.cos(t * 1.3) * 0.22,
        thrusting: true, invulnerable: 0, shield: false, alive: true
      };
    }

    function spawnHeroShard() {
      var mat = HERO_MATS[Math.random() < 0.15 ? 3 : Math.floor(Math.random() * 3)];
      var r = 9 + Math.random() * 5, n = 7, pts = [];
      for (var i = 0; i < n; i++) {
        var a = i / n * Math.PI * 2, d = r * (0.72 + Math.random() * 0.36);
        pts.push([Math.cos(a) * d, Math.sin(a) * d]);
      }
      hero.shard = {
        x: HERO_W + r + 4, y: 26 + Math.random() * (HERO_H - 52),
        vx: -(70 + Math.random() * 40), vy: (Math.random() - 0.5) * 16,
        rot: 0, spin: (Math.random() - 0.5) * 3, r: r, pts: pts, mat: mat
      };
    }

    function updateHero(dt) {
      hero.t += dt;
      var ship = heroShip();
      hero.stars.forEach(function (st) {
        st.x -= st.v * dt;
        if (st.x < -2) { st.x += HERO_W + 4; st.y = Math.random() * HERO_H; }
      });
      // Exhaust puffs from the twin thrusters.
      hero.exhaustAcc += dt * 40;
      while (hero.exhaustAcc >= 1) {
        hero.exhaustAcc -= 1;
        var side = Math.random() < 0.5 ? -1 : 1;
        var c = Math.cos(ship.angle), s = Math.sin(ship.angle);
        var lx = -15 * SHIP_SCALE * HERO_SHIP, ly = side * 5.5 * SHIP_SCALE * HERO_SHIP;
        hero.exhaust.push({ x: ship.x + lx * c - ly * s, y: ship.y + lx * s + ly * c,
          vx: -90 - Math.random() * 60, vy: (Math.random() - 0.5) * 20, life: 0.35 + Math.random() * 0.2, t: 0 });
      }
      // Shards drift in; the ship fires when one is ahead of it.
      if (!hero.shard) {
        hero.nextShard -= dt;
        if (hero.nextShard <= 0) spawnHeroShard();
      } else {
        var sh = hero.shard;
        sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.rot += sh.spin * dt;
        if (sh.y < sh.r || sh.y > HERO_H - sh.r) sh.vy = -sh.vy;
        if (sh.x < -sh.r - 4) { hero.shard = null; hero.nextShard = 0.6; }
      }
      hero.cooldown -= dt;
      if (hero.shard && hero.shard.x < HERO_W - 10 && hero.shard.x > ship.x + 50 && hero.cooldown <= 0) {
        hero.cooldown = 1 / T.shots.rate;
        var nose = 24 * HERO_SHIP;
        hero.shots.push({ x: ship.x + Math.cos(ship.angle) * nose, y: ship.y + Math.sin(ship.angle) * nose,
          vx: Math.cos(ship.angle) * 420, vy: Math.sin(ship.angle) * 420, life: 0.9 });
      }
      hero.shots = hero.shots.filter(function (b) {
        b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
        var k = hero.shard;
        if (k && (b.x - k.x) * (b.x - k.x) + (b.y - k.y) * (b.y - k.y) < (k.r + 2) * (k.r + 2)) {
          var pal = MATERIALS[k.mat];
          for (var i = 0; i < 16; i++) {
            var a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 110;
            hero.sparks.push({ x: k.x, y: k.y, vx: Math.cos(a) * v + k.vx * 0.4, vy: Math.sin(a) * v,
              life: 0.4 + Math.random() * 0.4, t: 0, color: i % 3 ? pal.spark : pal.rim });
          }
          hero.shard = null;
          hero.nextShard = 0.5 + Math.random() * 0.9;
          return false;
        }
        return b.life > 0 && b.x < HERO_W + 10;
      });
      [hero.sparks, hero.exhaust].forEach(function (list) {
        for (var i = list.length - 1; i >= 0; i--) {
          var p = list[i];
          p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.t >= p.life) list.splice(i, 1);
        }
      });
    }

    function drawHero(dt) {
      if (overlays.ready.hidden) return;
      var cw = heroCanvas.clientWidth, ch = heroCanvas.clientHeight;
      if (!cw || !ch) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
      if (heroCanvas.width !== bw || heroCanvas.height !== bh) { heroCanvas.width = bw; heroCanvas.height = bh; }
      if (!reducedMotion) updateHero(Math.min(dt, 0.05));

      var g = heroCtx;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, bw, bh);
      g.setTransform(bw / HERO_W, 0, 0, bh / HERO_H, 0, 0);

      hero.stars.forEach(function (st) {
        g.globalAlpha = st.a;
        g.fillStyle = '#dfe8ff';
        if (st.v > 80 && !reducedMotion) g.fillRect(st.x, st.y, 6, 0.9);
        else g.fillRect(st.x, st.y, st.r, st.r);
      });
      g.globalAlpha = 1;

      hero.exhaust.forEach(function (p) {
        var k = 1 - p.t / p.life;
        g.globalAlpha = k * 0.7;
        g.fillStyle = COLORS.cyan;
        g.beginPath(); g.arc(p.x, p.y, 1 + k * 1.6, 0, Math.PI * 2); g.fill();
      });
      g.globalAlpha = 1;

      if (hero.shard) {
        var k = hero.shard, pal = MATERIALS[k.mat];
        g.save();
        g.translate(k.x, k.y); g.rotate(k.rot);
        g.globalAlpha = pal.alpha;
        g.fillStyle = 'hsl(' + pal.hue + ',' + pal.sat + '%,' + (pal.lMin + pal.lRange * 0.6) + '%)';
        g.strokeStyle = pal.rim;
        g.lineWidth = 1.2;
        g.beginPath();
        k.pts.forEach(function (q, i) { if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); });
        g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = pal.seam; g.lineWidth = 1; g.globalAlpha = 0.8;
        g.beginPath(); g.moveTo(k.pts[1][0] * 0.6, k.pts[1][1] * 0.6); g.lineTo(0, 0); g.lineTo(k.pts[4][0] * 0.6, k.pts[4][1] * 0.6); g.stroke();
        g.restore();
      }

      g.fillStyle = COLORS.cyan;
      hero.shots.forEach(function (b) {
        g.save();
        g.translate(b.x, b.y); g.rotate(Math.atan2(b.vy, b.vx));
        g.globalAlpha = 0.35; g.fillRect(-9, -1, 9, 2);
        g.globalAlpha = 1; g.beginPath(); g.arc(0, 0, 2, 0, Math.PI * 2); g.fill();
        g.restore();
      });

      hero.sparks.forEach(function (p) {
        g.globalAlpha = 1 - p.t / p.life;
        g.fillStyle = p.color;
        g.fillRect(p.x - 1, p.y - 1, 2, 2);
      });
      g.globalAlpha = 1;

      // The ship itself, drawn by the game's own renderer at the arena centre
      // (away from any wrap seam) and mapped onto the hero canvas.
      var ship = heroShip();
      var mainCtx = ctx;
      ctx = g;
      g.save();
      g.translate(ship.x, ship.y);
      g.scale(HERO_SHIP, HERO_SHIP);
      g.translate(-W / 2, -H / 2);
      ship.x = W / 2; ship.y = H / 2;
      try { drawShip(ship); } finally { ctx = mainCtx; g.restore(); }
    }

    // ── Rendering ──────────────────────────────────────────────────────────
    // Calls fn at every copy of an object that straddles a seam.
    function forWrapped(x, y, r, fn) {
      for (var ox = -1; ox <= 1; ox++) {
        var px = x + ox * W;
        if (px + r < 0 || px - r > W) continue;
        for (var oy = -1; oy <= 1; oy++) {
          var py = y + oy * H;
          if (py + r < 0 || py - r > H) continue;
          fn(px, py);
        }
      }
    }

    var bakeBudget = 0; // ms of texture re-baking allowed per frame
    function render() {
      bakeBudget = 6;
      if (!canvas.width) return;
      var k = scale * dpr;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = COLORS.space;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      var sx = 0, sy = 0;
      if (shake > 0.05 && !reducedMotion) {
        sx = (Math.random() - 0.5) * shake * 2;
        sy = (Math.random() - 0.5) * shake * 2;
      }
      ctx.setTransform(k, 0, 0, k, sx * k, sy * k);

      drawBackground();
      drawParticles(false); // debris sits beneath the solid objects
      if (run) {
        for (var i = 0; i < run.rocks.length; i++) drawRock(run.rocks[i]);
        for (i = 0; i < run.buoys.length; i++) drawBuoy(run.buoys[i]);
        for (i = 0; i < run.shieldPickups.length; i++) drawShieldPickup(run.shieldPickups[i]);
        drawBlasts();
        if (run.alien) drawAlien(run.alien);
        drawShots();
        drawMissiles();
        if (run.ship.alive) {
          drawShip(run.ship);
          if (run.ship.halo) drawHalo(run.ship);
        }
        drawMissileBooms();
        drawCrosshairs();
      } else {
        for (i = 0; i < decoRocks.length; i++) drawRock(decoRocks[i]);
      }
      drawParticles(true); // exhaust on top, but faint
      drawNukeFx();
      drawPopups();
      drawBanner();
    }

    function drawBackground() {
      var g = ctx.createRadialGradient(W * 0.3, H * 0.25, 40, W * 0.5, H * 0.5, W * 0.8);
      g.addColorStop(0, 'rgba(90, 52, 20, 0.22)');
      g.addColorStop(0.5, 'rgba(30, 24, 30, 0.12)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      var t = performance.now() / 1000;
      for (var l = 0; l < stars.length; l++) {
        var layer = stars[l], cfg = layer.cfg;
        var ox = reducedMotion ? 0 : cam.x * cfg.depth;
        var oy = reducedMotion ? 0 : cam.y * cfg.depth;
        ctx.fillStyle = '#dfe8ff';
        for (var i = 0; i < layer.list.length; i++) {
          var s = layer.list[i];
          var x = Sim.wrapCoord(s.x - ox, W);
          var y = Sim.wrapCoord(s.y - oy, H);
          ctx.globalAlpha = cfg.alpha * (reducedMotion ? 0.85 : 0.75 + 0.25 * Math.sin(t * 1.3 + s.tw));
          ctx.fillRect(x, y, cfg.size, cfg.size);
        }
      }
      ctx.globalAlpha = 1;
    }

    function getRockShape(rock) {
      var shape = rockShapes.get(rock.id);
      if (!shape) {
        shape = makeRockShape(rock.size, rock.seed, rock.radius, rock.material);
        rockShapes.set(rock.id, shape);
      }
      return shape;
    }

    // Light from the upper left, fixed on screen: a warm highlight fading to
    // a cool shadow on the far side, so rocks read as round bodies.
    function rockLighting(R, sheen) {
      var g = ctx.createRadialGradient(-R * 0.42, -R * 0.48, R * 0.05, -R * 0.2, -R * 0.25, R * 1.55);
      g.addColorStop(0, 'rgba(255, 236, 214, 0.34)');
      g.addColorStop(0.3, 'rgba(255, 236, 214, 0.05)');
      g.addColorStop(0.55, 'rgba(6, 8, 16, 0.28)');
      g.addColorStop(0.8, 'rgba(4, 6, 14, 0.7)');
      g.addColorStop(1, 'rgba(2, 3, 8, 0.9)');
      ctx.fillStyle = g;
      ctx.fillRect(-R * 1.6, -R * 1.6, R * 3.2, R * 3.2);
      if (sheen > 0) {
        // Metallic glint: a tight, bright spot towards the light.
        var sg = ctx.createRadialGradient(-R * 0.36, -R * 0.4, 0, -R * 0.36, -R * 0.4, R * 0.42);
        sg.addColorStop(0, 'rgba(255, 255, 255, ' + (0.42 * sheen).toFixed(3) + ')');
        sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = sg;
        ctx.fillRect(-R, -R, R * 2, R * 2);
      }
    }

    function drawTexturedRock(rock, shape) {
      // Bake on first draw, near the canvas's pixel density (capped: the
      // noise is smooth, so a little upscaling is invisible). Re-bake only
      // after a big resize, and only within this frame's bake budget.
      var want = Math.min(1.6, Math.max(1, canvas.width / W));
      if (!shape.tex || (Math.abs(shape.texScale - want) > 0.5 && bakeBudget > 0)) {
        var t0 = performance.now();
        shape.tex = bakeRockTexture(shape, rock.material, rock.seed, rock.radius, want);
        shape.texScale = want;
        bakeBudget -= performance.now() - t0;
      }
      var tex = shape.tex, surf = SURFACES[rock.material] || SURFACES.stone;
      var R = Math.max(shape.extentX, shape.extentY);
      forWrapped(rock.x, rock.y, R + 4, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rock.rot);
        ctx.drawImage(tex.canvas, -tex.hw, -tex.hh, tex.hw * 2, tex.hh * 2);
        ctx.save();
        tracePoly(shape.pts);
        ctx.clip();
        var flash = rockFlash.get(rock.id);
        if (flash) {
          ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.6 * flash / FX.chipFlash).toFixed(3) + ')';
          ctx.fillRect(-R, -R, R * 2, R * 2);
        }
        ctx.rotate(-rock.rot); // lighting stays fixed on screen
        rockLighting(R, surf.sheen);
        ctx.restore();
        // A faint rim keeps rocks readable against debris and the dark sky.
        tracePoly(shape.pts);
        ctx.strokeStyle = 'rgba(210, 216, 228, 0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      });
    }

    function drawRock(rock) {
      var shape = getRockShape(rock);
      if (shape.textured) { drawTexturedRock(rock, shape); return; }
      var reach = rock.radius * 1.45; // allow for stretched silhouettes
      forWrapped(rock.x, rock.y, reach, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rock.rot);

        // Body facets.
        for (var i = 0; i < shape.facets.length; i++) {
          var f = shape.facets[i];
          ctx.beginPath();
          ctx.moveTo(shape.apex[0], shape.apex[1]);
          ctx.lineTo(f.p0[0], f.p0[1]);
          ctx.lineTo(f.p1[0], f.p1[1]);
          ctx.closePath();
          ctx.fillStyle = f.color;
          ctx.fill();
        }
        var mat = shape.mat;
        // Facet ridges.
        ctx.strokeStyle = mat.ridge;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (i = 0; i < shape.pts.length; i++) {
          ctx.moveTo(shape.apex[0], shape.apex[1]);
          ctx.lineTo(shape.pts[i][0], shape.pts[i][1]);
        }
        ctx.stroke();

        // Amber seams, clipped to the silhouette.
        ctx.save();
        tracePoly(shape.pts);
        ctx.clip();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (i = 0; i < shape.seams.length; i++) {
          var seam = shape.seams[i];
          ctx.beginPath();
          ctx.moveTo(seam[0][0], seam[0][1]);
          for (var j = 1; j < seam.length; j++) ctx.lineTo(seam[j][0], seam[j][1]);
          ctx.strokeStyle = mat.seamGlow;
          ctx.lineWidth = 4.5;
          ctx.stroke();
          ctx.strokeStyle = mat.seam;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        // Chipped: fracture lines across the body.
        if (rock.hp < rock.maxHp) {
          ctx.strokeStyle = mat.crack;
          ctx.lineWidth = 1.6;
          for (i = 0; i < shape.cracks.length; i++) {
            var ck = shape.cracks[i];
            ctx.beginPath();
            ctx.moveTo(ck[0][0], ck[0][1]);
            for (j = 1; j < ck.length; j++) ctx.lineTo(ck[j][0], ck[j][1]);
            ctx.stroke();
          }
        }
        // Hit flash.
        var flash = rockFlash.get(rock.id);
        if (flash) {
          ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.6 * flash / FX.chipFlash).toFixed(3) + ')';
          tracePoly(shape.pts);
          ctx.fill();
        }
        // Inner refraction glow, then the same fixed light as the other rocks
        // (lighter shadow, since the crystal is translucent).
        var inner = ctx.createRadialGradient(shape.apex[0], shape.apex[1], 0, shape.apex[0], shape.apex[1], rock.radius);
        inner.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
        inner.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = inner;
        ctx.fillRect(-rock.radius * 1.5, -rock.radius * 1.5, rock.radius * 3, rock.radius * 3);
        ctx.rotate(-rock.rot);
        ctx.globalAlpha = 0.55;
        rockLighting(rock.radius * 1.1, 0.8);
        ctx.globalAlpha = 1;
        ctx.restore();

        // Rim: a light outline keeps rocks readable against debris.
        tracePoly(shape.pts);
        ctx.strokeStyle = mat.rim;
        ctx.lineWidth = rock.material === 'diamond' ? 1.6 : 1.3;
        ctx.stroke();

        // Diamond glint: a small four-point star on one vertex.
        if (rock.material === 'diamond') {
          var gp = shape.pts[0];
          var gs = (reducedMotion ? 1 : 0.7 + 0.3 * Math.sin(performance.now() / 260 + rock.seed)) * rock.radius * 0.22;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(gp[0], gp[1] - gs); ctx.lineTo(gp[0] + gs * 0.22, gp[1]);
          ctx.lineTo(gp[0], gp[1] + gs); ctx.lineTo(gp[0] - gs * 0.22, gp[1]);
          ctx.closePath();
          ctx.moveTo(gp[0] - gs, gp[1]); ctx.lineTo(gp[0], gp[1] + gs * 0.22);
          ctx.lineTo(gp[0] + gs, gp[1]); ctx.lineTo(gp[0], gp[1] - gs * 0.22);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      });
    }

    function tracePoly(pts) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
    }

    function drawShots() {
      ctx.lineCap = 'round';
      for (var i = 0; i < run.shots.length; i++) {
        var s = run.shots[i];
        var tailX = -s.vx * 0.016, tailY = -s.vy * 0.016;
        var glow = s.rapid ? COLORS.rapidGlow : COLORS.shotGlow;
        var core = s.rapid ? COLORS.rapidCore : COLORS.shotCore;
        forWrapped(s.x, s.y, 14, function (x, y) {
          ctx.strokeStyle = glow;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(x + tailX, y + tailY);
          ctx.lineTo(x, y);
          ctx.stroke();
          ctx.strokeStyle = core;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x + tailX * 0.5, y + tailY * 0.5);
          ctx.lineTo(x, y);
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(x, y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }

    function drawShip(s) {
      var t = performance.now() / 1000;
      var inv = s.invulnerable > 0;
      forWrapped(s.x, s.y, T.ship.radius + 20, function (x, y) {
        ctx.save();
        ctx.translate(x, y);

        if (inv) {
          // Shield ring with a draining arc: a clear, non-flashing signal.
          var frac = s.invulnerable / T.lives.invulnerable;
          ctx.strokeStyle = 'rgba(94, 240, 255, 0.25)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 30, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = COLORS.cyan;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(0, 0, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
          ctx.stroke();
          ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(t * Math.PI * 2.5));
        }

        if (s.shield) drawShieldAura(t);

        ctx.rotate(s.angle);
        ctx.scale(SHIP_SCALE, SHIP_SCALE);

        // Twin cyan thruster flames.
        if (s.thrusting) {
          var flick = reducedMotion ? 1 : 0.8 + Math.random() * 0.4;
          for (var side = -1; side <= 1; side += 2) {
            ctx.fillStyle = 'rgba(94, 240, 255, 0.35)';
            ctx.beginPath();
            ctx.moveTo(-14, side * 5.5 - 3);
            ctx.lineTo(-14 - 16 * flick, side * 5.5);
            ctx.lineTo(-14, side * 5.5 + 3);
            ctx.fill();
            ctx.fillStyle = '#e9fdff';
            ctx.beginPath();
            ctx.moveTo(-14, side * 5.5 - 1.5);
            ctx.lineTo(-14 - 8 * flick, side * 5.5);
            ctx.lineTo(-14, side * 5.5 + 1.5);
            ctx.fill();
          }
        }

        // Thruster pods.
        for (side = -1; side <= 1; side += 2) {
          ctx.fillStyle = COLORS.copperDark;
          roundRect(-15, side * 5.5 - 3.2, 8, 6.4, 2);
          ctx.fill();
          ctx.fillStyle = COLORS.cyan;
          ctx.fillRect(-15.5, side * 5.5 - 2, 1.8, 4);
        }

        // Homing missiles slung on the flanks: left (port) launches first.
        var armed = s.missiles || 0;
        if (armed >= 2) drawMissileBody(-1, -10.4, 0.62, false);
        if (armed >= 1) drawMissileBody(-1, 10.4, 0.62, false);

        // Salvage claws (forward prongs). They glow magenta while the gun is
        // overclocked by rapid fire.
        var overclocked = s.rapidFire > 0;
        ctx.strokeStyle = overclocked ? COLORS.rapid : COLORS.copperLight;
        if (overclocked) {
          ctx.shadowColor = COLORS.rapid;
          ctx.shadowBlur = reducedMotion ? 6 : 5 + 3 * Math.abs(Math.sin(t * Math.PI * 2));
        }
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(9, -4); ctx.lineTo(16, -6.5); ctx.lineTo(18.5, -2.5);
        ctx.moveTo(9, 4); ctx.lineTo(16, 6.5); ctx.lineTo(18.5, 2.5);
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Hull: blunt octagonal salvage body.
        var hull = [[12, -3.5], [12, 3.5], [5, 8], [-8, 8], [-11, 4], [-11, -4], [-8, -8], [5, -8]];
        ctx.beginPath();
        ctx.moveTo(hull[0][0], hull[0][1]);
        for (var i = 1; i < hull.length; i++) ctx.lineTo(hull[i][0], hull[i][1]);
        ctx.closePath();
        var g = ctx.createLinearGradient(0, -8, 0, 8);
        g.addColorStop(0, COLORS.copperLight);
        g.addColorStop(0.5, COLORS.copper);
        g.addColorStop(1, COLORS.copperDark);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = '#2a1408';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Panel seam + cockpit.
        ctx.strokeStyle = 'rgba(60, 26, 8, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-8, 0); ctx.lineTo(-1, 0);
        ctx.moveTo(-4, -8); ctx.lineTo(-4, 8);
        ctx.stroke();
        ctx.fillStyle = '#123a44';
        ctx.beginPath();
        ctx.ellipse(4.5, 0, 3.6, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(94, 240, 255, 0.7)';
        ctx.beginPath();
        ctx.ellipse(5.4, -0.8, 1.4, 0.9, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      });
    }

    // A homing missile in the current frame, pointing along +x, centred at
    // (cx, cy). Length is about 22 × k.
    function drawMissileBody(cx, cy, k, flame) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(k, k);
      if (flame) {
        var fl = reducedMotion ? 1 : 0.75 + Math.random() * 0.5;
        ctx.fillStyle = 'rgba(255, 179, 71, 0.55)';
        ctx.beginPath();
        ctx.moveTo(-10, -3); ctx.lineTo(-10 - 18 * fl, 0); ctx.lineTo(-10, 3);
        ctx.fill();
        ctx.fillStyle = '#fff4d6';
        ctx.beginPath();
        ctx.moveTo(-10, -1.6); ctx.lineTo(-10 - 9 * fl, 0); ctx.lineTo(-10, 1.6);
        ctx.fill();
      }
      // Tail fins.
      ctx.fillStyle = COLORS.missileNose;
      ctx.beginPath();
      ctx.moveTo(-6, -2.4); ctx.lineTo(-11, -5.5); ctx.lineTo(-10, -2.4);
      ctx.moveTo(-6, 2.4); ctx.lineTo(-11, 5.5); ctx.lineTo(-10, 2.4);
      ctx.fill();
      // Body.
      ctx.fillStyle = COLORS.missileBody;
      ctx.strokeStyle = '#4a5160';
      ctx.lineWidth = 0.9;
      roundRect(-10, -2.4, 16, 4.8, 1.2);
      ctx.fill();
      ctx.stroke();
      // Gold band and red nose cone.
      ctx.fillStyle = COLORS.missile;
      ctx.fillRect(-3, -2.4, 2.2, 4.8);
      ctx.fillStyle = COLORS.missileNose;
      ctx.beginPath();
      ctx.moveTo(6, -2.4); ctx.quadraticCurveTo(11.5, -1.2, 12, 0); ctx.quadraticCurveTo(11.5, 1.2, 6, 2.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Missile buoy: an open olive ammo crate with two missiles standing in
    // it, noses up, and an orange status lamp on the lid hinge.
    function drawMissileCrate(urgent, t) {
      // Back wall and the open lid behind it.
      ctx.fillStyle = COLORS.crateDark;
      ctx.strokeStyle = COLORS.crateEdge;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-11, -2); ctx.lineTo(-9, -8); ctx.lineTo(9, -8); ctx.lineTo(11, -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Two missiles, noses up, sitting in the crate.
      ctx.save();
      ctx.rotate(-Math.PI / 2);
      drawMissileBody(1.5, -4.5, 0.86, false);
      drawMissileBody(1.5, 4.5, 0.86, false);
      ctx.restore();
      // Front wall: planks, corner brackets and a stencilled band.
      ctx.fillStyle = COLORS.crate;
      ctx.strokeStyle = COLORS.crateEdge;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.rect(-12, 0, 24, 12);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = COLORS.crateDark;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-12, 4); ctx.lineTo(12, 4);
      ctx.moveTo(-12, 8); ctx.lineTo(12, 8);
      ctx.stroke();
      ctx.fillStyle = COLORS.crateEdge;
      [[-12, 0], [9, 0], [-12, 9], [9, 9]].forEach(function (c) { ctx.fillRect(c[0], c[1], 3, 3); });
      ctx.fillStyle = COLORS.missile;
      ctx.fillRect(-5, 4.6, 10, 2.8);
      // Status lamp: steady glow, gentle pulse (under 3 Hz even when urgent).
      var pulse = reducedMotion ? 1 : 0.6 + 0.4 * Math.abs(Math.sin(t * Math.PI * (urgent ? 2.5 : 1)));
      ctx.globalAlpha = pulse;
      ctx.fillStyle = urgent ? COLORS.buoyWarn : COLORS.missile;
      ctx.beginPath();
      ctx.arc(10.5, -8.5, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    function drawMissiles() {
      var list = run.missiles || [];
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        forWrapped(m.x, m.y, 30, function (x, y) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(m.angle);
          drawMissileBody(0, 0, SHIP_SCALE * 0.62, m.phase === 'boost');
          ctx.restore();
        });
      }
    }

    // Red crosshair on every locked target (once per target).
    function missileTargetInfo(tgt) {
      if (!tgt) return null;
      if (tgt.kind === 'alien') return run.alien ? { x: run.alien.x, y: run.alien.y, r: T.alien.radius } : null;
      for (var i = 0; i < run.rocks.length; i++) {
        var r = run.rocks[i];
        if (r.id === tgt.id) return r.dead ? null : { x: r.x, y: r.y, r: r.radius };
      }
      return null;
    }

    function drawCrosshairs() {
      var seen = {};
      var t = performance.now() / 1000, list = run.missiles || [];
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (!m.target || m.phase !== 'boost') continue;
        var key = m.target.kind === 'alien' ? 'alien' : 'r' + m.target.id;
        if (seen[key]) continue;
        seen[key] = true;
        var info = missileTargetInfo(m.target);
        if (!info) continue;
        // Fresh locks zoom in from wide.
        var zoom = 0;
        for (var j = 0; j < lockFx.length; j++) if (lockFx[j].id === m.id) zoom = Math.max(zoom, 1 - lockFx[j].t / 0.35);
        var R = info.r + 9 + zoom * 26;
        var spin = reducedMotion ? 0 : t * 1.4;
        forWrapped(info.x, info.y, R + 12, function (x, y) {
          ctx.save();
          ctx.translate(x, y);
          ctx.strokeStyle = COLORS.crosshair;
          ctx.globalAlpha = 0.9;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, R, 0, Math.PI * 2);
          ctx.stroke();
          ctx.rotate(spin);
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          for (var q = 0; q < 4; q++) {
            var a = q * Math.PI / 2;
            ctx.moveTo(Math.cos(a) * (R - 6), Math.sin(a) * (R - 6));
            ctx.lineTo(Math.cos(a) * (R + 8), Math.sin(a) * (R + 8));
          }
          ctx.stroke();
          ctx.rotate(-spin);
          ctx.globalAlpha = 1;
          ctx.fillStyle = COLORS.crosshair;
          ctx.beginPath();
          ctx.arc(0, 0, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
      }
    }

    function drawMissileBooms() {
      for (var i = 0; i < missileBooms.length; i++) {
        var b = missileBooms[i];
        var u = b.t / 0.45;
        forWrapped(b.x, b.y, 50, function (x, y) {
          var r = 8 + u * 34;
          var g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, 'rgba(255, 244, 214, ' + (0.9 * (1 - u)) + ')');
          g.addColorStop(0.4, 'rgba(255, 179, 71, ' + (0.7 * (1 - u)) + ')');
          g.addColorStop(1, 'rgba(255, 74, 61, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }

    // Alien scout: three violet petals turning round a lime core. It never
    // wraps, so it is drawn once at its true position.
    function drawAlien(a) {
      var t = performance.now() / 1000;
      ctx.save();
      ctx.translate(a.x, a.y);

      var halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 30);
      halo.addColorStop(0, 'rgba(155, 92, 255, 0.35)');
      halo.addColorStop(1, 'rgba(155, 92, 255, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(a.age * 2.2);
      for (var i = 0; i < 3; i++) {
        ctx.rotate(Math.PI * 2 / 3);
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.quadraticCurveTo(12, -10, 19, -2);
        ctx.lineTo(16, 1);
        ctx.quadraticCurveTo(12, 7, 5, 0);
        ctx.closePath();
        ctx.fillStyle = COLORS.alien;
        ctx.fill();
        ctx.strokeStyle = COLORS.alienLight;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(198, 255, 107, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.stroke();

      var pulse = reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(t * 8);
      ctx.fillStyle = COLORS.alienCore;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-1, -1, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Buoy: a violet capsule with a countdown ring that drains and turns red in
    // the final seconds. Its beacon colour and emblem show what it holds: lime
    // with a trefoil for a nuke, magenta with chevrons for rapid fire.
    function drawBuoy(b) {
      var bc = T.buoy;
      var rapid = b.kind === 'rapid', missiles = b.kind === 'missiles';
      var light = rapid ? COLORS.rapid : missiles ? COLORS.missile : COLORS.buoyLight;
      var t = performance.now() / 1000;
      var frac = Math.max(0, b.timer / bc.lifetime);
      var urgent = b.timer <= bc.warnTime;
      forWrapped(b.x, b.y, 40, function (x, y) {
        ctx.save();
        ctx.translate(x, y);
        // Faint blast-radius hint so players can judge a safe distance.
        ctx.strokeStyle = urgent ? 'rgba(255, 90, 79, 0.22)' : rapid ? 'rgba(255, 107, 214, 0.12)'
          : missiles ? 'rgba(255, 138, 42, 0.14)' : 'rgba(198, 255, 107, 0.1)';
        ctx.setLineDash([4, 6]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, bc.blastRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Countdown ring.
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.beginPath();
        ctx.arc(0, 0, 19, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = urgent ? COLORS.buoyWarn : light;
        ctx.beginPath();
        ctx.arc(0, 0, 19, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        ctx.stroke();

        ctx.rotate(reducedMotion ? 0 : Math.sin(t * 1.5) * 0.25);
        if (missiles) {
          drawMissileCrate(urgent, t);
          ctx.restore();
          ctx.font = '700 13px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = urgent ? COLORS.buoyWarn : '#e6ecf8';
          ctx.fillText(String(Math.ceil(b.timer)), x, y - 31);
          return;
        }
        // Capsule body.
        ctx.fillStyle = COLORS.buoyShell;
        ctx.strokeStyle = COLORS.alienLight;
        ctx.lineWidth = 1.4;
        roundRect(-7, -11, 14, 22, 6);
        ctx.fill();
        ctx.stroke();
        // Emblem on the lower half of the capsule.
        ctx.strokeStyle = light;
        ctx.fillStyle = light;
        ctx.lineWidth = 1.3;
        if (rapid) {
          ctx.beginPath();
          ctx.moveTo(-3.5, 2); ctx.lineTo(0, 4.5); ctx.lineTo(3.5, 2);
          ctx.moveTo(-3.5, 5.5); ctx.lineTo(0, 8); ctx.lineTo(3.5, 5.5);
          ctx.stroke();
        } else {
          for (var k = 0; k < 3; k++) {
            var a0 = -Math.PI / 2 + k * Math.PI * 2 / 3;
            ctx.beginPath();
            ctx.moveTo(0, 5.5);
            ctx.arc(0, 5.5, 4, a0 - 0.5, a0 + 0.5);
            ctx.closePath();
            ctx.fill();
          }
        }
        // Beacon: steady glow, gentle pulse (under 3 Hz even when urgent).
        var pulse = reducedMotion ? 1 : 0.6 + 0.4 * Math.abs(Math.sin(t * Math.PI * (urgent ? 2.5 : 1)));
        ctx.globalAlpha = pulse;
        ctx.fillStyle = urgent ? COLORS.buoyWarn : light;
        ctx.beginPath();
        ctx.arc(0, -4, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.restore();

        // Seconds left.
        ctx.font = '700 13px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = urgent ? COLORS.buoyWarn : '#e6ecf8';
        ctx.fillText(String(Math.ceil(b.timer)), x, y - 31);
      });
    }

    // Jagged ring of electric arcs: redrawn with fresh jitter each frame so it
    // crackles (steadier, lower jitter under reduced motion).
    function electricRing(radius, jitter, segments, seed) {
      ctx.beginPath();
      for (var i = 0; i <= segments; i++) {
        var a = (i / segments) * Math.PI * 2;
        var j = reducedMotion
          ? Math.sin(a * 7 + seed) * jitter * 0.4
          : (Math.random() - 0.5) * 2 * jitter;
        var r = radius + j;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
    }

    function drawShieldAura(t) {
      var R = FX.shieldRadius;
      var glow = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R + 6);
      glow.addColorStop(0, 'rgba(122, 184, 255, 0)');
      glow.addColorStop(0.8, 'rgba(122, 184, 255, 0.16)');
      glow.addColorStop(1, 'rgba(122, 184, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, R + 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(122, 184, 255, 0.55)';
      ctx.lineWidth = 3;
      electricRing(R, 2.5, 28, t);
      ctx.stroke();
      ctx.strokeStyle = COLORS.shieldArc;
      ctx.lineWidth = 1.2;
      electricRing(R, 3.5, 36, t * 1.7);
      ctx.stroke();
    }

    // A small faceted diamond, pointing along +x, drawn at the origin.
    function haloGem(size) {
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(0, size * 0.62);
      ctx.lineTo(-size * 0.75, 0);
      ctx.lineTo(0, -size * 0.62);
      ctx.closePath();
      var g = ctx.createLinearGradient(-size, -size, size, size);
      g.addColorStop(0, '#e8fbff');
      g.addColorStop(0.5, COLORS.halo);
      g.addColorStop(1, '#4fb6dc');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = COLORS.haloRim;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.beginPath();
      ctx.moveTo(-size * 0.75, 0); ctx.lineTo(size, 0);
      ctx.stroke();
    }

    // Kinetic halo: the remaining diamonds on their orbit, with a faint orbit
    // line and a short motion trail. Positions come from the simulation.
    function drawHalo(ship) {
      var hc = T.halo;
      forWrapped(ship.x, ship.y, hc.orbitRadius + 12, function (x, y) {
        ctx.strokeStyle = 'rgba(159, 232, 255, 0.14)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 7]);
        ctx.beginPath();
        ctx.arc(x, y, hc.orbitRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      });
      Sim.haloPositions(ship).forEach(function (d) {
        forWrapped(d.x, d.y, 14, function (x, y) {
          var cx = x - Math.cos(d.angle) * hc.orbitRadius, cy = y - Math.sin(d.angle) * hc.orbitRadius;
          if (!reducedMotion) {
            ctx.strokeStyle = 'rgba(159, 232, 255, 0.35)';
            ctx.lineWidth = 3;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(cx, cy, hc.orbitRadius, d.angle - 0.45, d.angle - 0.08);
            ctx.stroke();
          }
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(d.angle + Math.PI / 2); // nose along the direction of travel
          ctx.shadowColor = COLORS.halo;
          ctx.shadowBlur = 10;
          haloGem(9);
          ctx.restore();
        });
      });
    }

    function drawHaloPickup(p) {
      var t = performance.now() / 1000;
      var bob = reducedMotion ? 0 : Math.sin(t * 2.4) * 2;
      var spin = reducedMotion ? 0 : t * Math.PI; // same pace as the real halo
      forWrapped(p.x, p.y, 24, function (x, y) {
        ctx.save();
        ctx.translate(x, y + bob);
        var g = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
        g.addColorStop(0, 'rgba(232, 251, 255, 0.5)');
        g.addColorStop(1, 'rgba(159, 232, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(159, 232, 255, 0.4)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.stroke();
        for (var k = 0; k < 3; k++) {
          var a = spin + k * Math.PI * 2 / 3;
          ctx.save();
          ctx.translate(Math.cos(a) * 12, Math.sin(a) * 12);
          ctx.rotate(a + Math.PI / 2);
          haloGem(5.5);
          ctx.restore();
        }
        ctx.restore();
      });
    }

    function drawShieldPickup(p) {
      if (p.kind === 'halo') { drawHaloPickup(p); return; }
      var t = performance.now() / 1000;
      var bob = reducedMotion ? 0 : Math.sin(t * 2.4) * 2;
      forWrapped(p.x, p.y, 24, function (x, y) {
        ctx.save();
        ctx.translate(x, y + bob);
        var g = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
        g.addColorStop(0, 'rgba(228, 243, 255, 0.55)');
        g.addColorStop(1, 'rgba(122, 184, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = COLORS.shield;
        ctx.lineWidth = 1.5;
        electricRing(13, 1.8, 18, t);
        ctx.stroke();
        // Shield emblem.
        ctx.beginPath();
        ctx.moveTo(0, -7.5);
        ctx.lineTo(6, -5);
        ctx.quadraticCurveTo(6, 4, 0, 8);
        ctx.quadraticCurveTo(-6, 4, -6, -5);
        ctx.closePath();
        ctx.fillStyle = '#1b3a66';
        ctx.fill();
        ctx.strokeStyle = COLORS.shieldArc;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.strokeStyle = COLORS.shield;
        ctx.beginPath();
        ctx.moveTo(-1.5, -4); ctx.lineTo(1.5, -0.5); ctx.lineTo(-1, 0.5); ctx.lineTo(1.5, 4.5);
        ctx.stroke();
        ctx.restore();
      });
    }

    function drawBlasts() {
      var bc = T.buoy;
      // Live shockwaves from the simulation (exact hit radius) …
      for (var i = 0; i < run.blasts.length; i++) {
        var bl = run.blasts[i];
        forWrapped(bl.x, bl.y, bl.radius + 4, function (x, y) {
          var g = ctx.createRadialGradient(x, y, bl.radius * 0.2, x, y, Math.max(1, bl.radius));
          g.addColorStop(0, 'rgba(198, 255, 107, 0.05)');
          g.addColorStop(0.75, 'rgba(155, 92, 255, 0.22)');
          g.addColorStop(1, 'rgba(230, 215, 255, 0.5)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, bl.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = COLORS.blast;
          ctx.lineWidth = 3;
          ctx.stroke();
        });
      }
      // … then a short fading ring once each has finished.
      for (i = 0; i < blastFx.length; i++) {
        var fx = blastFx[i];
        var after = fx.t - bc.blastDuration;
        if (after < 0) continue;
        var a = 1 - after / 0.35;
        forWrapped(fx.x, fx.y, bc.blastRadius + 8, function (x, y) {
          ctx.globalAlpha = Math.max(0, a) * 0.6;
          ctx.strokeStyle = COLORS.blast;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, y, bc.blastRadius + after * 20, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        });
      }
    }

    function drawNukeFx() {
      if (!nukeFx) return;
      var t = nukeFx.t;
      if (t < FX.nukeFlash) {
        var peak = reducedMotion ? 0.25 : 0.5;
        ctx.fillStyle = 'rgba(236, 228, 255, ' + (peak * (1 - t / FX.nukeFlash)).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H);
      }
      if (t < FX.nukeRing) {
        var k = t / FX.nukeRing;
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = COLORS.alienCore;
        ctx.lineWidth = 6 * (1 - k) + 1;
        ctx.beginPath();
        ctx.arc(nukeFx.x, nukeFx.y, k * Math.hypot(W, H), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function drawParticles(exhaustPass) {
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        var isExhaust = !!p.exhaust;
        if (isExhaust !== exhaustPass) continue;
        var a = p.life / p.max;
        // Effects stay translucent so they never hide ship, shots or rocks.
        ctx.globalAlpha = Math.min(isExhaust ? 0.55 : 0.8, a);
        ctx.fillStyle = p.color;
        if (p.shard) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.beginPath();
          ctx.moveTo(p.size, 0);
          ctx.lineTo(-p.size * 0.6, p.size * 0.5);
          ctx.lineTo(-p.size * 0.4, -p.size * 0.6);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else if (p.smoke) {
          // Smoke puffs swell and thin out as they age.
          ctx.globalAlpha = 0.35 * a;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1.6 - a), 0, Math.PI * 2);
          ctx.fill();
        } else {
          var sz = p.size * (isExhaust ? 0.6 + a * 0.6 : 1);
          ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawPopups() {
      if (!popups.length) return;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var i = 0; i < popups.length; i++) {
        var p = popups[i];
        var a = 1 - p.t / FX.popupTime;
        var rise = reducedMotion ? 0 : p.t * 28;
        ctx.globalAlpha = Math.max(0, a);
        ctx.font = (p.big ? '700 24px' : p.hot ? '700 17px' : '600 14px') + ' "Space Grotesk", system-ui, sans-serif';
        ctx.fillStyle = p.color || (p.big ? COLORS.alienCore : p.hot ? COLORS.amber : '#e6ecf8');
        ctx.fillText(p.text, p.x, p.y - 18 - rise);
      }
      ctx.globalAlpha = 1;
    }

    function drawBanner() {
      var text = null, sub = null, alpha = 1;
      if (banner) {
        text = banner.text;
        sub = banner.sub;
        var r = banner.t / banner.max;
        alpha = r < 0.15 ? r / 0.15 : r > 0.75 ? (1 - r) / 0.25 : 1;
      }
      if (run && !run.ship.alive && run.lives > 0 && run.waitingForClear) {
        text = 'Holding position';
        sub = 'Waiting for a clear lane to respawn';
        alpha = 1;
      }
      if (!text) return;
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 44px "Space Grotesk", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(5, 7, 13, 0.6)';
      ctx.fillText(text, W / 2 + 2, H * 0.32 + 2);
      ctx.fillStyle = '#f4f6fb';
      ctx.fillText(text, W / 2, H * 0.32);
      if (sub) {
        ctx.font = '500 18px Inter, system-ui, sans-serif';
        ctx.fillStyle = COLORS.amber;
        ctx.fillText(sub, W / 2, H * 0.32 + 38);
      }
      ctx.globalAlpha = 1;
    }

    function makeDecoRocks() {
      var rng = Sim.mulberry32(20081979);
      var sizes = ['large', 'large', 'medium', 'small', 'medium', 'small'];
      var mats = ['stone', 'iron', 'copper', 'diamond', 'stone', 'copper'];
      return sizes.map(function (size, i) {
        return {
          material: mats[i], hp: 1, maxHp: 1,
          id: -1 - i, size: size, radius: T.rocks.sizes[size].radius,
          x: rng() * W, y: rng() * H, rot: rng() * 6,
          seed: (rng() * 0xffffffff) >>> 0
        };
      });
    }

    // ── Boot ───────────────────────────────────────────────────────────────
    updateMuteButton();
    updateMusicButton();
    showOverlay('ready');
    resize();
    updateHud();
    startLoop();

    var instance = {
      destroy: function () {
        if (destroyed) return;
        saveBest();
        destroyed = true;
        stopLoop();
        listeners.abort();
        if (rulesFetch) rulesFetch.abort();
        closeRules();
        Object.keys(hudFlashTimers).forEach(function (k) { clearTimeout(hudFlashTimers[k]); });
        if (ro) ro.disconnect();
        audio.close();
        root.innerHTML = '';
        root.classList.remove('sd-root', 'sd-touch-mode', 'sd-overlay-open', 'sd-has-focus', 'sd-streak-on', 'sd-repair-gain', 'sd-repair-loss');
        delete root.__shardDrift;
      },
      // Read-only hooks used by automated checks.
      get mode() { return mode; },
      get run() { return run; },
      get loopActive() { return rafId !== 0; }
    };
    root.__shardDrift = instance;
    return instance;
  }

  window.ShardDrift = { mount: mount };
})();
