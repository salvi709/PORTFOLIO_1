import React, { useEffect, useRef } from "react";

export interface InteractiveNebulaShaderProps {
  hasActiveReminders?: boolean;
  hasUpcomingReminders?: boolean;
  disableCenterDimming?: boolean;
  className?: string;
  monochrome?: boolean;
  timeScale?: number;
}

const VERTEX_SHADER = `
  attribute vec2 aPosition;
  varying vec2 vUv;
  void main() {
    vUv = aPosition * 0.5 + 0.5;
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  uniform vec2 iResolution;
  uniform float iTime;
  uniform vec2 iMouse;
  uniform bool hasActiveReminders;
  uniform bool hasUpcomingReminders;
  uniform bool disableCenterDimming;
  uniform bool monochrome;
  varying vec2 vUv;

  #define t iTime
  mat2 m(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
  float map(vec3 p){
    p.xz *= m(t*0.4);
    p.xy *= m(t*0.3);
    vec3 q = p*2. + t;
    return length(p + vec3(sin(t*0.7))) * log(length(p)+1.0)
         + sin(q.x + sin(q.z + sin(q.y))) * 0.5 - 1.0;
  }

  void mainImage(out vec4 O, in vec2 fragCoord) {
    vec2 uv = fragCoord / min(iResolution.x, iResolution.y) - vec2(.9, .5);
    uv.x += .4;
    vec3 col = vec3(0.0);
    float d = 2.5;

    for (int i = 0; i <= 5; i++) {
      vec3 p = vec3(0,0,5.) + normalize(vec3(uv, -1.)) * d;
      float rz = map(p);
      float f  = clamp((rz - map(p + 0.1)) * 0.5, -0.1, 1.0);

      vec3 base = hasActiveReminders
        ? vec3(0.05,0.2,0.5) + vec3(4.0,2.0,5.0)*f
        : hasUpcomingReminders
        ? vec3(0.05,0.3,0.1) + vec3(2.0,5.0,1.0)*f
        : vec3(0.1,0.3,0.4) + vec3(5.0,2.5,3.0)*f;

      col = col * base + (1.0 - smoothstep(0.0, 2.5, rz)) * 0.7 * base;
      d += min(rz, 1.0);
    }

    float dist   = distance(fragCoord, iResolution*0.5);
    float radius = min(iResolution.x, iResolution.y) * 0.5;
    float dim    = disableCenterDimming
                 ? 1.0
                 : smoothstep(radius*0.3, radius*0.5, dist);

    if (monochrome) {
      float gray = clamp(dot(col, vec3(.299, .587, .114)), 0.0, 1.0);
      col = mix(vec3(.03), vec3(.969, .965, .949), gray);
    }
    O = vec4(col, 1.0);
    if (!disableCenterDimming) {
      O.rgb = mix(O.rgb * 0.3, O.rgb, dim);
    }
  }

  void main() {
    mainImage(gl_FragColor, vUv * iResolution);
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Lightweight native WebGL nebula shader (zero Three.js bundle overhead).
 */
export function InteractiveNebulaShader({
  hasActiveReminders = false,
  hasUpcomingReminders = false,
  disableCenterDimming = false,
  className = "",
  monochrome = true,
  timeScale = 1,
}: InteractiveNebulaShaderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef({
    hasActiveReminders,
    hasUpcomingReminders,
    disableCenterDimming,
    monochrome,
    timeScale,
  });
  propsRef.current = {
    hasActiveReminders,
    hasUpcomingReminders,
    disableCenterDimming,
    monochrome,
    timeScale,
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const canvas = document.createElement("canvas");
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";

    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: "low-power",
    });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
    }

    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const uResolution = gl.getUniformLocation(program, "iResolution");
    const uTime = gl.getUniformLocation(program, "iTime");
    const uMouse = gl.getUniformLocation(program, "iMouse");
    const uHasActive = gl.getUniformLocation(program, "hasActiveReminders");
    const uHasUpcoming = gl.getUniformLocation(program, "hasUpcomingReminders");
    const uDisableDim = gl.getUniformLocation(program, "disableCenterDimming");
    const uMonochrome = gl.getUniformLocation(program, "monochrome");

    gl.uniform2f(uMouse, 0, 0);
    container.appendChild(canvas);

    let logicalWidth = 1;
    let logicalHeight = 1;

    const onResize = () => {
      logicalWidth = Math.max(1, container.clientWidth);
      logicalHeight = Math.max(1, container.clientHeight);
      const dpr = Math.min(1, 900 / Math.max(window.innerWidth, window.innerHeight));
      const bw = Math.max(1, Math.round(logicalWidth * dpr));
      const bh = Math.max(1, Math.round(logicalHeight * dpr));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      gl.viewport(0, 0, bw, bh);
      gl.uniform2f(uResolution, logicalWidth, logicalHeight);
    };

    const observer = new ResizeObserver(onResize);
    observer.observe(container);
    onResize();

    let rafId = 0;
    let previousFrame = 0;
    const startTime = performance.now();

    const render = (now: number) => {
      rafId = requestAnimationFrame(render);
      if (document.hidden || now - previousFrame < 1000 / 30) return;
      previousFrame = now;

      const p = propsRef.current;
      const elapsedSeconds = ((now - startTime) / 1000) * p.timeScale;

      gl.uniform1f(uTime, elapsedSeconds);
      gl.uniform1i(uMonochrome, p.monochrome ? 1 : 0);
      gl.uniform1i(uHasActive, p.hasActiveReminders ? 1 : 0);
      gl.uniform1i(uHasUpcoming, p.hasUpcomingReminders ? 1 : 0);
      gl.uniform1i(uDisableDim, p.disableCenterDimming ? 1 : 0);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      if (canvas.parentNode === container) {
        container.removeChild(canvas);
      }
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`liquid-shader ${className}`}
      aria-hidden="true"
    />
  );
}

export default InteractiveNebulaShader;
