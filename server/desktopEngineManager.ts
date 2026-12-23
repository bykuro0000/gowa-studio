import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';

export type WahaEngineRuntimeState =
  | 'unbundled'
  | 'stopped'
  | 'starting'
  | 'running'
  | 'external'
  | 'error';

export interface DesktopEngineConfig {
  wahaPort: number;
  gowsPort: number;
  apiKey: string;
  webhookSecret: string;
  autoStartEngine: boolean;
  autoStartDaemon: boolean;
  historySyncFullDays: number;
  requireFullSync: boolean;
  defaultEngine: 'GOWS';
  upstreamProxyUrl: string;
  timezone: string;
  enginePathOverride: string;
  gowsPathOverride: string;
  ffmpegPathOverride: string;
}

export interface DesktopEngineLogEntry {
  id: string;
  timestamp: string;
  source: 'manager' | 'gows' | 'waha';
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface BundledAssetsDetection {
  bundleDir: string | null;
  gowsBinary: string | null;
  wahaEntry: string | null;
  nodeBinary: string | null;
  ffmpegBinary: string | null;
  extensionZip: string | null;
  canStartBundled: boolean;
}

export interface DesktopEngineStatus {
  state: WahaEngineRuntimeState;
  platform: NodeJS.Platform;
  arch: string;
  transportMode: 'tcp' | 'unix';
  gowsEndpoint: string;
  wahaUrl: string;
  wahaPort: number;
  gowsPort: number;
  backendPort: number;
  startedAt: number | null;
  uptimeSeconds: number;
  gowsPid: number | null;
  wahaPid: number | null;
  restartCount: number;
  lastError: string | null;
  externalDetected: boolean;
  externalReachableUrl: string | null;
  assets: BundledAssetsDetection;
  hasApiKey: boolean;
  apiKeyPreview: string;
  webhookUrl: string;
  system: {
    hostname: string;
    totalMemoryMb: number;
    freeMemoryMb: number;
    cpus: number;
    nodeVersion: string;
    dataDir: string;
  };
}

const MAX_LOG_LINES = 500;
const HEALTH_PROBE_TIMEOUT_MS = 1500;

let configuredDataDir =
  process.env.GOWA_STUDIO_DATA_DIR ||
  process.env.DATA_DIR ||
  path.join(process.cwd(), '.data');
let configuredBackendPort = Number(process.env.PORT) || 3030;
let cachedWahaPort = Number(process.env.WAHA_PORT) || 3000;

let gowsChild: ChildProcess | null = null;
let wahaChild: ChildProcess | null = null;
let engineState: WahaEngineRuntimeState = 'stopped';
let engineStartedAt: number | null = null;
let restartCount = 0;
let lastEngineError: string | null = null;
let logBuffer: DesktopEngineLogEntry[] = [];
let stoppingRequested = false;
let startInFlight: Promise<DesktopEngineStatus> | null = null;

const SYNC_WAIT_BUF = (() => {
  try {
    return new Int32Array(new SharedArrayBuffer(4));
  } catch {
    return null;
  }
})();

export function atomicRenameSyncWithRetry(src: string, dest: string, retries = 4): void {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      fs.renameSync(src, dest);
      return;
    } catch (err: any) {
      const code = err?.code;
      if ((code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') && attempt < retries) {
        const delayMs = 40 * (attempt + 1);
        if (SYNC_WAIT_BUF) {
          try {
            Atomics.wait(SYNC_WAIT_BUF, 0, 0, delayMs);
          } catch {
            // fallback busy wait if Atomics.wait disallowed
            const until = Date.now() + delayMs;
            while (Date.now() < until) {
              // spin briefly
            }
          }
        }
        continue;
      }
      if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
        fs.copyFileSync(src, dest);
        try {
          fs.unlinkSync(src);
        } catch {
          // ignore temp cleanup failure
        }
        return;
      }
      throw err;
    }
  }
}

export function getCachedConfiguredWahaPort(): number {
  return cachedWahaPort;
}

export function configureDesktopEngine(opts: {
  dataDir?: string;
  backendPort?: number;
}): void {
  if (opts.dataDir) {
    configuredDataDir = opts.dataDir;
  }
  if (typeof opts.backendPort === 'number' && Number.isFinite(opts.backendPort) && opts.backendPort > 0) {
    configuredBackendPort = opts.backendPort;
  }
}

export function getDesktopDataDir(): string {
  return configuredDataDir;
}

