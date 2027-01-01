# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
