import {
  PORTRAIT_LEFT_EDGE,
  PORTRAIT_CROWN_EDGE,
  PORTRAIT_RIGHT_EDGE,
} from "../data/portraitContour";

/**
 * Real branching electric lightning renderer anchored to the exact extracted
 * contour of the isolated hero portrait cutout (never to the video rectangle).
 *
 * Uses a full-viewport canvas so secondary branches crack freely into the
 * obsidian frame without rectangular clipping.
 */

function readVideoTransform(videoEl) {
  let scale = 2.2;
  let originX = 0.52;
  let originY = 0.29;
  if (!videoEl || typeof window === "undefined") {
    return { scale, originX, originY };
  }
  const style = window.getComputedStyle(videoEl);
  const t = style.transform;
  if (t && t !== "none") {
    const m = t.match(/matrix\(([^)]+)\)/);
    if (m) {
      const parts = m[1].split(",").map(Number);
      if (Number.isFinite(parts[0]) && parts[0] > 0.1) {
        scale = parts[0];
      }
    }
  }
  const origin = style.transformOrigin;
  if (origin && videoEl.offsetWidth > 0 && videoEl.offsetHeight > 0) {
    const [ox, oy] = origin.split(" ").map(parseFloat);
    if (Number.isFinite(ox) && Number.isFinite(oy)) {
      originX = ox / videoEl.offsetWidth;
      originY = oy / videoEl.offsetHeight;
    }
  }
  return { scale, originX, originY };
}

function mapPointToViewport(u, v, rect, tx) {
  return {
    x: rect.left + (tx.originX + (u - tx.originX) * tx.scale) * rect.width,
    y: rect.top + (tx.originY + (v - tx.originY) * tx.scale) * rect.height,
  };
}

// Deterministic pseudo-random helper so each bolt looks crisp & organic across frames
function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Recursively subdivides a segment with perpendicular jitter to produce
 * natural jagged lightning forks rather than smooth curves or straight lines.
 */
function subdivideBolt(ax, ay, bx, by, depth, spread, rng, out) {
  if (depth <= 0) {
    out.push({ x: bx, y: by });
    return;
  }
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const offset = (rng() - 0.5) * 2 * spread;
  const mx = (ax + bx) * 0.5 + nx * offset;
  const my = (ay + by) * 0.5 + ny * offset;
  subdivideBolt(ax, ay, mx, my, depth - 1, spread * 0.54, rng, out);
  subdivideBolt(mx, my, bx, by, depth - 1, spread * 0.54, rng, out);
}

function buildPolylineBolt(waypoints, rng, depth = 4, baseSpread = 16) {
  const pts = [{ x: waypoints[0].x, y: waypoints[0].y }];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    const spread = Math.min(baseSpread, Math.max(5, segLen * 0.16));
    subdivideBolt(a.x, a.y, b.x, b.y, depth, spread, rng, pts);
  }
  return pts;
}

function spawnBranches(mainPts, rng, count, sideSign, maxLen, depth = 3) {
  const branches = [];
  if (mainPts.length < 6) return branches;
  for (let b = 0; b < count; b++) {
    const idx = Math.floor((0.12 + rng() * 0.72) * (mainPts.length - 1));
    const p0 = mainPts[idx];
    const pPrev = mainPts[Math.max(0, idx - 2)];
    const tx = p0.x - pPrev.x;
    const ty = p0.y - pPrev.y;
    const tLen = Math.hypot(tx, ty) || 1;
    // Outward normal away from the body contour so branches crack into dark air
    const nx = (-ty / tLen) * sideSign;
    const ny = (tx / tLen) * sideSign;
    const drift = (rng() - 0.35) * 0.7;
    const dirX = nx + (tx / tLen) * drift;
    const dirY = ny + (ty / tLen) * drift;
    const dLen = Math.hypot(dirX, dirY) || 1;
    const len = maxLen * (0.45 + rng() * 0.72);
    const ex = p0.x + (dirX / dLen) * len;
    const ey = p0.y + (dirY / dLen) * len;

    const pts = [{ x: p0.x, y: p0.y }];
    subdivideBolt(p0.x, p0.y, ex, ey, depth, Math.max(7, len * 0.2), rng, pts);
    branches.push({ pts, width: 0.55 + rng() * 0.35, alpha: 0.55 + rng() * 0.35 });

    // Occasional delicate tertiary twig
    if (rng() > 0.42 && pts.length > 5) {
      const mIdx = Math.floor(pts.length * (0.4 + rng() * 0.28));
      const m0 = pts[mIdx];
      const ang = Math.atan2(ey - p0.y, ex - p0.x) + (rng() > 0.5 ? 1 : -1) * (0.45 + rng() * 0.5);
      const tL = len * (0.34 + rng() * 0.24);
      const tPts = [{ x: m0.x, y: m0.y }];
      subdivideBolt(
        m0.x,
        m0.y,
        m0.x + Math.cos(ang) * tL,
        m0.y + Math.sin(ang) * tL,
        2,
        Math.max(4, tL * 0.22),
        rng,
        tPts
      );
      branches.push({ pts: tPts, width: 0.36, alpha: 0.45 });
    }
  }
  return branches;
}