export function getBackendPort(): number {
  return configuredBackendPort;
}

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function redactSecrets(text: string, config?: DesktopEngineConfig): string {
  let out = String(text || '');
  if (config?.apiKey && config.apiKey.length >= 6) {
    out = out.split(config.apiKey).join('***REDACTED_KEY***');
  }
  if (config?.webhookSecret && config.webhookSecret.length >= 6) {
    out = out.split(config.webhookSecret).join('***REDACTED_SECRET***');
  }
  // Redact auto-generated WAHA Dashboard / Swagger credentials and keys in engine stdout/stderr
  out = out.replace(
    /\b((?:WAHA_DASHBOARD|WHATSAPP_SWAGGER|WAHA_SWAGGER)_(?:PASSWORD|USERNAME)|WAHA_API_KEY|WHATSAPP_HOOK_HMAC_KEY)(\s*[:=]\s*['"]?)([^\s"',;]+)/gi,
    '$1$2***REDACTED***'
  );
  out = out.replace(
    /\b(Dashboard|Swagger)(\s+(?:password|username)\s*[:=]\s*['"]?)([^\s"',;]+)/gi,
    '$1$2***REDACTED***'
  );
  return out;
}

function appendEngineLog(
  source: DesktopEngineLogEntry['source'],
  level: DesktopEngineLogEntry['level'],
  message: string,
  config?: DesktopEngineConfig
): void {
  const cleanMsg = redactSecrets(message, config).trim();
  if (!cleanMsg) return;
  const entry: DesktopEngineLogEntry = {
    id: `log-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    timestamp: new Date().toISOString(),
    source,
    level,
    message: cleanMsg.slice(0, 2000),
  };
  logBuffer.push(entry);
  if (logBuffer.length > MAX_LOG_LINES) {
    logBuffer = logBuffer.slice(logBuffer.length - MAX_LOG_LINES);
  }
}

export function getDesktopEngineLogs(limit = 150): DesktopEngineLogEntry[] {
  const safeLimit = Math.max(1, Math.min(MAX_LOG_LINES, Number(limit) || 150));
  return logBuffer.slice(-safeLimit);
}

export function clearDesktopEngineLogs(): void {
  logBuffer = [];
}

function getConfigFilePath(): string {
  return path.join(configuredDataDir, 'desktop-engine-config.json');
}

function generateToken(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(16).toString('hex')}`;
}

export function loadDesktopEngineConfig(): DesktopEngineConfig {
  ensureDir(configuredDataDir);
  const filePath = getConfigFilePath();
  let parsed: Partial<DesktopEngineConfig> = {};

  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') {
        parsed = obj;
      }
    } catch {
      parsed = {};
    }
  }

  const wahaPort =
    typeof parsed.wahaPort === 'number' && parsed.wahaPort >= 1024 && parsed.wahaPort <= 65535
      ? Math.round(parsed.wahaPort)
      : Number(process.env.WAHA_PORT) || 3000;
  const gowsPort =
    typeof parsed.gowsPort === 'number' && parsed.gowsPort >= 1024 && parsed.gowsPort <= 65535
      ? Math.round(parsed.gowsPort)
      : Number(process.env.WAHA_GOWS_PORT) || 3009;

  const config: DesktopEngineConfig = {
    wahaPort,
    gowsPort,
    apiKey:
      typeof parsed.apiKey === 'string' && parsed.apiKey.trim().length >= 8
        ? parsed.apiKey.trim()
        : process.env.WAHA_API_KEY?.trim() || generateToken('gw_waha'),
    webhookSecret:
      typeof parsed.webhookSecret === 'string' && parsed.webhookSecret.trim().length >= 8
        ? parsed.webhookSecret.trim()
        : process.env.WAHA_WEBHOOK_SECRET?.trim() || generateToken('gw_wh'),
    autoStartEngine:
      typeof parsed.autoStartEngine === 'boolean' ? parsed.autoStartEngine : true,
    autoStartDaemon:
      typeof parsed.autoStartDaemon === 'boolean' ? parsed.autoStartDaemon : true,
    historySyncFullDays:
      typeof parsed.historySyncFullDays === 'number' &&
      parsed.historySyncFullDays >= 0 &&
      parsed.historySyncFullDays <= 3650
        ? Math.round(parsed.historySyncFullDays)
        : 30,
    requireFullSync:
      typeof parsed.requireFullSync === 'boolean' ? parsed.requireFullSync : false,
    defaultEngine: 'GOWS',
    upstreamProxyUrl:
      typeof parsed.upstreamProxyUrl === 'string' ? parsed.upstreamProxyUrl.trim() : '',
    timezone:
      typeof parsed.timezone === 'string' && parsed.timezone.trim()
        ? parsed.timezone.trim()
        : 'Asia/Jakarta',
    enginePathOverride:
      typeof parsed.enginePathOverride === 'string' ? parsed.enginePathOverride.trim() : '',
    gowsPathOverride:
      typeof parsed.gowsPathOverride === 'string' ? parsed.gowsPathOverride.trim() : '',
    ffmpegPathOverride:
      typeof parsed.ffmpegPathOverride === 'string' ? parsed.ffmpegPathOverride.trim() : '',
  };

  cachedWahaPort = config.wahaPort;
  if (!fs.existsSync(filePath)) {
    saveDesktopEngineConfig(config);
  }
  return config;
}

