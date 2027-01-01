# Quick start

## 1. Start Sela Desktop

Install and open Sela Desktop (see [installation.md](installation.md)). Enter at least one Gemini API key and press **Simpan & jalankan**. The bridge listens on `ws://127.0.0.1:43127/sela` and the status reads **Penghubung aktif · Menunggu sesi**.

Only one copy of Sela can own port 43127 at a time.

## 2. Install the extension

Follow [extension.md](extension.md). After loading it, open the extensions page once and reload the Sela extension so the ID is detected. Sela Desktop's onboarding shows an **Extension Sela** card that turns green when the extension is detected in a local Chromium profile.

## 3. Open a LIVE stream

1. Open a LIVE stream in the browser with the extension installed: TikTok LIVE (`https://www.tiktok.com/@username/live`), Twitch (`https://www.twitch.tv/<channel>`), or YouTube LIVE (`https://www.youtube.com/watch?v=<id>`). Make sure the host audio is playing and the comments are visible (on Twitch open the chat panel; on YouTube sign in to use the comment composer).
2. Click the Sela toolbar icon to open the side panel.
3. Choose the target language (default: Indonesia) and press **Mulai terjemahan**.

The panel captures the tab audio and sends it to the desktop connector. Host captions appear in the panel and in Sela Desktop; viewer comments are translated in batches and can also be composed from the overlay on the TikTok page.

## 4. Watch the results

In Sela Desktop:

- **Live** — host captions (original + translation), translated comments, latency/queue metrics, audio meter, and a 60-second activity trace.
- **Keys** — per-key usage against the rate limits (RPM/RPD) and status.
- **Data** — searchable history of host/comment/draft translations and key usage, with CSV and JSON export to the Downloads folder and a clear-data action.
- **Settings** — interface language (Bahasa Indonesia / English), theme, motion, and extension help.

## Stopping

Press **Hentikan** in the panel or desktop, or toggle `Alt+Shift+S`. Closing the window keeps the connector running in the tray until you choose **Keluar**.

## Privacy reminder

Audio from the LIVE tab and the comments shown in chat are sent to Google Gemini for translation. Sela stores translation history and masked key usage locally in `history.db` and never uploads it anywhere else. Full API keys stay in the OS keychain and are never written to the history database or logs.
