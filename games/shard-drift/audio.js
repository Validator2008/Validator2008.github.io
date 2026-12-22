/*
 * Shard Drift — every sound effect and the title music, synthesised with
 * the Web Audio API. createAudio(muted) returns the controller game.js uses.
 */
// ── Audio: all sounds synthesised, started only after Play ───────────────
export function createAudio(initiallyMuted) {
  var tractorVoice = null;
  var ctx = null, master = null, noiseBuf = null, thrustGain = null, alienGain = null, shieldGain = null;
  // master: where every sound goes. It splits into a clean path and the
  // time-warp path (Chrono Drive), which meet in out, the volume and mute.
  // clear: straight to out, for the power's own sounds that must not warp.
  var out = null, clear = null, warp = null;
  // Chrono Drive hushes the aliens: their hum, tractor, theft, the Hunter's
  // alarm (tones and spoken warning), its charge whine and bolts.
  var alienHush = false, hunterSpeech = 0;
  var muted = initiallyMuted;
  var VOLUME = 0.5;

  // Spoken warnings use the browser's own speech synthesis (the system's
  // voices, nothing downloaded). They follow the game's sound: silent while
  // muted, suspended or closed.
  var synth = (typeof window !== 'undefined' && window.speechSynthesis) || null;
  var speechPrimed = false;
  // Male voices by name (macOS, iOS, Windows, Chrome, Android), best first;
  // known female ones are never chosen. The browser fills its voice list late
  // (Chrome only after 'voiceschanged'), so the choice is made once the list
  // arrives, and a warning raised before then waits for it briefly. Without
  // a voice set, the browser would use the system default, often female.
  var MALE_VOICES = ['daniel', 'google uk english male', 'microsoft ryan', 'microsoft guy', 'microsoft george',
    'microsoft david', 'microsoft mark', 'arthur', 'oliver', 'aaron', 'alex', 'fred', 'ralph', 'albert',
    'reed', 'eddy', 'rocko', 'grandpa', 'junior', 'rishi', 'aman', 'tom', 'gordon', 'lee', 'bruce'];
  var FEMALE = /female|samantha|victoria|karen|moira|tessa|fiona|serena|kate|susan|zira|hazel|allison|ava\b|joanna|flo\b|grandma|sandy|shelley|kathy|tara|veena|martha|catherine|nicky|libby|sonia|aria|jenny|emma|zoe|siri/i;
  var voice = null;
  function pickVoice() {
    if (!synth) return null;
    var voices = synth.getVoices() || [], best = null, bestScore = -Infinity;
    for (var i = 0; i < voices.length; i++) {
      var v = voices[i], lang = (v.lang || '').toLowerCase().replace('_', '-'), name = (v.name || '').toLowerCase();
      if (lang.indexOf('en') !== 0 || FEMALE.test(name)) continue;
      var rank = -1;
      for (var k = 0; k < MALE_VOICES.length; k++) {
        if (name.indexOf(MALE_VOICES[k]) === 0 || name.indexOf(' ' + MALE_VOICES[k]) >= 0) { rank = k; break; }
      }
      if (rank < 0 && !/\bmale\b/.test(name)) continue; // unknown: may be female
      var sc = 100 - (rank < 0 ? MALE_VOICES.length : rank) * 2;
      if (lang === 'en-gb' || lang === 'en-us') sc += 1;
      if (v.localService) sc += 1; // works offline, starts faster
      if (sc > bestScore) { bestScore = sc; best = v; }
    }
    return best;
  }
  function refreshVoice() { voice = pickVoice() || voice; }
  if (synth) {
    refreshVoice();
    try {
      if (synth.addEventListener) synth.addEventListener('voiceschanged', refreshVoice);
      else synth.onvoiceschanged = refreshVoice;
    } catch (e) { /* ignore */ }
  }
  function stopSpeech() {
    if (synth) { try { synth.cancel(); } catch (e) { /* ignore */ } }
  }
  function speak(text, waited) {
    if (!synth || !live() || typeof SpeechSynthesisUtterance === 'undefined') return;
    if (!voice) refreshVoice();
    if (!voice && !waited) {
      // Voice list not in yet: give it a moment rather than speak in the
      // default voice.
      setTimeout(function () { speak(text, true); }, 400);
      return;
    }
    stopSpeech();
    var u = new SpeechSynthesisUtterance(text);
    if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-GB';
    u.rate = 1.05;
    // With no male voice on the device, a lower pitch is the closest we get.
    u.pitch = voice ? 0.75 : 0.3;
    u.volume = 0.9;
    try { synth.speak(u); } catch (e) { /* ignore */ }
  }

  function ensure() {
    // Some browsers (iOS Safari) only allow speech after one utterance that
    // started inside a tap or click; ensure() runs inside one.
    if (synth && !speechPrimed && typeof SpeechSynthesisUtterance !== 'undefined') {
      speechPrimed = true;
      try { var p = new SpeechSynthesisUtterance(' '); p.volume = 0; synth.speak(p); } catch (e) { /* ignore */ }
    }
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(function () {});
      return true;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { ctx = null; return false; }
    out = ctx.createGain();
    out.gain.value = muted ? 0 : VOLUME;
    out.connect(ctx.destination);
    master = ctx.createGain();
    clear = ctx.createGain();
    clear.connect(out);
    warp = buildWarp();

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

    // Shield: a soft, low energy hum in the background (two slightly detuned
    // saws, low-passed well below the harsh range, with a slow gentle
    // shimmer), gated like the thruster.
    var buzz = ctx.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.value = 82;
    var buzz2 = ctx.createOscillator();
    buzz2.type = 'sawtooth';
    buzz2.frequency.value = 82.7;
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    lp.Q.value = 0.6;
    var trem = ctx.createGain();
    trem.gain.value = 0.8;
    var tremLfo = ctx.createOscillator();
    tremLfo.type = 'sine';
    tremLfo.frequency.value = 5.5;
    var tremDepth = ctx.createGain();
    tremDepth.gain.value = 0.2;
    tremLfo.connect(tremDepth); tremDepth.connect(trem.gain);
    shieldGain = ctx.createGain();
    shieldGain.gain.value = 0;
    buzz.connect(lp); buzz2.connect(lp); lp.connect(trem); trem.connect(shieldGain); shieldGain.connect(master);
    buzz.start(); buzz2.start(); tremLfo.start();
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


  // ── Super powers ───────────────────────────────────────────────────────
  // Time warp: master feeds a clean path (dry) and a warped one (wet): a
  // low-pass, soft distortion and a short smearing echo, so the world
  // sounds deep, muffled and stretched. Chrono Drive cross-fades to it.
  function buildWarp() {
    var dry = ctx.createGain(), wet = ctx.createGain();
    dry.gain.value = 1; wet.gain.value = 0;
    master.connect(dry); dry.connect(out);
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 2.2;
    var drive = ctx.createWaveShaper(), curve = new Float32Array(1024);
    for (var i = 0; i < curve.length; i++) {
      var x = i / (curve.length - 1) * 2 - 1;
      curve[i] = Math.tanh(3.2 * x) / Math.tanh(3.2);
    }
    drive.curve = curve;
    var pre = ctx.createGain(); pre.gain.value = 1.0;
    var post = ctx.createGain(); post.gain.value = 0.3;
    var delay = ctx.createDelay(1), fb = ctx.createGain(), dlp = ctx.createBiquadFilter();
    delay.delayTime.value = 0.13; fb.gain.value = 0.36;
    dlp.type = 'lowpass'; dlp.frequency.value = 420;
    master.connect(pre); pre.connect(lp); lp.connect(drive); drive.connect(post); post.connect(wet);
    post.connect(delay); delay.connect(dlp); dlp.connect(fb); fb.connect(delay); dlp.connect(wet);
    wet.connect(out);
    return { dry: dry, wet: wet, lp: lp };
  }
  var chronoNodes = [];
  function chronoStop() {
    var now = ctx ? ctx.currentTime : 0;
    chronoNodes.forEach(function (n) { try { n.stop(now); } catch (e) { /* not started */ } });
    chronoNodes = [];
    if (warp && ctx) {
      var t = ctx.currentTime;
      [warp.dry, warp.wet].forEach(function (g) { g.gain.cancelScheduledValues(t); });
      warp.dry.gain.setValueAtTime(1, t);
      warp.wet.gain.setValueAtTime(0, t);
    }
  }
  function warpTo(on, t, time) {
    var d = warp.dry.gain, w = warp.wet.gain;
    d.cancelScheduledValues(t); w.cancelScheduledValues(t);
    d.setValueAtTime(d.value, t); w.setValueAtTime(w.value, t);
    d.linearRampToValueAtTime(on ? 0.06 : 1, t + time);
    w.linearRampToValueAtTime(on ? 1 : 0, t + time);
    if (on) {
      warp.lp.frequency.cancelScheduledValues(t);
      warp.lp.frequency.setValueAtTime(2400, t);
      warp.lp.frequency.exponentialRampToValueAtTime(520, t + time * 1.6);
    }
  }
  // A tone on the clear path.
  function clearTone(t0, type, f0, f1, peak, attack, decay, cutoff) {
    var o = ctx.createOscillator(), g = ctx.createGain(), dest = g;
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + attack + decay);
    env(g, t0, peak, attack, decay);
    if (cutoff) {
      var f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = cutoff;
      o.connect(f); f.connect(g);
    } else o.connect(g);
    dest.connect(clear);
    o.start(t0); o.stop(t0 + attack + decay + 0.05);
    return o;
  }
  function clearNoise(t0, buf, type, f0, f1, q, peak, attack, decay) {
    var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; src.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + attack + decay);
    env(g, t0, peak, attack, decay);
    src.connect(f); f.connect(g); g.connect(clear);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + attack + decay + 0.05);
    return src;
  }
  function lowBuf() { return brownBuf || noiseBuf; }

  // A deep whoosh: brown and white noise through a resonant low-pass and a
  // band-pass whose cutoff follows pts ([seconds, Hz], …), swelling in to
  // its peak at `peakAt` and dying away by `len`, panned from pan0 to pan1
  // so it rushes past.
  function whoosh(t0, pts, peak, peakAt, len, pan0, pan1, q) {
    var src = ctx.createBufferSource(), white = ctx.createBufferSource();
    src.buffer = lowBuf(); src.loop = true;
    white.buffer = noiseBuf; white.loop = true;
    var wg = ctx.createGain(); wg.gain.value = 0.35;
    var lp = ctx.createBiquadFilter(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    lp.type = 'lowpass'; lp.Q.value = q || 5;
    bp.type = 'bandpass'; bp.Q.value = 1.6;
    [lp, bp].forEach(function (f, k) {
      f.frequency.setValueAtTime(pts[0][1] * (k ? 0.8 : 1), t0);
      for (var i = 1; i < pts.length; i++) f.frequency.exponentialRampToValueAtTime(pts[i][1] * (k ? 0.8 : 1), t0 + pts[i][0]);
    });
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + peakAt);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    src.connect(lp); white.connect(wg); wg.connect(lp);
    lp.connect(g);
    var bg = ctx.createGain(); bg.gain.value = 0.6;
    src.connect(bp); bp.connect(bg); bg.connect(g);
    var dest = g;
    if (ctx.createStereoPanner) {
      var pn = ctx.createStereoPanner();
      pn.pan.setValueAtTime(pan0, t0);
      pn.pan.linearRampToValueAtTime(pan1, t0 + len);
      g.connect(pn); dest = pn;
    }
    dest.connect(clear);
    [src, white].forEach(function (n) { n.start(t0, Math.random() * 0.5); n.stop(t0 + len + 0.05); });
    return [src, white];
  }
  // A swelling tone (slow attack, long fall) on the clear path.
  function swell(t0, type, f0, f1, peak, attack, len, cutoff) {
    var o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(f1, t0 + len);
    f.type = 'lowpass'; f.frequency.value = cutoff || 400;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    o.connect(f); f.connect(g); g.connect(clear);
    o.start(t0); o.stop(t0 + len + 0.05);
  }

  // Chrono Drive. Start: time drops away (a falling sweep and a sub thud),
  // the world warps, a deep two-saw drone breathes under it and a slow
  // clock ticks. End: the warp snaps off with a sonic boom (a double crack,
  // as a real one has, over a heavy low body).
  function chronoStartSound(duration) {
    var t = ctx.currentTime;
    ensureBoom();
    // The black hole: a suction swirl rising and spinning round the stereo
    // field, cut off by a deep implosion "gulp" as it swallows everything…
    var G = 0.62;
    var src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), sg = ctx.createGain();
    src.buffer = lowBuf(); src.loop = true;
    lp.type = 'lowpass'; lp.Q.value = 7;
    lp.frequency.setValueAtTime(160, t);
    lp.frequency.exponentialRampToValueAtTime(1500, t + G);
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.exponentialRampToValueAtTime(0.9, t + G);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + G + 0.04);
    src.connect(lp); lp.connect(sg);
    if (ctx.createStereoPanner) {
      var pn = ctx.createStereoPanner(), spin = ctx.createOscillator(), sd = ctx.createGain();
      spin.frequency.setValueAtTime(2.5, t);
      spin.frequency.exponentialRampToValueAtTime(11, t + G);
      sd.gain.value = 0.8;
      spin.connect(sd); sd.connect(pn.pan);
      sg.connect(pn); pn.connect(clear);
      spin.start(t); spin.stop(t + G + 0.1);
    } else sg.connect(clear);
    src.start(t, Math.random() * 0.5); src.stop(t + G + 0.1);
    // A low groan bending down as it pulls.
    swell(t, 'sawtooth', 110, 46, 0.14, G * 0.9, G + 0.05, 260);
    // The gulp: a hard sub drop and a dull thump.
    clearTone(t + G, 'sine', 95, 20, 0.62, 0.004, 0.75);
    clearNoise(t + G, lowBuf(), 'lowpass', 500, 50, 1.4, 0.8, 0.004, 0.7);
    // …then time sinks away: the world falls into the warp under a long,
    // deep whoosh, a "vvoom" sliding down and a sub swelling in.
    warpTo(true, t + G - 0.05, 0.45);
    whoosh(t + G, [[0, 800], [0.3, 460], [1.5, 80]], 0.6, 0.22, 1.6, 0.6, -0.6, 6);
    swell(t + G, 'sawtooth', 140, 32, 0.13, 0.2, 1.4, 320);
    swell(t + G, 'sine', 66, 26, 0.36, 0.25, 1.5);
    // Drone for the whole effect.
    var end = t + duration;
    var lp = ctx.createBiquadFilter(), g = ctx.createGain(), trem = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 190; lp.Q.value = 3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.11, t + 0.5);
    g.gain.setValueAtTime(0.11, Math.max(t + 0.5, end - 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    lfo.frequency.value = 1.1; depth.gain.value = 0.35; trem.gain.value = 0.65;
    lfo.connect(depth); depth.connect(trem.gain);
    [36, 36.6, 54.2].forEach(function (f, i) {
      var o = ctx.createOscillator();
      o.type = i < 2 ? 'sawtooth' : 'sine';
      o.frequency.value = f;
      o.connect(lp);
      o.start(t); o.stop(end + 0.1);
      chronoNodes.push(o);
    });
    lp.connect(trem); trem.connect(g); g.connect(clear);
    lfo.start(t); lfo.stop(end + 0.1); chronoNodes.push(lfo);
    // Tick… tock, twice a second, deep and woody.
    for (var k = 1, tt = t + 0.5; tt < end - 0.15; k++, tt += 0.5) {
      chronoNodes.push(clearTone(tt, 'triangle', k % 2 ? 520 : 390, k % 2 ? 470 : 350, 0.07, 0.002, 0.09, 1400));
    }
  }
  function sonicBoom() {
    var t = ctx.currentTime;
    ensureBoom();
    warpTo(false, t, 0.12);
    // Out of the wormhole: the sonic boom lands at once, two cracks 0.1 s
    // apart (the N-wave) over a heavy low body and long sub…
    [0, 0.1].forEach(function (d, i) {
      clearNoise(t + d, noiseBuf, 'bandpass', 1100, 420, 0.8, i ? 0.24 : 0.34, 0.002, 0.18);
    });
    clearNoise(t, lowBuf(), 'lowpass', 800, 55, 1.2, 0.95, 0.006, 1.5);
    clearTone(t, 'sine', 72, 26, 0.62, 0.006, 1.2);
    clearTone(t + 0.1, 'sine', 56, 24, 0.42, 0.006, 1.1);
    // …and a deep whoosh rushing outward and away, sweeping across.
    whoosh(t, [[0, 900], [0.12, 720], [1.7, 70]], 0.75, 0.1, 1.8, -0.7, 0.7, 5);
    realityShimmer(t);
  }
  // The wormhole's pull over the last `left` seconds: a reversed whoosh
  // swelling and opening up (like a reversed cymbal), a riser climbing from
  // the depths and a shimmer gathering on top. It's cut off by the exit.
  function chronoRiseSound(left) {
    var t = ctx.currentTime, end = t + Math.max(0.2, left);
    var len = end - t;
    function rise(node, gain, peak) {
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(peak, end);
      chronoNodes.push(node);
    }
    var src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = lowBuf(); src.loop = true;
    lp.type = 'lowpass'; lp.Q.value = 6;
    lp.frequency.setValueAtTime(90, t);
    lp.frequency.exponentialRampToValueAtTime(1600, end);
    src.connect(lp); lp.connect(g); g.connect(clear);
    rise(src, g, 0.95);
    src.start(t, Math.random() * 0.5); src.stop(end + 0.05);
    var o = ctx.createOscillator(), og = ctx.createGain(), of = ctx.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(40, t);
    o.frequency.exponentialRampToValueAtTime(180, end);
    of.type = 'lowpass'; of.frequency.value = 500;
    o.connect(of); of.connect(og); og.connect(clear);
    rise(o, og, 0.22);
    o.start(t); o.stop(end + 0.05);
    var sh = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), sg = ctx.createGain();
    sh.buffer = noiseBuf; sh.loop = true;
    bp.type = 'bandpass'; bp.Q.value = 3;
    bp.frequency.setValueAtTime(1800, t);
    bp.frequency.exponentialRampToValueAtTime(5200, end);
    sh.connect(bp); bp.connect(sg); sg.connect(clear);
    rise(sh, sg, 0.15);
    sh.start(t, Math.random() * 0.5); sh.stop(end + 0.05);
    void len;
  }
  // Reality snapping back into place: a bright chord shimmering out, with
  // a glassy hiss, over the whoosh and boom.
  function realityShimmer(t) {
    [440, 659.25, 880, 1318.5, 1760].forEach(function (f, i) {
      clearTone(t + i * 0.012, 'sine', f * 1.02, f, 0.05, 0.004, 1.1 - i * 0.12);
    });
    clearNoise(t, noiseBuf, 'highpass', 6000, 3000, 0.7, 0.09, 0.004, 0.5);
  }

  // Gravity Crush. Start: the core's armour unlocks (a heavy clunk and a
  // hiss), then a deep throb pulses faster and faster as the field
  // tightens, a suction rises under it and lightning crackles to each
  // caught target. Wave: a bass-heavy explosion (stacked sub drops, a
  // low thump, a crack) and a deep whoosh rushing outwards.
  var crushNodes = [];
  function crushStop() {
    var now = ctx ? ctx.currentTime : 0;
    crushNodes.forEach(function (n) { try { n.stop(now); } catch (e) { /* not started */ } });
    crushNodes = [];
  }
  function crushStartSound(duration, targets) {
    var t = ctx.currentTime, end = t + duration;
    ensureBoom();
    // The core unlocks.
    clearTone(t, 'square', 150, 70, 0.1, 0.003, 0.12, 900);
    clearNoise(t + 0.02, noiseBuf, 'bandpass', 3800, 1200, 2.5, 0.09, 0.01, 0.3);
    // The throb: a sub and a dark saw, pulsed by an LFO speeding up 3 → 11 Hz
    // and bending up as the field compresses.
    var lp = ctx.createBiquadFilter(), pulse = ctx.createGain(), g = ctx.createGain();
    var lfo = ctx.createOscillator(), depth = ctx.createGain();
    lp.type = 'lowpass'; lp.Q.value = 6;
    lp.frequency.setValueAtTime(140, t);
    lp.frequency.exponentialRampToValueAtTime(420, end);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(3, t);
    lfo.frequency.exponentialRampToValueAtTime(11, end);
    depth.gain.value = 0.5; pulse.gain.value = 0.5;
    lfo.connect(depth); depth.connect(pulse.gain);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.26, end);
    [['sine', 40, 58], ['sawtooth', 55, 82], ['sawtooth', 55.6, 83]].forEach(function (v) {
      var o = ctx.createOscillator();
      o.type = v[0];
      o.frequency.setValueAtTime(v[1], t);
      o.frequency.exponentialRampToValueAtTime(v[2], end);
      o.connect(lp);
      o.start(t); o.stop(end + 0.03);
      crushNodes.push(o);
    });
    lp.connect(pulse); pulse.connect(g); g.connect(clear);
    lfo.start(t); lfo.stop(end + 0.03); crushNodes.push(lfo);
    // The pull: low noise rising and tightening.
    var src = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
    src.buffer = lowBuf(); src.loop = true;
    nf.type = 'lowpass'; nf.Q.value = 5;
    nf.frequency.setValueAtTime(120, t);
    nf.frequency.exponentialRampToValueAtTime(900, end);
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.3, end);
    src.connect(nf); nf.connect(ng); ng.connect(clear);
    src.start(t, Math.random() * 0.5); src.stop(end + 0.03); crushNodes.push(src);
    // Lightning: a crackle bed, and sharp strikes, a burst of them as the
    // bolts first lash out, then more with more targets.
    crackleBed(t, end);
    var n = Math.min(16, 5 + (targets || 0));
    for (var i = 0; i < n; i++) {
      var zt = i < 3 ? t + 0.03 + i * 0.04 : t + 0.1 + (duration - 0.16) * (i - 3 + Math.random() * 0.8) / (n - 3);
      crushNodes.push.apply(crushNodes, arc(zt, rnd(0.05, 0.12), (Math.random() * 2 - 1) * 0.75, i < 3 ? 1 : 0.8));
    }
  }
  // Electric crackle: two seconds of sparse, sharp discharges, made once.
  // Each is a burst of noise 0.3–4 ms long with a hard attack and a fast
  // decay, some in quick clusters (a spark "rattle"), at random strengths.
  var crackleBuf = null;
  function crackle() {
    if (crackleBuf) return crackleBuf;
    var sr = ctx.sampleRate, n = sr * 2, buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    var t = 0;
    while (t < n) {
      t += Math.floor(sr * (Math.random() < 0.35 ? rnd(0.001, 0.006) : rnd(0.006, 0.03)));
      var len = Math.floor(sr * rnd(0.0003, 0.004)), amp = Math.pow(Math.random(), 1.6), k = 5 / len;
      for (var i = 0; i < len && t + i < n; i++) d[t + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i * k);
    }
    var pk = 0;
    for (i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i]));
    for (i = 0; i < n; i++) d[i] /= pk || 1;
    crackleBuf = buf;
    return buf;
  }
  // One strike of lightning: a sharp snap, a rattle of crackles and an
  // electric buzz, all bright and dry (len seconds; pan −1 … 1).
  function arc(t0, len, pan, level) {
    var lv = level || 1, nodes = [];
    var out1 = ctx.createGain(), dest = out1;
    if (ctx.createStereoPanner) { var pn = ctx.createStereoPanner(); pn.pan.value = pan; out1.connect(pn); dest = pn; }
    dest.connect(clear);
    // The snap.
    var sn = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), sg = ctx.createGain();
    sn.buffer = noiseBuf; hp.type = 'highpass'; hp.frequency.value = 3500;
    sg.gain.setValueAtTime(0.32 * lv, t0);
    sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.012);
    sn.connect(hp); hp.connect(sg); sg.connect(out1);
    sn.start(t0, Math.random() * 0.5); sn.stop(t0 + 0.02); nodes.push(sn);
    // The rattle.
    var cr = ctx.createBufferSource(), ch = ctx.createBiquadFilter(), pk = ctx.createBiquadFilter(), cg = ctx.createGain();
    cr.buffer = crackle(); cr.loop = true;
    ch.type = 'highpass'; ch.frequency.value = 1800;
    pk.type = 'peaking'; pk.frequency.value = rnd(3500, 6000); pk.Q.value = 1.2; pk.gain.value = 8;
    cg.gain.setValueAtTime(0.0001, t0);
    cg.gain.exponentialRampToValueAtTime(0.5 * lv, t0 + 0.003);
    cg.gain.setValueAtTime(0.5 * lv, t0 + len * 0.5);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    cr.connect(ch); ch.connect(pk); pk.connect(cg); cg.connect(out1);
    cr.start(t0, Math.random() * 1.8); cr.stop(t0 + len + 0.02); nodes.push(cr);
    // The buzz: a clipped sawtooth hum, high-passed so it fizzes.
    var o = ctx.createOscillator(), bh = ctx.createBiquadFilter(), bg = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(rnd(95, 150), t0);
    o.frequency.linearRampToValueAtTime(rnd(70, 120), t0 + len);
    bh.type = 'highpass'; bh.frequency.value = 1100;
    bg.gain.setValueAtTime(0.0001, t0);
    bg.gain.exponentialRampToValueAtTime(0.07 * lv, t0 + 0.004);
    bg.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    o.connect(bh); bh.connect(bg); bg.connect(out1);
    o.start(t0); o.stop(t0 + len + 0.02); nodes.push(o);
    return nodes;
  }
  // The crackle bed under the whole compression: the lightning never stops,
  // growing louder and wandering round the stereo field.
  function crackleBed(t, end) {
    var cr = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain(), dest = g;
    cr.buffer = crackle(); cr.loop = true;
    hp.type = 'highpass'; hp.frequency.value = 2400;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.26, end);
    cr.connect(hp); hp.connect(g);
    if (ctx.createStereoPanner) {
      var pn = ctx.createStereoPanner(), lfo = ctx.createOscillator(), dp = ctx.createGain();
      lfo.frequency.value = 3.3; dp.gain.value = 0.6;
      lfo.connect(dp); dp.connect(pn.pan); g.connect(pn); dest = pn;
      lfo.start(t); lfo.stop(end + 0.03); crushNodes.push(lfo);
    }
    dest.connect(clear);
    cr.start(t, Math.random()); cr.stop(end + 0.03); crushNodes.push(cr);
  }

  function crushWaveSound() {
    var t = ctx.currentTime;
    ensureBoom();
    // The crack of release…
    clearNoise(t, noiseBuf, 'bandpass', 1600, 300, 0.7, 0.3, 0.002, 0.25);
    // …a huge low body and stacked sub drops…
    clearNoise(t, lowBuf(), 'lowpass', 1000, 40, 1.3, 1.0, 0.005, 1.8);
    clearTone(t, 'sine', 88, 22, 0.66, 0.005, 1.6);
    clearTone(t + 0.04, 'sine', 62, 20, 0.5, 0.008, 1.8);
    clearTone(t, 'sawtooth', 110, 30, 0.12, 0.005, 0.9, 260);
    // …and the wave rushing outwards, wide.
    whoosh(t, [[0, 1300], [0.15, 700], [1.5, 60]], 0.7, 0.08, 1.7, 0, 0, 5);
    swell(t + 0.05, 'sine', 48, 24, 0.3, 0.12, 1.8);
    // …while the plasma fizzles out: a spray of crackles thinning away.
    var cr = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
    cr.buffer = crackle(); cr.loop = true;
    hp.type = 'highpass'; hp.frequency.value = 2000;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    cr.connect(hp); hp.connect(g); g.connect(clear);
    cr.start(t, Math.random()); cr.stop(t + 1.35);
  }

  // Charged: a glassy rising chime, then the voice names the power.
  // ── Sentinels (Talon) ───────────────────────────────────────────────────
  // A gain feeding the game bus through a stereo panner (pan −1 … 1).
  function panOut(pan) {
    var g = ctx.createGain();
    if (ctx.createStereoPanner) {
      var p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan || 0));
      g.connect(p); p.connect(master);
    } else g.connect(master);
    return g;
  }
  function osc(t0, dest, type, f0, f1, peak, attack, decay, filter) {
    var o = ctx.createOscillator(), g = ctx.createGain(), node = o;
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + attack + decay);
    if (filter) {
      var f = ctx.createBiquadFilter();
      f.type = filter[0]; f.frequency.value = filter[1]; f.Q.value = filter[2] || 0.7;
      o.connect(f); node = f;
    }
    env(g, t0, peak, attack, decay);
    node.connect(g); g.connect(dest);
    o.start(t0); o.stop(t0 + attack + decay + 0.05);
  }
  function hiss(t0, dest, type, f0, f1, q, peak, attack, decay) {
    var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf; src.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + attack + decay);
    env(g, t0, peak, attack, decay);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + attack + decay + 0.05);
  }
  // Set down: each pod is ejected with a pneumatic thunk, whirs out to its
  // place, lands with a metal clamp and unfolds (servo), then a two-note
  // "online" chirp. sides: each pod's side (−1 left … 1 right); land: s.
  function sentinelDeploySound(sides, land) {
    var t = ctx.currentTime;
    sides.forEach(function (side, i) {
      var t0 = t + i * 0.05, o = panOut(side * 0.6);
      o.gain.value = 0.55;
      hiss(t0, o, 'bandpass', 1400, 500, 1.2, 0.22, 0.004, 0.09);    // pneumatic thunk
      osc(t0, o, 'sine', 150, 70, 0.22, 0.004, 0.1);
      osc(t0 + 0.02, o, 'sawtooth', 220, 640, 0.045, 0.05, land - 0.08, ['lowpass', 1400, 2]); // flight whir
      var tl = t0 + land;
      osc(tl, o, 'square', 190, 120, 0.07, 0.002, 0.07, ['bandpass', 900, 3]);  // clamp
      hiss(tl, o, 'highpass', 4200, 4200, 0.7, 0.12, 0.002, 0.035);
      osc(tl, o, 'sine', 120, 55, 0.2, 0.003, 0.12);
      osc(tl + 0.05, o, 'sawtooth', 300, 900, 0.035, 0.02, 0.16, ['bandpass', 1200, 4]); // servos unfolding
      osc(tl + 0.12, o, 'square', 420, 420, 0.03, 0.002, 0.03, ['lowpass', 2600]);
    });
    var tc = t + land + 0.24;
    osc(tc, master, 'triangle', 880, 880, 0.07, 0.004, 0.07);
    osc(tc + 0.08, master, 'triangle', 1320, 1320, 0.07, 0.004, 0.1);
  }
  // A round: a hard, dry "tchak", brighter and tighter than the ship's
  // soft pew, so the two guns are told apart.
  function sentinelShotSound(pan) {
    var t = ctx.currentTime, o = panOut(pan);
    o.gain.value = 0.28;
    osc(t, o, 'square', 1700, 380, 0.055, 0.002, 0.05, ['bandpass', 1800, 1.4]);
    hiss(t, o, 'highpass', 3000, 3000, 0.7, 0.08, 0.001, 0.025);
    osc(t, o, 'sine', 210, 70, 0.13, 0.002, 0.06);
  }
  // Out of rounds (or the power is over): the servos wind down.
  function sentinelDownSound(pan) {
    var t = ctx.currentTime, o = panOut(pan);
    o.gain.value = 1.8;
    osc(t, o, 'sawtooth', 700, 160, 0.04, 0.01, 0.3, ['lowpass', 1600, 3]);
    osc(t, o, 'square', 300, 300, 0.03, 0.002, 0.025, ['lowpass', 2000]);
    osc(t + 0.3, o, 'sine', 140, 60, 0.1, 0.003, 0.08);
  }

  // ── Phantom Shift (Corsair) ─────────────────────────────────────────────
  // The stopped-time bed is kept in phantomNodes, to be cut off (mute, a
  // new run, game over) or faded when time returns.
  var phantomNodes = [], phantomBus = null;
  function phantomStop(fade) {
    var now = ctx ? ctx.currentTime : 0;
    if (phantomBus && fade) {
      phantomBus.gain.cancelScheduledValues(now);
      phantomBus.gain.setValueAtTime(phantomBus.gain.value, now);
      phantomBus.gain.exponentialRampToValueAtTime(0.0001, now + fade);
    }
    phantomNodes.forEach(function (n) { try { n.stop(now + (fade || 0) + 0.02); } catch (e) { /* not started */ } });
    phantomNodes = [];
    phantomBus = null;
  }
  // Into the parallel dimension: a reversed rush of air sucked in, cut off
  // by a hollow "whomp" and a sub drop. Then stopped time: a cold chord of
  // detuned sines (E, B, G, D) breathing slowly, a glassy shimmer high
  // above it, a thin wind and a slow, deep heartbeat.
  function phantomStartSound(duration) {
    var t = ctx.currentTime, end = t + duration + 0.4;
    hiss(t, master, 'bandpass', 300, 5000, 2.5, 0.22, 0.22, 0.03);
    osc(t + 0.22, master, 'sine', 110, 32, 0.32, 0.004, 0.45);
    osc(t + 0.22, master, 'triangle', 420, 90, 0.12, 0.003, 0.18, ['lowpass', 900, 4]);
    hiss(t + 0.22, master, 'lowpass', 1600, 200, 0.8, 0.14, 0.003, 0.3);
    var bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t + 0.2);
    bus.gain.exponentialRampToValueAtTime(1, t + 0.6);
    bus.connect(master);
    phantomBus = bus;
    [[82.41, 0.05], [123.47, 0.04], [196, 0.025], [293.66, 0.018], [329.63, 0.012]].forEach(function (n, i) {
      [-1, 1].forEach(function (d) {
        var o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
        o.type = 'sine'; o.frequency.value = n[0] * (1 + d * 0.004);
        g.gain.value = n[1];
        lfo.frequency.value = 0.35 + i * 0.13; lg.gain.value = n[1] * 0.6;
        lfo.connect(lg); lg.connect(g.gain);
        o.connect(g); g.connect(bus);
        o.start(t + 0.2); lfo.start(t + 0.2); o.stop(end); lfo.stop(end);
        phantomNodes.push(o, lfo);
      });
    });
    // Shimmer: high sines, randomly re-pitched across the pentatonic.
    var sh = ctx.createOscillator(), sg = ctx.createGain();
    sh.type = 'sine'; sg.gain.value = 0.012;
    var notes = [1318.5, 1567.98, 1975.53, 2349.32, 2637.02];
    for (var k = 0; t + 0.25 + k * 0.12 < end; k++) sh.frequency.setValueAtTime(notes[(k * 3 + (k >> 2)) % notes.length], t + 0.25 + k * 0.12);
    sh.connect(sg); sg.connect(bus); sh.start(t + 0.25); sh.stop(end); phantomNodes.push(sh);
    // Wind.
    var w = ctx.createBufferSource(), wf = ctx.createBiquadFilter(), wg = ctx.createGain();
    w.buffer = noiseBuf; w.loop = true;
    wf.type = 'bandpass'; wf.Q.value = 6; wf.frequency.setValueAtTime(700, t);
    wf.frequency.linearRampToValueAtTime(1400, t + duration * 0.5);
    wf.frequency.linearRampToValueAtTime(500, end);
    wg.gain.value = 0.05;
    w.connect(wf); wf.connect(wg); wg.connect(bus);
    w.start(t + 0.2); w.stop(end); phantomNodes.push(w);
    // Heartbeat: lub-dub every 0.75 s.
    for (var b = t + 0.5; b < t + duration - 0.2; b += 0.75) {
      osc(b, bus, 'sine', 62, 40, 0.16, 0.006, 0.14);
      osc(b + 0.16, bus, 'sine', 55, 36, 0.1, 0.006, 0.12);
    }
  }
  // The specter passes through a target and marks it: a fast airy whoosh
  // and a crystal "ting" that climbs the scale with each mark.
  function phantomMarkSound(n, pan) {
    var t = ctx.currentTime, o = panOut(pan);
    var scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
    var f = 659.25 * Math.pow(2, scale[(n - 1) % scale.length] / 12);
    hiss(t, o, 'bandpass', 900, 4200, 3, 0.09, 0.03, 0.1);
    osc(t, o, 'sine', f, f, 0.08, 0.003, 0.5);
    osc(t, o, 'triangle', f * 2.01, f * 2.01, 0.025, 0.003, 0.25);
    osc(t + 0.02, o, 'sine', f * 1.5, f * 1.5, 0.02, 0.003, 0.35);
  }
  // Time returns: the dimension sucked shut (a falling rush and a tape-
  // stop drop of the chord), a snap, and the marked targets blowing up
  // from within, a heavy layered boom per target (up to six), each a few
  // milliseconds apart.
  function phantomBlastSound(hits) {
    var t = ctx.currentTime;
    phantomStop(0.15);
    hiss(t, master, 'bandpass', 5000, 250, 2, 0.16, 0.005, 0.16);
    osc(t, master, 'sawtooth', 330, 40, 0.05, 0.005, 0.16, ['lowpass', 1200, 1]);
    var t1 = t + 0.16;
    hiss(t1, master, 'highpass', 3500, 3500, 0.7, 0.3, 0.001, 0.03);
    osc(t1, master, 'sine', 140, 30, 0.42, 0.003, 0.5);
    if (!hits) return;
    rumble(t1, 900, 60, 0.3 + 0.05 * Math.min(hits, 6), 0.01, 1.3, 0.3);
    for (var i = 0; i < Math.min(hits, 6); i++) {
      var tb = t1 + 0.01 + i * 0.035 + Math.random() * 0.02, pan = (Math.random() * 2 - 1) * 0.7, o = panOut(pan);
      hiss(tb, o, 'bandpass', 2200, 300, 1.2, 0.22, 0.002, 0.25);
      osc(tb, o, 'sine', 95 + Math.random() * 30, 34, 0.18, 0.003, 0.35);
      osc(tb, o, 'triangle', 1400, 700, 0.03, 0.002, 0.15);
    }
  }
  // An energy shard collected: a quick bright double blip.
  function shardSound(pan) {
    var t = ctx.currentTime, o = panOut(pan);
    o.gain.value = 2;
    osc(t, o, 'sine', 1568, 1568, 0.05, 0.003, 0.07);
    osc(t + 0.05, o, 'sine', 2349, 2349, 0.045, 0.003, 0.12);
  }

  function powerReadySound(name) {
    var t = ctx.currentTime;
    [659.25, 987.77, 1318.5, 1975.5].forEach(function (f, i) {
      clearTone(t + i * 0.07, 'sine', f, f, 0.11, 0.004, 0.5);
      clearTone(t + i * 0.07, 'triangle', f * 2, f * 2, 0.025, 0.004, 0.3);
    });
    setTimeout(function () { speak(name); }, 420);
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

  // A short beep with clean edges, softened by a low-pass (cockpit alerts).
  function beep(t0, type, freq, peak, dur, cutoff) {
    var o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    f.type = 'lowpass'; f.frequency.value = cutoff || 2400; f.Q.value = 0.5;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
    g.gain.setValueAtTime(peak, t0 + dur - 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  // A long low rumble: looping noise through two low-passes whose cutoff
  // sinks from f0 to f1, with a soft attack (distance blurs the onset).
  // wobble > 0 adds a slow, uneven swell, the "rolling" of far thunder.
  function rumble(t0, f0, f1, peak, attack, decay, wobble) {
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    var a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter();
    a.type = b.type = 'lowpass';
    a.Q.value = 0.7; b.Q.value = 0.5;
    [a, b].forEach(function (f) {
      f.frequency.setValueAtTime(f0, t0);
      f.frequency.exponentialRampToValueAtTime(f1, t0 + attack + decay);
    });
    var g = ctx.createGain();
    env(g, t0, peak, attack, decay);
    src.connect(a); a.connect(b);
    var out = b, stops = [src];
    if (wobble) {
      var roll = ctx.createGain();
      roll.gain.value = 1 - wobble;
      [[2.3, 0.6], [3.7, 0.4]].forEach(function (w) {
        var lfo = ctx.createOscillator(), d = ctx.createGain();
        lfo.frequency.value = w[0];
        d.gain.value = wobble * w[1];
        lfo.connect(d); d.connect(roll.gain);
        lfo.start(t0); stops.push(lfo);
      });
      b.connect(roll); out = roll;
    }
    out.connect(g); g.connect(master);
    src.start(t0, Math.random() * 0.9);
    stops.forEach(function (n) { n.stop(t0 + attack + decay + 0.1); });
  }

  // A sine with a soft attack and slow pitch fall (sub-bass for big blasts).
  function sub(t0, f0, f1, peak, attack, decay) {
    var o = ctx.createOscillator();
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(f1, t0 + attack + decay);
    var g = ctx.createGain();
    env(g, t0, peak, attack, decay);
    o.connect(g); g.connect(master);
    o.start(t0);
    o.stop(t0 + attack + decay + 0.05);
  }

  // ── Death Ray ─────────────────────────────────────────────────────────
  // Its sounds last as long as the charge and the beam, so they're kept in
  // rayNodes to be cut short (pause, a lost ship) and restarted on resume.
  var rayNodes = [];
  function rayStop() {
    rayNodes.forEach(function (n) { try { n.stop(); } catch (e) { /* ignore */ } });
    rayNodes = [];
  }
  function rayKeep(n, t0, end) { n.start(t0); n.stop(end); rayNodes.push(n); return n; }
  // A gain that rises over attack, holds, and falls over release before end.
  function held(t0, end, peak, attack, release) {
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    g.gain.setValueAtTime(peak, Math.max(t0 + attack, end - release));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    g.connect(master);
    return g;
  }
  function rayNoise(t0, end, type, freq, q) {
    var src = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    src.buffer = noiseBuf; src.loop = true;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    src.connect(f);
    rayKeep(src, t0, end);
    return f;
  }

  // Charging: a buzzing electric hum that climbs and tightens, crackling,
  // then a short inward suck as the sphere collapses. from: share already
  // charged (when resuming).
  function rayChargeSound(total, from) {
    var t = ctx.currentTime, left = total * (1 - from), end = t + left;
    var f0 = 55 * Math.pow(3, from), f1 = 165;
    var g = held(t, end + 0.04, 0.2, Math.min(0.15, left / 2), 0.04);
    // Buzz: two detuned saws, chopped by a square that speeds up.
    var chop = ctx.createGain(); chop.gain.value = 0.55;
    var lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.type = 'square';
    lfo.frequency.setValueAtTime(28 + 40 * from, t);
    lfo.frequency.linearRampToValueAtTime(70, end);
    depth.gain.value = 0.45;
    lfo.connect(depth); depth.connect(chop.gain);
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(500 + 1200 * from, t);
    bp.frequency.exponentialRampToValueAtTime(1700, end);
    [0, 1.012].forEach(function (d) {
      var o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0 * (d || 1), t);
      o.frequency.exponentialRampToValueAtTime(f1 * (d || 1), end);
      o.connect(bp);
      rayKeep(o, t, end + 0.05);
    });
    bp.connect(chop); chop.connect(g);
    rayKeep(lfo, t, end + 0.05);
    // A thin rising whine over it.
    var w = ctx.createOscillator(), wg = held(t, end + 0.04, 0.035, Math.min(0.2, left / 2), 0.04);
    w.type = 'sine';
    w.frequency.setValueAtTime(320 * Math.pow(4, from), t);
    w.frequency.exponentialRampToValueAtTime(1280, end);
    w.connect(wg);
    rayKeep(w, t, end + 0.05);
    // Crackle: short bright noise ticks at random.
    var n = Math.round(14 * (1 - from));
    for (var i = 0; i < n; i++) {
      var ct = t + Math.random() * left;
      var src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), cg = ctx.createGain();
      src.buffer = noiseBuf;
      hp.type = 'highpass'; hp.frequency.value = 2600 + Math.random() * 2000;
      env(cg, ct, 0.06 + Math.random() * 0.06, 0.002, 0.03 + Math.random() * 0.04);
      src.connect(hp); hp.connect(cg); cg.connect(master);
      src.start(ct, Math.random() * 0.5); src.stop(ct + 0.1); rayNodes.push(src);
    }
    // The collapse: an inward suck over the last fifth.
    var cs = t + Math.max(0, total * (0.8 - from));
    if (cs < end) {
      var sk = ctx.createOscillator(), sg = held(cs, end + 0.02, 0.12, 0.03, 0.03);
      sk.type = 'triangle';
      sk.frequency.setValueAtTime(1400, cs);
      sk.frequency.exponentialRampToValueAtTime(140, end);
      sk.connect(sg);
      rayKeep(sk, cs, end + 0.05);
    }
  }

  // The beam: a hard electric crack, then a deep, menacing drone (a low
  // root with a tritone above it, growling through a resonant filter), an
  // electric snarl and a sub-bass that sags, for as long as it fires.
  function rayFireSound(dur, fresh) {
    var t = ctx.currentTime, end = t + dur;
    if (fresh) {
      noiseBurst(t, 'highpass', 1800, 0.8, 0.45, 0.16);
      tone(t, 'square', 1500, 70, 0.12, 0.3);
    }
    var g = held(t, end, 0.3, fresh ? 0.02 : 0.08, Math.min(0.22, dur / 2));
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 7;
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(260, end);
    var wob = ctx.createOscillator(), wd = ctx.createGain();
    wob.frequency.value = 7; wd.gain.value = 160;
    wob.connect(wd); wd.connect(lp.frequency);
    rayKeep(wob, t, end + 0.05);
    [[48, 'sawtooth'], [48.6, 'sawtooth'], [67.9, 'sawtooth'], [96, 'square']].forEach(function (v) {
      var o = ctx.createOscillator();
      o.type = v[1];
      o.frequency.setValueAtTime(v[0], t);
      o.frequency.exponentialRampToValueAtTime(v[0] * 0.86, end);
      o.connect(lp);
      rayKeep(o, t, end + 0.05);
    });
    lp.connect(g);
    // Sub-bass.
    var sb = ctx.createOscillator(), sg = held(t, end, 0.45, 0.03, Math.min(0.25, dur / 2));
    sb.type = 'sine';
    sb.frequency.setValueAtTime(40, t);
    sb.frequency.exponentialRampToValueAtTime(30, end);
    sb.connect(sg);
    rayKeep(sb, t, end + 0.05);
    // Electric snarl: band-passed noise chopped at 55 Hz.
    var nf = rayNoise(t, end + 0.05, 'bandpass', 2200, 1.6);
    var ch = ctx.createGain(); ch.gain.value = 0.5;
    var cl = ctx.createOscillator(), cd = ctx.createGain();
    cl.type = 'square'; cl.frequency.value = 55; cd.gain.value = 0.5;
    cl.connect(cd); cd.connect(ch.gain);
    rayKeep(cl, t, end + 0.05);
    var ng = held(t, end, 0.14, 0.02, Math.min(0.2, dur / 2));
    nf.connect(ch); ch.connect(ng);
  }

  // ── Rock explosions ────────────────────────────────────────────────────
  // A rock breaking is a real blast, not a knock: a sharp crack, a heavy
  // body of saturated low noise whose cutoff falls as it dies away, a sub-bass
  // thump with a pitch drop, falling debris and, for large rocks, a rolling
  // rumble. Each material colours that blast (see ROCK_MATERIALS), and every
  // break picks one of four variants (clean, double, crumbling, deep) with a
  // little random pitch and length on top, so no two sound alike. All of it
  // goes through one compressor, which glues the layers together and keeps a
  // chain of breaks loud without clipping. Each break is panned to where the
  // rock was.
  var boomBus = null, softClip = null, brownBuf = null, impactTimes = [];
  function rnd(a, b) { return a + (b - a) * Math.random(); }
  function ensureBoom() {
    if (boomBus) return true;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5;
    comp.attack.value = 0.002; comp.release.value = 0.25;
    var makeup = ctx.createGain();
    makeup.gain.value = 0.8;
    boomBus = ctx.createGain();
    boomBus.connect(comp); comp.connect(makeup); makeup.connect(master);
    // Soft clipping: rounds the loudest part of the body into a dense "whump".
    softClip = new Float32Array(1024);
    for (var i = 0; i < softClip.length; i++) {
      var x = i / (softClip.length - 1) * 2 - 1;
      softClip[i] = Math.tanh(2.4 * x) / Math.tanh(2.4);
    }
    // Brown noise (2 s): most of its energy is low, the stuff of rumble.
    brownBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    var d = brownBuf.getChannelData(0), last = 0;
    for (i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    return true;
  }
  function voiceOut(pan) {
    var out = ctx.createGain();
    if (ctx.createStereoPanner && pan) {
      var p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(p); p.connect(boomBus);
    } else out.connect(boomBus);
    return out;
  }
  // Noise through a filter (optionally sweeping f0 → f1), with an envelope.
  function grain(t, dest, buf, type, f0, f1, q, peak, attack, decay) {
    var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf;
    src.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    env(g, t, peak, attack, decay);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * (buf.duration - 0.2));
    src.stop(t + attack + decay + 0.05);
  }
  // The body: brown + white noise through two falling low-passes, driven
  // into the soft clipper while loud.
  function boomBody(t, dest, f0, f1, peak, attack, decay, drive) {
    var mix = ctx.createGain(), a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter();
    a.type = b.type = 'lowpass'; a.Q.value = 1.1; b.Q.value = 0.6;
    [a, b].forEach(function (f) {
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    });
    [[brownBuf, 1], [noiseBuf, 0.35]].forEach(function (n) {
      var src = ctx.createBufferSource(), lv = ctx.createGain();
      src.buffer = n[0]; src.loop = true; lv.gain.value = n[1];
      src.connect(lv); lv.connect(mix);
      src.start(t, Math.random() * (n[0].duration - 0.2));
      src.stop(t + attack + decay + 0.1);
    });
    var e = ctx.createGain(), sh = ctx.createWaveShaper(), out = ctx.createGain();
    env(e, t, drive, attack, decay);
    sh.curve = softClip;
    out.gain.value = peak;
    mix.connect(a); a.connect(b); b.connect(e); e.connect(sh); sh.connect(out); out.connect(dest);
  }
  // Sub-bass thump: a sine dropping in pitch.
  function thump(t, dest, f0, f1, peak, decay) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + decay * 0.7);
    env(g, t, peak, 0.004, decay);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + decay + 0.05);
  }
  function ping(t, dest, type, f0, f1, peak, decay) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + decay);
    env(g, t, peak, 0.003, decay);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + decay + 0.05);
  }

  // Per size: body cutoff f0 → f1 (Hz), body decay (s), sub-bass f0 → f1,
  // levels, crack frequency, debris count and spread (s).
  var ROCK_SIZES = {
    large:  { b0: 1500, b1: 70,  dec: 1.25, s0: 78,  s1: 28, body: 0.95, sub: 0.8,  crack: 1700, grains: 10, spread: 0.6,  tail: 0.5 },
    medium: { b0: 2200, b1: 110, dec: 0.75, s0: 112, s1: 42, body: 0.72, sub: 0.52, crack: 2500, grains: 7,  spread: 0.38, tail: 0 },
    small:  { b0: 3200, b1: 180, dec: 0.42, s0: 165, s1: 68, body: 0.5,  sub: 0.3,  crack: 3400, grains: 4,  spread: 0.22, tail: 0 }
  };
  // Per material: how bright (body cutoff ×), how long (decay ×), how deep
  // (sub-bass ×), the debris it throws (filter, frequency range, Q, level,
  // length) and an extra voice of its own (see rockExtra).
  var ROCK_MATERIALS = {
    stone:    { bright: 1,    dec: 1,    sub: 1,    debris: ['bandpass', 450, 1800, 1.1, 0.2, 0.05] },
    iron:     { bright: 0.72, dec: 1.15, sub: 1.1,  debris: ['bandpass', 2600, 5200, 14, 0.06, 0.1] },
    copper:   { bright: 0.85, dec: 1.1,  sub: 1,    debris: ['bandpass', 900, 2400, 4, 0.1, 0.07] },
    diamond:  { bright: 1.35, dec: 0.8,  sub: 0.8,  debris: ['highpass', 4800, 7000, 0.8, 0.2, 0.04] },
    uranium:  { bright: 0.58, dec: 1.3,  sub: 1.3,  debris: ['lowpass', 700, 1200, 0.9, 0.16, 0.06] },
    obsidian: { bright: 1.15, dec: 0.9,  sub: 0.9,  debris: ['bandpass', 2400, 4600, 3, 0.16, 0.04] }
  };
  var VARIANTS = [['clean', 2], ['double', 1.2], ['crumble', 1.2], ['deep', 1]];
  function pickVariant() {
    var total = 0, i;
    for (i = 0; i < VARIANTS.length; i++) total += VARIANTS[i][1];
    var r = Math.random() * total;
    for (i = 0; i < VARIANTS.length; i++) { r -= VARIANTS[i][1]; if (r <= 0) return VARIANTS[i][0]; }
    return 'clean';
  }

  // A rock breaking. pan: −1 (left) to 1 (right). Many breaks at once (a
  // chain, the death ray) are thinned out: later ones are quieter and
  // lighter, and past eight within 80 ms they're skipped.
  function rockBreak(t, size, material, pan) {
    ensureBoom();
    var now = t;
    impactTimes = impactTimes.filter(function (x) { return now - x < 0.08; });
    var crowd = impactTimes.length;
    if (crowd >= 8) return;
    impactTimes.push(now);
    var S = ROCK_SIZES[size] || ROCK_SIZES.medium, M = ROCK_MATERIALS[material] || ROCK_MATERIALS.stone;
    var lite = crowd >= 3, lv = 1 / (1 + crowd * 0.35);
    var v = pickVariant(), pitch = rnd(0.88, 1.14), len = rnd(0.85, 1.15) * M.dec;
    var bright = M.bright * pitch * (v === 'deep' ? 0.75 : 1);
    var dec = S.dec * len * (v === 'deep' ? 1.2 : 1);
    var out = voiceOut(pan);
    out.gain.value = lv;
    // Crack: the first instant of the blast.
    grain(t, out, noiseBuf, 'bandpass', S.crack * pitch * Math.min(1.3, bright), S.crack * 0.5, 0.9, 0.55, 0.002, rnd(0.02, 0.04));
    // Body and sub-bass.
    boomBody(t, out, S.b0 * bright, S.b1 * bright, S.body, 0.006, dec, 1.6);
    var sp = pitch * M.sub * (v === 'deep' ? 0.85 : 1);
    thump(t, out, S.s0 / sp, S.s1 / sp, S.sub * Math.min(1.25, M.sub), dec * 0.75);
    // A second, smaller blast just after: the rock bursting in two stages.
    if (v === 'double' && !lite) {
      var t2 = t + rnd(0.05, 0.11);
      grain(t2, out, noiseBuf, 'bandpass', S.crack * 0.8 * pitch, S.crack * 0.4, 0.9, 0.3, 0.002, 0.03);
      boomBody(t2, out, S.b0 * bright * 0.8, S.b1 * bright, S.body * 0.55, 0.006, dec * 0.7, 1.3);
    }
    // Debris pattering down after the blast, thicker when it crumbles.
    if (!lite) {
      var n = Math.round(S.grains * (v === 'crumble' ? 2 : 1) * rnd(0.8, 1.2)), D = M.debris;
      var spread = S.spread * (v === 'crumble' ? 1.5 : 1);
      for (var i = 0; i < n; i++) {
        var u = Math.random(), gt = t + 0.03 + u * u * spread;
        grain(gt, out, noiseBuf, D[0], rnd(D[1], D[2]), rnd(D[1], D[2]) * 0.8, D[3], D[4] * rnd(0.4, 1) * (1 - 0.6 * u), 0.002, D[5] * rnd(0.6, 1.4));
      }
      // Large rocks roll on in a low rumble.
      if (S.tail) {
        var rt = t + 0.12;
        grain(rt, out, brownBuf, 'lowpass', 420 * bright, 90, 0.7, S.tail * rnd(0.8, 1.1), 0.18, dec * 1.3);
      }
    }
    rockExtra(t, out, material, size, pitch, dec, lite);
  }

  // The material's own voice over the blast. Kept low and dark so metal
  // sounds heavy rather than tinny.
  function rockExtra(t, out, material, size, pitch, dec, lite) {
    var k = size === 'large' ? 1 : size === 'medium' ? 1.5 : 2.2, i, f;
    switch (material) {
      case 'iron': {
        // Heavy steel tearing: a low inharmonic groan, low-passed, and a
        // short grinding screech; shrapnel comes from the debris.
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 420 * k; lp.Q.value = 0.7;
        lp.connect(out);
        f = rnd(52, 68) * k * pitch;
        [[1, 0.22], [1.47, 0.14], [2.09, 0.07]].forEach(function (p) {
          ping(t, lp, 'sawtooth', f * p[0], f * p[0] * 0.94, p[1], dec * 0.55);
        });
        if (!lite) grain(t + 0.02, out, noiseBuf, 'bandpass', rnd(1400, 2000), rnd(700, 900), 6, 0.08, 0.03, 0.25 / k);
        break;
      }
      case 'copper': {
        // A warm metallic "whomp": a resonant sweep down, and a soft,
        // slowly beating low hum underneath.
        grain(t, out, noiseBuf, 'bandpass', 760 * k * pitch, 170 * k, 4.5, 0.3, 0.01, dec * 0.7);
        f = rnd(84, 98) * k * pitch;
        ping(t, out, 'sine', f, f * 0.97, 0.12, dec * 0.9);
        ping(t, out, 'sine', f * 1.012, f * 0.982, 0.1, dec * 0.9);
        break;
      }
      case 'diamond': {
        // Crystal shattering: a shimmering hiss and a shower of glassy pings.
        grain(t, out, noiseBuf, 'highpass', 5200, 5200, 0.7, 0.32, 0.002, 0.3 / Math.sqrt(k));
        var pn = lite ? 4 : Math.round(rnd(8, 13));
        for (i = 0; i < pn; i++) {
          f = rnd(1900, 4300) * Math.pow(k, 0.3);
          ping(t + 0.01 + i * rnd(0.015, 0.03), out, 'sine', f, f * 0.97, rnd(0.06, 0.11), rnd(0.12, 0.3));
        }
        break;
      }
      case 'uranium': {
        // Dense and muffled, then a Geiger counter's crackle.
        var gn = lite ? 4 : Math.round(rnd(8, 13));
        for (i = 0; i < gn; i++) {
          ping(t + 0.05 + Math.random() * 0.5 * dec, out, 'square', rnd(2400, 4000), 2000, 0.03, 0.008);
        }
        break;
      }
      case 'obsidian': {
        // Volcanic glass: a hard snap and an electric zing as it splits.
        grain(t, out, noiseBuf, 'highpass', 3000, 3000, 0.9, 0.5, 0.001, 0.05);
        ping(t, out, 'triangle', 1300 * pitch * Math.sqrt(k), 110, 0.12, 0.22 / Math.sqrt(k));
        // Glassy splinters ticking apart.
        var on = lite ? 2 : Math.round(rnd(5, 8));
        for (i = 0; i < on; i++) grain(t + 0.02 + Math.random() * 0.25, out, noiseBuf, 'bandpass', rnd(3000, 6000), rnd(2500, 4000), 5, rnd(0.08, 0.16), 0.001, rnd(0.015, 0.035));
        break;
      }
      default: // stone: the blast and its gravel say it all
    }
  }

  // A tough rock hit but not broken (it has hits left): a solid knock with
  // the material's ring, nothing like a blast.
  function rockChip(t, material, pan) {
    ensureBoom();
    var out = voiceOut(pan), p = rnd(0.9, 1.12);
    out.gain.value = 0.8;
    grain(t, out, brownBuf, 'lowpass', 900 * p, 300, 0.8, 0.45, 0.003, 0.12);
    thump(t, out, 210 * p, 110 * p, 0.22, 0.12);
    switch (material) {
      case 'iron':
        grain(t, out, noiseBuf, 'bandpass', 3100 * p, 2900 * p, 12, 0.12, 0.002, 0.09);
        ping(t, out, 'triangle', 480 * p, 470 * p, 0.05, 0.14);
        break;
      case 'copper':
        grain(t, out, noiseBuf, 'bandpass', 1800 * p, 1700 * p, 7, 0.1, 0.002, 0.12);
        ping(t, out, 'sine', 360 * p, 355 * p, 0.06, 0.2);
        break;
      case 'uranium':
        for (var i = 0; i < 3; i++) ping(t + 0.03 + Math.random() * 0.15, out, 'square', rnd(2400, 3800), 2000, 0.025, 0.008);
        break;
      case 'obsidian':
        grain(t, out, noiseBuf, 'highpass', 3200, 3200, 0.9, 0.18, 0.001, 0.035);
        break;
      default: // diamond: a hard crystalline "tink", clearly not a break
        ping(t, out, 'sine', 2600 * p, 2500 * p, 0.16, 0.12);
        ping(t, out, 'sine', 3900 * p, 3850 * p, 0.07, 0.08);
        grain(t, out, noiseBuf, 'highpass', 4000, 4000, 0.7, 0.12, 0.002, 0.05);
    }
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
      // Soft, rounded "pew": a mid-range falling tone with a short muffled
      // puff of air for body. No high partials, so it stays easy on the ear.
      tone(t, 'triangle', 760, 210, 0.115, 0.09);
      noiseBurst(t, 'lowpass', 1400, 0.7, 0.05, 0.04);
    },
    // A rock broken (pan: −1 left to 1 right, where it was).
    impact: function (size, material, pan) {
      if (!live()) return;
      rockBreak(ctx.currentTime, size, material, pan || 0);
    },
    rapidShot: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      // Lighter, shorter version of the shot so 30 a second read as a soft
      // stream rather than a whine.
      tone(t, 'triangle', 880, 330, 0.06, 0.035);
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
      // A distant, massive blast: no sharp crack (distance swallows the
      // highs), a deep muffled boom with a sub-bass drop, then the sound
      // rolling on for seconds as far-off echoes, each lower and fainter.
      rumble(t, 700, 110, 0.85, 0.06, 1.8, 0);
      sub(t, 58, 24, 0.6, 0.04, 2.4);
      rumble(t + 0.1, 320, 70, 0.55, 0.5, 4.2, 0.55);
      [[0.5, 520, 0.42], [1.15, 400, 0.32], [1.9, 300, 0.22], [2.8, 230, 0.14]].forEach(function (e, i) {
        rumble(t + e[0], e[1], e[1] * 0.35, e[2], 0.12, 1.3 + i * 0.25, 0.3);
      });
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
      // The halo diamond shattering, on top of the rock impact: a sharp
      // crack, a burst of glassy shards (inharmonic pings at random pitches,
      // close together), then a few fragments tinkling away.
      noiseBurst(t, 'highpass', 3000, 0.8, 0.42, 0.03);           // crack
      noiseBurst(t + 0.004, 'bandpass', 3400, 1.6, 0.2, 0.12);     // glassy crunch
      tone(t, 'triangle', 2900, 1900, 0.1, 0.06);
      for (var i = 0; i < 7; i++) {                                // shards
        var f = 2100 + Math.random() * 2600;
        tone(t + 0.006 + i * 0.014 + Math.random() * 0.01, 'sine', f, f * 0.985, 0.055, 0.07 + Math.random() * 0.1);
      }
      for (var j = 0; j < 4; j++) {                                // falling fragments
        var g = 2600 + Math.random() * 1800;
        tone(t + 0.14 + j * 0.05 + Math.random() * 0.03, 'sine', g, g, 0.03 - j * 0.005, 0.06);
      }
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
      shieldGain.gain.setTargetAtTime(on ? 0.009 : 0, ctx.currentTime, 0.12);
    },
    // A tough rock hit but not broken.
    chip: function (material, pan) {
      if (!live()) return;
      rockChip(ctx.currentTime, material, pan || 0);
    },
    // Scavenger tractor beam: a warbling hum rising as it reels the buoy in.
    tractor: function () {
      if (!live() || alienHush) return;
      var t = ctx.currentTime, len = 0.9;
      if (tractorVoice) { try { tractorVoice.stop(); } catch (e) { /* ignore */ } }
      var o = ctx.createOscillator(), lfo = ctx.createOscillator(), depth = ctx.createGain(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(520, t + len);
      lfo.frequency.value = 14; depth.gain.value = 26;
      lfo.connect(depth); depth.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.08);
      g.gain.setValueAtTime(0.12, t + len - 0.15);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g); g.connect(master);
      o.start(t); lfo.start(t); o.stop(t + len + 0.05); lfo.stop(t + len + 0.05);
      tractorVoice = o;
      o.onended = function () { if (tractorVoice === o) tractorVoice = null; };
    },
    tractorStop: function () {
      if (tractorVoice) { try { tractorVoice.stop(); } catch (e) { /* ignore */ } tractorVoice = null; }
    },
    // The buoy taken aboard: a sucking blip, then a low mocking two-note.
    stolen: function () {
      if (!live() || alienHush) return;
      if (tractorVoice) { try { tractorVoice.stop(); } catch (e) { /* ignore */ } tractorVoice = null; }
      var t = ctx.currentTime;
      tone(t, 'sine', 900, 160, 0.2, 0.16);
      noiseBurst(t, 'bandpass', 1200, 2, 0.12, 0.08);
      tone(t + 0.18, 'square', 330, 330, 0.06, 0.12);
      tone(t + 0.32, 'square', 247, 247, 0.06, 0.2);
    },
    // Proximity alert. Kept quiet and short under the game's own sounds.
    // Yellow: a soft rising two-note chime, "heads up".
    proxCaution: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      beep(t, 'sine', 660, 0.05, 0.11, 3000);
      beep(t + 0.12, 'sine', 880, 0.045, 0.14, 3000);
    },
    // Red: a muted double beep (soft for the reminders while it stays red).
    proxWarning: function (soft) {
      if (!live()) return;
      var t = ctx.currentTime, pk = soft ? 0.04 : 0.065;
      beep(t, 'triangle', 540, pk, 0.07, 1800);
      beep(t + 0.11, 'triangle', 540, pk, 0.07, 1800);
    },
    // Blinking red: the panic warble, two tones alternating fast; game.js
    // calls it every 0.13 s while a collision is coming (step alternates).
    proxPanic: function (step) {
      if (!live()) return;
      var t = ctx.currentTime;
      beep(t, 'square', step % 2 ? 760 : 1020, 0.05, 0.1, 2600);
    },
    // A radioactive cloud eating into something: a corrosive "shhhh", hiss
    // sinking as it bites, with the small fizzing pops of acid on metal.
    acid: function () {
      if (!live()) return;
      var t = ctx.currentTime, len = 0.75;
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf; src.loop = true;
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 0.7;
      bp.frequency.setValueAtTime(5200, t);
      bp.frequency.exponentialRampToValueAtTime(2300, t + len);
      var hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 1400;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.26, t + 0.06);
      g.gain.setValueAtTime(0.22, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(bp); bp.connect(hp); hp.connect(g); g.connect(master);
      src.start(t, Math.random() * 0.5);
      src.stop(t + len + 0.05);
      for (var i = 0; i < 9; i++) {
        noiseBurst(t + 0.04 + Math.random() * (len - 0.15), 'highpass', 4500 + Math.random() * 3000, 1.2,
          0.04 + Math.random() * 0.07, 0.012 + Math.random() * 0.02);
      }
    },
    // A shot glancing off a crystal face: a falling metallic whine, a touch
    // higher for each further bounce of the same shot.
    ricochet: function (count) {
      if (!live()) return;
      var t = ctx.currentTime, up = Math.pow(1.12, Math.min(4, (count || 1) - 1));
      tone(t + 0.01, 'triangle', 3400 * up, 1300 * up, 0.08, 0.22);
      tone(t + 0.01, 'sine', 5100 * up, 2400 * up, 0.035, 0.16);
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
    // The Hunter appears: a two-tone radio alert, then a spoken warning.
    hunterAlert: function () {
      if (!live() || alienHush) return;
      var t = ctx.currentTime;
      [0, 0.16].forEach(function (d, i) {
        tone(t + d, 'square', i ? 660 : 880, i ? 660 : 880, 0.05, 0.12);
      });
      clearTimeout(hunterSpeech);
      hunterSpeech = setTimeout(function () { if (!alienHush) speak('Warning. Hunter inbound.'); }, 380);
    },
    // Death Ray: charging (total seconds; from = share already charged when
    // resuming), the beam (seconds; fresh = it has just fired), and a stop.
    rayCharge: function (total, from) {
      rayStop();
      if (!live()) return;
      rayChargeSound(total, from || 0);
    },
    rayFire: function (dur, fresh) {
      rayStop();
      if (!live()) return;
      rayFireSound(dur, fresh !== false);
    },
    rayStop: rayStop,
    // Super powers.
    // phrase: what the voice says ("Chrono Drive ready.").
    powerReady: function (phrase) {
      if (!live()) return;
      powerReadySound(phrase);
    },
    // Gravity Crush: the compression (targets: how many were caught)…
    crushStart: function (duration, targets) {
      crushStop();
      if (!live()) return;
      crushStartSound(duration, targets);
    },
    // …and its end: the shockwave (wave true), or silence (the ship was lost).
    crushEnd: function (wave) {
      crushStop();
      if (wave && live()) crushWaveSound();
    },
    crushStop: crushStop,
    // Sentinels: set down (sides: each one's side −1 … 1; land: seconds to
    // touch down), a round fired, and one winding down (pan −1 … 1).
    sentinelDeploy: function (sides, land) {
      if (!live()) return;
      sentinelDeploySound(sides, land);
    },
    sentinelShot: function (pan) {
      if (!live()) return;
      sentinelShotSound(pan || 0);
    },
    // Phantom Shift: into stopped time, each mark (n: its place in the
    // route), the return with its detonations (hits: how many), a cut-off.
    phantomStart: function (duration) {
      phantomStop();
      if (!live()) return;
      phantomStartSound(duration);
    },
    phantomMark: function (n, pan) {
      if (!live()) return;
      phantomMarkSound(n || 1, pan || 0);
    },
    phantomBlast: function (hits) {
      if (!live()) { phantomStop(); return; }
      phantomBlastSound(hits);
    },
    phantomStop: function () { phantomStop(); },
    shard: function (pan) {
      if (!live()) return;
      shardSound(pan || 0);
    },
    sentinelDown: function (pan) {
      if (!live()) return;
      sentinelDownSound(pan || 0);
    },
    // A target caught late: a lightning strike lashing out to it (pan −1 … 1).
    crushZap: function (pan) {
      if (!live()) return;
      crushNodes.push.apply(crushNodes, arc(ctx.currentTime, 0.11, pan || 0, 1));
    },
    chronoStart: function (duration) {
      chronoStop();
      if (!live() || !warp) return;
      chronoStartSound(duration);
    },
    // The effect is over: a sonic boom, or (boom false, e.g. the ship was
    // lost) just a quick return to normal.
    chronoEnd: function (boom) {
      var now = ctx ? ctx.currentTime : 0;
      chronoNodes.forEach(function (n) { try { n.stop(now); } catch (e) { /* not started */ } });
      chronoNodes = [];
      if (!ctx || !warp) return;
      if (boom && live()) sonicBoom();
      else warpTo(false, ctx.currentTime, 0.15);
    },
    chronoStop: function () { chronoStop(); alienHush = false; },
    // The wormhole's pull before Chrono Drive ends (left: seconds to go).
    chronoExitRise: function (left) {
      if (!live() || !warp) return;
      chronoRiseSound(left);
    },
    // Chrono Drive: silence the aliens (on), or let them be heard again.
    setAlienHush: function (on) {
      alienHush = !!on;
      if (!on) return;
      clearTimeout(hunterSpeech);
      if (synth && synth.speaking) stopSpeech(); // a Hunter warning mid-sentence
      if (tractorVoice) { try { tractorVoice.stop(); } catch (e) { /* ignore */ } tractorVoice = null; }
      if (ctx && alienGain) alienGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    },
    // The beam burning through something: a short sizzle.
    rayHit: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      noiseBurst(t, 'bandpass', 3200, 1.2, 0.12, 0.08);
    },
    // The Hunter charging a bolt: a quick rising whine.
    hunterCharge: function () {
      if (!live() || alienHush) return;
      var t = ctx.currentTime;
      tone(t, 'sawtooth', 220, 880, 0.035, 0.34);
      tone(t, 'sine', 440, 1760, 0.05, 0.34);
    },
    // The bolt leaving: a hard, low plasma snap.
    boltFire: function () {
      if (!live() || alienHush) return;
      var t = ctx.currentTime;
      noiseBurst(t, 'bandpass', 1800, 1.2, 0.3, 0.06);
      tone(t, 'square', 620, 90, 0.11, 0.22);
      tone(t, 'sine', 160, 55, 0.18, 0.25);
    },
    // A bolt stopped by a rock, missile or halo, or fizzling out.
    boltPop: function () {
      if (!live() || alienHush) return;
      var t = ctx.currentTime;
      noiseBurst(t, 'highpass', 2200, 0.9, 0.22, 0.09);
      tone(t, 'triangle', 900, 300, 0.07, 0.12);
    },
    // The Saboteur's mines. All of them share one beat, so the game calls
    // this once per beat. Asleep: a soft, low beep. Awake: louder, higher.
    mineBeep: function (loud) {
      if (!live()) return;
      var t = ctx.currentTime;
      if (loud) beep(t, 'square', 1320, 0.11, 0.07, 3200);
      else beep(t, 'sine', 620, 0.035, 0.09, 1600);
    },
    // A mine dropped: a dull metallic clunk.
    minePlant: function () {
      if (!live() || alienHush) return;
      var t = ctx.currentTime;
      tone(t, 'triangle', 210, 120, 0.12, 0.12);
      noiseBurst(t, 'bandpass', 900, 2.5, 0.08, 0.05);
    },
    // A mine waking: a rising electric whine as its magnet comes on.
    mineWake: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      tone(t, 'sawtooth', 300, 1500, 0.05, 0.32);
      tone(t, 'sine', 600, 2400, 0.06, 0.32);
    },
    // A mine going off on the ship: a hard crack, a deep boom with a
    // sub-bass punch, and debris rattling away.
    mineBlast: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      noiseBurst(t, 'highpass', 1800, 0.7, 0.5, 0.07);
      var f = noiseBurst(t, 'lowpass', 2600, 0.8, 0.85, 0.9);
      f.frequency.exponentialRampToValueAtTime(120, t + 0.8);
      sub(t, 70, 28, 0.65, 0.01, 0.9);
      noiseBurst(t + 0.12, 'bandpass', 3200, 2, 0.12, 0.35);
    },
    // A mine destroyed at a distance (shot, ray, blast, halo): a sharp pop.
    minePop: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      noiseBurst(t, 'lowpass', 2600, 0.8, 0.3, 0.18);
      tone(t, 'sine', 240, 60, 0.22, 0.2);
    },
    setAlien: function (on) {
      if (!ctx || !alienGain) return;
      alienGain.gain.setTargetAtTime(on && !alienHush ? 0.07 : 0, ctx.currentTime, alienHush ? 0.03 : 0.08);
    },
    setMuted: function (m) {
      muted = m;
      if (m) stopSpeech();
      if (m) { chronoStop(); crushStop(); phantomStop(); }
      if (out) out.gain.setTargetAtTime(m ? 0 : VOLUME, ctx.currentTime, 0.02);
    },
    suspend: function () {
      stopSpeech();
      if (ctx && ctx.state === 'running') ctx.suspend().catch(function () {});
    },
    close: function () {
      stopSpeech();
      rayStop();
      chronoStop();
      if (ctx) {
        try { ctx.close(); } catch (e) { /* already closed */ }
      }
      phantomNodes = []; phantomBus = null;
      ctx = null; master = null; out = null; clear = null; warp = null; thrustGain = null; alienGain = null; shieldGain = null;
      boomBus = null; softClip = null; brownBuf = null; crackleBuf = null; impactTimes = [];
      music = null;
    }
  };
}
