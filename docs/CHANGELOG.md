# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.0.2] - 2027-01-02

Desktop app and Chromium extension both move to `0.0.2`.

### Added

- **Live hero "Buka LIVE" popup** (`desktop/ui`): the three separate TikTok / Twitch / YouTube buttons collapse into one **Buka LIVE** button that opens a menu (matching the Export / filter menu surface) with the three platforms. Each row carries its official Brandfetch brand mark at the same 28px disc / 15px logo size as the AI/STT provider avatars, readable in dark and light themes.
- Brand marks for TikTok, YouTube, and Twitch (`b-tiktok`, `b-youtube`, `b-twitch`) in the icon sprite, with the source recorded in `desktop/ui/assets/Brands-NOTICE.txt`.
- Lucide `arrow-right` icon between language codes (`ID → EN`) on the Live hero/caption and the Data history table, replacing the plain text arrow.
- Dropdown carets (menu buttons, filter/pager selects) flip vertically while their menu is open.

### Changed

- Provider / platform avatars follow the theme: dark disc in dark mode, white disc with dark ink in light mode.
- Release workflow: `extension-release` is serialized with a `concurrency` group and compares SHA-256 digests before uploading, so pushing several tags at once can no longer race two uploads into the same release.
- Version bumped to `0.0.2` across desktop, extension, package metadata, tests, and docs.

### Fixed

- **Rounded table cards** (Metrics, Data): the toolbar and footer now follow the card's inner corner radius, so row hover, header, toolbar, and footer backgrounds no longer paint square over the rounded corners. The card itself stays unclipped so the Export and page-size menus still drop out of it.
- **Command-palette search field**: now the same 32px rounded search box as the Data / Metrics search bars, stretched across the popup width. Its accent focus ring stays inside the 48px row and no longer covers the `Esc` keycap.
- **YouTube LIVE translate-comment button**: the live composer marks its editable div with a bare `contenteditable=""` attribute, which did not match the old `[contenteditable="true"]` editor selector, so on YouTube LIVE no editor was found and the chip never mounted. The selector now matches the bare attribute, the send control is found both as `#send-button button` and `<send-button> button`, the chip mounts in `#picker-buttons` as before (or next to the send arrow on the alternate skin), the chip's icon/picker markup is built with DOM nodes and `createElementNS` so YouTube's Trusted Types CSP no longer throws, and the chip gets the same 12px lead margin as the native heart pill so its 36px disc clears the neighbouring control. The older and newer composer layouts are both covered by the platform tests.
- CI: macOS narrow-viewport demo-badge test waits for the badge before asserting; Windows `extension/tests/content.test.mjs` `capsuleMetrics` restores the fixture DOM.

[0.0.2]: https://github.com/marvin3dp/sela/releases/tag/v0.0.2

## [0.0.1] - 2027-01-01

First public baseline release. Desktop app and Chromium extension share version `0.0.1`.

### Added

- **Sela Desktop** (Rust + Tauri 2) for Linux, Windows, and macOS:
  - Real-time host caption translation over a Gemini Live speech session, with original and translated caption pairs.
  - Batched viewer comment translation and a composer overlay on TikTok LIVE, Twitch, and YouTube LIVE.
  - Multi-key pool with per-model RPM/RPD budgets, cooldowns, and failover.
  - Local SQLite history database (`history.db`) for host/comment/draft translations and masked key usage (tail + latency only).
  - **Data** page with search, filters, pagination, CSV/JSON export to Downloads, and clear-data action.
  - **Keys** page with per-key usage meters; **Settings** with Indonesian/English interface, theme, motion, and extension help.
  - System tray, global `Alt+Shift+S` toggle, Indonesian/English interface with system-language detection and English fallback.
  - Local WebSocket bridge on `127.0.0.1:43127/sela` with strict origin, host, path, and size validation.
  - **Buka LIVE** links and command-palette entries for TikTok LIVE, Twitch, and YouTube LIVE.
- **Chromium extension** (Manifest V3, Chrome 116+ and Edge 116+; also Brave, Opera, Vivaldi, Chromium):
  - Side panel with start/stop, target language selection, host captions, and translated comments.
  - **TikTok LIVE, Twitch, and YouTube LIVE support**: room detection (`@user`, `twitch:<login>`, `youtube:<videoId>` from `/watch?v=`, `/live/<id>`, `/shorts/<id>`, and `youtu.be`), chat reading (author, text, emote alt text, avatars where the site provides them; initial-letter fallback on Twitch), caption overlay on the player, and a native-blend translate-comment button in each chat form (TikTok composer, Twitch actions row left of **Chat**, YouTube `#picker-buttons`).
  - YouTube chat is read from the `/live_chat` iframe through a MessageChannel relay, with automatic re-injection when the iframe mounts late or reloads.
  - Tab audio capture (`tabCapture`) and overlay/composer injection via `scripting`.
  - Build variants: `sela-chrome-0.0.1.zip` (fixed extension ID) and `sela-edge-0.0.1.zip` (manifest without `key`).
  - Offline demo `sela-demo.html`.
- **Project**: dual license (`MIT OR Apache-2.0`, 2026-2027 Sela contributors), user documentation in `docs/`, GitHub Actions release workflow for Linux, Windows, and macOS plus extension artifacts, product introduction video in the README.

[0.0.1]: https://github.com/marvin3dp/sela/releases/tag/v0.0.1
