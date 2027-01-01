# Sela browser extension

The Sela extension is a Chromium Manifest V3 side panel. It captures the LIVE tab audio, sends it to Sela Desktop over the local bridge, and shows translated host captions and viewer comments. Supported sites: **TikTok LIVE** (`www.tiktok.com/@name/live`), **Twitch** (`www.twitch.tv/<channel>`), and **YouTube LIVE** (`www.youtube.com/watch?v=<id>` or `/live/<id>`). For YouTube the chat lives in the `/live_chat` iframe; signed-out viewers can read translated comments but need a Google login to use the comment composer. Comment avatars show when the site provides them in its chat rows (TikTok, YouTube); Twitch does not render per-message avatars in its native chat, so the panel shows the first letter of the name there.

## Supported browsers

| Browser             | Artifact                | Extensions page        |
| ------------------- | ----------------------- | ---------------------- |
| Google Chrome 116+  | `sela-chrome-0.0.1.zip` | `chrome://extensions`  |
| Brave               | `sela-chrome-0.0.1.zip` | `chrome://extensions`  |
| Opera               | `sela-chrome-0.0.1.zip` | `opera://extensions`   |
| Vivaldi             | `sela-chrome-0.0.1.zip` | `vivaldi://extensions` |
| Chromium            | `sela-chrome-0.0.1.zip` | `chrome://extensions`  |
| Microsoft Edge 116+ | `sela-edge-0.0.1.zip`   | `edge://extensions`    |

Mozilla Firefox and Apple Safari are **not supported**: neither provides `chrome.tabCapture`, and Firefox has no side panel API compatible with `chrome.sidePanel`. Firefox also needs its own signing and manifest differences, so support is deferred.

## Install (unpacked)

1. Download `sela-chrome-0.0.1.zip` (or `sela-edge-0.0.1.zip` for Edge) from the [`extension-v0.0.1` release](https://github.com/marvin3dp/sela/releases/tag/extension-v0.0.1) (or the `sela-extension-0.0.1` workflow artifact), or build it locally with `python3 tools/pack.py --out dist`.
2. Extract it. The archive contains `sela/extension/` with `manifest.json` and the panel files.
3. Open `chrome://extensions` (or `edge://extensions`), enable **Developer mode**, click **Load unpacked**, and select the `sela/extension` folder.
4. Pin the Sela icon to the toolbar. The panel opens from the icon.

The Chrome ZIP includes a manifest `key`, so Chrome derives the fixed extension ID `dpimnfikcpglljnkgpofcejmdiameckb` on every machine and folder. The Edge ZIP omits `key`; Edge assigns its own ID. Sela Desktop accepts the Chrome ID on its local bridge.

## Updating

Replace the extracted `sela/extension` folder with the new version, then press the reload button on the extension card in the extensions page.

## Permissions

| Permission   | Why Sela needs it                                                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`  | Read the current LIVE tab title/state when you open the panel                                                                                        |
| `tabCapture` | Capture the LIVE tab audio for translation (TikTok, Twitch, YouTube)                                                                                 |
| `scripting`  | Inject the caption overlay and comment composer into the active LIVE page (TikTok, Twitch, or YouTube LIVE), including YouTube's `/live_chat` iframe |
| `sidePanel`  | Show the Sela panel next to the page                                                                                                                 |
| `storage`    | Remember UI language and panel preferences locally                                                                                                   |

There are no host permissions, no web-accessible resources, and no remote scripts. See the Content Security Policy in `extension/manifest.json`.

## Offline demo

`sela-demo.html` is a self-contained preview of the panel with bundled fonts and sample data. Open it directly in any browser — no extension, app, or network is needed. It is useful to check the UI and the caption/comment flow before installing.

Next: connect everything in [quickstart.md](quickstart.md).
