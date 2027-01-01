# Development

## Repository layout

```
extension/            Chromium MV3 extension (manifest.json, panel, worker, session, content script)
  tests/              extension test suites (node --test) — vendor/ws is a test-only WebSocket shim
desktop/
  crates/connector/   pure Rust library: Gemini Live + REST, queue, key pool, WebSocket bridge
  src-tauri/          Tauri 2 app: state, commands, keychain, tray, shortcut, history (SQLite)
  ui/                 static frontend (index.html, styles.css, js/app.js, js/i18n.js, signal.js, assets)
  tests/              desktop static tests + UI tests (Playwright)
tools/pack.py         builds the extension ZIPs (Chrome, Edge) and the offline sela-demo.html
tests/                global suites: packaging, release, repo contract, i18n dictionaries
screenshots/          dark/light capture pairs (ui/) and contact sheets (sheets/)
docs/                 this documentation
```

## Prerequisites

- Rust stable (≥ 1.92 recommended for Tauri 2.13) with `rustfmt` and `clippy`.
- Node.js ≥ 22.14 (see `package.json` engines) and `npm ci` for the dev tooling.
- Python 3.12+ (standard library only) for `tools/pack.py`.
- Linux only: `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev libxdo-dev libssl-dev patchelf xdg-utils pkg-config build-essential`.
- Playwright browsers for UI tests: `npx playwright install chromium`.

## Build

```sh
python3 tools/pack.py --out dist          # sela-chrome-0.0.1.zip, sela-edge-0.0.1.zip, sela-demo.html
python3 tools/pack.py --out dist --targets edge   # one target only (chrome or edge)

cd desktop
../node_modules/.bin/tauri build --bundles deb,appimage   # Linux
# Windows (PowerShell): ..\node_modules\.bin\tauri build --bundles nsis,msi
# macOS Universal:
rustup target add aarch64-apple-darwin x86_64-apple-darwin
../node_modules/.bin/tauri build --target universal-apple-darwin --bundles app,dmg
```

Installers land in `desktop/target/release/bundle/` (macOS: `desktop/target/universal-apple-darwin/release/bundle/`). The extension ZIP bundles the extension files plus `README.md`, `LICENSE-MIT`, `LICENSE-APACHE`, and `docs/*.md`; the Edge ZIP is the Chrome ZIP with `key` removed from the manifest and every other entry byte-identical.

## Tests

| Command                  | Scope                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `npm test`               | global suites in `tests/`: `pack`, `release-desktop-extension`, `repo`, `i18n-dictionaries`                      |
| `npm run test:extension` | extension suites in `extension/tests/` (includes `extension/tests/vendor/ws`, the vendored `ws` 8.x mock server) |
| `npm run test:desktop`   | desktop static tests (`desktop/tests/desktop.test.mjs`) + UI tests                                               |
| `npm run test:ui`        | desktop UI tests (`desktop/tests/ui/*.test.mjs`, Playwright)                                                     |
| `npm run test:sheets`    | screenshot contact sheets (4 viewports × dark/light)                                                             |
| `npm run test:all`       | `test` + `test:extension` + `test:desktop`                                                                       |
| `npm run desktop:test`   | `cargo test --manifest-path desktop/Cargo.toml --workspace`                                                      |
| `npm run desktop:check`  | `cargo fmt --check` + `cargo clippy -- -D warnings`                                                              |

The Thai caption test in `extension/tests/` depends on a system Thai font and can fail in environments without one. Real Gemini tests are opt-in (`--ignored`) and need a key.

## Lint and format

```sh
npm run format          # oxfmt . + XML resources
npm run format:check    # what CI enforces
npm run lint            # oxlint --deny-warnings .
npm run format:rust     # cargo fmt --all
```

Run `npm run format && npm run lint` before committing. CI rejects unformatted files or lint warnings.

## Versioning

All version sources share one number, currently **0.0.1**:

| File                                                                     | Field                                                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `extension/manifest.json`                                                | `version`                                                                                              |
| `package.json`, `package-lock.json`                                      | `version`                                                                                              |
| `desktop/Cargo.toml`                                                     | `[workspace.package] version` (crates use `version.workspace = true`; update `desktop/Cargo.lock` too) |
| `desktop/src-tauri/tauri.conf.json`                                      | `version`                                                                                              |
| `desktop/ui/index.html`, `desktop/ui/js/app.js`, `desktop/ui/js/i18n.js` | displayed versions and ZIP names                                                                       |
| `desktop/src-tauri/src/state.rs`                                         | `extension_version()` fallback                                                                         |

Update them together when bumping the version. Artifact names follow the version: `sela-chrome-<ver>.zip`, `sela-edge-<ver>.zip`, `Sela_<ver>_amd64.deb`, `Sela_<ver>_amd64.AppImage`, and the Windows/macOS bundles.

## CI release

`.github/workflows/release-desktop.yml` runs on `ubuntu-22.04`, `windows-latest`, and `macos-latest`; on manual `workflow_dispatch` the `tag` job first creates and pushes the `desktop-v<version>` tag (from `desktop/Cargo.toml`) if it does not exist yet, then the build jobs (universal Apple Silicon + Intel): it runs format/lint checks, the test suites, `python tools/pack.py --out dist`, the Tauri build via `tauri-apps/tauri-action@v1`, uploads the artifact `sela-extension-<ver>` with both ZIPs and `sela-demo.html`, and creates a draft GitHub Release (`desktop-v<version>`) on `desktop-v*` tags or manual dispatch, plus the `extension-v<version>` release (Chrome ZIP, Edge ZIP, offline demo) via a separate `extension-release` job; manual dispatch also creates the `desktop-v<version>` and `extension-v<version>` tags when missing. Without signing secrets, Linux/Windows builds are unsigned and macOS is ad-hoc signed.

## License

Sela is dual-licensed under MIT OR Apache-2.0; see [LICENSE-MIT](../LICENSE-MIT) and [LICENSE-APACHE](../LICENSE-APACHE). By contributing you agree that your contributions are licensed under the same terms unless you state otherwise.