export function saveDesktopEngineConfig(
  patch: Partial<DesktopEngineConfig>
): DesktopEngineConfig {
  ensureDir(configuredDataDir);
  const current = fs.existsSync(getConfigFilePath())
    ? (() => {
        try {
          return JSON.parse(fs.readFileSync(getConfigFilePath(), 'utf-8')) as Partial<DesktopEngineConfig>;
        } catch {
          return {};
        }
      })()
    : {};

  const merged: DesktopEngineConfig = {
    wahaPort:
      typeof patch.wahaPort === 'number' && patch.wahaPort >= 1024 && patch.wahaPort <= 65535
        ? Math.round(patch.wahaPort)
        : typeof current.wahaPort === 'number'
        ? current.wahaPort
        : 3000,
    gowsPort:
      typeof patch.gowsPort === 'number' && patch.gowsPort >= 1024 && patch.gowsPort <= 65535
        ? Math.round(patch.gowsPort)
        : typeof current.gowsPort === 'number'
        ? current.gowsPort
        : 3009,
    apiKey:
      typeof patch.apiKey === 'string' && patch.apiKey.trim()
        ? patch.apiKey.trim()
        : typeof current.apiKey === 'string' && current.apiKey.trim()
        ? current.apiKey.trim()
        : generateToken('gw_waha'),
    webhookSecret:
      typeof patch.webhookSecret === 'string' && patch.webhookSecret.trim()
        ? patch.webhookSecret.trim()
        : typeof current.webhookSecret === 'string' && current.webhookSecret.trim()
        ? current.webhookSecret.trim()
        : generateToken('gw_wh'),
    autoStartEngine:
      typeof patch.autoStartEngine === 'boolean'
        ? patch.autoStartEngine
        : typeof current.autoStartEngine === 'boolean'
        ? current.autoStartEngine
        : true,
    autoStartDaemon:
      typeof patch.autoStartDaemon === 'boolean'
        ? patch.autoStartDaemon
        : typeof current.autoStartDaemon === 'boolean'
        ? current.autoStartDaemon
        : true,
    historySyncFullDays:
      typeof patch.historySyncFullDays === 'number' &&
      patch.historySyncFullDays >= 0 &&
      patch.historySyncFullDays <= 3650
        ? Math.round(patch.historySyncFullDays)
        : typeof current.historySyncFullDays === 'number'
        ? current.historySyncFullDays
        : 30,
    requireFullSync:
      typeof patch.requireFullSync === 'boolean'
        ? patch.requireFullSync
        : typeof current.requireFullSync === 'boolean'
        ? current.requireFullSync
        : false,
    defaultEngine: 'GOWS',
    upstreamProxyUrl:
      typeof patch.upstreamProxyUrl === 'string'
        ? patch.upstreamProxyUrl.trim()
        : typeof current.upstreamProxyUrl === 'string'
        ? current.upstreamProxyUrl
        : '',
    timezone:
      typeof patch.timezone === 'string' && patch.timezone.trim()
        ? patch.timezone.trim()
        : typeof current.timezone === 'string' && current.timezone
        ? current.timezone
        : 'Asia/Jakarta',
    enginePathOverride:
      typeof patch.enginePathOverride === 'string'
        ? patch.enginePathOverride.trim()
        : typeof current.enginePathOverride === 'string'
        ? current.enginePathOverride
        : '',
    gowsPathOverride:
      typeof patch.gowsPathOverride === 'string'
        ? patch.gowsPathOverride.trim()
        : typeof current.gowsPathOverride === 'string'
        ? current.gowsPathOverride
        : '',
    ffmpegPathOverride:
      typeof patch.ffmpegPathOverride === 'string'
        ? patch.ffmpegPathOverride.trim()
        : typeof current.ffmpegPathOverride === 'string'
        ? current.ffmpegPathOverride
        : '',
  };

  const filePath = getConfigFilePath();
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(merged, null, 2), 'utf-8');
  atomicRenameSyncWithRetry(tmpPath, filePath);
  cachedWahaPort = merged.wahaPort;
  return merged;
}

