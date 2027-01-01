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

const BASE_URL =
  (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.BASE_URL) || "/";
const THUNDER_ASSET_URL = `${BASE_URL.endsWith("/") ? BASE_URL : `${BASE_URL}/`}media/lightning-thunder.mp3`;
const IS_DEV =
  typeof import.meta !== "undefined" && Boolean(import.meta.env && import.meta.env.DEV);

function logDebug(...args) {
  if (IS_DEV && typeof console !== "undefined") {
    console.info("[intro-audio]", ...args);
  }
}

function logWarn(...args) {
  if (typeof console !== "undefined") {
    console.warn("[intro-audio]", ...args);
  }
}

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
    this.thunderRawBytes = null;
    this.thunderFetchPromise = null;
    this.thunderAssetBuffer = null;
    this.thunderLoadPromise = null;
    this.thunderHtmlAudio = null;
    this.thunderBlobUrl = null;
    this.thunderPlayed = false;
    this.thunderGain = null;
    this.iosUnlocked = false;
    this.activeSources = new Set();
    this.scheduled = false;
    this.disposed = false;
    this.state = "idle"; // "idle" | "ready" | "blocked" | "unavailable" | "done"

    // Kick off raw asset prefetch immediately so it downloads during EntryTransition
    this._prefetchThunderBytes();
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

      const thunderGain = ctx.createGain();
      thunderGain.gain.value = 0.92;
      thunderGain.connect(ctx.destination);

      this.ctx = ctx;
      this.compressor = compressor;
      this.master = master;
      this.thunderGain = thunderGain;
      this.noiseBuffer = createNoiseBuffer(ctx, 1.4);
      this.thunderBuffer = createThunderNoiseBuffer(ctx, 3.2);
      this.thunderCurve = createSoftClipCurve(2.2);
      this.state = ctx.state === "running" ? "ready" : "blocked";
      this._preloadThunderAsset(ctx);
      return ctx;
    } catch (err) {
      logWarn("Failed to create AudioContext:", err?.message || err);
      this.state = "unavailable";
      return null;
    }
  }

  _configureAudioSession() {
    // Allow Web Audio playback on iOS 17+ even when the hardware silent switch is enabled
    try {
      if (typeof navigator !== "undefined" && navigator.audioSession && navigator.audioSession.type !== "playback") {
        navigator.audioSession.type = "playback";
      }
    } catch {
      // Unsupported browser — ignore
    }
  }

  _primeIOSUnlock(ctx) {
    if (this.iosUnlocked || !ctx || ctx.state !== "running") return;
    try {
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      this.iosUnlocked = true;
    } catch {
      // Non-fatal
    }
  }

  _prefetchThunderBytes() {
    if (
      this.disposed ||
      this.thunderRawBytes ||
      this.thunderFetchPromise ||
      typeof window === "undefined" ||
      typeof fetch !== "function"
    ) {
      return this.thunderFetchPromise;
    }
    this.thunderFetchPromise = fetch(THUNDER_ASSET_URL, { cache: "default" })
      .then(async (res) => {
        if (!res.ok) {
          logWarn(`Thunder asset HTTP ${res.status} for ${THUNDER_ASSET_URL}`);
          return null;
        }
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (ct.includes("text/html")) {
          logWarn(`Thunder asset returned HTML instead of audio (${THUNDER_ASSET_URL})`);
          return null;
        }
        const ab = await res.arrayBuffer();
        if (!ab || ab.byteLength < 1024) {
          logWarn(`Thunder asset unexpectedly small (${ab ? ab.byteLength : 0} bytes)`);
          return null;
        }
        if (!this.disposed) {
          this.thunderRawBytes = ab;
          logDebug(`Prefetched thunder asset (${ab.byteLength} bytes, type=${ct || "unknown"})`);
          this._upgradeHtmlAudioToBlob(ab);
          if (this.ctx) this._preloadThunderAsset(this.ctx);
        }
        return ab;
      })
      .catch((err) => {
        logWarn("Thunder asset fetch failed:", err?.message || err);
        return null;
      })
      .then((ab) => {
        // Allow retry on subsequent unlock/tap if a cold-start or transient network fetch failed
        if (!ab && !this.disposed) {
          this.thunderFetchPromise = null;
        }
        return ab;
      });
    return this.thunderFetchPromise;
  }

  _upgradeHtmlAudioToBlob(ab) {
    if (this.disposed || !ab || typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
      return;
    }
    try {
      if (!this.thunderBlobUrl) {
        this.thunderBlobUrl = URL.createObjectURL(new Blob([ab], { type: "audio/mpeg" }));
      }
      if (this.thunderHtmlAudio && this.thunderHtmlAudio.src !== this.thunderBlobUrl) {
        this.thunderHtmlAudio.src = this.thunderBlobUrl;
        this.thunderHtmlAudio.load?.();
      }
    } catch {
      // Non-fatal; direct URL fallback remains intact
    }
  }

  _ensureHtmlAudio() {
    if (this.disposed || typeof Audio === "undefined") return null;
    if (!this.thunderHtmlAudio) {
      try {
        if (this.thunderRawBytes && !this.thunderBlobUrl && typeof Blob !== "undefined" && typeof URL !== "undefined" && URL.createObjectURL) {
          this.thunderBlobUrl = URL.createObjectURL(new Blob([this.thunderRawBytes], { type: "audio/mpeg" }));
        }
        const el = new Audio(this.thunderBlobUrl || THUNDER_ASSET_URL);
        el.preload = "auto";
        el.volume = 0.92;
        el.setAttribute("playsinline", "");
        this.thunderHtmlAudio = el;
      } catch (err) {
        logWarn("Failed to create HTMLAudioElement fallback:", err?.message || err);
        return null;
      }
    } else if (this.thunderRawBytes) {
      this._upgradeHtmlAudioToBlob(this.thunderRawBytes);
    }
    return this.thunderHtmlAudio;
  }

  _preloadThunderAsset(ctx) {
    if (
      this.disposed ||
      this.thunderAssetBuffer ||
      this.thunderLoadPromise ||
      typeof fetch !== "function"
    ) {
      return this.thunderLoadPromise;
    }
    const bytesPromise = this.thunderRawBytes
      ? Promise.resolve(this.thunderRawBytes)
      : this._prefetchThunderBytes();
    if (!bytesPromise) return null;

    this.thunderLoadPromise = bytesPromise
      .then((ab) => {
        if (!ab || this.disposed || !this.ctx || this.ctx !== ctx) return null;
        return new Promise((resolve) => {
          let settled = false;
          const finish = (val) => {
            if (settled) return;
            settled = true;
            resolve(val);
          };
          const decoded = ctx.decodeAudioData(
            ab.slice(0),
            (buf) => finish(buf),
            (err) => {
              logWarn("decodeAudioData failed for thunder asset:", err?.message || err);
              finish(null);
            }
          );
          if (decoded && typeof decoded.then === "function") {
            decoded.then(finish).catch((err) => {
              logWarn("decodeAudioData promise rejected:", err?.message || err);
              finish(null);
            });
          }
        });
      })
      .then((buf) => {
        if (!this.disposed && this.ctx === ctx && buf) {
          this.thunderAssetBuffer = buf;
          logDebug(`Decoded thunder buffer (${buf.duration.toFixed(2)}s, ${buf.numberOfChannels}ch)`);
        } else if (!this.disposed && this.ctx === ctx) {
          this.thunderLoadPromise = null;
        }
        return buf;
      })
      .catch((err) => {
        logWarn("Thunder decode pipeline failed:", err?.message || err);
        if (!this.disposed && this.ctx === ctx) {
          this.thunderLoadPromise = null;
        }
        return null;
      });
    return this.thunderLoadPromise;
  }

  /**
   * Synchronously trigger AudioContext.resume() inside a user gesture handler
   * (critical for iOS Safari & strict mobile browsers).
   */
  unlockSync() {
    if (this.disposed || this.state === "done") return this.state;
    this._configureAudioSession();
    const ctx = this._ensureContext();
    if (!ctx) return this.state;
    this._ensureHtmlAudio();

    if (ctx.state !== "running" && ctx.state !== "closed" && typeof ctx.resume === "function") {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === "function") {
          p.catch((err) => logDebug("ctx.resume rejected:", err?.message || err));
        }
      } catch (err) {
        logDebug("ctx.resume threw:", err?.message || err);
      }
    }

    if (ctx.state === "running") {
      this.state = "ready";
      this._primeIOSUnlock(ctx);
      this._preloadThunderAsset(ctx);
    }
    return this.state;
  }

  /**
   * Attempt to create/resume AudioContext without hanging indefinitely when browsers
   * keep ctx.resume() pending on fresh deployed origins with no user gesture yet.
   * Returns current readiness state: "ready" | "blocked" | "unavailable" | "done".
   */
  async unlock(timeoutMs = 450) {
    if (this.disposed || this.state === "done") return this.state;
    this._configureAudioSession();
    const ctx = this._ensureContext();
    if (!ctx) return this.state;
    this._ensureHtmlAudio();

    if (ctx.state === "running") {
      this.state = "ready";
      this._primeIOSUnlock(ctx);
      this._preloadThunderAsset(ctx);
      return "ready";
    }

    let timeoutId = 0;
    try {
      const resumePromise = ctx.resume();
      await Promise.race([
        resumePromise,
        new Promise((resolve) => {
          timeoutId = window.setTimeout(resolve, timeoutMs);
        }),
      ]);
      // Prevent unhandled rejection if resume rejects after timeout
      resumePromise?.catch?.(() => {});
    } catch (err) {
      logDebug("Autoplay blocked or resume failed:", err?.message || err);
    } finally {
      if (timeoutId) window.clearTimeout(timeoutId);
    }

    this.state = ctx.state === "running" ? "ready" : "blocked";
    if (this.state === "ready") {
      this._primeIOSUnlock(ctx);
      this._preloadThunderAsset(ctx);
    }
    return this.state;
  }

  /**
   * Wait briefly for thunder asset decoding to complete (used on explicit user tap)
   * without blocking indefinitely if the network is slow.
   */
  async awaitThunderReady(timeoutMs = 550) {
    if (this.thunderAssetBuffer || this.disposed) return Boolean(this.thunderAssetBuffer);
    const p = this.ctx ? this._preloadThunderAsset(this.ctx) : this._prefetchThunderBytes();
    if (!p) return false;
    await Promise.race([
      p,
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
    return Boolean(this.thunderAssetBuffer);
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
    if (this.disposed) return false;
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== "running" || !this.compressor) {
      this.state = ctx ? "blocked" : "unavailable";
      return false;
    }
    this._preloadThunderAsset(ctx);

    this.state = "ready";
    if (this.scheduled) return false;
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
   * Play the dedicated realistic deep lightning & thunder layer once
   * (used if autoplay was blocked until right after the visual flash).
   */
  playThunderOnce() {
    if (this.disposed || this.thunderPlayed) return false;
    const ctx = this._ensureContext();
    if (!ctx || ctx.state !== "running") {
      // Fallback: if Web Audio is unavailable or still suspended on mobile, try HTMLAudioElement directly
      return this._playThunderHtmlFallback();
    }
    this._triggerDeepThunderLayer(ctx, ctx.currentTime + 0.01);
    return true;
  }

  _playThunderHtmlFallback() {
    if (this.disposed || this.thunderPlayed) return false;
    const el = this._ensureHtmlAudio();
    if (!el) return false;
    this.thunderPlayed = true;
    try {
      el.currentTime = 0;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch((err) => {
          this.thunderPlayed = false;
          logWarn("HTMLAudioElement playback blocked/failed:", err?.message || err);
        });
      }
      logDebug("Playing thunder via HTMLAudioElement fallback");
      return true;
    } catch (err) {
      this.thunderPlayed = false;
      logWarn("HTMLAudioElement playback threw:", err?.message || err);
      return false;
    }
  }

  /**
   * Dedicated realistic deep lightning & rolling thunder layer routed directly
   * to ctx.destination (bypassing the original compressor so neither squashes
   * the other, and all untouched original intro cues sound identical).
   */
  _triggerDeepThunderLayer(ctx, t) {
    if (this.thunderPlayed || this.disposed) return;
    this.thunderPlayed = true;
    const out = this.thunderGain || ctx.destination;

    // Preferred path: peak-normalized stereo lightning + thunder asset (-1.6 dBFS)
    if (this.thunderAssetBuffer) {
      const src = this._track(ctx.createBufferSource());
      src.buffer = this.thunderAssetBuffer;
      const g = ctx.createGain();
      g.gain.setValueAtTime(1.0, t);
      src.connect(g);
      g.connect(out);
      src.start(t);
      logDebug("Scheduled decoded thunder asset buffer at", t.toFixed(3));
      return;
    }

    // Secondary path: if asset wasn't decoded in time, prefer HTMLAudioElement if it's ready right now
    if (this.thunderHtmlAudio && this.thunderHtmlAudio.readyState >= 2 && t <= ctx.currentTime + 0.05) {
      this.thunderPlayed = false;
      if (this._playThunderHtmlFallback()) return;
      this.thunderPlayed = true;
    }

    logDebug("Using procedural thunder fallback (asset buffer not yet decoded)");
    // Fallback path if asset decode hasn't completed yet: direct-to-destination punchy thunder
    const thunderBus = ctx.createGain();
    thunderBus.gain.setValueAtTime(0.88, t);
    thunderBus.connect(out);

    // Layer A: Sharp stepped-leader electrical air crack (double transient)
    [
      { offset: 0, peak: 0.72, fStart: 4200, fEnd: 1100, dur: 0.072 },
      { offset: 0.018, peak: 0.50, fStart: 3200, fEnd: 780, dur: 0.098 },
    ].forEach(({ offset, peak, fStart, fEnd, dur }) => {
      const src = this._track(ctx.createBufferSource());
      src.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(720, t + offset);

      const bp = ctx.createBiquadFilter();
      bp.type = "peaking";
      bp.frequency.setValueAtTime(fStart, t + offset);
      bp.frequency.exponentialRampToValueAtTime(fEnd, t + offset + dur);
      bp.gain.value = 6.0;
      bp.Q.value = 1.0;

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

    // Layer B: Stereo rolling thunder body with audible low-mid clarity
    if (this.thunderBuffer) {
      const roll = this._track(ctx.createBufferSource());
      roll.buffer = this.thunderBuffer;

      const subGuard = ctx.createBiquadFilter();
      subGuard.type = "highpass";
      subGuard.frequency.setValueAtTime(36, t);
      subGuard.Q.value = 0.7;

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(1250, t);
      lp.frequency.exponentialRampToValueAtTime(420, t + 0.28);
      lp.frequency.exponentialRampToValueAtTime(210, t + 1.05);
      lp.frequency.exponentialRampToValueAtTime(98, t + 2.45);
      lp.Q.value = 1.0;

      const rGain = ctx.createGain();
      rGain.gain.setValueAtTime(0.0001, t);
      rGain.gain.linearRampToValueAtTime(0.95, t + 0.014);
      rGain.gain.exponentialRampToValueAtTime(0.48, t + 0.22);
      rGain.gain.linearRampToValueAtTime(0.68, t + 0.42);
      rGain.gain.exponentialRampToValueAtTime(0.28, t + 0.92);
      rGain.gain.exponentialRampToValueAtTime(0.0001, t + 2.55);

      roll.connect(subGuard);
      subGuard.connect(lp);
      lp.connect(rGain);
      rGain.connect(thunderBus);
      roll.start(t);
      roll.stop(t + 2.65);
    }

    // Layer C: Deep resonant thunder impact (fundamental + audible second harmonic)
    const sub = this._track(ctx.createOscillator());
    sub.type = "sine";
    sub.frequency.setValueAtTime(84, t + 0.004);
    sub.frequency.exponentialRampToValueAtTime(44, t + 0.22);
    sub.frequency.exponentialRampToValueAtTime(34, t + 1.25);

    const harmonic = this._track(ctx.createOscillator());
    harmonic.type = "triangle";
    harmonic.frequency.setValueAtTime(148, t + 0.004);
    harmonic.frequency.exponentialRampToValueAtTime(74, t + 0.26);
    harmonic.frequency.exponentialRampToValueAtTime(52, t + 1.15);

    const hFilter = ctx.createBiquadFilter();
    hFilter.type = "lowpass";
    hFilter.frequency.setValueAtTime(320, t);
    hFilter.frequency.exponentialRampToValueAtTime(130, t + 1.1);

    const sumGain = ctx.createGain();
    sumGain.gain.setValueAtTime(0.0001, t);
    sumGain.gain.linearRampToValueAtTime(0.62, t + 0.012);
    sumGain.gain.exponentialRampToValueAtTime(0.24, t + 0.36);
    sumGain.gain.exponentialRampToValueAtTime(0.0001, t + 1.55);

    const shaper = ctx.createWaveShaper();
    if (this.thunderCurve) shaper.curve = this.thunderCurve;
    shaper.oversample = "2x";

    const hTrim = ctx.createGain();
    hTrim.gain.value = 0.62;

    sub.connect(sumGain);
    harmonic.connect(hFilter);
    hFilter.connect(hTrim);
    hTrim.connect(sumGain);
    sumGain.connect(shaper);
    shaper.connect(thunderBus);

    sub.start(t + 0.004);
    sub.stop(t + 1.65);
    harmonic.start(t + 0.004);
    harmonic.stop(t + 1.25);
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
    this.thunderGain = null;
    this.noiseBuffer = null;
    this.thunderBuffer = null;
    this.thunderCurve = null;
    if (this.thunderHtmlAudio) {
      try {
        this.thunderHtmlAudio.pause();
        this.thunderHtmlAudio.src = "";
      } catch {
        // Ignore cleanup errors
      }
      this.thunderHtmlAudio = null;
    }
    if (this.thunderBlobUrl && typeof URL !== "undefined" && URL.revokeObjectURL) {
      try {
        URL.revokeObjectURL(this.thunderBlobUrl);
      } catch {
        // Ignore cleanup errors
      }
      this.thunderBlobUrl = null;
    }
    this.thunderRawBytes = null;
    this.thunderFetchPromise = null;
    this.thunderAssetBuffer = null;
    this.thunderLoadPromise = null;
    if (ctx && ctx.state !== "closed") {
      ctx.close().catch(() => {});
    }
  }
}
