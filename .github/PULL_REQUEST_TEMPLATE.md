## Summary

<!-- Describe what this PR changes and why. -->

## Type of Change

- [ ] Bug fix
- [ ] New feature
- [ ] Security / hardening improvement
- [ ] Documentation / CI / packaging

## Verification Checklist

- [ ] `npm run lint` passes with 0 errors
- [ ] `npm run build` succeeds (Vite + `dist/server.cjs` + Chrome Extension ZIP)
- [ ] `npm run test:all` passes (including Privacy & Hygiene Scan = 0 violations)
- [ ] `cargo check --all-targets` passes inside `src-tauri/` *(if touching Rust/Tauri)*
- [ ] Apache-2.0 compatible (no GPL binaries or incompatible assets added)
- [ ] Zero secrets, personal phone numbers, API keys, or institutional data committed
- [ ] Extension remains free of `content_scripts` and broad host permissions (`<all_urls>`, `web.whatsapp.com`)

## Screenshots / Notes

<!-- Attach screenshots (redacting any private numbers/sessions) if changing UI. -->
