import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  createBendingPaperMaterial,
  createStudioEnvironment,
  drawCardTexture,
} from "./paperOrbitMaterials";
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
  { id: "upper", yOffset: 0.44, rx: 0.56, rz: 0.54, dropY: 0.14, tiltZ: -0.09, speedSign: 1 },
  // Ring 1 — Mid torso / shoulders ring
  { id: "mid", yOffset: -0.02, rx: 0.68, rz: 0.64, dropY: 0.18, tiltZ: 0.075, speedSign: -1 },
  // Ring 2 — Lower body / hem sweep ring
  { id: "lower", yOffset: -0.32, rx: 0.62, rz: 0.58, dropY: 0.15, tiltZ: -0.06, speedSign: 1 },
];

const ORBIT_ITEMS = [
  // --- Upper crown ring ---
  {
    id: "identity-build-create",
    type: "identity",
    ring: 0,
    angle: -0.58,
    speed: 0.22,
    floatAmp: 0.026,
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
    angle: 1.52,
    speed: 0.22,
    floatAmp: 0.032,
    floatFreq: 0.78,
    floatPhase: 2.1,
    kicker: "AUDIO MOOD",
    title: "Minimal Score",
    progress: 62,
  },
  {
    id: "skill-creative-dev",
    type: "skill",
    ring: 0,
    angle: 3.62,
    speed: 0.22,
    floatAmp: 0.025,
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
    angle: 0.25,
    speed: 0.25,
    floatAmp: 0.03,
    floatFreq: 0.74,
    floatPhase: 1.1,
    index: "02",
    label: "React · Frontend",
  },
  {
    id: "music-late-night",
    type: "music",
    ring: 1,
    angle: 1.82,
    speed: 0.25,
    floatAmp: 0.036,
    floatFreq: 0.82,
    floatPhase: 2.8,
    kicker: "PLAYLIST",
    title: "Late-Night Edits",
    progress: 48,
  },
  {
    id: "identity-creative-dev",
    type: "identity",
    ring: 1,
    angle: 3.38,
    speed: 0.25,
    floatAmp: 0.028,
    floatFreq: 0.7,
    floatPhase: 4.6,
    kicker: "APPROACH",
    textPrefix: "Design × ",
    textAccent: "Tech",
  },
  {
    id: "skill-uiux-figma",
    type: "skill",
    ring: 1,
    angle: 4.95,
    speed: 0.25,
    floatAmp: 0.032,
    floatFreq: 0.79,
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
    speed: 0.195,
    floatAmp: 0.026,
    floatFreq: 0.68,
    floatPhase: 1.7,
    index: "04",
    label: "Video Editing",
  },
  {
    id: "music-soundscapes",
    type: "music",
    ring: 2,
    angle: 2.65,
    speed: 0.195,
    floatAmp: 0.032,
    floatFreq: 0.72,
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
    speed: 0.195,
    floatAmp: 0.026,
    floatFreq: 0.76,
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

const CARD_DIMS = {
  music: { w: 0.94, h: 0.40 },
  skill: { w: 0.78, h: 0.252 },
  identity: { w: 0.86, h: 0.332 },
};

const CAMERA_Z = 10.5;
const CAMERA_FOV = 26;

// Reusable module-scope math objects (zero GC pressure inside the animation loop)
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _backPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
const _frontPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const _rimColor = new THREE.Color(0xffffff);
const _hoverColor = new THREE.Color(0xf0abfc);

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

function buildRingTrack(ring, radiusScaleX, radiusScaleY, dropScale, segments = 96) {
  const pts = [];
  const tiltZ = ring.tiltZ;
  const cosZ = Math.cos(tiltZ);
  const sinZ = Math.sin(tiltZ);
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const bx = Math.cos(a) * radiusScaleX;
    const by = Math.sin(a) * dropScale;
    const bz = Math.sin(a) * radiusScaleY;
    pts.push(new THREE.Vector3(bx * cosZ - by * sinZ, bx * sinZ + by * cosZ, bz));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: 0x18181a,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  return new THREE.LineLoop(geo, mat);
}

function computeBurstMultiplier(t) {
  if (t < 0 || t >= 3.0) return 1.0;
  // Phase A: Energetic fast burst (~3.2x -> 4.6x -> 3.6x over ~1.25s)
  if (t < 0.14) {
    return 3.2 + 1.4 * (1 - Math.pow(1 - t / 0.14, 2));
  }
  if (t < 1.25) {
    return 4.6 - 1.0 * ((t - 0.14) / 1.11);
  }
  // Phase B: Smooth momentum-based ease-out deceleration (3.6x -> 1.0x over ~1.75s)
  return 1.0 + 2.6 * Math.pow(1 - (t - 1.25) / 1.75, 2.7);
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

    // Renderer configured cleanly for transparent alpha + dual-pass z=0 silhouette clipping
    const renderer = new THREE.WebGLRenderer({
      canvas: frontCanvas,
      alpha: true,
      antialias: !isSoftwareGl,
      powerPreference: "high-performance",
      premultipliedAlpha: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    renderer.localClippingEnabled = false;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.5, 40);
    camera.position.set(0, 0, CAMERA_Z);

    const envTexture = createStudioEnvironment(renderer);
    scene.environment = envTexture;

    // Warm key / cool fill / subtle backlight studio rig matching the light editorial paper hero
    const keyLight = new THREE.DirectionalLight(0xfff6ea, 1.55);
    keyLight.position.set(-4.2, 3.0, 5.2);
    const fillLight = new THREE.DirectionalLight(0xb8c8f5, 0.55);
    fillLight.position.set(4.5, -1.6, 3.5);
    const rimLight = new THREE.DirectionalLight(0xffffff, 0.72);
    rimLight.position.set(1.8, 2.2, -5.0);
    const hemiLight = new THREE.HemisphereLight(0xf7f5ef, 0x26262a, 0.52);
    scene.add(keyLight, fillLight, rimLight, hemiLight);

    const orbitRoot = new THREE.Group();
    scene.add(orbitRoot);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    // Shared curved card geometries (reused per card type for minimal GPU memory)
    const geometries = {
      music: new THREE.PlaneGeometry(CARD_DIMS.music.w, CARD_DIMS.music.h, 30, 14),
      skill: new THREE.PlaneGeometry(CARD_DIMS.skill.w, CARD_DIMS.skill.h, 24, 10),
      identity: new THREE.PlaneGeometry(CARD_DIMS.identity.w, CARD_DIMS.identity.h, 28, 12),
    };

    const ringTracks = RINGS.map((ring) => {
      const line = buildRingTrack(ring, ring.rx, ring.rz, ring.dropY);
      orbitRoot.add(line);
      return line;
    });

    const cardEntries = [];
    const rayTargets = [];
    const disposables = [envTexture, geometries.music, geometries.skill, geometries.identity];

    ORBIT_ITEMS.forEach((item, index) => {
      const dims = CARD_DIMS[item.type];
      const frontTex = drawCardTexture(item, "front", maxAnisotropy);
      const backTex = drawCardTexture(item, "back", maxAnisotropy);

      // Shared uniform object keeps front face and slightly-recessed back face bending in exact lockstep
      const uniforms = {
        uTime: { value: 0 },
        uBend: { value: 0.12 },
        uWaveAmp: { value: 0.09 },
        uPhase: { value: item.floatPhase * 1.4 },
        uFreq: { value: 3.1 },
        uTwist: { value: 0.9 },
        uSize: { value: new THREE.Vector2(dims.w, dims.h) },
        uRim: { value: item.type === "skill" ? 0.34 : 0.62 },
        uRimA: { value: item.type === "skill" ? 0.42 : 0.72 },
        uSpecA: { value: 0.14 },
        uHover: { value: 0 },
        uRimCol: { value: _rimColor.clone() },
        uHoverCol: { value: _hoverColor.clone() },
      };

      const isSkill = item.type === "skill";
      const frontMat = createBendingPaperMaterial({
        map: frontTex,
        side: THREE.FrontSide,
        uniforms,
        isSkill,
        isBackFace: false,
      });
      const backMat = createBendingPaperMaterial({
        map: backTex,
        side: THREE.BackSide,
        uniforms,
        isSkill,
        isBackFace: true,
      });
      disposables.push(frontMat, backMat);

      const group = new THREE.Group();
      const geo = geometries[item.type];
      const frontMesh = new THREE.Mesh(geo, frontMat);
      const backMesh = new THREE.Mesh(geo, backMat);
      // Thin physical card separation eliminates z-fighting & gives honest edge thickness on turn
      backMesh.position.z = -0.011;

      frontMesh.userData.cardIndex = index;
      backMesh.userData.cardIndex = index;
      rayTargets.push(frontMesh, backMesh);

      group.add(frontMesh, backMesh);
      orbitRoot.add(group);

      cardEntries.push({
        item,
        group,
        frontMesh,
        backMesh,
        frontMat,
        backMat,
        uniforms,
        frontTex,
        backTex,
        angle: item.angle,
        focus: 0,
      });
    });

    const redrawCardFonts = () => {
      if (disposed) return;
      cardEntries.forEach((entry) => {
        const nextFront = drawCardTexture(entry.item, "front", maxAnisotropy);
        const nextBack = drawCardTexture(entry.item, "back", maxAnisotropy);
        entry.frontMat.map = nextFront;
        entry.backMat.map = nextBack;
        entry.frontMat.needsUpdate = true;
        entry.backMat.needsUpdate = true;
        entry.frontTex.dispose();
        entry.backTex.dispose();
        entry.frontTex = nextFront;
        entry.backTex = nextBack;
      });
      if (reducedMQ.matches) {
        renderStaticReduced();
      }
    };

    const state = {
      frameId: 0,
      isTimeout: false,
      lastTime: 0,
      elapsed: 0,
      active: heroEl.dataset.floating === "true",
      orbitTriggered: false,
      orbitExit: heroEl.dataset.orbitExit === "true",
      burstElapsed: -1,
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
      orbitScale: 1,
      baseRxMul: 1,
      cleared: true,
      lastDpr: 0,
      lastGeoKey: "",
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

    const syncPortraitGeometry = (forceGeo = false) => {
      const hr = heroEl.getBoundingClientRect();
      const pr = portraitEl.getBoundingClientRect();
      state.heroRect = hr;
      state.portraitRect = pr;
      state.rectDirty = false;

      const vw = Math.max(1, Math.round(hr.width));
      const vh = Math.max(1, Math.round(hr.height));
      const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

      const canvasNeedsResize =
        vw !== state.heroWidth || vh !== state.heroHeight || dpr !== state.lastDpr;

      if (canvasNeedsResize) {
        state.heroWidth = vw;
        state.heroHeight = vh;
        state.lastDpr = dpr;

        renderer.setPixelRatio(dpr);
        renderer.setSize(vw, vh, false);

        backCanvas.width = Math.round(vw * dpr);
        backCanvas.height = Math.round(vh * dpr);

        camera.aspect = vw / vh;
        camera.updateProjectionMatrix();

        const visH = 2 * CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV) * 0.5);
        const visW = visH * camera.aspect;
        state.visH = visH;
        state.visW = visW;
      }

      const px = pr.left - hr.left + pr.width * 0.5;
      const py = pr.top - hr.top + pr.height * 0.5;
      state.portraitCenterX = (px / vw - 0.5) * state.visW;
      state.portraitCenterY = (0.5 - py / vh) * state.visH;
      state.portraitW = (pr.width / vw) * state.visW;
      state.portraitH = (pr.height / vh) * state.visH;

      orbitRoot.position.set(state.portraitCenterX, state.portraitCenterY, 0);

      const isCompact = compactMQ.matches;
      const rawScale = state.portraitH / (isCompact ? 2.45 : 3.45);
      state.orbitScale = THREE.MathUtils.clamp(rawScale, 0.52, 1.35);
      state.baseRxMul = isCompact
        ? Math.min(1.0, (state.visW * 0.34) / Math.max(0.01, state.portraitW * 1.15))
        : 1.0;

      const geoKey = `${state.portraitW.toFixed(2)}|${state.portraitH.toFixed(2)}|${state.baseRxMul.toFixed(3)}|${isCompact ? 1 : 0}`;
      if (forceGeo || canvasNeedsResize || geoKey !== state.lastGeoKey) {
        state.lastGeoKey = geoKey;
        ringTracks.forEach((line, idx) => {
          const ring = RINGS[idx];
          const rx = state.portraitW * ring.rx * 1.45 * state.baseRxMul;
          const rz = rx * (ring.rz / ring.rx);
          const dropY = state.portraitH * ring.dropY * 0.42;
          const cosZ = Math.cos(ring.tiltZ);
          const sinZ = Math.sin(ring.tiltZ);
          const pos = line.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const a = (i / pos.count) * Math.PI * 2;
            const bx = Math.cos(a) * rx;
            const by = Math.sin(a) * dropY;
            const bz = Math.sin(a) * rz;
            pos.setXYZ(i, bx * cosZ - by * sinZ, bx * sinZ + by * cosZ, bz);
          }
          pos.needsUpdate = true;
          line.position.y = state.portraitH * ring.yOffset;
        });
      }

      if (reducedMQ.matches) {
        renderStaticReduced();
      }
    };

    const resize = () => {
      syncPortraitGeometry(true);
    };

    const renderSplitDepthPasses = () => {
      // Pass 1: EVERYTHING behind z = 0 (occluded naturally by the live portrait video at z-index: 2)
      renderer.clippingPlanes = [_backPlane];
      renderer.clear();
      renderer.render(scene, camera);
      backCtx.clearRect(0, 0, backCanvas.width, backCanvas.height);
      backCtx.drawImage(frontCanvas, 0, 0);

      // Pass 2: EVERYTHING in front of z = 0 (rendered over the portrait at z-index: 4)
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

    const renderStaticReduced = () => {
      clearFrameTimer();
      const isCompact = compactMQ.matches;
      const slots = [
        { side: -1, y: 0.25, yaw: 0.28, bend: 0.16 },
        { side: 1, y: 0.28, yaw: -0.28, bend: 0.16 },
        { side: -1, y: -0.02, yaw: 0.22, bend: 0.14 },
        { side: 1, y: -0.05, yaw: -0.22, bend: 0.14 },
        { side: -1, y: -0.32, yaw: 0.26, bend: 0.16 },
        { side: 1, y: -0.30, yaw: -0.26, bend: 0.16 },
      ];
      ringTracks.forEach((line) => {
        line.material.opacity = 0;
      });
      let sIdx = 0;
      cardEntries.forEach((entry) => {
        const show =
          (!isCompact || MOBILE_VISIBLE_IDS.has(entry.item.id)) && sIdx < slots.length;
        entry.group.visible = show;
        if (!show) return;
        const slot = slots[sIdx++];
        entry.group.position.set(
          slot.side * state.portraitW * (isCompact ? 0.62 : 0.85),
          state.portraitH * slot.y,
          0.35
        );
        entry.group.rotation.set(0.05, slot.yaw, slot.side * -0.04);
        entry.group.scale.setScalar(state.orbitScale * (isCompact ? 0.72 : 0.88));
        entry.uniforms.uBend.value = slot.bend;
        entry.uniforms.uWaveAmp.value = 0.02;
        entry.uniforms.uTime.value = 1.4;
        entry.frontMat.opacity = 0.96;
        entry.backMat.opacity = 0.96;
      });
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
      // Only let visible front-facing (z >= -0.05) cards capture hover so hidden back cards don't hijack cursor
      let found = -1;
      for (let i = 0; i < hits.length; i++) {
        const obj = hits[i].object;
        const idx = obj.userData.cardIndex;
        const entry = cardEntries[idx];
        if (!entry || !entry.group.visible) continue;
        if (hits[i].point.z >= 0) {
          found = idx;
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
      state.elapsed += dt;

      const shouldRun =
        (state.active || (state.orbitTriggered && !state.orbitExit)) &&
        state.inView &&
        state.docVisible &&
        heroEl.getAttribute("aria-hidden") !== "true";

      let burstMul = 1.0;
      if (shouldRun && state.burstElapsed >= 0) {
        burstMul = computeBurstMultiplier(state.burstElapsed);
        state.burstElapsed += dt;
        if (state.burstElapsed >= 3.0) {
          state.burstElapsed = -1;
        }
      }

      const targetFade = shouldRun ? 1 : 0;
      const fadeLambda =
        targetFade > state.fade
          ? state.burstElapsed >= 0 && state.burstElapsed < 0.8
            ? 5.6
            : 3.5
          : 4.6;
      state.fade += (targetFade - state.fade) * (1 - Math.exp(-fadeLambda * dt));

      if (!shouldRun && state.fade < 0.004) {
        state.fade = 0;
        clearCanvases();
        state.lastTime = 0;
        return;
      }

      if (state.rectDirty) {
        syncPortraitGeometry(false);
      }

      if (state.pointerDirty) {
        state.pointerDirty = false;
        updateHoverRaycast();
      }

      // Smoothly slow entire orbital system to ~35% while hovering over portrait/body
      const targetGlobalSpeed =
        finePointerMQ.matches && state.portraitHovered ? 0.35 : 1.0;
      state.globalSpeed +=
        (targetGlobalSpeed - state.globalSpeed) * (1 - Math.exp(-4.8 * dt));

      const isCompact = compactMQ.matches;
      const expansion = 0.84 + 0.16 * state.fade;
      const trackOpacity = state.fade * (isCompact ? 0.09 : 0.15);

      for (let i = 0; i < ringTracks.length; i++) {
        ringTracks[i].material.opacity = trackOpacity;
      }

      for (let i = 0; i < cardEntries.length; i++) {
        const entry = cardEntries[i];
        const { item, group, uniforms, frontMat, backMat } = entry;
        const visible = !isCompact || MOBILE_VISIBLE_IDS.has(item.id);
        group.visible = visible;
        if (!visible) continue;

        const isHovered = finePointerMQ.matches && state.hoveredIndex === i;
        const targetFocus = isHovered ? 1 : 0;
        entry.focus += (targetFocus - entry.focus) * (1 - Math.exp(-7.0 * dt));
        const focus = entry.focus;

        // Individual hovered card slows smoothly to ~10% of its normal orbital speed
        const localSpeed = 1 - 0.9 * focus;
        const ring = RINGS[item.ring];
        entry.angle += item.speed * ring.speedSign * state.globalSpeed * localSpeed * burstMul * dt;

        const theta = entry.angle;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        // True 3D inclined ellipse centered on portrait body
        const rx = state.portraitW * ring.rx * 1.45 * state.baseRxMul * expansion;
        const rz = rx * (ring.rz / ring.rx);
        const dropY = state.portraitH * ring.dropY * 0.42 * expansion;

        const bx = cosT * rx;
        const by = sinT * dropY;
        const bz = sinT * rz;

        const cosZ = Math.cos(ring.tiltZ);
        const sinZ = Math.sin(ring.tiltZ);
        const rxPos = bx * cosZ - by * sinZ;
        const ryPos = bx * sinZ + by * cosZ;
        const floatY =
          Math.sin(state.elapsed * item.floatFreq + item.floatPhase) *
          item.floatAmp *
          state.orbitScale *
          (1 - focus * 0.65);

        // Subtle forward nudge on hover focus without breaking the orbit
        const zOut = bz + focus * 0.42;
        group.position.set(rxPos, state.portraitH * ring.yOffset + ryPos + floatY, zOut);

        // Natural outward-facing cylindrical orientation (no sudden 180° flips!):
        // front (+PI/2) faces camera (yaw=0), sides turn progressively away (±90°),
        // rear (-PI/2) faces away showing the frosted reverse paper surface (±180°).
        const orbitYaw = Math.atan2(cosT * rx, sinT * rz);
        const gentleFrontPitch = 0.08 * (1 - focus * 0.75) * cosT;
        const ringPitch = -0.14 * sinT * (1 - focus * 0.7);
        const hoverYawBias = focus > 0.001 ? THREE.MathUtils.lerp(orbitYaw, 0, focus * 0.55) : orbitYaw;

        group.rotation.order = "YXZ";
        group.rotation.y = hoverYawBias;
        group.rotation.x = ringPitch + gentleFrontPitch;
        group.rotation.z = ring.tiltZ * 0.65 * (1 - focus * 0.8);

        // Dynamic ThreeDPaper bending:
        // Nearly flat when directly facing the camera in front, progressively curving/bending
        // as the card rotates along the sides toward and behind the portrait!
        const sideTurn = Math.abs(cosT);
        const rearTurn = Math.max(0, -sinT);
        const dynamicBend =
          (0.08 + 0.64 * Math.pow(sideTurn, 1.35) + 0.28 * rearTurn) * (1 - 0.72 * focus);

        const burstEnergy = Math.max(0, Math.min(1, (burstMul - 1) / 3.6));
        uniforms.uTime.value = state.elapsed;
        uniforms.uBend.value = dynamicBend;
        uniforms.uWaveAmp.value = (0.045 + 0.06 * sideTurn + 0.025 * burstEnergy) * (1 - 0.6 * focus);
        uniforms.uHover.value = focus;

        // Subtle perspective depth scale + gentle face-window fade so portrait eyes stay dominant
        const depthNorm = (sinT + 1) * 0.5;
        const baseScale =
          state.orbitScale * (isCompact ? 0.66 + depthNorm * 0.24 : 0.78 + depthNorm * 0.26);
        group.scale.setScalar(baseScale * (1 + focus * 0.14));

        const relY = group.position.y / Math.max(0.01, state.portraitH);
        const absRelX = Math.abs(group.position.x) / Math.max(0.01, state.portraitW);
        const overFace =
          sinT > 0 && relY > 0.14 && relY < 0.36 && absRelX < 0.28
            ? 0.42 + (absRelX / 0.28) * 0.58
            : 1.0;

        const alpha =
          THREE.MathUtils.clamp((0.68 + depthNorm * 0.3 + focus * 0.22) * overFace, 0, 1) *
          state.fade;

        frontMat.opacity = alpha;
        backMat.opacity = alpha * 0.92;
      }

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

      // Latch ONCE on slight initial scroll — never hides or re-bursts on tiny scroll jitters
      if (!state.orbitTriggered && scrollTriggerHit && !state.orbitExit) {
        state.orbitTriggered = true;
        state.burstElapsed = 0;
        syncPortraitGeometry(false);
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

      const pr = state.rectDirty || !state.portraitRect ? portraitEl.getBoundingClientRect() : state.portraitRect;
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

    // Re-draw CanvasTextures once custom editorial fonts finish loading
    if (document.fonts?.ready) {
      Promise.race([
        Promise.all([
          document.fonts.load('400 68px "Instrument Serif"'),
          document.fonts.load('italic 400 68px "Instrument Serif"'),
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
      ringTracks.forEach((line) => {
        line.geometry.dispose();
        line.material.dispose();
      });
      cardEntries.forEach((entry) => {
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
