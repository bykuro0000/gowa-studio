# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **GoWa Studio**, please **do not open a public GitHub issue** with exploit details. Instead:

1. Use **GitHub Security Advisories** ("Report a vulnerability" under the **Security** tab of this repository), or
2. Open a minimal issue asking maintainers for a private contact channel without sharing sensitive reproduction steps.

We aim to acknowledge reports within 72 hours and coordinate fixes responsibly before public disclosure.

---

## Security Architecture Highlights

GoWa Studio is built with local-first security boundaries:

1. **Loopback Binding in Desktop Mode**
   - When launched inside Tauri (`GOWA_STUDIO_DESKTOP=1`), the local Node server binds strictly to `127.0.0.1:3030` (never `0.0.0.0`), and embedded WAHA GOWS binds strictly to loopback (`127.0.0.1`).
2. **Scoped 1-Click Chrome Extension Pairing**
   - Pairing requests (`POST /api/desktop/pair/request`) generate a short-lived 6-digit approval code with strict TTL that must be manually approved from the local Desktop UI before issuing a scoped bearer token (`gwp_*`).
3. **Strict SSRF Protection**
   - Proxy helpers validate target URLs via `validateProxyTargetUrl` to reject non-HTTP(S) schemes, credentials in URLs, cloud metadata endpoints (`169.254.169.254`), and unauthorized private/link-local ranges.
4. **Minimal MV3 Chrome Extension Permissions**
   - The open-source Chrome extension contains **zero content scripts** (`content_scripts` omitted) and **zero host permissions on `web.whatsapp.com` or private third-party portals**.
5. **Safe Spintax & ReDoS Guard**
   - Automated rule regexes are validated by `isSafeDaemonRegex` before compilation, and secrets such as PIN hashes use PBKDF2-SHA256 + timing-safe comparison.
6. **Zero Hardcoded Credentials**
   - All optional Firebase, Google OAuth, and admin credentials are excluded from source and supplied strictly via environment variables or runtime configuration.
