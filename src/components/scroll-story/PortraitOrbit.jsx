import React, { useEffect, useRef } from "react";
import "../../styles/portrait-orbit.css";

/**
 * Editable orbital items orbiting the hero portrait across 3 inclined elliptical rings.
 *
 * Replace the music-mood cards below with your own favorite songs anytime
 * (just change `kicker`, `title`, and `progress` 0–100).
 * No audio auto-plays; progress bars are purely visual editorial accents.
 */
const RINGS = [
  // Ring 0 — Upper crown / halo ring (above temples so face stays unobstructed)
  { id: "upper", yRatio: 0.06, rxRatio: 0.56, ryRatio: 0.052, tiltZ: -5, zDepth: 110, speedSign: 1 },
  // Ring 1 — Mid torso / shoulders ring
  { id: "mid", yRatio: 0.51, rxRatio: 0.68, ryRatio: 0.068, tiltZ: 4, zDepth: 145, speedSign: -1 },
  // Ring 2 — Lower body / hem sweep ring
  { id: "lower", yRatio: 0.80, rxRatio: 0.62, ryRatio: 0.058, tiltZ: -3.5, zDepth: 125, speedSign: 1 },
];

const ORBIT_ITEMS = [
  // --- Upper crown ring ---
  {
    id: "identity-build-create",
    type: "identity",
    ring: 0,
    angle: -0.65,
    speed: 0.16,
    floatAmp: 4,
    floatFreq: 0.9,
    floatPhase: 0.4,
    kicker: "IDENTITY",
    textPrefix: "BUILD",
    textAccent: " × CREATE",
  },
  {
    id: "music-minimal-score",
    type: "music",
    ring: 0,
    angle: 1.48,
    speed: 0.16,
    floatAmp: 5,
    floatFreq: 0.75,
    floatPhase: 2.1,
    kicker: "AUDIO MOOD",
    title: "Minimal Score",
    progress: 62,
  },
  {
    id: "skill-creative-dev",
    type: "skill",
    ring: 0,
    angle: 3.55,
    speed: 0.16,
    floatAmp: 4,
    floatFreq: 0.85,
    floatPhase: 4.0,
    index: "01",
    label: "Creative Dev",
  },

  // --- Mid torso ring ---
  {
    id: "skill-react",
    type: "skill",
    ring: 1,
    angle: 0.18,
    speed: 0.19,
    floatAmp: 5,
    floatFreq: 0.72,
    floatPhase: 1.1,
    index: "02",
    label: "React · Frontend",
  },
  {
    id: "music-late-night",
    type: "music",
    ring: 1,
    angle: 1.82,
    speed: 0.19,
    floatAmp: 6,
    floatFreq: 0.8,
    floatPhase: 2.8,
    kicker: "PLAYLIST",
    title: "Late-Night Edits",
    progress: 48,
  },
  {
    id: "identity-creative-dev",
    type: "identity",
    ring: 1,
    angle: 3.36,
    speed: 0.19,
    floatAmp: 4.5,
    floatFreq: 0.68,
    floatPhase: 4.6,
    kicker: "APPROACH",
    textPrefix: "Design × ",
    textAccent: "Tech",
  },
  {
    id: "skill-uiux-figma",
    type: "skill",
    ring: 1,
    angle: 4.92,
    speed: 0.19,
    floatAmp: 5.5,
    floatFreq: 0.78,
    floatPhase: 0.2,
    index: "03",
    label: "UI/UX · Figma",
  },

  // --- Lower body ring ---
  {
    id: "skill-video-editing",
    type: "skill",
    ring: 2,
    angle: 0.55,
    speed: 0.145,
    floatAmp: 4,
    floatFreq: 0.66,
    floatPhase: 1.7,
    index: "04",
    label: "Video Editing",
  },
  {
    id: "music-soundscapes",
    type: "music",
    ring: 2,
    angle: 2.65,
    speed: 0.145,
    floatAmp: 5,
    floatFreq: 0.7,
    floatPhase: 3.4,
    kicker: "SOUNDTRACK",
    title: "Natural Soundscapes",
    progress: 74,
  },
  {
    id: "identity-creative-dir",
    type: "identity",
    ring: 2,
    angle: 4.72,
    speed: 0.145,
    floatAmp: 4,
    floatFreq: 0.74,
    floatPhase: 5.1,
    kicker: "CRAFT",
    textPrefix: "Creative ",
    textAccent: "Direction",
  },
];

