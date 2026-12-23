# Changelog

All notable changes to **GoWa Studio** are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] - 2026-12-23

### Security
- **Strict Origin & Pairing Boundary (`server/desktopRoutes.ts`)**: Replaced prefix origin matching with strict `URL` parsing (blocking spoofed origins like `http://localhost.evil.com`), restricted pairing approval/management and extension ZIP extraction strictly to local Desktop origins, hid `webhookSecret` from unpaired `chrome-extension://` requests, and blocked non-Desktop `*PathOverride` mutations.
- **Dynamic Desktop Webhook HMAC (`server.ts`)**: `/api/waha/webhook` and `/api/health` now dynamically read `loadDesktopEngineConfig().webhookSecret` in Desktop mode when `WAHA_WEBHOOK_SECRET` is unset.
- **Expanded Secret Redaction (`server/desktopEngineManager.ts`)**: Masked WAHA Dashboard and Swagger password patterns in engine logs.

### Fixed
- **Tauri Desktop Lifecycle & Packaging (`src-tauri/src/lib.rs`, `src-tauri/tauri.conf.json`)**: Passed `NODE_ENV=production` to the spawned backend, redirected backend stdout/stderr to `backend.log`, implemented graceful shutdown (`SIGTERM` + wait before `SIGKILL` on Unix; loopback engine stop before `taskkill` on Windows), added non-panic guard when system tray is unavailable on headless Linux, updated `.deb` dependency to `libvips42t64 | libvips42`, and removed duplicate default bundler dependencies.
- **WAHA `GOWS` Engine Manager & Headless Installer (`server/desktopEngineManager.ts`, `scripts/install-linux-headless.sh`)**: Persisted sessions via `WAHA_LOCAL_STORE_BASE_DIR`, disabled auto-downloading GOWS (`WAHA_GOWS_PATH=""`), increased readiness timeout to 30s with `startInFlight` mutex and process-identity guards, forwarded GOWS full-sync & proxy env vars, added Windows Defender retry on atomic file rename, and updated `install-linux-headless.sh` for standalone `.deb` installs.
- **Frontend Theme, Proxy & Sync UX (`src/index.css`, `src/utils/*`, `src/components/waha/*`)**: Scoped Tailwind v4 `dark:` variant to `.theme-dark`, fixed Tauri Windows notes backend probing, eliminated redundant 3x retries on HTML 502 proxy errors, auto-synced local WAHA API keys & reconnect polling in Desktop Hub / Automation panels, and hardened scheduled channel post validation.

## [1.0.0] - 2026-12-21

### Added
- **Native Desktop App (Tauri v2)** for **Linux (`.deb` / `.AppImage`)** and **Windows (`.exe` NSIS)** with system tray lifecycle, loopback-only local backend (`127.0.0.1:3030`), and automatic child-process management.
- **Zero-Docker Linux WAHA `GOWS` Bundle**: Packages `devlikeapro/waha` (`2026.6.1`), official prebuilt `devlikeapro/gows-plus` (`v1.0.50`), portable Node.js (`v22.14.0`), and static **LGPL** FFmpeg (`BtbN/FFmpeg-Builds` `*-lgpl.*`).
- **Windows Portable Node Runtime**: Packages portable `node.exe` (`v22.14.0`) inside the Windows NSIS installer so the backend and 24/7 automation daemon launch without a system Node.js install (pair with Docker Compose or an external WAHA GOWS server).
- **Full 100% WAHA `GOWS` Web & Desktop UI**: Multi-session QR/Pairing Code, Rich Messaging (Text, Media, Video, OPUS Voice, Location, vCard, Polls, Interactive Lists, Calendar Events), Status/Stories, Channels/Newsletters, Groups Pro, Labels CRM, `@lid` <-> Phone Resolver, Call Auto-Rejector, and Live Webhook Inspector.
- **24/7 Automation Daemon**: Scheduled broadcasts with safe spintax and time-window guards, keyword/ReDoS-safe Auto-Reply rules, Scheduled Posts, Call Auto-Rejector, and CRM tracking.
- **1-Click Desktop <-> Chrome Extension Pairing**: Short-lived 6-digit approval code with manual Desktop approval issuing single-pickup `gwp_*` bearer tokens (stored as SHA-256 hashes server-side).
- **Slim Privacy-First Chrome Extension (MV3)**: Side Panel, quick WA context menus, Command Palette (`Alt+K`), and Fullscreen Tab Revolver (`Alt+Shift+R`) with **zero `content_scripts`** and minimal permissions (`tabs` and `clipboardRead` placed in `optional_permissions`).
- **Local-First Productivity Workspace**: Notes (WebP clipboard screenshot paste, drag-and-drop sorting, JSON/TXT export, optional manual Google Drive backup), Schedule Dashboard (public Google Sheets CSV sync, WA broadcast & 9:16 PNG Story export), and Tasks & Custom Audio Alarms.
- **Linux Headless Systemd Service**: `scripts/install-linux-headless.sh` (`gowa-studio.service`) for 24/7 Ubuntu/Debian background execution.
- **Open-Source Governance & CI/CD**: Apache-2.0 `LICENSE`, `THIRD_PARTY_LICENSES.txt`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `PRIVACY.md`, issue/PR templates, Dependabot config, CI workflow, and tagged release workflow with `SHA256SUMS.txt`.

### Security
- **Zero External CDN Font Requests**: Removed Google Fonts links/preconnects from `index.html` for fully offline startup.
- **Salted Iterated SHA-256 Local PIN Hashing**: Pure-TypeScript FIPS 180-4 SHA-256 (2,000 iterations, random 16-byte salt, format `sha256$<salt>$<hash>`) with automatic legacy plaintext migration and 5-attempt session brute-force lockout.
- **SSRF-Hardened WAHA Proxy**: Blocks metadata IPs (`169.254.169.254`), non-HTTP(S) protocols, embedded URL credentials, and non-API paths.
- **Zero Hardcoded Credentials or Private Integrations**: All cloud configs (`VITE_FIREBASE_*`, `VITE_GOOGLE_CLIENT_ID`, `GOWA_ADMIN_PASSWORD`) are optional and supplied exclusively via environment variables.
