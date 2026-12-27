<div align="center">

# T3 Code for Android

**Standalone local Android APK running [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code) (`v0.1.17`) on-device.**

[![Android](https://img.shields.io/badge/Android-7.0%2B-3DDC84?style=flat-square&logo=android&logoColor=white)](https://android.com)
[![Arch](https://img.shields.io/badge/ARM64-v8.0--A%2B-blue?style=flat-square)](https://arm.com)
[![T3 Code](https://img.shields.io/badge/T3_Code-v0.1.17-0A0A0A?style=flat-square)](https://github.com/pingdotgg/t3code/releases/tag/v0.1.17)
[![License](https://img.shields.io/badge/License-Apache_2.0-orange?style=flat-square)](LICENSE)

</div>

---

## Overview

**T3 Code for Android** (`dev.t3code.android`) packages the official `pingdotgg/t3code` Linux ARM64 server inside an Android `ForegroundService` (`CoreServerService`) and renders T3 Code's web UI in an Android `WebView` with zero manual pairing prompts.

- **Package ID:** `dev.t3code.android` (`dev.t3code.android.dev` for dev builds)
- **Local loopback port:** `45257` (dev: `45258`) • **Gateway port:** `45260` (dev: `45261`)
- **Deep link scheme:** `t3code://open`
- **Target SDK:** `28` (min SDK `24`)

## Key Features

- **Zero-prompt auto-authentication:** Launches `t3 serve --mode web` bound strictly to `127.0.0.1:45257`, captures the one-time `/pair#token=` URL from server stdout, persists the session cookie via `CookieManager` (`flush()`), and recovers automatically if a cookie goes stale.
- **Ubuntu 24.04 ARM64 rootfs + PRoot:** `modules/rootfs/build_rootfs.py` builds the rootfs with Node.js, `t3-0.1.17-linux-arm64`, and Termux PRoot (`5.1.107.106`).
- **Android compatibility shims:** `modules/core/glibc_compat/libandroid_compat.c` handles `link()`/`linkat()` (`EACCES` copy fallback) and `getifaddrs()`/`freeifaddrs()` (loopback-only `lo` interface for `os.networkInterfaces()`).
- **Mobile WebView ergonomics:** Injected `web/mobile_bridge.js` provides IME inset tracking (`--android-ime-height`), narrow-viewport touch targets, Ghostty terminal focus gating for `ExtraKeysBarView`, and `.ProseMirror` image/blob paste.
- **Built-in Android shell:** Retains `CoreProcessSupervisor`, `CustomTabs` OAuth redirect, `ShareReceiverActivity`, `DeepLinkActivity`, `SystemGatewayServer` (`X-AGY-Token` auth), `agy-mcp-android`, and `agy-mcp-browser`.

## Quick Start

1. Download **`t3code.apk`** directly from [GitHub Releases](https://github.com/algomancerx/t3code-android/releases).
   > **Tip:** Downloads from the **Actions** tab are always wrapped in a `.zip` by GitHub. Use **Releases** (or enable **`Publish GitHub Release`** on manual workflow runs) for a direct `.apk` download.
2. Install the APK on an ARM64 Android device and launch **T3 Code**.
3. First launch unpacks the bundled runtime and runs T3's SQLite migrations (`SPLASH_TIMEOUT_MS=180s`, `READY_TIMEOUT_MS=120s`), then opens the local workspace automatically.

## Building

### GitHub Actions (Manual)

Builds are triggered manually via **`workflow_dispatch`** in [`.github/workflows/build-and-release.yml`](.github/workflows/build-and-release.yml):

1. Open **Actions → Build and Release T3 Code Android APK → Run workflow**.
2. Optionally check **`Publish GitHub Release`** to attach `t3code.apk` directly to a Release.

Use [`.github/workflows/sync-t3.yml`](.github/workflows/sync-t3.yml) to update the pinned upstream `pingdotgg/t3code` version and verify ELF `GLIBC <= 2.39` compatibility.

### Local Build

```bash
# Build release APK (dist/t3code.apk)
bash build.sh

# Build dev APK (dist/t3code-dev.apk, debuggable, dev.t3code.android.dev)
bash build.sh --dev
```

## Project Layout

| Path | Description |
| :--- | :--- |
| `config/app.env` | App ID, ports, scheme, and pinned T3 Code version |
| `app/` | Android shell, WebView host, splash UI, and Java services |
| `modules/rootfs/` | Ubuntu 24.04 ARM64 rootfs + PRoot (`5.1.107.106`) builder |
| `modules/core/` | glibc libs, `libandroid_compat.c`, shims, certs, and manifest tools |
| `modules/builder/` | `aapt` / `javac` / `D8` / `apksigner` APK build pipeline |
| `web/mobile_bridge.js` | Mobile CSS/JS bridge injected into the live T3 Code UI |
| `.github/workflows/` | Manual APK build/release and upstream T3 sync workflows |

## Acknowledgements

- Server & web UI: [`pingdotgg/t3code`](https://github.com/pingdotgg/t3code)
- Android shell base: [`algomancerx/antigravity-android-upstream`](https://github.com/algomancerx/antigravity-android-upstream)