function firstExistingFile(candidates: string[]): string | null {
  for (const p of candidates) {
    if (!p) continue;
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        return p;
      }
    } catch {
      // ignore invalid path
    }
  }
  return null;
}

function firstExistingDir(candidates: string[]): string | null {
  for (const p of candidates) {
    if (!p) continue;
    try {
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
        return p;
      }
    } catch {
      // ignore invalid path
    }
  }
  return null;
}

export function detectBundledAssets(config?: DesktopEngineConfig): BundledAssetsDetection {
  const cfg = config || loadDesktopEngineConfig();
  const isWin = process.platform === 'win32';
  const gowsBinName = isWin ? 'gows.exe' : 'gows';
  const nodeBinName = isWin ? 'node.exe' : 'node';
  const ffmpegBinName = isWin ? 'ffmpeg.exe' : 'ffmpeg';

  const bundleRoots = [
    process.env.GOWA_STUDIO_WAHA_BUNDLE_DIR || '',
    process.env.GOWA_STUDIO_WAHA_DIR || '',
    process.env.WAHA_BUNDLE_DIR || '',
    process.env.TAURI_RESOURCE_DIR
      ? path.join(process.env.TAURI_RESOURCE_DIR, 'resources', 'waha-bundle')
      : '',
    process.env.TAURI_RESOURCE_DIR
      ? path.join(process.env.TAURI_RESOURCE_DIR, 'waha-bundle')
      : '',
    process.env.GOWA_STUDIO_RESOURCES_DIR
      ? path.join(process.env.GOWA_STUDIO_RESOURCES_DIR, 'resources', 'waha-bundle')
      : '',
    process.env.GOWA_STUDIO_RESOURCES_DIR
      ? path.join(process.env.GOWA_STUDIO_RESOURCES_DIR, 'waha-bundle')
      : '',
    path.resolve(process.cwd(), 'waha-bundle'),
    path.resolve(process.cwd(), 'resources', 'waha-bundle'),
    path.resolve(process.cwd(), 'src-tauri', 'resources', 'waha-bundle'),
  ].filter(Boolean);

  const bundleDir = firstExistingDir(bundleRoots);

  const gowsCandidates: string[] = [];
  const wahaCandidates: string[] = [];
  const nodeCandidates: string[] = [];
  const ffmpegCandidates: string[] = [];

  if (cfg.gowsPathOverride) gowsCandidates.push(cfg.gowsPathOverride);
  if (cfg.enginePathOverride) wahaCandidates.push(cfg.enginePathOverride);
  if (cfg.ffmpegPathOverride) ffmpegCandidates.push(cfg.ffmpegPathOverride);

  for (const root of bundleRoots) {
    gowsCandidates.push(
      path.join(root, 'gows', gowsBinName),
      path.join(root, 'bin', gowsBinName),
      path.join(root, gowsBinName)
    );
    wahaCandidates.push(
      path.join(root, 'waha', 'dist', 'main.js'),
      path.join(root, 'waha', 'main.js'),
      path.join(root, 'dist', 'main.js')
    );
    nodeCandidates.push(
      path.join(root, 'node', 'bin', nodeBinName),
      path.join(root, 'node', nodeBinName),
      path.join(root, 'bin', nodeBinName)
    );
    ffmpegCandidates.push(
      path.join(root, 'ffmpeg', ffmpegBinName),
      path.join(root, 'bin', ffmpegBinName)
    );
  }

  // Fallback to current Node executable if running under Node (not packaged non-node binary)
  if (path.basename(process.execPath).toLowerCase().startsWith('node')) {
    nodeCandidates.push(process.execPath);
  }

  // Check common system ffmpeg locations
  if (!isWin) {
    ffmpegCandidates.push('/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg');
  }

  const extensionZip = firstExistingFile([
    process.env.GOWA_STUDIO_EXTENSION_ZIP || '',
    process.env.TAURI_RESOURCE_DIR
      ? path.join(
          process.env.TAURI_RESOURCE_DIR,
          'resources',
          'extension',
          'gowa-studio-chrome-extension.zip'
        )
      : '',
    process.env.TAURI_RESOURCE_DIR
      ? path.join(process.env.TAURI_RESOURCE_DIR, 'extension', 'gowa-studio-chrome-extension.zip')
      : '',
    process.env.GOWA_STUDIO_RESOURCES_DIR
      ? path.join(
          process.env.GOWA_STUDIO_RESOURCES_DIR,
          'resources',
          'extension',
          'gowa-studio-chrome-extension.zip'
        )
      : '',
    process.env.GOWA_STUDIO_RESOURCES_DIR
      ? path.join(
          process.env.GOWA_STUDIO_RESOURCES_DIR,
          'extension',
          'gowa-studio-chrome-extension.zip'
        )
      : '',
    path.resolve(process.cwd(), 'src-tauri', 'resources', 'extension', 'gowa-studio-chrome-extension.zip'),
    path.resolve(process.cwd(), 'dist', 'gowa-studio-extension.zip'),
    path.resolve(process.cwd(), 'public', 'gowa-studio-extension.zip'),
    path.resolve(process.cwd(), 'chrome-extension', 'gowa-studio-extension.zip'),
  ]);

  const gowsBinary = firstExistingFile(gowsCandidates);
  const wahaEntry = firstExistingFile(wahaCandidates);
  const nodeBinary = firstExistingFile(nodeCandidates);
  const ffmpegBinary = firstExistingFile(ffmpegCandidates);

  return {
    bundleDir,
    gowsBinary,
    wahaEntry,
    nodeBinary,
    ffmpegBinary,
    extensionZip,
    canStartBundled: Boolean(gowsBinary && wahaEntry && nodeBinary),
  };
}

