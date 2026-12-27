// Small synth: every sound is built from oscillators and noise in the browser,
// so the game needs no audio files. Nothing plays until the player taps START,
// because browsers block sound before a user gesture.

export function createSound() {
  let ctx = null;
  let master = null;
  let engineGain = null;
  let engineFilter = null;
  let noiseBuf = null;
  let muted = false;

  function makeNoise() {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function start() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    noiseBuf = makeNoise();

    // engine: two detuned saws through a low pass, plus a little noise
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 700;
    engineFilter.Q.value = 1.2;
    engineFilter.connect(engineGain);
    engineGain.connect(master);

    for (const f of [52, 78]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.22;
      o.connect(g);
      g.connect(engineFilter);
      o.start();
    }
    const rumble = ctx.createBufferSource();
    rumble.buffer = noiseBuf;
    rumble.loop = true;
    const rf = ctx.createBiquadFilter();
    rf.type = 'lowpass';
    rf.frequency.value = 240;
    const rg = ctx.createGain();
    rg.gain.value = 0.5;
    rumble.connect(rf);
    rf.connect(rg);
    rg.connect(engineFilter);
    rumble.start();
  }

  function noiseBurst(dur, freq, gain, type = 'bandpass') {
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = 1 + Math.random() * 0.3;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = 0.9;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  function tone(freq, dur, gain, type = 'sine', slideTo = null) {
    if (!ctx) return;
    const o = ctx.createOscillator();
    o.type = type;
    const t = ctx.currentTime;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  return {
    start,
    // throttle 0..1 and speed in m/s drive the engine note
    engine(throttle, speed) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const s = Math.min(1, speed / 420);
      engineGain.gain.setTargetAtTime(0.06 + throttle * 0.12 + s * 0.06, t, 0.2);
      engineFilter.frequency.setTargetAtTime(420 + throttle * 900 + s * 1200, t, 0.2);
    },
    cannon() {
      noiseBurst(0.09, 1500, 0.16);
      tone(180, 0.07, 0.12, 'square', 90);
    },
    missile() {
      noiseBurst(0.5, 600, 0.22, 'lowpass');
      tone(320, 0.35, 0.08, 'sawtooth', 1100);
    },
    explosion(scale = 1) {
      const k = Math.min(1.6, scale);
      noiseBurst(0.55 + k * 0.3, 260, 0.35 * k, 'lowpass');
      tone(70, 0.5 + k * 0.2, 0.25 * k, 'sine', 28);
    },
    enemyShot() {
      noiseBurst(0.12, 900, 0.1);
    },
    hit() {
      noiseBurst(0.2, 420, 0.22, 'lowpass');
      tone(120, 0.2, 0.12, 'square', 60);
    },
    flare() {
      noiseBurst(0.25, 2200, 0.08);
    },
    // flak gun away from the jet: a dry thump
    flak() {
      noiseBurst(0.22, 520, 0.09, 'lowpass');
    },
    // storm thunder: a long low rumble
    thunder() {
      noiseBurst(1.5, 150, 0.26, 'lowpass');
      tone(46, 1.3, 0.14, 'sine', 26);
    },
    warn() {
      tone(880, 0.12, 0.09, 'square');
    },
    // enemy has a firing solution: two sharp beeps
    lock() {
      tone(1180, 0.07, 0.07, 'square');
      setTimeout(() => tone(1180, 0.07, 0.07, 'square'), 120);
    },
    // radio squelch before a short call
    radio() {
      noiseBurst(0.1, 2600, 0.05);
      tone(520, 0.05, 0.04, 'square');
    },
    success() {
      tone(660, 0.14, 0.1, 'triangle');
      setTimeout(() => tone(880, 0.16, 0.1, 'triangle'), 130);
      setTimeout(() => tone(1320, 0.24, 0.09, 'triangle'), 270);
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.9;
      return muted;
    },
    setMuted(value) {
      muted = !!value;
      if (master) master.gain.value = muted ? 0 : 0.9;
      return muted;
    },
    get muted() { return muted; },
  };
}
