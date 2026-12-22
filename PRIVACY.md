# Privacy Policy — GoWa Studio

**Effective Date:** December 21, 2026  
**Applies To:** GoWa Studio Desktop App (Windows & Linux), Local Backend Daemon, and GoWa Studio Chrome Extension (Manifest V3)

---

## 1. Overview (English)

GoWa Studio is a **local-first, open-source** productivity workspace and WhatsApp HTTP API (WAHA `GOWS`) companion. **We do not operate any central cloud servers, analytics, advertising, or telemetry collectors.** All data stays on your own computer unless you explicitly choose to connect an external service.

### Data Stored Locally on Your Device
- **Notes, Schedules, Tasks, and Alarms:** Stored in browser `localStorage` / `chrome.storage.local` and optionally synced to your own local backend directory (`GOWA_STUDIO_DATA_DIR`).
- **Local Privacy PIN:** Stored strictly as a salted, iterated SHA-256 hash (`sha256$<salt>$<hash>`, 2,000 iterations) in browser storage — plaintext PINs are never persisted.
- **WAHA Configuration & Pairing Tokens:** Your WAHA server URL, optional API key, and local Desktop pairing token (`gwp_*`) are stored locally in your browser profile solely to communicate with the WAHA endpoint you configure (by default `http://127.0.0.1:3000` and `http://127.0.0.1:3030`).

### Chrome Extension Permissions & Justifications
GoWa Studio contains **zero `content_scripts`** and does **not** inject code into `web.whatsapp.com` or any third-party website.

| Permission | Type | Purpose |
| --- | --- | --- |
| `storage` | Required | Save notes, schedules, alarms, theme preference, hashed local PIN, and user-configured WAHA connection settings locally. |
| `sidePanel` | Required | Open GoWa Studio inside the Google Chrome Side Panel alongside your browser tabs. |
| `contextMenus` | Required | Provide right-click actions to open the Side Panel or pass highlighted phone text into the local WAHA form (`gowa_pending_wa_action`). |
| `alarms` | Required | Keep MV3 service-worker scheduling/watchdog timers reliable for Tab Revolver and reminders. |
| `notifications` | Required | Display local desktop alerts when user-configured alarms or reminders trigger. |
| `clipboardWrite` | Required | Copy notes, formatted schedules, and WhatsApp broadcast drafts when the user clicks Copy. |
| `tabs` | Optional (`optional_permissions`) | Requested **only when the user enables Tab Revolver** to list, focus, reload, and rotate open browser tabs. |
| `clipboardRead` | Optional (`optional_permissions`) | Requested **only when the user clicks Paste** in the extension to read text/images from the clipboard into a note. |

### Host Permissions
- `http://127.0.0.1/*` & `http://localhost/*`: Communicate with your local GoWa Studio Desktop backend (`3030`) and local WAHA GOWS engine (`3000`).
- `https://docs.google.com/*` & `https://*.googleusercontent.com/*`: Fetch public Google Sheets CSV schedules **only when you explicitly enter a spreadsheet URL**.

### Optional Third-Party Connections
- **Google Drive Backup (Optional):** Triggered manually only if you configure your own OAuth/Firebase credentials (`VITE_FIREBASE_*` / `VITE_GOOGLE_CLIENT_ID`). GoWa Studio uses `https://www.googleapis.com/auth/drive.file` so it can only access backup files it creates.
- **External Fonts & CDNs:** None. GoWa Studio makes **zero external font or CDN requests** on startup.
- **Data Sharing / Sale:** We never sell, rent, transmit, or share your data with any third party.

---

## 2. Kebijakan Privasi Ringkas (Bahasa Indonesia)

**GoWa Studio** dirancang **local-first** tanpa server pusat, tanpa analitik, tanpa iklan, dan tanpa telemetri. Seluruh catatan, jadwal, tugas, alarm, serta pengaturan koneksi WAHA `GOWS` tersimpan langsung di perangkat Anda sendiri.

- **Tanpa Injeksi Situs Web:** Ekstensi Chrome GoWa Studio memiliki **0 `content_scripts`** dan tidak membaca atau memodifikasi DOM `web.whatsapp.com` maupun situs pihak ketiga lainnya.
- **Izin Opsional (`optional_permissions`):** Izin `tabs` (untuk Tab Revolver) dan `clipboardRead` (untuk tombol tempel clipboard) **tidak diminta saat instalasi** dan hanya diminta ketika Anda memakai fitur tersebut.
- **Keamanan PIN Lokal:** PIN privasi lokal disimpan sebagai hash **SHA-256 ber-salt acak (2.000 iterasi)**, bukan teks biasa.
- **Layanan Pihak Ketiga Opsional:** Sinkronisasi Google Sheets CSV dan backup Google Drive hanya berjalan jika Anda secara sadar mengisi URL spreadsheet atau kredensial OAuth pribadi Anda sendiri.
- **Nol Request CDN Eksternal:** Aplikasi tidak memuat font atau skrip dari CDN luar saat dibuka.

---

## 3. Contact / Kontak

For privacy inquiries, open an issue in the project repository without sharing personal phone numbers, API keys, or WhatsApp session files.
