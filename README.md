<h1 align="center">
  <img src="extension/assets/sela.svg" alt="Sela logo" width="64" height="64" align="absmiddle" />
  Sela
</h1>

<p align="center">
  Real-time translation for TikTok LIVE, Twitch, and YouTube LIVE — host speech and viewer comments, translated live.
</p>

<p align="center">
  <a href="LICENSE-MIT"><img alt="License: MIT OR Apache-2.0" src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue.svg" /></a>
  <a href="desktop/src-tauri/tauri.conf.json"><img alt="Desktop: Tauri 2" src="https://img.shields.io/badge/desktop-Tauri%202-24c8db.svg" /></a>
  <a href="extension/manifest.json"><img alt="Extension: Manifest V3" src="https://img.shields.io/badge/extension-Manifest%20V3-4285f4.svg" /></a>
  <img alt="Version 0.0.2" src="https://img.shields.io/badge/version-0.0.2-brightgreen.svg" />
  <img alt="Platforms: Linux, Windows, macOS" src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-lightgrey.svg" />
</p>

---

**Sela** brings one voice to every LIVE. A native desktop app (Rust + Tauri 2) captures a LIVE host's audio and viewer comments on TikTok LIVE, Twitch, or YouTube LIVE through a local WebSocket bridge, translates them with Google Gemini, and shows the result in a clean control desk. A companion Chromium extension runs in the browser, reads the tab audio and the LIVE chat, and renders captions and translated comments right in the side panel.

> **Status:** v0.0.2 — early baseline release. Everything below is what ships in this version.

## Demo

<p align="center">
  <a href="https://www.youtube.com/watch?v=QfCxcB0HVzY">
    <img src="https://img.youtube.com/vi/QfCxcB0HVzY/maxresdefault.jpg" alt="Sela product introduction" width="720" />
  </a>
</p>

<p align="center"><a href="https://www.youtube.com/watch?v=QfCxcB0HVzY"><b>▶ Watch the product introduction on YouTube</b></a></p>

An offline interactive preview (`sela-demo.html`) ships with every release and inside the extension workflow artifact: download it from the workflow run, or build it locally with `python3 tools/pack.py --out dist`, then open the file in any browser — no extension, app, or network required.

## Features

- **Live host captions** — speech from the LIVE host (TikTok LIVE, Twitch, YouTube LIVE) is transcribed and translated in real time, shown as original + translated caption pairs.
- **Viewer comment translation** — chat lines are translated in batches; up to 20 lines per message, with a composer overlay on TikTok, Twitch, and YouTube LIVE.
- **Multiple Gemini API keys** — add several keys; Sela rotates them per model with RPM/RPD budgets, cooldowns, and automatic failover.
- **Rust connector** — host-first parallel queue, streaming Live speech session, resilient REST translation, strict loopback WebSocket bridge on `127.0.0.1:43127`.
- **Local history & usage** — SQLite database (`history.db`) records host/comment/draft translations and masked key usage; the **Data** page (SQLite-backed history and key usage tables) offers search, filters, pagination, CSV/JSON Export, and clear.
- **Graphite & Ember interface** — dark and light themes, Indonesian and English UI (follows the system language by default), keyboard shortcuts, screen-reader friendly.
- **Chromium extension** — side panel controlled from the browser toolbar, tab audio capture, caption overlay on the video, a native-blend translate-comment button in the TikTok, Twitch, and YouTube chat forms, avatars where the site provides them (TikTok, YouTube; Twitch falls back to the initial letter), one-click start/stop.
- **No API keys embedded** — the app ships without keys; you bring your own Google AI Studio key, stored in the OS keychain (or a `0600` file fallback) and never sent anywhere except the translation provider.

## Supported browsers

| Browser             | Supported | Notes                                                                             |
| ------------------- | --------- | --------------------------------------------------------------------------------- |
| Google Chrome 116+  | ✅        | `sela-chrome-0.0.2.zip`, extension ID fixed to `dpimnfikcpglljnkgpofcejmdiameckb` |
| Microsoft Edge 116+ | ✅        | `sela-edge-0.0.2.zip`                                                             |
| Brave               | ✅        | use the Chrome zip                                                                |
| Opera               | ✅        | use the Chrome zip                                                                |
| Vivaldi             | ✅        | use the Chrome zip                                                                |
| Chromium            | ✅        | use the Chrome zip                                                                |
| Mozilla Firefox     | ❌        | no `tabCapture` or side panel equivalent yet                                      |
| Apple Safari        | ❌        | no `sidePanel`/`tabCapture` yet                                                   |

