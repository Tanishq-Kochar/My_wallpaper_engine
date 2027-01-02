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
   * Unified lightweight WebGL2 fragment shader for all six dark-mode presets:
   *   0 = Midnight Aurora      (4-octave fBM aurora ribbons, twinkling stars, cursor trail)
   *   1 = Obsidian Topographic (3-octave fBM elevation contours with fwidth AA & cursor warp)
   *   2 = Rainy Studio Glass   (twilight bokeh, 3-layer 2D rain streaks, concentric ripples)
   *   3 = Sakura Night Shrine  (crescent moon, Kyoto torii gate silhouette, tumbling sakura petals)
   *   4 = Shinkai Starfall     (twilight dusk clouds, split anime comet, shooting stars, lake ridge)
   *   5 = Neo-Tokyo Rain       (layered midnight anime skyline, glowing micro-windows, neon rain)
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

// ---------------------------------------------------------------------------
// Preset 3: Sakura Night Shrine (Anime Kyoto Twilight)
// ---------------------------------------------------------------------------
float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float toriiSilhouette(vec2 p) {
  // Classic minimalist Kyoto torii centered at p = (0, 0) base
  vec2 q = vec2(abs(p.x), p.y);

  // Tapered vertical pillars (hashira) + stone base pedestals (kamebara)
  float pillarW = mix(0.0115, 0.0085, clamp(q.y / 0.28, 0.0, 1.0));
  float pillars = sdBox(q - vec2(0.088, 0.135), vec2(pillarW, 0.145));
  float bases   = sdBox(q - vec2(0.088, 0.012), vec2(0.015, 0.016));

  // Lower horizontal tie beam (nuki) extending cleanly past pillars
  float nuki = sdBox(q - vec2(0.0, 0.212), vec2(0.132, 0.0088));

  // Central strut / name tablet (gakuzuka) between lower & upper beams
  float tablet = sdBox(q - vec2(0.0, 0.244), vec2(0.012, 0.024));

  // Gently upward-sweeping curved upper lintel (kasagi + shimaki)
  float nx = clamp(q.x / 0.168, 0.0, 1.0);
  float curve = 0.022 * nx * nx;
  float kasagi  = sdBox(vec2(q.x, q.y - 0.275 - curve), vec2(0.168, 0.0125));
  float shimaki = sdBox(vec2(q.x, q.y - 0.260 - curve * 0.72), vec2(0.152, 0.0072));

  float d = min(pillars, bases);
  d = min(d, nuki);
  d = min(d, tablet);
  d = min(d, kasagi);
  d = min(d, shimaki);
  return smoothstep(0.0032, -0.0018, d);
}

float sakuraLayer(vec2 p, float scale, float speedX, float speedY, float t, float seed, float gate) {
  vec2 drift = vec2(-t * speedX, t * speedY);
  vec2 sway  = vec2(sin(p.y * 2.6 + mod(t * 0.75 + seed, 6.2831853)) * 0.14, 0.0);
  vec2 gv = (p + drift + sway) * scale;
  vec2 id = floor(gv);
  vec2 f  = fract(gv) - 0.5;

  float pick = hash12(id + seed * 19.1);
  if (pick < gate) {
    return 0.0;
  }

  vec2 rnd = hash22(id + seed * 7.3);
  vec2 offset = (rnd - 0.5) * 0.52;
  vec2 lp = f - offset;

  // Individual 3D flutter & tumble rotation
  float angle = mod(t * (0.9 + rnd.x * 1.4) + rnd.y * 6.2831853, 6.2831853);
  float c = cos(angle);
  float s = sin(angle);
  lp = mat2(c, -s, s, c) * lp;

  float tumble = 0.42 + 0.58 * abs(sin(mod(t * (1.2 + rnd.y * 1.6) + pick * 6.2831853, 6.2831853)));
  float size = mix(0.085, 0.155, fract(pick * 37.3));

  // Analytic notched cherry blossom petal shape
  vec2 q = lp / vec2(size * tumble, size * 1.35);
  float notch = 0.28 * exp(-q.x * q.x * 12.0) * smoothstep(0.0, 0.85, q.y);
  float d = length(vec2(q.x * 1.15, q.y + notch));
  float petal = smoothstep(0.76, 0.34, d);
  return petal * (0.62 + 0.38 * fract(rnd.x * 29.7));
}

