/* global window, document, performance, requestAnimationFrame, cancelAnimationFrame */
(function () {
  'use strict';

  const FPS_OPTIONS = [30, 45, 60];
  const PRESET_COUNT = 6;
  const TRAIL_LENGTH = 8;
  const RIPPLE_COUNT = 6;
  const AUDIO_LOW_BINS_MAX_INDEX = 16; // Average bins 0..16 inclusive

  const urlParams = new URLSearchParams(window.location.search);

  // ---------------------------------------------------------------------------
  // Core Wallpaper State (mirrors LivelyProperties.json defaults)
  // ---------------------------------------------------------------------------
  const state = {
    preset: 0,                // 0: Midnight Aurora, 1: Obsidian Topographic, 2: Rainy Studio Glass
    accentHex: '#4fd1c5',
    accentRgb: [0.31, 0.82, 0.77],
    targetFps: 30,            // 30, 45, or 60 (default 30 for cool MX330 idle thermals)
    targetFpsIndex: 0,
    renderScale: 0.75,        // 0.50 .. 1.00 (default 0.75)
    audioEnabled: true,
    audioSensitivity: 1.0,    // 0.00 .. 2.00 (slider 0..200%)
    cursorEnabled: true,
    showClock: false,
    audioSource: 'off',       // 'off' | 'pulse' | 'file' | 'tab' | 'mic'
    pulseAudible: false
  };

  // Runtime engine state
  let canvas = document.getElementById('wallpaper-canvas');
  let rendererMode = 'none';  // 'webgl2' | '2d'
  let gl = null;
  let glProgram = null;
  let glUniforms = null;
  let ctx2d = null;
  let contextLost = false;

  let rafId = null;
  let lastRenderTime = 0;
  let elapsedTime = 0;
  let bufferWidth = 1;
  let bufferHeight = 1;
  let resizeTimer = null;

  // Performance HUD tracking
  let fpsFrameCount = 0;
  let fpsWindowStart = performance.now();
  let measuredFps = 30.0;

  // Audio smoothing (exponentially damped, never jarring)
  let rawAudioTarget = 0;
  let smoothedAudio = 0;
  let lastAudioPacketTime = 0;
  const simAudioBins = new Float32Array(128);
  const latestLowBins = new Float32Array(AUDIO_LOW_BINS_MAX_INDEX + 1);
  const displayLowBins = new Float32Array(AUDIO_LOW_BINS_MAX_INDEX + 1);

  // Lazy Chrome Web Audio API test harness (instantiated only in Chrome standalone mode)
  let audioCtx = null;
  let analyserNode = null;
  let fftByteBins = null;
  let fftNormBins = null;
  let activeMediaStream = null;
  let mediaStreamSource = null;
  let localAudioEl = null;
  let localAudioSource = null;
  let localAudioObjectUrl = null;
  let audiblePulseTimer = null;
  let audiblePulseStep = 0;
  let specBarNodes = [];
  let demoCursorMode = false;

  // Cursor interaction, Aurora trail, and Rainy Glass ripples
  const cursorTarget = { x: 0.5, y: 0.5 };
  const cursorSmooth = { x: 0.5, y: 0.5 };
  let cursorActive = 0;
  let lastPointerMoveTime = 0;
  let pointerInside = false;

  const trailPoints = [];
  for (let i = 0; i < TRAIL_LENGTH; i++) {
    trailPoints.push({ x: 0.5, y: 0.5, intensity: 0 });
  }
  const trailUniformData = new Float32Array(TRAIL_LENGTH * 3);

  const ripples = [];
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    ripples.push({ x: 0.5, y: 0.5, age: 1.0, strength: 0.0 });
  }
  const rippleUniformData = new Float32Array(RIPPLE_COUNT * 4);
  let nextRippleIndex = 0;
  let lastRippleSpawnTime = 0;
  let lastRipplePos = { x: 0.5, y: 0.5 };
  let ambientRippleTimer = 1.6;

  // 2D fallback deterministic particles (stars, rain streaks, sakura petals, skyline)
  const fallbackStars = [];
  const fallbackRain = [];
  const fallbackPetals = [];
  const fallbackSkyline = [];

  // Standalone browser preview drawer state
  let isInternalPropertyUpdate = false;
  let standaloneEnabled = false;
  let drawerOpen = false;
  let hudIdleTimer = null;
  let clockTimer = null;
  let lastClockMinuteKey = '';

  // Cached DOM references
  const dom = {
    clockRoot: document.getElementById('corner-clock'),
    clockTime: document.getElementById('clock-time'),
    clockDate: document.getElementById('clock-date'),
    standaloneUi: document.getElementById('standalone-ui'),
    perfReadout: document.getElementById('perf-readout'),
    drawerToggle: document.getElementById('drawer-toggle'),
    drawerClose: document.getElementById('drawer-close'),
    previewDrawer: document.getElementById('preview-drawer'),
    drawerSubtitle: document.getElementById('drawer-subtitle'),
    ctrlPreset: document.getElementById('ctrl-preset'),
    ctrlAccent: document.getElementById('ctrl-accent'),
    valAccent: document.getElementById('val-accent'),
    swatches: Array.from(document.querySelectorAll('.swatch')),
    fpsButtons: Array.from(document.querySelectorAll('.seg-btn')),
    ctrlScale: document.getElementById('ctrl-scale'),
    valScale: document.getElementById('val-scale'),
    ctrlAudio: document.getElementById('ctrl-audio'),
    ctrlAudioSens: document.getElementById('ctrl-audio-sens'),
    valAudioSens: document.getElementById('val-audio-sens'),
    ctrlCursor: document.getElementById('ctrl-cursor'),
    ctrlClock: document.getElementById('ctrl-clock'),
    audioSourceBadge: document.getElementById('audio-source-badge'),
    audioSrcButtons: Array.from(document.querySelectorAll('.audio-src-btn')),
    audioPulseControls: document.getElementById('audio-pulse-controls'),
    ctrlPulseAudible: document.getElementById('ctrl-pulse-audible'),
    audioFileControls: document.getElementById('audio-file-controls'),
    ctrlAudioFile: document.getElementById('ctrl-audio-file'),
    btnPickAudio: document.getElementById('btn-pick-audio'),
    btnPlayAudio: document.getElementById('btn-play-audio'),
    audioFileName: document.getElementById('audio-file-name'),
    audioSpectrum: document.getElementById('audio-spectrum'),
    audioMeterFill: document.getElementById('audio-meter-fill'),
    audioStatusMsg: document.getElementById('audio-status-msg'),
    statFps: document.getElementById('stat-fps'),
    statRes: document.getElementById('stat-res'),
    statEngine: document.getElementById('stat-engine')
  };

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  function clamp(val, min, max) {
    return val < min ? min : val > max ? max : val;
  }

  function parseHexColor(hex) {
    if (typeof hex !== 'string') {
      return null;
    }
    const clean = hex.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      const r = parseInt(clean.slice(0, 2), 16) / 255;
      const g = parseInt(clean.slice(2, 4), 16) / 255;
      const b = parseInt(clean.slice(4, 6), 16) / 255;
      return { hex: '#' + clean.toLowerCase(), rgb: [r, g, b] };
    }
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      const r = parseInt(clean[0] + clean[0], 16) / 255;
      const g = parseInt(clean[1] + clean[1], 16) / 255;
      const b = parseInt(clean[2] + clean[2], 16) / 255;
      return {
        hex: '#' + (clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]).toLowerCase(),
        rgb: [r, g, b]
      };
    }
    return null;
  }

  function rgbCss(rgb, alpha) {
    const r = Math.round(clamp(rgb[0], 0, 1) * 255);
    const g = Math.round(clamp(rgb[1], 0, 1) * 255);
    const b = Math.round(clamp(rgb[2], 0, 1) * 255);
    return alpha === undefined
      ? `rgb(${r}, ${g}, ${b})`
      : `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
  }

  function seededRandom(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function detectEmbeddedLively() {
    const forced = urlParams.get('preview');
    if (forced === '1' || forced === 'true') {
      return false;
    }
    if (forced === '0' || forced === 'false') {
      return true;
    }
    const ua = navigator.userAgent || '';
    const hasWebView2 = Boolean(window.chrome && window.chrome.webview);
    const hasCefSharp = Boolean(window.cefSharp || window.CefSharp);
    const hasLivelyUA = /lively/i.test(ua);
    return hasWebView2 || hasCefSharp || hasLivelyUA;
  }

  // ---------------------------------------------------------------------------
  // Canvas Sizing (DPR strictly capped at 1.0 + renderScale 0.5..1.0)
  // ---------------------------------------------------------------------------
  function resizeCanvas() {
    if (!canvas) {
      return;
    }
    // Cap devicePixelRatio at 1.0 for MX330 fill-rate efficiency
    const effectiveDpr = Math.min(window.devicePixelRatio || 1, 1.0);
    const scale = clamp(state.renderScale, 0.5, 1.0);
    const targetW = Math.max(1, Math.round(window.innerWidth * effectiveDpr * scale));
    const targetH = Math.max(1, Math.round(window.innerHeight * effectiveDpr * scale));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    bufferWidth = canvas.width;
    bufferHeight = canvas.height;

    if (rendererMode === 'webgl2' && gl && !contextLost) {
      gl.viewport(0, 0, bufferWidth, bufferHeight);
    }

    updateStatsReadout();
  }

  function scheduleResize() {
    if (resizeTimer) {
      window.clearTimeout(resizeTimer);
    }
    resizeTimer = window.setTimeout(function () {
      resizeTimer = null;
      resizeCanvas();
    }, 80);
  }

  // ---------------------------------------------------------------------------
  // WebGL2 Renderer
  // ---------------------------------------------------------------------------
  function compileShader(context, type, source) {
    const shader = context.createShader(type);
    if (!shader) {
      return null;
    }
    context.shaderSource(shader, source);
    context.compileShader(shader);
    if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
      const log = context.getShaderInfoLog(shader);
      console.warn('[Obsidian Drift] Shader compile error:', log);
      context.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function initWebGL2() {
    if (!window.OBSIDIAN_SHADERS || urlParams.get('renderer') === '2d') {
      return false;
    }

    const contextOptions = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power'
    };

    try {
      gl = canvas.getContext('webgl2', contextOptions);
    } catch (err) {
      gl = null;
    }

    if (!gl) {
      return false;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, window.OBSIDIAN_SHADERS.vertex);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, window.OBSIDIAN_SHADERS.fragment);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return false;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return false;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('[Obsidian Drift] Program link error:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return false;
    }

    glProgram = program;
    gl.useProgram(glProgram);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    glUniforms = {
      uResolution: gl.getUniformLocation(glProgram, 'uResolution'),
      uTime: gl.getUniformLocation(glProgram, 'uTime'),
      uPreset: gl.getUniformLocation(glProgram, 'uPreset'),
      uAccent: gl.getUniformLocation(glProgram, 'uAccent'),
      uAudio: gl.getUniformLocation(glProgram, 'uAudio'),
      uCursor: gl.getUniformLocation(glProgram, 'uCursor'),
      uCursorActive: gl.getUniformLocation(glProgram, 'uCursorActive'),
      uTrail: gl.getUniformLocation(glProgram, 'uTrail'),
      uRipples: gl.getUniformLocation(glProgram, 'uRipples')
    };

    rendererMode = 'webgl2';
    ctx2d = null;
    contextLost = false;
    return true;
  }

  function renderWebGL2Frame() {
    if (!gl || !glProgram || contextLost) {
      return;
    }

    for (let i = 0; i < TRAIL_LENGTH; i++) {
      const pt = trailPoints[i];
      const base = i * 3;
      trailUniformData[base] = pt.x;
      trailUniformData[base + 1] = pt.y;
      trailUniformData[base + 2] = pt.intensity;
    }

    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const rip = ripples[i];
      const base = i * 4;
      rippleUniformData[base] = rip.x;
      rippleUniformData[base + 1] = rip.y;
      rippleUniformData[base + 2] = rip.age;
      rippleUniformData[base + 3] = rip.strength;
    }

    gl.useProgram(glProgram);
    gl.uniform2f(glUniforms.uResolution, bufferWidth, bufferHeight);
    gl.uniform1f(glUniforms.uTime, elapsedTime);
    gl.uniform1i(glUniforms.uPreset, state.preset);
    gl.uniform3f(glUniforms.uAccent, state.accentRgb[0], state.accentRgb[1], state.accentRgb[2]);
    gl.uniform1f(glUniforms.uAudio, smoothedAudio);
    gl.uniform2f(glUniforms.uCursor, cursorSmooth.x, cursorSmooth.y);
    gl.uniform1f(glUniforms.uCursorActive, cursorActive);
    gl.uniform3fv(glUniforms.uTrail, trailUniformData);
    gl.uniform4fv(glUniforms.uRipples, rippleUniformData);

    // Fullscreen single-triangle draw (no vertex buffers needed)
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---------------------------------------------------------------------------
  // Automatic Canvas 2D Fallback Renderer (supports all 6 presets)
  // ---------------------------------------------------------------------------
  function initFallbackAssets() {
    if (fallbackStars.length === 0) {
      const rand = seededRandom(42071);
      for (let i = 0; i < 52; i++) {
        fallbackStars.push({
          x: rand(),
          y: rand() * 0.72,
          r: 0.6 + rand() * 1.15,
          speed: 0.5 + rand() * 1.1,
          phase: rand() * Math.PI * 2
        });
      }
    }

    if (fallbackRain.length === 0) {
      const rand = seededRandom(9137);
      for (let i = 0; i < 64; i++) {
        const layer = i % 3; // 0: far, 1: mid, 2: near
        fallbackRain.push({
          x: rand(),
          y: rand(),
          len: 0.045 + layer * 0.025 + rand() * 0.02,
          speed: 0.28 + layer * 0.16 + rand() * 0.08,
          alpha: 0.12 + layer * 0.10 + rand() * 0.06,
          width: 0.8 + layer * 0.4
        });
      }
    }

    if (fallbackPetals.length === 0) {
      const rand = seededRandom(77321);
      for (let i = 0; i < 38; i++) {
        fallbackPetals.push({
          x: rand(),
          y: rand(),
          size: 3.5 + rand() * 4.5,
          speedX: 0.025 + rand() * 0.04,
          speedY: 0.032 + rand() * 0.045,
          phase: rand() * Math.PI * 2,
          spin: 0.8 + rand() * 1.6,
          alpha: 0.35 + rand() * 0.45
        });
      }
    }

    if (fallbackSkyline.length === 0) {
      const rand = seededRandom(55109);
      const count = 18;
      for (let i = 0; i < count; i++) {
        fallbackSkyline.push({
          x: i / count,
          w: (1 / count) * (0.72 + rand() * 0.28),
          h: 0.16 + rand() * 0.30,
          hasNeon: rand() > 0.62,
          magenta: rand() > 0.5,
          seed: Math.floor(rand() * 1000)
        });
      }
    }
  }

  function replaceCanvasElement() {
    const fresh = document.createElement('canvas');
    fresh.id = canvas.id;
    fresh.setAttribute('aria-hidden', 'true');
    canvas.parentNode.replaceChild(fresh, canvas);
    canvas = fresh;
  }

  function initCanvas2DFallback(needsFreshCanvas) {
    if (needsFreshCanvas || gl) {
      replaceCanvasElement();
    }
    ctx2d = canvas.getContext('2d', { alpha: false });
    if (!ctx2d) {
      replaceCanvasElement();
      ctx2d = canvas.getContext('2d', { alpha: false });
    }
    gl = null;
    glProgram = null;
    glUniforms = null;
    rendererMode = '2d';
    initFallbackAssets();
    updateEngineLabels();
  }

  function drawFallbackAurora(ctx, w, h, t) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#07090f');
    bg.addColorStop(0.55, '#0b1120');
    bg.addColorStop(1, '#111827');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Stars
    for (let i = 0; i < fallbackStars.length; i++) {
      const s = fallbackStars[i];
      const twinkle = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.fillStyle = `rgba(205, 224, 245, ${(twinkle * 0.55).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drifting aurora ribbons
    const harmonic = [
      clamp(state.accentRgb[2] * 0.65 + 0.16, 0, 1),
      clamp(state.accentRgb[0] * 0.48 + 0.22, 0, 1),
      clamp(state.accentRgb[1] * 0.72 + 0.28, 0, 1)
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const bands = [
      { yBase: 0.44, amp: 0.085, freq: 2.3, speed: 0.24, height: 0.34, col: state.accentRgb, alpha: 0.25 },
      { yBase: 0.34, amp: 0.075, freq: 1.8, speed: -0.19, height: 0.30, col: harmonic, alpha: 0.18 }
    ];

    for (let b = 0; b < bands.length; b++) {
      const band = bands[b];
      const boost = 1 + smoothedAudio * 0.38;
      const grad = ctx.createLinearGradient(0, (band.yBase - band.height) * h, 0, (band.yBase + 0.12) * h);
      grad.addColorStop(0, rgbCss(band.col, 0));
      grad.addColorStop(0.55, rgbCss(band.col, band.alpha * boost * 0.55));
      grad.addColorStop(0.82, rgbCss(band.col, band.alpha * boost));
      grad.addColorStop(1, rgbCss(band.col, 0));

      ctx.fillStyle = grad;
      ctx.beginPath();
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const nx = i / steps;
        const wave = Math.sin(nx * Math.PI * band.freq + t * band.speed) * band.amp
          + Math.sin(nx * Math.PI * 4.1 - t * band.speed * 0.7) * (band.amp * 0.35);
        const y = (band.yBase + wave * (1 + smoothedAudio * 0.22)) * h;
        if (i === 0) ctx.moveTo(nx * w, y);
        else ctx.lineTo(nx * w, y);
      }
      ctx.lineTo(w, (band.yBase - band.height) * h);
      ctx.lineTo(0, (band.yBase - band.height) * h);
      ctx.closePath();
      ctx.fill();
    }

    // Cursor light trail
    if (cursorActive > 0.01) {
      for (let i = 0; i < TRAIL_LENGTH; i++) {
        const pt = trailPoints[i];
        if (pt.intensity <= 0.01) continue;
        const cx = pt.x * w;
        const cy = (1 - pt.y) * h;
        const rad = Math.max(w, h) * (0.095 - i * 0.007);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, rgbCss(state.accentRgb, pt.intensity * 0.14 * cursorActive));
        g.addColorStop(1, rgbCss(state.accentRgb, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawFallbackTopographic(ctx, w, h, t) {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.05, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    bg.addColorStop(0, '#0f1624');
    bg.addColorStop(1, '#07090f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const cx = cursorSmooth.x * w;
    const cy = (1 - cursorSmooth.y) * h;
    const lines = 16;
    const cols = 42;
    const radius = Math.min(w, h) * 0.28;

    ctx.lineCap = 'round';
    for (let l = 0; l < lines; l++) {
      const baseRatio = (l + 0.5) / lines;
      const isMajor = l % 4 === 0;
      const baseY = baseRatio * h;

      ctx.beginPath();
      let maxProximity = 0;
      for (let i = 0; i <= cols; i++) {
        const nx = i / cols;
        const x = nx * w;
        const wave = Math.sin(nx * 5.2 + l * 0.65 + t * 0.22) * (h * 0.026)
          + Math.cos(nx * 2.9 - l * 0.42 - t * 0.16) * (h * 0.018) * (1 + smoothedAudio * 0.35);
        let y = baseY + wave;

        if (cursorActive > 0.01) {
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.hypot(dx, dy);
          if (dist < radius) {
            const p = Math.exp(-(dist * dist) / (radius * radius * 0.28)) * cursorActive;
            y += (dy >= 0 ? 1 : -1) * p * h * 0.032;
            if (p > maxProximity) maxProximity = p;
          }
        }

        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      const accentMix = clamp((isMajor ? 0.38 : 0.08) + maxProximity * 0.72 + smoothedAudio * 0.18, 0, 1);
      const r = 0.22 * (1 - accentMix) + state.accentRgb[0] * accentMix;
      const g = 0.29 * (1 - accentMix) + state.accentRgb[1] * accentMix;
      const b = 0.40 * (1 - accentMix) + state.accentRgb[2] * accentMix;
      const alpha = clamp((isMajor ? 0.44 : 0.22) + maxProximity * 0.42 + smoothedAudio * 0.12, 0, 0.9);

      ctx.strokeStyle = rgbCss([r, g, b], alpha);
      ctx.lineWidth = isMajor ? 1.5 : 1.0;
      ctx.stroke();
    }

    if (cursorActive > 0.01) {
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 0.8);
      glow.addColorStop(0, rgbCss(state.accentRgb, 0.08 * cursorActive));
      glow.addColorStop(1, rgbCss(state.accentRgb, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    }
  }

  function drawFallbackRainyGlass(ctx, w, h, dt) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#07090f');
    bg.addColorStop(0.52, '#0b1120');
    bg.addColorStop(1, '#111827');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Ambient twilight bokeh
    const bokehSpots = [
      { x: 0.26 * w, y: 0.36 * h, r: Math.max(w, h) * 0.32, col: state.accentRgb, a: 0.095 },
      { x: 0.72 * w, y: 0.56 * h, r: Math.max(w, h) * 0.28, col: [0.34, 0.29, 0.30], a: 0.085 }
    ];
    for (let i = 0; i < bokehSpots.length; i++) {
      const b = bokehSpots[i];
      const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      grad.addColorStop(0, rgbCss(b.col, b.a * (1 + smoothedAudio * 0.35)));
      grad.addColorStop(1, rgbCss(b.col, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Lightweight 2D falling rain streaks
    ctx.lineCap = 'round';
    const slantX = -0.11;
    for (let i = 0; i < fallbackRain.length; i++) {
      const drop = fallbackRain[i];
      drop.y += drop.speed * dt;
      drop.x += drop.speed * slantX * dt;
      if (drop.y > 1.12) {
        drop.y = -0.08;
        drop.x = ((drop.x % 1) + 1) % 1;
      }
      if (drop.x < -0.05) drop.x += 1.1;

      const x1 = drop.x * w;
      const y1 = drop.y * h;
      const x0 = x1 - slantX * drop.len * h;
      const y0 = y1 - drop.len * h;

      const grad = ctx.createLinearGradient(x0, y0, x1, y1);
      grad.addColorStop(0, rgbCss(state.accentRgb, 0));
      grad.addColorStop(1, `rgba(182, 208, 232, ${(drop.alpha * (1 + smoothedAudio * 0.2)).toFixed(3)})`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = drop.width;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // Soft concentric ripple pulses
    const maxDim = Math.min(w, h);
    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const rip = ripples[i];
      if (rip.strength <= 0.002 || rip.age >= 1.0) continue;
      const rx = rip.x * w;
      const ry = (1 - rip.y) * h;
      const fade = (1 - rip.age) * (1 - rip.age) * Math.min(1, rip.age / 0.08) * rip.strength;
      const r1 = (0.015 + rip.age * 0.22) * maxDim;

      ctx.strokeStyle = rgbCss(state.accentRgb, fade * 0.45);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rx, ry, r1, 0, Math.PI * 2);
      ctx.stroke();

      const r2 = r1 - 0.032 * maxDim;
      if (r2 > 2) {
        ctx.strokeStyle = rgbCss(state.accentRgb, fade * 0.24);
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(rx, ry, r2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  function drawFallbackSakuraShrine(ctx, w, h, t, dt) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#07090f');
    bg.addColorStop(0.55, '#0d1224');
    bg.addColorStop(1, '#18162a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Stars
    for (let i = 0; i < fallbackStars.length; i++) {
      const s = fallbackStars[i];
      const twinkle = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.fillStyle = `rgba(218, 232, 250, ${(twinkle * 0.55).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h * 0.82, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crescent moon & halo (screen-composited glow avoids cutout seam)
    const mx = w * 0.76;
    const my = h * 0.28;
    const mr = Math.min(w, h) * 0.075;
    ctx.fillStyle = 'rgba(240, 244, 255, 0.92)';
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0a0f1e';
    ctx.beginPath();
    ctx.arc(mx + mr * 0.35, my - mr * 0.24, mr * 0.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const halo = ctx.createRadialGradient(mx, my, mr * 0.3, mx, my, mr * 4.2);
    halo.addColorStop(0, `rgba(225, 218, 244, ${(0.22 * (1 + smoothedAudio * 0.3)).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(225, 218, 244, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, mr * 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Sanctuary lantern glow behind Torii gate
    const gx = w * 0.32;
    const gy = h * 0.84;
    const sanctuary = ctx.createRadialGradient(gx, gy - h * 0.11, 4, gx, gy - h * 0.11, Math.min(w, h) * 0.3);
    sanctuary.addColorStop(0, `rgba(236, 152, 174, ${(0.20 + smoothedAudio * 0.12).toFixed(3)})`);
    sanctuary.addColorStop(1, 'rgba(236, 152, 174, 0)');
    ctx.fillStyle = sanctuary;
    ctx.fillRect(0, 0, w, h);

    // Distant mountain ridge
    ctx.fillStyle = '#0a0d17';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= 32; i++) {
      const nx = i / 32;
      const y = h * (0.76 - 0.055 * Math.sin(nx * 4.2 + 0.9) - 0.02 * Math.cos(nx * 9.0));
      ctx.lineTo(nx * w, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Minimalist Torii gate silhouette
    const scale = Math.min(w, h);
    ctx.fillStyle = '#06080f';
    ctx.fillRect(gx - scale * 0.095, gy - scale * 0.27, scale * 0.020, scale * 0.29);
    ctx.fillRect(gx + scale * 0.075, gy - scale * 0.27, scale * 0.020, scale * 0.29);
    ctx.fillRect(gx - scale * 0.135, gy - scale * 0.22, scale * 0.270, scale * 0.017);
    ctx.fillRect(gx - scale * 0.012, gy - scale * 0.265, scale * 0.024, scale * 0.045);
    ctx.beginPath();
    ctx.moveTo(gx - scale * 0.175, gy - scale * 0.295);
    ctx.quadraticCurveTo(gx, gy - scale * 0.262, gx + scale * 0.175, gy - scale * 0.295);
    ctx.lineTo(gx + scale * 0.165, gy - scale * 0.266);
    ctx.quadraticCurveTo(gx, gy - scale * 0.242, gx - scale * 0.165, gy - scale * 0.266);
    ctx.closePath();
    ctx.fill();

    // Foreground ridge
    ctx.fillRect(0, h * 0.85, w, h * 0.16);

    // Tumbling sakura petals
    const petalRgb = [
      0.95 * 0.6 + state.accentRgb[0] * 0.4,
      0.66 * 0.6 + state.accentRgb[1] * 0.4,
      0.79 * 0.6 + state.accentRgb[2] * 0.4
    ];
    for (let i = 0; i < fallbackPetals.length; i++) {
      const p = fallbackPetals[i];
      p.x += p.speedX * dt;
      p.y += p.speedY * dt;
      if (p.x > 1.05) p.x -= 1.1;
      if (p.y > 1.05) p.y -= 1.1;

      const px = p.x * w + Math.sin(t * 0.9 + p.phase) * 14;
      const py = p.y * h;
      const rx = p.size * (0.45 + 0.55 * Math.abs(Math.sin(t * p.spin + p.phase)));
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(t * p.spin * 0.7 + p.phase);
      ctx.fillStyle = rgbCss(petalRgb, p.alpha * (0.8 + smoothedAudio * 0.2));
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, p.size * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawFallbackShinkaiStarfall(ctx, w, h, t) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#06080f');
    bg.addColorStop(0.42, '#0c152d');
    bg.addColorStop(0.72, '#1c1b36');
    bg.addColorStop(0.86, '#332035');
    bg.addColorStop(1, '#07090f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Stars
    for (let i = 0; i < fallbackStars.length; i++) {
      const s = fallbackStars[i];
      const twinkle = 0.48 + 0.52 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.fillStyle = `rgba(220, 236, 255, ${(twinkle * 0.68).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h * 0.85, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Split diagonal anime comet
    const cx = w * 0.60 + Math.sin(t * 0.08) * 18;
    const cy = h * 0.33 - Math.sin(t * 0.08) * 8;
    const tx = cx - w * 0.34;
    const ty = cy - h * 0.22;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const tail1 = ctx.createLinearGradient(cx, cy, tx, ty);
    tail1.addColorStop(0, rgbCss(state.accentRgb, 0.72 * (1 + smoothedAudio * 0.3)));
    tail1.addColorStop(1, rgbCss(state.accentRgb, 0));
    ctx.strokeStyle = tail1;
    ctx.lineWidth = Math.max(3, Math.min(w, h) * 0.014);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    const tail2 = ctx.createLinearGradient(cx - 10, cy + 4, tx + 24, ty + 48);
    tail2.addColorStop(0, 'rgba(218, 128, 192, 0.48)');
    tail2.addColorStop(1, 'rgba(218, 128, 192, 0)');
    ctx.strokeStyle = tail2;
    ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.009);
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy + 4);
    ctx.lineTo(tx + 24, ty + 48);
    ctx.stroke();

    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(w, h) * 0.11);
    core.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    core.addColorStop(0.25, rgbCss(state.accentRgb, 0.42));
    core.addColorStop(1, rgbCss(state.accentRgb, 0));
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(w, h) * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Mountain ridge & dark lake strip
    ctx.fillStyle = '#060810';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= 32; i++) {
      const nx = i / 32;
      const y = h * (0.84 - 0.045 * Math.sin(nx * 5.2 + 0.6) - 0.022 * Math.cos(nx * 10.5));
      ctx.lineTo(nx * w, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Lake reflection shimmer
    const lakeY = h * 0.89;
    ctx.fillStyle = '#080c17';
    ctx.fillRect(0, lakeY, w, h - lakeY);
    const refl = ctx.createRadialGradient(cx, lakeY + (h - lakeY) * 0.4, 2, cx, lakeY + (h - lakeY) * 0.4, w * 0.16);
    refl.addColorStop(0, rgbCss(state.accentRgb, 0.25));
    refl.addColorStop(1, rgbCss(state.accentRgb, 0));
    ctx.fillStyle = refl;
    ctx.fillRect(0, lakeY, w, h - lakeY);
  }

  function drawFallbackNeoTokyoRain(ctx, w, h, t, dt) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#07090f');
    bg.addColorStop(0.55, '#0c1222');
    bg.addColorStop(1, '#12182b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Dual neon city mist
    const mistL = ctx.createRadialGradient(w * 0.24, h * 0.72, 0, w * 0.24, h * 0.72, w * 0.38);
    mistL.addColorStop(0, rgbCss(state.accentRgb, 0.15 * (1 + smoothedAudio * 0.3)));
    mistL.addColorStop(1, rgbCss(state.accentRgb, 0));
    ctx.fillStyle = mistL;
    ctx.fillRect(0, 0, w, h);

    const mistR = ctx.createRadialGradient(w * 0.78, h * 0.70, 0, w * 0.78, h * 0.70, w * 0.35);
    mistR.addColorStop(0, `rgba(196, 78, 148, ${(0.13 * (1 + smoothedAudio * 0.3)).toFixed(3)})`);
    mistR.addColorStop(1, 'rgba(196, 78, 148, 0)');
    ctx.fillStyle = mistR;
    ctx.fillRect(0, 0, w, h);

    // Layered skyline buildings + glowing neon strips & micro-windows
    for (let i = 0; i < fallbackSkyline.length; i++) {
      const b = fallbackSkyline[i];
      const bx = b.x * w;
      const bw = b.w * w;
      const bh = b.h * h;
      const by = h - bh;

      ctx.fillStyle = '#070a14';
      ctx.fillRect(bx, by, bw, bh);

      const neonCol = b.magenta ? [0.78, 0.32, 0.58] : state.accentRgb;
      if (b.hasNeon) {
        ctx.fillStyle = rgbCss(neonCol, 0.52 + smoothedAudio * 0.25);
        ctx.fillRect(bx + bw * 0.18, by + bh * 0.14, Math.max(2, bw * 0.06), bh * 0.52);
      }

      const rand = seededRandom(b.seed + 13);
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 3; c++) {
          if (rand() > 0.76) {
            ctx.fillStyle = rand() > 0.65 ? rgbCss(neonCol, 0.45) : 'rgba(226, 202, 168, 0.45)';
            ctx.fillRect(bx + bw * (0.28 + c * 0.22), by + bh * (0.14 + r * 0.10), Math.max(2, bw * 0.11), 2.5);
          }
        }
      }
    }

    // Slanted neon-tinted rain streaks
    ctx.lineCap = 'round';
    const slantX = -0.12;
    for (let i = 0; i < fallbackRain.length; i++) {
      const drop = fallbackRain[i];
      drop.y += drop.speed * 1.15 * dt;
      drop.x += drop.speed * 1.15 * slantX * dt;
      if (drop.y > 1.12) {
        drop.y = -0.08;
        drop.x = ((drop.x % 1) + 1) % 1;
      }
      if (drop.x < -0.05) drop.x += 1.1;

      const x1 = drop.x * w;
      const y1 = drop.y * h;
      const x0 = x1 - slantX * drop.len * h;
      const y0 = y1 - drop.len * h;
      ctx.strokeStyle = rgbCss(state.accentRgb, drop.alpha * (0.9 + smoothedAudio * 0.25));
      ctx.lineWidth = drop.width;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
  }

  function render2DFrame(dt) {
    if (!ctx2d) {
      return;
    }
    if (state.preset === 0) {
      drawFallbackAurora(ctx2d, bufferWidth, bufferHeight, elapsedTime);
    } else if (state.preset === 1) {
      drawFallbackTopographic(ctx2d, bufferWidth, bufferHeight, elapsedTime);
    } else if (state.preset === 2) {
      drawFallbackRainyGlass(ctx2d, bufferWidth, bufferHeight, dt);
    } else if (state.preset === 3) {
      drawFallbackSakuraShrine(ctx2d, bufferWidth, bufferHeight, elapsedTime, dt);
    } else if (state.preset === 4) {
      drawFallbackShinkaiStarfall(ctx2d, bufferWidth, bufferHeight, elapsedTime);
    } else {
      drawFallbackNeoTokyoRain(ctx2d, bufferWidth, bufferHeight, elapsedTime, dt);
    }
  }

  // ---------------------------------------------------------------------------
  // Simulation Updates (Audio Damping, Cursor Trail, Ripples)
  // ---------------------------------------------------------------------------
  function spawnRipple(uvX, uvY, strength) {
    const rip = ripples[nextRippleIndex];
    rip.x = clamp(uvX, 0, 1);
    rip.y = clamp(uvY, 0, 1);
    rip.age = 0.0;
    rip.strength = clamp(strength, 0.15, 1.0);
    nextRippleIndex = (nextRippleIndex + 1) % RIPPLE_COUNT;
  }

  function ensureChromeAudioContext() {
    if (!audioCtx) {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) {
        return false;
      }
      audioCtx = new AudioContextCtor();
      analyserNode = audioCtx.createAnalyser();
      analyserNode.fftSize = 256; // Produces 128 bins matching Lively's audioArray length
      analyserNode.smoothingTimeConstant = 0.65;
      fftByteBins = new Uint8Array(analyserNode.frequencyBinCount);
      fftNormBins = new Float32Array(analyserNode.frequencyBinCount);
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () {});
    }
    return true;
  }

  function setAudioStatusMessage(text, isWarning) {
    if (!dom.audioStatusMsg) {
      return;
    }
    if (!text) {
      dom.audioStatusMsg.textContent = '';
      dom.audioStatusMsg.hidden = true;
      dom.audioStatusMsg.classList.remove('is-warn');
      return;
    }
    dom.audioStatusMsg.textContent = text;
    dom.audioStatusMsg.hidden = false;
    dom.audioStatusMsg.classList.toggle('is-warn', Boolean(isWarning));
  }

  function triggerAudiblePulseBeat() {
    if (!audioCtx || !analyserNode || audioCtx.state !== 'running') {
      return;
    }
    const now = audioCtx.currentTime;
    const isAccentBeat = audiblePulseStep % 4 === 0;
    audiblePulseStep++;

    // Warm sub-bass kick routed into AnalyserNode + speakers at comfortable volume
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isAccentBeat ? 112 : 96, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isAccentBeat ? 260 : 190, now);

    const peak = isAccentBeat ? 0.24 : 0.16;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(analyserNode);
    gain.connect(audioCtx.destination);

    osc.start(now);
    osc.stop(now + 0.38);
  }

  function startAudiblePulseLoop() {
    stopAudiblePulseLoop();
    if (!ensureChromeAudioContext()) {
      setAudioStatusMessage('Web Audio API is unavailable in this browser.', true);
      state.pulseAudible = false;
      syncAudioTestUi();
      return;
    }
    audiblePulseStep = 0;
    triggerAudiblePulseBeat();
    // ~104 BPM (576ms per beat)
    audiblePulseTimer = window.setInterval(triggerAudiblePulseBeat, 576);
  }

  function stopAudiblePulseLoop() {
    if (audiblePulseTimer) {
      window.clearInterval(audiblePulseTimer);
      audiblePulseTimer = null;
    }
  }

  function stopMediaStreamCapture() {
    if (mediaStreamSource) {
      try {
        mediaStreamSource.disconnect();
      } catch (err) {}
      mediaStreamSource = null;
    }
    if (activeMediaStream) {
      activeMediaStream.getTracks().forEach(function (track) {
        track.onended = null;
        try {
          track.stop();
        } catch (err) {}
      });
      activeMediaStream = null;
    }
  }

  function stopChromeAudioSources(keepLocalAudioFile) {
    stopAudiblePulseLoop();
    stopMediaStreamCapture();
    if (localAudioEl && !localAudioEl.paused) {
      localAudioEl.pause();
    }
    if (!keepLocalAudioFile && localAudioEl) {
      if (dom.btnPlayAudio) {
        dom.btnPlayAudio.textContent = 'Play';
      }
    }
  }

  function syncAudioTestUi() {
    if (!standaloneEnabled) {
      return;
    }
    const labels = {
      off: 'Off',
      pulse: state.pulseAudible ? 'Synth' : 'Pulse',
      file: 'File',
      tab: 'Tab Live',
      mic: 'Mic Live'
    };

    if (dom.audioSourceBadge) {
      dom.audioSourceBadge.textContent = labels[state.audioSource] || 'Off';
      dom.audioSourceBadge.classList.toggle('is-live', state.audioSource !== 'off');
    }

    dom.audioSrcButtons.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.audioSrc === state.audioSource);
    });

    if (dom.audioPulseControls) {
      dom.audioPulseControls.hidden = state.audioSource !== 'pulse';
    }
    if (dom.ctrlPulseAudible) {
      dom.ctrlPulseAudible.checked = state.pulseAudible;
    }
    if (dom.audioFileControls) {
      dom.audioFileControls.hidden = state.audioSource !== 'file';
    }
    if (dom.btnPlayAudio && localAudioEl) {
      dom.btnPlayAudio.textContent = localAudioEl.paused ? 'Play' : 'Pause';
    }
  }

  function ensureLocalAudioElement() {
    if (localAudioEl) {
      return true;
    }
    if (!ensureChromeAudioContext()) {
      setAudioStatusMessage('Web Audio API is unavailable in this browser.', true);
      return false;
    }
    localAudioEl = document.createElement('audio');
    localAudioEl.loop = true;
    localAudioEl.preload = 'auto';
    localAudioSource = audioCtx.createMediaElementSource(localAudioEl);
    localAudioSource.connect(analyserNode);
    localAudioSource.connect(audioCtx.destination);

    localAudioEl.addEventListener('play', syncAudioTestUi);
    localAudioEl.addEventListener('pause', syncAudioTestUi);
    localAudioEl.addEventListener('ended', syncAudioTestUi);
    return true;
  }

  async function startLiveCapture(mode) {
    if (!window.isSecureContext || !navigator.mediaDevices) {
      setAudioStatusMessage(
        'Tab/Mic capture needs localhost (run: python -m http.server 8080). Use File or Pulse on file://.',
        true
      );
      state.audioSource = 'off';
      syncAudioTestUi();
      return;
    }

    if (!ensureChromeAudioContext()) {
      setAudioStatusMessage('Web Audio API is unavailable in this browser.', true);
      state.audioSource = 'off';
      syncAudioTestUi();
      return;
    }

    setAudioStatusMessage(
      mode === 'tab'
        ? 'Select a Chrome tab or screen and tick "Also share audio"...'
        : 'Requesting microphone permission...',
      false
    );

    try {
      let stream;
      if (mode === 'tab') {
        if (!navigator.mediaDevices.getDisplayMedia) {
          throw new Error('Display audio capture is not supported in this browser.');
        }
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
      } else {
        stream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
      }

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        stream.getTracks().forEach(function (t) { t.stop(); });
        setAudioStatusMessage(
          'No audio track shared — tick "Also share tab/system audio" in Chrome\'s picker.',
          true
        );
        state.audioSource = 'off';
        syncAudioTestUi();
        return;
      }

      activeMediaStream = stream;
      mediaStreamSource = audioCtx.createMediaStreamSource(stream);
      // Route ONLY to AnalyserNode (never to speakers) to prevent feedback/echo
      mediaStreamSource.connect(analyserNode);

      const handleEnded = function () {
        if (state.audioSource === mode) {
          setChromeAudioSource('off');
          setAudioStatusMessage('Audio capture stopped.', false);
        }
      };
      stream.getTracks().forEach(function (track) {
        track.onended = handleEnded;
      });

      state.audioSource = mode;
      setAudioStatusMessage(
        mode === 'tab'
          ? 'Listening to shared tab / system audio (bins 0–16).'
          : 'Listening to live microphone input (bins 0–16).',
        false
      );
      syncAudioTestUi();
    } catch (err) {
      stopMediaStreamCapture();
      state.audioSource = 'off';
      if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
        setAudioStatusMessage('Capture cancelled — pick another source anytime.', false);
      } else {
        setAudioStatusMessage(err && err.message ? err.message : 'Unable to capture audio.', true);
      }
      syncAudioTestUi();
    }
  }

  function setChromeAudioSource(nextMode) {
    stopChromeAudioSources(nextMode === 'file');
    setAudioStatusMessage('', false);

    if (nextMode !== 'off' && !state.audioEnabled) {
      dispatchFromDrawer('audioEnabled', true);
    }

    if (nextMode === 'off') {
      state.audioSource = 'off';
      latestLowBins.fill(0);
      syncAudioTestUi();
      return;
    }

    if (nextMode === 'pulse') {
      state.audioSource = 'pulse';
      if (state.pulseAudible) {
        startAudiblePulseLoop();
      }
      syncAudioTestUi();
      return;
    }

    if (nextMode === 'file') {
      state.audioSource = 'file';
      syncAudioTestUi();
      if (localAudioEl && localAudioEl.src) {
        ensureChromeAudioContext();
        localAudioEl.play().catch(function () {});
      }
      return;
    }

    if (nextMode === 'tab' || nextMode === 'mic') {
      state.audioSource = nextMode;
      syncAudioTestUi();
      startLiveCapture(nextMode);
    }
  }

  function handleAudioFileSelected(file) {
    if (!file) {
      return;
    }
    if (!ensureLocalAudioElement()) {
      return;
    }
    if (localAudioObjectUrl) {
      URL.revokeObjectURL(localAudioObjectUrl);
      localAudioObjectUrl = null;
    }
    localAudioObjectUrl = URL.createObjectURL(file);
    localAudioEl.src = localAudioObjectUrl;
    if (dom.audioFileName) {
      dom.audioFileName.textContent = file.name;
    }
    if (dom.btnPlayAudio) {
      dom.btnPlayAudio.disabled = false;
    }
    setAudioStatusMessage('Playing through Web Audio FFT (128 bins → livelyAudioListener).', false);
    ensureChromeAudioContext();
    localAudioEl.play().catch(function (err) {
      setAudioStatusMessage(err && err.message ? err.message : 'Click Play to start track.', true);
    });
    syncAudioTestUi();
  }

  function sampleWebAudioAnalyser() {
    if (!analyserNode || !fftByteBins || !fftNormBins) {
      return;
    }
    analyserNode.getByteFrequencyData(fftByteBins);
    for (let i = 0; i < fftByteBins.length; i++) {
      fftNormBins[i] = fftByteBins[i] / 255;
    }
    window.livelyAudioListener(fftNormBins);
  }

  function updateSimulatedAudio(t) {
    // Smooth musical bass cadence (~104 BPM) routed through livelyAudioListener
    const beatPhase = (t * 1.733) % 1.0;
    const kick = Math.exp(-beatPhase * 5.2) * 0.78;
    const subBreath = (0.5 + 0.5 * Math.sin(t * 0.95)) * 0.24;
    const groove = Math.max(0, Math.sin(t * 3.466)) * 0.16;
    const baseLevel = clamp(kick + subBreath + groove, 0, 0.98);

    for (let i = 0; i <= AUDIO_LOW_BINS_MAX_INDEX; i++) {
      const norm = i / AUDIO_LOW_BINS_MAX_INDEX;
      const subPeak = Math.exp(-Math.pow((norm - 0.14) / 0.26, 2));
      const midPunch = 0.62 * Math.exp(-Math.pow((norm - 0.52) / 0.28, 2));
      const ripple = 0.62 + 0.38 * Math.sin(t * 3.4 + i * 0.72);
      const shape = clamp(0.24 + (subPeak * 0.85 + midPunch * 0.55) * ripple, 0.12, 1.0);
      simAudioBins[i] = clamp(baseLevel * shape, 0, 1);
    }
    window.livelyAudioListener(simAudioBins);
  }

  function updateAudioVisualizers(dt) {
    if (!standaloneEnabled || !drawerOpen) {
      return;
    }
    if (dom.audioMeterFill) {
      dom.audioMeterFill.style.width = Math.round(smoothedAudio * 100) + '%';
    }
    if (specBarNodes.length > 0) {
      const isQuiet = !state.audioEnabled || (performance.now() - lastAudioPacketTime > 450);
      const attackAlpha = 1.0 - Math.exp(-dt / 0.055);
      const releaseAlpha = 1.0 - Math.exp(-dt / 0.24);
      for (let i = 0; i < specBarNodes.length; i++) {
        const target = isQuiet ? 0 : clamp(Math.pow(latestLowBins[i], 0.85) * state.audioSensitivity, 0, 1);
        const a = target > displayLowBins[i] ? attackAlpha : releaseAlpha;
        displayLowBins[i] += (target - displayLowBins[i]) * a;
        if (displayLowBins[i] < 0.002) displayLowBins[i] = 0;
        const scaleY = 0.10 + displayLowBins[i] * 0.90;
        specBarNodes[i].style.transform = `scaleY(${scaleY.toFixed(3)})`;
      }
    }
  }

  function updateSimulation(dt, now) {
    elapsedTime += dt;

    // 1. Chrome Audio Test source feed (all sources feed window.livelyAudioListener)
    if (state.audioSource === 'pulse') {
      if (state.pulseAudible) {
        sampleWebAudioAnalyser();
      } else {
        updateSimulatedAudio(elapsedTime);
      }
    } else if (state.audioSource === 'file') {
      if (localAudioEl && !localAudioEl.paused) {
        sampleWebAudioAnalyser();
      }
    } else if (state.audioSource === 'tab' || state.audioSource === 'mic') {
      if (activeMediaStream) {
        sampleWebAudioAnalyser();
      }
    }

    if (!state.audioEnabled) {
      rawAudioTarget = 0;
    } else if (now - lastAudioPacketTime > 450) {
      // Gently decay back to 0 when system audio pauses
      rawAudioTarget *= Math.exp(-dt * 4.0);
      if (rawAudioTarget < 0.001) rawAudioTarget = 0;
    }

    const scaledTarget = clamp(rawAudioTarget * state.audioSensitivity, 0, 1);
    const tau = scaledTarget > smoothedAudio ? 0.14 : 0.36;
    const alpha = 1.0 - Math.exp(-dt / tau);
    smoothedAudio += (scaledTarget - smoothedAudio) * alpha;
    if (smoothedAudio < 0.0005) smoothedAudio = 0;

    updateAudioVisualizers(dt);

    // 2. Cursor smoothing & idle fade
    const isRecentlyMoved = state.cursorEnabled && (demoCursorMode || (pointerInside && (now - lastPointerMoveTime < 3400)));
    const desiredActive = isRecentlyMoved ? 1.0 : 0.0;
    const activeTau = desiredActive > cursorActive ? 0.16 : 0.85;
    cursorActive += (desiredActive - cursorActive) * (1.0 - Math.exp(-dt / activeTau));
    if (cursorActive < 0.001) cursorActive = 0;

    const cursorAlpha = 1.0 - Math.exp(-dt * 9.5);
    cursorSmooth.x += (cursorTarget.x - cursorSmooth.x) * cursorAlpha;
    cursorSmooth.y += (cursorTarget.y - cursorSmooth.y) * cursorAlpha;

    // 3. Midnight Aurora cursor trail
    const trailFollow = 1.0 - Math.exp(-dt * 12.0);
    const head = trailPoints[0];
    head.x += (cursorSmooth.x - head.x) * Math.min(1, trailFollow * 1.4);
    head.y += (cursorSmooth.y - head.y) * Math.min(1, trailFollow * 1.4);
    head.intensity = cursorActive;

    for (let i = 1; i < TRAIL_LENGTH; i++) {
      const prev = trailPoints[i - 1];
      const curr = trailPoints[i];
      curr.x += (prev.x - curr.x) * trailFollow;
      curr.y += (prev.y - curr.y) * trailFollow;
      curr.intensity = prev.intensity * 0.80;
    }

    // 4. Rainy Studio Glass ripples
    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const rip = ripples[i];
      if (rip.strength > 0.001 && rip.age < 1.0) {
        rip.age += dt * 0.52;
        if (rip.age >= 1.0) {
          rip.age = 1.0;
          rip.strength = 0.0;
        }
      }
    }

    if (state.preset === 2) {
      ambientRippleTimer -= dt;
      if (ambientRippleTimer <= 0) {
        ambientRippleTimer = 2.6 + Math.random() * 2.2;
        spawnRipple(0.14 + Math.random() * 0.72, 0.18 + Math.random() * 0.68, 0.42);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Frame Loop with VSync-Friendly FPS Limiter & Hidden-Tab Pausing
  // ---------------------------------------------------------------------------
  function frameLoop(now) {
    rafId = requestAnimationFrame(frameLoop);

    if (document.hidden || contextLost) {
      return;
    }

    const targetInterval = 1000 / state.targetFps;
    const elapsed = now - lastRenderTime;

    // 1.8ms tolerance avoids VSync beat-frequency drops (e.g. 30 FPS dropping to 20 on 60Hz)
    if (lastRenderTime > 0 && elapsed < targetInterval - 1.8) {
      return;
    }

    const dt = lastRenderTime > 0 ? Math.min(elapsed / 1000, 0.05) : 1 / state.targetFps;
    lastRenderTime = now;

    updateSimulation(dt, now);

    if (rendererMode === 'webgl2') {
      renderWebGL2Frame();
    } else if (rendererMode === '2d') {
      render2DFrame(dt);
    }

    // Rolling FPS meter (updates every ~500ms only when standalone UI is enabled)
    if (standaloneEnabled) {
      fpsFrameCount++;
      const span = now - fpsWindowStart;
      if (span >= 500) {
        measuredFps = (fpsFrameCount * 1000) / span;
        fpsFrameCount = 0;
        fpsWindowStart = now;
        updateStatsReadout();
      }
    }
  }

  function startLoop() {
    if (rafId !== null || document.hidden || contextLost) {
      return;
    }
    lastRenderTime = 0;
    fpsFrameCount = 0;
    fpsWindowStart = performance.now();
    rafId = requestAnimationFrame(frameLoop);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Minimal Corner Clock (zero work while hidden)
  // ---------------------------------------------------------------------------
  function updateClockDisplay() {
    if (!state.showClock || !dom.clockRoot) {
      return;
    }
    const now = new Date();
    const key = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
    if (key === lastClockMinuteKey) {
      return;
    }
    lastClockMinuteKey = key;

    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    dom.clockTime.textContent = `${hh}:${mm}`;

    try {
      dom.clockDate.textContent = now.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric'
      });
    } catch (err) {
      dom.clockDate.textContent = now.toDateString().slice(0, 10);
    }
  }

  function syncClockVisibility() {
    if (!dom.clockRoot) {
      return;
    }
    dom.clockRoot.hidden = !state.showClock;

    if (clockTimer) {
      window.clearInterval(clockTimer);
      clockTimer = null;
    }

    if (state.showClock && !document.hidden) {
      lastClockMinuteKey = '';
      updateClockDisplay();
      clockTimer = window.setInterval(updateClockDisplay, 1000);
    }
  }

  // ---------------------------------------------------------------------------
  // Lively Wallpaper Runtime Callbacks (safe in Chrome & Lively WebView2/CEF)
  // ---------------------------------------------------------------------------
  function applyProperty(name, val, fromInternalUi) {
    if (!fromInternalUi && standaloneEnabled && !urlParams.has('preview')) {
      // Lively host pushed a property update; keep desktop completely clean
      setStandaloneVisible(false);
    }

    switch (name) {
      case 'preset': {
        let idx = parseInt(val, 10);
        if (Number.isNaN(idx) && typeof val === 'string') {
          const lower = val.toLowerCase();
          if (lower.includes('topo')) idx = 1;
          else if (lower.includes('studio') || lower.includes('glass')) idx = 2;
          else if (lower.includes('sakura') || lower.includes('shrine')) idx = 3;
          else if (lower.includes('shinkai') || lower.includes('starfall') || lower.includes('comet')) idx = 4;
          else if (lower.includes('tokyo') || lower.includes('neo') || lower.includes('cyber')) idx = 5;
          else idx = 0;
        }
        if (!Number.isNaN(idx)) {
          state.preset = clamp(idx, 0, PRESET_COUNT - 1);
          if (state.preset === 2) {
            ambientRippleTimer = 0.55;
          }
        }
        break;
      }

      case 'accentColor': {
        const parsed = parseHexColor(val);
        if (parsed) {
          state.accentHex = parsed.hex;
          state.accentRgb = parsed.rgb;
          document.documentElement.style.setProperty('--accent', state.accentHex);
        }
        break;
      }

      case 'targetFps': {
        let fpsIdx = 0;
        const num = parseInt(val, 10);
        if (num === 30 || num === 45 || num === 60) {
          fpsIdx = FPS_OPTIONS.indexOf(num);
        } else if (!Number.isNaN(num) && num >= 0 && num < FPS_OPTIONS.length) {
          fpsIdx = num;
        } else if (typeof val === 'string') {
          if (val.includes('60')) fpsIdx = 2;
          else if (val.includes('45')) fpsIdx = 1;
          else fpsIdx = 0;
        }
        state.targetFpsIndex = fpsIdx;
        state.targetFps = FPS_OPTIONS[fpsIdx];
        break;
      }

      case 'renderScale': {
        const raw = Number(val);
        if (!Number.isNaN(raw)) {
          const normalized = raw > 1.5 ? raw / 100 : raw;
          state.renderScale = clamp(normalized, 0.5, 1.0);
          resizeCanvas();
        }
        break;
      }

      case 'audioEnabled': {
        state.audioEnabled = Boolean(val);
        if (!state.audioEnabled) {
          rawAudioTarget = 0;
        }
        break;
      }

      case 'audioSensitivity': {
        const raw = Number(val);
        if (!Number.isNaN(raw)) {
          state.audioSensitivity = clamp(raw > 3 ? raw / 100 : raw, 0, 2.0);
        }
        break;
      }

      case 'cursorEnabled': {
        state.cursorEnabled = Boolean(val);
        if (!state.cursorEnabled) {
          pointerInside = false;
        }
        break;
      }

      case 'showClock': {
        state.showClock = Boolean(val);
        syncClockVisibility();
        break;
      }

      default:
        break;
    }

    syncDrawerControls();
  }

  window.livelyPropertyListener = function (name, val) {
    applyProperty(name, val, isInternalPropertyUpdate);
  };

  window.livelyAudioListener = function (audioArray) {
    if (!state.audioEnabled || !audioArray || typeof audioArray.length !== 'number' || audioArray.length === 0) {
      return;
    }

    const endIndex = Math.min(AUDIO_LOW_BINS_MAX_INDEX, audioArray.length - 1);
    let sum = 0;
    let count = 0;
    for (let i = 0; i <= endIndex; i++) {
      const v = Number(audioArray[i]);
      if (Number.isFinite(v)) {
        const clamped = clamp(v, 0, 1);
        latestLowBins[i] = clamped;
        sum += clamped;
        count++;
      }
    }

    if (count > 0) {
      const avg = sum / count;
      // Gentle nonlinear curve keeps quiet music responsive while capping peaks smoothly
      rawAudioTarget = clamp(Math.pow(avg, 0.85), 0, 1);
      lastAudioPacketTime = performance.now();
    }
  };

  // ---------------------------------------------------------------------------
  // Standalone Browser Test Mode UI
  // ---------------------------------------------------------------------------
  function updateEngineLabels() {
    const label = rendererMode === 'webgl2' ? 'WebGL2' : 'Canvas 2D';
    if (dom.statEngine) {
      dom.statEngine.textContent = label;
    }
    if (dom.drawerSubtitle) {
      dom.drawerSubtitle.textContent = `Browser Test Mode · ${label}`;
    }
  }

  function updateStatsReadout() {
    if (!standaloneEnabled) {
      return;
    }
    const fpsStr = `${measuredFps.toFixed(1)} FPS`;
    const resStr = `${bufferWidth}×${bufferHeight}`;
    const pct = Math.round(state.renderScale * 100);
    if (dom.perfReadout) {
      dom.perfReadout.textContent = `${fpsStr} · ${resStr} (${pct}%)`;
    }
    if (dom.statFps) {
      dom.statFps.textContent = fpsStr;
    }
    if (dom.statRes) {
      dom.statRes.textContent = resStr;
    }
  }

  function syncDrawerControls() {
    if (!standaloneEnabled) {
      return;
    }
    if (dom.ctrlPreset) dom.ctrlPreset.value = String(state.preset);
    if (dom.ctrlAccent) dom.ctrlAccent.value = state.accentHex;
    if (dom.valAccent) dom.valAccent.textContent = state.accentHex;

    dom.swatches.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.color === state.accentHex);
    });

    dom.fpsButtons.forEach(function (btn) {
      btn.classList.toggle('is-active', Number(btn.dataset.fpsIdx) === state.targetFpsIndex);
    });

    const scalePct = Math.round(state.renderScale * 100);
    if (dom.ctrlScale) dom.ctrlScale.value = String(scalePct);
    if (dom.valScale) dom.valScale.textContent = `${scalePct}%`;

    if (dom.ctrlAudio) dom.ctrlAudio.checked = state.audioEnabled;
    const sensPct = Math.round(state.audioSensitivity * 100);
    if (dom.ctrlAudioSens) dom.ctrlAudioSens.value = String(sensPct);
    if (dom.valAudioSens) dom.valAudioSens.textContent = `${sensPct}%`;

    if (dom.ctrlCursor) dom.ctrlCursor.checked = state.cursorEnabled;
    if (dom.ctrlClock) dom.ctrlClock.checked = state.showClock;
    syncAudioTestUi();
  }

  function setDrawerOpen(open) {
    drawerOpen = Boolean(open);
    if (!dom.previewDrawer || !dom.standaloneUi || !dom.drawerToggle) {
      return;
    }
    dom.previewDrawer.hidden = !drawerOpen;
    dom.standaloneUi.classList.toggle('drawer-open', drawerOpen);
    dom.drawerToggle.setAttribute('aria-expanded', String(drawerOpen));
    if (drawerOpen) {
      wakeHud();
      updateStatsReadout();
    } else {
      scheduleHudIdle();
    }
  }

  function wakeHud() {
    if (!standaloneEnabled || !dom.standaloneUi) {
      return;
    }
    dom.standaloneUi.classList.remove('is-idle');
    scheduleHudIdle();
  }

  function scheduleHudIdle() {
    if (hudIdleTimer) {
      window.clearTimeout(hudIdleTimer);
      hudIdleTimer = null;
    }
    if (!standaloneEnabled || drawerOpen) {
      return;
    }
    hudIdleTimer = window.setTimeout(function () {
      if (!drawerOpen && dom.standaloneUi) {
        dom.standaloneUi.classList.add('is-idle');
      }
    }, 2600);
  }

  function setStandaloneVisible(visible) {
    standaloneEnabled = Boolean(visible);
    if (dom.standaloneUi) {
      dom.standaloneUi.hidden = !standaloneEnabled;
    }
    if (!standaloneEnabled) {
      setDrawerOpen(false);
    } else {
      syncDrawerControls();
      updateEngineLabels();
      updateStatsReadout();
      wakeHud();
    }
  }

  function dispatchFromDrawer(name, value) {
    isInternalPropertyUpdate = true;
    try {
      window.livelyPropertyListener(name, value);
    } finally {
      isInternalPropertyUpdate = false;
    }
  }

  function bindStandaloneUi() {
    if (dom.drawerToggle) {
      dom.drawerToggle.addEventListener('click', function () {
        setDrawerOpen(!drawerOpen);
      });
    }

    if (dom.drawerClose) {
      dom.drawerClose.addEventListener('click', function () {
        setDrawerOpen(false);
      });
    }

    if (dom.ctrlPreset) {
      dom.ctrlPreset.addEventListener('change', function (e) {
        dispatchFromDrawer('preset', Number(e.target.value));
      });
    }

    if (dom.ctrlAccent) {
      dom.ctrlAccent.addEventListener('input', function (e) {
        dispatchFromDrawer('accentColor', e.target.value);
      });
    }

    dom.swatches.forEach(function (btn) {
      btn.addEventListener('click', function () {
        dispatchFromDrawer('accentColor', btn.dataset.color);
      });
    });

    dom.fpsButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        dispatchFromDrawer('targetFps', Number(btn.dataset.fpsIdx));
      });
    });

    if (dom.ctrlScale) {
      dom.ctrlScale.addEventListener('input', function (e) {
        dispatchFromDrawer('renderScale', Number(e.target.value));
      });
    }

    if (dom.ctrlAudio) {
      dom.ctrlAudio.addEventListener('change', function (e) {
        dispatchFromDrawer('audioEnabled', e.target.checked);
      });
    }

    if (dom.ctrlAudioSens) {
      dom.ctrlAudioSens.addEventListener('input', function (e) {
        dispatchFromDrawer('audioSensitivity', Number(e.target.value));
      });
    }

    if (dom.ctrlCursor) {
      dom.ctrlCursor.addEventListener('change', function (e) {
        dispatchFromDrawer('cursorEnabled', e.target.checked);
      });
    }

    if (dom.ctrlClock) {
      dom.ctrlClock.addEventListener('change', function (e) {
        dispatchFromDrawer('showClock', e.target.checked);
      });
    }

    if (dom.audioSpectrum && specBarNodes.length === 0) {
      const frag = document.createDocumentFragment();
      for (let i = 0; i <= AUDIO_LOW_BINS_MAX_INDEX; i++) {
        const bar = document.createElement('div');
        bar.className = 'spec-bar';
        frag.appendChild(bar);
        specBarNodes.push(bar);
      }
      dom.audioSpectrum.appendChild(frag);
    }

    dom.audioSrcButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        setChromeAudioSource(btn.dataset.audioSrc);
      });
    });

    if (dom.ctrlPulseAudible) {
      dom.ctrlPulseAudible.addEventListener('change', function (e) {
        state.pulseAudible = e.target.checked;
        if (state.audioSource === 'pulse') {
          if (state.pulseAudible) {
            startAudiblePulseLoop();
          } else {
            stopAudiblePulseLoop();
          }
        }
        syncAudioTestUi();
      });
    }

    if (dom.btnPickAudio && dom.ctrlAudioFile) {
      dom.btnPickAudio.addEventListener('click', function () {
        dom.ctrlAudioFile.click();
      });
      dom.ctrlAudioFile.addEventListener('change', function (e) {
        const file = e.target.files && e.target.files[0];
        if (file) {
          handleAudioFileSelected(file);
        }
      });
    }

    if (dom.btnPlayAudio) {
      dom.btnPlayAudio.addEventListener('click', function () {
        if (!localAudioEl || !localAudioEl.src) {
          return;
        }
        ensureChromeAudioContext();
        if (localAudioEl.paused) {
          localAudioEl.play().catch(function () {});
        } else {
          localAudioEl.pause();
        }
      });
    }

    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && drawerOpen) {
        setDrawerOpen(false);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Input, Visibility & WebGL Context Recovery Events
  // ---------------------------------------------------------------------------
  function handlePointerMove(clientX, clientY) {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    const uvX = clamp(clientX / w, 0, 1);
    const uvY = clamp(1 - clientY / h, 0, 1);
    const now = performance.now();

    cursorTarget.x = uvX;
    cursorTarget.y = uvY;
    pointerInside = true;
    lastPointerMoveTime = now;

    if (standaloneEnabled) {
      wakeHud();
    }

    // Spawn smooth concentric ripples in Rainy Studio Glass on meaningful pointer motion
    if (state.cursorEnabled && state.preset === 2) {
      const dist = Math.hypot(uvX - lastRipplePos.x, uvY - lastRipplePos.y);
      if (dist >= 0.055 && now - lastRippleSpawnTime >= 135) {
        spawnRipple(uvX, uvY, 0.82);
        lastRippleSpawnTime = now;
        lastRipplePos.x = uvX;
        lastRipplePos.y = uvY;
      }
    }
  }

  function bindEvents() {
    window.addEventListener('resize', scheduleResize, { passive: true });

    window.addEventListener('pointermove', function (e) {
      handlePointerMove(e.clientX, e.clientY);
    }, { passive: true });

    window.addEventListener('pointerdown', function (e) {
      if (e.target && e.target.closest && e.target.closest('#standalone-ui')) {
        return;
      }
      const w = Math.max(window.innerWidth, 1);
      const h = Math.max(window.innerHeight, 1);
      const uvX = clamp(e.clientX / w, 0, 1);
      const uvY = clamp(1 - e.clientY / h, 0, 1);
      handlePointerMove(e.clientX, e.clientY);
      if (state.cursorEnabled && state.preset === 2) {
        spawnRipple(uvX, uvY, 1.0);
        lastRippleSpawnTime = performance.now();
        lastRipplePos.x = uvX;
        lastRipplePos.y = uvY;
      }
    }, { passive: true });

    document.addEventListener('pointerleave', function () {
      pointerInside = false;
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopLoop();
        stopAudiblePulseLoop();
        syncClockVisibility();
      } else {
        syncClockVisibility();
        if (state.audioSource === 'pulse' && state.pulseAudible) {
          startAudiblePulseLoop();
        }
        startLoop();
      }
    });

    window.addEventListener('beforeunload', function () {
      stopChromeAudioSources(false);
      if (localAudioObjectUrl) {
        URL.revokeObjectURL(localAudioObjectUrl);
        localAudioObjectUrl = null;
      }
    });

    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      contextLost = true;
      stopLoop();
    }, false);

    canvas.addEventListener('webglcontextrestored', function () {
      contextLost = false;
      const restored = initWebGL2();
      if (!restored) {
        initCanvas2DFallback(true);
      }
      resizeCanvas();
      updateEngineLabels();
      if (!document.hidden) {
        startLoop();
      }
    }, false);
  }

  // ---------------------------------------------------------------------------
  // Optional URL Overrides (helpful for Chrome benchmarking & thumbnail capture)
  // ---------------------------------------------------------------------------
  function applyUrlOverrides() {
    isInternalPropertyUpdate = true;
    try {
      if (urlParams.has('preset')) {
        applyProperty('preset', urlParams.get('preset'), true);
      }
      if (urlParams.has('accent')) {
        applyProperty('accentColor', urlParams.get('accent'), true);
      }
      if (urlParams.has('fps')) {
        applyProperty('targetFps', urlParams.get('fps'), true);
      }
      if (urlParams.has('scale')) {
        applyProperty('renderScale', urlParams.get('scale'), true);
      }
      if (urlParams.has('clock')) {
        applyProperty('showClock', urlParams.get('clock') === '1' || urlParams.get('clock') === 'true', true);
      }
      if (urlParams.get('audio') === 'pulse') {
        state.audioSource = 'pulse';
      }
      if (urlParams.get('demoCursor') === '1') {
        demoCursorMode = true;
        pointerInside = true;
        cursorTarget.x = 0.56;
        cursorTarget.y = 0.48;
        cursorSmooth.x = 0.56;
        cursorSmooth.y = 0.48;
        cursorActive = 0.95;
        for (let i = 0; i < TRAIL_LENGTH; i++) {
          trailPoints[i].x = 0.56 - i * 0.022;
          trailPoints[i].y = 0.48 - Math.sin(i * 0.4) * 0.018;
          trailPoints[i].intensity = Math.pow(0.82, i);
        }
        if (state.preset === 2) {
          ripples[0] = { x: 0.46, y: 0.52, age: 0.34, strength: 0.95 };
          ripples[1] = { x: 0.62, y: 0.42, age: 0.58, strength: 0.78 };
          ripples[2] = { x: 0.32, y: 0.38, age: 0.72, strength: 0.55 };
        }
      }
    } finally {
      isInternalPropertyUpdate = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Bootstrap
  // ---------------------------------------------------------------------------
  function init() {
    document.documentElement.style.setProperty('--accent', state.accentHex);

    const webglReady = initWebGL2();
    if (!webglReady) {
      initCanvas2DFallback(false);
    }

    bindEvents();
    bindStandaloneUi();
    applyUrlOverrides();
    resizeCanvas();
    syncClockVisibility();

    const embedded = detectEmbeddedLively();
    setStandaloneVisible(!embedded);
    updateEngineLabels();

    if (urlParams.get('drawer') === '1' && standaloneEnabled) {
      setDrawerOpen(true);
    }

    if (!document.hidden) {
      startLoop();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
