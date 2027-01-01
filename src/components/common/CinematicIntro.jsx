import React, { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import useMediaQuery from "../../hooks/useMediaQuery";
import { CinematicIntroAudio } from "../../lib/cinematicIntroAudio";
import { PortraitLightningController } from "../../lib/portraitLightning";
import "../../styles/cinematic-intro.css";

const CUTOUT_SRC = "/media/portrait-cutout-frame0.png";

// Post-loader timeline (t = 0 starts right when EntryTransition finishes at ~3.6s)
// Lightning hits at 0.48s & 0.59s & 0.72s synced exactly to CinematicIntroAudio
const PAUSE_END_MS = 480;     // Stage 2 -> Stage 3: dark anticipation pause ends, lightning strikes
const GLITCH_START_MS = 800;  // Stage 3 -> Stage 4: real branching lightning hands off into cutout glitch
const REVEAL_SNAP_MS = 1520;  // Stage 4 -> Stage 5: crisp portrait lock-in (orbits stay hidden until scroll!)
const SETTLE_END_MS = 1960;   // Overlay fully removed within ~2.0s after loader finishes
const AUDIO_DISPOSE_MS = 3800; // Allow natural deep thunder decay tail to finish cleanly
const GESTURE_REPLAY_WINDOW_MS = 6500; // Allow first-gesture playback shortly after intro on fresh deployed origins
const PILL_HIDE_MS = 12000;

function readLiveVideoScale() {
  if (typeof window === "undefined") return 2.2;
  const vid = document.querySelector(".hero-portrait-video");
  if (!vid) return 2.2;
  const t = window.getComputedStyle(vid).transform;
  if (t && t !== "none") {
    const m = t.match(/matrix\(([^)]+)\)/);
    if (m) {
      const s = Number(m[1].split(",")[0]);
      if (Number.isFinite(s) && s > 0.1) return s;
    }
  }
  return 2.2;
}

/**
 * Final Cinematic Intro Orchestrator.
 * Sits strictly beneath EntryTransition (z-index: 195 vs 200) so the existing
 * loading screen dissolves seamlessly into cinema black, then runs:
 * Dark pause -> Real branching lightning around isolated portrait cutout
 * -> Transparent cutout glitch -> Clean light editorial hero.
 */
