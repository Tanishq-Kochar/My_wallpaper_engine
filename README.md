# Obsidian Drift — Lightweight Interactive Live Wallpaper for Lively

A minimalist, zero-dependency interactive live wallpaper package for **Lively Wallpaper (Windows 11)**, engineered specifically for entry-level laptop GPUs such as the **NVIDIA GeForce MX330 (2 GB VRAM)**.

---

## Visual Presets

All three dark-mode presets live inside a single lightweight WebGL2 fragment shader (`shaders.js`) with an automatic Canvas 2D fallback (`app.js`), using deep desaturated palettes (`#07090f`–`#111827`) so desktop icons stay sharp and readable:

1. **Midnight Aurora** — Soft drifting polar aurora curtains (max 4-octave fBM, no raymarching), sparse twinkling starfield, and a faint cursor light trail.
2. **Obsidian Topographic** — Calm animated elevation contour lines with screen-space derivative (`fwidth`) anti-aliasing that gently warp and illuminate near the cursor.
3. **Rainy Studio Glass** — Dark ambient twilight bokeh, 3-layer procedural 2D falling rain streaks, and soft concentric ripple pulses where the cursor moves or clicks.

---

## MX330 Performance & Thermal Optimizations

- **Zero Bloat & Offline-First**: Pure HTML, CSS, vanilla JS, and one GLSL ES 3.00 fragment shader. No React, Three.js, build tooling, or external CDN/font requests.
- **Strict DPR Cap (`<= 1.0`) + Internal Render Scale (`0.5`–`1.0`, default `0.75`)**: Prevents Windows 125%/150% DPI scaling from silently inflating fragment counts. At `75%` render scale, the backing canvas renders roughly **44% fewer pixels** than native 1080p and smoothly bilinearly upscales to `100vw × 100vh`.
- **Cool-Idle Frame Pacing (`30` / `45` / `60` FPS, default `30`)**: A VSync-tolerant frame limiter locks smoothly onto every 2nd 60 Hz refresh (`30 FPS`) without beat-frequency drops, keeping laptop GPU clocks and fan noise low.
- **Minimal VRAM Context**: Requests WebGL2 with `alpha: false`, `antialias: false`, `depth: false`, `stencil: false`, `preserveDrawingBuffer: false`, and `powerPreference: "low-power"`, drawing a single fullscreen triangle via `gl_VertexID` (zero vertex buffers, zero textures).
- **Low-Octave Math & Banding-Free Darks**: Hard cap of 4 fBM octaves, coherent uniform preset branching, and Interleaved Gradient Noise (IGN) dithering to eliminate dark-gradient banding on 8-bit laptop panels.
- **Zero-Usage Pausing & Resilience**: Cancels `requestAnimationFrame` cleanly whenever `document.hidden` is `true`, handles `webglcontextlost` / `webglcontextrestored`, and automatically switches to the built-in Canvas 2D renderer if WebGL2 fails.

---

## Lively Wallpaper Integration & Customization

Customize everything live in Lively (**Right-click wallpaper → Customize**) via [`LivelyProperties.json`](LivelyProperties.json):

| Control | Key | Default | Description |
| --- | --- | --- | --- |
| Visual Preset | `preset` | `Midnight Aurora` | Switch between all 3 scenes live |
| Accent Color | `accentColor` | `#4fd1c5` | Tints aurora ribbons, contours, rain glints, and ripples |
| Target FPS | `targetFps` | `30 FPS` | Choose `30`, `45`, or `60` FPS |
| Render Scale (%) | `renderScale` | `75` | Backing canvas resolution multiplier (`50`–`100%`) |
| Audio Reactivity | `audioEnabled` | `true` | Smoothly averages low-frequency bins (`0–16`) with exponential damping |
| Audio Sensitivity (%) | `audioSensitivity` | `100` | Scales subtle audio glow / contour breathing (`0`–`200%`) |
| Cursor Interaction | `cursorEnabled` | `true` | Enables aurora trail, contour warp, and glass ripples |
| Minimal Corner Clock | `showClock` | `false` | Subtle bottom-left time & date overlay (hidden by default) |

> **Important Note on `LivelyInfo.json` `Type`:**
> This manifest uses `"Type": 1` (`web`) alongside `"Arguments": "--audio"`, which is standard in **Lively Wallpaper v2.x**. Some older Lively builds or specific setups expect `"Type": 2` (`webaudio`). If audio reactivity does not trigger after importing, check the `Type` value in one of your installed Lively web-audio wallpapers (inside `%LocalAppData%\Packages\...\Lively Wallpaper\Library\wallpapers\` or Lively's wallpaper directory) and update `"Type"` in [`LivelyInfo.json`](LivelyInfo.json) to match.

---

## Packaging & Importing into Lively Wallpaper

### Option 1: Run the PowerShell Packaging Script (Recommended)
From this folder in PowerShell:

```powershell
.\package.ps1
```

This creates **`mx330-lively-pack.zip`** containing only the 7 runtime files (`index.html`, `styles.css`, `app.js`, `shaders.js`, `LivelyInfo.json`, `LivelyProperties.json`, `preview.png`), excluding `.git`, `README.md`, and helper scripts.

### Option 2: Manual One-Liner (`Compress-Archive`)
```powershell
Compress-Archive -Path index.html,styles.css,app.js,shaders.js,LivelyInfo.json,LivelyProperties.json,preview.png -DestinationPath mx330-lively-pack.zip -Force
```

### Importing into Lively
1. Open **Lively Wallpaper** on Windows 11.
2. Drag and drop **`mx330-lively-pack.zip`** directly onto the Lively window (or click **+ Add Wallpaper → Browse** and select the zip).
3. Right-click the newly added **Obsidian Drift** card and select **Customize** to switch presets, accent color, FPS cap, and render scale.

---

## Testing & Benchmarking in Chrome (Standalone Mode)

You can preview and benchmark the wallpaper directly in Chrome without Lively installed:

1. Double-click **`index.html`** (no local server required — everything runs offline).
2. Move the cursor to reveal the auto-hiding top-right **FPS / Render Resolution pill** and **gear icon**.
3. Click the **gear icon** to open the dark frosted preview drawer mirroring `LivelyProperties.json`.
4. Toggle **Simulate Audio Pulse** to test low-frequency audio reactivity and record a demo clip.

### Optional Query Parameters for Testing
- `index.html?renderer=2d` — Force the automatic Canvas 2D fallback renderer.
- `index.html?preset=1` — Open directly on Obsidian Topographic (`0`, `1`, or `2`).
- `index.html?preview=0` — Hide the standalone browser HUD (useful for clean screen recordings).
