# GoWa Studio — Native WAHA GOWS Desktop Suite & Slim Chrome Companion

[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Engine](https://img.shields.io/badge/Engine-WAHA%20GOWS%20(No%20Docker)-10b981.svg)](#architecture)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20Linux%20%7C%20Chrome%20MV3-6366f1.svg)](#desktop-builds--installation)

**GoWa Studio** is an open-source, lightweight, **zero-Docker** Desktop Application (**Windows & Linux**), **24/7 Local Automation Daemon**, and **Slim Chrome Side Panel Extension (MV3)** built on top of native **WAHA Core + GOWS (Go WebSocket)** alongside built-in productivity tools (**Catatan Cepat / Notes**, **Schedule Grid + Google Sheets Sync**, **Tasks & Custom Alarms**, **Command Palette**, and **Fullscreen Tab Revolver**).

> **Bahasa Indonesia & English Documentation**: GoWa Studio menggabungkan **100% UI Fitur WAHA GOWS** (Multi-Sesi, Kirim Media/Voice/Event/List, Status, Channels, Groups Pro, Labels CRM, LID Resolver, Call Auto-Reject, Live Webhook Inspector) dengan aplikasi produktivitas lokal ringan & ekstensi Chrome yang bersih (**tanpa injeksi/content script di `web.whatsapp.com` atau situs pihak ketiga**).

---

## Key Features / Fitur Utama

### 1. Native Desktop App & Zero-Docker WAHA GOWS Engine
- **Windows (`.exe` NSIS Installer) & Linux (`.AppImage` / `.deb`)** built with **Tauri v2**.
- **Auto-managed Local Process**: Starts the Express API + Automation Daemon (`http://127.0.0.1:3030`) and native **WAHA GOWS** (`http://127.0.0.1:3000`) automatically with tray minimization & clean shutdown.
- **Ultra-Low Footprint**: Uses compiled Go WebSocket (`devlikeapro/gows-plus`) instead of Chromium/Puppeteer (~200 MB RAM vs 1.5+ GB).
- **24/7 Linux Headless Daemon**: Included systemd `--user` service installer (`scripts/install-linux-headless.sh`) for always-on Ubuntu/Debian servers.

### 2. Full 100% WAHA `GOWS` UI & 24/7 Daemon
- **Desktop & GOWS Hub**: Real-time engine health, process restart, config tuning, and automatic extension ZIP extractor.
- **1-Click Extension Pairing**: Pair your Chrome Side Panel Extension with the local Desktop App using a short-lived 6-digit approval code (`gwp_*` scoped token).
- **Session & Auth**: Multi-session lifecycle, QR Code scan, Phone Number Pairing Code, screenshot preview.
- **Rich Messaging**: Text, Image/Video/Document/Voice Note (OPUS), Location, Contact vCard, Polls, **WhatsApp Interactive Lists**, **WhatsApp Events**, Replies, Reactions, Edit/Delete.
- **Status / Stories**: Text, Image, Video, Voice status publishing + deletion.
- **Channels & Newsletters**: List, search directory, create, follow/unfollow, mute/unmute channels.
- **Groups Pro & CRM Labels**: Participant management, promote/demote, invite codes, join-request approval/rejection, custom member tags, **Contacts & `@lid` <-> Phone Resolver**, **Business/Chat Labels**, **Call Auto-Rejector**.
- **24/7 Background Automation**: Scheduled broadcasts with Safe Spintax & time-window guards, Auto-Reply keyword rules with ReDoS safety checks, Scheduled Posts, Live Webhook Inspector, and CRM tracking.

### 3. Slim Chrome Extension (Manifest V3 — Privacy-First)
- **Zero `content_scripts`**: Does not inject scripts into any website (`web.whatsapp.com` or otherwise).
- **Minimal Permissions & On-Demand `optional_permissions`**: Required permissions are limited to Chrome Side Panel, `storage`, `contextMenus` (text selection quick check/send WA number), `alarms`, `notifications`, `clipboardWrite`, and localhost/Google Sheets host access. Sensitive permissions (`tabs` for Fullscreen Tab Revolver and `clipboardRead` for quick paste) are declared in `optional_permissions` and requested only on explicit user action.
- **Zero External CDN Font Requests**: Both the Chrome extension and Desktop UI load cleanly offline with zero third-party font/CDN network requests at startup.

### 4. Local-First Productivity Workspace
- **Catatan Cepat (Notes)**: Instant WebP clipboard screenshot pasting (`Ctrl+V`), drag-and-drop sorting, categories/tags, Markdown/JSON/TXT export, optional manual Google Drive backup, and optional local PIN lock stored strictly as salted, iterated SHA-256 hashes (never plaintext) with 5-attempt lockout.
- **Schedule Dashboard**: Import/sync public Google Sheets CSV schedules, generate clean schedule text & PNG WhatsApp Story graphics, and customize teacher/subject/location dictionaries.
- **Tasks & Custom Alarms**: Checklist reminders & audio bell alarms synchronized from active schedules.
- **Raycast-style Command Palette (`Alt+K`) & Seamless Fullscreen Tab Revolver (`Alt+Shift+R`)**.

---

## Architecture

```text
+-------------------------------------------------------------------+
| GoWa Studio Desktop (Tauri v2 Shell — Windows / Linux + Tray)     |
|  +-- Embedded Web UI (React 19 + Vite + Tailwind CSS + shadcn/ui) |
|  +-- Express Backend & 24/7 Daemon (127.0.0.1:3030)               |
|  |     |-- Persistence: JSON stores in GOWA_STUDIO_DATA_DIR       |
|  |     |-- Automation Daemon (Broadcasts, Auto-Reply, CRM)        |
|  |     |-- Desktop Pairing & Engine Control (/api/desktop/*)      |
|  |     '-- WAHA Reverse Proxy & Webhook Receiver                  |
|  +-- Native WAHA Core (Node) + GOWS Engine (Go gRPC, 127.0.0.1)   |
|        '-- External FFmpeg (LGPL) for media/voice transcoding     |
+---------------------------------+---------------------------------+
                                  | 1-Click Local Pairing (127.0.0.1)
                                  v
+-------------------------------------------------------------------+
| Slim Chrome Extension MV3 (Side Panel + Context Menu + Revolver)  |
| - Zero content_scripts, no web.whatsapp.com / third-party scraping|
+-------------------------------------------------------------------+
```

---

## Quick Start

### Option A: Desktop Release / Local Source Run

#### 1. Prerequisites
- **Node.js 22+** and **npm**
- *(Optional, for native Tauri builds)* **Rust stable** + Linux WebKitGTK libs (`libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev patchelf`)
- *(Optional, for bundling WAHA+GOWS natively)* **Go 1.23+**

#### 2. Install & Build
```bash
git clone https://github.com/<your-username>/gowa-studio.git
cd gowa-studio
cp .env.example .env

npm install
npm run lint
npm run build
npm run test:all
```

#### 3. Run Local Server / Web App
```bash
npm start
# Opens Express server + UI at http://127.0.0.1:3030
```

#### 4. Bundle Native WAHA + GOWS Engine & Build Tauri Desktop App
```bash
# Preview bundle plan & check prerequisites (pinned WAHA 2026.6.1, GOWS v1.0.50, FFmpeg LGPL)
node scripts/bundle-waha-engine.mjs --platform linux --arch x64 --dry-run
node scripts/bundle-waha-engine.mjs --platform win32 --arch x64 --node-only --dry-run

# Linux full native bundle (prebuilt GOWS v1.0.50 + WAHA 2026.6.1 + portable Node + LGPL FFmpeg)
npm run bundle:waha

# Windows portable Node bundle (pair with Docker Compose or external/WSL2 WAHA GOWS)
node scripts/bundle-waha-engine.mjs --platform win32 --arch x64 --node-only

# Compile Tauri installer (.exe on Windows, .AppImage & .deb on Linux)
npm run desktop:build
```

> **Runtime Note:** On Ubuntu/Debian, the `.deb` installer requires `libvips42` (auto-declared for new builds; for manual installs run `sudo apt-get install -y libvips42`). On Windows, upstream `devlikeapro/gows-plus` publishes Linux prebuilt binaries only, so the Windows `.exe` ships with portable `node.exe` and connects cleanly to WAHA via Docker Compose or an external WAHA GOWS instance.

#### 5. Pair the Slim Chrome Extension
1. Inside `GoWa Studio`, open **WAHA Gateway -> Desktop & GOWS Hub** and click **Extract Extension** (or download `gowa-studio-chrome-extension.zip` from Releases and unzip).
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the extracted folder.
3. Click the **GoWa Studio** icon to open the **Chrome Side Panel**, go to **Desktop & GOWS Hub -> Minta Pairing 1-Klik**, then click **Setujui Pairing** in your Desktop App!

---

### Option B: Docker Compose (WAHA GOWS Engine Only)
```bash
docker compose up -d
# Runs devlikeapro/waha with WHATSAPP_DEFAULT_ENGINE=GOWS at http://127.0.0.1:3000
```

### Option C: Linux 24/7 Headless Systemd Service
```bash
npm run build
bash scripts/install-linux-headless.sh install
bash scripts/install-linux-headless.sh status
```

---

## Configuration (`.env`)

All cloud integrations (Firebase & Google OAuth) are **100% optional** — GoWa Studio works completely offline/local out of the box. See [`.env.example`](./.env.example) for details:
- `PORT`: Backend HTTP port (default `3030`).
- `GOWA_STUDIO_DATA_DIR`: Data persistence directory.
- `GOWA_ADMIN_PASSWORD`: Optional server login seeding (disabled if unset).
- `VITE_DEFAULT_WAHA_URL`: Default WAHA endpoint shown in Settings (`http://127.0.0.1:3000`).
- `VITE_GOOGLE_CLIENT_ID` & `VITE_FIREBASE_*`: Optional Google Drive backup / Firebase Web auth.

---

## Documentation & Community

- [`CHANGELOG.md`](./CHANGELOG.md) — Release history & changes for `v1.0.0`
- [`PRIVACY.md`](./PRIVACY.md) — Local-first Privacy Policy & Chrome Web Store permission justifications
- [`SECURITY.md`](./SECURITY.md) — Vulnerability reporting & local security boundaries
- [`CONTRIBUTING.md`](./CONTRIBUTING.md) — Development workflow & PR checklist
- [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) — Community standards (Contributor Covenant v2.1)
- [`docs/PUBLISH_GUIDE.md`](./docs/PUBLISH_GUIDE.md) — Step-by-step GitHub, Releases & Chrome Web Store publishing guide

## License & Disclaimer

- Licensed under the **Apache License 2.0** ([`LICENSE`](./LICENSE)).
- See [`THIRD_PARTY_LICENSES.txt`](./THIRD_PARTY_LICENSES.txt) for upstream open-source notices (WAHA Core, `gows-plus`, `whatsmeow`, LGPL FFmpeg, Node.js, Tauri v2).
- **Disclaimer**: GoWa Studio is an unofficial tool for interacting with WAHA & WhatsApp Web protocols and is not affiliated with WhatsApp LLC or Meta Platforms, Inc. Always use responsibly and respect user privacy and platform terms.