/*
 * Shard Drift — every sound effect and the title music, synthesised with
 * the Web Audio API. createAudio(muted) returns the controller game.js uses.
 */
// ── Audio: all sounds synthesised, started only after Play ───────────────
export function createAudio(initiallyMuted) {
  var tractorVoice = null;
  var ctx = null, master = null, noiseBuf = null, thrustGain = null, alienGain = null, shieldGain = null;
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

  // A rock being hit, voiced by its material. size sets pitch and length;
  // v scales the volume (chips use a quieter voice); body adds the crunch of
  // the rock breaking apart.
  function rockVoice(t, size, material, v, body) {
    var k = size === 'large' ? 0 : size === 'medium' ? 1 : 2;
    var up = [1, 1.6, 2.5][k], len = [1, 0.75, 0.55][k];
    var f, i;
    if (body && material !== 'stone') {
      noiseBurst(t, 'bandpass', [240, 520, 1100][k], 1.1, 0.22 * v, [0.3, 0.22, 0.15][k]);
    }
    switch (material) {
      case 'iron': // a heavy metallic clang: inharmonic ringing partials
        noiseBurst(t, 'lowpass', 900 * up, 0.8, 0.35 * v, 0.07 * len);
        f = 170 * up;
        [[1, 0.15, 0.7], [2.76, 0.08, 0.45], [5.4, 0.04, 0.26], [8.93, 0.018, 0.14]].forEach(function (p) {
          tone(t, 'sine', f * p[0], f * p[0] * 0.995, p[1] * v, p[2] * len);
        });
        break;
      case 'copper': // a warm, duller bong: near-harmonic partials, slower decay
        noiseBurst(t, 'lowpass', 1100 * up, 0.7, 0.26 * v, 0.06 * len);
        f = 140 * up;
        [[1, 0.17, 0.95], [2.02, 0.08, 0.7], [3.01, 0.035, 0.45], [4.16, 0.015, 0.3]].forEach(function (p) {
          tone(t, 'sine', f * p[0], f * p[0] * 0.99, p[1] * v, p[2] * len);
        });
        break;
      case 'diamond': // crystal shattering: a sparkle of glassy pings
        noiseBurst(t, 'highpass', 4500, 0.7, 0.18 * v, 0.16 * len);
        tone(t, 'sine', 150 * up, 75 * up, 0.16 * v, 0.14 * len);
        for (i = 0; i < 6; i++) {
          f = (1900 + Math.random() * 2400) * Math.pow(up, 0.3);
          tone(t + i * 0.024 + Math.random() * 0.012, 'sine', f, f * 0.97, 0.05 * v, 0.1 + Math.random() * 0.14);
        }
        break;
      case 'uranium': // a dense, muffled thump, then a Geiger counter's crackle
        noiseBurst(t, 'lowpass', 520 * up, 0.9, 0.45 * v, 0.24 * len);
        tone(t, 'sine', 95 * up, 42 * up, 0.3 * v, 0.28 * len);
        for (i = 0; i < 9; i++) {
          tone(t + 0.03 + Math.random() * 0.38 * len, 'square', 2600 + Math.random() * 1400, 2000, 0.03 * v, 0.008);
        }
        break;
      case 'obsidian': // volcanic glass cracking with an electric snap
        noiseBurst(t, 'highpass', 2800, 0.9, 0.34 * v, 0.045 * len);
        noiseBurst(t + 0.008, 'bandpass', 1700 * up, 2.2, 0.2 * v, 0.2 * len);
        tone(t, 'triangle', 1300 * up, 110, 0.09 * v, 0.2 * len);
        break;
      default: // stone: a dry, gritty crunch and a dull thud
        noiseBurst(t, 'bandpass', [240, 520, 1100][k], 1.1, 0.55 * v, [0.42, 0.3, 0.2][k]);
        tone(t, 'sine', [110, 160, 240][k], [55, 80, 120][k], 0.35 * v, [0.34, 0.24, 0.16][k]);
        noiseBurst(t, 'lowpass', 2400, 0.7, 0.12 * v, 0.06 * len);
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
    impact: function (size, material) {
      if (!live()) return;
      rockVoice(ctx.currentTime, size, material, 1, true);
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
    chip: function (material) {
      if (!live()) return;
      var t = ctx.currentTime;
      if (material && material !== 'diamond') {
        // A tough rock of another material: a quiet, short voice of its own.
        rockVoice(t, 'small', material, 0.5, false);
        return;
      }
      // Hard crystalline "tink": clearly not a break.
      tone(t, 'sine', 2600, 2500, 0.16, 0.12);
      tone(t, 'sine', 3900, 3850, 0.07, 0.08);
      noiseBurst(t, 'highpass', 4000, 0.7, 0.12, 0.05);
    },
    // Scavenger tractor beam: a warbling hum rising as it reels the buoy in.
    tractor: function () {
      if (!live()) return;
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
      if (!live()) return;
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
      if (!live()) return;
      var t = ctx.currentTime;
      [0, 0.16].forEach(function (d, i) {
        tone(t + d, 'square', i ? 660 : 880, i ? 660 : 880, 0.05, 0.12);
      });
      setTimeout(function () { speak('Warning. Hunter inbound.'); }, 380);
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
    // The beam burning through something: a short sizzle.
    rayHit: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      noiseBurst(t, 'bandpass', 3200, 1.2, 0.12, 0.08);
    },
    // The Hunter charging a bolt: a quick rising whine.
    hunterCharge: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      tone(t, 'sawtooth', 220, 880, 0.035, 0.34);
      tone(t, 'sine', 440, 1760, 0.05, 0.34);
    },
    // The bolt leaving: a hard, low plasma snap.
    boltFire: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      noiseBurst(t, 'bandpass', 1800, 1.2, 0.3, 0.06);
      tone(t, 'square', 620, 90, 0.11, 0.22);
      tone(t, 'sine', 160, 55, 0.18, 0.25);
    },
    // A bolt stopped by a rock, missile or halo, or fizzling out.
    boltPop: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      noiseBurst(t, 'highpass', 2200, 0.9, 0.22, 0.09);
      tone(t, 'triangle', 900, 300, 0.07, 0.12);
    },
    setAlien: function (on) {
      if (!ctx || !alienGain) return;
      alienGain.gain.setTargetAtTime(on ? 0.07 : 0, ctx.currentTime, 0.08);
    },
    setMuted: function (m) {
      muted = m;
      if (m) stopSpeech();
      if (master) master.gain.setTargetAtTime(m ? 0 : VOLUME, ctx.currentTime, 0.02);
    },
    suspend: function () {
      stopSpeech();
      if (ctx && ctx.state === 'running') ctx.suspend().catch(function () {});
    },
    close: function () {
      stopSpeech();
      rayStop();
      if (ctx) {
        try { ctx.close(); } catch (e) { /* already closed */ }
      }
      ctx = null; master = null; thrustGain = null; alienGain = null; shieldGain = null;
      music = null;
    }
  };
}
