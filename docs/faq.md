# FAQ

**Do I need my own API key?**
Yes. Sela ships without keys. Create a Gemini API key at [Google AI Studio](https://aistudio.google.com/apikey) and add it in the app, or provide `GEMINI_API_KEYS` / `GEMINI_API_KEY` in the environment.

**Do I need Node.js or Python to use Sela?**
No. Node.js and Python are only needed to build from source or run tests. End users install the native desktop app and the unpacked extension.

**Which browsers work?**
Chrome 116+, Microsoft Edge 116+, Brave, Opera, Vivaldi, and Chromium. Firefox and Safari are not supported yet (no `tabCapture` and no compatible side panel API).

**What data leaves my computer?**
Audio from the LIVE tab and comments shown in the chat are sent to Google Gemini for translation. Nothing is sent to any other server. Translation history, drafts, sessions, and key usage (masked key tail + latency) are stored locally in `history.db` and never uploaded.

**Where are my API keys stored?**
In the OS keychain. If the keychain is unavailable (e.g. headless Linux), Sela writes `provider-keys.json` with mode `0600`. Keys are never embedded in builds, never written to logs, and the full key never reaches the desktop UI or the history database.

**Which languages are supported?**
The translation engine detects the source language automatically and supports 20 target languages; the default target is Indonesian. The interface is available in Bahasa Indonesia and English (system language by default, English fallback).

**Can I try Sela without installing anything?**
Download `sela-demo.html` from the extension workflow artifact (or build it with `python3 tools/pack.py --out dist`) and open it in any browser. It is a self-contained offline preview with sample data.

**Does Sela record audio?**
No raw audio is stored. Only the final translated text (bounded length) is recorded in the local history database.

**Why are the builds unsigned?**
Local and CI builds are not code-signed. Windows may show SmartScreen and macOS Gatekeeper may refuse the app; see [installation.md](installation.md) for how to open them.
