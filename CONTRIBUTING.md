# Contributing to GoWa Studio

Terima kasih sudah tertarik berkontribusi pada **GoWa Studio**!  
Thank you for considering contributing to **GoWa Studio**!

---

## Development Setup

### Prerequisites
- **Node.js 22+** and **npm**
- **Rust stable** + **Cargo** (required only for building/checking `src-tauri/`)
- **Go 1.23+** (required only if running `scripts/bundle-waha-engine.mjs` to compile GOWS binaries)
- On **Ubuntu/Debian Linux** for Tauri:
  ```bash
  sudo apt-get install -y \
    libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
    librsvg2-dev patchelf xz-utils
  ```

### Quick Commands

```bash
# Install dependencies
npm install

# Start web/server development mode
npm run dev

# TypeScript typecheck
npm run lint

# Build web bundle, Express server (dist/server.cjs), & Chrome extension ZIP
npm run build

# Run test suite & Open-Source Privacy/Hygiene scan
npm run test:all

# Dry-run native WAHA + GOWS engine bundler
node scripts/bundle-waha-engine.mjs --dry-run

# Verify Tauri desktop Rust crate
cd src-tauri && cargo check --all-targets
```

---

## Pull Request Checklist

Before submitting a PR, please ensure:

1. **All automated checks pass locally**:
   - `npm run lint` exits `0`
   - `npm run build` exits `0`
   - `npm run test:all` exits `0`
   - `cargo check --all-targets` inside `src-tauri/` exits `0` (if touching Rust/Tauri files)
2. **Apache-2.0 License Compliance**:
   - Only introduce dependencies compatible with Apache-2.0 (avoid adding GPL binaries or incompatible code into bundled assets).
3. **Zero Secrets & Zero Personal/Institutional Data**:
   - Never commit `.env` files, API keys, Firebase credentials, personal phone numbers, or institution-specific domains/IDs.
4. **Slim Extension Boundary**:
   - Keep `public/manifest.json` free of `content_scripts` and avoid requesting broad `<all_urls>` or `web.whatsapp.com` host permissions.
5. **Focused Commits**:
   - Describe *why* the change was needed and test both dark/light themes or sidebar/desktop views when modifying UI components.
