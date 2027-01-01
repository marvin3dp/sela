# Installing Sela Desktop

Sela Desktop 0.0.2 is a native app for Linux, Windows, and macOS.

## Requirements

- A 64-bit desktop OS (Linux x86_64, Windows x86_64, or macOS on Apple Silicon / Apple Intel).
- Internet access to `generativelanguage.googleapis.com` (Google Gemini).
- A Chromium-based browser for the extension: Chrome 116+, Edge 116+, Brave, Opera, Vivaldi, or Chromium.

## Linux

**Debian / Ubuntu (`.deb`)**

```sh
sudo apt install ./Sela_0.0.2_amd64.deb
```

**AppImage**

```sh
chmod +x Sela_0.0.2_amd64.AppImage
./Sela_0.0.2_amd64.AppImage
```

If the window is blank on a minimal system, install the WebKitGTK runtime (`libwebkit2gtk-4.1-0`) and start the app again.

## Windows

Run `Sela_0.0.2_x64-setup.exe` (NSIS installer) or `Sela_0.0.2_x64_en-US.msi`.

The build is unsigned, so Windows SmartScreen may show a warning. Choose **More info → Run anyway**.

## macOS

Open `Sela_0.0.2_universal.dmg` and drag **Sela** to `Applications`. The universal build runs on Apple Silicon and Apple Intel.

The build is ad-hoc signed, not notarized. If Gatekeeper refuses to open it, right-click the app and choose **Open**, or clear the quarantine flag:

```sh
xattr -dr com.apple.quarantine /Applications/Sela.app
```

## First launch

1. The onboarding screen asks for one or more Gemini API keys. Create a free key at [Google AI Studio](https://aistudio.google.com/apikey).
2. Paste keys separated by new lines, commas, or semicolons, then press **Simpan & jalankan**.
   - Alternatively, set the `GEMINI_API_KEYS` (list) or `GEMINI_API_KEY` environment variable before launching. Environment keys are never written to disk.
3. Sela starts the local bridge at `ws://127.0.0.1:43127/sela` and shows **Penghubung aktif · Menunggu sesi**.

Keys are stored in the OS keychain (macOS Keychain, Windows Credential Manager, Linux Secret Service). When no keychain is available (for example a headless Linux session), Sela falls back to `provider-keys.json` with mode `0600` in the config folder:

| OS      | Config folder                                 |
| ------- | --------------------------------------------- |
| Linux   | `~/.config/sela`                              |
| macOS   | `~/Library/Application Support/app.sela.Sela` |
| Windows | `%APPDATA%\Sela\Sela\config`                  |

The same folder holds `settings.json` and the local history database `history.db`.

## Tray and shortcuts

- Closing the window keeps the connector running in the tray (when the tray setting is on). Use the tray menu to **Tampilkan Sela**, **Jalankan / Hentikan**, or **Keluar**.
- `Alt+Shift+S` starts or stops the connector from anywhere.
- The interface language (Bahasa Indonesia / English) is selected in **Settings → Appearance**; it follows the system language by default with English as fallback.

Next: install the extension in [extension.md](extension.md).
