import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import useMediaQuery from "../../hooks/useMediaQuery";
import "../../styles/watch-backdrop.css";

gsap.registerPlugin(ScrollTrigger);

const WATCH_VIDEO_SRC = "/assets/watch-mechanism.mp4";
const WATCH_POSTER_SRC = "/assets/watch-mechanism-poster.jpg";
const SCROLL_TRIGGER_ID = "watch-scroll-scrub";
const ABOUT_DWELL_ID = "watch-dwell-about";
const EXPLORING_DWELL_ID = "watch-dwell-exploring";

/**
 * Scroll-Scrubbed Mechanical Watch Backdrop
 * - Strictly invisible before #about ("Also Human"); fades in cleanly as #about enters
 * - Sustains playback & visibility smoothly through #skills, #github, #exploring ("Down a Few Rabbit Holes"), #questions, and "ODD IDEA?" (#contact header)
 * - Gradually fades away only as the Enquiry form (.contact-form-extension) scrolls into main focus, hitting opacity 0 by top 26%
 * - Frame-accurate, zero-React-rerender currentTime scrubbing synced to GSAP ScrollTrigger
 */
export default function WatchScrollBackdrop() {
  const layerRef = useRef(null);
  const videoRef = useRef(null);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [videoFailed, setVideoFailed] = useState(false);

  useEffect(() => {
    const layerEl = layerRef.current;
    const videoEl = videoRef.current;
    if (!layerEl) return undefined;

    // 1. Reduced-motion accessibility: show static poster cleanly from #about through Odd Idea, gone when Enquiry becomes main view
    if (reducedMotion || videoFailed || !videoEl) {
      const aboutEl = document.getElementById("about");
      const contactEl = document.getElementById("contact");
      if (!aboutEl || !contactEl) return undefined;
      const contactFormEl = contactEl.querySelector(".contact-form-extension");

      let active = true;
      const updateStaticVisibility = () => {
        if (!active) return;
        const aboutRect = aboutEl.getBoundingClientRect();
        const endRect = (contactFormEl || contactEl).getBoundingClientRect();
        const vh = window.innerHeight;
        const inRange = aboutRect.top < vh * 0.72 && endRect.top > vh * 0.26;
        layerEl.style.opacity = inRange ? "1" : "0";
        layerEl.style.visibility = inRange ? "visible" : "hidden";
        layerEl.style.setProperty("--watch-progress-opacity", inRange ? "1" : "0");
        layerEl.style.setProperty("--watch-scale", "1");
      };

      updateStaticVisibility();
      window.addEventListener("scroll", updateStaticVisibility, { passive: true });
      window.addEventListener("resize", updateStaticVisibility, { passive: true });
      return () => {
        active = false;
        window.removeEventListener("scroll", updateStaticVisibility);
        window.removeEventListener("resize", updateStaticVisibility);
      };
    }

    // Never allow autoplay; strictly scroll-driven
    videoEl.pause();

    let isDisposed = false;
    let masterTimeline = null;
    let aboutPinTrigger = null;
    let exploringPinTrigger = null;
    let latestTargetTime = 0;
    let mobileUnlocked = false;
    let isUnlockingDecoder = false;
    let resizeRefreshTimer = 0;
    let lastMainHeight = 0;
    let pendingSeekRaf = 0;
    let lastVisible = null;

    const state = {
      time: 0,
      opacity: 0,
      scale: 0.94,
      shiftY: 14,
    };

    const syncVideoFrame = () => {
      if (isDisposed || !videoEl || !Number.isFinite(videoEl.duration) || videoEl.duration <= 0) {
        return;
      }

      const safeMax = Math.max(0, videoEl.duration - 0.04);
      const target = Math.min(Math.max(state.time, 0), safeMax);
      latestTargetTime = target;

      if (!videoEl.seeking && Math.abs(videoEl.currentTime - target) > 0.008) {
        try {
          videoEl.currentTime = target;
        } catch {
          // Ignore transient seek before buffer readiness
        }
      }
    };

    const applyVisualState = () => {
      if (isDisposed) return;

      const visible = state.opacity > 0.002;
      if (visible !== lastVisible) {
        lastVisible = visible;
        layerEl.style.opacity = visible ? "1" : "0";
        layerEl.style.visibility = visible ? "visible" : "hidden";
      }
      layerEl.style.setProperty("--watch-progress-opacity", state.opacity.toFixed(4));
      layerEl.style.setProperty("--watch-scale", state.scale.toFixed(4));
      layerEl.style.setProperty("--watch-shift-y", `${state.shiftY.toFixed(2)}px`);

      if (visible) {
        syncVideoFrame();
      }
    };

    const handleSeeked = () => {
      if (isDisposed || !videoEl || !lastVisible || pendingSeekRaf) return;
      if (Math.abs(videoEl.currentTime - latestTargetTime) > 0.025) {
        pendingSeekRaf = requestAnimationFrame(() => {
          pendingSeekRaf = 0;
          if (isDisposed || !videoEl || videoEl.seeking || !lastVisible) return;
          if (Math.abs(videoEl.currentTime - latestTargetTime) > 0.025) {
            try {
              videoEl.currentTime = latestTargetTime;
            } catch {
              // No-op
            }
          }
        });
      }
    };

    const handleUnexpectedPlay = () => {
      if (isUnlockingDecoder) return;
      if (!videoEl.paused) {
        videoEl.pause();
      }
    };

    const unlockVideoDecoder = () => {
      if (mobileUnlocked || !videoEl || isDisposed) return;
      mobileUnlocked = true;
      window.removeEventListener("touchstart", unlockVideoDecoder);
      window.removeEventListener("pointerdown", unlockVideoDecoder);

      isUnlockingDecoder = true;
      const playPromise = videoEl.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            isUnlockingDecoder = false;
            videoEl.pause();
            if (!isDisposed && state.opacity > 0.002) {
              syncVideoFrame();
            }
          })
          .catch(() => {
            isUnlockingDecoder = false;
          });
      } else {
        isUnlockingDecoder = false;
        videoEl.pause();
      }
    };

    const cleanupTriggers = () => {
      ScrollTrigger.getById(SCROLL_TRIGGER_ID)?.kill();
      ScrollTrigger.getById(ABOUT_DWELL_ID)?.kill();
      ScrollTrigger.getById(EXPLORING_DWELL_ID)?.kill();
      if (masterTimeline) {
        masterTimeline.kill();
        masterTimeline = null;
      }
      if (aboutPinTrigger) {
        aboutPinTrigger.kill();
        aboutPinTrigger = null;
      }
      if (exploringPinTrigger) {
        exploringPinTrigger.kill();
        exploringPinTrigger = null;
      }
    };

    const buildScrubExperience = () => {
      if (isDisposed) return;
      const aboutEl = document.getElementById("about");
      const exploringEl = document.getElementById("exploring");
      const contactEl = document.getElementById("contact");
      if (!aboutEl || !contactEl) return;
      const contactFormEl = contactEl.querySelector(".contact-form-extension");

      const duration = videoEl.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;

      cleanupTriggers();

      // Extended reading dwell pins lengthen scroll distance ~2x cleanly without visual gaps.
      // Pin at 'bottom bottom' if section is taller than viewport so no copy is ever trapped off-screen.
      // refreshPriority: -2 ensures dwell pins measure strictly AFTER ScrollStory's pin (priority 0).
      const getDwellDistance = (desktopMult, mobileMult) => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        return `+=${Math.round(vh * (vw >= 1025 ? desktopMult : mobileMult))}`;
      };

      const adaptivePinStart = (el) =>
        el && el.offsetHeight > window.innerHeight * 0.98 ? "bottom bottom" : "top top";

      aboutPinTrigger = ScrollTrigger.create({
        id: ABOUT_DWELL_ID,
        trigger: aboutEl,
        start: () => adaptivePinStart(aboutEl),
        end: () => getDwellDistance(2.05, 0.65),
        pin: true,
        pinSpacing: true,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        refreshPriority: -2,
      });

      if (exploringEl) {
        exploringPinTrigger = ScrollTrigger.create({
          id: EXPLORING_DWELL_ID,
          trigger: exploringEl,
          start: () => adaptivePinStart(exploringEl),
          end: () => getDwellDistance(2.15, 0.7),
          pin: true,
          pinSpacing: true,
          anticipatePin: 1,
          invalidateOnRefresh: true,
          refreshPriority: -2,
        });
      }

      const safeEnd = Math.max(0, duration - 0.04);
      state.time = 0;
      state.opacity = 0;
      state.scale = 0.94;
      state.shiftY = 14;

      // Master scrubbed timeline uses refreshPriority: -5 so it measures AFTER ScrollStory and both dwell pins.
      // Ends when the Enquiry section (.contact-form-extension) reaches top 26% (main visible section),
      // guaranteeing full playback & visibility through Down a Few Rabbit Holes and Odd Idea.
      masterTimeline = gsap.timeline({
        scrollTrigger: {
          id: SCROLL_TRIGGER_ID,
          trigger: aboutEl,
          start: "top 78%",
          endTrigger: contactFormEl || contactEl,
          end: contactFormEl ? "top 26%" : "bottom 65%",
          scrub: 0.5,
          invalidateOnRefresh: true,
          refreshPriority: -5,
          onUpdate: applyVisualState,
          onRefresh: applyVisualState,
          onLeaveBack: () => {
            state.opacity = 0;
            state.time = 0;
            applyVisualState();
          },
          onLeave: () => {
            state.opacity = 0;
            applyVisualState();
          },
        },
      });

      // Continuous frame-by-frame scrub spans the ENTIRE 0 -> 1 journey (#about through Odd Idea & approach to Enquiry)
      masterTimeline.to(
        state,
        {
          time: safeEnd,
          ease: "none",
          duration: 1,
        },
        0
      );

      // Stage 1: Smooth fade-in as Also Human (#about) starts (0% -> 8%)
      masterTimeline.fromTo(
        state,
        { opacity: 0, scale: 0.94, shiftY: 14 },
        { opacity: 1, scale: 1.0, shiftY: 0, ease: "power2.out", duration: 0.08 },
        0
      );

      // Stage 2: Full steady visibility through Skills, GitHub, Down a Few Rabbit Holes, Questions, and Odd Idea (8% -> 92%)
      masterTimeline.to(
        state,
        {
          scale: 1.04,
          shiftY: -8,
          ease: "none",
          duration: 0.84,
        },
        0.08
      );

      // Stage 3: Gradual fade-out only when approaching Enquiry, hitting opacity 0 by the time Enquiry fills main view (92% -> 100%)
      masterTimeline.to(
        state,
        {
          opacity: 0,
          scale: 1.08,
          shiftY: -18,
          ease: "power1.inOut",
          duration: 0.08,
        },
        0.92
      );

      applyVisualState();
    };

    const onLoadedMetadata = () => {
      videoEl.pause();
      buildScrubExperience();
      ScrollTrigger.refresh();
    };

    const onWindowLoad = () => {
      if (!isDisposed) ScrollTrigger.refresh();
    };

    const onVisibilityChange = () => {
      if (!videoEl.paused) videoEl.pause();
    };

    const mainEl = document.querySelector("main");
    let mainResizeObserver = null;
    if (mainEl && "ResizeObserver" in window) {
      lastMainHeight = mainEl.scrollHeight;
      mainResizeObserver = new ResizeObserver(() => {
        const nextHeight = mainEl.scrollHeight;
        if (Math.abs(nextHeight - lastMainHeight) > 24) {
          lastMainHeight = nextHeight;
          window.clearTimeout(resizeRefreshTimer);
          resizeRefreshTimer = window.setTimeout(() => {
            if (!isDisposed) ScrollTrigger.refresh();
          }, 160);
        }
      });
      mainResizeObserver.observe(mainEl);
    }

    videoEl.addEventListener("loadedmetadata", onLoadedMetadata);
    videoEl.addEventListener("seeked", handleSeeked);
    videoEl.addEventListener("play", handleUnexpectedPlay);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("load", onWindowLoad);
    window.addEventListener("touchstart", unlockVideoDecoder, { passive: true, once: true });
    window.addEventListener("pointerdown", unlockVideoDecoder, { passive: true, once: true });

    if (videoEl.readyState >= 1) {
      onLoadedMetadata();
    }

    return () => {
      isDisposed = true;
      if (pendingSeekRaf) cancelAnimationFrame(pendingSeekRaf);
      window.clearTimeout(resizeRefreshTimer);
      mainResizeObserver?.disconnect();
      videoEl.removeEventListener("loadedmetadata", onLoadedMetadata);
      videoEl.removeEventListener("seeked", handleSeeked);
      videoEl.removeEventListener("play", handleUnexpectedPlay);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("load", onWindowLoad);
      window.removeEventListener("touchstart", unlockVideoDecoder);
      window.removeEventListener("pointerdown", unlockVideoDecoder);
      cleanupTriggers();
      videoEl.pause();
    };
  }, [reducedMotion, videoFailed]);

  const saveData =
    typeof navigator !== "undefined" && navigator.connection && navigator.connection.saveData;

  return (
    <div ref={layerRef} className="watch-backdrop-layer" aria-hidden="true">
      <div className="watch-backdrop-frame">
        <div className="watch-backdrop-mask">
          {reducedMotion || videoFailed ? (
            <img
              src={WATCH_POSTER_SRC}
              alt=""
              className="watch-backdrop-media"
              loading="lazy"
              decoding="async"
            />
          ) : (
            <video
              ref={videoRef}
              src={WATCH_VIDEO_SRC}
              poster={WATCH_POSTER_SRC}
              className="watch-backdrop-media"
              muted
              playsInline
              preload={saveData ? "metadata" : "auto"}
              disablePictureInPicture
              disableRemotePlayback
              onError={() => setVideoFailed(true)}
            />
          )}
          <div className="watch-backdrop-scrim" />
        </div>
      </div>
    </div>
  );
}