All supported browsers are Chromium-based and use the same `chrome.*` APIs (`tabCapture`, `sidePanel`, `scripting`, `storage`, `action`).

## Installation

Full step-by-step guides live in [`docs/installation.md`](docs/installation.md) and [`docs/extension.md`](docs/extension.md).

| Component          | Linux                                                | Windows                                                 | macOS                                                    |
| ------------------ | ---------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------- |
| Sela Desktop 0.0.2 | `Sela_0.0.2_amd64.deb` · `Sela_0.0.2_amd64.AppImage` | `Sela_0.0.2_x64-setup.exe` · `Sela_0.0.2_x64_en-US.msi` | `Sela_0.0.2_universal.dmg` (Apple Silicon + Apple Intel) |

| Extension                               | File                    | Install                                                                                 |
| --------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------- |
| Chrome, Brave, Opera, Vivaldi, Chromium | `sela-chrome-0.0.2.zip` | extract → `chrome://extensions` → Developer mode → **Load unpacked** → `sela/extension` |
| Microsoft Edge                          | `sela-edge-0.0.2.zip`   | extract → `edge://extensions` → Developer mode → **Load unpacked** → `sela/extension`   |
| Offline demo                            | `sela-demo.html`        | open the file directly in a browser                                                     |

Release artifacts and installers are attached to GitHub Releases; local builds land in `dist/` (not committed — build them with the commands below). The extension ZIPs and `sela-demo.html` are also produced by `python3 tools/pack.py --out dist`.

> Builds are unsigned: on Windows choose **More info → Run anyway**; on macOS right-click the app → **Open**, or `xattr -dr com.apple.quarantine /Applications/Sela.app`.

## Quick start

