import crypto from 'crypto';
import express, { Router } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import JSZip from 'jszip';
import {
  atomicRenameSyncWithRetry,
  clearDesktopEngineLogs,
  detectBundledAssets,
  getBackendPort,
  getDesktopDataDir,
  getDesktopEngineLogs,
  getDesktopEngineStatus,
  loadDesktopEngineConfig,
  restartWahaEngine,
  saveDesktopEngineConfig,
  startWahaEngine,
  stopWahaEngine,
} from './desktopEngineManager';
import {
  deleteBroadcastJob,
  deleteScheduledPost,
  getAutoReplyConfig,
  getAutomationDaemonState,
  getCallRejectConfig,
  getCrmTrackerStore,
  listBroadcastJobs,
  listScheduledPosts,
  saveAutoReplyConfig,
  saveBroadcastJobs,
  saveCallRejectConfig,
  startAutomationDaemon,
  stopAutomationDaemon,
  tickAutomationDaemon,
  upsertBroadcastJob,
  upsertScheduledPost,
} from './wahaAutomationDaemon';

export interface PairedDeviceRecord {
  id: string;
  deviceName: string;
  origin: string;
  browserInfo: string;
  tokenHash: string;
  createdAt: string;
  lastSeenAt: string;
}

interface PendingPairingRequest {
  requestId: string;
  code: string;
  deviceName: string;
  origin: string;
  browserInfo: string;
  createdAt: number;
  expiresAt: number;
  status: 'pending' | 'approved' | 'rejected';
  approvedCredentials?: {
    pairToken: string;
    deviceId: string;
    backendUrl: string;
    wahaUrl: string;
    wahaApiKey: string;
    defaultSession: string;
    engine: 'GOWS';
  } | null;
}

const PAIRING_TTL_MS = 5 * 60 * 1000;
const pendingPairingMap = new Map<string, PendingPairingRequest>();

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(String(raw || ''), 'utf-8').digest('hex');
}

function getPairedDevicesPath(): string {
  return path.join(getDesktopDataDir(), 'paired-extensions.json');
}

export function loadPairedDevices(): PairedDeviceRecord[] {
  const p = getPairedDevicesPath();
  if (!fs.existsSync(p)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePairedDevices(devices: PairedDeviceRecord[]): void {
  const dir = getDesktopDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const p = getPairedDevicesPath();
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(devices.slice(0, 50), null, 2), 'utf-8');
  atomicRenameSyncWithRetry(tmp, p);
}

function pruneExpiredPairings(): void {
  const now = Date.now();
  for (const [id, req] of pendingPairingMap.entries()) {
    if (now > req.expiresAt) {
      pendingPairingMap.delete(id);
    }
  }
}

export function verifyPairToken(token: string): PairedDeviceRecord | null {
  const trimmed = String(token || '').trim();
  if (!trimmed) return null;
  const hash = sha256Hex(trimmed);
  const devices = loadPairedDevices();
  const found = devices.find((d) => d.tokenHash === hash);
  if (!found) return null;

  found.lastSeenAt = new Date().toISOString();
  savePairedDevices(devices);
  return found;
}

function isLoopbackAddress(ip: string | undefined): boolean {
  const s = String(ip || '').toLowerCase();
  return (
    s === '127.0.0.1' ||
    s === '::1' ||
    s === '::ffff:127.0.0.1' ||
    s === 'localhost'
  );
}

function isDesktopLocalOriginOrNoOrigin(req: express.Request): boolean {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const proto = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    if (proto === 'tauri:') {
      return true;
    }
    if (proto === 'http:' || proto === 'https:') {
      return host === '127.0.0.1' || host === 'localhost' || host === 'tauri.localhost';
    }
    return false;
  } catch {
    return false;
  }
}

