import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  createOrbitPanelMaterial,
  createStudioEnvironment,
  drawOrbitPanelTexture,
} from "./paperOrbitMaterials";
import "../../styles/portrait-orbit.css";

/**
 * Exact 21st.dev Orbit Hero (`orbit-cards-hero.tsx`) single-cylinder ring geometry,
 * tilt angle, perspective, revolution speed, and 14-panel placement around the portrait.
 *
 * All content items are preserved verbatim; visual styling & orbital mechanics match
 * Orbit Hero (`R=339`, `rotateX(15.7deg) rotateZ(-2.8deg)`, `rotateY(a)`, `46s` turn).
 */
const STAGE_H = 981;
const R_ORBIT = 339;
const MAX_STEP_DEG = 3.4;
const RING_SECONDS = 46;
const RING_SPEED_RAD = (Math.PI * 2) / RING_SECONDS;
const PERSPECTIVE_PX = 1980;
const PATH_Y_CSS = -52;
const PATH_RADIUS = R_ORBIT + 3;
// CSS perspective-origin (907, 747) relative to ringwrap (729, 689)
const PERSPECTIVE_ORIGIN_DX = 907 - 729; // +178px right
const PERSPECTIVE_ORIGIN_DY = 747 - 689; // +58px down

// Exact Orbit Hero FOV matching CSS perspective: 1980px on 981px stage height
const CAMERA_FOV = (2 * Math.atan(STAGE_H / (2 * PERSPECTIVE_PX)) * 180) / Math.PI; // ~27.82deg
const CAMERA_Z = 10.5;

// Exact tilt angles converted from CSS (+Y down) to Three.js (+Y up):
// CSS rotateX(+15.7deg) rotateZ(-2.8deg) => Three.js Rx(-15.7deg) * Rz(+2.8deg)
const TILT_X_RAD = -THREE.MathUtils.degToRad(15.7);
const TILT_Z_RAD = -THREE.MathUtils.degToRad(-2.8);

const ORBIT_ITEMS_BY_ID = {
  "identity-build-create": {
    id: "identity-build-create",
    type: "identity",
    kicker: "IDENTITY",
    textPrefix: "BUILD",
    textAccent: " × CREATE",
  },
  "music-minimal-score": {
    id: "music-minimal-score",
    type: "music",
    kicker: "AUDIO MOOD",
    title: "Minimal Score",
    progress: 62,
  },
  "skill-creative-dev": {
    id: "skill-creative-dev",
    type: "skill",
    index: "01",
    label: "Creative Dev",
  },
  "skill-react": {
    id: "skill-react",
    type: "skill",
    index: "02",
    label: "React · Frontend",
  },
  "music-late-night": {
    id: "music-late-night",
    type: "music",
    kicker: "PLAYLIST",
    title: "Late-Night Edits",
    progress: 48,
  },
  "identity-creative-dev": {
    id: "identity-creative-dev",
    type: "identity",
    kicker: "APPROACH",
    textPrefix: "Design × ",
    textAccent: "Tech",
  },
  "skill-uiux-figma": {
    id: "skill-uiux-figma",
    type: "skill",
    index: "03",
    label: "UI/UX · Figma",
  },
  "skill-video-editing": {
    id: "skill-video-editing",
    type: "skill",
    index: "04",
    label: "Video Editing",
  },
  "music-soundscapes": {
    id: "music-soundscapes",
    type: "music",
    kicker: "SOUNDTRACK",
    title: "Natural Soundscapes",
    progress: 74,
  },
  "identity-creative-dir": {
    id: "identity-creative-dir",
    type: "identity",
    kicker: "CRAFT",
    textPrefix: "Creative ",
    textAccent: "Direction",
  },
};

