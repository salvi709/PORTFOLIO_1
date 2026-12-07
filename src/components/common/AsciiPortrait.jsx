import React, { useEffect, useRef, useState } from "react";
import "../../styles/ascii-portrait.css";

// Ordered ASCII density ramp tuned for photographic portrait clarity
const ASCII_RAMP = " .,:;-=+*#%@";

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Segments the studio background connected to the outer borders of the cropped portrait
 * using a fast BFS flood-fill, returning an alpha mask canvas (0 = background, 255 = person).
 * Keeps bright internal features (watch dial, skin highlights) 100% intact.
 */
function buildSubjectMaskCanvas(photoCanvas, width, height) {
  const mw = Math.max(120, Math.min(360, Math.round(width)));
  const mh = Math.max(150, Math.min(450, Math.round(height)));

  const sampleCanvas = document.createElement("canvas");
  sampleCanvas.width = mw;
  sampleCanvas.height = mh;
  const sCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  if (!sCtx) return null;

  sCtx.drawImage(photoCanvas, 0, 0, mw, mh);
  const { data } = sCtx.getImageData(0, 0, mw, mh);

  const total = mw * mh;
  const lum = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    lum[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
  }

  // Border-connected flood fill for the bright studio background (~221-234 lum)
  const bgThresh = 216;
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x, y) => {
    const idx = y * mw + x;
    if (!isBg[idx] && lum[idx] >= bgThresh) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < mw; x++) {
    trySeed(x, 0);
    trySeed(x, mh - 1);
  }
  for (let y = 0; y < mh; y++) {
    trySeed(0, y);
    trySeed(mw - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % mw;
    const y = (idx - x) / mw;

    if (x > 0) {
      const n = idx - 1;
      if (!isBg[n] && lum[n] >= bgThresh) {
        isBg[n] = 1;
        queue[tail++] = n;
      }
    }
    if (x < mw - 1) {
      const n = idx + 1;
      if (!isBg[n] && lum[n] >= bgThresh) {
        isBg[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = idx - mw;
      if (!isBg[n] && lum[n] >= bgThresh) {
        isBg[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y < mh - 1) {
      const n = idx + mw;
      if (!isBg[n] && lum[n] >= bgThresh) {
        isBg[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  // Convert binary BFS region into soft anti-aliased alpha mask along silhouette edges
  const alphaImg = sCtx.createImageData(mw, mh);
  const out = alphaImg.data;
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const idx = y * mw + x;
      let fgScore = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= mh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= mw) continue;
          fgScore += isBg[ny * mw + nx] ? 0 : 1;
          count++;
        }
      }
      // Inside subject = 1; right on edge = smooth average; outside = 0
      const baseAlpha = isBg[idx] ? 0 : fgScore / count;
      const a = Math.round(Math.max(0, Math.min(1, baseAlpha)) * 255);
      const p = idx * 4;
      out[p] = 255;
      out[p + 1] = 255;
      out[p + 2] = 255;
      out[p + 3] = a;
    }
  }
  sCtx.putImageData(alphaImg, 0, 0);

  // Upscale smoothly to exact display size for crisp silhouette contours
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = Math.max(1, Math.round(width));
  maskCanvas.height = Math.max(1, Math.round(height));
  const mCtx = maskCanvas.getContext("2d");
  if (!mCtx) return null;
  mCtx.imageSmoothingEnabled = true;
  mCtx.imageSmoothingQuality = "high";
  mCtx.drawImage(sampleCanvas, 0, 0, maskCanvas.width, maskCanvas.height);

  return maskCanvas;
}

/**
 * Pre-renders the entire aligned ASCII twin of the photograph, clipped strictly
 * to the person's cutout mask. Zero per-frame character displacement or jitter.
 */
function buildAsciiLayer(img, width, height, dpr) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);

  // Compute exact object-fit: cover + object-position: center source rectangle
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }

  // 1. Cropped reference photo canvas at logical display size
  const photoCanvas = document.createElement("canvas");
  photoCanvas.width = Math.max(1, Math.round(w));
  photoCanvas.height = Math.max(1, Math.round(h));
  const pCtx = photoCanvas.getContext("2d");
  if (!pCtx) return null;
  pCtx.drawImage(img, sx, sy, sw, sh, 0, 0, photoCanvas.width, photoCanvas.height);

  // 2. Build pixel-accurate person silhouette alpha mask
  const maskCanvas = buildSubjectMaskCanvas(photoCanvas, w, h);
  if (!maskCanvas) return null;

  // 3. Sample cell grid directly from the exact same cover crop
  const cellW = w < 300 ? 6.5 : 7.25;
  const cellH = cellW * 1.18;
  const cols = Math.max(16, Math.round(w / cellW));
  const rows = Math.max(20, Math.round(h / cellH));
  const exactCellW = w / cols;
  const exactCellH = h / rows;

  const gridCanvas = document.createElement("canvas");
  gridCanvas.width = cols;
  gridCanvas.height = rows;
  const gCtx = gridCanvas.getContext("2d", { willReadFrequently: true });
  if (!gCtx) return null;
  gCtx.drawImage(photoCanvas, 0, 0, cols, rows);
  const { data } = gCtx.getImageData(0, 0, cols, rows);

  // 4. Render aligned HiDPI ASCII portrait onto offscreen layer
  const asciiCanvas = document.createElement("canvas");
  asciiCanvas.width = Math.max(1, Math.round(w * dpr));
  asciiCanvas.height = Math.max(1, Math.round(h * dpr));
  const aCtx = asciiCanvas.getContext("2d");
  if (!aCtx) return null;

  aCtx.save();
  aCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Subtle dark editorial surface beneath ASCII characters inside the subject silhouette
  aCtx.fillStyle = "rgba(8, 7, 13, 0.94)";
  aCtx.fillRect(0, 0, w, h);

  // Portfolio pink-to-purple gradient aligned diagonally across the portrait
  const pinkPurpleGrad = aCtx.createLinearGradient(0, 0, w * 0.9, h);
  pinkPurpleGrad.addColorStop(0, "#FF3CAC");
  pinkPurpleGrad.addColorStop(0.5, "#D946EF");
  pinkPurpleGrad.addColorStop(1, "#7928CA");

  const fontSize = Math.max(7, exactCellH * 0.94);
  aCtx.font = `600 ${fontSize.toFixed(2)}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  aCtx.textAlign = "center";
  aCtx.textBaseline = "middle";

  const total = cols * rows;
  const rawLum = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    rawLum[i] = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
  }

  const rampMax = ASCII_RAMP.length - 1;
  for (let r = 0; r < rows; r++) {
    const py = (r + 0.5) * exactCellH;
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const lRaw = rawLum[idx];

      // Subtle contrast + local edge emphasis so facial contours & shirt folds stay sharp
      const lContrast = Math.max(0, Math.min(1, (lRaw - 0.5) * 1.18 + 0.5));
      const left = rawLum[r * cols + Math.max(0, c - 1)];
      const right = rawLum[r * cols + Math.min(cols - 1, c + 1)];
      const up = rawLum[Math.max(0, r - 1) * cols + c];
      const down = rawLum[Math.min(rows - 1, r + 1) * cols + c];
      const edge = Math.min(1, (Math.abs(right - left) + Math.abs(down - up)) * 1.75);

      const level = Math.max(0.08, Math.min(1, lContrast * 0.88 + edge * 0.34));
      const glyphIdx = Math.max(1, Math.min(rampMax, Math.round(level * rampMax)));
      const ch = ASCII_RAMP[glyphIdx];

      const px = (c + 0.5) * exactCellW;

      if (lContrast > 0.72) {
        aCtx.globalAlpha = 0.88 + lContrast * 0.12;
        aCtx.fillStyle = "#F5C2FA";
      } else if (lContrast < 0.18) {
        aCtx.globalAlpha = 0.32 + edge * 0.42;
        aCtx.fillStyle = "#A855F7";
      } else {
        aCtx.globalAlpha = 0.54 + lContrast * 0.42 + edge * 0.12;
        aCtx.fillStyle = pinkPurpleGrad;
      }

      aCtx.fillText(ch, px, py);
    }
  }

  // Strictly clip the entire ASCII layer to the person cutout silhouette
  aCtx.globalAlpha = 1;
  aCtx.globalCompositeOperation = "destination-in";
  aCtx.drawImage(maskCanvas, 0, 0, w, h);
  aCtx.restore();

  return asciiCanvas;
}

const RADIAL_STOPS = 12;
const RADIAL_FALLOFF = Array.from({ length: RADIAL_STOPS + 1 }, (_, i) =>
  Math.pow(1 - smoothstep(0.06, 1, i / RADIAL_STOPS), 1.4)
);

export default function AsciiPortrait({ containerRef, imgRef }) {
  const canvasRef = useRef(null);
  const layerRef = useRef({
    asciiCanvas: null,
    width: 0,
    height: 0,
    dpr: 1,
    nearViewport: false,
  });
  const stateRef = useRef({
    active: false,
    alpha: 0,
    targetX: 0,
    targetY: 0,
    curX: 0,
    curY: 0,
    rafId: 0,
    reducedMotion: false,
    touchActive: false,
  });

  const [isCoarseTouchActive, setIsCoarseTouchActive] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    const img = imgRef.current;
    const canvas = canvasRef.current;
    if (!container || !img || !canvas) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    stateRef.current.reducedMotion = mq.matches;
    const onMqChange = (e) => {
      stateRef.current.reducedMotion = e.matches;
    };
    mq.addEventListener("change", onMqChange);

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return () => mq.removeEventListener("change", onMqChange);
    }

    let idleHandle = 0;
    let resizeTimer = 0;
    let cancelled = false;

    const cancelPendingBuild = () => {
      if (idleHandle) {
        if (typeof window.cancelIdleCallback === "function") {
          window.cancelIdleCallback(idleHandle);
        } else {
          clearTimeout(idleHandle);
        }
        idleHandle = 0;
      }
    };

    const rebuildLayer = (immediate = false) => {
      if (cancelled) return;
      const imgRect = img.getBoundingClientRect();
      const width = imgRect.width || container.clientWidth;
      const height = imgRect.height || container.clientHeight;
      if (width < 2 || height < 2) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(width * dpr));
      const targetH = Math.max(1, Math.round(height * dpr));

      if (
        layerRef.current.asciiCanvas &&
        Math.abs(layerRef.current.width - width) < 1 &&
        Math.abs(layerRef.current.height - height) < 1 &&
        layerRef.current.dpr === dpr
      ) {
        return;
      }

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      layerRef.current.width = width;
      layerRef.current.height = height;
      layerRef.current.dpr = dpr;

      if (!img.complete || img.naturalWidth === 0) return;
      if (!immediate && !layerRef.current.nearViewport && !stateRef.current.active) return;

      const runBuild = () => {
        idleHandle = 0;
        if (cancelled || !img.complete || img.naturalWidth === 0) return;
        layerRef.current.asciiCanvas = buildAsciiLayer(img, width, height, dpr);
        if (stateRef.current.active || stateRef.current.alpha > 0.01) wake();
      };

      cancelPendingBuild();
      if (immediate || stateRef.current.active) {
        runBuild();
      } else if (typeof window.requestIdleCallback === "function") {
        idleHandle = window.requestIdleCallback(runBuild, { timeout: 600 });
      } else {
        idleHandle = window.setTimeout(runBuild, 32);
      }
    };

    const ensureLayerReady = () => {
      if (!layerRef.current.asciiCanvas) {
        rebuildLayer(true);
      }
    };

    const drawFrame = () => {
      const s = stateRef.current;
      const { asciiCanvas, width, height, dpr } = layerRef.current;
      s.rafId = 0;

      const targetAlpha = s.active ? 1 : 0;
      if (s.reducedMotion) {
        s.alpha = targetAlpha;
        s.curX = s.targetX;
        s.curY = s.targetY;
      } else {
        s.alpha += (targetAlpha - s.alpha) * (s.active ? 0.16 : 0.12);
        s.curX += (s.targetX - s.curX) * 0.22;
        s.curY += (s.targetY - s.curY) * 0.22;
      }

      if (!width || !height || !asciiCanvas) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (s.alpha > 0.006) {
        ctx.globalCompositeOperation = "source-over";
        ctx.drawImage(asciiCanvas, 0, 0, width, height);

        const radius = Math.min(width, height) * 0.36;
        const radialMask = ctx.createRadialGradient(
          s.curX,
          s.curY,
          0,
          s.curX,
          s.curY,
          radius
        );

        for (let i = 0; i <= RADIAL_STOPS; i++) {
          radialMask.addColorStop(
            i / RADIAL_STOPS,
            `rgba(255, 255, 255, ${(RADIAL_FALLOFF[i] * s.alpha).toFixed(3)})`
          );
        }

        ctx.globalCompositeOperation = "destination-in";
        ctx.fillStyle = radialMask;
        ctx.fillRect(0, 0, width, height);
      }

      ctx.restore();

      const dx = Math.abs(s.targetX - s.curX);
      const dy = Math.abs(s.targetY - s.curY);
      const da = Math.abs(targetAlpha - s.alpha);
      const needsMoreFrames =
        !s.reducedMotion && (dx > 0.2 || dy > 0.2 || da > 0.008);

      if (needsMoreFrames) {
        s.rafId = window.requestAnimationFrame(drawFrame);
      } else {
        s.alpha = targetAlpha;
        s.curX = s.targetX;
        s.curY = s.targetY;
        if (!s.active) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      }
    };

    const wake = () => {
      if (!stateRef.current.rafId) {
        stateRef.current.rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const getImageCoords = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(rect.width, clientX - rect.left)),
        y: Math.max(0, Math.min(rect.height, clientY - rect.top)),
      };
    };

    const onPointerEnter = (e) => {
      if (e.pointerType === "touch") return;
      ensureLayerReady();
      const { x, y } = getImageCoords(e.clientX, e.clientY);
      const s = stateRef.current;
      s.targetX = x;
      s.targetY = y;
      if (s.alpha < 0.02) {
        s.curX = x;
        s.curY = y;
      }
      s.active = true;
      wake();
    };

    const onPointerMove = (e) => {
      if (e.pointerType === "touch") return;
      ensureLayerReady();
      const { x, y } = getImageCoords(e.clientX, e.clientY);
      const s = stateRef.current;
      s.targetX = x;
      s.targetY = y;
      if (!s.active) {
        s.curX = x;
        s.curY = y;
        s.active = true;
      }
      wake();
    };

    const onPointerLeave = (e) => {
      if (e.pointerType === "touch") return;
      stateRef.current.active = false;
      wake();
    };

    const onPointerUp = (e) => {
      if (e.pointerType !== "touch") return;
      ensureLayerReady();
      const s = stateRef.current;
      const { x, y } = getImageCoords(e.clientX, e.clientY);
      if (s.touchActive) {
        s.touchActive = false;
        s.active = false;
        setIsCoarseTouchActive(false);
      } else {
        s.touchActive = true;
        s.targetX = x;
        s.targetY = y;
        s.curX = x;
        s.curY = y;
        s.active = true;
        setIsCoarseTouchActive(true);
      }
      wake();
    };

    const onImgLoad = () => {
      rebuildLayer(false);
    };

    if (!img.complete || img.naturalWidth === 0) {
      img.addEventListener("load", onImgLoad);
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          layerRef.current.nearViewport = true;
          rebuildLayer(false);
          io.disconnect();
        }
      },
      { rootMargin: "350px 0px" }
    );
    io.observe(container);

    const ro = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        rebuildLayer(false);
      }, 120);
    });
    ro.observe(img);

    container.classList.add("portrait-mat--interactive");
    container.addEventListener("pointerenter", onPointerEnter);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerleave", onPointerLeave);
    container.addEventListener("pointerup", onPointerUp);

    return () => {
      cancelled = true;
      cancelPendingBuild();
      clearTimeout(resizeTimer);
      mq.removeEventListener("change", onMqChange);
      img.removeEventListener("load", onImgLoad);
      io.disconnect();
      ro.disconnect();
      container.classList.remove("portrait-mat--interactive");
      container.removeEventListener("pointerenter", onPointerEnter);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerleave", onPointerLeave);
      container.removeEventListener("pointerup", onPointerUp);
      if (stateRef.current.rafId) {
        window.cancelAnimationFrame(stateRef.current.rafId);
        stateRef.current.rafId = 0;
      }
    };
  }, [containerRef, imgRef]);

  return (
    <>
      <canvas ref={canvasRef} className="ascii-portrait-canvas" aria-hidden="true" />
      <span
        className={`ascii-touch-cue ${isCoarseTouchActive ? "ascii-touch-cue--hidden" : ""}`}
        aria-hidden="true"
      >
        Tap portrait · ASCII
      </span>
    </>
  );
}
