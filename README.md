<div align="center">
  <img src="icons/icon128.png" alt="InstaControl icon" width="88" height="88" />
  <h1>InstaControl</h1>
  <p><strong>Full playback and seek controls for Instagram web videos across every major browser.</strong></p>
  <p>Restore scrubbing, rewind/fast-forward, playback speed, volume persistence, Picture-in-Picture, fullscreen controls, and keyboard shortcuts on Feed, Reels, Stories, Explore, and DMs.</p>

  <p>
    <a href="https://github.com/OTK-98/instacontrol/actions/workflows/ci.yml"><img src="https://github.com/OTK-98/instacontrol/actions/workflows/ci.yml/badge.svg" alt="CI & Release" /></a>
    <a href="https://github.com/OTK-98/instacontrol/releases/latest"><img src="https://img.shields.io/github/v/release/OTK-98/instacontrol?color=dd2a7b" alt="Latest Release" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-4f5bd5.svg" alt="License: MIT" /></a>
    <a href="manifest.json"><img src="https://img.shields.io/badge/Manifest-V3-f58529.svg" alt="Manifest V3" /></a>
    <img src="https://img.shields.io/badge/Dependencies-Zero-2ea44f.svg" alt="Zero Dependencies" />
  </p>

  <p>
    <a href="#features">Features</a> ·
    <a href="#browser-support">Browser Support</a> ·
    <a href="#installation">Installation</a> ·
    <a href="#keyboard-shortcuts">Keyboard Shortcuts</a> ·
    <a href="#architecture--privacy">Architecture &amp; Privacy</a> ·
    <a href="#development">Development</a> ·
    <a href="#license">License</a>
  </p>
</div>

---

## Overview

Instagram's web player hides native video controls, making it impossible to scrub to a specific timestamp, jump backward or forward, adjust playback speed, or control volume smoothly. **InstaControl** adds a sleek, unobtrusive control bar above Instagram videos via an isolated Shadow DOM overlay—without modifying Instagram's internal React tree.

---

## Features

- **Interactive Seek Bar** — Smooth pointer-drag scrubbing with hover time preview, buffered progress indicator, and temporary pause while dragging to prevent MSE audio stutter.
- **Rewind & Fast-Forward** — One-click skip buttons with configurable intervals (`3s`, `5s`, `10s`, or `15s`). Forward seeks safely clamp just before the end (`duration - 0.1s`) so Reels and Stories do not accidentally auto-advance.
- **Playback Speed Control** — Quick popover menu with presets from `0.25x` to `2x`, plus keyboard stepping.
- **Volume Control & Cross-Reel Audio Persistence** — Mute toggle with hover-expanding volume slider. Once you unmute a Reel or video, subsequent Reels and videos automatically stay unmuted at the same volume level (while still respecting explicit mute actions and never unmuting hidden preloaded videos).
- **Picture-in-Picture & Fullscreen** — Native PiP toggle where supported, and fullscreen handoff that hides the custom bar and temporarily enables native browser controls until you exit fullscreen.
- **Context-Aware Layout** —
  - Automatically lifts the control bar on `/stories/*` routes to stay clear of the reply input.
  - Automatically reserves smart right-side clearance on Reels and Feed so Instagram's native bottom-right mute button stays visible and clickable.
  - Detects and hides background bars when a modal dialog (`[role="dialog"]`) is open or when a video is clipped off-slide in a carousel.
  - Responsive compact and mini layouts for narrow DM and Explore videos.
- **Hover-to-Reveal & On-Screen Indicators** — Control bar appears when hovering over a video or Reel and hides cleanly when the pointer leaves (optional always-on mode, plus brief reveal on touch tap or keyboard shortcuts) with crisp centered feedback pills for seeks, speed changes, play/pause, and volume.
- **Optional Auto-Loop Disable** — Stop videos from restarting automatically when they end.
- **Bilingual Settings Popup** — Full **English (LTR)** and **Arabic (RTL)** interface with an instant language switcher, live sync across tabs, and one-click reset.
- **Zero Dependencies** — Pure vanilla JavaScript, CSS, and HTML with zero runtime packages and a single `storage` permission.

---

## Browser Support

| Browser | Format | Installation Method |
| --- | --- | --- |
| **Chrome, Edge, Brave, Opera, Vivaldi** | Manifest V3 Extension (`instacontrol-chromium.zip`) | Load unpacked (no Node.js required) |
| **Firefox (Desktop & Android)** | Manifest V3 Add-on (`instacontrol-firefox.xpi`) | Load temporary add-on (or signed install) |
| **Safari (macOS & iOS), Orion & others** | Userscript (`instagram-video-controls.user.js`) | Install via Userscripts / Tampermonkey or convert with Xcode |

---

## Installation

