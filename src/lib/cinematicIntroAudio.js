// Original procedural Web Audio API sound design for the cinematic portfolio intro.
// Zero external files, zero copyright risk, sample-accurate synchronization,
// and strict browser autoplay compliance (never delays or breaks visuals).

const CUE_TIMES = {
  tension: 0.0,
  lightning: 0.48,
  flicker: 0.59,
  glitchStart: 0.57,
  resolve: 1.48,
};

function createNoiseBuffer(ctx, durationSeconds) {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

// Stereo pink/brown-weighted noise buffer for realistic rolling atmospheric thunder
function createThunderNoiseBuffer(ctx, durationSeconds) {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let last = 0;
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Blend Paul Kellet pink approximation with gentle brownian roll for weight + definition
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      const pink = b0 + b1 + b2 + white * 0.08;
      last = (last + 0.028 * white) / 1.028;
      data[i] = Math.max(-1, Math.min(1, pink * 0.65 + last * 1.9));
    }
  }
  return buffer;
}

function createSoftClipCurve(amount = 2.4) {
  const samples = 512;
  const curve = new Float32Array(samples);
  const norm = Math.tanh(amount);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * amount) / norm;
  }
  return curve;
}

export class CinematicIntroAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this.thunderBuffer = null;
    this.thunderCurve = null;
    this.activeSources = new Set();
    this.scheduled = false;
    this.disposed = false;
    this.state = "idle"; // "idle" | "ready" | "blocked" | "unavailable" | "done"
  }

  _ensureContext() {
    if (this.disposed) return null;
    if (this.ctx) return this.ctx;
    const AC =
      typeof window !== "undefined" &&
      (window.AudioContext || window.webkitAudioContext);
    if (!AC) {
      this.state = "unavailable";
      return null;
    }
    try {
      const ctx = new AC();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4.5;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      const master = ctx.createGain();
      master.gain.value = 0.58;

      compressor.connect(master);
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.compressor = compressor;
      this.master = master;
      this.noiseBuffer = createNoiseBuffer(ctx, 1.4);
      this.thunderBuffer = createThunderNoiseBuffer(ctx, 3.2);
      this.thunderCurve = createSoftClipCurve(2.2);
      this.state = ctx.state === "running" ? "ready" : "blocked";
      return ctx;
    } catch {
      this.state = "unavailable";
      return null;
    }
  }

  /**
   * Attempt to create/resume AudioContext.
   * Returns current readiness state: "ready" | "blocked" | "unavailable" | "done".
   */
  async unlock() {
    if (this.disposed || this.state === "done") return this.state;
    const ctx = this._ensureContext();
    if (!ctx) return this.state;

    if (ctx.state === "running") {
      this.state = "ready";
      return "ready";
    }

    try {
      await ctx.resume();
    } catch {
      // Autoplay blocked — silently fall back without console noise.
    }

    this.state = ctx.state === "running" ? "ready" : "blocked";
    return this.state;
  }

  getState() {
    if (this.ctx && this.ctx.state === "running" && this.state === "blocked") {
      this.state = "ready";
    }
    return this.state;
  }

  _track(node) {
    this.activeSources.add(node);
    const cleanup = () => this.activeSources.delete(node);
    if ("onended" in node) {
      node.onended = cleanup;
    }
    return node;
  }

  /**
   * Schedules the remaining sound cues relative to elapsedSeconds into the intro
   * (t = 0 is the start of the 0.5s dark pause right after EntryTransition).
   */
  schedule(elapsedSeconds = 0) {
    if (this.disposed || this.scheduled) return false;
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== "running" || !this.compressor) {
      this.state = ctx ? "blocked" : "unavailable";
      return false;
    }

    this.state = "ready";
    this.scheduled = true;
    const base = ctx.currentTime + 0.015 - Math.max(0, elapsedSeconds);
    const now = ctx.currentTime;

    // 1. Subtle low atmospheric tension swell before the lightning reveal (0.00 -> 0.49s)
    if (elapsedSeconds < CUE_TIMES.lightning - 0.06) {
      const start = Math.max(now + 0.005, base + CUE_TIMES.tension);
      const end = base + CUE_TIMES.lightning + 0.015;
      if (end > start + 0.04) {
        const osc = this._track(ctx.createOscillator());
        const gain = ctx.createGain();
        const lp = ctx.createBiquadFilter();

        osc.type = "triangle";
        osc.frequency.setValueAtTime(46, start);
        osc.frequency.exponentialRampToValueAtTime(68, end);

        lp.type = "lowpass";
        lp.frequency.setValueAtTime(140, start);
        lp.frequency.exponentialRampToValueAtTime(280, end);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.11, end - 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, end + 0.05);

        osc.connect(lp);
        lp.connect(gain);
        gain.connect(this.compressor);
        osc.start(start);
        osc.stop(end + 0.07);

        // Faint airy breath riser
        const air = this._track(ctx.createBufferSource());
        air.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = "bandpass";
        hp.frequency.setValueAtTime(1200, start);
        hp.frequency.exponentialRampToValueAtTime(3400, end);
        hp.Q.value = 1.6;
        const airGain = ctx.createGain();
        airGain.gain.setValueAtTime(0.0001, start);
        airGain.gain.exponentialRampToValueAtTime(0.028, end - 0.01);
        airGain.gain.exponentialRampToValueAtTime(0.0001, end + 0.03);

        air.connect(hp);
        hp.connect(airGain);
        airGain.connect(this.compressor);
        air.start(start);
        air.stop(end + 0.05);
      }
    }

    // 2. Crisp lightning illumination impact (0.48s) — original preserved + deep thunder layered
    if (elapsedSeconds <= CUE_TIMES.lightning + 0.06) {
      const t = Math.max(now + 0.004, base + CUE_TIMES.lightning);
      this._triggerLightningCrack(ctx, t, 1.0);
      this._triggerDeepThunderLayer(ctx, t);
    }

    // 2b. Subtle secondary micro-flicker crack (0.59s)
    if (elapsedSeconds <= CUE_TIMES.flicker + 0.05) {
      const t = Math.max(now + 0.004, base + CUE_TIMES.flicker);
      this._triggerLightningCrack(ctx, t, 0.36);
    }

    // 3. Synchronized digital glitch interference bursts (0.57 -> 1.44s)
    const glitchSlices = [
      { time: 0.57, dur: 0.042, freq: 1850, pan: -0.45, vol: 0.12 },
      { time: 0.68, dur: 0.028, freq: 3200, pan: 0.55, vol: 0.09 },
      { time: 0.79, dur: 0.052, freq: 940, pan: -0.25, vol: 0.13 },
      { time: 0.92, dur: 0.022, freq: 4100, pan: 0.35, vol: 0.08 },
      { time: 1.04, dur: 0.048, freq: 1420, pan: -0.55, vol: 0.11 },
      { time: 1.18, dur: 0.032, freq: 2650, pan: 0.42, vol: 0.09 },
      { time: 1.31, dur: 0.04, freq: 1180, pan: -0.18, vol: 0.10 },
      { time: 1.41, dur: 0.026, freq: 3650, pan: 0.22, vol: 0.08 },
    ];

    for (const slice of glitchSlices) {
      if (elapsedSeconds > slice.time + 0.04) continue;
      const t = Math.max(now + 0.004, base + slice.time);
      this._triggerGlitchSlice(ctx, t, slice);
    }

    // 4. Final cinematic reveal snap & subtle orbital momentum whoosh (1.48s)
    if (elapsedSeconds <= CUE_TIMES.resolve + 0.08) {
      const t = Math.max(now + 0.004, base + CUE_TIMES.resolve);
      this._triggerRevealResolve(ctx, t);
    }

    return true;
  }

  _triggerLightningCrack(ctx, t, scale) {
    // High-energy electric snap
    const snap = this._track(ctx.createBufferSource());
    snap.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = "bandpass";
    hp.frequency.setValueAtTime(2800 * scale + 900, t);
    hp.frequency.exponentialRampToValueAtTime(620, t + 0.09);
    hp.Q.value = 0.7;

    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.0001, t);
    snapGain.gain.linearRampToValueAtTime(0.32 * scale, t + 0.006);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);

    snap.connect(hp);
    hp.connect(snapGain);
    snapGain.connect(this.compressor);
    snap.start(t);
    snap.stop(t + 0.16);

    // Controlled short thunder punch (never muddy or prolonged)
    const body = this._track(ctx.createOscillator());
    const bodyGain = ctx.createGain();
    body.type = "sine";
    body.frequency.setValueAtTime(118, t);
    body.frequency.exponentialRampToValueAtTime(38, t + 0.28);

    bodyGain.gain.setValueAtTime(0.0001, t);
    bodyGain.gain.linearRampToValueAtTime(0.34 * scale, t + 0.01);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);

    body.connect(bodyGain);
    bodyGain.connect(this.compressor);
    body.start(t);
    body.stop(t + 0.45);

    // Brief filtered mid-crack tail
    if (scale > 0.7) {
      const rumble = this._track(ctx.createBufferSource());
      rumble.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(780, t);
      lp.frequency.exponentialRampToValueAtTime(140, t + 0.36);

      const rGain = ctx.createGain();
      rGain.gain.setValueAtTime(0.0001, t);
      rGain.gain.linearRampToValueAtTime(0.14, t + 0.02);
      rGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);

      rumble.connect(lp);
      lp.connect(rGain);
      rGain.connect(this.compressor);
      rumble.start(t);
      rumble.stop(t + 0.46);
    }
  }

  /**
   * Dedicated realistic deep lightning & rolling thunder layer mixed cleanly
   * beneath and around the untouched original audio cues.
   */
  _triggerDeepThunderLayer(ctx, t) {
    const thunderBus = ctx.createGain();
    thunderBus.gain.setValueAtTime(0.76, t);
    thunderBus.connect(this.compressor);

    // Layer A: Sharp stepped-leader electrical air crack (double micro-transient at t and t+18ms)
    [
      { offset: 0, peak: 0.44, fStart: 4200, fEnd: 1150, dur: 0.068 },
      { offset: 0.019, peak: 0.30, fStart: 3100, fEnd: 780, dur: 0.095 },
    ].forEach(({ offset, peak, fStart, fEnd, dur }) => {
      const src = this._track(ctx.createBufferSource());
      src.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(920, t + offset);

      const bp = ctx.createBiquadFilter();
      bp.type = "peaking";
      bp.frequency.setValueAtTime(fStart, t + offset);
      bp.frequency.exponentialRampToValueAtTime(fEnd, t + offset + dur);
      bp.gain.value = 5.5;
      bp.Q.value = 1.2;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + offset);
      g.gain.linearRampToValueAtTime(peak, t + offset + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + offset + dur);

      src.connect(hp);
      hp.connect(bp);
      bp.connect(g);
      g.connect(thunderBus);
      src.start(t + offset, Math.random() * 0.3);
      src.stop(t + offset + dur + 0.03);
    });

    // Layer B: Stereo atmospheric rolling thunder body with natural contour undulations
    if (this.thunderBuffer) {
      const roll = this._track(ctx.createBufferSource());
      roll.buffer = this.thunderBuffer;

      // Sub-mud guard keeps low end tight & clearly defined
      const subGuard = ctx.createBiquadFilter();
      subGuard.type = "highpass";
      subGuard.frequency.setValueAtTime(36, t);
      subGuard.Q.value = 0.7;

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(980, t);
      lp.frequency.exponentialRampToValueAtTime(340, t + 0.22);
      lp.frequency.exponentialRampToValueAtTime(165, t + 0.95);
      lp.frequency.exponentialRampToValueAtTime(78, t + 2.35);
      lp.Q.value = 1.1;

      // Natural echoing thunder swell envelope (strike -> echo pocket -> roll -> fade)
      const rGain = ctx.createGain();
      rGain.gain.setValueAtTime(0.0001, t);
      rGain.gain.linearRampToValueAtTime(0.58, t + 0.016);
      rGain.gain.exponentialRampToValueAtTime(0.32, t + 0.19);
      rGain.gain.linearRampToValueAtTime(0.46, t + 0.38);
      rGain.gain.exponentialRampToValueAtTime(0.24, t + 0.82);
      rGain.gain.linearRampToValueAtTime(0.28, t + 1.05);
      rGain.gain.exponentialRampToValueAtTime(0.0001, t + 2.55);

      roll.connect(subGuard);
      subGuard.connect(lp);
      lp.connect(rGain);
      rGain.connect(thunderBus);
      roll.start(t);
      roll.stop(t + 2.65);
    }

    // Layer C: Deep resonant thunder impact (fundamental + warm low-harmonic body for laptop/phone clarity)
    const sub = this._track(ctx.createOscillator());
    sub.type = "sine";
    sub.frequency.setValueAtTime(74, t + 0.006);
    sub.frequency.exponentialRampToValueAtTime(42, t + 0.24);
    sub.frequency.exponentialRampToValueAtTime(31, t + 1.45);

    const harmonic = this._track(ctx.createOscillator());
    harmonic.type = "triangle";
    harmonic.frequency.setValueAtTime(112, t + 0.006);
    harmonic.frequency.exponentialRampToValueAtTime(62, t + 0.28);
    harmonic.frequency.exponentialRampToValueAtTime(46, t + 1.3);

    const hFilter = ctx.createBiquadFilter();
    hFilter.type = "lowpass";
    hFilter.frequency.setValueAtTime(220, t);
    hFilter.frequency.exponentialRampToValueAtTime(95, t + 1.2);

    const sumGain = ctx.createGain();
    sumGain.gain.setValueAtTime(0.0001, t);
    sumGain.gain.linearRampToValueAtTime(0.48, t + 0.018);
    sumGain.gain.exponentialRampToValueAtTime(0.20, t + 0.42);
    sumGain.gain.exponentialRampToValueAtTime(0.0001, t + 1.75);

    const shaper = ctx.createWaveShaper();
    if (this.thunderCurve) shaper.curve = this.thunderCurve;
    shaper.oversample = "2x";

    const hTrim = ctx.createGain();
    hTrim.gain.value = 0.42;

    sub.connect(sumGain);
    harmonic.connect(hFilter);
    hFilter.connect(hTrim);
    hTrim.connect(sumGain);
    sumGain.connect(shaper);
    shaper.connect(thunderBus);

    sub.start(t + 0.004);
    sub.stop(t + 1.82);
    harmonic.start(t + 0.004);
    harmonic.stop(t + 1.42);
  }

  _triggerGlitchSlice(ctx, t, { dur, freq, pan, vol }) {
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) panner.pan.setValueAtTime(pan, t);

    // Crisp digital click/static tick
    const noise = this._track(ctx.createBufferSource());
    noise.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(freq, t);
    bp.Q.value = 3.2;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, t);
    nGain.gain.linearRampToValueAtTime(vol, t + 0.003);
    nGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    noise.connect(bp);
    bp.connect(nGain);
    if (panner) {
      nGain.connect(panner);
      panner.connect(this.compressor);
    } else {
      nGain.connect(this.compressor);
    }
    noise.start(t, Math.random() * 0.4);
    noise.stop(t + dur + 0.02);

    // Short FM-like electronic stutter blip
    const osc = this._track(ctx.createOscillator());
    const oGain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq * 0.25, t);
    osc.frequency.setValueAtTime(freq * 0.5, t + dur * 0.45);

    const lp = ctx.createBiquadFilter();
    lp.type = "bandpass";
    lp.frequency.setValueAtTime(freq * 0.85, t);
    lp.Q.value = 2.4;

    oGain.gain.setValueAtTime(0.0001, t);
    oGain.gain.linearRampToValueAtTime(vol * 0.42, t + 0.002);
    oGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(lp);
    lp.connect(oGain);
    if (panner) {
      oGain.connect(panner);
    } else {
      oGain.connect(this.compressor);
    }
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _triggerRevealResolve(ctx, t) {
    // Tight cinematic lock-in sub impact
    const sub = this._track(ctx.createOscillator());
    const subGain = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(98, t);
    sub.frequency.exponentialRampToValueAtTime(36, t + 0.34);

    subGain.gain.setValueAtTime(0.0001, t);
    subGain.gain.linearRampToValueAtTime(0.30, t + 0.008);
    subGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);

    sub.connect(subGain);
    subGain.connect(this.compressor);
    sub.start(t);
    sub.stop(t + 0.52);

    // Subtle airy orbital launch whoosh
    const air = this._track(ctx.createBufferSource());
    air.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(520, t);
    bp.frequency.exponentialRampToValueAtTime(2200, t + 0.16);
    bp.frequency.exponentialRampToValueAtTime(640, t + 0.46);
    bp.Q.value = 1.1;

    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, t);
    airGain.gain.linearRampToValueAtTime(0.095, t + 0.04);
    airGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);

    air.connect(bp);
    bp.connect(airGain);
    airGain.connect(this.compressor);
    air.start(t);
    air.stop(t + 0.55);
  }

  stop() {
    for (const node of this.activeSources) {
      try {
        node.stop?.();
      } catch {
        // Already stopped
      }
    }
    this.activeSources.clear();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.state = "done";
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this.thunderBuffer = null;
    this.thunderCurve = null;
    if (ctx && ctx.state !== "closed") {
      ctx.close().catch(() => {});
    }
  }
}