export function getGowsTransportEndpoint(config?: DesktopEngineConfig): {
  mode: 'tcp' | 'unix';
  endpoint: string;
} {
  const cfg = config || loadDesktopEngineConfig();
  if (process.platform === 'win32') {
    return {
      mode: 'tcp',
      endpoint: `tcp://127.0.0.1:${cfg.gowsPort}`,
    };
  }
  const sockPath = path.join(configuredDataDir, 'gows.sock');
  return {
    mode: 'unix',
    endpoint: sockPath,
  };
}

export function probeLocalWahaPort(
  port: number,
  apiKey?: string
): Promise<{ reachable: boolean; statusCode: number | null }> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/sessions?all=true',
        method: 'GET',
        timeout: HEALTH_PROBE_TIMEOUT_MS,
        headers: apiKey ? { 'X-Api-Key': apiKey } : undefined,
      },
      (res) => {
        res.resume();
        const statusCode = res.statusCode ?? null;
        // Only treat 200 or 401 on /api/sessions as an actual WAHA instance
        resolve({
          reachable: statusCode === 200 || statusCode === 401,
          statusCode,
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ reachable: false, statusCode: null });
    });
    req.on('error', () => {
      resolve({ reachable: false, statusCode: null });
    });
    req.end();
  });
}

function isTcpPortInUse(host: string, port: number, timeoutMs = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host, port });
    let settled = false;
    const finish = (inUse: boolean) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve(inUse);
    };
    sock.setTimeout(timeoutMs, () => finish(false));
    sock.once('connect', () => finish(true));
    sock.once('error', () => finish(false));
  });
}

function waitForTcpReady(host: string, port: number, timeoutMs = 8000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = () => {
      if (Date.now() > deadline || stoppingRequested) {
        resolve(false);
        return;
      }
      const sock = net.createConnection({ host, port });
      sock.once('connect', () => {
        sock.destroy();
        resolve(true);
      });
      sock.once('error', () => {
        sock.destroy();
        setTimeout(attempt, 200).unref();
      });
    };
    attempt();
  });
}

function waitForFileExists(filePath: string, timeoutMs = 8000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const check = () => {
      if (fs.existsSync(filePath)) {
        resolve(true);
        return;
      }
      if (Date.now() > deadline || stoppingRequested) {
        resolve(false);
        return;
      }
      setTimeout(check, 200).unref();
    };
    check();
  });
}

function killProcessTree(child: ChildProcess | null, label: string): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  const pid = child.pid;
  return new Promise((resolve) => {
    let settled = false;
    let forceTimer: NodeJS.Timeout | null = null;
    let postKillTimer: NodeJS.Timeout | null = null;

    const done = () => {
      if (settled) return;
      settled = true;
      if (forceTimer) clearTimeout(forceTimer);
      if (postKillTimer) clearTimeout(postKillTimer);
      resolve();
    };

    child.once('exit', done);

    try {
      if (process.platform === 'win32' && pid) {
        const tk = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
        tk.once('exit', () => {
          if (child.exitCode !== null || child.signalCode !== null) {
            done();
            return;
          }
          postKillTimer = setTimeout(done, 1500);
          postKillTimer.unref();
        });
      } else {
        child.kill('SIGTERM');
      }
    } catch (err) {
      appendEngineLog('manager', 'warn', `Error menghentikan ${label}: ${String(err)}`);
    }

    forceTimer = setTimeout(() => {
      try {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL');
        } else {
          done();
          return;
        }
      } catch {
        // ignore
      }
      // Wait for the OS to reap the child and emit 'exit' before resolving
      postKillTimer = setTimeout(done, 2000);
      postKillTimer.unref();
    }, 3500);
    forceTimer.unref();
  });
}

