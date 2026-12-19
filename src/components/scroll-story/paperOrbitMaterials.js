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

  // Key warm softbox, cool fill lobe, subtle magenta-violet horizon glint
  blob(w * 0.28, h * 0.24, 155, 110, "rgba(255,252,246,A)", 0.95);
  blob(w * 0.76, h * 0.34, 120, 95, "rgba(205,216,245,A)", 0.55);
  blob(w * 0.52, h * 0.85, 190, 82, "rgba(240,171,252,A)", 0.22);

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

/**
 * Generates crisp front artwork CanvasTexture for an orbital card.
 */
export function drawCardTexture(item, side = "front", maxAnisotropy = 4) {
  const isMusic = item.type === "music";
  const isSkill = item.type === "skill";

  const width = isMusic ? 640 : isSkill ? 520 : 580;
  const height = isMusic ? 272 : isSkill ? 168 : 224;
  const radius = isMusic ? 36 : 30;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);

  ctx.save();
  roundedRect(ctx, 2, 2, width - 4, height - 4, radius);
  ctx.clip();

  if (side === "back") {
    // Frosted translucent reverse paper/glass face when orbiting away from camera
    if (isSkill) {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, "rgba(232,229,221,0.92)");
      grad.addColorStop(0.55, "rgba(218,215,207,0.88)");
      grad.addColorStop(1, "rgba(229,226,219,0.94)");
      ctx.fillStyle = grad;
    } else {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, "rgba(42,42,46,0.92)");
      grad.addColorStop(0.5, "rgba(26,26,30,0.9)");
      grad.addColorStop(1, "rgba(48,48,54,0.94)");
      ctx.fillStyle = grad;
    }
    ctx.fillRect(0, 0, width, height);

    // Subtle paper fiber lines + mirrored faint ink bleed-through
    ctx.strokeStyle = isSkill ? "rgba(20,20,20,0.04)" : "rgba(255,255,255,0.04)";
    ctx.lineWidth = 1;
    for (let y = 18; y < height; y += 22) {
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(width - 20, y);
      ctx.stroke();
    }

    // Double hairline editorial border (ThreeDPaper signature)
    ctx.strokeStyle = isSkill ? "rgba(20,20,20,0.22)" : "rgba(255,255,255,0.34)";
    ctx.lineWidth = 2.5;
    roundedRect(ctx, 14, 14, width - 28, height - 28, radius - 10);
    ctx.stroke();

    ctx.strokeStyle = isSkill ? "rgba(20,20,20,0.09)" : "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1.2;
    roundedRect(ctx, 26, 26, width - 52, height - 52, radius - 16);
    ctx.stroke();

    // Very soft ghosted reverse imprint
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = isSkill ? "#161618" : "#f7f6f2";
    ctx.textBaseline = "middle";
    ctx.font = '600 32px "Instrument Serif", Georgia, serif';
    const label = isMusic ? item.title : isSkill ? item.label : `${item.textPrefix}${item.textAccent}`;
    ctx.fillText(label, 48, height * 0.5);
    ctx.restore();
  } else {
    // FRONT ARTWORK — crisp editorial typography over translucent smoked/ivory glass-paper
    if (isSkill) {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, "rgba(255,254,251,0.96)");
      grad.addColorStop(0.55, "rgba(241,239,233,0.94)");
      grad.addColorStop(1, "rgba(252,250,246,0.97)");
      ctx.fillStyle = grad;
    } else {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, "rgba(28,28,31,0.93)");
      grad.addColorStop(0.55, "rgba(18,18,20,0.91)");
      grad.addColorStop(1, "rgba(32,32,36,0.94)");
      ctx.fillStyle = grad;
    }
    ctx.fillRect(0, 0, width, height);

    // Whisper of diagonal specular sheen like ThreeDPaper drawGlass
    const sheen = ctx.createLinearGradient(0, 0, width * 0.85, height);
    sheen.addColorStop(0, isSkill ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.16)");
    sheen.addColorStop(0.38, "rgba(255,255,255,0.03)");
    sheen.addColorStop(0.7, "rgba(255,255,255,0)");
    sheen.addColorStop(1, isSkill ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.09)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, width, height);

    // Double hairline editorial border from ThreeUI drawGlass
    ctx.strokeStyle = isSkill ? "rgba(20,20,22,0.22)" : "rgba(255,255,255,0.52)";
    ctx.lineWidth = 2.6;
    roundedRect(ctx, 12, 12, width - 24, height - 24, radius - 8);
    ctx.stroke();

    ctx.strokeStyle = isSkill ? "rgba(20,20,22,0.08)" : "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1.2;
    roundedRect(ctx, 22, 22, width - 44, height - 44, radius - 14);
    ctx.stroke();

    if (isMusic) {
      // Album art tile
      const artX = 48;
      const artY = 48;
      const artS = 110;
      ctx.save();
      roundedRect(ctx, artX, artY, artS, artS, 18);
      ctx.clip();
      const artGrad = ctx.createLinearGradient(artX, artY, artX + artS, artY + artS);
      artGrad.addColorStop(0, "rgba(255,255,255,0.24)");
      artGrad.addColorStop(0.6, "rgba(42,36,52,0.88)");
      artGrad.addColorStop(1, "rgba(18,18,22,0.95)");
      ctx.fillStyle = artGrad;
      ctx.fillRect(artX, artY, artS, artS);
      ctx.restore();

      ctx.strokeStyle = "rgba(255,255,255,0.34)";
      ctx.lineWidth = 2;
      roundedRect(ctx, artX, artY, artS, artS, 18);
      ctx.stroke();

      // Minimal music note glyph inside tile
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.lineWidth = 4.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(artX + 44, artY + 72);
      ctx.lineTo(artX + 44, artY + 34);
      ctx.lineTo(artX + 76, artY + 26);
      ctx.lineTo(artX + 76, artY + 66);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(artX + 35, artY + 74, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(artX + 67, artY + 68, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Typography
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "rgba(247,246,242,0.58)";
      ctx.font = '600 20px Manrope, Arial, sans-serif';
      ctx.fillText(item.kicker.toUpperCase(), 184, 88);

      ctx.fillStyle = "#f7f6f2";
      ctx.font = '600 40px Manrope, Arial, sans-serif';
      ctx.fillText(item.title, 184, 136);

      // Tiny editorial badge dot top-right
      ctx.fillStyle = "rgba(247,246,242,0.36)";
      ctx.font = '600 18px Manrope, Arial, sans-serif';
      ctx.textAlign = "right";
      ctx.fillText("II", width - 48, 72);
      ctx.textAlign = "left";

      // Sleek progress bar
      const barX = 48;
      const barY = height - 62;
      const barW = width - 96;
      const fillW = (barW * Math.max(0.08, Math.min(0.95, item.progress / 100)));

      ctx.fillStyle = "rgba(255,255,255,0.22)";
      roundedRect(ctx, barX, barY, barW, 8, 4);
      ctx.fill();

      const progGrad = ctx.createLinearGradient(barX, 0, barX + fillW, 0);
      progGrad.addColorStop(0, "#ffffff");
      progGrad.addColorStop(1, "#f0abfc");
      ctx.fillStyle = progGrad;
      roundedRect(ctx, barX, barY, fillW, 8, 4);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(barX + fillW, barY + 4, 10, 0, Math.PI * 2);
      ctx.fill();
    } else if (isSkill) {
      ctx.textBaseline = "middle";
      const numGrad = ctx.createLinearGradient(44, 0, 120, 0);
      numGrad.addColorStop(0, "#FF3CAC");
      numGrad.addColorStop(1, "#7928CA");
      ctx.fillStyle = numGrad;
      ctx.font = '700 28px Manrope, Arial, sans-serif';
      ctx.fillText(item.index, 48, height * 0.52);

      // Subtle divider dot
      ctx.fillStyle = "rgba(20,20,22,0.24)";
      ctx.beginPath();
      ctx.arc(110, height * 0.52, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#141414";
      ctx.font = '600 40px Manrope, Arial, sans-serif';
      ctx.fillText(item.label, 134, height * 0.52);
    } else {
      // Identity statement plaque with Instrument Serif italic accent
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "rgba(247,246,242,0.56)";
      ctx.font = '600 20px Manrope, Arial, sans-serif';
      ctx.fillText(item.kicker.toUpperCase(), 48, 72);

      ctx.fillStyle = "#f7f6f2";
      ctx.font = '400 68px "Instrument Serif", Georgia, serif';
      ctx.fillText(item.textPrefix, 48, 152);
      const prefixW = ctx.measureText(item.textPrefix).width;

      const accentGrad = ctx.createLinearGradient(48 + prefixW, 100, 48 + prefixW + 220, 160);
      accentGrad.addColorStop(0, "#FF3CAC");
      accentGrad.addColorStop(0.5, "#D946EF");
      accentGrad.addColorStop(1, "#A855F7");
      ctx.fillStyle = accentGrad;
      ctx.font = 'italic 400 68px "Instrument Serif", Georgia, serif';
      ctx.fillText(item.textAccent, 48 + prefixW, 152);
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
 * Builds a MeshPhysicalMaterial patched with ThreeUI `ThreeDPaper` arc-length-conserving
 * vertex bending, exact analytic normals, and Fresnel specular edge rim glow (Three.js r168).
 */
export function createBendingPaperMaterial({
  map,
  side,
  uniforms,
  isSkill = false,
  isBackFace = false,
}) {
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    color: new THREE.Color(isBackFace ? (isSkill ? 0xe7e4dc : 0xd0d4dc) : 0xffffff),
    side,
    metalness: 0.0,
    roughness: isBackFace ? 0.36 : isSkill ? 0.22 : 0.12,
    clearcoat: isBackFace ? 0.25 : 0.92,
    clearcoatRoughness: isBackFace ? 0.3 : 0.08,
    iridescence: isBackFace ? 0.0 : 0.08,
    iridescenceIOR: 1.35,
    iridescenceThicknessRange: [120, 380],
    envMapIntensity: isBackFace ? 0.55 : 0.95,
    specularIntensity: isBackFace ? 0.4 : 0.95,
    ior: 1.48,
    transparent: true,
    alphaTest: 0.02,
    opacity: 1,
    clipShadows: false,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${PAPER_WAVE_GLSL}`)
      .replace(
        "#include <beginnormal_vertex>",
        `
        vec3 sheetP;
        vec3 objectNormal;
        sheetPoint(uv, sheetP, objectNormal);
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif
        `
      )
      .replace("#include <begin_vertex>", "vec3 transformed = sheetP;");

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uRim, uRimA, uSpecA, uHover;
        uniform vec3 uRimCol, uHoverCol;`
      )
      .replace(
        "#include <alphatest_fragment>",
        `if (diffuseColor.a / max(opacity, 1e-4) < alphaTest) discard;`
      )
      .replace(
        "#include <opaque_fragment>",
        `
        float fres = pow(1.0 - clamp(abs(dot(geometryNormal, geometryViewDir)), 0.0, 1.0), 2.8);
        vec3 rimTint = mix(uRimCol, uHoverCol, uHover * 0.72);
        outgoingLight += fres * (uRim + uHover * 0.35) * rimTint;
        float baseA = diffuseColor.a / max(opacity, 1e-4);
        float outA = clamp(baseA + fres * uRimA + uSpecA * dot(outgoingLight, vec3(0.3333)), 0.0, 1.0) * opacity;
        gl_FragColor = vec4(outgoingLight, outA);
        `
      );
  };

  // Unique cache key ensures Three.js compiles cleanly for our patched shader variant
  mat.customProgramCacheKey = () => `threeui-orbit-paper-${side}-${isBackFace ? "back" : "front"}`;
  return mat;
}