function isChromeExtensionOrigin(req: express.Request): boolean {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol.toLowerCase() === 'chrome-extension:' &&
      /^[a-z0-9]{16,64}$/i.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function isTrustedOriginOrNoOrigin(req: express.Request): boolean {
  return isDesktopLocalOriginOrNoOrigin(req) || isChromeExtensionOrigin(req);
}

function isDesktopLocalRequest(req: express.Request): boolean {
  return (
    isLoopbackAddress(req.ip || req.socket?.remoteAddress) &&
    isDesktopLocalOriginOrNoOrigin(req)
  );
}

function hasValidPairToken(req: express.Request): boolean {
  const pairToken = String(req.headers['x-pair-token'] || '').trim();
  return Boolean(pairToken && verifyPairToken(pairToken));
}

function canReadSensitiveDesktopConfig(req: express.Request): boolean {
  if (hasValidPairToken(req)) {
    return true;
  }
  return isLoopbackAddress(req.ip || req.socket?.remoteAddress) && isTrustedOriginOrNoOrigin(req);
}

function canControlDesktopEngine(req: express.Request): boolean {
  if (hasValidPairToken(req)) {
    return true;
  }
  return isDesktopLocalRequest(req);
}

export function createDesktopAndAutomationRouter(): Router {
  const router = Router();

  // ==========================================
  // 1. DESKTOP HUB & NATIVE ENGINE ROUTES
  // ==========================================

  router.get('/desktop/status', async (_req, res) => {
    try {
      pruneExpiredPairings();
      const engine = await getDesktopEngineStatus();
      const daemon = getAutomationDaemonState();
      const paired = loadPairedDevices();
      const pendingCount = Array.from(pendingPairingMap.values()).filter(
        (p) => p.status === 'pending'
      ).length;

      res.json({
        ok: true,
        desktopMode: process.env.GOWA_STUDIO_DESKTOP === '1',
        engine,
        daemon,
        pairedDevicesCount: paired.length,
        pendingPairingsCount: pendingCount,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Gagal membaca status desktop' });
    }
  });

  router.get('/desktop/engine/config', (req, res) => {
    if (!canReadSensitiveDesktopConfig(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Akses konfigurasi engine hanya diizinkan dari Desktop lokal atau Ekstensi ter-pairing.',
      });
    }
    const cfg = loadDesktopEngineConfig();
    const port = getBackendPort();
    const isUnpairedExt = isChromeExtensionOrigin(req) && !hasValidPairToken(req);
    const exposedConfig = isUnpairedExt ? { ...cfg, webhookSecret: '' } : cfg;
    res.json({
      ok: true,
      config: exposedConfig,
      wahaUrl: `http://127.0.0.1:${cfg.wahaPort}`,
      backendUrl: `http://127.0.0.1:${port}`,
    });
  });

  router.post('/desktop/engine/config', async (req, res) => {
    if (!canControlDesktopEngine(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Perubahan konfigurasi engine hanya diizinkan dari Desktop lokal atau Ekstensi ter-pairing.',
      });
    }

    const body = req.body && typeof req.body === 'object' ? { ...req.body } : {};
    if (!isDesktopLocalRequest(req)) {
      const currentCfg = loadDesktopEngineConfig();
      const overrideKeys = ['enginePathOverride', 'gowsPathOverride', 'ffmpegPathOverride'] as const;
      for (const key of overrideKeys) {
        if (key in body) {
          const incomingVal = typeof body[key] === 'string' ? body[key].trim() : '';
          if (incomingVal !== (currentCfg[key] || '')) {
            return res.status(403).json({
              ok: false,
              error: 'Perubahan override path biner hanya diizinkan dari aplikasi Desktop lokal.',
            });
          }
          delete body[key];
        }
      }
    }

    const updated = saveDesktopEngineConfig(body);
    const status = await getDesktopEngineStatus();
    res.json({
      ok: true,
      config: updated,
      status,
    });
  });

  router.post('/desktop/engine/start', async (req, res) => {
    if (!canControlDesktopEngine(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Kontrol engine WAHA hanya diizinkan dari Desktop lokal atau Ekstensi ter-pairing.',
      });
    }
    const status = await startWahaEngine();
    res.json({ ok: true, status });
  });

  router.post('/desktop/engine/stop', async (req, res) => {
    if (!canControlDesktopEngine(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Kontrol engine WAHA hanya diizinkan dari Desktop lokal atau Ekstensi ter-pairing.',
      });
    }
    const status = await stopWahaEngine();
    res.json({ ok: true, status });
  });

  router.post('/desktop/engine/restart', async (req, res) => {
    if (!canControlDesktopEngine(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Kontrol engine WAHA hanya diizinkan dari Desktop lokal atau Ekstensi ter-pairing.',
      });
    }
    const status = await restartWahaEngine();
    res.json({ ok: true, status });
  });

  router.get('/desktop/engine/logs', (req, res) => {
    if (!canControlDesktopEngine(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Akses log engine hanya diizinkan dari Desktop lokal atau Ekstensi ter-pairing.',
      });
    }
    const limit = Number(req.query.limit) || 150;
    res.json({ ok: true, logs: getDesktopEngineLogs(limit) });
  });

  router.delete('/desktop/engine/logs', (req, res) => {
    if (!canControlDesktopEngine(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Pembersihan log engine hanya diizinkan dari Desktop lokal atau Ekstensi ter-pairing.',
      });
    }
    clearDesktopEngineLogs();
    res.json({ ok: true });
  });

  router.post('/desktop/extension/extract', async (req, res) => {
    if (!isDesktopLocalRequest(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Ekstraksi ekstensi ke disk hanya diizinkan dari aplikasi Desktop lokal.',
      });
    }
    try {
      const assets = detectBundledAssets();
      const zipPath = assets.extensionZip;
      if (!zipPath || !fs.existsSync(zipPath)) {
        return res.status(404).json({
          ok: false,
          error: 'Paket ZIP Ekstensi Chrome belum tersedia. Jalankan npm run build terlebih dahulu.',
        });
      }

      const requestedDir = typeof req.body?.targetDir === 'string' ? req.body.targetDir.trim() : '';
      const defaultDir = path.join(os.homedir(), 'GoWa-Studio-Chrome-Extension');
      const targetDir = path.resolve(requestedDir || defaultDir);

      // Guard against accidental overwrite of critical OS root directories
      const normalized = targetDir.replace(/\\/g, '/');
      if (normalized === '/' || /^[A-Za-z]:\/?$/.test(normalized)) {
        return res.status(400).json({ ok: false, error: 'Folder tujuan tidak valid.' });
      }

      const zipData = fs.readFileSync(zipPath);
      const zip = await JSZip.loadAsync(zipData);

      fs.mkdirSync(targetDir, { recursive: true });
      const resolvedBase = path.resolve(targetDir);
      let fileCount = 0;
      let manifestVersion = '';

      for (const [entryName, zipObj] of Object.entries(zip.files)) {
        const cleaned = entryName.replace(/\\/g, '/');
        if (!cleaned || cleaned.includes('\0')) continue;
        const destPath = path.resolve(resolvedBase, cleaned);

        // Strict Zip-Slip guard
        if (destPath !== resolvedBase && !destPath.startsWith(resolvedBase + path.sep)) {
          return res.status(400).json({
            ok: false,
            error: `Entri ZIP tidak aman terdeteksi: ${entryName}`,
          });
        }

        if (zipObj.dir) {
          fs.mkdirSync(destPath, { recursive: true });
        } else {
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          const content = await zipObj.async('nodebuffer');
          fs.writeFileSync(destPath, content);
          fileCount += 1;
          if (cleaned === 'manifest.json' || cleaned.endsWith('/manifest.json')) {
            try {
              const mf = JSON.parse(content.toString('utf-8'));
              if (mf?.version) manifestVersion = String(mf.version);
            } catch {
              // ignore non-JSON
            }
          }
        }
      }

      res.json({
        ok: true,
        extractedDir: resolvedBase,
        fileCount,
        manifestVersion,
        chromeExtensionsUrl: 'chrome://extensions',
      });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        error: err?.message || 'Gagal mengekstrak Ekstensi Chrome',
      });
    }
  });

  // ==========================================
  // 2. 1-KLIK PAIRING DESKTOP <-> EXTENSION
  // ==========================================

  router.post('/desktop/pair/request', (req, res) => {
    pruneExpiredPairings();
    const requestId = `pair-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const code = String(crypto.randomInt(100000, 999999));
    const now = Date.now();
    const expiresAt = now + PAIRING_TTL_MS;

    const entry: PendingPairingRequest = {
      requestId,
      code,
      deviceName: String(req.body?.deviceName || 'GoWa Studio Chrome Extension').slice(0, 80),
      origin: String(req.body?.origin || req.headers.origin || 'chrome-extension').slice(0, 120),
      browserInfo: String(req.body?.browserInfo || req.headers['user-agent'] || 'Chrome').slice(0, 120),
      createdAt: now,
      expiresAt,
      status: 'pending',
      approvedCredentials: null,
    };

    pendingPairingMap.set(requestId, entry);
    res.json({
      ok: true,
      requestId,
      code,
      expiresAt,
    });
  });

  router.get('/desktop/pair/pending', (req, res) => {
    if (!isDesktopLocalRequest(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Daftar permintaan pairing hanya dapat diakses dari Desktop lokal.',
      });
    }
    pruneExpiredPairings();
    const items = Array.from(pendingPairingMap.values())
      .filter((p) => p.status === 'pending')
      .map((p) => ({
        requestId: p.requestId,
        code: p.code,
        deviceName: p.deviceName,
        origin: p.origin,
        browserInfo: p.browserInfo,
        createdAt: p.createdAt,
        expiresAt: p.expiresAt,
      }));
    res.json({ ok: true, pending: items });
  });

  router.post('/desktop/pair/approve', (req, res) => {
    if (!isDesktopLocalRequest(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Persetujuan pairing hanya diizinkan dari aplikasi Desktop lokal.',
      });
    }
    pruneExpiredPairings();
    const requestId = String(req.body?.requestId || '').trim();
    const entry = pendingPairingMap.get(requestId);
    if (!entry) {
      return res.status(404).json({ ok: false, error: 'Permintaan pairing tidak ditemukan atau kedaluwarsa.' });
    }
    if (entry.status !== 'pending') {
      return res.status(400).json({ ok: false, error: `Permintaan pairing sudah berstatus ${entry.status}.` });
    }

    const rawToken = `gwp_${crypto.randomBytes(24).toString('hex')}`;
    const deviceId = `dev-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const devices = loadPairedDevices();
    devices.unshift({
      id: deviceId,
      deviceName: entry.deviceName,
      origin: entry.origin,
      browserInfo: entry.browserInfo,
      tokenHash: sha256Hex(rawToken),
      createdAt: nowIso,
      lastSeenAt: nowIso,
    });
    savePairedDevices(devices);

    const cfg = loadDesktopEngineConfig();
    const backendPort = getBackendPort();
    entry.status = 'approved';
    entry.approvedCredentials = {
      pairToken: rawToken,
      deviceId,
      backendUrl: `http://127.0.0.1:${backendPort}`,
      wahaUrl: `http://127.0.0.1:${cfg.wahaPort}`,
      wahaApiKey: cfg.apiKey,
      defaultSession: 'default',
      engine: 'GOWS',
    };

    res.json({
      ok: true,
      requestId,
      deviceId,
      deviceName: entry.deviceName,
    });
  });

  router.post('/desktop/pair/reject', (req, res) => {
    if (!isDesktopLocalRequest(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Penolakan pairing hanya diizinkan dari aplikasi Desktop lokal.',
      });
    }
    pruneExpiredPairings();
    const requestId = String(req.body?.requestId || '').trim();
    const entry = pendingPairingMap.get(requestId);
    if (!entry) {
      return res.status(404).json({ ok: false, error: 'Permintaan pairing tidak ditemukan.' });
    }
    entry.status = 'rejected';
    entry.approvedCredentials = null;
    res.json({ ok: true, requestId });
  });

  router.get('/desktop/pair/poll/:requestId', (req, res) => {
    pruneExpiredPairings();
    const entry = pendingPairingMap.get(req.params.requestId);
    if (!entry) {
      return res.json({ ok: true, status: 'expired' });
    }
    if (entry.status === 'pending') {
      return res.json({ ok: true, status: 'pending', expiresAt: entry.expiresAt });
    }
    if (entry.status === 'rejected') {
      pendingPairingMap.delete(entry.requestId);
      return res.json({ ok: true, status: 'rejected' });
    }

    const creds = entry.approvedCredentials;
    // Clear credentials from pending map after pickup so token is never re-issued
    pendingPairingMap.delete(entry.requestId);
    return res.json({
      ok: true,
      status: 'approved',
      credentials: creds,
    });
  });

  router.get('/desktop/pair/devices', (req, res) => {
    if (!isDesktopLocalRequest(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Daftar perangkat ter-pairing hanya dapat diakses dari Desktop lokal.',
      });
    }
    const devices = loadPairedDevices().map((d) => ({
      id: d.id,
      deviceName: d.deviceName,
      origin: d.origin,
      browserInfo: d.browserInfo,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
    }));
    res.json({ ok: true, devices });
  });

  router.delete('/desktop/pair/devices/:id', (req, res) => {
    if (!isDesktopLocalRequest(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Pencabutan perangkat hanya diizinkan dari aplikasi Desktop lokal.',
      });
    }
    const devices = loadPairedDevices();
    const next = devices.filter((d) => d.id !== req.params.id);
    if (next.length === devices.length) {
      return res.status(404).json({ ok: false, error: 'Perangkat tidak ditemukan.' });
    }
    savePairedDevices(next);
    res.json({ ok: true });
  });

  router.get('/desktop/pair/verify', (req, res) => {
    const token = String(req.headers['x-pair-token'] || '');
    const device = verifyPairToken(token);
    if (!device) {
      return res.status(401).json({ ok: false, error: 'Token pairing tidak valid atau telah dicabut.' });
    }
    res.json({
      ok: true,
      device: {
        id: device.id,
        deviceName: device.deviceName,
        createdAt: device.createdAt,
        lastSeenAt: device.lastSeenAt,
      },
    });
  });

  // ==========================================
  // 3. 24/7 SERVER-SIDE AUTOMATION ROUTES
  // ==========================================

  router.get('/automation/status', (_req, res) => {
    res.json({ ok: true, state: getAutomationDaemonState() });
  });

  router.post('/automation/daemon/start', (_req, res) => {
    startAutomationDaemon();
    res.json({ ok: true, state: getAutomationDaemonState() });
  });

  router.post('/automation/daemon/stop', (_req, res) => {
    stopAutomationDaemon();
    res.json({ ok: true, state: getAutomationDaemonState() });
  });

  router.post('/automation/daemon/tick', async (_req, res) => {
    const result = await tickAutomationDaemon();
    res.json({ ok: true, ...result, state: getAutomationDaemonState() });
  });

  router.get('/automation/broadcasts', (_req, res) => {
    res.json({ ok: true, broadcasts: listBroadcastJobs() });
  });

  router.post('/automation/broadcasts', (req, res) => {
    const body = req.body || {};
    if (!Array.isArray(body.recipients) || body.recipients.length === 0) {
      return res.status(400).json({ ok: false, error: 'Daftar penerima (recipients) wajib diisi.' });
    }
    const job = upsertBroadcastJob({
      ...body,
      title: String(body.title || 'Broadcast Desktop 24/7'),
      recipients: body.recipients,
    });
    res.json({ ok: true, broadcast: job });
  });

  router.patch('/automation/broadcasts/:id', (req, res) => {
    const jobs = listBroadcastJobs();
    const target = jobs.find((j) => j.id === req.params.id);
    if (!target) {
      return res.status(404).json({ ok: false, error: 'Kampanye broadcast tidak ditemukan.' });
    }
    const action = req.body?.action;
    if (action === 'pause') {
      target.status = 'paused';
    } else if (action === 'resume') {
      target.status = 'scheduled';
      target.scheduledAt = Math.min(target.scheduledAt, Date.now());
      target.timelockReason = undefined;
    } else if (action === 'cancel') {
      target.status = 'cancelled';
    } else if (req.body?.status) {
      target.status = req.body.status;
    }
    target.updatedAt = Date.now();
    saveBroadcastJobs(jobs);
    res.json({ ok: true, broadcast: target });
  });

  router.delete('/automation/broadcasts/:id', (req, res) => {
    const deleted = deleteBroadcastJob(req.params.id);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Kampanye broadcast tidak ditemukan.' });
    }
    res.json({ ok: true });
  });

  router.get('/automation/autoreply', (_req, res) => {
    const config = getAutoReplyConfig();
    const tracker = getCrmTrackerStore();
    res.json({ ok: true, config, logs: tracker.autoReplyLogs });
  });

  router.put('/automation/autoreply', (req, res) => {
    const updated = saveAutoReplyConfig(req.body || {});
    res.json({ ok: true, config: updated });
  });

  router.get('/automation/call-reject', (_req, res) => {
    const config = getCallRejectConfig();
    const tracker = getCrmTrackerStore();
    res.json({ ok: true, config, logs: tracker.callLogs });
  });

  router.put('/automation/call-reject', (req, res) => {
    const updated = saveCallRejectConfig(req.body || {});
    res.json({ ok: true, config: updated });
  });

  router.get('/automation/scheduled-posts', (_req, res) => {
    res.json({ ok: true, posts: listScheduledPosts() });
  });

  router.post('/automation/scheduled-posts', (req, res) => {
    const body = req.body || {};
    if (!body.session && !body.text && !body.mediaUrl) {
      return res.status(400).json({ ok: false, error: 'Konten post atau sesi WAHA wajib diisi.' });
    }
    const post = upsertScheduledPost(body);
    res.json({ ok: true, post });
  });

  router.delete('/automation/scheduled-posts/:id', (req, res) => {
    const deleted = deleteScheduledPost(req.params.id);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Jadwal Status/Channel tidak ditemukan.' });
    }
    res.json({ ok: true });
  });

  router.get('/automation/tracker', (_req, res) => {
    res.json({ ok: true, tracker: getCrmTrackerStore() });
  });

  return router;
}