1. Install and open **Sela Desktop**; paste one or more Gemini API keys from [Google AI Studio](https://aistudio.google.com/apikey) (or set `GEMINI_API_KEYS` / `GEMINI_API_KEY` in the environment) and press **Simpan & jalankan**.
2. The app starts the local bridge on `127.0.0.1:43127` and shows **Penghubung aktif · Menunggu sesi**.
3. Load the extension per the table above, open a LIVE stream — `https://www.tiktok.com/@name/live`, `https://www.twitch.tv/<channel>`, or `https://www.youtube.com/watch?v=<id>` — click the Sela toolbar icon, then **Mulai terjemahan**.
4. Return to Sela Desktop to see host captions, translated comments, latency/queue metrics, and key status. Closing the window keeps the connector alive in the tray; `Alt+Shift+S` toggles it from anywhere.

More: [`docs/quickstart.md`](docs/quickstart.md).

## Screenshots

<p align="center">
  <img src="screenshots/sheets/screenshot-desktop-sheet-1280-dark.png" alt="Sela Desktop — dark theme contact sheet" width="820" />
</p>

<p align="center">
  <img src="screenshots/sheets/screenshot-desktop-sheet-1280-light.png" alt="Sela Desktop — light theme contact sheet" width="820" />
</p>

Individual captures (dark + light pairs) are in [`screenshots/ui/`](screenshots/ui); contact sheets for 900, 1080, 1280, and 1920 px viewports are in [`screenshots/sheets/`](screenshots/sheets).

## Download build artifacts

Artifacts produced by the GitHub Actions workflow [`Release Sela Desktop`](../../actions/workflows/release-desktop.yml) (runs on `workflow_dispatch` or a `desktop-v*` tag):

| Artifact          | Workflow artifact name        | Contents                                                         |
| ----------------- | ----------------------------- | ---------------------------------------------------------------- |
| Desktop — Linux   | `sela-desktop-ubuntu-22.04`   | `Sela_0.0.2_amd64.deb`, `Sela_0.0.2_amd64.AppImage`              |
| Desktop — Windows | `sela-desktop-windows-latest` | `Sela_0.0.2_x64-setup.exe`, `Sela_0.0.2_x64_en-US.msi`           |
| Desktop — macOS   | `sela-desktop-macos-latest`   | `Sela_0.0.2_universal.dmg` (Apple Silicon + Intel)               |
| Extension         | `sela-extension-0.0.2`        | `sela-chrome-0.0.2.zip`, `sela-edge-0.0.2.zip`, `sela-demo.html` |

Release pages:

| Release               | Tag                | Assets                                                                                                                                                                     |
| --------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sela Desktop v0.0.2   | `desktop-v0.0.2`   | `Sela_0.0.2_amd64.deb`, `Sela_0.0.2_amd64.AppImage`, `Sela_0.0.2_x64-setup.exe`, `Sela_0.0.2_x64_en-US.msi`, `Sela_0.0.2_universal.dmg`, `Sela_0.0.2_universal.app.tar.gz` |
| Sela Extension v0.0.2 | `extension-v0.0.2` | `sela-chrome-0.0.2.zip`, `sela-edge-0.0.2.zip`, `sela-demo.html`                                                                                                           |

- **Workflow runs & artifacts:** [Actions → Release Sela Desktop](../../actions/workflows/release-desktop.yml) — open the latest run and download the artifacts from the **Artifacts** section (sign-in to GitHub required).
- **Releases:** [GitHub Releases](../../releases) — desktop installers on the `desktop-v<version>` release and the extension ZIPs + offline demo on the `extension-v<version>` release.

Local builds (Linux) are written to `dist/` and are not committed to the repository. Build the extension artifacts and offline preview with `python3 tools/pack.py --out dist`, then verify them against the generated `dist/SHA256SUMS`:

```sh
sha256sum -c SHA256SUMS                      # Linux
shasum -a 256 -c SHA256SUMS                  # macOS
```

## Build from source

**Prerequisites:** Rust (stable, ≥ 1.92 recommended), Node.js ≥ 22.14, Python 3, and on Linux the Tauri system libraries:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev \
  libayatana-appindicator3-dev libxdo-dev libssl-dev patchelf xdg-utils \
  pkg-config build-essential
```

```sh
npm ci
python3 tools/pack.py --out dist      # sela-chrome-0.0.2.zip, sela-edge-0.0.2.zip, sela-demo.html

cd desktop
../node_modules/.bin/tauri build --bundles deb,appimage   # Linux; see docs for Windows/macOS
```

End users need neither Node.js nor Python. The desktop app is a single native binary; the extension is a plain unpacked Chromium extension.

## Testing

| Command                                 | What it covers                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm test`                              | global suites: packaging, release, repo contract, i18n dictionaries (`tests/*.test.mjs`)       |
| `npm run test:extension`                | extension suites in `extension/tests/` (includes `extension/tests/vendor/ws` for mock servers) |
| `npm run test:desktop`                  | desktop static tests + UI tests (Playwright)                                                   |
| `npm run test:ui`                       | desktop UI tests only                                                                          |
| `npm run test:sheets`                   | screenshot contact sheets (4 viewports × dark/light)                                           |
| `npm run test:all`                      | global + extension + desktop                                                                   |
| `npm run desktop:test`                  | Rust workspace tests (`cargo test`)                                                            |
| `npm run desktop:check`                 | `cargo fmt --check` + `cargo clippy -D warnings`                                               |
| `npm run lint` / `npm run format:check` | oxlint (deny warnings) / oxfmt + XML format check                                              |

## Documentation

| Document                                           | Contents                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| [docs/README.md](docs/README.md)                   | documentation index                                                |
| [docs/installation.md](docs/installation.md)       | install Sela Desktop on Linux, Windows, and macOS                  |
| [docs/extension.md](docs/extension.md)             | install and use the Chromium extension                             |
| [docs/quickstart.md](docs/quickstart.md)           | first run: keys, bridge, TikTok / Twitch / YouTube LIVE, Data page |
| [docs/troubleshooting.md](docs/troubleshooting.md) | common errors and fixes                                            |
| [docs/faq.md](docs/faq.md)                         | keys, privacy, browsers, languages                                 |
| [docs/development.md](docs/development.md)         | repository layout, build, tests, release, versioning               |
| [docs/CHANGELOG.md](docs/CHANGELOG.md)             | version history (Keep a Changelog)                                 |

## Contributing

Contributions are welcome. Fork the repo, create a branch, make your change, then run:

```sh
npm run format && npm run lint
npm run test:all
```

Open a pull request describing what changed and why. Keep changes focused; follow the formatting and lint rules enforced by CI. See [`docs/development.md`](docs/development.md) for details.

## License

Licensed under either of

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE))
- MIT license ([LICENSE-MIT](LICENSE-MIT))

at your option.

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in the work by you, as defined in the Apache-2.0 license, shall be dual licensed as above, without any additional terms or conditions.

### Credits

- Fonts: DM Sans, Lora, Noto Sans Thai — SIL Open Font License 1.1 (`extension/assets/*-OFL.txt`, `desktop/ui/assets/*-OFL.txt`)
- Icons: [Lucide](https://lucide.dev) — ISC License
- Vendored UI libraries: three.js (MIT), GSAP (GreenSock license) — see `desktop/ui/assets/`
- Test-only WebSocket shim: `ws` 8.x (MIT) — `extension/tests/vendor/ws/`
- Demo photos are AI-generated fictional characters, not real viewer data.