vec3 renderSakuraNightShrine(vec2 uv, float aspect, float t) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Deep Kyoto twilight obsidian sky (#07090f -> #0d1224 -> #16162a)
  vec3 skyTop = vec3(0.027, 0.035, 0.060);
  vec3 skyMid = vec3(0.052, 0.068, 0.125);
  vec3 skyLow = vec3(0.095, 0.088, 0.155);
  vec3 col = mix(skyLow, skyMid, smoothstep(0.05, 0.54, uv.y));
  col = mix(col, skyTop, smoothstep(0.46, 0.98, uv.y));

  // Harmonious sakura-blush palette blended subtly with user accent
  vec3 sakuraPink = mix(vec3(0.95, 0.64, 0.77), mix(uAccent, vec3(0.98, 0.78, 0.87), 0.58), 0.44);
  vec3 moonTint   = vec3(0.86, 0.91, 0.99);

  // Soft twilight cloud veil drifting silently behind moon
  float cloud = fbm3(vec2(p.x * 1.15 + t * 0.018, p.y * 2.2 - 0.4));
  float cloudBand = smoothstep(0.38, 0.78, cloud) * smoothstep(0.14, 0.48, uv.y) * smoothstep(0.88, 0.42, uv.y);
  col += mix(vec3(0.16, 0.17, 0.28), sakuraPink * 0.55, 0.32) * cloudBand * 0.22;

  // Sparse serene night stars
  float starMask = smoothstep(0.24, 0.62, uv.y);
  if (starMask > 0.01) {
    float stars = starField(p, 26.0, 0.85, t) * 0.82
                + starField(p + vec2(4.1, 2.3), 42.0, 0.88, t * 1.15) * 0.52;
    col += moonTint * stars * starMask * 0.68;
  }

  // Luminous veiled crescent moon (upper right)
  vec2 moonPos = vec2(0.26 * aspect, 0.22);
  vec2 mp = p - moonPos;
  float md = length(mp);
  float moonR = 0.088;
  float fullDisc   = smoothstep(moonR, moonR - 0.0045, md);
  float shadowDisc = smoothstep(moonR * 0.90, moonR * 0.90 - 0.007, length(mp - vec2(0.032, 0.022)));
  float crescent   = clamp(fullDisc - shadowDisc, 0.0, 1.0);

  float audioBreath = 1.0 + uAudio * 0.34;
  float haloInner = exp(-md * 6.2) * 0.20 * audioBreath;
  float haloOuter = exp(-md * 2.1) * 0.085 * audioBreath;
  col += mix(moonTint, sakuraPink, 0.20) * (haloInner + haloOuter);
  col += mix(moonTint, vec3(1.0, 0.97, 0.93), 0.35) * crescent * 0.92;

  // Soft shrine lantern mist glowing behind the Torii gate
  vec2 gateOrigin = vec2(-0.18 * aspect, -0.34);
  vec2 lp = p - (gateOrigin + vec2(0.0, 0.11));
  float sanctuaryGlow = exp(-dot(lp * vec2(0.85, 1.25), lp * vec2(0.85, 1.25)) * 12.5);
  vec3 lanternCol = mix(vec3(0.88, 0.56, 0.48), sakuraPink, 0.52);
  col += lanternCol * sanctuaryGlow * (0.16 + uAudio * 0.11);

  // Layered distant Kyoto mountain hills
  float hillFar  = -0.25 + 0.068 * sin(p.x * 1.45 + 0.9) + 0.032 * sin(p.x * 3.1 - 0.4) + 0.024 * vnoise(vec2(p.x * 2.8, 1.2));
  float hillNear = -0.33 + 0.038 * sin(p.x * 2.2 - 1.1) + 0.018 * vnoise(vec2(p.x * 5.2, 4.7));

  // Subtle pale mist along valley separating the ridges
  float mistDist = abs(p.y - hillFar);
  col += mix(vec3(0.24, 0.26, 0.40), sakuraPink * 0.72, 0.35) * exp(-mistDist * 18.0) * 0.14;

  float farMask = smoothstep(hillFar + 0.004, hillFar - 0.004, p.y);
  col = mix(col, vec3(0.038, 0.046, 0.082), farMask);

  // Crisp minimalist Torii gate silhouette standing on the near ridge
  float gateMask = toriiSilhouette(p - gateOrigin);
  float nearMask = smoothstep(hillNear + 0.004, hillNear - 0.004, p.y);
  float silhouette = max(gateMask, nearMask);
  col = mix(col, vec3(0.022, 0.026, 0.046), silhouette);

  // Faint cursor wind shimmer & wake
  vec2 windOffset = vec2(0.0);
  float cursorShimmer = 0.0;
  if (uCursorActive > 0.001) {
    vec2 cp = (uCursor - 0.5) * vec2(aspect, 1.0);
    vec2 dp = p - cp;
    float cd2 = dot(dp, dp);
    cursorShimmer = exp(-cd2 * 16.0) * uCursorActive;
    windOffset = normalize(dp + vec2(1e-5)) * cursorShimmer * 0.03;

    float wake = 0.0;
    for (int i = 0; i < 8; i++) {
      vec3 tr = uTrail[i];
      if (tr.z > 0.002) {
        vec2 td = (uv - tr.xy) * vec2(aspect, 1.0);
        wake += exp(-dot(td, td) * (46.0 + float(i) * 8.0)) * tr.z;
      }
    }
    col += sakuraPink * min(wake, 1.0) * 0.10 * uCursorActive;
  }

  // 3 parallax layers of tumbling cherry blossom petals
  vec2 pp = p + windOffset;
  float petFar  = sakuraLayer(pp, 7.2, 0.055, 0.048, t, 1.0, 0.72) * 0.36;
  float petMid  = sakuraLayer(pp, 4.8, 0.085, 0.072, t, 2.0, 0.75) * 0.62;
  float petNear = sakuraLayer(pp, 3.1, 0.125, 0.105, t, 3.0, 0.81) * 0.82;
  float petals  = clamp(petFar + petMid + petNear, 0.0, 1.0);

  vec3 petalCol = mix(sakuraPink, vec3(1.0, 0.90, 0.94), 0.25 + cursorShimmer * 0.45);
  col = mix(col, petalCol * (0.78 + uAudio * 0.22), petals * 0.78);

  return col;
}