// Exact 14-panel table `P` from 21st.dev Orbit Hero: [phiDeg, arcDeg, yCss, heightPx, kind, itemId]
const ORBIT_PANELS = [
  { phi: -18.1, arc: 33.5, y: -34.3, h: 84.2, kind: "card", itemId: "identity-build-create" },
  { phi: -4.9, arc: 29.2, y: 102, h: 74.5, kind: "card", itemId: "music-minimal-score" },
  { phi: 47.3, arc: 38.9, y: 43.6, h: 74.1, kind: "card", itemId: "skill-react" },
  { phi: -41.5, arc: 29.6, y: 86.4, h: 89.7, kind: "card", itemId: "skill-creative-dev" },
  { phi: 44.3, arc: 29.0, y: 157.6, h: 75.6, kind: "card", itemId: "music-late-night" },
  { phi: -103.8, arc: 24.0, y: -30, h: 92.0, kind: "card", itemId: "skill-uiux-figma" },
  { phi: 112.6, arc: 20.8, y: -22, h: 90.0, kind: "drk", itemId: null },
  { phi: -105.2, arc: 21.0, y: 90.9, h: 73.0, kind: "card", itemId: "skill-video-editing" },
  { phi: -127.3, arc: 16.0, y: 72.5, h: 78.0, kind: "glass", itemId: null },
  { phi: 115.5, arc: 25.0, y: 120, h: 70.0, kind: "card", itemId: "music-soundscapes" },
  { phi: 150.0, arc: 22.0, y: -30, h: 92.0, kind: "card", itemId: "identity-creative-dev" },
  { phi: 178.0, arc: 26.0, y: 70, h: 84.0, kind: "card", itemId: "identity-creative-dir" },
  { phi: -150.0, arc: 22.0, y: -25, h: 100.0, kind: "glass", itemId: null },
  { phi: -175.0, arc: 18.0, y: 150, h: 50.0, kind: "glass", itemId: null },
].map((p) => ({
  ...p,
  phiRad: THREE.MathUtils.degToRad(p.phi),
  arcRad: THREE.MathUtils.degToRad(p.arc),
  wPx: R_ORBIT * THREE.MathUtils.degToRad(p.arc),
}));

// Reusable module-scope math objects (zero GC pressure inside the animation loop)
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _backPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
const _frontPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

function detectSoftwareWebGL() {
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") || probe.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * Builds a rigid cylindrical strip mesh matching OrbitHero's exact MAXSTEP = 3.4deg
 * strip placement on radius R at angle phi and vertical offset y (CSS +Y down -> Three -Y).
 */
function buildCylinderPanelGeometry(radius, phiRad, arcRad, yCss, heightPx, maxStepDeg = MAX_STEP_DEG) {
  const arcDeg = THREE.MathUtils.radToDeg(arcRad);
  const segsX = Math.max(2, Math.ceil(arcDeg / maxStepDeg));
  const geo = new THREE.PlaneGeometry(1, 1, segsX, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const norm = geo.attributes.normal;

  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i); // 0 = left edge, 1 = right edge
    const v = uv.getY(i); // 0 = bottom edge, 1 = top edge
    const theta = phiRad + (u - 0.5) * arcRad;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    pos.setXYZ(i, radius * sinT, -yCss + (v - 0.5) * heightPx, radius * cosT);
    norm.setXYZ(i, sinT, 0, cosT);
  }
  pos.needsUpdate = true;
  norm.needsUpdate = true;
  return geo;
}

/**
 * Builds the exact hairline circular `.path` arc from OrbitHero:
 * `translateY(-52px) rotateX(90deg)` with `clip-path: inset(0 0 50% 0)` (rear half behind portrait).
 */
function buildRearPathArc(segments = 96) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const theta = Math.PI * 0.5 + (i / segments) * Math.PI; // z <= 0 rear arc
    pts.push(
      new THREE.Vector3(
        PATH_RADIUS * Math.sin(theta),
        -PATH_Y_CSS, // CSS -52px => Three.js +52 up
        PATH_RADIUS * Math.cos(theta)
      )
    );
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: 0x1e1e1e,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  return new THREE.Line(geo, mat);
}

