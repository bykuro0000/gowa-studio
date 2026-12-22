# Changelog

All notable changes to **GoWa Studio** are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