export function startWahaEngine(): Promise<DesktopEngineStatus> {
  if (startInFlight) {
    return startInFlight;
  }
  const run = startWahaEngineInternal().finally(() => {
    if (startInFlight === run) {
      startInFlight = null;
    }
  });
  startInFlight = run;
  return run;
}

async function startWahaEngineInternal(): Promise<DesktopEngineStatus> {
  const config = loadDesktopEngineConfig();
  const assets = detectBundledAssets(config);

  if (wahaChild && wahaChild.exitCode === null) {
    return getDesktopEngineStatus();
  }

  // Check if an external WAHA (e.g. Docker or pre-started GOWS) is already listening
  const extProbe = await probeLocalWahaPort(config.wahaPort, config.apiKey);
  if (extProbe.reachable) {
    engineState = 'external';
    lastEngineError = null;
    appendEngineLog(
      'manager',
      'info',
      `Terdeteksi WAHA aktif eksternal di http://127.0.0.1:${config.wahaPort} (HTTP ${extProbe.statusCode})`,
      config
    );
    return getDesktopEngineStatus();
  }

  if (!assets.canStartBundled || !assets.gowsBinary || !assets.wahaEntry || !assets.nodeBinary) {
    engineState = 'unbundled';
    lastEngineError =
      'Biner native WAHA + GOWS belum terpasang di folder waha-bundle/. Jalankan "npm run bundle:waha" atau gunakan WAHA eksternal/Docker.';
    appendEngineLog('manager', 'warn', lastEngineError, config);
    return getDesktopEngineStatus();
  }

  stoppingRequested = false;
  engineState = 'starting';
  lastEngineError = null;
  ensureDir(configuredDataDir);
  const wahaFilesDir = path.join(configuredDataDir, 'waha-files');
  const wahaSessionsDir = path.join(configuredDataDir, 'waha-sessions');
  ensureDir(wahaFilesDir);
  ensureDir(wahaSessionsDir);

  const transport = getGowsTransportEndpoint(config);

  if (transport.mode === 'tcp') {
    const portBusy = await isTcpPortInUse('127.0.0.1', config.gowsPort);
    if (portBusy) {
      lastEngineError = `Port GOWS TCP ${config.gowsPort} sudah digunakan proses lain. Ubah Port GOWS di Desktop Hub lalu coba lagi.`;
      engineState = 'error';
      appendEngineLog('manager', 'error', lastEngineError, config);
      return getDesktopEngineStatus();
    }
  } else {
    try {
      if (fs.existsSync(transport.endpoint)) {
        fs.unlinkSync(transport.endpoint);
      }
    } catch {
      // ignore stale socket cleanup failure
    }
  }

  appendEngineLog(
    'manager',
    'info',
    `Memulai GOWS Engine (${transport.mode === 'tcp' ? transport.endpoint : `unix:${transport.endpoint}`})...`,
    config
  );

  const gowsArgs = ['--socket', transport.endpoint];
  const gowsProc = spawn(assets.gowsBinary, gowsArgs, {
    cwd: path.dirname(assets.gowsBinary),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      TZ: config.timezone || 'Asia/Jakarta',
      WAHA_GOWS_SOCKET: transport.endpoint,
      WAHA_GOWS_DEVICE_REQUIRE_FULL_SYNC: String(config.requireFullSync),
      WAHA_GOWS_DEVICE_HISTORY_SYNC_FULL_SYNC_DAYS_LIMIT: String(config.historySyncFullDays),
      ...(config.upstreamProxyUrl
        ? {
            HTTPS_PROXY: config.upstreamProxyUrl,
            HTTP_PROXY: config.upstreamProxyUrl,
            ALL_PROXY: config.upstreamProxyUrl,
          }
        : {}),
    },
  });
  gowsChild = gowsProc;

  gowsProc.stdout?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
      if (line.trim()) appendEngineLog('gows', 'info', line, config);
    }
  });
  gowsProc.stderr?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
      if (line.trim()) appendEngineLog('gows', 'warn', line, config);
    }
  });
  gowsProc.once('exit', (code, signal) => {
    if (gowsChild !== gowsProc) return;
    gowsChild = null;
    if (!stoppingRequested) {
      appendEngineLog(
        'gows',
        'error',
        `GOWS berhenti tak terduga (code=${code}, signal=${signal})`,
        config
      );
      if (wahaChild && wahaChild.exitCode === null) {
        void stopWahaEngine();
      }
      engineState = 'error';
      lastEngineError = `GOWS berhenti tak terduga (code=${code ?? 'null'})`;
    }
  });

  const gowsReady =
    transport.mode === 'tcp'
      ? await waitForTcpReady('127.0.0.1', config.gowsPort, 9000)
      : await waitForFileExists(transport.endpoint, 9000);

  if (!gowsReady || stoppingRequested) {
    if (!stoppingRequested) {
      lastEngineError = `GOWS gagal membuka endpoint ${transport.endpoint} dalam 9 detik.`;
      engineState = 'error';
      appendEngineLog('manager', 'error', lastEngineError, config);
    }
    await killProcessTree(gowsProc, 'gows');
    if (gowsChild === gowsProc) gowsChild = null;
    return getDesktopEngineStatus();
  }

  const extraPath = assets.ffmpegBinary ? path.dirname(assets.ffmpegBinary) : '';
  const mergedPath = extraPath
    ? `${extraPath}${path.delimiter}${process.env.PATH || ''}`
    : process.env.PATH || '';

  const webhookUrl = `http://127.0.0.1:${configuredBackendPort}/api/waha/webhook`;

  appendEngineLog(
    'manager',
    'info',
    `Memulai WAHA API Server di http://127.0.0.1:${config.wahaPort} (Engine: GOWS)...`,
    config
  );

  const wahaProc = spawn(assets.nodeBinary, [assets.wahaEntry], {
    cwd: path.dirname(path.dirname(assets.wahaEntry)),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PATH: mergedPath,
      TZ: config.timezone || 'Asia/Jakarta',
      PORT: String(config.wahaPort),
      WHATSAPP_API_PORT: String(config.wahaPort),
      WHATSAPP_API_HOSTNAME: '127.0.0.1',
      WHATSAPP_DEFAULT_ENGINE: 'GOWS',
      WAHA_GOWS_PATH: '',
      WAHA_GOWS_SOCKET: transport.endpoint,
      WAHA_GOWS_DEVICE_REQUIRE_FULL_SYNC: String(config.requireFullSync),
      WAHA_GOWS_DEVICE_HISTORY_SYNC_FULL_SYNC_DAYS_LIMIT: String(config.historySyncFullDays),
      WAHA_API_KEY: config.apiKey,
      WAHA_PRINT_QR: 'false',
      WAHA_LOCAL_STORE_BASE_DIR: wahaSessionsDir,
      WHATSAPP_FILES_FOLDER: wahaFilesDir,
      WHATSAPP_SESSIONS_DIR: wahaSessionsDir,
      WHATSAPP_HOOK_URL: webhookUrl,
      WHATSAPP_HOOK_EVENTS: '*',
      WHATSAPP_HOOK_HMAC_KEY: config.webhookSecret,
      WAHA_DASHBOARD_ENABLED: 'false',
      WHATSAPP_SWAGGER_ENABLED: 'true',
      ...(assets.ffmpegBinary ? { FFMPEG_PATH: assets.ffmpegBinary } : {}),
      ...(config.upstreamProxyUrl
        ? {
            WHATSAPP_PROXY_SERVER: config.upstreamProxyUrl,
            HTTPS_PROXY: config.upstreamProxyUrl,
            HTTP_PROXY: config.upstreamProxyUrl,
          }
        : {}),
    },
  });
  wahaChild = wahaProc;

  wahaProc.stdout?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
      if (line.trim()) appendEngineLog('waha', 'info', line, config);
    }
  });
  wahaProc.stderr?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf-8').split(/\r?\n/)) {
      if (line.trim()) appendEngineLog('waha', 'warn', line, config);
    }
  });
  wahaProc.once('exit', (code, signal) => {
    if (wahaChild !== wahaProc) return;
    wahaChild = null;
    if (!stoppingRequested) {
      engineState = 'error';
      lastEngineError = `WAHA Server berhenti (code=${code ?? 'null'}, signal=${signal ?? 'none'})`;
      appendEngineLog('waha', 'error', lastEngineError, config);
      const activeGows = gowsChild;
      gowsChild = null;
      void killProcessTree(activeGows, 'gows');
    }
  });

  const wahaReady = await waitForTcpReady('127.0.0.1', config.wahaPort, 30000);
  if (!wahaReady || stoppingRequested) {
    if (!stoppingRequested) {
      lastEngineError = `WAHA Server tidak merespons di port ${config.wahaPort} setelah 30 detik.`;
      engineState = 'error';
      appendEngineLog('manager', 'error', lastEngineError, config);
    }
    const prevStopping = stoppingRequested;
    stoppingRequested = true;
    await killProcessTree(wahaProc, 'waha');
    if (wahaChild === wahaProc) wahaChild = null;
    await killProcessTree(gowsProc, 'gows');
    if (gowsChild === gowsProc) gowsChild = null;
    stoppingRequested = prevStopping;
    return getDesktopEngineStatus();
  }

  engineState = 'running';
  engineStartedAt = Date.now();
  lastEngineError = null;
  appendEngineLog(
    'manager',
    'info',
    `WAHA + GOWS aktif siap digunakan di http://127.0.0.1:${config.wahaPort}`,
    config
  );
  return getDesktopEngineStatus();
}