export default function PortraitOrbit({ heroRef, portraitRef }) {
  const backCanvasRef = useRef(null);
  const frontCanvasRef = useRef(null);

  useEffect(() => {
    const heroEl = heroRef?.current;
    const portraitEl = portraitRef?.current;
    const backCanvas = backCanvasRef.current;
    const frontCanvas = frontCanvasRef.current;
    if (!heroEl || !portraitEl || !backCanvas || !frontCanvas) return;

    const backCtx = backCanvas.getContext("2d");
    if (!backCtx) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const finePointerMQ = window.matchMedia("(min-width: 700px) and (pointer: fine)");
    const compactMQ = window.matchMedia("(max-width: 699px)");
    const reducedMQ = window.matchMedia("(prefers-reduced-motion: reduce)");

    const renderer = new THREE.WebGLRenderer({
      canvas: frontCanvas,
      alpha: true,
      antialias: !isSoftwareGl,
      powerPreference: "high-performance",
      premultipliedAlpha: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    renderer.localClippingEnabled = false;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.5, 45);
    camera.position.set(0, 0, CAMERA_Z);

    const envTexture = createStudioEnvironment(renderer);
    scene.environment = envTexture;

    // Clean studio light rig preserving crisp light frosted glass contrast
    const keyLight = new THREE.DirectionalLight(0xfffdf9, 1.48);
    keyLight.position.set(-4.2, 3.0, 5.2);
    const fillLight = new THREE.DirectionalLight(0xd2daf0, 0.62);
    fillLight.position.set(4.5, -1.6, 3.5);
    const rimLight = new THREE.DirectionalLight(0xffffff, 0.78);
    rimLight.position.set(1.8, 2.2, -5.0);
    const hemiLight = new THREE.HemisphereLight(0xfaf9f6, 0x3a3a3d, 0.65);
    scene.add(keyLight, fillLight, rimLight, hemiLight);

    // Exact OrbitHero hierarchy:
    // orbitRoot (positioned at ringwrap relative to portrait)
    //   └── orbitTiltGroup (rotateX(-15.7deg) rotateZ(+2.8deg) — CSS rotateX(15.7deg) rotateZ(-2.8deg))
    //         ├── pathArc (non-spinning rear hairline arc at translateY(-52px))
    //         └── spinGroup (rotateY(a) — continuous 46s revolution)
    //               └── 14 cylindrical panel meshes
    const orbitRoot = new THREE.Group();
    const orbitTiltGroup = new THREE.Group();
    orbitTiltGroup.rotation.order = "XZY";
    orbitTiltGroup.rotation.set(TILT_X_RAD, 0, TILT_Z_RAD);
    const spinGroup = new THREE.Group();

    const pathArc = buildRearPathArc(96);
    orbitTiltGroup.add(pathArc);
    orbitTiltGroup.add(spinGroup);
    orbitRoot.add(orbitTiltGroup);
    scene.add(orbitRoot);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const panelEntries = [];
    const rayTargets = [];
    const disposables = [envTexture];

    ORBIT_PANELS.forEach((panel, index) => {
      const item = panel.itemId ? ORBIT_ITEMS_BY_ID[panel.itemId] : null;
      const frontTex = drawOrbitPanelTexture(panel, item, "front", maxAnisotropy);
      const backTex = drawOrbitPanelTexture(panel, item, "back", maxAnisotropy);

      const frontGeo = buildCylinderPanelGeometry(R_ORBIT, panel.phiRad, panel.arcRad, panel.y, panel.h);
      const backGeo = buildCylinderPanelGeometry(R_ORBIT - 1.5, panel.phiRad, panel.arcRad, panel.y, panel.h);

      const frontMat = createOrbitPanelMaterial({
        map: frontTex,
        side: THREE.FrontSide,
        isBackFace: false,
        isDark: panel.kind === "drk",
      });
      const backMat = createOrbitPanelMaterial({
        map: backTex,
        side: THREE.BackSide,
        isBackFace: true,
        isDark: false,
      });

      const frontMesh = new THREE.Mesh(frontGeo, frontMat);
      const backMesh = new THREE.Mesh(backGeo, backMat);
      frontMesh.userData.panelIndex = index;
      backMesh.userData.panelIndex = index;

      spinGroup.add(frontMesh, backMesh);
      if (item) {
        rayTargets.push(frontMesh);
      }

      disposables.push(frontGeo, backGeo, frontMat, backMat);
      panelEntries.push({
        panel,
        item,
        frontMesh,
        backMesh,
        frontMat,
        backMat,
        frontTex,
        backTex,
        ctFade: 1,
      });
    });

    const redrawCardFonts = () => {
      if (disposed) return;
      panelEntries.forEach((entry) => {
        if (!entry.item) return;
        const nextFront = drawOrbitPanelTexture(entry.panel, entry.item, "front", maxAnisotropy);
        entry.frontMat.map = nextFront;
        entry.frontMat.needsUpdate = true;
        entry.frontTex.dispose();
        entry.frontTex = nextFront;
      });
      if (reducedMQ.matches) {
        renderStaticReduced();
      }
    };

    const state = {
      frameId: 0,
      isTimeout: false,
      lastTime: 0,
      spinRad: 0,
      active: heroEl.dataset.floating === "true",
      orbitTriggered: false,
      orbitExit: heroEl.dataset.orbitExit === "true",
      inView: true,
      docVisible: !document.hidden,
      fade: 0,
      globalSpeed: 1,
      portraitHovered: false,
      hoveredIndex: -1,
      pointerClientX: -1000,
      pointerClientY: -1000,
      pointerDirty: false,
      heroWidth: 1,
      heroHeight: 1,
      portraitW: 1,
      portraitH: 1,
      portraitCenterX: 0,
      portraitCenterY: 0,
      visH: 1,
      visW: 1,
      unitScale: 0.004,
      cleared: true,
      lastDpr: 0,
      heroRect: null,
      portraitRect: null,
      rectDirty: true,
    };

    let disposed = false;

    const clearFrameTimer = () => {
      if (!state.frameId) return;
      if (state.isTimeout) {
        window.clearTimeout(state.frameId);
      } else {
        cancelAnimationFrame(state.frameId);
      }
      state.frameId = 0;
      state.isTimeout = false;
    };

    const afterDraw = (cb) => {
      const gl = renderer.getContext();
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        state.isTimeout = true;
        state.frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          state.isTimeout = true;
          state.frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          state.isTimeout = true;
          state.frameId = window.setTimeout(cb, 80);
        }
      };
      state.isTimeout = true;
      state.frameId = window.setTimeout(poll, 5);
    };

    const applyOffAxisPerspective = (camX, camY) => {
      camera.position.set(camX, camY, CAMERA_Z);
      camera.aspect = state.heroWidth / state.heroHeight;
      camera.updateProjectionMatrix();
      // Exact CSS perspective-origin projection:
      // leaves z=0 screen positions unchanged while shifting z!=0 vanishing point to (camX, camY)
      camera.projectionMatrix.elements[8] = (-2 * camX) / state.visW;
      camera.projectionMatrix.elements[9] = (-2 * camY) / state.visH;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    };

    const syncPortraitGeometry = () => {
      const hr = heroEl.getBoundingClientRect();
      const pr = portraitEl.getBoundingClientRect();
      state.heroRect = hr;
      state.portraitRect = pr;
      state.rectDirty = false;

      const vw = Math.max(1, Math.round(hr.width));
      const vh = Math.max(1, Math.round(hr.height));
      const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

      if (vw !== state.heroWidth || vh !== state.heroHeight || dpr !== state.lastDpr) {
        state.heroWidth = vw;
        state.heroHeight = vh;
        state.lastDpr = dpr;

        renderer.setPixelRatio(dpr);
        renderer.setSize(vw, vh, false);

        backCanvas.width = Math.round(vw * dpr);
        backCanvas.height = Math.round(vh * dpr);

        const visH = 2 * CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV) * 0.5);
        state.visH = visH;
        state.visW = visH * (vw / vh);
      }

      const px = pr.left - hr.left + pr.width * 0.5;
      const py = pr.top - hr.top + pr.height * 0.5;
      state.portraitCenterX = (px / vw - 0.5) * state.visW;
      state.portraitCenterY = (0.5 - py / vh) * state.visH;
      state.portraitW = (pr.width / vw) * state.visW;
      state.portraitH = (pr.height / vh) * state.visH;

      const isCompact = compactMQ.matches;
      // Scale OrbitHero's exact 339px cylinder proportionally to viewport while ensuring
      // clean wrapping around the portrait and zero horizontal overflow on mobile.
      const scaleByStage = state.visH / STAGE_H;
      const scaleByViewportW = (state.visW * (isCompact ? 0.41 : 0.36)) / R_ORBIT;
      const scaleByPortraitW = (state.portraitW * (isCompact ? 0.90 : 0.92)) / R_ORBIT;
      state.unitScale = Math.min(scaleByStage, scaleByViewportW, scaleByPortraitW);

      // Anchor cylinder ring slightly below portrait center (chin/collarbone/shoulders zone)
      // so face & eyes stay heroically unobstructed at every orbital angle 0..360deg.
      const pivotX = state.portraitCenterX;
      const pivotY = state.portraitCenterY - state.portraitH * (isCompact ? 0.06 : 0.08);
      orbitRoot.position.set(pivotX, pivotY, 0);
      orbitRoot.scale.setScalar(state.unitScale);

      // Exact CSS perspective-origin relative to ringwrap: (+178px, +58px down)
      const ox = isCompact ? 0 : PERSPECTIVE_ORIGIN_DX * state.unitScale;
      const oy = -PERSPECTIVE_ORIGIN_DY * state.unitScale;
      applyOffAxisPerspective(pivotX + ox, pivotY + oy);

      if (reducedMQ.matches) {
        renderStaticReduced();
      }
    };

    const resize = () => {
      syncPortraitGeometry();
    };

    const renderSplitDepthPasses = () => {
      // Pass 1: EVERYTHING behind z = 0 (occluded naturally behind portrait video at z-index: 2)
      renderer.clippingPlanes = [_backPlane];
      renderer.clear();
      renderer.render(scene, camera);
      backCtx.clearRect(0, 0, backCanvas.width, backCanvas.height);
      backCtx.drawImage(frontCanvas, 0, 0);

      // Pass 2: EVERYTHING in front of z = 0 (rendered crisply over portrait at z-index: 4)
      renderer.clippingPlanes = [_frontPlane];
      renderer.clear();
      renderer.render(scene, camera);
      state.cleared = false;
    };

    const clearCanvases = () => {
      if (state.cleared) return;
      renderer.clear();
      backCtx.clearRect(0, 0, backCanvas.width, backCanvas.height);
      state.cleared = true;
    };

    const applyPanelVisibility = (fade, spinRad, dt) => {
      pathArc.material.opacity = fade * 0.15;
      const ctStep = dt > 0 ? 1 - Math.exp(-8.5 * dt) : 1;

      for (let i = 0; i < panelEntries.length; i++) {
        const entry = panelEntries[i];
        // Exact OrbitHero back-face flip condition: cos(phi + a) < 0.02
        const isBack = Math.cos(entry.panel.phiRad + spinRad) < 0.02;
        const targetCt = isBack ? 0 : 1;
        entry.ctFade += (targetCt - entry.ctFade) * ctStep;

        entry.frontMat.opacity = fade * (isBack ? entry.ctFade * 0.35 : 1);
        entry.backMat.opacity = fade;
      }
    };

    const renderStaticReduced = () => {
      clearFrameTimer();
      spinGroup.rotation.y = 0;
      applyPanelVisibility(1, 0, 0);
      renderSplitDepthPasses();
    };

    const updateHoverRaycast = () => {
      if (!finePointerMQ.matches || state.fade < 0.35) {
        state.hoveredIndex = -1;
        return;
      }
      const hr = state.rectDirty || !state.heroRect ? heroEl.getBoundingClientRect() : state.heroRect;
      state.heroRect = hr;
      _ndc.x = ((state.pointerClientX - hr.left) / Math.max(1, hr.width)) * 2 - 1;
      _ndc.y = -(((state.pointerClientY - hr.top) / Math.max(1, hr.height)) * 2 - 1);
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObjects(rayTargets, false);
      let found = -1;
      for (let i = 0; i < hits.length; i++) {
        if (hits[i].point.z >= 0) {
          found = hits[i].object.userData.panelIndex;
          break;
        }
      }
      state.hoveredIndex = found;
    };

    const tick = (now) => {
      state.frameId = 0;
      state.isTimeout = false;
      if (disposed) return;

      if (reducedMQ.matches) {
        renderStaticReduced();
        return;
      }

      const dt = state.lastTime ? Math.min(0.05, (now - state.lastTime) / 1000) : 0.016;
      state.lastTime = now;

      const shouldRun =
        (state.active || (state.orbitTriggered && !state.orbitExit)) &&
        state.inView &&
        state.docVisible &&
        heroEl.getAttribute("aria-hidden") !== "true";

      const targetFade = shouldRun ? 1 : 0;
      const fadeLambda = targetFade > state.fade ? 3.2 : 4.4;
      state.fade += (targetFade - state.fade) * (1 - Math.exp(-fadeLambda * dt));

      if (!shouldRun && state.fade < 0.004) {
        state.fade = 0;
        clearCanvases();
        state.lastTime = 0;
        return;
      }

      if (state.rectDirty) {
        syncPortraitGeometry();
      }

      if (state.pointerDirty) {
        state.pointerDirty = false;
        updateHoverRaycast();
      }

      // Gentle hover slowdown while preserving the single unified rigid ring revolution
      const targetSpeed =
        finePointerMQ.matches && (state.hoveredIndex >= 0 || state.portraitHovered) ? 0.32 : 1.0;
      state.globalSpeed += (targetSpeed - state.globalSpeed) * (1 - Math.exp(-5.0 * dt));

      // Exact OrbitHero rotation: spinGroup.rotation.y advances at 360deg / 46s
      state.spinRad += RING_SPEED_RAD * state.globalSpeed * dt;
      spinGroup.rotation.y = state.spinRad;

      // Subtle scale entrance paired with the existing one-time scroll reveal
      const expansion = 0.88 + 0.12 * state.fade;
      orbitRoot.scale.setScalar(state.unitScale * expansion);

      applyPanelVisibility(state.fade, state.spinRad, dt);
      renderSplitDepthPasses();

      if (isSoftwareGl) {
        afterDraw(() => tick(performance.now()));
      } else {
        state.frameId = requestAnimationFrame(tick);
      }
    };

    const ensureLoop = () => {
      if (disposed) return;
      if (reducedMQ.matches) {
        renderStaticReduced();
        return;
      }
      if (!state.frameId) {
        state.lastTime = 0;
        if (isSoftwareGl) {
          state.isTimeout = true;
          state.frameId = window.setTimeout(() => tick(performance.now()), 0);
        } else {
          state.frameId = requestAnimationFrame(tick);
        }
      }
    };

    const tryTriggerFromScroll = () => {
      if (disposed || reducedMQ.matches) return;
      state.active = heroEl.dataset.floating === "true";
      state.orbitExit = heroEl.dataset.orbitExit === "true";
      const scrollTriggerHit =
        heroEl.dataset.orbitTrigger === "true" ||
        state.active ||
        (window.scrollY >= 64 && !state.orbitExit);

      // Latch ONCE on slight initial scroll — never hides or restarts on scroll back/forth
      if (!state.orbitTriggered && scrollTriggerHit && !state.orbitExit) {
        state.orbitTriggered = true;
        syncPortraitGeometry();
      } else if (state.active || (state.orbitTriggered && !state.orbitExit)) {
        state.rectDirty = true;
      }
      ensureLoop();
    };

    const syncActive = () => {
      tryTriggerFromScroll();
    };

    const onPointerMove = (event) => {
      if (!finePointerMQ.matches) {
        state.portraitHovered = false;
        state.hoveredIndex = -1;
        return;
      }
      state.pointerClientX = event.clientX;
      state.pointerClientY = event.clientY;
      state.pointerDirty = true;

      const pr =
        state.rectDirty || !state.portraitRect ? portraitEl.getBoundingClientRect() : state.portraitRect;
      state.portraitRect = pr;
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
      state.pointerDirty = false;
    };

    const onVisibility = () => {
      state.docVisible = !document.hidden;
      if (state.docVisible) ensureLoop();
    };

    const mutationObserver = new MutationObserver(syncActive);
    mutationObserver.observe(heroEl, {
      attributes: true,
      attributeFilter: ["data-floating", "data-orbit-trigger", "data-orbit-exit", "aria-hidden"],
    });

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        state.inView = entries[0]?.isIntersecting ?? true;
        if (state.inView) state.rectDirty = true;
        ensureLoop();
      },
      { threshold: 0.01 }
    );
    intersectionObserver.observe(heroEl);

    resize();
    renderer.clippingPlanes = [_frontPlane];
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    if (document.fonts?.ready) {
      Promise.race([
        Promise.all([
          document.fonts.load("400 24px Manrope"),
          document.fonts.load("500 44px Manrope"),
          document.fonts.load("600 40px Manrope"),
        ]).then(() => document.fonts.ready),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]).then(redrawCardFonts);
    }

    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("scroll", tryTriggerFromScroll, { passive: true });
    heroEl.addEventListener("pointermove", onPointerMove, { passive: true });
    heroEl.addEventListener("pointerleave", onPointerLeave);
    document.addEventListener("visibilitychange", onVisibility);
    reducedMQ.addEventListener("change", resize);
    compactMQ.addEventListener("change", resize);

    syncActive();

    return () => {
      disposed = true;
      clearFrameTimer();
      mutationObserver.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", tryTriggerFromScroll);
      heroEl.removeEventListener("pointermove", onPointerMove);
      heroEl.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      reducedMQ.removeEventListener("change", resize);
      compactMQ.removeEventListener("change", resize);
      pathArc.geometry.dispose();
      pathArc.material.dispose();
      panelEntries.forEach((entry) => {
        entry.frontTex.dispose();
        entry.backTex.dispose();
      });
      disposables.forEach((item) => item.dispose?.());
      renderer.dispose();
    };
  }, [heroRef, portraitRef]);

  return (
    <div className="portrait-orbit-layer" aria-hidden="true">
      <canvas ref={backCanvasRef} className="orbit-canvas orbit-canvas--back" />
      <canvas ref={frontCanvasRef} className="orbit-canvas orbit-canvas--front" />
    </div>
  );
}