// ---------------------------------------------------------------------------
// Preset 4: Shinkai Starfall (Anime Comet Twilight)
// ---------------------------------------------------------------------------
float shootingStar(vec2 p, float t, float period, float offset, vec2 startPos, vec2 dir) {
  float cycle = mod(t + offset, period);
  float dur = 1.35;
  if (cycle > dur) {
    return 0.0;
  }
  float prog = cycle / dur;
  float fade = smoothstep(0.0, 0.18, prog) * smoothstep(1.0, 0.35, prog);
  vec2 head = startPos + dir * (prog * 0.58);
  vec2 tail = head - dir * 0.16;

  vec2 pa = p - tail;
  vec2 ba = head - tail;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  float d = length(pa - ba * h);
  float streak = smoothstep(0.0042 * (0.3 + 0.7 * h), 0.0, d) * (h * h);
  float glint  = exp(-length(p - head) * 85.0);
  return (streak + glint) * fade;
}

vec3 renderShinkaiStarfall(vec2 uv, float aspect, float t) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Makoto Shinkai midnight -> cobalt -> twilight violet -> muted dusk horizon
  vec3 zenith  = vec3(0.024, 0.032, 0.062);
  vec3 midSky  = vec3(0.048, 0.078, 0.165);
  vec3 duskMid = vec3(0.112, 0.105, 0.215);
  vec3 duskLow = mix(vec3(0.220, 0.135, 0.200), uAccent * 0.55 + vec3(0.10, 0.07, 0.12), 0.28);

  vec3 col = mix(duskLow, duskMid, smoothstep(0.10, 0.32, uv.y));
  col = mix(col, midSky, smoothstep(0.28, 0.62, uv.y));
  col = mix(col, zenith, smoothstep(0.56, 0.98, uv.y));

  // Subtle glowing dusk horizon band breathing gently with audio
  float hBand = (uv.y - 0.18) * 6.5;
  col += mix(vec3(0.42, 0.24, 0.32), uAccent, 0.34) * exp(-hBand * hBand) * (0.14 + uAudio * 0.09);

  // Faint diagonal Milky Way stardust veil
  vec2 mwP = mat2(0.84, -0.54, 0.54, 0.84) * p;
  float mwBand = exp(-mwP.y * mwP.y * 5.2);
  float mwCloud = fbm3(mwP * vec2(1.8, 3.2) + vec2(t * 0.008, 0.0));
  col += mix(vec3(0.22, 0.32, 0.56), uAccent, 0.28) * mwBand * mwCloud * 0.16 * smoothstep(0.20, 0.72, uv.y);

  // Crisp twilight starfield
  float skyClear = smoothstep(0.18, 0.54, uv.y);
  if (skyClear > 0.01) {
    float stars = starField(p + vec2(0.0, -t * 0.0006), 24.0, 0.81, t) * 0.95
                + starField(p + vec2(5.2, t * 0.0004), 42.0, 0.84, t * 1.25) * 0.62;
    col += mix(vec3(0.82, 0.90, 1.0), uAccent, 0.18) * stars * skyClear * 0.88;
  }

  // Wispy high-altitude Shinkai twilight clouds lit softly on lower rim
  float cNoise = fbm3(vec2(p.x * 1.45 + t * 0.016, p.y * 3.8 + 1.4));
  float cMask = smoothstep(0.46, 0.78, cNoise) * smoothstep(0.14, 0.28, uv.y) * smoothstep(0.56, 0.26, uv.y);
  vec3 cloudCol = mix(vec3(0.14, 0.16, 0.28), mix(vec3(0.42, 0.28, 0.38), uAccent, 0.35), smoothstep(0.42, 0.18, uv.y));
  col = mix(col, cloudCol, cMask * 0.44);

  // Iconic slow-drifting split anime comet (upper-left to mid-right)
  float cometDrift = sin(mod(t * 0.045, 6.2831853)) * 0.04;
  vec2 cometHead = vec2(0.10 * aspect + cometDrift, 0.17 - cometDrift * 0.42);
  vec2 cp = p - cometHead;
  // Rotate so +X points back along the comet tail (up-left)
  float ang = 0.44;
  vec2 rcp = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * cp;

  // Primary luminous cyan-white tail
  float along = max(rcp.x, 0.0);
  float tailW1 = 0.010 + along * 0.105;
  float vapor = 0.74 + 0.26 * vnoise(vec2(rcp.x * 9.0 - t * 0.35, rcp.y * 16.0));
  float ty1 = rcp.y / tailW1;
  float tail1 = exp(-ty1 * ty1) * exp(-along * 2.5) * smoothstep(-0.025, 0.015, rcp.x) * vapor;

  // Secondary split fragment tail diverging delicately downward-left
  float splitOffset = rcp.y + 0.014 + along * 0.135;
  float tailW2 = 0.009 + along * 0.12;
  float ty2 = splitOffset / tailW2;
  float tail2 = exp(-ty2 * ty2) * exp(-along * 2.9) * smoothstep(0.02, 0.14, rcp.x);

  float headDist = length(cp);
  float core     = exp(-headDist * 42.0);
  float coreHalo = exp(-headDist * 10.5) * (0.28 + uAudio * 0.16);
  // Subtle 4-point anime star cross flare
  float flareX = exp(-abs(rcp.y) * 125.0) * exp(-abs(rcp.x) * 11.0);
  float flareY = exp(-abs(rcp.x) * 125.0) * exp(-abs(rcp.y) * 14.0);
  float crossFlare = (flareX + flareY) * 0.42;

  vec3 cometCyan = mix(vec3(0.76, 0.93, 1.0), uAccent, 0.45);
  vec3 cometRose = vec3(0.84, 0.48, 0.74);
  float audioComet = 1.0 + uAudio * 0.32;

  col += cometCyan * tail1 * 0.48 * audioComet;
  col += cometRose * tail2 * 0.32 * audioComet;
  col += cometCyan * coreHalo;
  col += vec3(0.96, 0.98, 1.0) * (core * 0.95 + crossFlare * audioComet);

  // Subtle periodic background shooting stars
  float meteor = shootingStar(p, t, 6.8, 1.2, vec2(-0.42 * aspect, 0.34), normalize(vec2(1.0, -0.46)))
               + shootingStar(p, t, 9.4, 5.1, vec2(0.05 * aspect, 0.41), normalize(vec2(1.0, -0.52)));
  col += mix(vec3(0.88, 0.94, 1.0), uAccent, 0.35) * meteor * 0.78;

  // Minimalist distant mountain ridge + calm reflective alpine lake strip
  float ridge = -0.34 + 0.058 * sin(p.x * 1.9 + 0.6) + 0.028 * cos(p.x * 4.2 - 1.2) + 0.018 * vnoise(vec2(p.x * 4.5, 2.1));
  float lakeLevel = -0.39;
  float ridgeMask = smoothstep(ridge + 0.0035, ridge - 0.0035, p.y);
  col = mix(col, vec3(0.024, 0.030, 0.054), ridgeMask);

  // Calm dark lake strip below lakeLevel with delicate vertical comet shimmer
  if (p.y < lakeLevel + 0.005) {
    float lakeMask = smoothstep(lakeLevel + 0.004, lakeLevel - 0.004, p.y);
    float rippleWave = sin(p.y * 140.0 + t * 1.4) * 0.006;
    float dxComet = abs((p.x + rippleWave) - cometHead.x);
    float lakeGlow = exp(-dxComet * 7.5) * 0.24 * audioComet;
    vec3 lakeCol = vec3(0.028, 0.038, 0.068) + mix(cometCyan, cometRose, 0.35) * lakeGlow;
    col = mix(col, lakeCol, lakeMask);
  }

  // Cursor stardust trail wake
  if (uCursorActive > 0.001) {
    float wake = 0.0;
    for (int i = 0; i < 8; i++) {
      vec3 tr = uTrail[i];
      if (tr.z > 0.002) {
        vec2 td = (uv - tr.xy) * vec2(aspect, 1.0);
        wake += exp(-dot(td, td) * (52.0 + float(i) * 9.0)) * tr.z;
      }
    }
    col += mix(vec3(0.86, 0.94, 1.0), uAccent, 0.45) * min(wake, 1.1) * 0.14 * uCursorActive;
  }

  return col;
}

