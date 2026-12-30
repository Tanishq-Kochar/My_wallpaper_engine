/* global window */
(function () {
  'use strict';

  /**
   * Fullscreen single-triangle vertex shader (WebGL2 / GLSL ES 3.00).
   * Avoids vertex buffer allocation and eliminates quad diagonal seams.
   */
  const VERTEX_SHADER = `#version 300 es
out vec2 vUv;

void main() {
  float x = float((gl_VertexID & 1) << 2) - 1.0;
  float y = float((gl_VertexID & 2) << 1) - 1.0;
  vUv = vec2(x, y) * 0.5 + 0.5;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

  /**
   * Unified lightweight WebGL2 fragment shader for all three minimalist presets:
   *   0 = Midnight Aurora      (4-octave fBM aurora ribbons, twinkling stars, cursor trail)
   *   1 = Obsidian Topographic (3-octave fBM elevation contours with fwidth AA & cursor warp)
   *   2 = Rainy Studio Glass   (twilight bokeh, 3-layer 2D rain streaks, concentric ripples)
   *
   * Tuned for entry-level Pascal GPUs (GeForce MX330):
   *   - Zero raymarching, zero texture fetches, coherent uniform preset branch
   *   - Low-octave rotated value noise (max 4 octaves)
   *   - Interleaved Gradient Noise (IGN) dithering to prevent dark-mode banding
   */
  const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform int   uPreset;
uniform vec3  uAccent;
uniform float uAudio;
uniform vec2  uCursor;
uniform float uCursorActive;
uniform vec3  uTrail[8];
uniform vec4  uRipples[6];

const mat2 ROT = mat2(0.80, -0.60, 0.60, 0.80);

// Precision-safe hashes (no high-frequency sin artifacts across GPUs)
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Smooth 2D value noise
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 3-octave fBM (fast, silky terrain & secondary veils)
float fbm3(vec2 p) {
  float value = 0.0;
  float amp = 0.54;
  value += amp * vnoise(p); p = ROT * p * 2.02 + vec2(11.3, 5.7); amp *= 0.5;
  value += amp * vnoise(p); p = ROT * p * 2.03 + vec2(7.1, 13.4); amp *= 0.5;
  value += amp * vnoise(p);
  return value;
}

// 4-octave fBM (hard ceiling of 4 octaves for MX330 efficiency)
float fbm4(vec2 p) {
  float value = 0.0;
  float amp = 0.52;
  value += amp * vnoise(p); p = ROT * p * 2.01 + vec2(13.7, 3.1); amp *= 0.5;
  value += amp * vnoise(p); p = ROT * p * 2.02 + vec2(5.9, 17.3); amp *= 0.5;
  value += amp * vnoise(p); p = ROT * p * 2.01 + vec2(19.2, 9.4); amp *= 0.5;
  value += amp * vnoise(p);
  return value;
}

// Interleaved Gradient Noise for 8-bit dark-gradient dithering
float ign(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}

// Derive a cool twilight harmonic companion color from any user accent
vec3 accentHarmonic(vec3 accent) {
  vec3 shifted = vec3(accent.b * 0.72 + 0.14, accent.r * 0.55 + 0.18, accent.g * 0.78 + 0.24);
  return mix(vec3(0.26, 0.34, 0.64), shifted, 0.55);
}

// ---------------------------------------------------------------------------
// Preset 0: Midnight Aurora
// ---------------------------------------------------------------------------
float starField(vec2 p, float scale, float density, float t) {
  vec2 gv = p * scale;
  vec2 id = floor(gv);
  vec2 f  = fract(gv);

  float pick = hash12(id + scale * 1.37);
  if (pick < density) {
    return 0.0;
  }

  vec2 jitter = hash22(id + scale * 3.11);
  vec2 pos = 0.18 + 0.64 * jitter;
  float d = length(f - pos);

  float radius = mix(0.038, 0.078, fract(pick * 41.7));
  float star = smoothstep(radius, 0.0, d);
  star *= star;

  float phase = mod(t * (0.45 + jitter.x * 1.15) + jitter.y * 6.2831853, 6.2831853);
  float twinkle = 0.58 + 0.42 * sin(phase);
  return star * twinkle;
}

vec3 renderMidnightAurora(vec2 uv, float aspect, float t) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Deep obsidian-twilight sky (#07090f -> #0d1424 -> #111827)
  vec3 skyTop = vec3(0.027, 0.035, 0.059);
  vec3 skyMid = vec3(0.045, 0.064, 0.106);
  vec3 skyLow = vec3(0.063, 0.088, 0.141);
  vec3 col = mix(skyLow, skyMid, smoothstep(0.0, 0.48, uv.y));
  col = mix(col, skyTop, smoothstep(0.42, 0.96, uv.y));

  // Subtle dark grounding along the bottom taskbar zone
  col *= mix(0.84, 1.0, smoothstep(0.0, 0.18, uv.y));

  vec3 accentSoft = mix(uAccent, vec3(0.68, 0.85, 0.92), 0.12);
  vec3 harmonic   = accentHarmonic(uAccent);

  // Gentle time drift (audio nudges amplitude & luminosity smoothly, never strobes)
  float driftX = t * 0.048;
  float sway   = 0.075 * sin(p.x * 1.25 + mod(t * 0.11, 6.2831853));

  // Primary aurora curtain (4-octave fBM)
  float n1 = fbm4(vec2(p.x * 0.92 + driftX, p.y * 0.62 - t * 0.022));
  float ridge1 = p.y - 0.02 - (n1 - 0.48) * (0.50 + uAudio * 0.10) - sway;
  float curtain1 = smoothstep(-0.15, 0.015, ridge1) * exp(-max(ridge1, 0.0) * 3.6);

  // Soft vertical striations inside the aurora curtain
  float rays1 = 0.64 + 0.36 * vnoise(vec2(p.x * 6.4 + n1 * 2.6 - t * 0.065, p.y * 1.15));
  curtain1 *= rays1 * smoothstep(-0.42, -0.05, p.y);

  // Secondary upper silk veil (3-octave fBM for extra depth at tiny cost)
  float n2 = fbm3(vec2(p.x * 0.72 - driftX * 0.75 + 4.2, p.y * 0.55 + t * 0.018));
  float ridge2 = p.y - 0.14 - (n2 - 0.50) * (0.44 + uAudio * 0.08) + 0.06 * cos(p.x * 1.05 - mod(t * 0.09, 6.2831853));
  float curtain2 = smoothstep(-0.16, 0.02, ridge2) * exp(-max(ridge2, 0.0) * 3.1);
  float rays2 = 0.70 + 0.30 * vnoise(vec2(p.x * 4.8 - n2 * 1.9 + t * 0.05, p.y * 0.9));
  curtain2 *= rays2;

  // Vertical color transition: luminous accent base fading into cool twilight harmonic
  vec3 auroraCol1 = mix(accentSoft, harmonic, smoothstep(0.0, 0.36, max(ridge1, 0.0)));
  vec3 auroraCol2 = mix(harmonic, accentSoft * 0.85, smoothstep(0.0, 0.32, max(ridge2, 0.0)));

  float audioGlow = 1.0 + uAudio * 0.34;
  float auroraMask = clamp(curtain1 + curtain2 * 0.65, 0.0, 1.0);
  col += auroraCol1 * curtain1 * 0.44 * audioGlow;
  col += auroraCol2 * curtain2 * 0.27 * audioGlow;

  // Delicate ambient glow reflected softly onto lower night mist
  float hy = (uv.y - 0.22) * 3.2;
  float horizonGlow = exp(-hy * hy) * (0.055 + uAudio * 0.028);
  col += mix(accentSoft, harmonic, 0.5) * horizonGlow;

  // Sparse twinkling starfield (attenuated near horizon & bright aurora core)
  float skyClear = smoothstep(0.16, 0.58, uv.y) * (1.0 - auroraMask * 0.42);
  if (skyClear > 0.01) {
    float stars = starField(p + vec2(0.0, -t * 0.0008), 24.0, 0.83, t) * 0.95
                + starField(p + vec2(3.7, t * 0.0006), 40.0, 0.86, t * 1.2) * 0.65;
    col += mix(vec3(0.78, 0.86, 0.98), accentSoft, 0.22) * stars * skyClear * 0.88;
  }

  // Faint gossamer cursor light trail
  if (uCursorActive > 0.001) {
    float trailGlow = 0.0;
    for (int i = 0; i < 8; i++) {
      vec3 tr = uTrail[i];
      if (tr.z > 0.002) {
        vec2 dp = (uv - tr.xy) * vec2(aspect, 1.0);
        float spread = 42.0 + float(i) * 7.5;
        trailGlow += exp(-dot(dp, dp) * spread) * tr.z;
      }
    }
    vec3 trailColor = mix(accentSoft, vec3(0.86, 0.93, 1.0), 0.38);
    col += trailColor * min(trailGlow, 1.25) * 0.13 * uCursorActive;
  }

  return col;
}

// ---------------------------------------------------------------------------
// Preset 1: Obsidian Topographic
// ---------------------------------------------------------------------------
vec3 renderObsidianTopographic(vec2 uv, float aspect, float t) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Calm obsidian slate base (#07090f -> #0e1522)
  float radial = length(p * vec2(0.72, 1.0));
  vec3 col = mix(vec3(0.056, 0.076, 0.118), vec3(0.027, 0.035, 0.059), smoothstep(0.08, 1.08, radial));

  // Cursor gravitational warp & illumination field
  vec2 cp = (uCursor - 0.5) * vec2(aspect, 1.0);
  vec2 delta = p - cp;
  float cd2 = dot(delta, delta);
  float warpField = exp(-cd2 * 8.5) * uCursorActive;
  float glowField = exp(-cd2 * 13.5) * uCursorActive;

  // Gently bend elevation coordinates around cursor
  vec2 q = p - delta * (0.13 * warpField);
  vec2 drift = vec2(t * 0.024, -t * 0.018);

  // Smooth 3-octave elevation field
  float h = fbm3(q * 1.48 + drift) * 0.78 + 0.22 * vnoise(q * 0.85 - drift * 0.75 + 2.7);
  h += 0.105 * warpField;

  // Liquid audio breathing across terrain elevation
  float audioWave = sin(q.x * 2.1 + q.y * 1.7 - mod(t * 0.55, 6.2831853));
  h += uAudio * 0.038 * (0.5 + 0.5 * audioWave);

  // Subtle topographic shading between contour plateaus
  col += vec3(0.016, 0.024, 0.038) * smoothstep(0.25, 0.82, h);

  // Crisp derivative anti-aliased contour lines (sharp at any renderScale)
  float bands = h * 18.0;
  float fwMinor = max(fwidth(bands), 0.0005);
  float dMinor = abs(fract(bands - 0.5) - 0.5);
  float minorLine = 1.0 - smoothstep(0.0, fwMinor * 1.40, dMinor);

  float majorBands = bands * 0.25;
  float fwMajor = max(fwidth(majorBands), 0.0005);
  float dMajor = abs(fract(majorBands - 0.5) - 0.5);
  float majorLine = 1.0 - smoothstep(0.0, fwMajor * 1.65, dMajor);

  // Desaturated slate contours transitioning softly to accent on major ridges & near cursor
  vec3 slateMinor = vec3(0.23, 0.30, 0.41);
  vec3 slateMajor = mix(vec3(0.34, 0.43, 0.56), uAccent, 0.38 + uAudio * 0.26);

  float minorOpacity = 0.33 + 0.11 * smoothstep(0.3, 0.8, h) + glowField * 0.42;
  float majorOpacity = 0.52 + 0.16 * uAudio + glowField * 0.40;

  vec3 minorCol = mix(slateMinor, uAccent, glowField * 0.82);
  vec3 majorCol = mix(slateMajor, mix(uAccent, vec3(0.90, 0.96, 1.0), 0.22), glowField * 0.88);

  col = mix(col, minorCol, minorLine * clamp(minorOpacity, 0.0, 0.88));
  col = mix(col, majorCol, majorLine * clamp(majorOpacity, 0.0, 0.94));

  // Delicate ambient glow halo under cursor & gentle audio ridge sheen
  col += uAccent * glowField * 0.068;
  col += uAccent * majorLine * uAudio * 0.14;

  return col;
}

// ---------------------------------------------------------------------------
// Preset 2: Rainy Studio Glass
// ---------------------------------------------------------------------------
float rainLayer(
  vec2 uv,
  float aspect,
  float scaleX,
  float scaleY,
  float speed,
  float slant,
  float t,
  float seed,
  float densityGate
) {
  vec2 p = vec2(uv.x * aspect + uv.y * slant, uv.y);
  vec2 g = p * vec2(scaleX, scaleY);

  float colId = floor(g.x);
  float colRnd = hash12(vec2(colId, seed));

  // Downward rain drift with per-column speed variation
  g.y += t * speed * (0.80 + 0.42 * colRnd) + colRnd * 23.0;

  vec2 cell = floor(g);
  vec2 f = fract(g);
  vec2 rnd = hash22(cell + seed * 17.3);

  if (rnd.x < densityGate) {
    return 0.0;
  }

  float xPos = 0.18 + 0.64 * rnd.y;
  float dx = abs(f.x - xPos);

  // Soft vertical teardrop streak: luminous head near bottom, fading upward tail
  float tail = smoothstep(0.08, 0.17, f.y) * smoothstep(0.90, 0.16, f.y);
  float width = mix(0.038, 0.017, clamp((f.y - 0.14) / 0.76, 0.0, 1.0));
  float streak = smoothstep(width, width * 0.15, dx) * tail;

  // Tiny crisp droplet glint at the leading edge
  vec2 headD = vec2((f.x - xPos) * 1.10, (f.y - 0.16) * 0.48);
  float head = smoothstep(0.038, 0.0, length(headD)) * 0.72;

  return (streak + head) * (0.55 + 0.45 * fract(rnd.x * 19.3));
}

vec3 renderRainyStudioGlass(vec2 uv, float aspect, float t) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Dark ambient twilight studio gradient (#07090f -> #0b1120 -> #111827)
  vec3 col = mix(vec3(0.066, 0.092, 0.148), vec3(0.038, 0.052, 0.088), smoothstep(0.0, 0.52, uv.y));
  col = mix(col, vec3(0.027, 0.035, 0.059), smoothstep(0.46, 1.0, uv.y));

  // Soft out-of-focus studio window bokeh washes (ultra-calm & desaturated)
  vec2 b1 = vec2(-0.42 * aspect * 0.5 + 0.04 * sin(mod(t * 0.09, 6.2831853)), 0.14);
  vec2 b2 = vec2(0.36 * aspect * 0.5 + 0.03 * cos(mod(t * 0.07, 6.2831853)), -0.06);
  vec2 b3 = vec2(0.04, 0.28 + 0.03 * sin(mod(t * 0.06, 6.2831853)));

  float g1 = exp(-dot(p - b1, p - b1) * 2.4);
  float g2 = exp(-dot(p - b2, p - b2) * 3.0);
  float g3 = exp(-dot(p - b3, p - b3) * 2.1);

  vec3 harmonic = accentHarmonic(uAccent);
  vec3 warmStudio = mix(vec3(0.28, 0.23, 0.22), uAccent, 0.42);
  float audioBreath = 1.0 + uAudio * 0.36;

  col += uAccent    * g1 * 0.115 * audioBreath;
  col += warmStudio * g2 * 0.095 * audioBreath;
  col += harmonic   * g3 * 0.080 * audioBreath;

  // Faint frosted glass atmospheric depth band
  float glassMist = 0.014 * vnoise(p * 2.4 + vec2(t * 0.01, -t * 0.008));
  col += vec3(0.42, 0.54, 0.72) * glassMist;

  // Soft concentric ripple pulses spawned by cursor movement & ambient drops
  float rippleLight = 0.0;
  vec2 refractOffset = vec2(0.0);
  for (int i = 0; i < 6; i++) {
    vec4 rip = uRipples[i];
    if (rip.w > 0.002 && rip.z < 1.0) {
      vec2 dp = (uv - rip.xy) * vec2(aspect, 1.0);
      float d = length(dp);
      float age = rip.z;
      float fade = (1.0 - age) * (1.0 - age) * smoothstep(0.0, 0.07, age) * rip.w;

      float r1 = 0.012 + age * 0.23;
      float e1 = (d - r1) / 0.0058;
      float ring1 = exp(-e1 * e1);

      float r2 = r1 - 0.034;
      float e2 = (d - r2) / 0.0046;
      float ring2 = exp(-e2 * e2) * 0.48 * smoothstep(0.01, 0.05, r2);

      float combined = (ring1 + ring2) * fade;
      rippleLight += combined;
      refractOffset += normalize(dp + vec2(1e-5)) * combined * 0.004;
    }
  }

  // Slight refractive tint shift across ripples
  vec2 rainUv = uv + refractOffset;

  // 3 parallax layers of lightweight 2D falling rain streaks
  float rainFar  = rainLayer(rainUv, aspect, 28.0, 5.4, 0.72, 0.11, t, 1.0, 0.62) * 0.24;
  float rainMid  = rainLayer(rainUv, aspect, 18.0, 3.8, 1.05, 0.12, t, 2.0, 0.66) * 0.42;
  float rainNear = rainLayer(rainUv, aspect, 11.0, 2.5, 1.38, 0.13, t, 3.0, 0.74) * 0.54;
  float rain = clamp(rainFar + rainMid + rainNear, 0.0, 1.0);

  vec3 rainCol = mix(vec3(0.56, 0.68, 0.84), mix(uAccent, vec3(0.84, 0.92, 0.98), 0.45), 0.36);
  col += rainCol * rain * (0.40 + uAudio * 0.16);

  // Luminous concentric ripple rings
  vec3 rippleCol = mix(vec3(0.76, 0.88, 0.98), uAccent, 0.62);
  col += rippleCol * min(rippleLight, 1.2) * (0.34 + uAudio * 0.12);

  // Subtle tactile glow right beneath cursor on the glass
  if (uCursorActive > 0.001) {
    vec2 dp = (uv - uCursor) * vec2(aspect, 1.0);
    float glassTouch = exp(-dot(dp, dp) * 26.0) * uCursorActive;
    col += mix(vec3(0.70, 0.82, 0.94), uAccent, 0.5) * glassTouch * 0.065;
  }

  return col;
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec3 col;

  if (uPreset == 0) {
    col = renderMidnightAurora(vUv, aspect, uTime);
  } else if (uPreset == 1) {
    col = renderObsidianTopographic(vUv, aspect, uTime);
  } else {
    col = renderRainyStudioGlass(vUv, aspect, uTime);
  }

  // Calm edge vignette so desktop icons stay crisp and readable around borders
  vec2 vig = vUv - 0.5;
  float vignette = 1.0 - dot(vig, vig) * 0.46;
  col *= clamp(vignette, 0.62, 1.0);

  // Gentle soft-shoulder highlight rolloff (prevents harsh glare or icon washout)
  col = col / (1.0 + col * 0.35);

  // Interleaved Gradient Noise dithering to eliminate dark 8-bit color banding
  float dither = (ign(gl_FragCoord.xy) - 0.5) / 255.0;
  col = clamp(col + dither, 0.0, 1.0);

  fragColor = vec4(col, 1.0);
}
`;

  window.OBSIDIAN_SHADERS = Object.freeze({
    vertex: VERTEX_SHADER,
    fragment: FRAGMENT_SHADER
  });
})();
