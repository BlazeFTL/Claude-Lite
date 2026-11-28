<p align="center"><img src="docs/icon.png" width="96" alt="Claude-Lite"></p>

# Claude-Lite

Lightweight Android WebView app for [claude.ai](https://claude.ai), with an element blocker built into the page header.
Unofficial. Not affiliated with Anthropic. The launcher icon is a generic burst, not the Claude logo.

Ported from [AcideFluorhydrique/geminiAssist](https://github.com/AcideFluorhydrique/geminiAssist) (GPL-3.0) via the GeminiAssist-FTL fork.

## Features

- **Element blocker.** Shield icon left of the incognito icon in the page header. Tap elements to hide them. Rules are saved on the device.
- **Instant header.** The sidebar toggle and the controls under the prompt box are shown at once, without Claude's boot fade (`[class*="boot-fade"]` override in `add_sheet.js`).
- **Launch cover.** A picture of your last home screen covers the page until Claude has drawn its header and prompt box (3.5 seconds at most), so the app opens on the home screen at once. The first launch, and non-home links, show the logo instead. Once the prompt box is drawn a tap goes through to it. The picture is taken from the real page after each cold start on the home screen, kept per account and per light or dark page, and stays in the app cache.
- **Back button.** Closes the Add sheet, menus, dialogs, the sidebar, the account sheet and the element blocker first. Then it goes back in history, then sends the app to the background. The page stays loaded, so the next open resumes where you were instead of loading again.
- **Screen stays on while Claude replies.** The screen is held on while the stop button is shown, and released 2.5 seconds after the reply ends. A lost page cannot hold it: the app drops the hold after 150 seconds without a heartbeat.
- **Fewer restarts.** Plugging in a keyboard, or changing font size or display size, no longer reloads the page.
- **Crash recovery.** If the WebView renderer is killed or crashes, the app starts a fresh WebView instead of closing.
- **System bars follow the page.** Status and navigation bars take the page colour, light or dark.
- **Static file cache.** Scripts, fonts and images from `assets-proxy.anthropic.com` are kept on disk (up to 256 MB, 30 days). Analytics requests are dropped.
- **Google sign-in.** WebView markers are removed from the user agent. The `X-Requested-With` header is dropped, and the client hints (`sec-ch-ua`) report Chrome instead of Android WebView. The sign-in popup opens as a child window.
- **Links.** Links to other sites open in your browser. Redirects stay in the app, so SSO keeps working.
- **Files.** The picker honours the page's accept types and multi-select. **Upload or add files** opens the file picker directly, without the extra **Choose files or photos** step.
- **Add sheet.** On narrow screens the + sheet loses the empty space below its last row and gets bigger rows and **Camera**, **Photos** and **Files** tiles on top. Camera opens the camera app, Photos opens the Files app showing images, Files opens the file picker. The tiles click the composer's hidden file input, so the Add files sheet is skipped. Without such an input they fall back to tapping **Choose files or photos** for you.
- **Accounts.** An account button sits left of the page's incognito icon, beside the element blocker, on the home screen and the sign-in pages only. It shows the signed in account name. Tap it to switch accounts, add one or remove one. Each account has its own WebView profile, so cookies, storage and cache stay separate. Needs Android System WebView 110 or newer.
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

## Accounts

1. Tap the account button in the header, then **Add account**.
2. Sign in as usual. The button shows the account name once the page loads.
3. Tap the button again to switch. The app restarts into the other account.

The first account is the one you were already signed in with. **Remove** (trash icon, tap twice) signs an account out of this device and deletes its data. The signed in account cannot be removed. Element blocker rules are stored per account, because they live in each account's `localStorage`.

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
| `app/src/main/assets/add_sheet.js` | Add sheet tiles and rows, direct file picker |
| `app/src/main/assets/account_switcher.js` | Account button and switcher sheet |
| `app/src/main/assets/keep_awake.js` | Reports when a reply is streaming, to keep the screen on |
| `app/src/main/assets/ready_signal.js` | Tells the app when the header and prompt box are drawn, to lift the launch cover |

## Notes

- `window.__clBack()` in `add_sheet.js` decides what Back closes. It finds the sidebar by its `/projects`, `/recents`, `/chat/` links and closes it with the top-left button. If Claude's sidebar markup changes, update `sidebarPanel()` and `closeSidebar()`.
- `keep_awake.js` finds the stop button by `aria-label="Stop response"`, `data-testid="stop-button"`, or any button whose label starts with `Stop`. If Claude renames it, the screen simply stops being held.
- The Add sheet trim measures the sheet instead of relying on class names: it removes padding, margin, empty spacers and fixed heights below the last row, re-anchors a top-placed sheet to the bottom, and slides the sheet down as a last resort. It re-runs for 2 seconds after the sheet opens, so rows that arrive late are covered. A second pass then measures the lowest text or icon in the sheet and shifts the sheet down with the CSS `translate` property by whatever gap is left, so it works whatever the page does to size the sheet.
- Claude's header markup can change. The blocker docks into `#dframe-header-actions-slot`. If that is missing for 6 seconds, the icon floats at the top right instead.
- The Add sheet script finds the menu by its roles and item labels (`Upload or add files`, `Choose files or photos`). If Claude renames them, the tiles and the direct picker stop working until the patterns in `add_sheet.js` are updated.
- The account name comes from `.df-footer-name` when the sidebar is open, otherwise from `/api/account`.
- The login captcha runs in a third-party frame, so third-party cookies are enabled for the WebView.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE). Original code: Copyright (c) 2017-2019 Divested Computing Group, plus geminiAssist contributors.
