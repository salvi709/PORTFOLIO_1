import React, { useEffect, useRef } from "react";

/**
 * Editorial Kinetic Background Grid
 * - Visible from page top through the "Also Human" section (#about)
 * - Gradually dissolves after "Also Human" with a smooth ease-out vertical opacity gradient
 * - Gentle, diffused neon pink-to-purple (#FF3CAC -> #D946EF -> #7928CA) cursor interaction
 * - Uses pre-allocated Float32Array coordinate buffers & static fast-path when idle
 */
export default function InteractiveGrid() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const media = matchMedia(
      "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)"
    );

    const CELL_SIZE = 48;
    const INFLUENCE_RADIUS = 150;
    const INFLUENCE_SQ = INFLUENCE_RADIUS * INFLUENCE_RADIUS;
    const MAX_WARP = 6;
    const LERP_SPEED = 0.08;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let cols = 2;
    let rows = 2;
    let cellW = 48;
    let cellH = 48;
    let ptsX = new Float32Array(0);
    let ptsY = new Float32Array(0);
    let pinFactors = new Float32Array(0);
    let raf = 0;

    let isLight = document.documentElement.getAttribute("data-theme") === "light";
    let aboutEl = document.getElementById("about");

    const mouse = { x: -9999, y: -9999 };
    const targetMouse = { x: -9999, y: -9999 };
    let cursorAlpha = 0;
    let targetCursorAlpha = 0;
    let lastMoveTime = 0;

    const ripples = [];
    let isMoving = false;
    let activeHold = 0;
    let lastFadeVisible = true;
    let lastFadeStart = height + 200;
    let scrollRaf = 0;

    const getFadeBounds = () => {
      if (!aboutEl || !aboutEl.isConnected) {
        aboutEl = document.getElementById("about");
      }
      if (!aboutEl) return { start: height + 200, end: height + 600, visible: true };
      const rect = aboutEl.getBoundingClientRect();
      const start = rect.bottom - 40;
      const end = start + 480;
      return { start, end, visible: end > 0 };
    };

    const allocateGridBuffers = () => {
      cols = Math.max(2, Math.ceil(width / CELL_SIZE)) + 1;
      rows = Math.max(2, Math.ceil(height / CELL_SIZE)) + 1;
      cellW = width / (cols - 1);
      cellH = height / (rows - 1);

      const count = rows * cols;
      if (ptsX.length !== count) {
        ptsX = new Float32Array(count);
        ptsY = new Float32Array(count);
        pinFactors = new Float32Array(count);
      }

      const edgeMargin = 1.6;
      for (let r = 0; r < rows; r++) {
        const rowPin = Math.min(r / edgeMargin, (rows - 1 - r) / edgeMargin, 1);
        const rowPinSq = rowPin * rowPin;
        const rowOffset = r * cols;
        for (let c = 0; c < cols; c++) {
          const colPin = Math.min(c / edgeMargin, (cols - 1 - c) / edgeMargin, 1);
          pinFactors[rowOffset + c] = colPin * colPin * rowPinSq;
        }
      }
    };

    const draw = (now) => {
      if (document.hidden) return;
      const fade = getFadeBounds();
      lastFadeVisible = fade.visible;
      lastFadeStart = fade.start;

      if (!fade.visible) {
        if (canvas.style.visibility !== "hidden") {
          canvas.style.visibility = "hidden";
        }
        return;
      }
      if (canvas.style.visibility !== "visible") {
        canvas.style.visibility = "visible";
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const lineBase = isLight
        ? "rgba(18, 18, 18, 0.07)"
        : "rgba(240, 240, 235, 0.08)";

      // Update ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i];
        const age = (now - r.born) / 1000;
        r.radius = Math.max(0, age * 300);
        r.opacity = Math.max(0, 1 - age * 1.5);
        if (r.opacity <= 0) ripples.splice(i, 1);
      }

      const canWarp = media.matches && cursorAlpha > 0.008 && mouse.x > -500 && mouse.y > -500;
      const hasRipples = ripples.length > 0;

      ctx.lineWidth = 0.75;
      ctx.strokeStyle = lineBase;

      if (!canWarp && !hasRipples) {
        // Fast static path: O(rows + cols) straight segments with zero trig/allocations
        ctx.beginPath();
        for (let r = 0; r < rows; r++) {
          const y = r * cellH;
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
        }
        for (let c = 0; c < cols; c++) {
          const x = c * cellW;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
        }
        ctx.stroke();

        // Landmark dots
        ctx.fillStyle = isLight ? "rgba(217, 70, 239, 0.16)" : "rgba(255, 60, 172, 0.22)";
        ctx.beginPath();
        for (let r = 0; r < rows; r += 4) {
          const y = r * cellH;
          for (let c = 0; c < cols; c += 4) {
            const x = c * cellW;
            ctx.moveTo(x + 1.0, y);
            ctx.arc(x, y, 1.0, 0, Math.PI * 2);
          }
        }
        ctx.fill();
      } else {
        // Interactive warped grid path using flat typed buffers
        for (let r = 0; r < rows; r++) {
          const gy = r * cellH;
          const rowOffset = r * cols;
          for (let c = 0; c < cols; c++) {
            const idx = rowOffset + c;
            const gx = c * cellW;
            const pinFactor = pinFactors[idx];

            let rx = 0;
            let ry = 0;
            if (hasRipples && pinFactor > 0) {
              for (let k = 0; k < ripples.length; k++) {
                const rip = ripples[k];
                const rdx = gx - rip.x;
                const rdy = gy - rip.y;
                const rdist = Math.hypot(rdx, rdy);
                const waveWidth = 40;
                const diff = rdist - rip.radius;
                if (Math.abs(diff) < waveWidth && rdist > 0) {
                  const strength = (1 - Math.abs(diff) / waveWidth) * rip.opacity * 6 * pinFactor;
                  const sign = diff < 0 ? 1 : -1;
                  const inv = (strength * sign) / rdist;
                  rx += rdx * inv;
                  ry += rdy * inv;
                }
              }
            }

            if (canWarp && pinFactor > 0) {
              const dx = gx - mouse.x;
              const dy = gy - mouse.y;
              const distSq = dx * dx + dy * dy;
              if (distSq > 0 && distSq < INFLUENCE_SQ) {
                const dist = Math.sqrt(distSq);
                const t = dist / INFLUENCE_RADIUS;
                const eased = (1 - t) * (1 - t) * Math.min(1, dist / 35);
                const inv = (eased * MAX_WARP * pinFactor) / dist;
                ptsX[idx] = gx - dx * inv + rx;
                ptsY[idx] = gy - dy * inv + ry;
                continue;
              }
            }

            ptsX[idx] = gx + rx;
            ptsY[idx] = gy + ry;
          }
        }

        // 1. Base grid
        ctx.beginPath();
        for (let r = 0; r < rows; r++) {
          const rowOffset = r * cols;
          ctx.moveTo(ptsX[rowOffset], ptsY[rowOffset]);
          for (let c = 1; c < cols; c++) {
            ctx.lineTo(ptsX[rowOffset + c], ptsY[rowOffset + c]);
          }
        }
        for (let c = 0; c < cols; c++) {
          ctx.moveTo(ptsX[c], ptsY[c]);
          for (let r = 1; r < rows; r++) {
            const idx = r * cols + c;
            ctx.lineTo(ptsX[idx], ptsY[idx]);
          }
        }
        ctx.stroke();

        // 2. Neon pink-to-purple radial cursor accent
        if (canWarp) {
          const minCol = Math.max(0, Math.floor((mouse.x - INFLUENCE_RADIUS) / cellW));
          const maxCol = Math.min(cols - 1, Math.ceil((mouse.x + INFLUENCE_RADIUS) / cellW));
          const minRow = Math.max(0, Math.floor((mouse.y - INFLUENCE_RADIUS) / cellH));
          const maxRow = Math.min(rows - 1, Math.ceil((mouse.y + INFLUENCE_RADIUS) / cellH));

          ctx.beginPath();
          for (let r = minRow; r <= maxRow; r++) {
            const rowOffset = r * cols;
            for (let c = minCol; c < maxCol; c++) {
              const idx = rowOffset + c;
              ctx.moveTo(ptsX[idx], ptsY[idx]);
              ctx.lineTo(ptsX[idx + 1], ptsY[idx + 1]);
            }
          }
          for (let c = minCol; c <= maxCol; c++) {
            for (let r = minRow; r < maxRow; r++) {
              const idx = r * cols + c;
              const next = idx + cols;
              ctx.moveTo(ptsX[idx], ptsY[idx]);
              ctx.lineTo(ptsX[next], ptsY[next]);
            }
          }

          const grad = ctx.createRadialGradient(
            mouse.x,
            mouse.y,
            0,
            mouse.x,
            mouse.y,
            INFLUENCE_RADIUS
          );

          const maxIntensity = isLight ? 0.28 : 0.34;
          const a0 = maxIntensity * cursorAlpha;

          grad.addColorStop(0, `rgba(255, 60, 172, ${a0.toFixed(3)})`);
          grad.addColorStop(0.25, `rgba(247, 37, 165, ${(a0 * 0.82).toFixed(3)})`);
          grad.addColorStop(0.50, `rgba(217, 70, 239, ${(a0 * 0.52).toFixed(3)})`);
          grad.addColorStop(0.75, `rgba(168, 85, 247, ${(a0 * 0.24).toFixed(3)})`);
          grad.addColorStop(0.92, `rgba(121, 40, 202, ${(a0 * 0.06).toFixed(3)})`);
          grad.addColorStop(1, "rgba(121, 40, 202, 0)");

          ctx.strokeStyle = grad;
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }

        // 3. Landmark module dots
        ctx.fillStyle = isLight ? "rgba(217, 70, 239, 0.16)" : "rgba(255, 60, 172, 0.22)";
        ctx.beginPath();
        for (let r = 0; r < rows; r += 4) {
          const rowOffset = r * cols;
          for (let c = 0; c < cols; c += 4) {
            const idx = rowOffset + c;
            const px = ptsX[idx];
            const py = ptsY[idx];
            ctx.moveTo(px + 1.0, py);
            ctx.arc(px, py, 1.0, 0, Math.PI * 2);
          }
        }
        ctx.fill();

        // 4. Ripple rings
        for (let k = 0; k < ripples.length; k++) {
          const rip = ripples[k];
          if (rip.radius > 0) {
            ctx.beginPath();
            ctx.arc(rip.x, rip.y, rip.radius, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(217, 70, 239, ${(rip.opacity * 0.18).toFixed(3)})`;
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }
      }

      // 5. Vertical opacity mask near end of "Also Human"
      if (fade.start < height) {
        ctx.save();
        ctx.globalCompositeOperation = "destination-in";
        const maskGrad = ctx.createLinearGradient(0, 0, 0, height);
        const s0 = Math.max(0, Math.min(1, fade.start / height));
        const s1 = Math.max(0, Math.min(1, fade.end / height));

        if (s0 > 0) maskGrad.addColorStop(0, "rgba(0,0,0,1)");
        maskGrad.addColorStop(s0, "rgba(0,0,0,1)");
        maskGrad.addColorStop(s0 + (s1 - s0) * 0.28, "rgba(0,0,0,0.80)");
        maskGrad.addColorStop(s0 + (s1 - s0) * 0.65, "rgba(0,0,0,0.25)");
        maskGrad.addColorStop(s1, "rgba(0,0,0,0)");
        if (s1 < 1) maskGrad.addColorStop(1, "rgba(0,0,0,0)");

        ctx.fillStyle = maskGrad;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    };

    const setSize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      allocateGridBuffers();
      draw(performance.now());
    };

    const animate = (now) => {
      if (document.hidden) {
        isMoving = false;
        raf = 0;
        return;
      }

      if (!media.matches) {
        draw(now);
        isMoving = false;
        raf = 0;
        return;
      }

      const dx = targetMouse.x - mouse.x;
      const dy = targetMouse.y - mouse.y;
      mouse.x += dx * LERP_SPEED;
      mouse.y += dy * LERP_SPEED;

      if (now - lastMoveTime > 1400 && targetCursorAlpha > 0) {
        targetCursorAlpha = 0;
      }
      cursorAlpha += (targetCursorAlpha - cursorAlpha) * 0.06;
      if (cursorAlpha < 0.002) cursorAlpha = 0;

      draw(now);

      const hasActiveRipples = ripples.length > 0;
      const isMovingMouse = Math.abs(dx) > 0.15 || Math.abs(dy) > 0.15;
      const isFading = cursorAlpha > 0.005;

      if (isMovingMouse || hasActiveRipples || isFading || activeHold > 0) {
        if (!isMovingMouse && !hasActiveRipples && !isFading) activeHold--;
        else activeHold = 2;
        raf = requestAnimationFrame(animate);
      } else {
        isMoving = false;
        raf = 0;
      }
    };

    const schedule = () => {
      if (!isMoving && !document.hidden) {
        isMoving = true;
        raf = requestAnimationFrame(animate);
      }
    };

    const onPointerMove = (e) => {
      if (!media.matches) return;
      targetMouse.x = e.clientX;
      targetMouse.y = e.clientY;
      targetCursorAlpha = 1;
      lastMoveTime = performance.now();
      schedule();
    };

    const onPointerLeave = () => {
      targetCursorAlpha = 0;
      targetMouse.x = -9999;
      targetMouse.y = -9999;
      schedule();
    };

    const onClick = (e) => {
      if (!media.matches) return;
      ripples.push({
        x: e.clientX,
        y: e.clientY,
        radius: 0,
        opacity: 0.8,
        born: performance.now(),
      });
      schedule();
    };

    const onScroll = () => {
      if (scrollRaf || document.hidden) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        if (isMoving) return;
        const fade = getFadeBounds();
        const inFadeZone = fade.start < height || lastFadeStart < height;
        if (fade.visible !== lastFadeVisible || inFadeZone) {
          draw(performance.now());
        }
      });
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        draw(performance.now());
      } else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
        isMoving = false;
      }
    };

    setSize();
    window.addEventListener("resize", setSize, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("click", onClick, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);

    const themeObserver = new MutationObserver(() => {
      const nextLight = document.documentElement.getAttribute("data-theme") === "light";
      if (nextLight !== isLight) {
        isLight = nextLight;
        draw(performance.now());
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      window.removeEventListener("resize", setSize);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("click", onClick);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      themeObserver.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="interactive-mesh"
      aria-hidden="true"
    />
  );
}
