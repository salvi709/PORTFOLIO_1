import * as THREE from "three";

/**
 * Procedural 3D paper/glass card geometry, bending GLSL shader, and studio environment
 * adapted directly from the ThreeUI `ThreeDPaper` (`3d-paper.html`) arc-length-conserving
 * `sheetPoint` integrator, Fresnel rim shader, and double-border `drawGlass` artwork.
 */

export const PAPER_WAVE_GLSL = /* glsl */ `
uniform float uTime, uBend, uWaveAmp, uPhase, uFreq, uTwist;
uniform vec2 uSize;

// Combines dynamic orbital C-curve wrap (strongest on side/rear transitions,
// relaxed flat when facing front) with the gentle hanging paper wave from ThreeDPaper.
float sTheta(float u, float v) {
  float centered = u - 0.5;
  float arc = centered * 2.15 * uBend * (0.86 + 0.24 * v);
  float breath = uWaveAmp * (0.14 + pow(u, 1.35)) * (0.55 + 0.52 * v)
               * sin(uFreq * u + uTwist * v + uTime * 0.55 + uPhase);
  return arc + breath;
}

float sThetaV(float u, float v) {
  float centered = u - 0.5;
  float dArc = centered * 2.15 * uBend * 0.24;
  float ph = uFreq * u + uTwist * v + uTime * 0.55 + uPhase;
  float a = uWaveAmp * (0.14 + pow(u, 1.35));
  float dBreath = a * (0.52 * sin(ph) + (0.55 + 0.52 * v) * cos(ph) * uTwist);
  return dArc + dBreath;
}

float sYoff(float u, float v) {
  float w = 1.0 - 0.45 * v;
  return 0.011 * uSize.y * sin(2.1 * u + uTime * 0.5 + uPhase) * (0.4 + 0.6 * uBend)
       + 0.007 * uSize.y * sin(3.3 * u - 1.4 * v + uTime * 0.68 + uPhase) * w;
}

float sYdU(float u, float v) {
  float w = 1.0 - 0.45 * v;
  return 0.0231 * uSize.y * cos(2.1 * u + uTime * 0.5 + uPhase) * (0.4 + 0.6 * uBend)
       + 0.0231 * uSize.y * cos(3.3 * u - 1.4 * v + uTime * 0.68 + uPhase) * w;
}

float sYdV(float u, float v) {
  float ph = 3.3 * u - 1.4 * v + uTime * 0.68 + uPhase;
  return 0.007 * uSize.y * (-1.4 * cos(ph) * (1.0 - 0.45 * v) - 0.45 * sin(ph));
}

// Arc-length-conserving integration from ThreeUI 3d-paper:
// as the card bends away, its silhouette pulls in physically instead of stretching.
void sheetPoint(vec2 q, out vec3 P, out vec3 NN) {
  float u = q.x;
  float v = q.y;
  float x = 0.0, z = 0.0, xe = 0.0, ze = 0.0;
  float dxv = 0.0, dzv = 0.0, dxe = 0.0, dze = 0.0;
  const int NS = 16;
  float h = 1.0 / float(NS);
  for (int i = 0; i < NS; i++) {
    float uu = (float(i) + 0.5) * h;
    float w = clamp((u - (uu - 0.5 * h)) / h, 0.0, 1.0);
    float th = sTheta(uu, v);
    float dt = sThetaV(uu, v);
    float c = cos(th);
    float sn = sin(th);
    xe += c * h;
    ze += sn * h;
    dxe += -sn * dt * h;
    dze += c * dt * h;
    x += c * h * w;
    z += sn * h * w;
    dxv += -sn * dt * h * w;
    dzv += c * dt * h * w;
  }
  float W = uSize.x;
  float H = uSize.y;
  float th0 = sTheta(u, v);
  // Negative Z curves the left & right edges naturally back toward the portrait center
  P = vec3((x - xe * 0.5) * W, (v - 0.5) * H + sYoff(u, v), -(z - ze * 0.5) * W);
  vec3 Tu = vec3(W * cos(th0), sYdU(u, v), -W * sin(th0));
  vec3 Tv = vec3((dxv - dxe * 0.5) * W, H + sYdV(u, v), -(dzv - dze * 0.5) * W);
  NN = normalize(cross(Tu, Tv));
}
`;

