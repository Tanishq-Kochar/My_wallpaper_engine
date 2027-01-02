# Obsidian Drift — Lightweight Interactive Live Wallpaper for Lively

A minimalist, zero-dependency, offline-first interactive live wallpaper for **Lively Wallpaper (Windows 11)**, engineered specifically for entry-level laptop GPUs such as the **NVIDIA GeForce MX330 (2 GB VRAM)**.

![Obsidian Drift — Midnight Aurora](docs/images/preset-midnight-aurora.png)

---

## Visual Presets

All **six** dark-mode presets (3 minimalist + 3 anime-inspired) run inside a single lightweight WebGL2 fragment shader ([`shaders.js`](shaders.js)) with an automatic Canvas 2D fallback ([`app.js`](app.js)). Deep, desaturated backgrounds (`#07090f`–`#111827`) keep desktop icons sharp and legible with zero harsh strobing.

### Minimalist Collection

#### 1. Midnight Aurora
Soft polar aurora curtains driven by low-octave rotated fBM (max 4 octaves, zero raymarching), a sparse twinkling starfield, and a faint cursor light trail.

![Midnight Aurora Preset](docs/images/preset-midnight-aurora.png)

#### 2. Obsidian Topographic
Calm animated elevation contour lines anti-aliased via screen-space derivatives (`fwidth`) that stay razor-sharp at any render scale, subtly warping and illuminating near the cursor.

![Obsidian Topographic Preset](docs/images/preset-obsidian-topographic.png)

#### 3. Rainy Studio Glass
Dark ambient twilight studio bokeh with 3 procedural parallax layers of falling 2D rain streaks and soft concentric ripple pulses where the cursor moves or clicks.

![Rainy Studio Glass Preset](docs/images/preset-rainy-studio-glass.png)

### Anime-Inspired Collection

#### 4. Sakura Night Shrine
Kyoto twilight indigo sky with a luminous veiled crescent moon, minimalist curved Torii gate & cedar mountain silhouettes, sanctuary mist glow, and 3 parallax layers of tumbling notched cherry blossom petals reacting gently to cursor breeze and bass audio.

![Sakura Night Shrine Preset](docs/images/preset-sakura-shrine.png)

#### 5. Shinkai Starfall
Makoto Shinkai-inspired twilight dusk horizon with a radiant split diagonal anime comet (4-point lens flare, dual cyan & rose-violet vapor tails), periodic shooting stars, wispy dusk clouds, distant mountain ridge, and calm alpine lake reflection.

![Shinkai Starfall Preset](docs/images/preset-shinkai-starfall.png)

#### 6. Neo-Tokyo Rain
Lo-fi midnight anime skyline with layered procedural megatowers, pulsing rooftop aviation beacons, lit apartment micro-windows, vertical glowing neon facade strips, dual-tone rainy mist, and slanted neon-tinted rain streaks.

![Neo-Tokyo Rain Preset](docs/images/preset-neotokyo-rain.png)

---

## Full Setup Guide (Lively Wallpaper on Windows 11)

![Obsidian Drift 4-Step Setup Walkthrough](docs/images/lively-setup-guide.png)