function getVisibleContourPoints(rawEdge, rect, tx, vMin, vMax, sampleStep = 1) {
  const result = [];
  for (let i = 0; i < rawEdge.length; i += sampleStep) {
    const [u, v] = rawEdge[i];
    if (v >= vMin && v <= vMax) {
      result.push(mapPointToViewport(u, v, rect, tx));
    }
  }
  return result;
}

function strokeElectricPath(ctx, pts, widthScale, intensity, includeOuterGlow = true) {
  if (pts.length < 2 || intensity <= 0.01) return;

  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
  };

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // 1) Tight electric-blue ionized corona
  if (includeOuterGlow) {
    trace();
    ctx.strokeStyle = `rgba(98, 178, 255, ${(intensity * 0.29).toFixed(3)})`;
    ctx.lineWidth = 6.2 * widthScale;
    ctx.shadowColor = "rgba(130, 200, 255, 0.9)";
    ctx.shadowBlur = 15 * widthScale;
    ctx.stroke();
  }

  // 2) Bright cool-white inner filament
  trace();
  ctx.shadowColor = "rgba(190, 226, 255, 0.85)";
  ctx.shadowBlur = 6 * widthScale;
  ctx.strokeStyle = `rgba(210, 234, 255, ${(intensity * 0.78).toFixed(3)})`;
  ctx.lineWidth = 2.1 * widthScale;
  ctx.stroke();

  // 3) Razor-sharp pure white electric core
  trace();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(1, intensity * 0.92).toFixed(3)})`;
  ctx.lineWidth = 0.95 * widthScale;
  ctx.stroke();

  ctx.restore();
}

function drawContourRimLight(ctx, pts, intensity) {
  if (pts.length < 2 || intensity <= 0.01) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.shadowColor = "rgba(165, 215, 255, 0.9)";
  ctx.shadowBlur = 13;
  ctx.strokeStyle = `rgba(220, 239, 255, ${(intensity * 0.45).toFixed(3)})`;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.restore();
}

function buildStrike(kind, rect, tx, seed) {
  const rng = createRng(seed);
  const vTop = tx.originY - tx.originY / tx.scale + 0.015;
  const vBot = Math.min(0.98, tx.originY + (1 - tx.originY) / tx.scale - 0.02);

  // Use real extracted left, crown, and right contour arrays
  const leftFull = getVisibleContourPoints(PORTRAIT_LEFT_EDGE, rect, tx, vTop, vBot);
  const rightFull = getVisibleContourPoints(PORTRAIT_RIGHT_EDGE, rect, tx, vTop, vBot);
  const crownFull = getVisibleContourPoints(PORTRAIT_CROWN_EDGE, rect, tx, Math.max(0.14, vTop), vBot);

  if (leftFull.length < 4 || rightFull.length < 4) return null;

  const isCompact = rect.width < 220;
  const branchReach = isCompact ? 42 : Math.max(64, rect.width * 0.34);

  if (kind === "left-main") {
    // Runs from upper left shoulder -> neck -> ear/jaw -> hair crown (with slight outward offset)
    const slice = leftFull.slice(Math.floor(leftFull.length * 0.06), leftFull.length);
    const crownTail = crownFull.slice(0, Math.min(3, crownFull.length));
    const contourPts = [...slice, ...crownTail];
    const jittered = contourPts.map((p, idx) => ({
      x: p.x - (2 + Math.sin(idx * 0.9) * 3.5),
      y: p.y + (rng() - 0.5) * 3,
    }));
    const main = buildPolylineBolt(jittered.filter((_, i) => i % 2 === 0 || i === jittered.length - 1), rng, 3, isCompact ? 11 : 17);
    // Outward normal from bottom->top left edge points LEFT (sideSign = -1)
    const branches = spawnBranches(main, rng, isCompact ? 4 : 6, -1, branchReach, 3);
    // Add one sharp overhead skyward arc rising from the top of his hair
    const topPt = main[main.length - 1];
    const skyPts = [{ x: topPt.x, y: topPt.y }];
    subdivideBolt(topPt.x, topPt.y, topPt.x - branchReach * 0.55, topPt.y - branchReach * 0.95, 3, 18, rng, skyPts);
    branches.push({ pts: skyPts, width: 0.72, alpha: 0.85 });
    return { contourPts, main, branches, widthScale: 1.0 };
  }

  if (kind === "right-flicker") {
    // Right hair crown -> temple -> ear -> right shoulder/sleeve
    const crownStart = crownFull.slice(Math.max(0, crownFull.length - 3));
    const slice = rightFull.slice(0, Math.floor(rightFull.length * 0.88));
    const contourPts = [...crownStart, ...slice];
    const jittered = contourPts.map((p, idx) => ({
      x: p.x + (2.5 + Math.cos(idx * 0.85) * 3.5),
      y: p.y + (rng() - 0.5) * 3,
    }));
    const main = buildPolylineBolt(jittered.filter((_, i) => i % 2 === 0 || i === jittered.length - 1), rng, 3, isCompact ? 10 : 15);
    const branches = spawnBranches(main, rng, isCompact ? 3 : 5, -1, branchReach * 0.88, 3);
    return { contourPts, main, branches, widthScale: 0.88 };
  }

  if (kind === "crown-crawl") {
    // Tight crackling corona jumping from left temple across hair crown to right ear
    const leftTop = leftFull.slice(Math.max(0, leftFull.length - 8));
    const rightTop = rightFull.slice(0, Math.min(8, rightFull.length));
    const contourPts = [...leftTop, ...crownFull, ...rightTop];
    const jittered = contourPts.map((p) => ({
      x: p.x + (rng() - 0.5) * 4,
      y: p.y - (3 + rng() * 5),
    }));
    const main = buildPolylineBolt(jittered.filter((_, i) => i % 2 === 0 || i === jittered.length - 1), rng, 3, 12);
    const branches = spawnBranches(main, rng, isCompact ? 2 : 4, -1, branchReach * 0.65, 2);
    return { contourPts, main, branches, widthScale: 0.72 };
  }

  // Short micro-arc along shoulder/neck during glitch transition
  const useLeft = seed % 2 === 0;
  const edge = useLeft ? leftFull : rightFull;
  const start = Math.floor(edge.length * (0.2 + rng() * 0.4));
  const end = Math.min(edge.length, start + Math.max(5, Math.floor(edge.length * 0.32)));
  const contourPts = edge.slice(start, end);
  if (contourPts.length < 3) return null;
  const main = buildPolylineBolt(contourPts, rng, 2, 10);
  const branches = spawnBranches(main, rng, 2, -1, branchReach * 0.5, 2);
  return { contourPts, main, branches, widthScale: 0.62 };
}

/**
 * Timed schedule aligned with CinematicIntro & CinematicIntroAudio:
 * t = 0.00s is when EntryTransition finishes.
 * - 0.48s: Strike 1 (main left silhouette branch + rim light, synced to thunder crack)
 * - 0.59s: Strike 2 (right hair/shoulder branch, synced to audio micro-flicker)
 * - 0.70s: Crown crawl across hair contour + secondary left re-strike
 * - 0.84–1.34s: Short sporadic glitch micro-arcs along the actual silhouette
 */
const STRIKE_SCHEDULE = [
  { start: 0.48, dur: 0.16, kind: "left-main", seed: 104729, peak: 0.87 },
  { start: 0.59, dur: 0.14, kind: "right-flicker", seed: 224737, peak: 0.80 },
  { start: 0.67, dur: 0.11, kind: "left-main", seed: 350377, peak: 0.59 },
  { start: 0.72, dur: 0.13, kind: "crown-crawl", seed: 479909, peak: 0.68 },
  { start: 0.88, dur: 0.075, kind: "micro", seed: 611953, peak: 0.54 },
  { start: 1.03, dur: 0.07, kind: "micro", seed: 746773, peak: 0.50 },
  { start: 1.18, dur: 0.065, kind: "right-flicker", seed: 882377, peak: 0.39 },
  { start: 1.32, dur: 0.055, kind: "micro", seed: 999983, peak: 0.31 },
];

export class PortraitLightningController {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext("2d") : null;
    this.rafId = 0;
    this.startTime = 0;
    this.stopped = false;
    this.strikesCache = new Map();
    this.lastRectKey = "";
  }

  resize() {
    if (!this.canvas || !this.ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    if (this.canvas.width !== Math.round(vw * dpr) || this.canvas.height !== Math.round(vh * dpr)) {
      this.canvas.width = Math.round(vw * dpr);
      this.canvas.height = Math.round(vh * dpr);
      this.canvas.style.width = `${vw}px`;
      this.canvas.style.height = `${vh}px`;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  start(originTimeMs) {
    if (!this.canvas || !this.ctx) return;
    this.stop();
    this.stopped = false;
    this.startTime = originTimeMs ?? performance.now();
    this.resize();
    this.strikesCache.clear();
    this.rafId = requestAnimationFrame(this._frame);
  }

  _getMetrics() {
    const cam = document.querySelector(".portrait-camera");
    const vid = document.querySelector(".hero-portrait-video");
    if (!cam) return null;
    const rect = cam.getBoundingClientRect();
    const tx = readVideoTransform(vid);
    const key = `${rect.left.toFixed(1)},${rect.top.toFixed(1)},${rect.width.toFixed(1)},${rect.height.toFixed(1)},${tx.scale.toFixed(3)}`;
    if (key !== this.lastRectKey) {
      this.lastRectKey = key;
      this.strikesCache.clear();
    }
    return { rect, tx };
  }

  _frame = (now) => {
    if (this.stopped || !this.ctx) return;
    const elapsed = (now - this.startTime) / 1000;

    if (elapsed > 1.5) {
      this.clear();
      this.rafId = 0;
      return;
    }

    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    this.ctx.clearRect(0, 0, vw, vh);

    const metrics = this._getMetrics();
    if (metrics) {
      const { rect, tx } = metrics;
      this.ctx.globalCompositeOperation = "screen";

      for (let i = 0; i < STRIKE_SCHEDULE.length; i++) {
        const s = STRIKE_SCHEDULE[i];
        const local = elapsed - s.start;
        if (local < 0 || local > s.dur) continue;

        const progress = local / s.dur;
        // Sharp attack -> brief crack flicker -> fast organic fade-out
        const flicker =
          progress < 0.16
            ? progress / 0.16
            : progress < 0.34
            ? 0.62
            : progress < 0.48
            ? 0.94
            : Math.pow(1 - (progress - 0.48) / 0.52, 1.55);
        const intensity = flicker * s.peak;
        if (intensity <= 0.03) continue;

        let bolt = this.strikesCache.get(i);
        if (bolt === undefined) {
          bolt = buildStrike(s.kind, rect, tx, s.seed);
          this.strikesCache.set(i, bolt);
        }
        if (!bolt) continue;

        // Subtle rim illumination strictly along the struck segment of the real silhouette
        drawContourRimLight(this.ctx, bolt.contourPts, intensity);

        // Animate leading-edge reveal along the contour during the first 20% of the strike
        const revealFrac = Math.min(1, progress / 0.22);
        const mainCount = Math.max(2, Math.round(bolt.main.length * revealFrac));
        const visibleMain = bolt.main.slice(0, mainCount);

        strokeElectricPath(this.ctx, visibleMain, bolt.widthScale, intensity, true);

        if (revealFrac > 0.45) {
          const branchFade = Math.min(1, (revealFrac - 0.45) / 0.4);
          for (let b = 0; b < bolt.branches.length; b++) {
            const br = bolt.branches[b];
            strokeElectricPath(
              this.ctx,
              br.pts,
              bolt.widthScale * br.width,
              intensity * br.alpha * branchFade,
              br.width > 0.5
            );
          }
        }
      }

      this.ctx.globalCompositeOperation = "source-over";
    }

    this.rafId = requestAnimationFrame(this._frame);
  };

  clear() {
    if (!this.ctx || !this.canvas) return;
    this.ctx.clearRect(0, 0, window.innerWidth || this.canvas.width, window.innerHeight || this.canvas.height);
  }

  stop() {
    this.stopped = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.clear();
  }
}