/**
 * Rounded rectangle helper (exact pattern from ThreeUI 3d-paper.html).
 */
function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Procedural studio equirectangular environment texture (adapted from ThreeUI 3d-paper.html)
 * tuned for the warm #f7f6f2 editorial light hero + crisp specular card rims.
 */
export function createStudioEnvironment(renderer) {
  const w = 512;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#edeae2");
  bg.addColorStop(0.45, "#a8a59e");
  bg.addColorStop(1, "#2a2a2d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const blob = (cx, cy, rx, ry, col, alpha) => {
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    rg.addColorStop(0, col.replace("A", String(alpha)));
    rg.addColorStop(1, col.replace("A", "0"));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.translate(-cx, -cy);
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(cx, cy, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Warm key softbox, cool daylight fill, and subtle neutral pearl bottom bounce
  // matching the light frosted glass cards of the 21st.dev Orbit Hero reference
  blob(w * 0.28, h * 0.24, 155, 110, "rgba(255,253,249,A)", 0.96);
  blob(w * 0.76, h * 0.34, 125, 96, "rgba(220,224,230,A)", 0.55);
  blob(w * 0.52, h * 0.85, 195, 84, "rgba(242,241,238,A)", 0.36);

  const eqTex = new THREE.CanvasTexture(canvas);
  eqTex.mapping = THREE.EquirectangularReflectionMapping;
  eqTex.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTex = pmrem.fromEquirectangular(eqTex).texture;
  eqTex.dispose();
  pmrem.dispose();
  return envTex;
}

// Exact icon badge gradients (.ic-g, .ic-p, .ic-o, .ic-b, .ic-k, .ic-t) from 21st.dev Orbit Hero
const ICON_GRADIENTS = {
  "ic-g": ["#e2fc94", "#acdf40"],
  "ic-p": ["#d2c3ff", "#9c84f4"],
  "ic-o": ["#ffc996", "#ff964a"],
  "ic-b": ["#b9d4ff", "#5e8ff0"],
  "ic-k": ["#ffc0d2", "#ef6f98"],
  "ic-t": ["#a8f0de", "#38c4a2"],
};

const ITEM_ACCENT_MAP = {
  "identity-build-create": "ic-g",
  "music-minimal-score": "ic-p",
  "skill-creative-dev": "ic-o",
  "skill-react": "ic-b",
  "music-late-night": "ic-k",
  "identity-creative-dev": "ic-t",
  "skill-uiux-figma": "ic-p",
  "skill-video-editing": "ic-o",
  "music-soundscapes": "ic-t",
  "identity-creative-dir": "ic-g",
};

function toTitleCase(str = "") {
  return str
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function fitFontSize(ctx, text, startPx, maxWidth, weight = "500", minPx = 28) {
  let size = startPx;
  while (size > minPx) {
    ctx.font = `${weight} ${size}px Manrope, Inter, system-ui, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 1;
  }
  return minPx;
}

/**
 * Draws the 21st.dev Orbit Hero rounded-square icon badge with 150deg gradient,
 * inset 1px top white specular highlight, subtle lift shadow, and crisp white glyph.
 */
function drawIconBadge(ctx, x, y, size, radius, gradientKey, kind, itemId) {
  const [c1, c2] = ICON_GRADIENTS[gradientKey] || ICON_GRADIENTS["ic-p"];

  // Soft badge drop shadow for tactile lift on frosted glass
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.12)";
  ctx.shadowBlur = Math.round(size * 0.22);
  ctx.shadowOffsetY = Math.round(size * 0.08);
  roundedRect(ctx, x, y, size, size, radius);
  const angle = (150 * Math.PI) / 180;
  const cx = x + size * 0.5;
  const cy = y + size * 0.5;
  const dx = Math.sin(angle) * size * 0.55;
  const dy = -Math.cos(angle) * size * 0.55;
  const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Exact inset 0 1px 0 rgba(255,255,255,0.55) top edge highlight
  ctx.save();
  roundedRect(ctx, x, y, size, size, radius);
  ctx.clip();
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = Math.max(1.5, size * 0.038);
  roundedRect(ctx, x + 0.75, y + 1.25, size - 1.5, size - 1.5, Math.max(2, radius - 1));
  ctx.stroke();

  // Minimal soft bottom inner shade to give badge glassy depth
  const shade = ctx.createLinearGradient(x, y, x, y + size);
  shade.addColorStop(0, "rgba(255,255,255,0.14)");
  shade.addColorStop(0.5, "rgba(255,255,255,0)");
  shade.addColorStop(1, "rgba(0,0,0,0.06)");
  ctx.fillStyle = shade;
  ctx.fillRect(x, y, size, size);
  ctx.restore();

  // Centered crisp white glyph (13px inside 27px box = 48%)
  const gSize = size * 0.48;
  const gx = x + (size - gSize) * 0.5;
  const gy = y + (size - gSize) * 0.5;
  ctx.save();
  ctx.translate(gx, gy);
  const s = gSize / 12;
  ctx.scale(s, s);
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#ffffff";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (kind === "music") {
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(4.2, 8.6);
    ctx.lineTo(4.2, 3.0);
    ctx.lineTo(9.4, 2.0);
    ctx.lineTo(9.4, 7.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(3.0, 8.9, 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(8.2, 7.9, 1.45, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "skill") {
    if (itemId === "skill-video-editing") {
      ctx.beginPath();
      ctx.moveTo(3.4, 2.2);
      ctx.lineTo(9.8, 6.0);
      ctx.lineTo(3.4, 9.8);
      ctx.closePath();
      ctx.fill();
    } else if (itemId === "skill-uiux-figma") {
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(6.0, 2.0);
      ctx.lineTo(10.2, 4.4);
      ctx.lineTo(6.0, 6.8);
      ctx.lineTo(1.8, 4.4);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(2.0, 6.8);
      ctx.lineTo(6.0, 9.0);
      ctx.lineTo(10.0, 6.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(2.0, 8.9);
      ctx.lineTo(6.0, 11.1);
      ctx.lineTo(10.0, 8.9);
      ctx.stroke();
    } else if (itemId === "skill-react") {
      ctx.lineWidth = 1.45;
      ctx.beginPath();
      ctx.moveTo(4.4, 3.2);
      ctx.lineTo(1.6, 6.0);
      ctx.lineTo(4.4, 8.8);
      ctx.moveTo(7.6, 3.2);
      ctx.lineTo(10.4, 6.0);
      ctx.lineTo(7.6, 8.8);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(6.0, 1.0);
      ctx.quadraticCurveTo(6.5, 5.2, 11.0, 6.0);
      ctx.quadraticCurveTo(6.5, 6.8, 6.0, 11.0);
      ctx.quadraticCurveTo(5.5, 6.8, 1.0, 6.0);
      ctx.quadraticCurveTo(5.5, 5.2, 6.0, 1.0);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // Exact rounded chat-bubble SVG path from 21st.dev Orbit Hero CHAT constant
    ctx.beginPath();
    ctx.moveTo(6, 1.3);
    ctx.bezierCurveTo(3.2, 1.3, 1.2, 3.1, 1.2, 5.4);
    ctx.bezierCurveTo(1.2, 6.6, 1.8, 7.7, 2.8, 8.4);
    ctx.lineTo(2.4, 10.4);
    ctx.lineTo(4.5, 9.3);
    ctx.bezierCurveTo(5.0, 9.4, 5.5, 9.5, 6.0, 9.5);
    ctx.bezierCurveTo(8.8, 9.5, 10.8, 7.7, 10.8, 5.4);
    ctx.bezierCurveTo(10.8, 3.1, 8.8, 1.3, 6.0, 1.3);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws the subtle right-side atmospheric monochrome mist wash seen on the
 * 21st.dev Orbit Hero `Focus` card (`rgba(251,251,250,.96) 38% -> rgba(251,251,250,.3)`).
 */
function drawSoftAtmosphereWash(ctx, width, height) {
  ctx.save();
  const b1 = ctx.createRadialGradient(
    width * 0.86,
    height * 0.28,
    width * 0.02,
    width * 0.86,
    height * 0.28,
    width * 0.34
  );
  b1.addColorStop(0, "rgba(176,176,172,0.42)");
  b1.addColorStop(0.55, "rgba(212,212,208,0.22)");
  b1.addColorStop(1, "rgba(248,248,247,0)");
  ctx.fillStyle = b1;
  ctx.fillRect(0, 0, width, height);

  const b2 = ctx.createRadialGradient(
    width * 0.72,
    height * 0.92,
    width * 0.02,
    width * 0.72,
    height * 0.92,
    width * 0.36
  );
  b2.addColorStop(0, "rgba(148,148,144,0.34)");
  b2.addColorStop(1, "rgba(248,248,247,0)");
  ctx.fillStyle = b2;
  ctx.fillRect(0, 0, width, height);

  const scrim = ctx.createLinearGradient(0, 0, width, 0);
  scrim.addColorStop(0, "rgba(251,251,250,0.96)");
  scrim.addColorStop(0.38, "rgba(251,251,250,0.96)");
  scrim.addColorStop(1, "rgba(251,251,250,0.28)");
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/**
 * Generates crisp front/back artwork CanvasTexture for an OrbitHero cylinder panel
 * at its exact slot aspect ratio (W_px x H_px scaled by TEX_SCALE).
 * Supports `card` (with content), `glass` (frosted blank spacer), and `drk` (dark gradient spacer).
 */
export function drawOrbitPanelTexture(panel, item, side = "front", maxAnisotropy = 4) {
  const TEX_SCALE = 3.5;
  const wCss = panel.wPx;
  const hCss = panel.h;
  const width = Math.max(128, Math.round(wCss * TEX_SCALE));
  const height = Math.max(128, Math.round(hCss * TEX_SCALE));
  // Literal 14px border-radius from 21st.dev Orbit Hero CSS (.pn { border-radius: 14px; })
  const radius = Math.min(height * 0.45, 14 * TEX_SCALE);
  const pad = 1.5;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);

  ctx.save();
  roundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, radius);
  ctx.clip();

  if (side === "back") {
    // Exact 21st.dev .bk .pn backing: flat matte #ebebe9, content hidden, no heavy shadow
    ctx.fillStyle = "#ebebe9";
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = "rgba(30,30,30,0.055)";
    ctx.lineWidth = Math.max(1.5, 0.7 * TEX_SCALE);
    roundedRect(ctx, pad + 0.75, pad + 0.75, width - pad * 2 - 1.5, height - pad * 2 - 1.5, radius - 0.75);
    ctx.stroke();
  } else if (panel.kind === "drk") {
    // Exact 21st.dev .pn.drk: linear-gradient(90deg, #2c2c2c, #8d8d8d 65%, #d9d9d7)
    const drkGrad = ctx.createLinearGradient(0, 0, width, 0);
    drkGrad.addColorStop(0, "#2c2c2c");
    drkGrad.addColorStop(0.65, "#8d8d8d");
    drkGrad.addColorStop(1, "#d9d9d7");
    ctx.fillStyle = drkGrad;
    ctx.fillRect(0, 0, width, height);
  } else {
    // Exact 21st.dev .pn.glass: linear-gradient(100deg, #efefed, #f8f8f7 42%, #e3e3e1)
    const ang = (100 * Math.PI) / 180;
    const dx = Math.sin(ang) * width * 0.55;
    const dy = -Math.cos(ang) * height * 0.55;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const glassGrad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    glassGrad.addColorStop(0, "#efefed");
    glassGrad.addColorStop(0.42, "#f8f8f7");
    glassGrad.addColorStop(1, "#e3e3e1");
    ctx.fillStyle = glassGrad;
    ctx.fillRect(0, 0, width, height);

    if (panel.kind === "card" && item && item.id === "identity-build-create") {
      // Exact Focus-card soft right-side wash on the front-left hero card slot
      drawSoftAtmosphereWash(ctx, width, height);
    }

    // Exact inset 0 -14px 24px rgba(0,0,0,.04)
    const bottomShade = ctx.createLinearGradient(0, Math.max(0, height - 24 * TEX_SCALE), 0, height);
    bottomShade.addColorStop(0, "rgba(0,0,0,0)");
    bottomShade.addColorStop(1, "rgba(0,0,0,0.045)");
    ctx.fillStyle = bottomShade;
    ctx.fillRect(0, 0, width, height);

    // Exact inset 0 0 0 1px #fff crisp inner border
    ctx.strokeStyle = "rgba(255,255,255,0.98)";
    ctx.lineWidth = Math.max(2, 1.15 * TEX_SCALE);
    roundedRect(
      ctx,
      pad + 0.6 * TEX_SCALE,
      pad + 0.6 * TEX_SCALE,
      width - pad * 2 - 1.2 * TEX_SCALE,
      height - pad * 2 - 1.2 * TEX_SCALE,
      Math.max(2, radius - 0.6 * TEX_SCALE)
    );
    ctx.stroke();

    // Subtle hairline outer outline for edge crispness against light paper hero
    ctx.strokeStyle = "rgba(30,30,30,0.065)";
    ctx.lineWidth = Math.max(1.5, 0.5 * TEX_SCALE);
    roundedRect(ctx, pad + 0.4, pad + 0.4, width - pad * 2 - 0.8, height - pad * 2 - 0.8, radius - 0.4);
    ctx.stroke();

    if (panel.kind === "card" && item) {
      const accentKey = ITEM_ACCENT_MAP[item.id] || "ic-p";
      const [, ac2] = ICON_GRADIENTS[accentKey] || ICON_GRADIENTS["ic-p"];
      const isMusic = item.type === "music";
      const isSkill = item.type === "skill";
      const isCompactSlot = wCss / hCss < 1.88;

      if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";

      // Exact .pn i proportions: 27x27px, border-radius 8px, left 20px, vertically centered
      const badgeCss = isCompactSlot ? 22 : 26;
      const badgeSize = badgeCss * TEX_SCALE;
      const badgeR = (badgeCss * 8) / 27 * TEX_SCALE;
      const badgeX = (isCompactSlot ? 14 : 18) * TEX_SCALE;
      const badgeY = (isMusic ? Math.round((height - badgeSize) * 0.42) : Math.round((height - badgeSize) * 0.5));
      drawIconBadge(ctx, badgeX, badgeY, badgeSize, badgeR, accentKey, item.type, item.id);

      const textX = badgeX + badgeSize + (isCompactSlot ? 10 : 12) * TEX_SCALE;
      const rightPad = (isCompactSlot ? 12 : 16) * TEX_SCALE;
      const maxTextW = Math.max(60, width - textX - rightPad);

      const titleText = isMusic
        ? item.title
        : isSkill
        ? item.label
        : `${item.textPrefix}${item.textAccent}`;
      const subtitleText = isMusic
        ? toTitleCase(item.kicker)
        : isSkill
        ? item.index
        : toTitleCase(item.kicker);

      // Exact .pn b typography: font-size 19.5px (scaled slightly down on narrower slots), weight 500, #191919
      const baseTitlePx = (isCompactSlot ? 15.2 : 18.2) * TEX_SCALE;
      const titleSize = fitFontSize(ctx, titleText, baseTitlePx, maxTextW, "500", 11 * TEX_SCALE);
      const midY = isMusic ? height * 0.42 : height * 0.5;

      ctx.textBaseline = "alphabetic";
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${(-0.025 * titleSize).toFixed(2)}px`;
      ctx.font = `500 ${titleSize}px Manrope, Inter, system-ui, sans-serif`;

      if (!isMusic && !isSkill) {
        ctx.fillStyle = "#191919";
        ctx.fillText(item.textPrefix, textX, midY - 2 * TEX_SCALE);
        const prefixW = ctx.measureText(item.textPrefix).width;
        ctx.fillStyle = "#3f3f3c";
        ctx.fillText(item.textAccent, textX + prefixW, midY - 2 * TEX_SCALE);
      } else {
        ctx.fillStyle = "#191919";
        ctx.fillText(titleText, textX, midY - 2 * TEX_SCALE);
      }

      // Exact .pn small typography: 10.4px, #7d7c79, -0.005em tracking
      const subSize = (isCompactSlot ? 9.4 : 10.4) * TEX_SCALE;
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${(-0.005 * subSize).toFixed(2)}px`;
      ctx.fillStyle = "#7d7c79";
      ctx.font = `400 ${subSize}px Manrope, Inter, system-ui, sans-serif`;
      ctx.fillText(subtitleText, textX, midY + 13 * TEX_SCALE);

      if (isMusic) {
        // Slim minimal progress accent bar nestled neatly at bottom
        if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
        const barX = badgeX;
        const barY = height - 13 * TEX_SCALE;
        const barW = width - barX * 2;
        const barH = Math.max(2, 2.8 * TEX_SCALE);
        const fillW = barW * Math.max(0.1, Math.min(0.95, item.progress / 100));

        ctx.fillStyle = "rgba(25,25,25,0.09)";
        roundedRect(ctx, barX, barY, barW, barH, barH * 0.5);
        ctx.fill();

        const progGrad = ctx.createLinearGradient(barX, 0, barX + fillW, 0);
        progGrad.addColorStop(0, "#2c2c2c");
        progGrad.addColorStop(0.68, "#5e5e5c");
        progGrad.addColorStop(1, ac2);
        ctx.fillStyle = progGrad;
        roundedRect(ctx, barX, barY, fillW, barH, barH * 0.5);
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(barX + fillW, barY + barH * 0.5, 4.2 * TEX_SCALE, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#191919";
        ctx.beginPath();
        ctx.arc(barX + fillW, barY + barH * 0.5, 2.4 * TEX_SCALE, 0, Math.PI * 2);
        ctx.fill();
      }

      if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    }
  }

  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Builds a clean rigid cylindrical frosted-glass panel material matching 21st.dev Orbit Hero
 * (zero hanging-paper sine wave distortion; crisp matte #ebebe9 back face).
 */
export function createOrbitPanelMaterial({
  map,
  side,
  isBackFace = false,
  isDark = false,
}) {
  return new THREE.MeshPhysicalMaterial({
    map,
    color: new THREE.Color(0xffffff),
    side,
    metalness: 0.0,
    roughness: isBackFace ? 0.62 : isDark ? 0.34 : 0.22,
    clearcoat: isBackFace ? 0.0 : isDark ? 0.45 : 0.72,
    clearcoatRoughness: isBackFace ? 0.5 : 0.16,
    iridescence: 0.0,
    envMapIntensity: isBackFace ? 0.42 : 0.85,
    specularIntensity: isBackFace ? 0.14 : 0.82,
    ior: 1.46,
    transparent: true,
    alphaTest: 0.02,
    opacity: 1,
    depthWrite: true,
  });
}

// Legacy exports kept only to avoid any breaking named import elsewhere
export const drawCardTexture = (item, side = "front", maxAnisotropy = 4) =>
  drawOrbitPanelTexture(
    { kind: "card", wPx: item.type === "music" ? 198 : 180, h: item.type === "music" ? 84 : 74 },
    item,
    side,
    maxAnisotropy
  );

export function createBendingPaperMaterial({ map, side, isBackFace = false }) {
  return createOrbitPanelMaterial({ map, side, isBackFace });
}
