# Open-Source Publishing Guide — GoWa Studio (`v1.0.0`)

Panduan lengkap langkah demi langkah (Bahasa Indonesia & English) untuk mempublikasikan **GoWa Studio** ke **GitHub**, **GitHub Releases**, dan **Chrome Web Store**.

---

## 1. Publish Source Code ke GitHub / Push Repository

Repositori lokal di `gowa-studio` sudah memiliki branch `main` bersih dan tag rilis `v1.0.0`.

```bash
# 1. Buat repository publik baru bernama `gowa-studio` di GitHub (kosong, tanpa README/LICENSE)
# 2. Ganti <your-username> dengan username GitHub Anda, lalu tambahkan remote & push:
cd gowa-studio
git remote add origin https://github.com/<your-username>/gowa-studio.git
git push -u origin main
git push origin v1.0.0
```

> **Tip:** Setelah repository aktif, ganti placeholder berikut:
> - `<your-username>` di `README.md`
> - `OWNER/REPO` di `.github/ISSUE_TEMPLATE/config.yml`
> - Aktifkan **Settings -> Security -> Private vulnerability reporting** dan **Dependabot alerts**.
> - Aktifkan **Settings -> Branches -> Branch protection rule** untuk `main` (wajibkan CI `node-and-tests` dan `rust-check` lulus).

---

## 2. Publish Prebuilt Installers ke GitHub Releases

Paket rilis siap pakai sudah tersedia di folder `gowa-studio-releases/`:
- `GoWa Studio_1.0.0_amd64.deb` (Full Linux WAHA + GOWS + Portable Node + LGPL FFmpeg)
- `GoWa Studio_1.0.0_x64-setup.exe` (Windows NSIS x64 + Portable `node.exe`)
- `gowa-studio-chrome-extension.zip` (Chrome Extension MV3 hardened)
- `SHA256SUMS.txt`
- `RELEASE_NOTES_v1.0.0.md`

### Opsi A — Upload Manual via GitHub CLI (`gh`)
```bash
gh release create v1.0.0 \
  "../gowa-studio-releases/GoWa Studio_1.0.0_amd64.deb" \
  "../gowa-studio-releases/GoWa Studio_1.0.0_x64-setup.exe" \
  "../gowa-studio-releases/gowa-studio-chrome-extension.zip" \
  "../gowa-studio-releases/SHA256SUMS.txt" \
  --title "GoWa Studio v1.0.0 — Initial Open-Source Release" \
  --notes-file "../gowa-studio-releases/RELEASE_NOTES_v1.0.0.md"
```

### Opsi B — Otomatis via GitHub Actions
Setiap kali Anda mendorong tag `v*` baru (mis. `v1.0.1`), workflow `.github/workflows/build-desktop-release.yml` akan otomatis:
1. Menjalankan `npm run lint`, `npm run test:all`, dan `npm run build`.
2. Membundle Linux WAHA `2026.6.1` + prebuilt GOWS `v1.0.50` + Portable Node + LGPL FFmpeg (dan Windows `--node-only` portable `node.exe`).
3. Membangun installer `.deb`, `.AppImage`, `.exe`, menghitung `SHA256SUMS.txt`, dan mempublikasikan GitHub Release otomatis.

---

## 3. Submit Ekstensi ke Chrome Web Store (Siap Copy-Paste)

Upload file `gowa-studio-chrome-extension.zip` di [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

### Single Purpose Description
> GoWa Studio is a local-first Chrome Side Panel workspace that lets users take quick notes, view schedules/alarms, rotate presentation tabs on demand, and connect via 1-click pairing to their own self-hosted or local WAHA GOWS desktop gateway.

### Permission Justifications (Tab *Privacy*)
- **`storage`**: Stores user notes, schedules, alarms, theme preference, salted SHA-256 local PIN hash, and user-configured local WAHA gateway settings locally inside the browser.
- **`sidePanel`**: Opens the GoWa Studio workspace directly inside the Chrome Side Panel alongside active browser tabs.
- **`contextMenus`**: Provides right-click actions to open the Side Panel or pass user-selected phone numbers into the GoWa Studio quick-send/check form.
- **`alarms`**: Maintains reliable Manifest V3 watchdog timers for Tab Revolver rotation and local reminders.
- **`notifications`**: Displays local desktop alerts when user-configured tasks or audio alarms trigger.
- **`clipboardWrite`**: Copies user notes, formatted schedules, and WhatsApp message drafts when the user clicks Copy.
- **Optional `tabs`**: Not requested at install time. Requested only when the user enables Tab Revolver to list, focus, reload, and rotate open tabs.
- **Optional `clipboardRead`**: Not requested at install time. Requested only when the user clicks Paste in the extension to insert clipboard text or screenshots into a note.
- **Host permissions (`http://127.0.0.1/*`, `http://localhost/*`, `https://docs.google.com/*`, `https://*.googleusercontent.com/*`)**: Connects solely to the user's local GoWa Studio Desktop / WAHA GOWS instance and fetches public Google Sheets CSV schedules when the user explicitly provides a spreadsheet URL. No `content_scripts` and no injection into third-party sites.

### Remote Code & Data Usage
- **Does this item use remote code?** Select **No** (all JS/CSS is packaged locally inside the ZIP; zero external CDN fonts/scripts).
- **Privacy Policy URL:** Point to `https://github.com/<your-username>/gowa-studio/blob/main/PRIVACY.md`.
- **Data collection checkboxes:** Declare **No data collected/sold** (all data remains local on the user's device unless the user manually initiates Google Sheets CSV fetch or optional Google Drive backup).

---

## 4. Recommended GitHub Repository Topics

Add these topics under **About -> Edit**:
`whatsapp` `waha` `gows` `tauri` `chrome-extension` `manifest-v3` `desktop-app` `automation` `react` `typescript` `linux` `windows` `apache-2-0` `open-source`