export async function stopWahaEngine(): Promise<DesktopEngineStatus> {
  stoppingRequested = true;
  appendEngineLog('manager', 'info', 'Menghentikan WAHA + GOWS Engine...');

  const wahaToStop = wahaChild;
  wahaChild = null;
  await killProcessTree(wahaToStop, 'waha');

  const gowsToStop = gowsChild;
  gowsChild = null;
  await killProcessTree(gowsToStop, 'gows');

  if (process.platform !== 'win32') {
    const sockPath = path.join(configuredDataDir, 'gows.sock');
    try {
      if (fs.existsSync(sockPath)) {
        fs.unlinkSync(sockPath);
      }
    } catch {
      // ignore
    }
  }

  engineStartedAt = null;
  engineState = 'stopped';
  stoppingRequested = false;
  return getDesktopEngineStatus();
}

export async function restartWahaEngine(): Promise<DesktopEngineStatus> {
  restartCount += 1;
  await stopWahaEngine();
  return startWahaEngine();
}

export async function getDesktopEngineStatus(): Promise<DesktopEngineStatus> {
  const config = loadDesktopEngineConfig();
  const assets = detectBundledAssets(config);
  const transport = getGowsTransportEndpoint(config);

  const runningInternally = Boolean(wahaChild && wahaChild.exitCode === null);
  let externalDetected = false;
  let externalReachableUrl: string | null = null;
  let effectiveState: WahaEngineRuntimeState = engineState;

  if (runningInternally) {
    effectiveState = engineState === 'starting' ? 'starting' : 'running';
  } else {
    const probe = await probeLocalWahaPort(config.wahaPort, config.apiKey);
    if (probe.reachable) {
      effectiveState = 'external';
      externalDetected = true;
      externalReachableUrl = `http://127.0.0.1:${config.wahaPort}`;
    } else if (!assets.canStartBundled && engineState !== 'error') {
      effectiveState = 'unbundled';
    } else if (engineState === 'running' || engineState === 'external') {
      effectiveState = 'stopped';
    }
  }

  const key = config.apiKey || '';
  const apiKeyPreview =
    key.length > 8 ? `${key.slice(0, 5)}***${key.slice(-4)}` : key ? '******' : '';

  return {
    state: effectiveState,
    platform: process.platform,
    arch: process.arch,
    transportMode: transport.mode,
    gowsEndpoint: transport.endpoint,
    wahaUrl: `http://127.0.0.1:${config.wahaPort}`,
    wahaPort: config.wahaPort,
    gowsPort: config.gowsPort,
    backendPort: configuredBackendPort,
    startedAt: engineStartedAt,
    uptimeSeconds: engineStartedAt ? Math.max(0, Math.floor((Date.now() - engineStartedAt) / 1000)) : 0,
    gowsPid: gowsChild?.pid ?? null,
    wahaPid: wahaChild?.pid ?? null,
    restartCount,
    lastError: lastEngineError,
    externalDetected,
    externalReachableUrl,
    assets,
    hasApiKey: Boolean(config.apiKey),
    apiKeyPreview,
    webhookUrl: `http://127.0.0.1:${configuredBackendPort}/api/waha/webhook`,
    system: {
      hostname: os.hostname(),
      totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
      freeMemoryMb: Math.round(os.freemem() / (1024 * 1024)),
      cpus: os.cpus().length,
      nodeVersion: process.version,
      dataDir: configuredDataDir,
    },
  };
}
