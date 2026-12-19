<div align="center">

<img src="docs/banner.png" alt="Claude-Lite: Claude.ai, lighter. A fast native Android shell." width="100%">

<br>

[![Download APK](https://img.shields.io/badge/Download-APK-D97757?style=for-the-badge&logo=android&logoColor=white)](../../releases/latest)
&nbsp;
[![Build](https://img.shields.io/badge/Build-GitHub%20Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white)](../../actions)

![Android 5.0+](https://img.shields.io/badge/Android-5.0%2B-3DDC84?style=flat-square&logo=android&logoColor=white)
![WebView](https://img.shields.io/badge/WebView-110%2B%20for%20accounts-4285F4?style=flat-square&logo=googlechrome&logoColor=white)
![JDK 17](https://img.shields.io/badge/JDK-17-ED8B00?style=flat-square&logo=openjdk&logoColor=white)
![License](https://img.shields.io/badge/license-GPL--3.0--or--later-D97757?style=flat-square)

**[Preview](#preview)** · **[Features](#features)** · **[Install](#install)** · **[Element blocker](#element-blocker)** · **[Accounts](#accounts)** · **[Build](#build)** · **[Layout](#layout)**

</div>

<br>

Lightweight Android WebView app for [claude.ai](https://claude.ai), with an element blocker built into the page header.

> [!NOTE]
> Unofficial. Not affiliated with Anthropic. The launcher icon is a generic burst, not the Claude logo.

Ported from [AcideFluorhydrique/geminiAssist](https://github.com/AcideFluorhydrique/geminiAssist) (GPL-3.0) via the GeminiAssist-FTL fork.

<br>

## Preview

<div align="center">
<table>
<tr>
<td align="center"><img src="docs/screens/launch.png" width="200" alt="Home screen with account button and element blocker in the header"><br><sub><b>Instant launch</b></sub></td>
<td align="center"><img src="docs/screens/add-sheet.png" width="200" alt="Add sheet with Camera, Photos and Files tiles"><br><sub><b>Add sheet</b></sub></td>
<td align="center"><img src="docs/screens/accounts.png" width="200" alt="Account switcher sheet"><br><sub><b>Accounts</b></sub></td>
<td align="center"><img src="docs/screens/blocker.png" width="200" alt="Element blocker sheet"><br><sub><b>Element blocker</b></sub></td>
</tr>
</table>
</div>

<br>

## Features

<table>
<tr>
<td width="33%" valign="top">
<img src="docs/icons/shield.svg" width="44" alt=""><br>
<b>Element blocker</b><br>
Shield icon left of the incognito icon in the page header. Tap elements to hide them. Rules are saved on the device.
</td>
<td width="33%" valign="top">
<img src="docs/icons/zap.svg" width="44" alt=""><br>
<b>Instant launch</b><br>
Sidebar toggle and prompt controls show at once, without Claude's boot fade. A picture of your last home screen covers the page until it is drawn (3.5 seconds at most).
</td>
<td width="33%" valign="top">
<img src="docs/icons/users.svg" width="44" alt=""><br>
<b>Multiple accounts</b><br>
Switch, add or remove accounts from the header. Each account has its own WebView profile, so cookies, storage and cache stay separate.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<img src="docs/icons/plussq.svg" width="44" alt=""><br>
<b>Better Add sheet</b><br>
Bigger rows and <b>Camera</b>, <b>Photos</b> and <b>Files</b> tiles on top. No extra <b>Choose files or photos</b> step.
</td>
<td width="33%" valign="top">
<img src="docs/icons/sun.svg" width="44" alt=""><br>
<b>Screen stays on</b><br>
Held on while Claude replies. Released 2.5 seconds after the reply ends. A lost page cannot hold it: the hold drops after 150 seconds without a heartbeat.
</td>
<td width="33%" valign="top">
<img src="docs/icons/db.svg" width="44" alt=""><br>
<b>Static file cache</b><br>
Scripts, fonts and images from <code>assets-proxy.anthropic.com</code> are kept on disk (up to 256 MB, 30 days). Analytics requests are dropped.
</td>
</tr>
</table>

<details>
<summary><b>Everything else</b></summary>

<br>

- **Launch cover.** A picture of your last home screen covers the page until Claude has drawn its header and prompt box (3.5 seconds at most), so the app opens on the home screen at once. The first launch, and non-home links, show the logo instead. Once the prompt box is drawn a tap goes through to it. The picture is taken from the real page after each cold start on the home screen, kept per account and per light or dark page, and stays in the app cache.
- **Back button.** Closes the Add sheet, menus, dialogs, the sidebar, the account sheet and the element blocker first. Then it goes back in history, then sends the app to the background. The page stays loaded, so the next open resumes where you were instead of loading again.
- **Fewer restarts.** Plugging in a keyboard, or changing font size or display size, no longer reloads the page.
- **Crash recovery.** If the WebView renderer is killed or crashes, the app starts a fresh WebView instead of closing.
- **System bars follow the page.** Status and navigation bars take the page colour, light or dark.
- **Google sign-in.** WebView markers are removed from the user agent. The `X-Requested-With` header is dropped, and the client hints (`sec-ch-ua`) report Chrome instead of Android WebView. The sign-in popup opens as a child window.
- **Links.** Links to other sites open in your browser. Redirects stay in the app, so SSO keeps working.
- **Files.** The picker honours the page's accept types and multi-select. **Upload or add files** opens the file picker directly, without the extra **Choose files or photos** step.
- **Add sheet.** On narrow screens the + sheet loses the empty space below its last row. Camera opens the camera app, Photos opens the Files app showing images, Files opens the file picker. The tiles click the composer's hidden file input, so the Add files sheet is skipped. Without such an input they fall back to tapping **Choose files or photos** for you.
- **Account button.** Sits left of the page's incognito icon, beside the element blocker, on the home screen and the sign-in pages only. It shows the signed in account name.
- **Counter.** Token count, prompt cache timer and session and weekly usage bars above the prompt box. The token library (about 2 MB) is downloaded on first use and kept in app storage, so launch does not wait for it. Until it arrives the count is an estimate. Hidden while Settings or another full-screen sheet is open.
- **Downloads.** Artifact and image blobs are saved to Downloads.
- **Voice.** Microphone permission is requested on first use.
- **Digital assistant.** Listed under Default digital assistant app. Home long-press opens the app with the prompt focused.
- **Open links.** `claude.ai/magic-link`, `/chat` and `/share` links can open in the app.

</details>

<br>

## Install

1. Download `Claude-Lite-v<version>.apk` from [Releases](../../releases/latest), or from the latest **Build APK** run under [Actions](../../actions).
2. Allow installs from your browser or file manager when Android asks, then open the APK.
3. Open **Claude-Lite** and sign in.

| Requirement | Version |
| --- | --- |
| Android | 5.0 or newer (API 21) |
| Android System WebView | 110 or newer, for multiple accounts |

Every build is signed with the same key, so a new APK installs over the previous one.

<br>

## Element blocker

<img src="docs/icons/shield.svg" width="36" align="right" alt="">

1. Tap the shield icon in the header.
2. Tap **Select element to block**, then tap what to hide.
3. Adjust with the parent and child buttons or the selector field, then tap **Block**.

Remove rules from the same sheet. Rules are stored in the page's `localStorage`, so **Reset** (clearing site data) removes them.

The same script ships as a userscript in [`userscript/`](userscript/) for Violentmonkey or Tampermonkey. It is the file bundled in `app/src/main/assets/element_blocker.js`, plus a metadata header.

<br>

## Accounts

<img src="docs/icons/users.svg" width="36" align="right" alt="">

1. Tap the account button in the header, then **Add account**.
2. Sign in as usual. The button shows the account name once the page loads.
3. Tap the button again to switch. The app restarts into the other account.

The first account is the one you were already signed in with. **Remove** (trash icon, tap twice) signs an account out of this device and deletes its data. The signed in account cannot be removed. Element blocker rules are stored per account, because they live in each account's `localStorage`.

<br>

## Build

GitHub Actions builds `Claude-Lite-v<version>.apk` on every push to `main`. Run the workflow manually with **Make release** ticked to bump the version (`1.0.0` to `1.0.1` … `1.0.9`, then `1.1.0`, and so on), update `versionName` and `versionCode` in `app/build.gradle`, and publish the release.

Local build:

```sh
./gradlew assembleDebug
```

Requires JDK 17 and the Android SDK (compileSdk 35).

> [!WARNING]
> The debug keystore is committed on purpose, so each build installs over the previous one. It is a public key. Do not use it for anything you distribute as a trusted build.

<br>

## Layout

| Path | Purpose |
| --- | --- |
| `app/src/main/java/app/ftl/claudelite/MainActivity.java` | WebView, popups, link routing, downloads, system bars |
| `app/src/main/java/app/ftl/claudelite/AssetCache.java` | Disk cache and analytics blocking |
| `app/src/main/assets/element_blocker.js` | Element blocker, injected at document start |
| `app/src/main/assets/theme_sync.js` | Reports the page colour to the app |
| `app/src/main/assets/add_sheet.js` | Add sheet tiles and rows, direct file picker |
| `app/src/main/assets/account_switcher.js` | Account button and switcher sheet |
| `app/src/main/assets/claude_counter.js` | Token, cache and usage counter above the prompt box |
| `app/src/main/java/app/ftl/claudelite/TokenizerLib.java` | Downloads and stores the token library for the counter |
| `app/src/main/assets/keep_awake.js` | Reports when a reply is streaming, to keep the screen on |
| `app/src/main/assets/ready_signal.js` | Tells the app when the header and prompt box are drawn, to lift the launch cover |
| `userscript/` | Element blocker as a userscript |
| `docs/` | README images |

<br>

## Maintenance notes

Claude's markup can change. If something stops working, start here.

<details>
<summary><b>Show notes</b></summary>

<br>

- `window.__clBack()` in `add_sheet.js` decides what Back closes. It finds the sidebar by its `/projects`, `/recents`, `/chat/` links and closes it with the top-left button. If Claude's sidebar markup changes, update `sidebarPanel()` and `closeSidebar()`.
- `keep_awake.js` finds the stop button by `aria-label="Stop response"`, `data-testid="stop-button"`, or any button whose label starts with `Stop`. If Claude renames it, the screen simply stops being held.
- The Add sheet trim measures the sheet instead of relying on class names: it removes padding, margin, empty spacers and fixed heights below the last row, re-anchors a top-placed sheet to the bottom, and slides the sheet down as a last resort. It re-runs for 2 seconds after the sheet opens, so rows that arrive late are covered. A second pass then measures the lowest text or icon in the sheet and shifts the sheet down with the CSS `translate` property by whatever gap is left, so it works whatever the page does to size the sheet.
- Claude's header markup can change. The blocker docks into `#dframe-header-actions-slot`. If that is missing for 6 seconds, the icon floats at the top right instead.
- The Add sheet script finds the menu by its roles and item labels (`Upload or add files`, `Choose files or photos`). If Claude renames them, the tiles and the direct picker stop working until the patterns in `add_sheet.js` are updated.
- Settings is a full-screen sheet (`[data-cds-mobile-sheet]`, `.cds-band` header, `.cds-btn-back` close button). The element blocker and account buttons sit left of its close button, and the account button shrinks to its initial when the title leaves little room. If Claude renames those, update `sheetBand()` in `element_blocker.js` and `account_switcher.js`. Both scripts also keep taps, focus and scrolls inside their own UI from reaching the page's dialogs (`isolate()`), otherwise Settings closes when the blocker is tapped.
- The account name comes from `.df-footer-name` when the sidebar is open, otherwise from `/api/account`.
- The login captcha runs in a third-party frame, so third-party cookies are enabled for the WebView.

</details>

<br>

## License

GPL-3.0-or-later. See [LICENSE](LICENSE). Original code: Copyright (c) 2017-2019 Divested Computing Group, plus geminiAssist contributors.