### Step 1 — Install Lively Wallpaper
Install **Lively Wallpaper** from the Microsoft Store or the official [Lively Wallpaper releases](https://github.com/rocksdanister/lively/releases).

### Step 2 — Build a Clean Import Zip
Run the included PowerShell script from this repository folder:

```powershell
.\package.ps1
```

Or run the equivalent one-liner directly:

```powershell
Compress-Archive -Path index.html,styles.css,app.js,shaders.js,LivelyInfo.json,LivelyProperties.json,preview.png -DestinationPath mx330-lively-pack.zip -Force
```

This creates **`mx330-lively-pack.zip`** (~420 KB) containing **only the 7 runtime files** Lively needs — automatically excluding `.git`, `README.md`, `docs/`, and `package.ps1`.

### Step 3 — Import into Lively Wallpaper
1. Open **Lively Wallpaper**.
2. **Drag and drop** `mx330-lively-pack.zip` directly onto the Lively window (or click **+ Add Wallpaper → Browse** and select `mx330-lively-pack.zip`).
3. Click the **Obsidian Drift** card to activate it as your desktop wallpaper.

### Step 4 — Customize Live Properties
Right-click **Obsidian Drift** in Lively and select **Customize** to adjust any setting in real time (powered by [`LivelyProperties.json`](LivelyProperties.json)):

| Control | Key | Default | Description |
| --- | --- | --- | --- |
| **Visual Preset** | `preset` | `Midnight Aurora` | Switch live between all 6 scenes (3 Minimalist + 3 Anime-Inspired) |
| **Accent Color** | `accentColor` | `#4fd1c5` | Tints aurora curtains, contour ridges, rain glints, and ripple rings |
| **Target FPS** | `targetFps` | `30 FPS` | Choose `30`, `45`, or `60` FPS (`30 FPS` recommended for cool MX330 idle thermals) |
| **Render Scale (%)** | `renderScale` | `75` | Backing canvas buffer scale (`50%`–`100%`), smoothly stretched to `100vw × 100vh` |
| **Audio Reactivity** | `audioEnabled` | `true` | Averages low-frequency bins (`0–16`) with smooth exponential damping |
| **Audio Sensitivity (%)** | `audioSensitivity` | `100` | Scales subtle glow and elevation breathing (`0%`–`200%`) |
| **Cursor Interaction** | `cursorEnabled` | `true` | Enables aurora trail, topographic warp/glow, and glass ripples |
| **Minimal Corner Clock** | `showClock` | `false` | Subtle bottom-left time & date overlay (hidden by default; zero work while hidden) |

### Step 5 — Verify System Audio Reactivity in Lively
1. In Lively, open **Settings → Audio** and confirm your active Windows playback device is selected.
2. Play music on Spotify, YouTube, or any media player — low-frequency bins (`0–16`) smoothly modulate aurora glow, contour breathing, and rain/bokeh ambience.

> **Important Note on `LivelyInfo.json` `Type`:**
> [`LivelyInfo.json`](LivelyInfo.json) sets `"Type": 1` (`web`) alongside `"Arguments": "--audio"`, which is standard for **Lively Wallpaper v2.x**. Some older Lively builds expect `"Type": 2` (`webaudio`). If system audio does not react after importing, inspect `"Type"` inside any built-in audio web wallpaper's `LivelyInfo.json` in your Lively library folder and update [`LivelyInfo.json`](LivelyInfo.json) to match, then re-run `.\package.ps1`.

---

## Testing Visuals & Audio Directly in Chrome

When opened outside Lively (in Google Chrome or Edge), an auto-hiding top-right **FPS / Buffer Resolution pill** and **gear icon** appear automatically. Clicking the gear opens a dark frosted preview drawer that mirrors `LivelyProperties.json` and includes a built-in **Chrome Audio Test** suite with a live 17-bin low-frequency equalizer (`bins 0–16`):

![Chrome Standalone Preview Drawer and Audio Tester](docs/images/chrome-audio-tester.png)

Every Chrome audio mode routes a 128-bin frequency array directly through the exact same `window.livelyAudioListener(audioArray)` function that Lively Wallpaper calls at runtime.

### Mode 1: Instant Test (No Server Needed — Double-Click `index.html`)
Simply double-click [`index.html`](index.html) to open it in Chrome (`file:///`), click the top-right gear icon, and test:

- **`Pulse`** — Instant synthetic low-frequency bass groove (silent by default for quiet benchmarking or screen recording). Toggle **Audible Web Audio Bass Beat** inside the `Pulse` panel to hear a warm low-passed Web Audio sub-bass pulse routed through a live 128-bin `AnalyserNode`.
- **`File`** — Click **Choose Track…** to load any local audio file (`.mp3`, `.wav`, `.ogg`, `.m4a`, `.flac`) from your PC and play/pause it directly inside Chrome. Real-time Web Audio FFT drives the wallpaper and the 17-bar bass meter completely offline.

### Mode 2: Live Tab / System Audio & Microphone (Local Server)
Chrome restricts `getDisplayMedia` (Tab/System Audio) and `getUserMedia` (Microphone) on `file:///` URLs for security. To test live Spotify Web, YouTube, desktop audio, or your microphone in Chrome:

1. Start a quick local HTTP server from this folder:
   ```powershell
   python -m http.server 8080
   ```
   *(Or with Node: `npx serve -l 8080 .`)*
2. Open **`http://localhost:8080`** in Chrome and open the top-right gear drawer.
3. Pick either live source:
   - **`Tab`** — In Chrome's share picker, choose a Chrome tab playing music (YouTube, Spotify Web, SoundCloud) or your Entire Screen, and **tick "Also share tab audio" / "Also share system audio"**. Audio is analyzed silently with zero speaker echo.
   - **`Mic`** — Captures live microphone or Windows Stereo Mix input directly into the 128-bin FFT analyzer (never routed back to speakers).

### Benchmarking & Fallback Verification URL Flags
Append query flags to `index.html` for quick testing or demo recordings:

- `index.html?renderer=2d` — Force the automatic **Canvas 2D fallback** renderer.
- `index.html?preset=3` — Open directly on a specific preset (`0`–`2` Minimalist, `3`–`5` Anime-Inspired).
- `index.html?preview=0` — Hide the standalone browser HUD for clean recordings.
- `index.html?drawer=1&clock=1&audio=pulse` — Open with drawer, corner clock, and simulated pulse active.

![Automatic Canvas 2D Fallback Renderer](docs/images/canvas2d-fallback.png)

---

## MX330 Performance & Thermal Engineering

Designed from the ground up for smooth frame pacing and quiet thermals on an **NVIDIA GeForce MX330 (2 GB VRAM)**:

- **Zero Bloat & 100% Offline**: Pure HTML, CSS, vanilla JavaScript, and a single GLSL ES 3.00 fragment shader. No React, Three.js, build pipeline, or external CDN/font requests.
- **Strict DPR Cap (`<= 1.0`) + Render Scale (`0.5`–`1.0`, default `0.75`)**: Prevents Windows 125%/150% DPI scaling from multiplying GPU pixel fill-rate. At `75%` render scale, the backing canvas shades ~**44% fewer pixels** than native 1080p while upscaling smoothly to `100vw × 100vh`.
- **VSync-Friendly Frame Limiter (`30` / `45` / `60` FPS)**: Defaults to `30 FPS` with a small VSync jitter tolerance (`1.8 ms`) so 60 Hz laptop panels stay locked cleanly on every 2nd refresh without stuttering down to 20 FPS.
- **Minimal VRAM Context**: Requests WebGL2 with `alpha: false`, `antialias: false`, `depth: false`, `stencil: false`, `preserveDrawingBuffer: false`, and `powerPreference: "low-power"`, drawing a single fullscreen triangle via `gl_VertexID` (zero vertex buffers, zero textures).
- **Low-Octave Shaders & Banding-Free Darks**: Hard ceiling of 4 fBM octaves, zero raymarching, coherent uniform preset branching, and Interleaved Gradient Noise (IGN) dithering to eliminate dark-mode color banding on 8-bit displays.
- **Zero-Usage Pausing & Resilience**: Cancels `requestAnimationFrame` cleanly whenever `document.hidden` is `true`, recovers gracefully on `webglcontextlost` / `webglcontextrestored`, and automatically switches to the built-in 6-preset Canvas 2D renderer if WebGL2 fails.

---

## Project Structure

```text
My_Wallpaper_Engine/
├── index.html              # Offline wallpaper shell & standalone Chrome test drawer
├── styles.css              # Dark frosted UI styles, corner clock & spectrum bars
├── shaders.js              # Unified WebGL2 (GLSL ES 3.00) shader for all 6 presets
├── app.js                  # Engine, FPS limiter, Lively hooks, 2D fallback & Chrome Web Audio tester
├── LivelyInfo.json         # Lively Wallpaper package manifest (Type 1 + --audio)
├── LivelyProperties.json   # Lively Customize panel schema
├── preview.png             # 1280×720 static Lively library card thumbnail
├── package.ps1             # Builds bloat-free mx330-lively-pack.zip
├── docs/images/            # Setup guide & preset screenshots (excluded from Lively zip)
└── README.md               # This guide
```

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| **Tab / Mic button shows localhost warning in Chrome** | Chrome disables `navigator.mediaDevices` on `file:///`. Run `python -m http.server 8080` and open `http://localhost:8080`, or use **File** / **Pulse** which work offline on `file:///`. |
| **Chrome Tab capture says "No audio track shared"** | In Chrome's share picker, make sure the **"Also share tab audio"** (or **"Share system audio"**) checkbox in the bottom-left is ticked. |
| **Audio doesn't react inside Lively Wallpaper** | Check Lively **Settings → Audio**, confirm audio isn't muted in Windows, and verify whether your Lively build expects `"Type": 1` (`--audio`) or `"Type": 2` (`webaudio`) in [`LivelyInfo.json`](LivelyInfo.json). |
| **Want even cooler idle thermals on battery** | Set **Target FPS** to `30 FPS` and **Render Scale** to `60%–75%` in Lively's Customize panel. |