// ---------------------------------------------------------------------------
// Preset 5: Neo-Tokyo Rain (Minimalist Lo-Fi Anime Skyline)
// ---------------------------------------------------------------------------
vec3 renderNeoTokyoRain(vec2 uv, float aspect, float t) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Deep rainy midnight megacity atmosphere (#07090f -> #0d1324)
  vec3 col = mix(vec3(0.068, 0.082, 0.138), vec3(0.036, 0.048, 0.086), smoothstep(0.0, 0.55, uv.y));
  col = mix(col, vec3(0.025, 0.032, 0.056), smoothstep(0.48, 0.98, uv.y));

  vec3 cyberMagenta = mix(vec3(0.76, 0.30, 0.58), vec3(uAccent.b, uAccent.r * 0.65, uAccent.g), 0.30);
  float audioPulse = 1.0 + uAudio * 0.36;

  // Dual atmospheric city mist glow rising behind skyline
  vec2 mLeft  = vec2(-0.32 * aspect, -0.18);
  vec2 mRight = vec2(0.30 * aspect, -0.14);
  col += uAccent      * exp(-dot(p - mLeft, p - mLeft) * 2.6)   * 0.125 * audioPulse;
  col += cyberMagenta * exp(-dot(p - mRight, p - mRight) * 2.8) * 0.105 * audioPulse;

  // Soft distant midnight clouds catching subtle neon mist
  float haze = fbm3(vec2(p.x * 1.1 + t * 0.014, p.y * 2.4));
  col += mix(uAccent, cyberMagenta, 0.5) * smoothstep(0.44, 0.80, haze) * smoothstep(0.78, 0.18, uv.y) * 0.055;

  // Layer 1: Far skyscraper silhouettes + slow aviation beacons
  float farX = uv.x * aspect * 9.5;
  float farId = floor(farX);
  float farF  = fract(farX);
  float farRnd = hash12(vec2(farId, 11.7));
  float farH = 0.19 + farRnd * 0.36;
  float farIn = step(uv.y, farH);
  col = mix(col, vec3(0.034, 0.044, 0.078), farIn);

  // Tiny slow-blinking rooftop aviation beacon on tallest far towers
  if (farRnd > 0.72) {
    vec2 beaconPos = vec2(0.5, farH + 0.018);
    float bd = length(vec2((farF - beaconPos.x) * 0.11, uv.y - beaconPos.y));
    float blink = 0.35 + 0.65 * (0.5 + 0.5 * sin(mod(t * 1.3 + farId * 2.1, 6.2831853)));
    col += mix(vec3(0.95, 0.28, 0.38), cyberMagenta, 0.35) * exp(-bd * 130.0) * blink * 0.85;
  }

  // Layer 2: Mid anime skyline with crisp lit micro-windows & vertical neon sign strips
  float midX = uv.x * aspect * 6.4 + 1.3;
  float midId = floor(midX);
  float midF  = fract(midX);
  float midRnd = hash12(vec2(midId, 27.3));
  float midH = 0.14 + midRnd * 0.28;
  float midMargin = step(0.06, midF) * step(midF, 0.94);
  float midIn = step(uv.y, midH) * midMargin;

  if (midIn > 0.5) {
    vec3 bldgCol = vec3(0.025, 0.032, 0.056);
    // Subtle vertical neon rim on tower edges
    float edgeRim = smoothstep(0.14, 0.06, midF) + smoothstep(0.86, 0.94, midF);
    bldgCol += mix(uAccent, cyberMagenta, step(0.5, fract(midRnd * 9.7))) * edgeRim * 0.08 * audioPulse;

    // Crisp apartment/office micro-window grid
    vec2 winG = vec2((midF - 0.12) / 0.76 * 4.0, uv.y * 44.0);
    if (winG.x > 0.0 && winG.x < 4.0 && uv.y < midH - 0.025 && uv.y > 0.04) {
      vec2 wCell = floor(winG);
      vec2 wF    = fract(winG);
      float wPick = hash12(vec2(midId * 13.0 + wCell.x, wCell.y));
      if (wPick > 0.78) {
        float wBox = step(0.22, wF.x) * step(wF.x, 0.78) * step(0.32, wF.y) * step(wF.y, 0.74);
        vec3 warmWin = mix(vec3(0.88, 0.78, 0.62), uAccent, step(0.88, wPick));
        warmWin = mix(warmWin, cyberMagenta, step(0.95, wPick));
        bldgCol = mix(bldgCol, warmWin * 0.65, wBox);
      }
    }

    // Minimalist vertical glowing neon facade strip on select buildings
    if (midRnd > 0.62 && uv.y > midH * 0.34 && uv.y < midH - 0.035) {
      float signX = abs(midF - 0.24);
      float signBar = smoothstep(0.035, 0.008, signX);
      vec3 neonCol = mix(uAccent, cyberMagenta, step(0.80, midRnd));
      bldgCol += neonCol * signBar * (0.48 + uAudio * 0.26);
    }

    col = bldgCol;
  }

  // Soft neon facade fog halo outside the mid buildings
  if (midRnd > 0.62) {
    float dSign = length(vec2((midF - 0.24) * 0.18, clamp(uv.y, midH * 0.34, midH - 0.035) - uv.y));
    vec3 neonCol = mix(uAccent, cyberMagenta, step(0.80, midRnd));
    col += neonCol * exp(-dSign * 26.0) * 0.08 * audioPulse;
  }

  // Layer 3: Foreground dark rooftop ledges framing bottom edge
  float nearX = uv.x * aspect * 3.8 + 0.4;
  float nearId = floor(nearX);
  float nearRnd = hash12(vec2(nearId, 51.9));
  float nearH = 0.055 + nearRnd * 0.085;
  col = mix(col, vec3(0.018, 0.022, 0.038), step(uv.y, nearH));

  // Cursor neon mist spotlight & ripple reflection
  if (uCursorActive > 0.001) {
    vec2 dp = (uv - uCursor) * vec2(aspect, 1.0);
    float spot = exp(-dot(dp, dp) * 15.0) * uCursorActive;
    col += mix(uAccent, cyberMagenta, 0.35) * spot * 0.11;
  }

  // 3 parallax layers of sleek midnight neon-tinted rain streaks
  float rainFar  = rainLayer(uv, aspect, 30.0, 5.6, 0.80, 0.12, t, 4.0, 0.62) * 0.24;
  float rainMid  = rainLayer(uv, aspect, 19.0, 4.0, 1.15, 0.13, t, 5.0, 0.67) * 0.42;
  float rainNear = rainLayer(uv, aspect, 12.0, 2.7, 1.48, 0.14, t, 6.0, 0.75) * 0.54;
  float rain = clamp(rainFar + rainMid + rainNear, 0.0, 1.0);

  vec3 rainTint = mix(vec3(0.56, 0.68, 0.86), mix(uAccent, cyberMagenta, uv.x * 0.65), 0.48);
  col += rainTint * rain * (0.42 + uAudio * 0.18);

  return col;
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec3 col;

  if (uPreset == 0) {
    col = renderMidnightAurora(vUv, aspect, uTime);
  } else if (uPreset == 1) {
    col = renderObsidianTopographic(vUv, aspect, uTime);
  } else if (uPreset == 2) {
    col = renderRainyStudioGlass(vUv, aspect, uTime);
  } else if (uPreset == 3) {
    col = renderSakuraNightShrine(vUv, aspect, uTime);
  } else if (uPreset == 4) {
    col = renderShinkaiStarfall(vUv, aspect, uTime);
  } else {
    col = renderNeoTokyoRain(vUv, aspect, uTime);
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