Pre-built packages for every browser are published on the [Releases page](https://github.com/OTK-98/instacontrol/releases/latest).

### Chrome / Edge / Brave / Opera / Vivaldi

You can install directly **without Node.js**:

1. Download `instacontrol-chromium.zip` from the [latest release](https://github.com/OTK-98/instacontrol/releases/latest) and extract it (or clone/download this repository—the root `manifest.json` is ready to load).
2. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
   - Opera: `opera://extensions`
   - Vivaldi: `vivaldi://extensions`
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the extracted folder (or the repository root / `dist/chromium`).

### Mozilla Firefox

1. Download `instacontrol-firefox.xpi` from the [latest release](https://github.com/OTK-98/instacontrol/releases/latest) (or run `npm run build` locally to produce `dist/firefox/manifest.json`).
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json` (or the `.xpi` archive).

> **Note:** Unsigned local `.xpi` packages are loaded as temporary add-ons in standard Firefox until signed via Mozilla Add-ons (AMO).

### Safari (macOS & iOS) & Userscript Managers

1. Install [Userscripts](https://apps.apple.com/app/userscripts/id1463298887) or **Tampermonkey** in Safari, Orion, or any compatible browser.
2. Open and install `instagram-video-controls.user.js` from the [latest release](https://github.com/OTK-98/instacontrol/releases/latest).
3. Toggle options (enable/disable, always-show bar, skip step, language) directly from the Userscript extension menu.

*Optional (macOS with Xcode)* — Convert the Chromium build into a native Safari Web Extension:

```bash
xcrun safari-web-extension-converter dist/chromium
```

---

## Keyboard Shortcuts

Shortcuts target the currently active video (hovered video, topmost modal video, or largest playing video near the viewport center).

| Shortcut | Action |
| --- | --- |
| `←` / `→` | Rewind / fast-forward by the configured skip interval |
| `J` / `L` | Long rewind / fast-forward (`2×` skip interval, minimum `10s`) |
| `K` or `Space` | Play / pause (`Space` only captures on hovered videos, Reels, Stories, or modals so normal feed scrolling keeps working) |
| `M` | Mute / unmute |
| `F` | Toggle fullscreen |
| `<` / `>` (`Shift+,` / `Shift+.`) | Decrease / increase playback speed |
| `0` – `9` | Jump to `0%` – `90%` of the video |

> Keyboard shortcuts are automatically suppressed whenever focus is inside an `<input>`, `<textarea>`, `<select>`, `[contenteditable]`, or `role="textbox"` element (search, comments, and DMs).

---

## Architecture & Privacy

- **Shadow DOM Portal** — Control bars are mounted inside a single Shadow DOM host attached to `document.documentElement`, completely decoupled from Instagram's DOM so React re-renders never break controls or trigger hydration errors.
- **Debounced Discovery & Throttled Layout** — Video discovery coalesces DOM mutations (`150ms` debounce) while ignoring our own Shadow DOM updates, and expensive occlusion checks are throttled (`120ms`).
- **CSP-Safe & AMO-Clean** — Styles load via extension stylesheet URL (`overlay.css`) or `CSSStyleSheet.replaceSync()` in Userscript mode. Zero `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, or `eval` anywhere in `src/`.
- **Private by Design** — Requests only the minimal `storage` permission to save your preferences locally. Zero analytics, zero tracking, zero external network requests.

---

## Project Structure

```text
├── manifest.json            # Root Manifest V3 (ready for unpacked Chromium load)
├── _locales/                # Extension localization (en / ar)
├── icons/                   # Generated anti-aliased PNG icons (16 / 32 / 48 / 128)
├── src/
│   ├── shared/config.js     # Defaults, validation, bilingual strings & storage adapter
│   ├── content/content.js   # Shadow DOM overlay, layout engine & keyboard controller
│   ├── content/overlay.css  # Glassmorphic overlay styles (always LTR timelines)
│   └── popup/               # Settings popup UI (supports LTR & RTL)
├── scripts/
│   ├── crc32.mjs            # Shared IEEE 802.3 CRC32 helper
│   ├── generate-icons.mjs   # Zero-dependency SDF PNG icon generator
│   └── build.mjs            # Builds Chromium, Firefox, Userscript, ZIP & XPI
├── tests/verify.mjs         # Syntax, manifest, security, archive & VM DOM test suite
└── .github/workflows/ci.yml # Automated CI build, test & tag-based GitHub Releases
```

---

## Development

Requires **Node.js 18+** (no `npm install` needed—zero external dependencies):

```bash
# Generate icons, build all browser targets, and run the full test suite
npm run all
```

Individual commands:

| Command | Description |
| --- | --- |
| `npm run generate-icons` | Regenerate `icons/icon{16,32,48,128}.png` via 4× supersampled SDF rendering |
| `npm run build` | Build `dist/chromium/`, `dist/firefox/`, `dist/userscript/`, `.zip`, and `.xpi` |
| `npm test` | Run syntax, manifest, locale, PNG, security, archive, and simulated DOM tests |

---

## Contributing

Issues and pull requests are welcome! Before opening a PR, please run `npm run all` and ensure all checks pass.

## License

Released under the [MIT License](LICENSE). Copyright © 2026 [OTK-98](https://github.com/OTK-98).
