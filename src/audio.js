/* VERDIGRIS - audio.
   Every sound is synthesised live with the Web Audio API. There are no asset
   files anywhere in this project: the game stays a single folder of plain
   scripts that run from file:// with nothing to install.

   Ambience is reactive. The drone opens up at night, wind rises in a haze
   storm, and a reactor hum fades in as you approach Copper Mesa Station.  */
window.VG = window.VG || {};
(function (VG) {
  'use strict';

  const A = {
    ctx: null,
    master: null,
    musicBus: null,
    musicVol: null,
    windVol: null,
    sfxBus: null,
    noiseBuf: null,
    ready: false,
    started: false,
    muted: false,
    /* four independent buses: the mixer, the music, the wind, and the effects */
    vol: { master: 0.85, music: 0.75, sfx: 0.45, wind: 0.6 },
    stepPhase: 0,
    stepAccum: 0,
    nextBar: 0,
    bar: 0,
    prog: null,
    theme: null,
    rest: 1,
    phraseBar: 0,
    lastIdx: 4,
    arpOn: false,
    reactorNear: 0,
    night: false,
    haze: false,
    lastStep: 0
  };
  VG.Audio = A;

  /* A minor pentatonic over two octaves: the scale the melody has always
     been drawn from. Index 0 is A3. */
  const PENTA = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];

  /* The harmony under it. The music used to be a drone and one note every
     ten seconds or so - a theme with nothing holding it up. These four
     chords all sit over the same A drone, so the ground never moves; what
     changes is the colour above it. `tones` are the scale indices that
     belong to the chord, which is where the melody lands on a strong beat. */
  const CHORDS = {
    Am: { pad: [220, 261.63, 329.63, 392], bass: 110, tones: [0, 1, 3, 4, 5, 6, 8] },
    F: { pad: [174.61, 220, 261.63, 329.63], bass: 87.31, tones: [0, 1, 3, 5, 6, 8] },
    C: { pad: [196, 261.63, 293.66, 329.63], bass: 130.81, tones: [1, 2, 3, 4, 6, 7, 8] },
    Em: { pad: [196, 246.94, 293.66, 329.63], bass: 82.41, tones: [2, 3, 4, 7, 8] }
  };
  const PROGRESSIONS = [
    ['Am', 'F', 'C', 'Em'],
    ['Am', 'C', 'F', 'Em'],
    ['Am', 'F', 'Am', 'Em'],
    ['Am', 'Em', 'F', 'C']
  ];
  /* the pulse: slow enough to walk to */
  const BEAT = 0.9;
  const BAR = BEAT * 4;
  const BARS_PER_CHORD = 4;
  /* where the notes of a bar fall: [beat, length in beats] */
  const RHYTHMS = [
    [[0, 2], [2, 1], [3, 1]],
    [[0, 1], [1, 1], [2, 2]],
    [[0, 1.5], [1.5, 0.5], [2, 2]],
    [[0, 3], [3, 1]],
    [[1, 1], [2, 1], [3, 1]],
    [[0, 1], [1.5, 0.5], [2, 1], [3, 1]]
  ];

  function readStore(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function writeStore(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }

  /* ---------- lifecycle ---------- */

  A.init = function () {
    if (A.ctx) {
      if (A.ctx.state === 'suspended' && A.ctx.resume) A.ctx.resume();
      return A.ready;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return false;
    try { A.ctx = new Ctor(); } catch (e) { return false; }
    try { build(); } catch (e) { A.ctx = null; return false; }
    A.ready = true;
    A.started = true;
    if (A.ctx.state === 'suspended' && A.ctx.resume) A.ctx.resume();
    return true;
  };

  function build() {
    const c = A.ctx;

    A.master = c.createGain();
    A.master.gain.value = A.muted ? 0 : A.vol.master;
    A.master.connect(c.destination);
    target.master = A.muted ? 0 : A.vol.master;

    /* music runs through two nodes: the bus that the sources feed, and a
       separate volume node the slider owns. Keeping them apart means the
       slider still works while the game is paused on the options panel. */
    A.musicBus = c.createGain();
    A.musicBus.gain.value = 0;
    A.musicVol = c.createGain();
    A.musicVol.gain.value = A.vol.music;
    target.music = A.vol.music;
    /* the walking music goes through one more gain, so a fight can push it
       down without touching the fade-in or the slider */
    A.calmDuck = c.createGain();
    A.calmDuck.gain.value = 1;
    A.musicBus.connect(A.calmDuck);
    A.calmDuck.connect(A.musicVol);
    A.musicVol.connect(A.master);
    /* and the fight has a bus of its own, under the same slider */
    A.fightBus = c.createGain();
    A.fightBus.gain.value = 0;
    A.fightBus.connect(A.musicVol);

    /* the wind is a layer of its own, not part of the music: you can keep the
       music and drop the wind entirely */
    A.windVol = c.createGain();
    A.windVol.gain.value = A.vol.wind;
    target.wind = A.vol.wind;
    A.windVol.connect(A.master);

    A.sfxBus = c.createGain();
    A.sfxBus.gain.value = A.vol.sfx;
    target.sfx = A.vol.sfx;
    A.sfxBus.connect(A.master);

    /* a short feedback delay gives the flats some size */
    A.delay = c.createDelay(1.0);
    A.delay.delayTime.value = 0.46;
    A.fb = c.createGain();
    A.fb.gain.value = 0.34;
    A.damp = c.createBiquadFilter();
    A.damp.type = 'lowpass';
    A.damp.frequency.value = 1800;
    A.delay.connect(A.damp);
    A.damp.connect(A.fb);
    A.fb.connect(A.delay);
    A.delay.connect(A.musicBus);

    /* A room for the music to sit in. The impulse is made here, like every
       other sound in the game: three seconds of noise dying away, darker at
       the end than at the start. Chords and melody are both sent to it,
       which is what stops them sounding like separate beeps. */
    A.rev = null;
    if (c.createConvolver) {
      const rl = Math.floor(c.sampleRate * 3.2);
      const ir = c.createBuffer(2, rl, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < rl; i++) {
          const k = i / rl;
          const n = (Math.random() * 2 - 1) * Math.pow(1 - k, 2.6);
          /* a one-pole lowpass that closes as the tail goes on */
          const a = 0.55 - 0.45 * k;
          lp += (n - lp) * a;
          d[i] = lp;
        }
      }
      A.rev = c.createConvolver();
      A.rev.buffer = ir;
      A.revOut = c.createGain();
      A.revOut.gain.value = 0.5;
      A.rev.connect(A.revOut);
      A.revOut.connect(A.musicBus);
    }

    /* the chords pass through one filter, so the hour can darken all of them */
    A.padFilter = c.createBiquadFilter();
    A.padFilter.type = 'lowpass';
    A.padFilter.frequency.value = 760;
    A.padFilter.Q.value = 0.6;
    A.padFilter.connect(A.musicBus);
    if (A.rev) A.padFilter.connect(A.rev);

    /* shared white-noise buffer. Six seconds so the loop does not read as a
       repeating hiss. */
    const len = Math.floor(c.sampleRate * 6);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    A.noiseBuf = buf;

    buildDrone();
    buildWind();
    buildHum();

    /* fade the music in rather than slamming it on — a single ramp event, so
       nothing stacks up behind it */
    A.musicBus.gain.setValueAtTime(0, c.currentTime);
    A.musicBus.gain.linearRampToValueAtTime(1, c.currentTime + 7);
  }

  function buildDrone() {
    const c = A.ctx;
    A.droneFilter = c.createBiquadFilter();
    A.droneFilter.type = 'lowpass';
    A.droneFilter.frequency.value = 230;
    A.droneFilter.Q.value = 2.5;
    A.droneFilter.connect(A.musicBus);

    const mk = (type, freq, detune, gain) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      const g = c.createGain();
      g.gain.value = gain;
      o.connect(g);
      g.connect(A.droneFilter);
      o.start();
      return o;
    };
    mk('triangle', 55, 0, 0.13);
    mk('triangle', 82.41, 6, 0.085);
    mk('sine', 110, -4, 0.05);

    /* slow sweep across the drone filter */
    const lfo = c.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.045;
    const lg = c.createGain();
    lg.gain.value = 120;
    lfo.connect(lg);
    lg.connect(A.droneFilter.frequency);
    lfo.start();

    /* a second, slower swell on the drone level */
    const amp = c.createOscillator();
    amp.type = 'sine';
    amp.frequency.value = 0.027;
    const ag = c.createGain();
    ag.gain.value = 0.035;
    amp.connect(ag);
    ag.connect(A.droneFilter.detune);
    amp.start();
  }

  function buildWind() {
    const c = A.ctx;
    const src = c.createBufferSource();
    src.buffer = A.noiseBuf;
    src.loop = true;
    A.windBand = c.createBiquadFilter();
    A.windBand.type = 'bandpass';
    A.windBand.frequency.value = 480;
    A.windBand.Q.value = 0.7;
    /* a lowpass after the band takes the edge off, so it reads as moving air
       instead of television static */
    A.windSoft = c.createBiquadFilter();
    A.windSoft.type = 'lowpass';
    A.windSoft.frequency.value = 1250;
    A.windGain = c.createGain();
    A.windGain.gain.value = 0.022;
    src.connect(A.windBand);
    A.windBand.connect(A.windSoft);
    A.windSoft.connect(A.windGain);
    A.windGain.connect(A.windVol);
    src.start();

    /* the band drifts, the level breathes, and a slow gust rides on top of it */
    const lfo = c.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.083;
    const lg = c.createGain();
    lg.gain.value = 240;
    lfo.connect(lg);
    lg.connect(A.windBand.frequency);
    lfo.start();

    const alfo = c.createOscillator();
    alfo.type = 'sine';
    alfo.frequency.value = 0.043;
    const ag = c.createGain();
    ag.gain.value = 0.009;
    alfo.connect(ag);
    ag.connect(A.windGain.gain);
    alfo.start();

    const gust = c.createOscillator();
    gust.type = 'sine';
    gust.frequency.value = 0.0135;
    const gg = c.createGain();
    gg.gain.value = 0.007;
    gust.connect(gg);
    gg.connect(A.windGain.gain);
    gust.start();
  }

  function buildHum() {
    const c = A.ctx;
    A.humGain = c.createGain();
    A.humGain.gain.value = 0;
    A.humGain.connect(A.musicBus);
    const mk = (f, g) => {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const gg = c.createGain();
      gg.gain.value = g;
      o.connect(gg);
      gg.connect(A.humGain);
      o.start();
    };
    mk(120, 0.5);
    mk(180, 0.22);
    mk(60, 0.35);
  }

  /* ---------- primitives ---------- */

  function now() { return A.ctx.currentTime; }

  function noiseSource() {
    const s = A.ctx.createBufferSource();
    s.buffer = A.noiseBuf;
    s.loop = true;
    s.playbackRate.value = 0.8 + Math.random() * 0.5;
    return s;
  }

  /* one-shot oscillator with an envelope */
  function tone(opts) {
    if (!A.ready) return;
    const c = A.ctx;
    const t = (opts.at != null) ? opts.at : now() + (opts.when || 0);
    const o = c.createOscillator();
    o.type = opts.type || 'sine';
    o.frequency.setValueAtTime(opts.freq, t);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t + (opts.dur || 0.3));
    if (opts.detune) o.detune.value = opts.detune;
    const g = c.createGain();
    const peak = opts.gain == null ? 0.1 : opts.gain;
    const atk = opts.attack == null ? 0.008 : opts.attack;
    const dur = opts.dur || 0.3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let tail = o;
    if (opts.filter) {
      const f = c.createBiquadFilter();
      f.type = opts.filter;
      f.frequency.value = opts.cutoff || 1200;
      o.connect(f);
      tail = f;
    }
    tail.connect(g);
    let out = g;
    if (opts.pan && c.createStereoPanner) {
      const pn = c.createStereoPanner();
      pn.pan.value = opts.pan;
      g.connect(pn);
      out = pn;
    }
    out.connect(opts.bus || A.sfxBus);
    if (opts.send) out.connect(A.delay);
    if (opts.room && A.rev) out.connect(A.rev);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /* one-shot filtered noise */
  function noise(opts) {
    if (!A.ready) return;
    const c = A.ctx;
    const t = (opts.at != null) ? opts.at : now() + (opts.when || 0);
    const s = noiseSource();
    const f = c.createBiquadFilter();
    f.type = opts.filter || 'bandpass';
    f.Q.value = opts.q == null ? 1 : opts.q;
    f.frequency.setValueAtTime(opts.freq || 1000, t);
    if (opts.to) f.frequency.exponentialRampToValueAtTime(Math.max(60, opts.to), t + (opts.dur || 0.2));
    const g = c.createGain();
    const peak = opts.gain == null ? 0.08 : opts.gain;
    const dur = opts.dur || 0.15;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + (opts.attack || 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(opts.bus || A.sfxBus);
    if (opts.send) g.connect(A.delay);
    s.start(t);
    s.stop(t + dur + 0.05);
  }

  /* ---------- sound effects ---------- */

  A.step = function () {
    A.stepPhase = (A.stepPhase + 1) % 2;
    noise({ filter: 'bandpass', freq: A.stepPhase ? 780 : 940, q: 1.4, gain: 0.045, dur: 0.075 });
    if (A.stepPhase === 0) tone({ type: 'sine', freq: 96, to: 62, gain: 0.028, dur: 0.07 });
  };

  A.open = function () {
    noise({ filter: 'lowpass', freq: 1900, to: 320, gain: 0.1, dur: 0.34 });
    tone({ type: 'sine', freq: 150, to: 88, gain: 0.05, dur: 0.14, when: 0.02 });
  };

  A.clue = function () {
    noise({ filter: 'highpass', freq: 2100, gain: 0.055, dur: 0.13 });
    noise({ filter: 'highpass', freq: 2700, gain: 0.04, dur: 0.1, when: 0.09 });
    tone({ type: 'triangle', freq: 1174, gain: 0.028, dur: 0.16, when: 0.02 });
  };

  A.deduct = function () {
    tone({ type: 'triangle', freq: 523.25, gain: 0.075, dur: 0.42, send: true });
    tone({ type: 'triangle', freq: 783.99, gain: 0.065, dur: 0.5, when: 0.11, send: true });
    tone({ type: 'sine', freq: 2093, gain: 0.022, dur: 0.3, when: 0.12 });
  };

  A.close = function () {
    tone({ type: 'sine', freq: 110, gain: 0.09, dur: 1.5, attack: 0.18, send: true });
    tone({ type: 'triangle', freq: 440, gain: 0.07, dur: 0.6, send: true });
    tone({ type: 'triangle', freq: 587.33, gain: 0.06, dur: 0.6, when: 0.16, send: true });
    tone({ type: 'triangle', freq: 349.23, gain: 0.065, dur: 1.0, when: 0.34, send: true });
  };

  A.deny = function () {
    tone({ type: 'square', freq: 92, gain: 0.045, dur: 0.17, filter: 'lowpass', cutoff: 420 });
    tone({ type: 'square', freq: 97, gain: 0.035, dur: 0.17, filter: 'lowpass', cutoff: 420 });
  };

  A.click = function () {
    noise({ filter: 'highpass', freq: 2600, gain: 0.028, dur: 0.035 });
  };

  A.shot = function () {
    noise({ filter: 'lowpass', freq: 4200, to: 240, gain: 0.2, dur: 0.13 });
    tone({ type: 'sine', freq: 170, to: 52, gain: 0.15, dur: 0.13 });
  };

  A.hit = function () {
    noise({ filter: 'bandpass', freq: 480, q: 1.1, gain: 0.1, dur: 0.09 });
    tone({ type: 'sine', freq: 120, to: 70, gain: 0.06, dur: 0.1 });
  };

  A.hurt = function () {
    tone({ type: 'sine', freq: 190, to: 64, gain: 0.15, dur: 0.26 });
    noise({ filter: 'lowpass', freq: 900, to: 220, gain: 0.09, dur: 0.2 });
  };

  A.pickup = function () {
    tone({ type: 'sine', freq: 1318.5, gain: 0.045, dur: 0.18 });
    tone({ type: 'sine', freq: 1975.5, gain: 0.028, dur: 0.14, when: 0.02 });
  };

  A.surprise = function () {
    const seq = [880, 1108.73, 1318.51, 1760];
    for (let i = 0; i < seq.length; i++) {
      tone({ type: 'triangle', freq: seq[i], gain: 0.075, dur: 0.42, when: i * 0.1, send: true });
    }
  };

  A.alert = function () {
    tone({ type: 'square', freq: 523, gain: 0.05, dur: 0.4, filter: 'bandpass', cutoff: 1200 });
    tone({ type: 'square', freq: 761, gain: 0.035, dur: 0.35, filter: 'bandpass', cutoff: 1400 });
    tone({ type: 'square', freq: 1093, gain: 0.025, dur: 0.3, filter: 'bandpass', cutoff: 1600 });
  };

  /* The radio. Three things a player should be able to tell apart without
     looking up: somebody wants you (two notes rising), something is coming
     (three low notes), and the band is only talking (a breath of static). */
  A.radio = function (kind) {
    noise({ filter: 'bandpass', freq: 1700, q: 0.8, gain: kind === 'chatter' ? 0.03 : 0.085, dur: kind === 'chatter' ? 0.1 : 0.16 });
    if (kind === 'chatter') return;
    if (kind === 'call') {
      tone({ type: 'triangle', freq: 659.25, gain: 0.1, dur: 0.22, when: 0.14 });
      tone({ type: 'triangle', freq: 987.77, gain: 0.1, dur: 0.4, when: 0.32, send: true });
    } else {
      for (let i = 0; i < 3; i++) tone({ type: 'square', freq: i === 2 ? 311.13 : 392, gain: 0.07, dur: i === 2 ? 0.42 : 0.16, when: 0.14 + i * 0.2, filter: 'lowpass', cutoff: 1500 });
    }
    noise({ filter: 'bandpass', freq: 1700, q: 0.8, gain: 0.05, dur: 0.08, when: 0.78 });
  };

  /* A line has landed in the log that is worth a glance. Quiet, and never
     more than one every two seconds, so a busy minute is not a slot machine. */
  let lastNotice = -9;
  A.notice = function (bad) {
    if (!A.ready || now() - lastNotice < 2) return;
    lastNotice = now();
    tone({ type: 'sine', freq: bad ? 440 : 784, to: bad ? 330 : 0, gain: 0.05, dur: 0.18 });
  };

  A.levelUp = function () {
    tone({ type: 'triangle', freq: 261.63, gain: 0.06, dur: 1.2, send: true });
    tone({ type: 'triangle', freq: 329.63, gain: 0.055, dur: 1.2, when: 0.08, send: true });
    tone({ type: 'triangle', freq: 392, gain: 0.05, dur: 1.4, when: 0.16, send: true });
  };

  /* ---------- the music ---------- */
  /* Four layers over the drone, all on one slow pulse:
       the chord    - a soft pad that changes every four bars
       the bass     - the root of the chord, once, under the change
       the melody   - phrases of a few notes with a rest between them, in
                      the same voice the single notes used to have
       the arpeggio - the chord picked out quietly, some of the time
     Everything is scheduled a little ahead on the audio clock, so the
     timing does not depend on the frame rate. */

  const rnd = (n) => Math.floor(Math.random() * n);
  const pick = (arr) => arr[rnd(arr.length)];

  /* a held chord: two detuned saws a note, slow in and slow out */
  function pad(freqs, at, dur) {
    const c = A.ctx;
    const env = c.createGain();
    const peak = 0.024;
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(peak, at + 3.2);
    env.gain.setValueAtTime(peak, at + dur - 3.6);
    env.gain.linearRampToValueAtTime(0.0001, at + dur);
    env.connect(A.padFilter);
    for (let i = 0; i < freqs.length; i++) {
      for (let k = 0; k < 2; k++) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = freqs[i];
        o.detune.value = (k ? 7 : -7) + (i - 1.5) * 1.5;
        o.connect(env);
        o.start(at);
        o.stop(at + dur + 0.1);
      }
    }
  }

  /* one note of the tune: the triangle and its quiet octave, as before */
  function voice(f, at, len, gain, pan) {
    tone({ type: 'triangle', freq: f, gain: gain, dur: len, attack: 0.05, bus: A.musicBus, send: true, room: true, at: at, pan: pan });
    tone({ type: 'sine', freq: f * 2, gain: gain * 0.28, dur: len * 0.7, attack: 0.06, bus: A.musicBus, room: true, at: at, pan: pan });
  }

  /* the nearest scale index to `idx` that belongs to the chord */
  function toChordTone(idx, chord) {
    let best = chord.tones[0], bd = 99;
    for (const t of chord.tones) {
      const d = Math.abs(t - idx);
      if (d < bd || (d === bd && Math.random() < 0.5)) { bd = d; best = t; }
    }
    return best;
  }

  /* The theme: four steps that come back, so the tune is a tune and not a
     run of unrelated notes. It is made once a session and played from
     wherever the chord puts it. */
  function makeTheme() {
    const shapes = [[0, 1, -1, -2], [0, -1, 1, 2], [0, 2, 1, -1], [0, 1, 2, -1], [0, -2, -1, 1]];
    return pick(shapes);
  }

  function melodyBar(chord, at, night) {
    const rhythm = pick(RHYTHMS);
    const first = A.phraseBar === 0;
    const last = A.phraseBar >= 1;
    let idx = A.lastIdx;
    if (first) idx = toChordTone(night ? 3 : 4 + rnd(2), chord);
    for (let i = 0; i < rhythm.length; i++) {
      const beat = rhythm[i][0], len = rhythm[i][1];
      if (first && i < A.theme.length) {
        /* the theme, stated from a chord tone */
        idx = (i === 0) ? idx : idx + (A.theme[i] - A.theme[i - 1]);
      } else {
        idx += pick([-1, -1, 1, 1, -2, 2, 0]);
      }
      idx = Math.max(0, Math.min(PENTA.length - 1, idx));
      /* strong beats and the end of a phrase land on the chord */
      const closing = last && i === rhythm.length - 1;
      if (beat === 0 || beat === 2 || closing) idx = toChordTone(idx, chord);
      const hold = closing ? len * BEAT + 2.2 : len * BEAT + 0.9;
      const t = at + beat * BEAT;
      voice(PENTA[idx], t, hold, closing ? 0.07 : 0.062, 0.12);
      /* the long notes carry a second voice underneath: the next chord
         tone down, so the line is two notes wide where it matters */
      if (len >= 2 || closing) {
        const below = chord.tones.filter((x) => x < idx);
        if (below.length) voice(PENTA[below[below.length - 1]], t + 0.03, hold, 0.032, -0.2);
      }
    }
    A.lastIdx = idx;
  }

  /* the chord picked out, one note a half-beat, an octave up and far back */
  function arpBar(chord, at) {
    const notes = chord.pad;
    const order = pick([[0, 1, 2, 3, 2, 1, 2, 3], [0, 2, 1, 3, 2, 3, 1, 2], [3, 2, 1, 0, 1, 2, 3, 2]]);
    for (let i = 0; i < 8; i++) {
      const f = notes[order[i]] * 2;
      tone({ type: 'sine', freq: f, gain: 0.021, dur: 0.75, attack: 0.012, bus: A.musicBus, send: true, room: true,
        at: at + i * BEAT * 0.5, pan: (i % 2 ? 0.45 : -0.45) });
    }
  }

  function scheduleBar(at) {
    const night = A.night;
    const inChord = A.bar % BARS_PER_CHORD;
    const slot = Math.floor(A.bar / BARS_PER_CHORD) % 4;
    if (inChord === 0) {
      if (slot === 0 || !A.prog) A.prog = pick(PROGRESSIONS);
      const ch = CHORDS[A.prog[slot]];
      /* the chord overlaps the next one, so the change is a crossfade */
      pad(ch.pad, at, BAR * BARS_PER_CHORD + 3.4);
      tone({ type: 'sine', freq: ch.bass, gain: 0.085, dur: BAR * 2.4, attack: 0.5, bus: A.musicBus, at: at });
      tone({ type: 'triangle', freq: ch.bass * 2, gain: 0.02, dur: BAR * 1.6, attack: 0.6, bus: A.musicBus, room: true, at: at });
      A.arpOn = Math.random() < (night ? 0.25 : 0.5);
    }
    const chord = CHORDS[A.prog[slot]];
    if (!A.theme) A.theme = makeTheme();

    /* the melody plays a two-bar phrase, then leaves room */
    let sang = false;
    if (A.rest > 0) {
      A.rest--;
    } else {
      sang = true;
      melodyBar(chord, at, night);
      A.phraseBar++;
      if (A.phraseBar >= 2) {
        A.phraseBar = 0;
        A.rest = (night ? 2 : 1) + rnd(2);
      }
    }
    /* the arpeggio fills the bars the melody leaves empty */
    if (A.arpOn && !sang && inChord >= 1) arpBar(chord, at);
    A.bar++;
  }

  /* Schedule every bar that starts before `until` (audio-clock seconds). */
  A.musicAhead = function (until) {
    if (!A.ready) return;
    const t = A.ctx.currentTime;
    /* first call, or the tab was away long enough that the pulse is stale */
    if (!A.nextBar || A.nextBar < t - 0.25) A.nextBar = t + (A.bar ? 0.2 : 2.5);
    let guard = 0;
    while (A.nextBar < until && guard++ < 64) {
      scheduleBar(A.nextBar);
      A.nextBar += BAR;
    }
  };

  /* ================= the fight ================= */
  /* The flats had one piece of music and it did not care what was happening
     to you. A thing could be running at you with its arm up and the score
     went on being a quiet walk.

     This is a second piece, at 150 to the minute, and it is built in layers
     that come in as the trouble does:

       1  something is looking at you    kick, ticking hats, a low pedal
       2  something is coming            full kit, a moving bass, stabs, and
                                         the tune - on a brass voice
       3  you are losing, or it is big   a second horn a third under the
                                         first, sixteenth hats, a crash

     The tune is not a new tune. It is this survey's own walking theme - the
     four steps the quiet music keeps coming back to - played five times
     faster, in the full minor scale, over chords that move. A player who
     has been walking to it for an hour hears it turn round and fight. */
  const F_STEP = 0.1;             /* a sixteenth at 150 */
  const F_BAR = 1.6;
  const MINOR = [0, 2, 3, 5, 7, 8, 10];
  const F_CHORDS = {
    Am: { root: 110, tones: [0, 2, 4], stab: [220, 261.63, 329.63] },
    F: { root: 87.31, tones: [5, 0, 2], stab: [174.61, 220, 261.63] },
    C: { root: 130.81, tones: [2, 4, 6], stab: [196, 261.63, 329.63] },
    G: { root: 98, tones: [6, 1, 3], stab: [196, 246.94, 293.66] },
    Dm: { root: 73.42, tones: [3, 5, 0], stab: [220, 293.66, 349.23] },
    /* the one chord with a note from outside: the G is raised, which is
       what makes the last two bars lean back toward the start */
    E: { root: 82.41, tones: [4, 6, 1], stab: [207.65, 246.94, 329.63], sharp: 6 }
  };
  const F_PROG = ['Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'E'];
  /* how far up each two-bar phrase starts: the second half climbs */
  const F_LIFT = [0, 0, 1, 1, 0, 0, 2, 2];
  /* a two-bar phrase: [sixteenth it starts on, how many it lasts, what it is].
     A number is a step of the theme; 'c' holds the chord; 't' is the top. */
  const F_CALL = [[0, 3, 0], [3, 3, 1], [6, 2, 2], [8, 6, 3], [16, 2, 3], [18, 2, 2], [20, 2, 1], [22, 2, 2], [24, 8, 'c']];
  const F_ANSWER = [[0, 3, 0], [3, 3, 1], [6, 2, 2], [8, 4, 3], [12, 4, 2], [16, 6, 't'], [22, 2, 'u'], [24, 8, 'c']];
  /* the horn's range: E4 to A5 concert, which a trumpet can actually play */
  const F_LOW = -3, F_HIGH = 7;
  const THEME_SHAPES = [[0, 1, -1, -2], [0, -1, 1, 2], [0, 2, 1, -1], [0, 1, 2, -1], [0, -2, -1, 1]];

  /* A survey keeps its tune: the theme comes from the world's seed, so the
     music you walked to yesterday is the music you walk to today. */
  A.setTheme = function (seed) {
    A.theme = THEME_SHAPES[(((seed | 0) % THEME_SHAPES.length) + THEME_SHAPES.length) % THEME_SHAPES.length];
    return A.theme;
  };

  function nearTone(ch, d) {
    let best = ch.tones[0], bd = 99;
    for (let o = -1; o <= 1; o++) {
      for (const t of ch.tones) {
        const c = t + 7 * o;
        if (c < F_LOW || c > F_HIGH) continue;
        const dist = Math.abs(c - d);
        if (dist < bd || (dist === bd && c < best)) { bd = dist; best = c; }
      }
    }
    return best;
  }
  function degMidi(d, sharp) {
    const o = Math.floor(d / 7), i = ((d % 7) + 7) % 7;
    return 69 + MINOR[i] + (sharp ? 1 : 0) + 12 * o;
  }
  function midiFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  /* The whole sixteen bars, as notes. Pure: the same theme always gives the
     same tune, which is what lets it be printed for somebody to play. */
  A.fightTune = function (theme) {
    theme = theme || A.theme || THEME_SHAPES[0];
    const out = [];
    for (let k = 0; k < 8; k++) {
      const name = F_PROG[k], ch = F_CHORDS[name];
      const shape = (k % 2) ? F_ANSWER : F_CALL;
      const start = nearTone(ch, 4 + F_LIFT[k]);
      let cur = start;
      for (const n of shape) {
        const what = n[2];
        let d;
        if (typeof what === 'number') d = start + (theme[what] - theme[0]);
        else if (what === 'c') d = nearTone(ch, cur);
        else if (what === 't') d = nearTone(ch, F_HIGH);
        else d = nearTone(ch, F_HIGH) - 1;
        d = Math.max(F_LOW, Math.min(F_HIGH, d));
        /* the strong places land on the chord */
        if (n[0] === 0 || n[0] === 8 || n[0] === 24) d = nearTone(ch, d);
        cur = d;
        const sharp = ch.sharp !== undefined && (((d % 7) + 7) % 7) === ch.sharp;
        out.push({ phrase: k, step: n[0], len: n[1], deg: d, midi: degMidi(d, sharp), chord: name });
      }
    }
    return out;
  };

  /* The tune written out, at concert pitch and for a B-flat trumpet (a tone
     higher). A dash is a held note; a bar line is a bar line. */
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  function midiName(m) { return NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); }
  A.fightTuneText = function (theme) {
    const tune = A.fightTune(theme);
    const lines = { concert: [], trumpet: [] };
    for (let k = 0; k < 8; k++) {
      const notes = tune.filter((n) => n.phrase === k);
      for (const key of ['concert', 'trumpet']) {
        const up = key === 'trumpet' ? 2 : 0;
        const bar = (lo, hi) => notes.filter((n) => n.step >= lo && n.step < hi)
          .map((n) => midiName(n.midi + up) + (n.len >= 6 ? '—' : '')).join(' ');
        lines[key].push(F_PROG[k] + ':  ' + bar(0, 16) + '  |  ' + bar(16, 32));
      }
    }
    return lines;
  };

  /* the horn: a saw and a square through a filter that opens fast and
     settles, which is the blat at the front of a brass note; the long ones
     get a vibrato that arrives late, the way a player adds it */
  function horn(freq, at, dur, gain, bus) {
    const c = A.ctx;
    const f = c.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(520, at);
    f.frequency.linearRampToValueAtTime(3000, at + 0.035);
    f.frequency.linearRampToValueAtTime(1750, at + 0.15);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.018);
    g.gain.setValueAtTime(gain * 0.86, at + Math.max(0.03, dur - 0.05));
    g.gain.linearRampToValueAtTime(0.0001, at + dur);
    const oscs = [['sawtooth', 1], ['square', 0.32]].map((d) => {
      const o = c.createOscillator();
      o.type = d[0]; o.frequency.value = freq;
      const og = c.createGain(); og.gain.value = d[1];
      o.connect(og); og.connect(f);
      o.start(at); o.stop(at + dur + 0.05);
      return o;
    });
    if (dur > 0.36) {
      const lfo = c.createOscillator(), depth = c.createGain();
      lfo.frequency.value = 5.6;
      depth.gain.setValueAtTime(0, at + 0.16);
      depth.gain.linearRampToValueAtTime(freq * 0.007, at + 0.34);
      lfo.connect(depth);
      for (const o of oscs) depth.connect(o.frequency);
      lfo.start(at); lfo.stop(at + dur + 0.05);
    }
    f.connect(g);
    g.connect(bus || A.fightBus);
    if (A.rev) { const w = c.createGain(); w.gain.value = 0.22; g.connect(w); w.connect(A.rev); }
  }

  const kick = (at, g) => tone({ type: 'sine', freq: 150, to: 42, gain: g || 0.3, dur: 0.15, bus: A.fightBus, at: at });
  const snare = (at) => {
    noise({ filter: 'bandpass', freq: 1900, q: 0.7, gain: 0.15, dur: 0.13, bus: A.fightBus, at: at });
    tone({ type: 'triangle', freq: 205, to: 140, gain: 0.08, dur: 0.08, bus: A.fightBus, at: at });
  };
  const hat = (at, g) => noise({ filter: 'highpass', freq: 7200, gain: g || 0.03, dur: 0.035, bus: A.fightBus, at: at });
  const bassNote = (f, at, g, cut) => tone({ type: 'square', freq: f, gain: g, dur: 0.18, attack: 0.006, filter: 'lowpass', cutoff: cut || 420, bus: A.fightBus, at: at });

  function scheduleFightBar(at, level) {
    const k = Math.floor(A.fBar / 2) % 8, half = A.fBar % 2;
    const ch = F_CHORDS[F_PROG[k]];
    const S = (n) => at + n * F_STEP;
    if (level <= 1) {
      /* something is looking at you: a pulse and nothing else */
      kick(S(0), 0.22); kick(S(8), 0.18);
      for (let i = 0; i < 16; i += 2) hat(S(i), i % 4 ? 0.014 : 0.022);
      for (let i = 0; i < 16; i += 2) bassNote(110, S(i), 0.05, 300);
      return;
    }
    /* the kit */
    kick(S(0)); kick(S(6), 0.22); kick(S(8)); kick(S(11), 0.2);
    snare(S(4)); snare(S(12));
    if (half === 1) { snare(S(14)); snare(S(15)); }          /* the turn into the next phrase */
    const hats = level >= 3 ? 1 : 2;
    for (let i = 0; i < 16; i += hats) hat(S(i), i % 4 === 2 ? 0.04 : 0.026);
    if (level >= 3 && half === 0 && A.fBar % 4 === 0) noise({ filter: 'highpass', freq: 4200, gain: 0.05, dur: 0.8, bus: A.fightBus, at: S(0) });
    /* the bass: root and octave, eight to the bar, with a push into the next */
    for (let i = 0; i < 16; i += 2) bassNote(ch.root * ((i % 8 === 6) ? 2 : 1), S(i), 0.085);
    /* the stabs, on the backs of two and four */
    for (const st of [6, 14]) for (const f of ch.stab) {
      tone({ type: 'sawtooth', freq: f, gain: 0.02, dur: 0.14, attack: 0.005, filter: 'lowpass', cutoff: 1900, bus: A.fightBus, at: S(st) });
    }
    /* the tune */
    if (!A.fTune) A.fTune = A.fightTune(A.theme);
    for (const n of A.fTune) {
      if (n.phrase !== k) continue;
      if (n.step < half * 16 || n.step >= half * 16 + 16) continue;
      const t = S(n.step - half * 16), dur = n.len * F_STEP * 0.94;
      horn(midiFreq(n.midi), t, dur, 0.075);
      if (level >= 3) {
        /* the second horn, a third under the first, on the chord where it can be */
        const low = Math.max(F_LOW, n.deg - 2);
        const sharp = ch.sharp !== undefined && (((low % 7) + 7) % 7) === ch.sharp;
        horn(midiFreq(degMidi(low, sharp)), t + 0.012, dur, 0.042);
      }
    }
  }

  A.fightAhead = function (until) {
    if (!A.ready || !A.fLevel) { A.fNext = 0; return; }
    const t = A.ctx.currentTime;
    if (!A.fNext || A.fNext < t - 0.2) {
      /* a fight starts from the top of the tune, behind a breath of noise */
      A.fNext = t + 0.1; A.fBar = 0; A.fTune = null;
      noise({ filter: 'bandpass', freq: 600, to: 4000, q: 0.8, gain: 0.05, dur: 0.12, bus: A.fightBus, at: t });
    }
    let guard = 0;
    while (A.fNext < until && guard++ < 8) {
      scheduleFightBar(A.fNext, A.fLevel);
      A.fNext += F_BAR; A.fBar++;
    }
  };

  /* it is over and you are the one standing: four notes up the chord */
  A.fightWon = function () {
    if (!A.ready) return;
    const t = A.ctx.currentTime + 0.12, bus = A.musicVol;
    const up = [69, 72, 76, 81];
    up.forEach((m, i) => horn(midiFreq(m), t + i * 0.13, i === 3 ? 0.9 : 0.12, 0.07, bus));
    horn(midiFreq(76), t + 0.39, 0.9, 0.04, bus);
    horn(midiFreq(72), t + 0.39, 0.9, 0.032, bus);
  };

  /* How bad it is, 0 to 3, with a little memory: the music comes in at once
     and leaves slowly, so one step out of range does not stop the band. */
  A.fightStep = function (dt, want, killed) {
    want = want | 0;
    const was = A.fLevel || 0;
    if (want >= was) { A.fLevel = want; A.fHold = 2.6; }
    else { A.fHold = (A.fHold || 0) - dt; if (A.fHold <= 0) { A.fLevel = want; A.fHold = 1.2; } }
    if (!was && A.fLevel) A.fKills = killed || 0;
    if (was >= 2 && !A.fLevel && (killed || 0) > (A.fKills || 0)) A.fightWon();
    return A.fLevel;
  };

  /* ---------- per-frame update ---------- */

  /* Ambience parameters are written straight to the node and eased toward their
     target. Scheduling a ramp on every frame piles up automation events and
     leaves the param reporting a stale value, which is what made the mixer
     unreliable before. */
  function easeParam(param, goal, k) {
    if (!param) return;
    param.value += (goal - param.value) * k;
  }

  A.update = function (dt, info) {
    if (!A.ready) return;
    const c = A.ctx;
    const t = c.currentTime;

    info = info || {};
    A.night = !!info.night;
    A.haze = !!info.haze;

    /* the ambience reacts to the hour and the weather */
    const k = Math.min(1, dt / 0.7);
    const targetCut = A.night ? 165 : (A.haze ? 300 : 235);
    easeParam(A.droneFilter.frequency, targetCut, k);
    easeParam(A.windGain.gain, (A.haze ? 0.038 : 0.022), k);
    easeParam(A.windBand.Q, (A.haze ? 0.5 : 0.7), k);

    /* reactor hum rises as you approach the yard */
    const near = Math.max(0, Math.min(1, info.reactorNear || 0));
    A.reactorNear = near;
    easeParam(A.humGain.gain, near * 0.09, Math.min(1, dt / 0.5));

    /* footfalls */
    if (info.moved > 0) {
      A.stepAccum += info.moved;
      const stride = info.sprinting ? 34 : 26;
      if (A.stepAccum >= stride) {
        A.stepAccum = 0;
        if (t - A.lastStep > 0.12) {
          A.lastStep = t;
          A.step();
        }
      }
    } else {
      A.stepAccum = Math.min(A.stepAccum, 18);
    }

    /* the chords close down after dark and open in a haze */
    if (A.padFilter) easeParam(A.padFilter.frequency, A.night ? 520 : (A.haze ? 900 : 760), k);

    /* the music, kept half a second ahead of the audio clock */
    A.musicAhead(t + 0.6);

    /* the fight: a bar at a time, so it answers within a bar */
    const lvl = A.fightStep(dt, info.fight, info.killed);
    if (A.fightBus) {
      easeParam(A.fightBus.gain, lvl ? 1 : 0, Math.min(1, dt / (lvl ? 0.08 : 0.5)));
      easeParam(A.calmDuck.gain, lvl >= 2 ? 0.1 : (lvl === 1 ? 0.5 : 1), Math.min(1, dt / 0.6));
    }
    A.fightAhead(t + 0.25);
  };

  /* ---------- settings ---------- */

  /* Where each bus is heading.
     The mixer writes straight to the nodes. Scheduled ramps were tried first
     and left a bus stranded at a stale level when a slider was dragged, and a
     node that still has automation queued reports a stale .value — which is
     the one thing a mixer must never do. The write is eased over a few short
     steps by a timer that keeps running while the game is paused, so it lands
     softly and never clicks. */
  const target = { master: 0.85, music: 0.75, sfx: 0.45, wind: 0.6 };
  let easeTimer = null;

  function easeStep() {
    let moving = false;
    const step = (key, node) => {
      if (!node) return;
      const cur = node.gain.value;
      const d = target[key] - cur;
      if (Math.abs(d) < 0.003) {
        if (cur !== target[key]) node.gain.value = target[key];
        return;
      }
      moving = true;
      node.gain.value = cur + d * 0.35;
    };
    step('master', A.master);
    step('music', A.musicVol);
    step('wind', A.windVol);
    step('sfx', A.sfxBus);
    if (!moving && easeTimer) { clearInterval(easeTimer); easeTimer = null; }
  }

  /* push the current volume values onto the live graph */
  A.apply = function () {
    if (!A.ctx || !A.ready) return;
    target.master = A.muted ? 0 : A.vol.master;
    target.music = A.vol.music;
    target.wind = A.vol.wind;
    target.sfx = A.vol.sfx;
    if (!easeTimer) easeTimer = setInterval(easeStep, 25);
    easeStep();
  };

  A.setMuted = function (m) {
    A.muted = !!m;
    writeStore('verdigris.audio.muted', A.muted ? '1' : '0');
    A.apply();
    return A.muted;
  };

  A.toggleMute = function () { return A.setMuted(!A.muted); };

  function clampVol(v) { return Math.max(0, Math.min(1, v)); }

  function setVol(which, v) {
    A.vol[which] = clampVol(v);
    writeStore('verdigris.audio.' + which, String(A.vol[which]));
    A.apply();
    return A.vol[which];
  }

  A.setMaster = function (v) { return setVol('master', v); };
  A.setMusic = function (v) { return setVol('music', v); };
  A.setSfx = function (v) { return setVol('sfx', v); };
  A.setWind = function (v) { return setVol('wind', v); };

  /* legacy alias: the old single slider was the mixer */
  A.setVolume = function (v) { return A.setMaster(v); };

  A.loadSettings = function () {
    const m = readStore('verdigris.audio.muted');
    if (m === '1') A.muted = true;
    /* the old build stored one combined volume under a different key */
    const legacy = readStore('verdigris.audio.volume');
    for (const k of ['master', 'music', 'sfx', 'wind']) {
      const raw = readStore('verdigris.audio.' + k);
      if (raw !== null && !isNaN(parseFloat(raw))) A.vol[k] = clampVol(parseFloat(raw));
    }
    if (legacy !== null && !isNaN(parseFloat(legacy))) {
      A.vol.master = clampVol(parseFloat(legacy));
      A.vol.music = A.vol.master;
      A.vol.sfx = A.vol.master;
    }
  };

  A.status = function () {
    return {
      ready: A.ready,
      state: A.ctx ? A.ctx.state : 'none',
      muted: A.muted,
      master: A.vol.master,
      music: A.vol.music,
      sfx: A.vol.sfx,
      wind: A.vol.wind
    };
  };
})(window.VG);
