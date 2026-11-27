<p align="center"><img src="docs/icon.png" width="96" alt="Claude-Lite"></p>

# Claude-Lite

Lightweight Android WebView app for [claude.ai](https://claude.ai), with an element blocker built into the page header.
Unofficial. Not affiliated with Anthropic. The launcher icon is a generic burst, not the Claude logo.

Ported from [AcideFluorhydrique/geminiAssist](https://github.com/AcideFluorhydrique/geminiAssist) (GPL-3.0) via the GeminiAssist-FTL fork.

## Features

- **Element blocker.** Shield icon left of the incognito icon in the page header. Tap elements to hide them. Rules are saved on the device.
- **System bars follow the page.** Status and navigation bars take the page colour, light or dark.
- **Static file cache.** Scripts, fonts and images from `assets-proxy.anthropic.com` are kept on disk (up to 256 MB, 30 days). Analytics requests are dropped.
- **Google sign-in.** WebView markers are removed from the user agent. The sign-in popup opens as a child window.
- **Links.** Links to other sites open in your browser. Redirects stay in the app, so SSO keeps working.
- **Files.** The picker honours the page's accept types and multi-select.
- **Downloads.** Artifact and image blobs are saved to Downloads.
- **Voice.** Microphone permission is requested on first use.
- **Digital assistant.** Listed under Default digital assistant app. Home long-press opens the app with the prompt focused.
- **Open links.** `claude.ai/magic-link`, `/chat` and `/share` links can open in the app.

## Element blocker

1. Tap the shield icon in the header.
2. Tap **Select element to block**, then tap what to hide.
3. Adjust with the parent and child buttons or the selector field, then tap **Block**.

Remove rules from the same sheet. Rules are stored in the page's `localStorage`, so **Reset** (clearing site data) removes them.

The same script ships as a userscript in [`userscript/`](userscript/) for Violentmonkey or Tampermonkey. It is the file bundled in `app/src/main/assets/element_blocker.js`, plus a metadata header.

## Build

GitHub Actions builds `Claude-Lite-v<version>.apk` on every push to `main`. Run the workflow manually with **release** enabled to publish a release.

Local build:

```
./gradlew assembleDebug
```

Requires JDK 17 and the Android SDK (compileSdk 35). The debug keystore is committed on purpose, so each build installs over the previous one. It is a public key. Do not use it for anything you distribute as a trusted build.

## Layout

| Path | Purpose |
| --- | --- |
| `app/src/main/java/app/ftl/claudelite/MainActivity.java` | WebView, popups, link routing, downloads, system bars |
| `app/src/main/java/app/ftl/claudelite/AssetCache.java` | Disk cache and analytics blocking |
| `app/src/main/assets/element_blocker.js` | Element blocker, injected at document start |
| `app/src/main/assets/theme_sync.js` | Reports the page colour to the app |

## Notes

- Claude's header markup can change. The blocker docks into `#dframe-header-actions-slot`. If that is missing for 6 seconds, the icon floats at the top right instead.
- The login captcha runs in a third-party frame, so third-party cookies are enabled for the WebView.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE). Original code: Copyright (c) 2017-2019 Divested Computing Group, plus geminiAssist contributors.