// Compact mobile subset keeps the phone hero crisp, legible, and uncrowded
const MOBILE_VISIBLE_IDS = new Set([
  "identity-build-create",
  "music-late-night",
  "skill-react",
  "skill-uiux-figma",
  "skill-video-editing",
  "music-soundscapes",
]);

function AudioIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M6.5 11.8V4.2l6-1.2v7.6"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="4.8" cy="12" r="1.7" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="10.8" cy="10.8" r="1.7" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export default function PortraitOrbit({ heroRef, portraitRef }) {
  const itemRefs = useRef([]);
  const trackRefs = useRef([]);
  const setHoveredRef = useRef(null);

  useEffect(() => {
    const heroEl = heroRef?.current;
    const portraitEl = portraitRef?.current;
    if (!heroEl || !portraitEl) return;

    const finePointerMQ = window.matchMedia("(min-width: 700px) and (pointer: fine)");
    const compactMQ = window.matchMedia("(max-width: 699px)");
    const reducedMQ = window.matchMedia("(prefers-reduced-motion: reduce)");

    // Mutable physics state kept outside React renders for silky 60fps updates
    const state = {
      rafId: 0,
      lastTime: 0,
      elapsed: 0,
      active: heroEl.dataset.floating === "true",
      inView: true,
      fade: 0,
      globalSpeed: 1,
      portraitHovered: false,
      hoveredIndex: -1,
      angles: ORBIT_ITEMS.map((item) => item.angle),
      focus: ORBIT_ITEMS.map(() => 0),
      depths: ORBIT_ITEMS.map(() => ""),
      heroRect: { left: 0, top: 0, width: 1, height: 1 },
      portraitRect: { cx: 0, top: 0, width: 1, height: 1 },
    };

    const measure = () => {
      const hr = heroEl.getBoundingClientRect();
      const pr = portraitEl.getBoundingClientRect();
      state.heroRect = {
        left: hr.left,
        top: hr.top,
        width: hr.width || 1,
        height: hr.height || 1,
      };
      state.portraitRect = {
        cx: pr.left - hr.left + pr.width * 0.5,
        top: pr.top - hr.top,
        width: pr.width || 1,
        height: pr.height || 1,
      };
    };

    const applyStaticReduced = () => {
      measure();
      const { cx, top, width, height } = state.portraitRect;
      const isCompact = compactMQ.matches;
      const staticSlots = [
        { side: -1, y: 0.24 },
        { side: 1, y: 0.22 },
        { side: -1, y: 0.49 },
        { side: 1, y: 0.51 },
        { side: -1, y: 0.76 },
        { side: 1, y: 0.75 },
      ];
      let slotIdx = 0;
      ORBIT_ITEMS.forEach((item, i) => {
        const el = itemRefs.current[i];
        if (!el) return;
        const show = (!isCompact || MOBILE_VISIBLE_IDS.has(item.id)) && slotIdx < staticSlots.length;
        if (!show) {
          el.style.opacity = "0";
          el.style.pointerEvents = "none";
          return;
        }
        const slot = staticSlots[slotIdx++];
        const offsetX = slot.side * (width * (isCompact ? 0.62 : 0.78));
        const y = top + height * slot.y;
        el.style.zIndex = "3";
        el.style.opacity = "0.94";
        el.dataset.depth = "front";
        el.dataset.interactive = "false";
        el.style.transform = `translate3d(${(cx + offsetX).toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${isCompact ? 0.92 : 1})`;
      });
    };

    const positionTracks = (fade) => {
      const { cx, top, width, height } = state.portraitRect;
      const isCompact = compactMQ.matches;
      const maxRx = Math.max(96, state.heroRect.width * 0.46 - 56);
      RINGS.forEach((ring, idx) => {
        const track = trackRefs.current[idx];
        if (!track) return;
        const rawRx = width * (isCompact ? ring.rxRatio * 1.12 : ring.rxRatio);
        const rx = isCompact ? Math.min(rawRx, maxRx) : rawRx;
        const ry = height * (isCompact ? ring.ryRatio * 0.95 : ring.ryRatio);
        const cy = top + height * ring.yRatio;
        track.style.width = `${(rx * 2).toFixed(1)}px`;
        track.style.height = `${(ry * 2).toFixed(1)}px`;
        track.style.opacity = (fade * (isCompact ? 0.45 : 0.78)).toFixed(3);
        track.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${ring.tiltZ}deg)`;
      });
    };

    const renderFrame = (now) => {
      state.rafId = 0;
      if (reducedMQ.matches) {
        applyStaticReduced();
        return;
      }

      const dt = state.lastTime ? Math.min(0.05, (now - state.lastTime) / 1000) : 0.016;
      state.lastTime = now;
      state.elapsed += dt;

      const shouldRun = state.active && state.inView && heroEl.getAttribute("aria-hidden") !== "true";
      const targetFade = shouldRun ? 1 : 0;
      const fadeRate = targetFade > state.fade ? 3.4 : 4.2;
      state.fade += (targetFade - state.fade) * (1 - Math.exp(-fadeRate * dt));

      // Smoothly slow down entire system to ~35% while hovering the portrait/body
      const targetSpeed = finePointerMQ.matches && state.portraitHovered ? 0.35 : 1;
      state.globalSpeed += (targetSpeed - state.globalSpeed) * (1 - Math.exp(-5.0 * dt));

      // When faded out completely and inactive, halt the animation loop to save CPU/GPU
      if (!shouldRun && state.fade < 0.005) {
        state.fade = 0;
        positionTracks(0);
        for (let i = 0; i < ORBIT_ITEMS.length; i++) {
          const el = itemRefs.current[i];
          if (el) {
            el.style.opacity = "0";
            el.style.pointerEvents = "none";
          }
        }
        state.lastTime = 0;
        return;
      }

      const { cx, top, width, height } = state.portraitRect;
      const isCompact = compactMQ.matches;
      const allowHover = finePointerMQ.matches;
      const maxRx = Math.max(92, state.heroRect.width * 0.46 - 58);
      const expansion = 0.84 + 0.16 * state.fade;

      positionTracks(state.fade);

      for (let i = 0; i < ORBIT_ITEMS.length; i++) {
        const el = itemRefs.current[i];
        if (!el) continue;

        const item = ORBIT_ITEMS[i];
        if (isCompact && !MOBILE_VISIBLE_IDS.has(item.id)) {
          el.style.opacity = "0";
          el.style.pointerEvents = "none";
          continue;
        }

        const isHovered = allowHover && state.hoveredIndex === i;
        const targetFocus = isHovered ? 1 : 0;
        state.focus[i] += (targetFocus - state.focus[i]) * (1 - Math.exp(-7.5 * dt));
        const focus = state.focus[i];

        // Individual hovered item slows to ~10% of its normal orbital velocity
        const localSpeedFactor = 1 - 0.9 * focus;
        const ring = RINGS[item.ring];
        state.angles[i] += item.speed * ring.speedSign * state.globalSpeed * localSpeedFactor * dt;

        const theta = state.angles[i];
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        // 3D inclined ellipse anchored directly around the portrait box
        const rawRx = width * (isCompact ? ring.rxRatio * 1.12 : ring.rxRatio) * expansion;
        const rx = isCompact ? Math.min(rawRx, maxRx) : rawRx;
        const ry = height * (isCompact ? ring.ryRatio * 0.95 : ring.ryRatio) * expansion;
        const tiltRad = (ring.tiltZ * Math.PI) / 180;

        const baseX = cosT * rx;
        const baseY = sinT * ry;
        const rotX = baseX * Math.cos(tiltRad) - baseY * Math.sin(tiltRad);
        const rotY = baseX * Math.sin(tiltRad) + baseY * Math.cos(tiltRad);

        const floatY =
          Math.sin(state.elapsed * item.floatFreq + item.floatPhase) *
          item.floatAmp *
          (isCompact ? 0.55 : 1) *
          (1 - focus * 0.65);

        const x = cx + rotX;
        const y = top + height * ring.yRatio + rotY + floatY;
        const z = sinT * (isCompact ? ring.zDepth * 0.55 : ring.zDepth) + focus * 75;

        // Perspective depth mapping (0 = farthest back, 1 = closest front)
        const depthNorm = (sinT + 1) * 0.5;
        const baseScale = isCompact ? 0.68 + depthNorm * 0.30 : 0.72 + depthNorm * 0.34;
        const scale = baseScale + focus * 0.16;

        // Tangential cylinder curvature matching the curved glass reference
        const tangentRotY = clamp(cosT * -46 * (1 - focus * 0.78), -52, 52);
        const tiltAngleX = (isCompact ? 4 : 7) * (1 - focus * 0.75) * (sinT >= 0 ? 1 : -1);
        const rollZ = ring.tiltZ * 0.55 * (1 - focus * 0.8);

        // Layering behind portrait (z-index: 1) vs in front (z-index: 4)
        const isFront = sinT >= 0 || focus > 0.25;
        const depthTag = isFront ? "front" : "back";
        if (state.depths[i] !== depthTag) {
          state.depths[i] = depthTag;
          el.dataset.depth = depthTag;
        }
        el.style.zIndex = focus > 0.2 ? "4" : isFront ? "4" : "1";
        el.dataset.focused = focus > 0.2 ? "true" : "false";
        el.dataset.interactive = allowHover && state.fade > 0.35 ? "true" : "false";
        el.style.pointerEvents = allowHover && state.fade > 0.35 ? "auto" : "none";

        // Soften opacity slightly if an item glides squarely over the face center
        const relY = (y - top) / height;
        const absRelX = Math.abs(x - cx) / width;
        const faceMask =
          isFront && relY > 0.14 && relY < 0.38 && absRelX < 0.26
            ? 0.38 + (absRelX / 0.26) * 0.62
            : 1;

        const baseOpacity = isFront ? 0.78 + depthNorm * 0.2 : 0.28 + depthNorm * 0.32;
        const targetOpacity = Math.min(1, baseOpacity + focus * 0.32) * faceMask * state.fade;

        el.style.opacity = targetOpacity.toFixed(3);
        el.style.transform =
          `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) ` +
          `translate(-50%, -50%) ` +
          `perspective(920px) ` +
          `translateZ(${z.toFixed(1)}px) ` +
          `rotateY(${tangentRotY.toFixed(1)}deg) ` +
          `rotateX(${tiltAngleX.toFixed(1)}deg) ` +
          `rotateZ(${rollZ.toFixed(1)}deg) ` +
          `scale(${scale.toFixed(3)})`;
      }

      state.rafId = requestAnimationFrame(renderFrame);
    };

    const ensureLoop = () => {
      if (reducedMQ.matches) {
        applyStaticReduced();
        return;
      }
      if (!state.rafId) {
        state.lastTime = 0;
        state.rafId = requestAnimationFrame(renderFrame);
      }
    };

    const syncActive = () => {
      state.active = heroEl.dataset.floating === "true";
      if (state.active) {
        measure();
      }
      ensureLoop();
    };

    const onResize = () => {
      measure();
      if (reducedMQ.matches) {
        applyStaticReduced();
      } else if (state.active || state.fade > 0.01) {
        ensureLoop();
      }
    };

    const onPointerMove = (event) => {
      if (!finePointerMQ.matches) {
        state.portraitHovered = false;
        return;
      }
      const pr = portraitEl.getBoundingClientRect();
      // Check against the portrait's core torso/head column
      const insetX = pr.width * 0.16;
      const insetY = pr.height * 0.06;
      state.portraitHovered =
        event.clientX >= pr.left + insetX &&
        event.clientX <= pr.right - insetX &&
        event.clientY >= pr.top + insetY &&
        event.clientY <= pr.bottom - insetY;
    };

    const onPointerLeave = () => {
      state.portraitHovered = false;
      state.hoveredIndex = -1;
    };

    setHoveredRef.current = (idx) => {
      state.hoveredIndex = idx;
      if (state.active && state.inView) ensureLoop();
    };

    const mutationObserver = new MutationObserver(syncActive);
    mutationObserver.observe(heroEl, {
      attributes: true,
      attributeFilter: ["data-floating", "aria-hidden"],
    });

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        state.inView = entries[0]?.isIntersecting ?? true;
        if (state.inView) measure();
        ensureLoop();
      },
      { threshold: 0.01 }
    );
    intersectionObserver.observe(heroEl);

    measure();
    window.addEventListener("resize", onResize, { passive: true });
    heroEl.addEventListener("pointermove", onPointerMove, { passive: true });
    heroEl.addEventListener("pointerleave", onPointerLeave);
    reducedMQ.addEventListener("change", onResize);
    compactMQ.addEventListener("change", onResize);

    // Sync initial state (handles reload while scrolled partway down hero)
    syncActive();

    return () => {
      setHoveredRef.current = null;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      mutationObserver.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener("resize", onResize);
      heroEl.removeEventListener("pointermove", onPointerMove);
      heroEl.removeEventListener("pointerleave", onPointerLeave);
      reducedMQ.removeEventListener("change", onResize);
      compactMQ.removeEventListener("change", onResize);
    };
  }, [heroRef, portraitRef]);

  return (
    <div className="portrait-orbit-layer" aria-hidden="true">
      {RINGS.map((ring, idx) => (
        <span
          key={ring.id}
          ref={(el) => {
            trackRefs.current[idx] = el;
          }}
          className="orbit-ring-track"
        />
      ))}

      {ORBIT_ITEMS.map((item, idx) => (
        <div
          key={item.id}
          ref={(el) => {
            itemRefs.current[idx] = el;
          }}
          className={`orbit-card orbit-card--${item.type}`}
          data-depth="back"
          onPointerEnter={(e) => {
            if (e.pointerType !== "mouse") return;
            setHoveredRef.current?.(idx);
          }}
          onPointerLeave={() => {
            setHoveredRef.current?.(-1);
          }}
        >
          {item.type === "music" && (
            <>
              <div className="orbit-music-head">
                <span className="orbit-music-art">
                  <AudioIcon />
                </span>
                <div className="orbit-music-meta">
                  <span className="orbit-music-kicker">{item.kicker}</span>
                  <span className="orbit-music-title">{item.title}</span>
                </div>
              </div>
              <div className="orbit-music-bar">
                <i style={{ width: `${item.progress}%` }} />
                <b style={{ left: `${item.progress}%` }} />
              </div>
            </>
          )}

          {item.type === "skill" && (
            <>
              <span className="orbit-skill-index">{item.index}</span>
              <span className="orbit-skill-label">{item.label}</span>
            </>
          )}

          {item.type === "identity" && (
            <>
              <span className="orbit-identity-kicker">{item.kicker}</span>
              <span className="orbit-identity-text">
                {item.textPrefix}
                <em>{item.textAccent}</em>
              </span>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