export default function CinematicIntro({ loaderDone }) {
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const overlayRef = useRef(null);
  const canvasRef = useRef(null);
  const audioRef = useRef(null);
  const lightningRef = useRef(null);
  const timersRef = useRef([]);
  const introStartAtRef = useRef(0);
  const sequenceStartedRef = useRef(false);
  const completedRef = useRef(false);
  const unlockListenerAttachedRef = useRef(false);
  const audioDisposeTimerRef = useRef(0);

  const [stage, setStage] = useState("dark"); // "dark" | "lightning" | "glitch" | "settle" | "done"
  const [audioStatus, setAudioStatus] = useState("idle"); // "idle" | "ready" | "blocked" | "unavailable" | "hidden"
  const [pillLeaving, setPillLeaving] = useState(false);
  const [pillHidden, setPillHidden] = useState(false);

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  const queueTimer = (fn, delay) => {
    const id = window.setTimeout(fn, delay);
    timersRef.current.push(id);
    return id;
  };

  const syncPortraitMetrics = () => {
    const el = overlayRef.current;
    if (!el) return;
    const cam = document.querySelector(".portrait-camera") || document.querySelector(".portrait-composition");
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;

    if (!cam) {
      el.style.setProperty("--intro-p-left", `${vw * 0.43}px`);
      el.style.setProperty("--intro-p-top", `${vh * 0.13}px`);
      el.style.setProperty("--intro-p-w", `${Math.max(180, vw * 0.2)}px`);
      el.style.setProperty("--intro-p-h", `${Math.max(320, vh * 0.8)}px`);
      el.style.setProperty("--intro-v-scale", "2.2");
      return;
    }

    const r = cam.getBoundingClientRect();
    const vScale = readLiveVideoScale();
    el.style.setProperty("--intro-p-left", `${r.left.toFixed(1)}px`);
    el.style.setProperty("--intro-p-top", `${r.top.toFixed(1)}px`);
    el.style.setProperty("--intro-p-w", `${r.width.toFixed(1)}px`);
    el.style.setProperty("--intro-p-h", `${r.height.toFixed(1)}px`);
    el.style.setProperty("--intro-v-scale", vScale.toFixed(3));
  };

  // Preload cutout PNG & initialize audio early for seamless handoff
  useEffect(() => {
    if (reduced || completedRef.current) {
      setStage("done");
      return undefined;
    }

    let effectDisposed = false;
    const preload = new Image();
    preload.src = CUTOUT_SRC;

    const audio = new CinematicIntroAudio();
    audioRef.current = audio;

    audio.unlock().then((res) => {
      if (effectDisposed || completedRef.current) return;
      setAudioStatus(res === "ready" ? "ready" : res === "unavailable" ? "unavailable" : "blocked");
    });

    const cleanupUnlockListeners = () => {
      if (!unlockListenerAttachedRef.current) return;
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("touchend", onFirstGesture);
      window.removeEventListener("click", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
      unlockListenerAttachedRef.current = false;
    };

    const onFirstGesture = (ev) => {
      // Let the dedicated button handler coordinate its own click cleanly
      if (ev?.target?.closest?.(".intro-audio-pill")) return;
      const current = audioRef.current;
      if (effectDisposed || !current) return;
      // Synchronous resume inside gesture call stack (required by iOS Safari & strict mobile browsers)
      current.unlockSync();
      current.unlock().then((res) => {
        if (effectDisposed || !audioRef.current) return;
        if (res === "ready") {
          setAudioStatus("ready");
          const currentAudio = audioRef.current;
          if (sequenceStartedRef.current && introStartAtRef.current > 0) {
            const elapsedSec = (performance.now() - introStartAtRef.current) / 1000;
            if (elapsedSec < REVEAL_SNAP_MS / 1000) {
              currentAudio.schedule(elapsedSec);
              if (elapsedSec > 0.54) {
                currentAudio.awaitThunderReady(450).finally(() => {
                  if (effectDisposed || audioRef.current !== currentAudio) return;
                  currentAudio.playThunderOnce();
                });
              }
              if (audioDisposeTimerRef.current) {
                window.clearTimeout(audioDisposeTimerRef.current);
                audioDisposeTimerRef.current = 0;
              }
              audioDisposeTimerRef.current = queueTimer(() => {
                audioRef.current?.dispose();
                audioRef.current = null;
                audioDisposeTimerRef.current = 0;
              }, 3600);
            } else if (elapsedSec <= GESTURE_REPLAY_WINDOW_MS / 1000) {
              currentAudio.awaitThunderReady(450).finally(() => {
                if (effectDisposed || audioRef.current !== currentAudio) return;
                currentAudio.playThunderOnce();
              });
              if (audioDisposeTimerRef.current) {
                window.clearTimeout(audioDisposeTimerRef.current);
                audioDisposeTimerRef.current = 0;
              }
              audioDisposeTimerRef.current = queueTimer(() => {
                audioRef.current?.dispose();
                audioRef.current = null;
                audioDisposeTimerRef.current = 0;
              }, 3600);
            }
          }
          setPillLeaving(true);
          queueTimer(() => {
            setPillHidden(true);
            setAudioStatus("hidden");
          }, 350);
          cleanupUnlockListeners();
        }
      });
    };

    unlockListenerAttachedRef.current = true;
    window.addEventListener("pointerdown", onFirstGesture, { passive: true });
    window.addEventListener("touchend", onFirstGesture, { passive: true });
    window.addEventListener("click", onFirstGesture, { passive: true });
    window.addEventListener("keydown", onFirstGesture, { passive: true });

    const onResize = () => {
      syncPortraitMetrics();
      lightningRef.current?.resize();
    };
    window.addEventListener("resize", onResize, { passive: true });

    const onSkipKey = (e) => {
      if (e.key === "Escape" && sequenceStartedRef.current && !completedRef.current) {
        clearTimers();
        lightningRef.current?.stop();
        delete document.documentElement.dataset.introGlitch;
        document.documentElement.style.overflow = "";
        document.body.style.overflow = "";
        completedRef.current = true;
        audioRef.current?.dispose();
        audioRef.current = null;
        setStage("done");
        setAudioStatus("hidden");
      }
    };
    window.addEventListener("keydown", onSkipKey);

    syncPortraitMetrics();

    return () => {
      effectDisposed = true;
      clearTimers();
      lightningRef.current?.stop();
      lightningRef.current = null;
      delete document.documentElement.dataset.introGlitch;
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onSkipKey);
      cleanupUnlockListeners();
      audio.dispose();
      audioRef.current = null;
    };
  }, [reduced]);

  // Synchronized post-loader timeline
  useEffect(() => {
    if (!loaderDone || reduced || sequenceStartedRef.current || completedRef.current) {
      return undefined;
    }

    sequenceStartedRef.current = true;
    const originMs = performance.now();
    introStartAtRef.current = originMs;
    syncPortraitMetrics();

    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";

    const unlockScroll = () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };

    // Start real branching lightning controller synchronized to exact t = 0
    if (canvasRef.current) {
      const lightning = new PortraitLightningController(canvasRef.current);
      lightningRef.current = lightning;
      lightning.start(originMs);
    }

    // Start synchronized audio cues immediately when unlocked
    const audio = audioRef.current;
    if (audio && audio.getState() === "ready") {
      audio.schedule(0);
    }

    // Stage 3: Isolated portrait cutout illuminates as lightning strikes (0.48s)
    queueTimer(() => {
      syncPortraitMetrics();
      setStage("lightning");
    }, PAUSE_END_MS);

    // Stage 4: Cutout chromatic glitch transition (0.80s -> 1.52s)
    queueTimer(() => {
      syncPortraitMetrics();
      document.documentElement.dataset.introGlitch = "active";
      setStage("glitch");
    }, GLITCH_START_MS);

    // Stage 5: Sharp lock-in to the clean live hero (1.52s)
    queueTimer(() => {
      delete document.documentElement.dataset.introGlitch;
      lightningRef.current?.stop();
      unlockScroll();
      setStage("settle");
    }, REVEAL_SNAP_MS);

    // Remove overlay cleanly (~1.96s)
    queueTimer(() => {
      completedRef.current = true;
      lightningRef.current = null;
      setStage("done");
    }, SETTLE_END_MS);

    queueTimer(() => {
      if (audioRef.current && audioRef.current.getState() === "ready") {
        // Keep context alive for natural thunder tail; dispose only after decay completes
        return;
      }
      audioRef.current?.dispose();
      audioRef.current = null;
      setPillLeaving(true);
      queueTimer(() => {
        setPillHidden(true);
        setAudioStatus("hidden");
      }, 300);
    }, PILL_HIDE_MS);

    audioDisposeTimerRef.current = queueTimer(() => {
      if (audioRef.current && audioRef.current.getState() === "ready") {
        audioRef.current.dispose();
        audioRef.current = null;
      }
      audioDisposeTimerRef.current = 0;
    }, AUDIO_DISPOSE_MS);

    return () => {
      unlockScroll();
    };
  }, [loaderDone, reduced]);

  const handleEnableSound = async (e) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    // Call resume synchronously inside the click/tap stack for iOS Safari reliability
    audio.unlockSync();
    const res = await audio.unlock(600);
    if (res === "ready") {
      setAudioStatus("ready");
      if (!audioRef.current || audioRef.current !== audio) return;

      if (sequenceStartedRef.current && introStartAtRef.current > 0) {
        const elapsedSec = (performance.now() - introStartAtRef.current) / 1000;
        await audio.awaitThunderReady(550);
        if (!audioRef.current || audioRef.current !== audio) return;
        if (elapsedSec < REVEAL_SNAP_MS / 1000) {
          audio.schedule(elapsedSec);
          if (elapsedSec > 0.54) {
            audio.playThunderOnce();
          }
        } else {
          audio.playThunderOnce();
        }
        if (audioDisposeTimerRef.current) {
          window.clearTimeout(audioDisposeTimerRef.current);
          audioDisposeTimerRef.current = 0;
        }
        audioDisposeTimerRef.current = queueTimer(() => {
          audioRef.current?.dispose();
          audioRef.current = null;
          audioDisposeTimerRef.current = 0;
        }, 3600);
      }
      // If tapped during EntryTransition, keep audio alive & armed so schedule(0) fires on exact lightning strike
      setPillLeaving(true);
      queueTimer(() => {
        setPillHidden(true);
        setAudioStatus("hidden");
      }, 350);
    } else {
      // Fallback: if Web Audio stayed suspended, play the thunder MP3 directly via HTMLAudioElement
      if (audio.playThunderOnce()) {
        setAudioStatus("ready");
        setPillLeaving(true);
        queueTimer(() => {
          setPillHidden(true);
          setAudioStatus("hidden");
        }, 350);
        if (audioDisposeTimerRef.current) {
          window.clearTimeout(audioDisposeTimerRef.current);
          audioDisposeTimerRef.current = 0;
        }
        audioDisposeTimerRef.current = queueTimer(() => {
          audioRef.current?.dispose();
          audioRef.current = null;
          audioDisposeTimerRef.current = 0;
        }, 3600);
      }
    }
  };

  if (reduced) return null;

  const showOverlay = stage !== "done";
  const showAudioPill = (audioStatus === "blocked" || pillLeaving) && !pillHidden;

  return (
    <>
      {showOverlay && (
        <div
          ref={overlayRef}
          className="cinematic-intro"
          data-stage={stage}
          aria-hidden="true"
        >
          <div className="cinematic-intro__veil" />

          {/* Pixel-accurate transparent portrait cutout + cutout RGB glitch layers */}
          <div className="cinematic-intro__cutout-wrap">
            <img
              src={CUTOUT_SRC}
              alt=""
              className="cinematic-intro__cutout-img cinematic-intro__cutout-base"
              decoding="async"
            />
            <img
              src={CUTOUT_SRC}
              alt=""
              className="cinematic-intro__cutout-img cinematic-intro__rgb cinematic-intro__rgb--cyan"
              decoding="async"
            />
            <img
              src={CUTOUT_SRC}
              alt=""
              className="cinematic-intro__cutout-img cinematic-intro__rgb cinematic-intro__rgb--magenta"
              decoding="async"
            />
            <div className="cinematic-intro__scanlines" />
          </div>

          <div className="cinematic-intro__slices">
            <div className="cinematic-intro__slice cinematic-intro__slice--a" />
            <div className="cinematic-intro__slice cinematic-intro__slice--b" />
            <div className="cinematic-intro__slice cinematic-intro__slice--c" />
          </div>

          {/* Full-viewport canvas draws real branching lightning along the extracted contour */}
          <canvas
            ref={canvasRef}
            className="cinematic-intro__lightning-canvas"
          />
        </div>
      )}

      {showAudioPill && (
        <button
          type="button"
          className={`intro-audio-pill${pillLeaving ? " intro-audio-pill--leaving" : ""}`}
          onClick={handleEnableSound}
          aria-label="Enable cinematic intro sound"
        >
          {audioStatus === "ready" ? (
            <Volume2 size={13} strokeWidth={2} aria-hidden="true" />
          ) : (
            <VolumeX size={13} strokeWidth={2} aria-hidden="true" />
          )}
          <span>Tap for sound</span>
        </button>
      )}
    </>
  );
}
