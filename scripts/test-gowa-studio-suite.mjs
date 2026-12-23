#!/usr/bin/env node
/**
 * Unified Verification Suite for GoWa Studio (Open-Source Release)
 * Covers:
 *  1. Express backend security, persistence, SSRF protection, and removed institutional routes
 *  2. DesktopEngineManager config, gw_* token generation, asset detection, and GOWS transport
 *  3. 24/7 WahaAutomationDaemon spintax, ReDoS guard, broadcasts, webhooks, and scheduled posts
 *  4. Desktop Hub HTTP routes & 1-Click Extension Pairing (single-pickup + bearer verify + ZIP extract)
 *  5. Client WAHA GOWS API wrappers, background runner, and unconfigured Firebase fallback
 *  6. Slim Chrome Extension MV3 checks (zero content_scripts, minimal host permissions, JS syntax)
 *  7. Desktop rebrand, Apache-2.0 / LGPL FFmpeg compliance, Linux systemd syntax, & OSS docs
 *  8. Recursive Open-Source Privacy & Hygiene Scan (zero forbidden/personal/institutional strings)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

let totalPassed = 0;
function check(label, fn) {
  try {
    fn();
    totalPassed += 1;
  } catch (err) {
    console.error(`[FAIL] ${label}:`, err);
    throw err;
  }
}

async function checkAsync(label, fn) {
  try {
    await fn();
    totalPassed += 1;
  } catch (err) {
    console.error(`[FAIL] ${label}:`, err);
    throw err;
  }
}

function createMemoryStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key) {
      return store.has(String(key)) ? store.get(String(key)) : null;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key) {
      store.delete(String(key));
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
  };
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gowa-studio-suite-'));
  const backendDataDir = path.join(tempRoot, 'backend-data');
  const daemonDataDir = path.join(tempRoot, 'daemon-data');
  const engineDataDir = path.join(tempRoot, 'engine-data');
  const extractedExtDir = path.join(tempRoot, 'extracted-ext');
  fs.mkdirSync(backendDataDir, { recursive: true });
  fs.mkdirSync(daemonDataDir, { recursive: true });
  fs.mkdirSync(engineDataDir, { recursive: true });

  // Must be set BEFORE dynamically importing server.ts
  process.env.DISABLE_SERVER_AUTOSTART = '1';
  process.env.GOWA_STUDIO_DATA_DIR = backendDataDir;
  process.env.GOWA_DESKTOP_PAIR_ALLOW_NON_LOOPBACK = '0';

  const originalFetch = globalThis.fetch;
  const localMemStorage = createMemoryStorage();
  const sessionMemStorage = createMemoryStorage();
  globalThis.localStorage = localMemStorage;
  globalThis.sessionStorage = sessionMemStorage;
  if (!globalThis.window) {
    globalThis.window = globalThis;
  }
  if (!globalThis.window.addEventListener) {
    globalThis.window.addEventListener = () => {};
    globalThis.window.removeEventListener = () => {};
    globalThis.window.dispatchEvent = () => true;
  }
  if (typeof globalThis.CustomEvent === 'undefined') {
    globalThis.CustomEvent = class CustomEvent extends Event {
      constructor(type, params = {}) {
        super(type, params);
        this.detail = params.detail;
      }
    };
  }

  let httpServer = null;
  let stopAutomationDaemonFn = null;
  let flushPendingWritesFn = null;

  try {
    const serverMod = await import('../server.ts');
    const engineMod = await import('../server/desktopEngineManager.ts');
    const daemonMod = await import('../server/wahaAutomationDaemon.ts');

    const { app, flushPendingWrites, hashSecret, verifySecret, validateProxyTargetUrl } = serverMod;
    flushPendingWritesFn = flushPendingWrites;
    stopAutomationDaemonFn = daemonMod.stopAutomationDaemon;

    await new Promise((resolve) => {
      httpServer = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // =========================================================================
    // 1. EXPRESS BACKEND SECURITY, PERSISTENCE & CLEANUP
    // =========================================================================
    console.log('\n[1/8] Express Backend Security & Persistence');

    await checkAsync('GET /api/health returns clean capabilities without private modules', async () => {
      const res = await originalFetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, 'ok');
      const bodyStr = JSON.stringify(body).toLowerCase();
      assert.equal(bodyStr.includes('sil'), false, 'Health capabilities must not expose sil module');
    });

    await checkAsync('Removed SIL endpoints return 404', async () => {
      const r1 = await originalFetch(`${baseUrl}/api/sil-proxy?url=https%3A%2F%2Fexample.com`);
      assert.equal(r1.status, 404);
      const r2 = await originalFetch(`${baseUrl}/api/sil/state`);
      assert.equal(r2.status, 404);
      const r3 = await originalFetch(`${baseUrl}/api/sil/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(r3.status, 404);
    });

    await checkAsync('GET /api/auth/users returns empty list when GOWA_ADMIN_PASSWORD is unset', async () => {
      const res = await originalFetch(`${baseUrl}/api/auth/users`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);
      assert.equal(data.count, 0);
      assert.deepEqual(data.users, []);
    });

    await checkAsync('Notes and Tasks/Alarms sync persist accurately', async () => {
      const noteSync = await originalFetch(`${baseUrl}/api/notes/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: [{ id: 'n1', content: 'GoWa Studio Note', category: 'Umum', createdAt: Date.now(), updatedAt: Date.now() }],
        }),
      });
      assert.equal(noteSync.status, 200);
      const fetchedNotes = await (await originalFetch(`${baseUrl}/api/notes`)).json();
      assert.equal(fetchedNotes.count, 1);
      assert.equal(fetchedNotes.notes[0].content, 'GoWa Studio Note');

      const tasksSync = await originalFetch(`${baseUrl}/api/tasks/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tasks: [{ id: 't1', title: 'Test Task', isCompleted: false, priority: 'medium', category: 'rutin', hasReminder: false, createdAt: Date.now() }],
          alarms: [],
        }),
      });
      assert.equal(tasksSync.status, 200);
      const fetchedTasks = await (await originalFetch(`${baseUrl}/api/tasks`)).json();
      assert.equal(fetchedTasks.tasks.length, 1);
      assert.equal(fetchedTasks.tasks[0].title, 'Test Task');
    });

    check('hashSecret and verifySecret scrypt verification works reliably', () => {
      const digest = hashSecret('654321');
      assert.ok(digest.startsWith('scrypt$'));
      assert.equal(verifySecret('654321', digest).valid, true);
      assert.equal(verifySecret('000000', digest).valid, false);
    });

    await checkAsync('SSRF validateProxyTargetUrl blocks metadata/private IPs and non-API paths', async () => {
      const meta = await validateProxyTargetUrl(new URL('http://169.254.169.254/api/latest'));
      assert.equal(meta.ok, false);
      const ftp = await validateProxyTargetUrl(new URL('ftp://example.com/api/sessions'));
      assert.equal(ftp.ok, false);
      const creds = await validateProxyTargetUrl(new URL('https://user:pass@example.com/api/sessions'));
      assert.equal(creds.ok, false);
      const nonApi = await validateProxyTargetUrl(new URL('http://127.0.0.1:3000/etc/passwd'));
      assert.equal(nonApi.ok, false);
      const localWaha = await validateProxyTargetUrl(new URL('http://127.0.0.1:3000/api/sessions'));
      assert.equal(localWaha.ok, true);
    });

    // =========================================================================
    // 2. DESKTOP ENGINE MANAGER
    // =========================================================================
    console.log('[2/8] DesktopEngineManager & GOWS Transport');

    check('DesktopEngineManager loads config, generates gw_* secrets, and resolves transport', () => {
      engineMod.configureDesktopEngine({ dataDir: engineDataDir, backendPort: addr.port });
      const cfg = engineMod.loadDesktopEngineConfig();
      assert.ok(cfg.apiKey.startsWith('gw_waha_'), 'apiKey must start with gw_waha_');
      assert.ok(cfg.webhookSecret.startsWith('gw_wh_'), 'webhookSecret must start with gw_wh_');
      assert.equal(cfg.wahaPort, 3000);

      const saved = engineMod.saveDesktopEngineConfig({ wahaPort: 3001 });
      assert.equal(saved.wahaPort, 3001);
      engineMod.saveDesktopEngineConfig({ wahaPort: 3000 });

      const transport = engineMod.getGowsTransportEndpoint(cfg);
      if (process.platform === 'win32') {
        assert.equal(transport.mode, 'tcp');
        assert.match(transport.endpoint, /^tcp:\/\/127\.0\.0\.1:\d+$/);
      } else {
        assert.equal(transport.mode, 'unix');
        assert.ok(transport.endpoint.endsWith('gows.sock'));
      }

      const assets = engineMod.detectBundledAssets(cfg);
      assert.equal(typeof assets.canStartBundled, 'boolean');
    });

    // =========================================================================
    // 3. 24/7 AUTOMATION DAEMON
    // =========================================================================
    console.log('[3/8] 24/7 Automation Daemon (Spintax, ReDoS, Broadcast, Webhooks)');

    check('renderDaemonSpintax and isSafeDaemonRegex work and block catastrophic backtracking', () => {
      const rendered = daemonMod.renderDaemonSpintax('{Halo|Hai} {{nama}}', { nama: 'Budi' }, false);
      assert.ok(rendered === 'Halo Budi' || rendered === 'Hai Budi');

      const withSalt = daemonMod.renderDaemonSpintax('Tes', {}, true);
      assert.ok(withSalt.length > 3);

      assert.equal(daemonMod.isSafeDaemonRegex('^info\\s+\\d+$'), true);
      assert.equal(daemonMod.isSafeDaemonRegex('(a+)+b'), false);
    });

    await checkAsync('Daemon handles broadcasts, timelock guard, auto-reply, call-reject, and scheduled posts', async () => {
      daemonMod.configureAutomationDaemon({ dataDir: daemonDataDir });
      const wahaCalls = [];
      daemonMod.setDaemonWahaCallerForTests(async (endpoint, options) => {
        wahaCalls.push({ endpoint, method: options?.method || 'GET', body: options?.body });
        return { ok: true, status: 200, data: { id: 'mock-msg-id' } };
      });

      const job = daemonMod.upsertBroadcastJob({
        title: 'Campaign Test',
        session: 'default',
        template: 'Hi {{nama}}',
        recipients: [{ target: '6281234567890', name: 'Test User' }],
      });
      assert.ok(job.id.startsWith('bc-'));
      assert.equal(daemonMod.listBroadcastJobs().length, 1);

      const pausedCount = daemonMod.pauseBroadcastsForTimelock('default', 463, 'Test timelock');
      assert.equal(pausedCount, 1);
      assert.equal(daemonMod.listBroadcastJobs()[0].status, 'paused_timelock');

      daemonMod.saveAutoReplyConfig({
        enabled: true,
        defaultCooldownSeconds: 0,
        rules: [
          {
            id: 'rule-1',
            keyword: 'halo',
            matchType: 'contains',
            replyText: 'Halo juga dari GoWa Studio!',
            enabled: true,
          },
        ],
      });
      const msgHook = await daemonMod.processWahaWebhookForAutomation('message', 'default', {
        id: 'incoming-1',
        from: '6281111222233@c.us',
        fromMe: false,
        body: 'halo admin',
      });
      assert.ok(msgHook.handledActions.some((a) => a.includes('autoreply_sent')));
      assert.ok(wahaCalls.some((c) => c.endpoint === '/api/sendText'));

      daemonMod.saveCallRejectConfig({
        enabled: true,
        session: 'default',
        autoReplyText: 'Tidak menerima panggilan telepon.',
        whitelistPhones: ['6289999999999'],
      });
      const callHook = await daemonMod.processWahaWebhookForAutomation('call.received', 'default', {
        id: 'call-99',
        from: '6285555666677@c.us',
        isVideo: false,
      });
      assert.ok(callHook.handledActions.includes('call_rejected'));
      assert.ok(wahaCalls.some((c) => c.endpoint === '/api/default/calls/reject'));

      daemonMod.upsertScheduledPost({
        session: 'default',
        targetKind: 'status',
        text: 'Scheduled GoWa Status',
        scheduledAt: Date.now() - 1000,
        status: 'scheduled',
      });
      await daemonMod.tickAutomationDaemon();
      assert.ok(wahaCalls.some((c) => c.endpoint === '/api/default/status/text'));
      daemonMod.setDaemonWahaCallerForTests(null);
    });

    // =========================================================================
    // 4. DESKTOP ROUTES, SECURITY HARDENING, HMAC & 1-CLICK PAIRING
    // =========================================================================
    console.log('[4/8] Desktop Routes, Security Hardening, HMAC, 1-Click Pairing & Extension ZIP');

    await checkAsync('Tauri CORS origins succeed while localhost.evil.com bypass attempts get 403', async () => {
      const tauriWin = await originalFetch(`${baseUrl}/api/desktop/engine/config`, {
        headers: { Origin: 'http://tauri.localhost' },
      });
      assert.equal(tauriWin.status, 200);
      assert.equal(tauriWin.headers.get('access-control-allow-origin'), 'http://tauri.localhost');
      const tauriWinBody = await tauriWin.json();
      assert.ok(tauriWinBody.config.apiKey.startsWith('gw_waha_'));
      assert.ok(tauriWinBody.config.webhookSecret.startsWith('gw_wh_'));

      const tauriLinux = await originalFetch(`${baseUrl}/api/desktop/engine/config`, {
        headers: { Origin: 'tauri://localhost' },
      });
      assert.equal(tauriLinux.status, 200);
      assert.equal(tauriLinux.headers.get('access-control-allow-origin'), 'tauri://localhost');

      for (const evilOrigin of [
        'http://localhost.evil.com',
        'http://127.0.0.1.evil.com',
        'http://tauri.localhost.evil.com',
        'https://evil.example',
      ]) {
        const evilRes = await originalFetch(`${baseUrl}/api/desktop/engine/config`, {
          headers: { Origin: evilOrigin },
        });
        assert.equal(evilRes.status, 403, `Expected 403 for spoofed origin ${evilOrigin}`);
      }
    });

    await checkAsync('Unpaired chrome-extension hides webhookSecret and cannot self-approve, read logs, extract, or control engine', async () => {
      const extOrigin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

      // Unpaired extension can read apiKey for local auto-sync, but webhookSecret MUST be hidden
      const extCfgRes = await originalFetch(`${baseUrl}/api/desktop/engine/config`, {
        headers: { Origin: extOrigin },
      });
      assert.equal(extCfgRes.status, 200);
      const extCfg = await extCfgRes.json();
      assert.ok(extCfg.config.apiKey.startsWith('gw_waha_'));
      assert.equal(extCfg.config.webhookSecret, '', 'Unpaired chrome-extension must not receive webhookSecret');

      // Extension creates a pairing request, then tries to self-approve -> MUST be 403
      const reqRes = await (
        await originalFetch(`${baseUrl}/api/desktop/pair/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: extOrigin },
          body: JSON.stringify({ deviceName: 'Rogue Extension' }),
        })
      ).json();
      assert.equal(reqRes.ok, true);

      const selfApprove = await originalFetch(`${baseUrl}/api/desktop/pair/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: extOrigin },
        body: JSON.stringify({ requestId: reqRes.requestId }),
      });
      assert.equal(selfApprove.status, 403, 'chrome-extension origin must not be able to self-approve pairing');

      const extPending = await originalFetch(`${baseUrl}/api/desktop/pair/pending`, {
        headers: { Origin: extOrigin },
      });
      assert.equal(extPending.status, 403);

      const extDevices = await originalFetch(`${baseUrl}/api/desktop/pair/devices`, {
        headers: { Origin: extOrigin },
      });
      assert.equal(extDevices.status, 403);

      const extReject = await originalFetch(`${baseUrl}/api/desktop/pair/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: extOrigin },
        body: JSON.stringify({ requestId: reqRes.requestId }),
      });
      assert.equal(extReject.status, 403);

      const extLogs = await originalFetch(`${baseUrl}/api/desktop/engine/logs`, {
        headers: { Origin: extOrigin },
      });
      assert.equal(extLogs.status, 403);

      const extStart = await originalFetch(`${baseUrl}/api/desktop/engine/start`, {
        method: 'POST',
        headers: { Origin: extOrigin },
      });
      assert.equal(extStart.status, 403);

      const extExtract = await originalFetch(`${baseUrl}/api/desktop/extension/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: extOrigin },
        body: JSON.stringify({ targetDir: extractedExtDir }),
      });
      assert.equal(extExtract.status, 403);

      // Clean up pending request from Desktop local origin
      const localReject = await originalFetch(`${baseUrl}/api/desktop/pair/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: reqRes.requestId }),
      });
      assert.equal(localReject.status, 200);
    });

    await checkAsync('1-Click pairing lifecycle issues single-pickup gwp_* token, verifies bearer header, and blocks *PathOverride from paired extension', async () => {
      const extOrigin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
      const statusRes = await (await originalFetch(`${baseUrl}/api/desktop/status`)).json();
      assert.equal(statusRes.ok, true);
      assert.ok(statusRes.engine);
      assert.ok(statusRes.daemon);

      const pairReq = await (
        await originalFetch(`${baseUrl}/api/desktop/pair/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: extOrigin },
          body: JSON.stringify({ deviceName: 'GoWa Test Chrome Extension' }),
        })
      ).json();
      assert.equal(pairReq.ok, true);
      assert.match(pairReq.code, /^\d{6}$/);

      const pendingRes = await (await originalFetch(`${baseUrl}/api/desktop/pair/pending`)).json();
      assert.ok(pendingRes.pending.some((p) => p.requestId === pairReq.requestId));

      const approveRes = await (
        await originalFetch(`${baseUrl}/api/desktop/pair/approve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requestId: pairReq.requestId }),
        })
      ).json();
      assert.equal(approveRes.ok, true);

      const poll1 = await (await originalFetch(`${baseUrl}/api/desktop/pair/poll/${pairReq.requestId}`)).json();
      assert.equal(poll1.status, 'approved');
      assert.ok(poll1.credentials.pairToken.startsWith('gwp_'));
      assert.equal(poll1.credentials.engine, 'GOWS');

      // Single-pickup check: second poll must not re-issue token
      const poll2 = await (await originalFetch(`${baseUrl}/api/desktop/pair/poll/${pairReq.requestId}`)).json();
      assert.equal(poll2.status, 'expired');

      const verifyGood = await originalFetch(`${baseUrl}/api/desktop/pair/verify`, {
        headers: { 'X-Pair-Token': poll1.credentials.pairToken },
      });
      assert.equal(verifyGood.status, 200);

      const verifyBad = await originalFetch(`${baseUrl}/api/desktop/pair/verify`, {
        headers: { 'X-Pair-Token': 'gwp_invalid_token' },
      });
      assert.equal(verifyBad.status, 401);

      // Paired extension can read full config & logs, but still cannot modify *PathOverride
      const pairedCfgRes = await originalFetch(`${baseUrl}/api/desktop/engine/config`, {
        headers: { Origin: extOrigin, 'X-Pair-Token': poll1.credentials.pairToken },
      });
      assert.equal(pairedCfgRes.status, 200);
      const pairedCfg = await pairedCfgRes.json();
      assert.ok(pairedCfg.config.webhookSecret.startsWith('gw_wh_'));

      const overrideAttempt = await originalFetch(`${baseUrl}/api/desktop/engine/config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: extOrigin,
          'X-Pair-Token': poll1.credentials.pairToken,
        },
        body: JSON.stringify({ gowsPathOverride: '/tmp/evil-bin' }),
      });
      assert.equal(overrideAttempt.status, 403, 'Paired extension must not be allowed to modify *PathOverride');
    });

    await checkAsync('Desktop mode /api/waha/webhook dynamically enforces desktop-engine-config HMAC secret', async () => {
      const cryptoMod = await import('node:crypto');
      const prevDesktop = process.env.GOWA_STUDIO_DESKTOP;
      const prevEnvSecret = process.env.WAHA_WEBHOOK_SECRET;
      try {
        process.env.GOWA_STUDIO_DESKTOP = '1';
        delete process.env.WAHA_WEBHOOK_SECRET;
        const cfg = engineMod.loadDesktopEngineConfig();
        const payloadStr = JSON.stringify({ event: 'session.status', session: 'default', payload: { status: 'WORKING' } });

        const missingSig = await originalFetch(`${baseUrl}/api/waha/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payloadStr,
        });
        assert.equal(missingSig.status, 401, 'Webhook without HMAC signature must be rejected in Desktop mode');

        const badSig = await originalFetch(`${baseUrl}/api/waha/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Webhook-Hmac': 'deadbeef' },
          body: payloadStr,
        });
        assert.equal(badSig.status, 401);

        const validHmac = cryptoMod.createHmac('sha512', cfg.webhookSecret).update(Buffer.from(payloadStr, 'utf-8')).digest('hex');
        const goodSig = await originalFetch(`${baseUrl}/api/waha/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Webhook-Hmac': validHmac,
            'X-Webhook-Hmac-Algorithm': 'sha512',
          },
          body: payloadStr,
        });
        assert.equal(goodSig.status, 200);
        const goodBody = await goodSig.json();
        assert.equal(goodBody.received, true);
      } finally {
        if (prevDesktop === undefined) delete process.env.GOWA_STUDIO_DESKTOP;
        else process.env.GOWA_STUDIO_DESKTOP = prevDesktop;
        if (prevEnvSecret === undefined) delete process.env.WAHA_WEBHOOK_SECRET;
        else process.env.WAHA_WEBHOOK_SECRET = prevEnvSecret;
      }
    });

    await checkAsync('/api/waha-proxy allows host.docker.internal on custom wahaPort and tags HTML 502 with errorKind html_response', async () => {
      const httpMod = await import('node:http');
      const prevCfg = engineMod.loadDesktopEngineConfig();
      const mockHtmlServer = httpMod.createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<html><body>Not WAHA JSON</body></html>');
      });
      await new Promise((resolve) => mockHtmlServer.listen(0, '127.0.0.1', resolve));
      const mockPort = mockHtmlServer.address().port;

      try {
        engineMod.saveDesktopEngineConfig({ wahaPort: mockPort });
        const dockerCustom = await validateProxyTargetUrl(
          new URL(`http://host.docker.internal:${mockPort}/api/sessions`)
        );
        assert.equal(dockerCustom.ok, true, 'host.docker.internal should allow configured custom wahaPort');

        const proxyRes = await originalFetch(`${baseUrl}/api/waha-proxy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetUrl: `http://127.0.0.1:${mockPort}/api/sessions`,
            method: 'GET',
          }),
        });
        assert.equal(proxyRes.status, 502);
        const proxyJson = await proxyRes.json();
        assert.equal(proxyJson.errorKind, 'html_response');
      } finally {
        engineMod.saveDesktopEngineConfig({ wahaPort: prevCfg.wahaPort });
        await new Promise((resolve) => mockHtmlServer.close(resolve));
      }
    });

    await checkAsync('POST /api/desktop/extension/extract unpacks valid GoWa Studio MV3 extension ZIP', async () => {
      const assets = engineMod.detectBundledAssets();
      if (assets.extensionZip && fs.existsSync(assets.extensionZip)) {
        const res = await originalFetch(`${baseUrl}/api/desktop/extension/extract`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetDir: extractedExtDir }),
        });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.ok, true);
        assert.ok(body.fileCount > 0);
        const expectedManifestVersion = JSON.parse(
          fs.readFileSync(path.join(ROOT_DIR, 'public/manifest.json'), 'utf-8')
        ).version;
        assert.equal(body.manifestVersion, expectedManifestVersion);
        assert.ok(fs.existsSync(path.join(extractedExtDir, 'manifest.json')));
      }
    });

    // =========================================================================
    // 5. CLIENT WAHA GOWS API, BACKGROUND RUNNER & AUTH FALLBACK
    // =========================================================================
    console.log('[5/8] Client WAHA GOWS Utilities & Auth Fallback');

    await checkAsync('wahaClient GOWS endpoints dispatch expected payloads and auth.ts falls back cleanly', async () => {
      const fetchCalls = [];
      globalThis.fetch = async (url, init = {}) => {
        fetchCalls.push({ url: String(url), method: init.method || 'GET', body: init.body });
        return new Response(JSON.stringify({ ok: true, id: 'msg-123', lids: [], requests: [], labels: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const wahaClient = await import('../src/utils/wahaClient.ts');
      const bgRunner = await import('../src/utils/wahaBackgroundRunner.ts');
      const authMod = await import('../src/utils/auth.ts');

      const testCfg = { baseUrl: 'http://127.0.0.1:3000', session: 'default', apiKey: 'test-key', useProxy: false };

      const sendRes = await wahaClient.sendWahaMessage({ target: '081234567890', text: 'Test GoWa' }, testCfg);
      assert.equal(sendRes.success, true);

      const evRes = await wahaClient.sendWahaEventMessage(
        { to: '6281234567890', event: { name: 'Meeting', startTime: Math.floor(Date.now() / 1000) } },
        testCfg
      );
      assert.equal(evRes.success, true);

      const listRes = await wahaClient.sendWahaListMessage(
        {
          to: '6281234567890',
          message: { title: 'Menu', button: 'Pilih', sections: [{ title: 'Utama', rows: [{ title: 'Opsi 1' }] }] },
        },
        testCfg
      );
      assert.equal(listRes.success, true);

      await wahaClient.sendWahaStatusText({ session: 'default', text: 'Hello Status' }, testCfg);
      await wahaClient.createWahaChannel('default', { name: 'Info Channel' }, testCfg);
      await wahaClient.listWahaLids('default', 20, 0, testCfg);
      await wahaClient.rejectWahaCall('default', { from: '6281234567890@c.us', id: 'c1' }, testCfg);
      await wahaClient.listWahaGroupJoinRequests('default', '120363000000@g.us', testCfg);
      await wahaClient.setWahaGroupMemberTag('default', '120363000000@g.us', '628123@c.us', 'VIP', testCfg);
      await wahaClient.createWahaLabel('default', { name: 'Lead' }, testCfg);

      assert.ok(fetchCalls.some((c) => c.url.endsWith('/api/sendText')));
      assert.ok(fetchCalls.some((c) => c.url.endsWith('/api/default/events')));
      assert.ok(fetchCalls.some((c) => c.url.endsWith('/api/sendList')));
      assert.ok(fetchCalls.some((c) => c.url.endsWith('/api/default/status/text')));
      assert.ok(fetchCalls.some((c) => c.url.endsWith('/api/default/channels')));
      assert.ok(fetchCalls.some((c) => c.url.includes('/api/default/lids')));
      assert.ok(fetchCalls.some((c) => c.url.endsWith('/api/default/calls/reject')));
      assert.ok(fetchCalls.some((c) => c.url.endsWith('/join-requests')));
      assert.ok(fetchCalls.some((c) => c.url.endsWith('/v2/tags')));
      assert.ok(fetchCalls.some((c) => c.url.endsWith('/api/default/labels')));

      const autoCycle = await bgRunner.runWahaAutoReplyCycle();
      assert.equal(autoCycle.skipped, true);
      const schedRun = await bgRunner.runDueWahaScheduledJobs();
      assert.equal(schedRun.executedJobs, 0);

      assert.equal(authMod.isFirebaseConfigured(), false);
      let authResolved = null;
      const unsub = authMod.initAuth((st) => {
        authResolved = st;
      });
      assert.deepEqual(authResolved, { user: null, isAuthenticated: false, accessToken: null });
      unsub();
    });

    await checkAsync('pinStorage stores salted sha256 digests, auto-migrates legacy plaintext, and enforces lockout', async () => {
      localMemStorage.removeItem('catatan_app_pin_v1');
      sessionMemStorage.clear();

      const pinMod = await import('../src/utils/pinStorage.ts');
      const digestPattern = /^sha256\$[0-9a-f]{32}\$[0-9a-f]{64}$/;

      // Default PIN works before any custom PIN is saved
      assert.equal(pinMod.isUsingDefaultPin(), true);
      assert.equal(pinMod.verifyPin('123456'), true);
      assert.equal(pinMod.verifyPin('654321'), false);

      // Saving a new PIN stores salted sha256 digest and NEVER plaintext
      assert.equal(pinMod.saveStoredPin('654321'), true);
      const savedDigest = localMemStorage.getItem(pinMod.STORAGE_PIN_KEY);
      assert.ok(typeof savedDigest === 'string' && digestPattern.test(savedDigest), 'PIN must be stored as sha256$<32-hex>$<64-hex>');
      assert.equal(savedDigest.includes('654321'), false, 'Stored PIN digest must never contain plaintext PIN');
      assert.equal(pinMod.verifyPin('654321'), true);
      assert.equal(pinMod.verifyPin('123456'), false);
      assert.equal(pinMod.isUsingDefaultPin(), false);

      // Re-saving generates a fresh random salt
      assert.equal(pinMod.saveStoredPin('654321'), true);
      const reSavedDigest = localMemStorage.getItem(pinMod.STORAGE_PIN_KEY);
      assert.ok(typeof reSavedDigest === 'string' && digestPattern.test(reSavedDigest));
      assert.notEqual(reSavedDigest, savedDigest, 'Each PIN save should use a fresh random salt');
      assert.equal(pinMod.verifyPin('654321'), true);

      // Legacy plaintext PIN in localStorage transparently migrates to sha256 digest on verification
      localMemStorage.setItem(pinMod.STORAGE_PIN_KEY, '246810');
      assert.equal(pinMod.verifyPin('246810'), true);
      const migratedDigest = localMemStorage.getItem(pinMod.STORAGE_PIN_KEY);
      assert.ok(typeof migratedDigest === 'string' && digestPattern.test(migratedDigest), 'Legacy plaintext PIN must auto-migrate to sha256 digest');
      assert.notEqual(migratedDigest, '246810');
      assert.equal(pinMod.verifyPin('246810'), true);
      assert.equal(pinMod.verifyPin('123456'), false);

      // Legacy plaintext PIN in chrome.storage.local transparently migrates on sync
      const prevChrome = globalThis.chrome;
      const extStore = { [pinMod.STORAGE_PIN_KEY]: '135791' };
      try {
        globalThis.chrome = {
          storage: {
            local: {
              get(_keys, cb) {
                cb({ ...extStore });
              },
              set(obj) {
                Object.assign(extStore, obj);
              },
              remove(keys) {
                for (const k of keys) delete extStore[k];
              },
            },
          },
        };
        const syncedDigest = await pinMod.syncPinFromExtensionStorage();
        assert.ok(typeof syncedDigest === 'string' && digestPattern.test(syncedDigest), 'Extension plaintext PIN must migrate to sha256 digest');
        assert.ok(digestPattern.test(extStore[pinMod.STORAGE_PIN_KEY]), 'chrome.storage.local plaintext key must be overwritten with digest');
        assert.equal(localMemStorage.getItem(pinMod.STORAGE_PIN_KEY), syncedDigest);
        assert.equal(pinMod.verifyPin('135791'), true);
        assert.equal(pinMod.verifyPin('246810'), false);
      } finally {
        if (prevChrome === undefined) {
          delete globalThis.chrome;
        } else {
          globalThis.chrome = prevChrome;
        }
      }

      // 5 consecutive failed attempts trigger session lockout via verifyPinWithLockout
      pinMod.resetPinLockout();
      for (let attempt = 1; attempt < pinMod.PIN_MAX_FAILED_ATTEMPTS; attempt += 1) {
        const res = pinMod.verifyPinWithLockout('000000');
        assert.equal(res.valid, false);
        assert.equal(res.lockout.locked, false);
        assert.equal(res.lockout.failedAttempts, attempt);
      }
      const fifth = pinMod.verifyPinWithLockout('000000');
      assert.equal(fifth.valid, false);
      assert.equal(fifth.lockout.locked, true);
      assert.equal(fifth.lockout.failedAttempts, pinMod.PIN_MAX_FAILED_ATTEMPTS);
      assert.ok(fifth.lockout.remainingMs > 0);

      // Even the correct PIN is rejected while lockout is active
      const duringLockout = pinMod.verifyPinWithLockout('135791');
      assert.equal(duringLockout.valid, false);
      assert.equal(duringLockout.lockout.locked, true);

      // Reset clears lockout and restores hashed default PIN (never plaintext)
      pinMod.resetPinToDefault();
      assert.equal(pinMod.getPinLockoutState().locked, false);
      assert.equal(pinMod.isUsingDefaultPin(), true);
      const resetDigest = localMemStorage.getItem(pinMod.STORAGE_PIN_KEY);
      assert.ok(typeof resetDigest === 'string' && digestPattern.test(resetDigest));
      assert.notEqual(resetDigest, pinMod.DEFAULT_PIN);
    });

    // =========================================================================
    // 6. SLIM CHROME EXTENSION MV3 CHECKS
    // =========================================================================
    console.log('[6/8] Slim Chrome Extension MV3 Verification');

    check('public/manifest.json, public/background.js, and index.html satisfy Option 1 slim MV3 & offline hardening boundary', () => {
      const mfPath = path.join(ROOT_DIR, 'public/manifest.json');
      const mfRaw = fs.readFileSync(mfPath, 'utf-8');
      const mf = JSON.parse(mfRaw);
      assert.equal(mf.manifest_version, 3);
      assert.ok(mf.name.includes('GoWa Studio'));
      assert.equal(mf.content_scripts, undefined, 'Extension must have zero content_scripts');
      assert.equal(mf.permissions.includes('scripting'), false);
      assert.equal(mf.permissions.includes('activeTab'), false);
      assert.equal(mf.permissions.includes('tabs'), false, 'tabs must not be a mandatory permission');
      assert.equal(mf.permissions.includes('clipboardRead'), false, 'clipboardRead must not be a mandatory permission');
      assert.ok(Array.isArray(mf.optional_permissions), 'manifest.json must declare optional_permissions');
      assert.ok(mf.optional_permissions.includes('tabs'), 'optional_permissions must include tabs');
      assert.ok(mf.optional_permissions.includes('clipboardRead'), 'optional_permissions must include clipboardRead');
      const waHost = ['web', 'whatsapp', 'com'].join('.');
      const silHost = ['sil', 'nurulfikri', 'id'].join('.');
      assert.equal(mfRaw.includes(waHost), false);
      assert.equal(mfRaw.includes(silHost), false);

      const indexHtmlPath = path.join(ROOT_DIR, 'index.html');
      const indexHtmlRaw = fs.readFileSync(indexHtmlPath, 'utf-8');
      assert.equal(indexHtmlRaw.includes('fonts.googleapis.com'), false, 'index.html must not request Google Fonts CSS');
      assert.equal(indexHtmlRaw.includes('fonts.gstatic.com'), false, 'index.html must not preconnect to Google Fonts CDN');

      const bgPath = path.join(ROOT_DIR, 'public/background.js');
      execFileSync('node', ['--check', bgPath], { stdio: 'pipe' });
      const bgRaw = fs.readFileSync(bgPath, 'utf-8');
      assert.ok(bgRaw.includes('gowa_pending_wa_action'));
      assert.ok(bgRaw.includes('open-gowa-sidebar'));
    });

    // =========================================================================
    // 7. DESKTOP REBRAND, LGPL BUNDLER, SYSTEMD & OSS GOVERNANCE DOCS
    // =========================================================================
    console.log('[7/8] Desktop Packaging, LGPL FFmpeg, Systemd & Governance Docs');

    check('Tauri config, Rust launcher, engine manager, IS_PROD desktop mode, CSS dark variant, LGPL bundler, Linux installer, and OSS governance files are valid', () => {
      const tauriConf = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src-tauri/tauri.conf.json'), 'utf-8'));
      assert.equal(tauriConf.productName, 'GoWa Studio');
      assert.equal(tauriConf.identifier, 'io.gowastudio.desktop');
      assert.equal(tauriConf.bundle.category, 'Utility');
      assert.ok(tauriConf.bundle.shortDescription && tauriConf.bundle.shortDescription.length > 10);
      assert.ok(tauriConf.bundle.longDescription && tauriConf.bundle.longDescription.length > 20);
      assert.ok(tauriConf.bundle.resources.includes('resources/extension/gowa-studio-chrome-extension.zip'));
      assert.ok(tauriConf.bundle.linux.deb.depends.includes('libvips42t64 | libvips42'));
      assert.equal(tauriConf.bundle.linux.deb.depends.includes('libwebkit2gtk-4.1-0'), false, 'deb.depends must not duplicate Tauri default deps');

      const libRs = fs.readFileSync(path.join(ROOT_DIR, 'src-tauri/src/lib.rs'), 'utf-8');
      assert.ok(libRs.includes('.env("NODE_ENV", "production")'), 'lib.rs must pass NODE_ENV=production to backend');
      assert.ok(libRs.includes('backend.log'), 'lib.rs must redirect backend stdout/stderr to backend.log');
      assert.ok(libRs.includes('"-TERM"'), 'lib.rs kill_backend must send SIGTERM before SIGKILL on Unix');
      assert.ok(libRs.includes('/api/desktop/engine/stop'), 'lib.rs must call engine/stop before Windows taskkill');
      assert.ok(libRs.includes('cwd.join("src-tauri").join("resources").join("waha-bundle")'));
      assert.equal(libRs.includes('app_data_dir.join("waha-sessions")'), false, 'lib.rs must not create decoy waha-sessions dir');

      const serverTs = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf-8');
      assert.ok(
        serverTs.includes("process.env.NODE_ENV === 'production' || process.env.GOWA_STUDIO_DESKTOP === '1'"),
        'server.ts IS_PROD must be true when GOWA_STUDIO_DESKTOP=1'
      );

      const engineMgrTs = fs.readFileSync(path.join(ROOT_DIR, 'server/desktopEngineManager.ts'), 'utf-8');
      assert.ok(engineMgrTs.includes('WAHA_LOCAL_STORE_BASE_DIR: wahaSessionsDir'), 'desktopEngineManager must set WAHA_LOCAL_STORE_BASE_DIR');
      assert.ok(engineMgrTs.includes("WAHA_GOWS_PATH: ''"), 'desktopEngineManager must set WAHA_GOWS_PATH=""');
      assert.ok(engineMgrTs.includes("WAHA_DASHBOARD_ENABLED: 'false'"));
      assert.ok(engineMgrTs.includes("WHATSAPP_SWAGGER_ENABLED: 'true'"));
      assert.ok(engineMgrTs.includes('WHATSAPP_PROXY_SERVER'));
      assert.ok(engineMgrTs.includes('waitForTcpReady(\'127.0.0.1\', config.wahaPort, 30000)'));
      assert.ok(engineMgrTs.includes('startInFlight'));
      assert.ok(engineMgrTs.includes("path.join(root, 'node', 'bin', nodeBinName)"));

      const redacted = engineMod.redactSecrets(
        'WAHA_DASHBOARD_PASSWORD=supersecret WHATSAPP_SWAGGER_PASSWORD=swagpass'
      );
      assert.equal(redacted.includes('supersecret'), false, 'redactSecrets must mask WAHA_DASHBOARD_PASSWORD');
      assert.equal(redacted.includes('swagpass'), false, 'redactSecrets must mask WHATSAPP_SWAGGER_PASSWORD');

      const indexCss = fs.readFileSync(path.join(ROOT_DIR, 'src/index.css'), 'utf-8');
      assert.ok(
        indexCss.includes('@custom-variant dark (&:where(.theme-dark, .theme-dark *));'),
        'index.css must map Tailwind v4 dark: variant to .theme-dark'
      );

      const cargoToml = fs.readFileSync(path.join(ROOT_DIR, 'src-tauri/Cargo.toml'), 'utf-8');
      assert.ok(cargoToml.includes('name = "gowa-studio-desktop"'));
      assert.ok(cargoToml.includes('license = "Apache-2.0"'));

      const bundlerRaw = fs.readFileSync(path.join(ROOT_DIR, 'scripts/bundle-waha-engine.mjs'), 'utf-8');
      assert.ok(bundlerRaw.includes("-lgpl."));
      assert.equal(/-gpl\.(zip|tar\.xz)/.test(bundlerRaw), false, 'Bundler must not reference GPL FFmpeg builds');
      assert.ok(bundlerRaw.includes("wahaRef: '2026.6.1'"));
      assert.ok(/export\s+function\s+extractZip\b/.test(bundlerRaw), 'Bundler must export extractZip');
      assert.ok(/export\s+function\s+removeBrokenSymlinks\b/.test(bundlerRaw), 'Bundler must export removeBrokenSymlinks');
      assert.ok(bundlerRaw.includes("'.bin'"), 'Bundler must skip .bin directories');
      assert.ok(/psmodulepath/i.test(bundlerRaw), 'Bundler must strip PSModulePath for Windows PowerShell 5.1');
      assert.equal(/run\(\s*['"]powershell['"]/.test(bundlerRaw), false, 'Bundler must not use unguarded run("powershell")');

      const linuxScriptPath = path.join(ROOT_DIR, 'scripts/install-linux-headless.sh');
      const bashSyntax = spawnSync('bash', ['-n', linuxScriptPath], { encoding: 'utf-8' });
      assert.equal(bashSyntax.status, 0, bashSyntax.stderr || 'install-linux-headless.sh syntax invalid');
      const linuxScriptRaw = fs.readFileSync(linuxScriptPath, 'utf-8');
      assert.ok(linuxScriptRaw.includes('gowa-studio.service'));
      assert.ok(linuxScriptRaw.includes('GOWA_STUDIO_DESKTOP=1'));
      assert.ok(linuxScriptRaw.includes('/usr/lib/GoWa Studio'), 'install-linux-headless.sh must detect standalone .deb install dir');
      assert.ok(linuxScriptRaw.includes('ExecStart="$node_bin" "$server_entry"'), 'install-linux-headless.sh must quote ExecStart paths');
      assert.ok(linuxScriptRaw.includes('GOWA_STUDIO_WAHA_BUNDLE_DIR'));

      const requiredDocs = [
        'LICENSE',
        'THIRD_PARTY_LICENSES.txt',
        'SECURITY.md',
        'CONTRIBUTING.md',
        'CODE_OF_CONDUCT.md',
        'CHANGELOG.md',
        'PRIVACY.md',
        'README.md',
        'docs/PUBLISH_GUIDE.md',
        '.env.example',
        '.gitignore',
        '.github/PULL_REQUEST_TEMPLATE.md',
        '.github/dependabot.yml',
        '.github/workflows/ci.yml',
        '.github/workflows/build-desktop-release.yml',
        '.github/ISSUE_TEMPLATE/config.yml',
        '.github/ISSUE_TEMPLATE/bug_report.yml',
        '.github/ISSUE_TEMPLATE/feature_request.yml',
      ];
      for (const rel of requiredDocs) {
        const full = path.join(ROOT_DIR, rel);
        assert.ok(fs.existsSync(full), `Missing OSS file: ${rel}`);
        assert.ok(fs.statSync(full).size > 40, `OSS file unexpectedly empty: ${rel}`);
      }
      const licenseText = fs.readFileSync(path.join(ROOT_DIR, 'LICENSE'), 'utf-8');
      assert.ok(licenseText.includes('Apache License'));
      assert.ok(licenseText.includes('Version 2.0, January 2004'));
    });

    await checkAsync('wahaClient fails fast on proxy html_response without retrying 3x and storage probes Tauri runtime', async () => {
      const wahaClient = await import('../src/utils/wahaClient.ts');
      const storageMod = await import('../src/utils/storage.ts');

      let proxyAttempts = 0;
      globalThis.fetch = async () => {
        proxyAttempts += 1;
        return new Response(
          JSON.stringify({
            error: 'Server target WAHA mengembalikan HTML.',
            errorKind: 'html_response',
          }),
          { status: 502, headers: { 'Content-Type': 'application/json' } }
        );
      };

      let caughtErr = null;
      try {
        await wahaClient.getWahaServerVersion(
          { baseUrl: 'http://127.0.0.1:3000', apiKey: '', session: 'default', useProxy: true },
          { useCache: false }
        );
      } catch (err) {
        caughtErr = err;
      }
      assert.ok(caughtErr, 'Expected WahaApiError on proxy html_response');
      assert.equal(caughtErr.kind, 'html_response');
      assert.equal(proxyAttempts, 1, 'html_response from proxy must not be retried 3 times');

      const prevLoc = globalThis.window.location;
      const prevTauri = globalThis.window.__TAURI_INTERNALS__;
      try {
        globalThis.window.location = { protocol: 'http:', hostname: 'tauri.localhost', origin: 'http://tauri.localhost' };
        globalThis.window.__TAURI_INTERNALS__ = {};
        assert.equal(storageMod.shouldProbeNotesBackend(), true, 'Tauri Windows http://tauri.localhost must probe notes backend');
      } finally {
        if (prevLoc === undefined) delete globalThis.window.location;
        else globalThis.window.location = prevLoc;
        if (prevTauri === undefined) delete globalThis.window.__TAURI_INTERNALS__;
        else globalThis.window.__TAURI_INTERNALS__ = prevTauri;
      }
    });

    await checkAsync('bundle-waha-engine copyDirFiltered omits .git, .bin, and dangling symlinks', async () => {
      const { copyDirFiltered, removeBrokenSymlinks } = await import('../scripts/bundle-waha-engine.mjs');
      assert.equal(typeof copyDirFiltered, 'function');
      assert.equal(typeof removeBrokenSymlinks, 'function');

      const testBase = path.join(tempRoot, 'bundler-copy-test');
      const src = path.join(testBase, 'src');
      const dest = path.join(testBase, 'dest');

      fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
      fs.mkdirSync(path.join(src, '.git'), { recursive: true });
      fs.mkdirSync(path.join(src, 'node_modules', 'node-gyp', 'node_modules', '.bin'), { recursive: true });
      fs.mkdirSync(path.join(src, 'node_modules', 'ok-pkg'), { recursive: true });

      fs.writeFileSync(path.join(src, 'dist', 'main.js'), 'console.log("ok");\n');
      fs.writeFileSync(path.join(src, '.git', 'HEAD'), 'ref: refs/heads/main\n');
      fs.writeFileSync(path.join(src, 'node_modules', 'ok-pkg', 'index.js'), 'module.exports = true;\n');
      fs.symlinkSync('../rimraf/bin.js', path.join(src, 'node_modules', 'node-gyp', 'node_modules', '.bin', 'rimraf'));
      fs.symlinkSync('./does-not-exist', path.join(src, 'node_modules', 'broken-link'));

      copyDirFiltered(src, dest);

      assert.ok(fs.existsSync(path.join(dest, 'dist', 'main.js')), 'dist/main.js should be copied');
      assert.ok(fs.existsSync(path.join(dest, 'node_modules', 'ok-pkg', 'index.js')), 'ok-pkg/index.js should be copied');

      for (const rel of [
        '.git',
        path.join('node_modules', 'node-gyp', 'node_modules', '.bin'),
        path.join('node_modules', 'broken-link'),
      ]) {
        assert.throws(
          () => fs.lstatSync(path.join(dest, rel)),
          (err) => err && err.code === 'ENOENT',
          `${rel} must not exist in copied destination`
        );
      }
    });

    // =========================================================================
    // 8. RECURSIVE OPEN-SOURCE PRIVACY & HYGIENE SCAN
    // =========================================================================
    console.log('[8/8] Recursive Open-Source Privacy & Hygiene Scan');

    check('Zero forbidden personal, institutional, secret, or GPL strings exist across source tree', () => {
      const ignoredDirs = new Set([
        'node_modules',
        'dist',
        'chrome-extension',
        'target',
        'gen',
        '.git',
        '.data',
      ]);
      const ignoredFiles = new Set(['package-lock.json', 'Cargo.lock', 'test-gowa-studio-suite.mjs']);
      const binaryExts = new Set(['.png', '.ico', '.icns', '.zip', '.woff2', '.webp', '.jpg', '.jpeg', '.gz']);

      const forbiddenMatchers = [
        { label: 'SIL domain', regex: new RegExp(['sil', 'nurulfikri', 'id'].join('\\.'), 'i') },
        { label: 'Old product slug', regex: new RegExp(['buddy', 'ro'].join('-'), 'i') },
        { label: 'Old product name', regex: new RegExp(['buddy', 'ro'].join(' '), 'i') },
        { label: 'Old env prefix', regex: new RegExp(['BUDDY', 'RO'].join('_')) },
        { label: 'Old full role title', regex: new RegExp(['representative', 'officer'].join(' '), 'i') },
        { label: 'Institution name', regex: new RegExp(['nurul', 'fikri'].join(' '), 'i') },
        { label: 'Institution brand', regex: /bimbel/i },
        { label: 'Private GCP project', regex: new RegExp(['gen', 'lang', 'client', '0636884386'].join('-'), 'i') },
        { label: 'Private Cloud Run number', regex: new RegExp(['580831', '817761'].join('')) },
        { label: 'Google API Key prefix', regex: new RegExp(['AIza', 'Sy'].join('')) },
        { label: 'Default weak pass', regex: new RegExp(['admin', '123'].join(''), 'i') },
        { label: 'Old operator id', regex: new RegExp(['op', '227'].join(''), 'i') },
        { label: 'Old task category', regex: new RegExp(['presensi', '227'].join('_'), 'i') },
        { label: 'Room 227 code', regex: /227[A-Z]\d/ },
        { label: 'Lokasi 227 text', regex: /Lokasi 227|Ruang 227/i },
        { label: 'Private spreadsheet ID', regex: new RegExp(['1wF6Qr1s0VaJWQ2kH', 'ymHaHMdDBx3ZabAzeY87Qk4LlI'].join('_')) },
        { label: 'Firebase applet config', regex: /firebase-applet-config/i },
        { label: 'Removed component SilRapor', regex: /SilRapor/i },
        { label: 'Removed component WaGroupExtractor', regex: /WaGroupExtractor/i },
        { label: 'Removed module SilAttendance', regex: /SilAttendance/i },
        { label: 'Old token prefix br_waha', regex: new RegExp(['br', 'waha'].join('_')) },
        { label: 'Old token prefix br_wh', regex: new RegExp(['br', 'wh'].join('_')) },
        { label: 'GPL FFmpeg binary URL', regex: /-gpl\.(zip|tar\.xz)/i },
      ];

      const violations = [];

      function walk(dir) {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (ignoredDirs.has(entry.name)) continue;
            walk(fullPath);
            continue;
          }
          if (ignoredFiles.has(entry.name)) continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (binaryExts.has(ext)) continue;

          const relPath = path.relative(ROOT_DIR, fullPath);
          // Skip root manifest.json generated artifact if present locally
          if (relPath === 'manifest.json') continue;

          const content = fs.readFileSync(fullPath, 'utf-8');
          const lines = content.split(/\r?\n/);
          for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i];
            for (const rule of forbiddenMatchers) {
              if (rule.regex.test(line)) {
                violations.push(`${relPath}:${i + 1} [${rule.label}] -> ${line.trim().slice(0, 120)}`);
              }
            }
          }
        }
      }

      walk(ROOT_DIR);
      assert.deepEqual(violations, [], `Privacy & Hygiene violations found:\n${violations.join('\n')}`);
    });

    console.log(`\nALL GOWA STUDIO VERIFICATION CHECKS PASSED (${totalPassed} passed, 0 failed)`);
  } finally {
    globalThis.fetch = originalFetch;
    try {
      stopAutomationDaemonFn?.();
    } catch {}
    try {
      flushPendingWritesFn?.();
    } catch {}
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(() => resolve()));
    }
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error('\n[SUITE FAILED]', err);
  process.exit(1);
});
