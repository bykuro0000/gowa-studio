import express from 'express';
import path from 'path';
import fs from 'fs';
import net from 'net';
import dns from 'dns';
import zlib from 'zlib';
import crypto from 'crypto';
import {
  configureDesktopEngine,
  getCachedConfiguredWahaPort,
  loadDesktopEngineConfig,
  startWahaEngine,
  stopWahaEngine,
} from './server/desktopEngineManager';
import {
  configureAutomationDaemon,
  processWahaWebhookForAutomation,
  startAutomationDaemon,
  stopAutomationDaemon,
} from './server/wahaAutomationDaemon';
import { createDesktopAndAutomationRouter } from './server/desktopRoutes';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3030;
const IS_PROD =
  process.env.NODE_ENV === 'production' || process.env.GOWA_STUDIO_DESKTOP === '1';
const IS_CLOUD_RUN = Boolean(process.env.K_SERVICE);

function getEffectiveWahaWebhookSecret(): string {
  const envSecret = (process.env.WAHA_WEBHOOK_SECRET || '').trim();
  if (envSecret) return envSecret;
  if (process.env.GOWA_STUDIO_DESKTOP === '1') {
    try {
      return (loadDesktopEngineConfig().webhookSecret || '').trim();
    } catch {
      return '';
    }
  }
  return '';
}

// ==========================================
// 0. OBSERVABILITY, METRICS & RATE LIMITING
// ==========================================

const serverMetrics = {
  startedAt: new Date().toISOString(),
  totalRequests: 0,
  apiRequests: 0,
  apiErrors: 0,
  rateLimitedCount: 0,
  wahaProxyCalls: 0,
  wahaProxyRetries: 0,
  webhookReceivedCount: 0,
  webhookRejectedHmac: 0,
  jsonCacheHits: 0,
  jsonCacheMisses: 0,
};

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function createRateLimiter(opts: {
  name: string;
  windowMs: number;
  maxRequests: number;
  maxBuckets?: number;
}) {
  const buckets = new Map<string, RateLimitBucket>();
  const maxBuckets = opts.maxBuckets ?? 2000;

  return function rateLimitMiddleware(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) {
    const now = Date.now();
    if (buckets.size > maxBuckets) {
      for (const [k, b] of buckets.entries()) {
        if (b.resetAt <= now) buckets.delete(k);
      }
      if (buckets.size > maxBuckets) {
        buckets.clear();
      }
    }

    const ip = getClientIp(req);
    const existing = buckets.get(ip);

    if (!existing || existing.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + opts.windowMs });
      res.setHeader('X-RateLimit-Limit', String(opts.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, opts.maxRequests - 1)));
      return next();
    }

    existing.count += 1;
    const remaining = Math.max(0, opts.maxRequests - existing.count);
    res.setHeader('X-RateLimit-Limit', String(opts.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > opts.maxRequests) {
      serverMetrics.rateLimitedCount += 1;
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Terlalu banyak permintaan pada ${opts.name}. Coba lagi dalam ${retryAfterSec} detik.`,
        retryAfterSeconds: retryAfterSec,
      });
    }

    return next();
  };
}

const authRateLimiter = createRateLimiter({
  name: 'autentikasi',
  windowMs: 5 * 60 * 1000,
  maxRequests: 25,
});

const proxyRateLimiter = createRateLimiter({
  name: 'proxy',
  windowMs: 60 * 1000,
  maxRequests: 150,
});

const webhookRateLimiter = createRateLimiter({
  name: 'webhook',
  windowMs: 60 * 1000,
  maxRequests: 240,
});

// Request ID tracing & lightweight API metrics
app.use((req, res, next) => {
  serverMetrics.totalRequests += 1;
  const incomingId = req.headers['x-request-id'];
  const requestId =
    typeof incomingId === 'string' && /^[a-zA-Z0-9._-]{4,64}$/.test(incomingId.trim())
      ? incomingId.trim()
      : `req-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;

  (req as any).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  if (req.path.startsWith('/api/')) {
    serverMetrics.apiRequests += 1;
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      if (res.statusCode >= 500) {
        serverMetrics.apiErrors += 1;
      }
      if (res.statusCode >= 400 || durationMs > 2000) {
        console.warn(
          `[${requestId}] ${req.method} ${req.path} -> ${res.statusCode} (${durationMs.toFixed(1)}ms)`
        );
      }
    });
  }

  next();
});

// ==========================================
// 0B. COMPRESSION, BODY PARSING & CORS SECURITY
// ==========================================

const COMPRESSIBLE_CONTENT_TYPE =
  /^(text\/|application\/json|application\/javascript|text\/javascript|application\/xml|image\/svg\+xml)/i;

function compressionMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (req.method === 'HEAD' || req.headers.range) {
    return next();
  }
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/i.test(acceptEncoding)) {
    return next();
  }
  const reqPath = req.path.toLowerCase();
  if (
    reqPath.endsWith('.zip') ||
    reqPath.endsWith('.png') ||
    reqPath.endsWith('.jpg') ||
    reqPath.endsWith('.jpeg') ||
    reqPath.endsWith('.webp')
  ) {
    return next();
  }

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  let decided = false;
  let gzipStream: zlib.Gzip | null = null;

  function setupCompression(firstChunkLength: number): boolean {
    if (decided) return Boolean(gzipStream);
    decided = true;

    if (res.statusCode < 200 || res.statusCode === 204 || res.statusCode === 304) {
      return false;
    }
    if (res.getHeader('Content-Encoding')) {
      return false;
    }
    const ct = String(res.getHeader('Content-Type') || '');
    if (!COMPRESSIBLE_CONTENT_TYPE.test(ct)) {
      return false;
    }
    const contentLengthHeader = res.getHeader('Content-Length');
    const knownLength =
      contentLengthHeader !== undefined ? Number(contentLengthHeader) : firstChunkLength;
    if (Number.isFinite(knownLength) && knownLength >= 0 && knownLength < 1024) {
      return false;
    }

    res.removeHeader('Content-Length');
    res.setHeader('Content-Encoding', 'gzip');
    const existingVary = String(res.getHeader('Vary') || '');
    if (!existingVary) {
      res.setHeader('Vary', 'Accept-Encoding');
    } else if (!/\baccept-encoding\b/i.test(existingVary)) {
      res.setHeader('Vary', `${existingVary}, Accept-Encoding`);
    }

    gzipStream = zlib.createGzip({ level: 6, chunkSize: 64 * 1024 });
    gzipStream.on('data', (compressedChunk: Buffer) => {
      origWrite(compressedChunk);
    });
    gzipStream.on('drain', () => {
      res.emit('drain');
    });
    gzipStream.on('end', () => {
      origEnd();
    });
    gzipStream.on('error', () => {
      origEnd();
    });
    return true;
  }

  (res as any).write = function (chunk: any, encoding?: any, cb?: any) {
    if (!decided) {
      const len = chunk
        ? Buffer.byteLength(
            chunk,
            typeof encoding === 'string' ? (encoding as BufferEncoding) : undefined
          )
        : -1;
      setupCompression(len);
    }
    if (gzipStream) {
      return gzipStream.write(chunk, encoding, cb);
    }
    return origWrite(chunk, encoding, cb);
  };

  (res as any).end = function (chunk?: any, encoding?: any, cb?: any) {
    if (!decided) {
      const len = chunk
        ? Buffer.byteLength(
            chunk,
            typeof encoding === 'string' ? (encoding as BufferEncoding) : undefined
          )
        : 0;
      setupCompression(len);
    }
    if (gzipStream) {
      if (typeof chunk === 'function') {
        gzipStream.end(chunk);
      } else if (chunk !== undefined && chunk !== null) {
        gzipStream.end(chunk, encoding, cb);
      } else {
        gzipStream.end(cb);
      }
      return res;
    }
    return origEnd(chunk, encoding, cb);
  };

  next();
}

app.use(compressionMiddleware);
app.use(
  express.json({
    limit: '15mb',
    verify: (req, _res, buf) => {
      // Preserve raw body strictly for webhook HMAC verification
      if ((req as express.Request).url?.startsWith('/api/waha/webhook')) {
        (req as any).rawBody = buf;
      }
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// JSON syntax / payload size error handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'Ukuran payload melebihi batas maksimal 15MB.',
      requestId: (req as any).requestId,
    });
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({
      error: 'Payload JSON tidak valid.',
      requestId: (req as any).requestId,
    });
  }
  return next(err);
});

const EXTRA_ALLOWED_ORIGINS = new Set(
  [
    ...(process.env.GOWA_ALLOWED_ORIGINS || '').split(','),
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ]
    .map((s) => s.trim())
    .filter(Boolean)
);

function isAllowedCorsOrigin(origin: string, hostHeader?: string): boolean {
  if (EXTRA_ALLOWED_ORIGINS.has(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^(tauri:\/\/|https?:\/\/tauri\.localhost(:\d+)?$)/i.test(origin)) return true;
  if (/^chrome-extension:\/\/[a-z0-9]{16,64}$/i.test(origin)) return true;
  if (hostHeader) {
    try {
      if (new URL(origin).host === hostHeader) return true;
    } catch {}
  }
  return false;
}

// CORS & Security headers
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const hostHeader = req.headers.host;

  res.header('X-Content-Type-Options', 'nosniff');
  res.header('X-Frame-Options', 'SAMEORIGIN');
  res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (origin) {
    if (isAllowedCorsOrigin(origin, hostHeader)) {
      res.header('Access-Control-Allow-Origin', origin);
      res.header('Vary', 'Origin');
      res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
      res.header(
        'Access-Control-Allow-Headers',
        'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Api-Key, X-Request-Id, X-Pair-Token'
      );
      res.header('Access-Control-Expose-Headers', 'X-Request-Id, Retry-After');
    } else if (req.method === 'OPTIONS') {
      return res.sendStatus(403);
    }
  }

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  return next();
});

// ==========================================
// STORAGE DIRECTORY, SANITIZATION & ATOMIC CACHE
// ==========================================

const dataDir = process.env.GOWA_STUDIO_DATA_DIR
  ? path.resolve(process.env.GOWA_STUDIO_DATA_DIR)
  : process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(process.cwd(), '.data');
if (!fs.existsSync(dataDir)) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch (err) {
    console.warn('Gagal membuat direktori .data:', err);
  }
}
configureDesktopEngine({ dataDir, backendPort: PORT });
configureAutomationDaemon({ dataDir });

const FILE_PATHS = {
  notes: path.join(dataDir, 'notes-server-backup.json'),
  schedules: path.join(dataDir, 'schedules-server-backup.json'),
  users: path.join(dataDir, 'users-database.json'),
  teachers: path.join(dataDir, 'teachers-database.json'),
  pin: path.join(dataDir, 'pin-database.json'),
  wahaWebhookEvents: path.join(dataDir, 'waha-webhook-events.json'),
  tasks: path.join(dataDir, 'tasks-alarms-backup.json'),
};

function safeJsonParseServer<T>(raw: string): T {
  return JSON.parse(raw, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return undefined;
    }
    return value;
  }) as T;
}

function stripDangerousKeys<T>(input: T, depth = 0): T {
  if (depth > 20 || input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousKeys(item, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = stripDangerousKeys(v, depth + 1);
  }
  return clean as T;
}

interface FileCacheEntry {
  mtimeMs: number;
  size: number;
  data: unknown;
}
const memoryFileCache = new Map<string, FileCacheEntry>();
const pendingFileWrites = new Map<string, Promise<void>>();
let atomicWriteSeq = 0;

async function atomicRenameWithRetry(src: string, dest: string, retries = 3): Promise<void> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await fs.promises.rename(src, dest);
      return;
    } catch (err: any) {
      const code = err?.code;
      if ((code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') && attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  const cached = memoryFileCache.get(filePath);
  if (cached && pendingFileWrites.has(filePath)) {
    serverMetrics.jsonCacheHits += 1;
    return cached.data as T;
  }
  try {
    const stats = fs.statSync(filePath, { throwIfNoEntry: false });
    if (!stats) {
      if (cached) {
        memoryFileCache.delete(filePath);
      }
      return fallback;
    }
    if (cached && cached.mtimeMs === stats.mtimeMs && cached.size === stats.size) {
      serverMetrics.jsonCacheHits += 1;
      return cached.data as T;
    }
    serverMetrics.jsonCacheMisses += 1;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = safeJsonParseServer<T>(raw);
    memoryFileCache.set(filePath, {
      mtimeMs: stats.mtimeMs,
      size: stats.size,
      data: parsed,
    });
    return parsed;
  } catch (err) {
    console.warn(`Gagal membaca ${filePath}:`, err);
  }
  return fallback;
}

function writeJsonFile<T>(filePath: string, data: T): boolean {
  try {
    const cleanData = stripDangerousKeys(data);
    const serialized = JSON.stringify(cleanData);
    const byteSize = Buffer.byteLength(serialized, 'utf-8');
    // Immediately invalidate previous disk mtimeMs while serving latest data during async write
    memoryFileCache.set(filePath, { mtimeMs: -1, size: byteSize, data: cleanData });
    const prevChain = pendingFileWrites.get(filePath) || Promise.resolve();
    const seq = ++atomicWriteSeq;
    const nextChain = prevChain
      .catch(() => {})
      .then(async () => {
        const tmpPath = `${filePath}.${process.pid}.${seq}.tmp`;
        try {
          await fs.promises.writeFile(tmpPath, serialized, 'utf-8');
          await atomicRenameWithRetry(tmpPath, filePath);
        } catch (writeErr) {
          await fs.promises.unlink(tmpPath).catch(() => {});
          throw writeErr;
        }
        try {
          const stats = await fs.promises.stat(filePath);
          const current = memoryFileCache.get(filePath);
          if (current && current.data === cleanData) {
            memoryFileCache.set(filePath, {
              mtimeMs: stats.mtimeMs,
              size: stats.size,
              data: cleanData,
            });
          }
        } catch {}
      })
      .catch((err) => {
        const current = memoryFileCache.get(filePath);
        if (current && current.data === cleanData) {
          memoryFileCache.delete(filePath);
        }
        console.error(`Gagal menulis ${filePath}:`, err);
      })
      .finally(() => {
        if (pendingFileWrites.get(filePath) === nextChain) {
          pendingFileWrites.delete(filePath);
        }
      });

    pendingFileWrites.set(filePath, nextChain);
    return true;
  } catch (err) {
    console.error(`Gagal menyiapkan penulisan ${filePath}:`, err);
    return false;
  }
}

// ==========================================
// 0C. CRYPTOGRAPHIC SECRET HASHING (SCRYPT)
// ==========================================

const SCRYPT_PREFIX = 'scrypt$';

function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

function verifySecret(plain: string, stored: string): { valid: boolean; needsRehash: boolean } {
  if (typeof plain !== 'string' || typeof stored !== 'string' || !stored) {
    return { valid: false, needsRehash: false };
  }

  if (stored.startsWith(SCRYPT_PREFIX)) {
    const parts = stored.split('$');
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    const [, salt, storedHex] = parts;
    try {
      const derivedBuf = crypto.scryptSync(plain, salt, 64);
      const storedBuf = Buffer.from(storedHex, 'hex');
      if (derivedBuf.length !== storedBuf.length) {
        return { valid: false, needsRehash: false };
      }
      return { valid: crypto.timingSafeEqual(derivedBuf, storedBuf), needsRehash: false };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Legacy plaintext compatibility with constant-time compare + transparent migration flag
  const a = Buffer.from(plain, 'utf-8');
  const b = Buffer.from(stored, 'utf-8');
  const maxLen = Math.max(a.length, b.length, 1);
  const padA = Buffer.alloc(maxLen);
  const padB = Buffer.alloc(maxLen);
  a.copy(padA);
  b.copy(padB);
  const eq = crypto.timingSafeEqual(padA, padB) && a.length === b.length;
  return { valid: eq, needsRehash: eq };
}

function isSecretHashed(val: unknown): boolean {
  return typeof val === 'string' && val.startsWith(SCRYPT_PREFIX);
}

// ==========================================
// 1. HEALTH & SYSTEM DIAGNOSTICS
// ==========================================

app.get('/api/health', (_req, res) => {
  const memory = process.memoryUsage();
  res.json({
    status: 'ok',
    environment: process.env.NODE_ENV || 'development',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: Date.now(),
    memory: {
      heapUsedMb: (memory.heapUsed / 1024 / 1024).toFixed(2),
      heapTotalMb: (memory.heapTotal / 1024 / 1024).toFixed(2),
      rssMb: (memory.rss / 1024 / 1024).toFixed(2),
    },
    security: {
      scryptAuth: true,
      rateLimiting: true,
      ssrfProxyGuard: true,
      webhookHmacEnabled: Boolean(getEffectiveWahaWebhookSecret()),
    },
    capabilities: [
      'notes-persistence-sync',
      'schedule-dashboard-engine',
      'tasks-alarms-sync',
      'waha-gows-proxy',
      'waha-webhook-receiver',
      'waha-24x7-automation-daemon',
      'full-json-backup-export',
      'google-drive-backup-ready',
      'chrome-extension-builder',
    ],
  });
});

app.get('/api/system/status', (_req, res) => {
  const notesBackup = readJsonFile(FILE_PATHS.notes, { count: 0, updatedAt: 0 });
  const schedulesBackup = readJsonFile(FILE_PATHS.schedules, { count: 0, updatedAt: 0 });
  const teachersBackup = readJsonFile<any[]>(FILE_PATHS.teachers, []);
  const tasksBackup = readJsonFile<any>(FILE_PATHS.tasks, {
    tasks: [],
    alarms: [],
    updatedAt: null,
  });
  const webhookEvents = readJsonFile<any[]>(FILE_PATHS.wahaWebhookEvents, []);

  res.json({
    status: 'online',
    serverTime: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    metrics: { ...serverMetrics },
    caches: {
      pendingFileWrites: pendingFileWrites.size,
      jsonFileCacheEntries: memoryFileCache.size,
    },
    database: {
      notes: {
        count: (notesBackup as any).count || 0,
        updatedAt: (notesBackup as any).updatedAt || null,
      },
      schedules: {
        count: (schedulesBackup as any).count || 0,
        updatedAt: (schedulesBackup as any).updatedAt || null,
      },
      teachers: {
        count: Array.isArray(teachersBackup) ? teachersBackup.length : 0,
      },
      tasksAlarms: {
        tasksCount: Array.isArray(tasksBackup?.tasks) ? tasksBackup.tasks.length : 0,
        alarmsCount: Array.isArray(tasksBackup?.alarms) ? tasksBackup.alarms.length : 0,
        updatedAt: tasksBackup?.updatedAt || null,
      },
      webhooks: {
        count: Array.isArray(webhookEvents) ? webhookEvents.length : 0,
      },
    },
  });
});

// ==========================================
// 2. NOTES API (LOCAL & CLOUD PERSISTENCE)
// ==========================================

const MAX_SERVER_NOTES = 1000;

app.get('/api/notes', (_req, res) => {
  const data = readJsonFile(FILE_PATHS.notes, { count: 0, notes: [], updatedAt: Date.now() });
  res.json(data);
});

app.get('/api/notes/backup', (_req, res) => {
  const data = readJsonFile(FILE_PATHS.notes, { count: 0, notes: [], updatedAt: Date.now() });
  res.json(data);
});

app.post('/api/notes/sync', (req, res) => {
  try {
    const { notes } = req.body || {};
    if (!Array.isArray(notes)) {
      return res.status(400).json({ error: 'Payload harus berupa array catatan valid' });
    }

    const boundedNotes = notes
      .filter((n) => n && typeof n === 'object')
      .slice(0, MAX_SERVER_NOTES);

    const payload = {
      updatedAt: Date.now(),
      count: boundedNotes.length,
      notes: boundedNotes,
    };

    writeJsonFile(FILE_PATHS.notes, payload);

    res.json({
      success: true,
      count: boundedNotes.length,
      timestamp: payload.updatedAt,
      syncedAt: new Date().toISOString(),
      message: 'Catatan tersinkronisasi sempurna di server backend',
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Gagal menyinkronkan catatan' });
  }
});

// ==========================================
// 2B. AUTHENTICATION & USER/PIN DATABASE (SCRYPT HARDENED)
// ==========================================

function buildDefaultServerUsers() {
  const envAdminPass = (process.env.GOWA_ADMIN_PASSWORD || '').trim();
  if (!envAdminPass) {
    return [];
  }
  return [
    {
      id: 'user-admin-1',
      username: (process.env.GOWA_ADMIN_USERNAME || 'admin').trim() || 'admin',
      password: hashSecret(envAdminPass),
      name: 'Administrator',
      role: 'admin',
      location: 'Local Workspace',
      phone: '',
      isActive: true,
      createdAt: Date.now(),
    },
  ];
}

let cachedDefaultServerUsers: ReturnType<typeof buildDefaultServerUsers> | null = null;
function getDefaultServerUsers() {
  if (!cachedDefaultServerUsers) {
    cachedDefaultServerUsers = buildDefaultServerUsers();
  }
  return cachedDefaultServerUsers;
}

function stripPassword(user: any) {
  if (!user || typeof user !== 'object') return user;
  const { password: _pw, ...safeUser } = user;
  return safeUser;
}

app.get('/api/auth/users', (_req, res) => {
  const users = readJsonFile(FILE_PATHS.users, getDefaultServerUsers());
  const filteredUsers = (Array.isArray(users) ? users : getDefaultServerUsers())
    .filter((u: any) => u && u.role !== 'pengajar')
    .map(stripPassword);
  res.json({ success: true, count: filteredUsers.length, users: filteredUsers });
});

app.post('/api/auth/users/sync', authRateLimiter, (req, res) => {
  try {
    const { users } = req.body || {};
    if (!Array.isArray(users)) {
      return res.status(400).json({ error: 'Payload harus berupa array users valid' });
    }

    const existingUsers = readJsonFile<any[]>(FILE_PATHS.users, getDefaultServerUsers());
    const existingById = new Map<string, any>();
    const existingByUsername = new Map<string, any>();
    for (const u of Array.isArray(existingUsers) ? existingUsers : []) {
      if (u?.id) existingById.set(String(u.id), u);
      if (u?.username) existingByUsername.set(String(u.username).toLowerCase().trim(), u);
    }

    const cleanUsers = users
      .filter((u: any) => u && typeof u === 'object' && u.role !== 'pengajar')
      .slice(0, 200)
      .map((u: any) => {
        const usernameKey = String(u.username || '').toLowerCase().trim();
        const prev = (u.id && existingById.get(String(u.id))) || existingByUsername.get(usernameKey);
        let passwordHash: string | undefined;

        if (typeof u.password === 'string' && u.password.trim()) {
          passwordHash = isSecretHashed(u.password) ? u.password : hashSecret(u.password);
        } else if (prev?.password) {
          // Preserve existing stored password hash when client submits stripPassword() records
          passwordHash = isSecretHashed(prev.password) ? prev.password : hashSecret(String(prev.password));
        }

        return {
          ...u,
          ...(passwordHash ? { password: passwordHash } : {}),
        };
      });

    writeJsonFile(FILE_PATHS.users, cleanUsers);
    res.json({
      success: true,
      count: cleanUsers.length,
      message: 'Database user/lokasi berhasil disimpan di server',
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal menyimpan database user' });
  }
});

app.post('/api/auth/login', authRateLimiter, (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username dan password wajib diisi' });
    }

    const users = readJsonFile<any[]>(FILE_PATHS.users, getDefaultServerUsers());
    const safeUsers = Array.isArray(users) ? users : getDefaultServerUsers();
    const targetUsername = String(username).toLowerCase().trim();
    const user = safeUsers.find(
      (u) => typeof u?.username === 'string' && u.username.toLowerCase().trim() === targetUsername
    );

    if (!user || typeof user.password !== 'string') {
      return res.status(401).json({ error: 'Username atau password salah' });
    }

    const check = verifySecret(String(password), user.password);
    if (!check.valid) {
      return res.status(401).json({ error: 'Username atau password salah' });
    }

    if (user.role === 'pengajar') {
      return res
        .status(403)
        .json({ error: 'Akses akun Pengajar telah dinonaktifkan oleh Administrator.' });
    }
    if (user.isActive === false) {
      return res.status(403).json({ error: 'Akun Anda dinonaktifkan. Hubungi Administrator.' });
    }

    // Transparently upgrade legacy plaintext password to salted scrypt hash
    if (check.needsRehash) {
      user.password = hashSecret(String(password));
    }
    user.lastLogin = Date.now();
    writeJsonFile(FILE_PATHS.users, safeUsers);

    res.json({
      success: true,
      message: `Selamat datang, ${user.name}!`,
      user: stripPassword(user),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Terjadi kesalahan login' });
  }
});

const DEFAULT_PIN_PLAIN = (process.env.GOWA_DEFAULT_PIN || '123456').trim() || '123456';

function readPinRecord(): { pin: string; isDefault?: boolean; updatedAt?: number } {
  return readJsonFile<{ pin: string; isDefault?: boolean; updatedAt?: number }>(FILE_PATHS.pin, {
    pin: DEFAULT_PIN_PLAIN,
    isDefault: true,
  });
}

app.get('/api/auth/pin', (_req, res) => {
  const pinData = readPinRecord();
  let isDefault: boolean;
  if (typeof pinData.isDefault === 'boolean') {
    isDefault = pinData.isDefault;
  } else {
    isDefault = verifySecret(DEFAULT_PIN_PLAIN, pinData.pin).valid;
    pinData.isDefault = isDefault;
  }
  res.json({ success: true, hasCustomPin: !isDefault });
});

app.post('/api/auth/pin/verify', authRateLimiter, (req, res) => {
  const { pin } = req.body || {};
  if (!pin || typeof pin !== 'string') {
    return res.status(400).json({ error: 'PIN wajib diisi' });
  }
  const pinData = readPinRecord();
  const cleanPin = String(pin).trim();
  const check = verifySecret(cleanPin, pinData.pin);

  // Transparently migrate plaintext PIN to scrypt hash upon successful verification
  if (check.valid && check.needsRehash) {
    writeJsonFile(FILE_PATHS.pin, {
      pin: hashSecret(cleanPin),
      isDefault: cleanPin === DEFAULT_PIN_PLAIN,
      updatedAt: Date.now(),
    });
  }

  res.json({ success: true, valid: check.valid });
});

app.post('/api/auth/pin/update', authRateLimiter, (req, res) => {
  const { oldPin, newPin } = req.body || {};
  if (!newPin || !/^\d{6}$/.test(String(newPin))) {
    return res.status(400).json({ error: 'PIN baru harus berupa 6 digit angka' });
  }
  const pinData = readPinRecord();
  const oldCheck =
    typeof oldPin === 'string'
      ? verifySecret(String(oldPin).trim(), pinData.pin)
      : { valid: false, needsRehash: false };

  if (!oldCheck.valid) {
    return res.status(401).json({ error: 'PIN lama wajib diisi dan harus sesuai' });
  }

  const nextPinStr = String(newPin);
  writeJsonFile(FILE_PATHS.pin, {
    pin: hashSecret(nextPinStr),
    isDefault: nextPinStr === DEFAULT_PIN_PLAIN,
    updatedAt: Date.now(),
  });
  res.json({ success: true, message: 'PIN berhasil diperbarui' });
});

// ==========================================
// 2C. TEACHERS, SCHEDULES & TASKS API
// ==========================================

const DEFAULT_SERVER_TEACHERS: any[] = [];

app.get('/api/teachers', (_req, res) => {
  const teachers = readJsonFile(FILE_PATHS.teachers, DEFAULT_SERVER_TEACHERS);
  res.json({ success: true, count: teachers.length, teachers });
});

app.post('/api/teachers/sync', (req, res) => {
  try {
    const { teachers } = req.body || {};
    if (!Array.isArray(teachers)) {
      return res.status(400).json({ error: 'Payload harus berupa array pengajar valid' });
    }
    const bounded = teachers.filter((t) => t && typeof t === 'object').slice(0, 2000);
    writeJsonFile(FILE_PATHS.teachers, bounded);
    res.json({
      success: true,
      count: bounded.length,
      message: 'Master pengajar berhasil disimpan di server',
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal menyimpan master pengajar' });
  }
});

app.get('/api/schedules', (_req, res) => {
  const data = readJsonFile(FILE_PATHS.schedules, null);
  if (!data) {
    return res.json({
      exists: false,
      message: 'Belum ada jadwal tersimpan di server',
      schedules: [],
      locations: [],
      dictionary: null,
    });
  }
  res.json({ exists: true, ...data });
});

app.post('/api/schedules/sync', (req, res) => {
  try {
    const { schedules, locations, dictionary } = req.body || {};
    if (!Array.isArray(schedules)) {
      return res.status(400).json({ error: 'Payload schedules harus berupa array valid' });
    }

    const boundedSchedules = schedules.slice(0, 5000);
    const payload = {
      updatedAt: Date.now(),
      count: boundedSchedules.length,
      schedules: boundedSchedules,
      locations: Array.isArray(locations) ? locations.slice(0, 500) : [],
      dictionary: dictionary && typeof dictionary === 'object' ? dictionary : null,
    };

    writeJsonFile(FILE_PATHS.schedules, payload);

    res.json({
      success: true,
      count: boundedSchedules.length,
      timestamp: payload.updatedAt,
      message: 'Jadwal pembelajaran berhasil disimpan di server backend',
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal menyimpan jadwal di server' });
  }
});

// Tasks & Alarms Persistence API
app.get('/api/tasks', (_req, res) => {
  const data = readJsonFile(FILE_PATHS.tasks, {
    exists: false,
    tasks: [],
    alarms: [],
    updatedAt: null,
  });
  res.json({ exists: Boolean((data as any)?.updatedAt), ...data });
});

app.post('/api/tasks/sync', (req, res) => {
  try {
    const { tasks, alarms } = req.body || {};
    if (!Array.isArray(tasks) && !Array.isArray(alarms)) {
      return res.status(400).json({ error: 'Payload harus menyertakan array tasks atau alarms' });
    }
    const existing = readJsonFile<any>(FILE_PATHS.tasks, { tasks: [], alarms: [] });
    const payload = {
      updatedAt: Date.now(),
      tasks: Array.isArray(tasks) ? tasks.slice(0, 1000) : existing.tasks || [],
      alarms: Array.isArray(alarms) ? alarms.slice(0, 200) : existing.alarms || [],
    };
    writeJsonFile(FILE_PATHS.tasks, payload);
    res.json({
      success: true,
      tasksCount: payload.tasks.length,
      alarmsCount: payload.alarms.length,
      timestamp: payload.updatedAt,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal menyimpan tugas & alarm' });
  }
});

// Full Non-Secret Backend Backup Export
app.get('/api/backup/export', (_req, res) => {
  const snapshot = {
    exportedAt: new Date().toISOString(),
    version: 2,
    notes: readJsonFile(FILE_PATHS.notes, { count: 0, notes: [], updatedAt: null }),
    schedules: readJsonFile(FILE_PATHS.schedules, null),
    teachers: readJsonFile(FILE_PATHS.teachers, DEFAULT_SERVER_TEACHERS),
    tasksAlarms: readJsonFile(FILE_PATHS.tasks, { tasks: [], alarms: [], updatedAt: null }),
  };
  res.setHeader('Cache-Control', 'no-store');
  res.json(snapshot);
});

// ==========================================
// 3. WAHA CORS PROXY (SSRF HARDENED + RETRY) & WEBHOOK RECEIVER
// ==========================================

const ALLOWED_PROXY_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);
const IDEMPOTENT_RETRY_METHODS = new Set(['GET', 'HEAD']);
const TRANSIENT_HTTP_STATUSES = new Set([502, 503, 504]);
const MAX_PROXY_RESPONSE_BYTES = 10 * 1024 * 1024;
const MAX_WEBHOOK_PAYLOAD_BYTES = 64 * 1024;
const MAX_WEBHOOK_EVENTS = 200;

const WAHA_ALLOWED_HOSTS = new Set(
  (process.env.WAHA_ALLOWED_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
);

const ALWAYS_BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
]);

function extractMappedIpv4FromIpv6(ip: string): string | null {
  const lower = ip.toLowerCase().split('%')[0];
  const dottedMatch =
    lower.match(/^(?:0+:){0,5}ffff:(\d+\.\d+\.\d+\.\d+)$/i) ||
    lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (dottedMatch) return dottedMatch[1];

  const parts = lower.split('::');
  if (parts.length > 2) return null;
  const left = parts[0] ? parts[0].split(':').filter(Boolean) : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':').filter(Boolean) : [];
  if (parts.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;
  const hextets = [...left, ...Array(missing).fill('0'), ...right].map((h) => parseInt(h, 16));
  if (hextets.length !== 8 || hextets.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) {
    return null;
  }

  const isAllZeroPrefix = hextets.slice(0, 5).every((v) => v === 0);
  if (isAllZeroPrefix && (hextets[5] === 0xffff || hextets[5] === 0)) {
    const hi = hextets[6];
    const lo = hextets[7];
    if (hextets[5] === 0 && hi === 0 && (lo === 0 || lo === 1)) {
      return null;
    }
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

function isIpv4Blocked(
  ip: string,
  port: number,
  allowLocalWaha3000: boolean,
  explicitlyAllowed: boolean
): boolean {
  const octets = ip.split('.').map((o) => Number(o));
  if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
    return true;
  }
  const [a, b] = octets;

  if (a === 0 || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224) {
    return true;
  }

  if (a === 127) {
    if (port === PORT) return true;
    if (explicitlyAllowed) return false;
    return !(allowLocalWaha3000 && (port === 3000 || port === getCachedConfiguredWahaPort()));
  }

  const isRfc1918 = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  if (isRfc1918) {
    return !explicitlyAllowed;
  }

  return false;
}

function isIpBlocked(
  ip: string,
  port: number,
  allowLocalWaha3000: boolean,
  explicitlyAllowed: boolean
): boolean {
  const clean = ip.toLowerCase().split('%')[0];
  const ipVer = net.isIP(clean);
  if (ipVer === 4) {
    return isIpv4Blocked(clean, port, allowLocalWaha3000, explicitlyAllowed);
  }
  if (ipVer === 6) {
    const mappedV4 = extractMappedIpv4FromIpv6(clean);
    if (mappedV4) {
      return isIpv4Blocked(mappedV4, port, allowLocalWaha3000, explicitlyAllowed);
    }
    const normalized = clean.replace(/\b0+/g, '') || '::';
    if (clean === '::' || /^0(:0){7}$/.test(clean) || normalized === '::') {
      return true;
    }
    if (clean === '::1' || /^(0+:){7}0*1$/.test(clean)) {
      if (port === PORT) return true;
      if (explicitlyAllowed) return false;
      return !(allowLocalWaha3000 && (port === 3000 || port === getCachedConfiguredWahaPort()));
    }
    if (/^fe[89ab]/i.test(clean) || /^f[cd]/i.test(clean) || /^ff/i.test(clean)) {
      return true;
    }
    return false;
  }
  return true;
}

async function validateProxyTargetUrl(
  parsedUrl: URL
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return { ok: false, status: 400, error: 'Hanya protokol HTTP/HTTPS yang diizinkan' };
  }
  if (parsedUrl.username || parsedUrl.password) {
    return { ok: false, status: 400, error: 'URL tidak boleh menyertakan kredensial tersemat' };
  }

  const p = parsedUrl.pathname || '/';
  if (!p.startsWith('/api/') && p !== '/health' && p !== '/ping') {
    return {
      ok: false,
      status: 403,
      error: 'Path endpoint di luar API WAHA (/api/*) tidak diizinkan melalui proxy',
    };
  }

  const hostname = parsedUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const port = parsedUrl.port
    ? Number(parsedUrl.port)
    : parsedUrl.protocol === 'https:'
      ? 443
      : 80;
  const hostPort = `${hostname}:${port}`;
  const explicitlyAllowed = WAHA_ALLOWED_HOSTS.has(hostname) || WAHA_ALLOWED_HOSTS.has(hostPort);
  const allowLocalWaha3000 = !IS_CLOUD_RUN;

  if (ALWAYS_BLOCKED_HOSTNAMES.has(hostname)) {
    return { ok: false, status: 403, error: 'Akses ke host metadata internal diblokir (SSRF Guard).' };
  }

  if (hostname.endsWith('.internal') && !explicitlyAllowed) {
    const isLocalDockerWaha =
      hostname === 'host.docker.internal' &&
      allowLocalWaha3000 &&
      (port === 3000 || port === getCachedConfiguredWahaPort());
    if (!isLocalDockerWaha) {
      return { ok: false, status: 403, error: 'Akses ke host internal diblokir (SSRF Guard).' };
    }
  }

  if (net.isIP(hostname) !== 0) {
    if (isIpBlocked(hostname, port, allowLocalWaha3000, explicitlyAllowed)) {
      return {
        ok: false,
        status: 403,
        error: 'Target IP diblokir oleh kebijakan keamanan proxy (SSRF Guard).',
      };
    }
    return { ok: true };
  }

  if (
    hostname === 'host.docker.internal' &&
    allowLocalWaha3000 &&
    (port === 3000 || port === getCachedConfiguredWahaPort())
  ) {
    return { ok: true };
  }

  let resolvedAddresses: dns.LookupAddress[];
  try {
    resolvedAddresses = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  } catch {
    return { ok: false, status: 502, error: `Host WAHA "${hostname}" tidak dapat diresolusi.` };
  }

  if (!resolvedAddresses || resolvedAddresses.length === 0) {
    return {
      ok: false,
      status: 502,
      error: `Host WAHA "${hostname}" tidak memiliki alamat IP valid.`,
    };
  }

  for (const addr of resolvedAddresses) {
    if (isIpBlocked(addr.address, port, allowLocalWaha3000, explicitlyAllowed)) {
      return {
        ok: false,
        status: 403,
        error: 'Target proxy mengarah ke alamat jaringan privat/terlarang dan diblokir (SSRF Guard).',
      };
    }
  }

  return { ok: true };
}

async function readBoundedResponse(upstream: globalThis.Response, maxBytes: number): Promise<Buffer> {
  const declaredLength = Number(upstream.headers.get('content-length') || 0);
  if (declaredLength > maxBytes) {
    throw new Error('RESPONSE_TOO_LARGE');
  }
  if (!upstream.body) {
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('RESPONSE_TOO_LARGE');
    return buf;
  }

  const reader = upstream.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('RESPONSE_TOO_LARGE');
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks);
}

app.post('/api/waha-proxy', proxyRateLimiter, async (req, res) => {
  serverMetrics.wahaProxyCalls += 1;
  try {
    const {
      targetUrl,
      method = 'GET',
      headers = {},
      body,
      responseType,
      timeoutMs,
    } = req.body || {};

    if (!targetUrl || typeof targetUrl !== 'string') {
      return res.status(400).json({ error: 'targetUrl wajib diisi' });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(targetUrl);
    } catch {
      return res.status(400).json({ error: 'URL WAHA tidak valid' });
    }

    const upperMethod = String(method).toUpperCase();
    if (!ALLOWED_PROXY_METHODS.has(upperMethod)) {
      return res
        .status(405)
        .json({ error: `Metode HTTP ${upperMethod} tidak diizinkan oleh proxy` });
    }

    const validation = await validateProxyTargetUrl(parsedUrl);
    if (validation.ok === false) {
      return res.status(validation.status).json({ error: validation.error });
    }

    const rawTimeout = Number(timeoutMs);
    const effectiveTimeoutMs =
      Number.isFinite(rawTimeout) && rawTimeout >= 5000
        ? Math.min(55000, Math.round(rawTimeout))
        : 28000;

    const forwardHeaders: Record<string, string> = {};
    if (headers && typeof headers === 'object') {
      for (const [k, v] of Object.entries(headers)) {
        const lk = k.toLowerCase();
        if (
          typeof v === 'string' &&
          lk !== 'host' &&
          lk !== 'content-length' &&
          lk !== 'connection' &&
          lk !== 'keep-alive' &&
          lk !== 'transfer-encoding' &&
          lk !== 'cookie' &&
          lk !== 'x-forwarded-for'
        ) {
          forwardHeaders[k] = v;
        }
      }
    }

    const hasForwardBody = body !== undefined && !['GET', 'HEAD'].includes(upperMethod);
    const forwardBody = hasForwardBody
      ? typeof body === 'string'
        ? body
        : JSON.stringify(body)
      : undefined;

    if (
      hasForwardBody &&
      typeof body !== 'string' &&
      !Object.keys(forwardHeaders).some((k) => k.toLowerCase() === 'content-type')
    ) {
      forwardHeaders['Content-Type'] = 'application/json';
    }

    const canRetry = IDEMPOTENT_RETRY_METHODS.has(upperMethod);
    let upstream: globalThis.Response | null = null;
    let lastFetchErr: unknown = null;

    for (let attempt = 0; attempt <= (canRetry ? 1 : 0); attempt++) {
      try {
        upstream = await fetch(parsedUrl.toString(), {
          method: upperMethod,
          headers: forwardHeaders,
          body: forwardBody,
          redirect: 'manual',
          signal: AbortSignal.timeout(effectiveTimeoutMs),
        });
        if (canRetry && attempt === 0 && TRANSIENT_HTTP_STATUSES.has(upstream.status)) {
          serverMetrics.wahaProxyRetries += 1;
          await upstream.body?.cancel().catch(() => {});
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        break;
      } catch (fetchErr: any) {
        lastFetchErr = fetchErr;
        if (
          canRetry &&
          attempt === 0 &&
          fetchErr?.name !== 'TimeoutError' &&
          fetchErr?.name !== 'AbortError'
        ) {
          serverMetrics.wahaProxyRetries += 1;
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        throw fetchErr;
      }
    }

    if (!upstream) {
      throw lastFetchErr || new Error('Gagal menerima respons dari server WAHA.');
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      await upstream.body?.cancel().catch(() => {});
      return res.status(502).json({
        error: 'Server target mengembalikan redirect yang tidak diizinkan oleh kebijakan keamanan proxy.',
      });
    }

    if (upstream.status === 204) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(204).end();
    }

    const contentType = upstream.headers.get('content-type') || 'application/json';
    if (contentType.toLowerCase().includes('text/html')) {
      await upstream.body?.cancel().catch(() => {});
      return res.status(502).json({
        error: 'Server target WAHA mengembalikan HTML alih-alih JSON/media API yang valid.',
        errorKind: 'html_response',
      });
    }

    let payloadBuffer: Buffer;
    try {
      payloadBuffer = await readBoundedResponse(upstream, MAX_PROXY_RESPONSE_BYTES);
    } catch (err: any) {
      if (err?.message === 'RESPONSE_TOO_LARGE') {
        return res
          .status(502)
          .json({ error: 'Respons upstream WAHA melebihi batas maksimal 10MB.' });
      }
      throw err;
    }

    res.status(upstream.status);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');

    if (
      responseType === 'blob' ||
      /^(image|audio|video)\//i.test(contentType) ||
      contentType.toLowerCase().startsWith('application/octet-stream')
    ) {
      return res.send(payloadBuffer);
    }

    return res.send(payloadBuffer.toString('utf-8'));
  } catch (err: any) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return res.status(504).json({
        error: 'Koneksi proxy ke server WAHA timeout.',
      });
    }
    return res.status(502).json({
      error: err?.message || 'Gagal menghubungkan proxy ke server WAHA target',
    });
  }
});

function verifyWebhookHmac(req: express.Request): boolean {
  const webhookSecret = getEffectiveWahaWebhookSecret();
  if (!webhookSecret) return true;
  const headerSig = String(
    req.headers['x-webhook-hmac'] || req.headers['x-hub-signature-256'] || ''
  ).trim();
  if (!headerSig) return false;

  const rawBuf: Buffer =
    Buffer.isBuffer((req as any).rawBody)
      ? (req as any).rawBody
      : Buffer.from(JSON.stringify(req.body ?? {}), 'utf-8');

  const algorithmHeader = String(req.headers['x-webhook-hmac-algorithm'] || 'sha512').toLowerCase();
  const algo = algorithmHeader.includes('256') ? 'sha256' : 'sha512';
  const expectedHex = crypto.createHmac(algo, webhookSecret).update(rawBuf).digest('hex');
  const providedHex = headerSig.replace(/^sha(?:256|512)=/i, '').toLowerCase();

  try {
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(providedHex, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

app.post('/api/waha/webhook', webhookRateLimiter, (req, res) => {
  try {
    if (!verifyWebhookHmac(req)) {
      serverMetrics.webhookRejectedHmac += 1;
      return res.status(401).json({ error: 'Signature HMAC webhook WAHA tidak valid.' });
    }

    serverMetrics.webhookReceivedCount += 1;
    const existing = readJsonFile<any[]>(FILE_PATHS.wahaWebhookEvents, []);
    let storedPayload: unknown = req.body ?? null;

    const eventName =
      typeof (req.body as any)?.event === 'string' ? (req.body as any).event : 'unknown';
    const sessionName =
      typeof (req.body as any)?.session === 'string' ? (req.body as any).session : 'default';

    try {
      const serialized = JSON.stringify(storedPayload);
      if (serialized && Buffer.byteLength(serialized, 'utf-8') > MAX_WEBHOOK_PAYLOAD_BYTES) {
        storedPayload = {
          _truncated: true,
          originalBytes: Buffer.byteLength(serialized, 'utf-8'),
          event: eventName,
          session: sessionName,
          preview: serialized.slice(0, 4096),
        };
      }
    } catch {
      storedPayload = { _truncated: true, error: 'Unserializable webhook body' };
    }

    const eventEntry = {
      id: `wh-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      receivedAt: new Date().toISOString(),
      event: eventName,
      session: sessionName,
      payload: storedPayload,
    };
    const next = [eventEntry, ...(Array.isArray(existing) ? existing : [])].slice(
      0,
      MAX_WEBHOOK_EVENTS
    );
    writeJsonFile(FILE_PATHS.wahaWebhookEvents, next);
    void processWahaWebhookForAutomation(eventName, sessionName, req.body).catch((hookErr) => {
      console.warn('[AutomationDaemon] Webhook processing warning:', hookErr);
    });
    res.json({ received: true, id: eventEntry.id });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal memproses webhook WAHA' });
  }
});

app.get('/api/waha/webhook/events', (req, res) => {
  const allEvents = readJsonFile<any[]>(FILE_PATHS.wahaWebhookEvents, []);
  const eventFilter = typeof req.query.event === 'string' ? req.query.event.trim().toLowerCase() : '';
  const sessionFilter =
    typeof req.query.session === 'string' ? req.query.session.trim().toLowerCase() : '';
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(MAX_WEBHOOK_EVENTS, rawLimit) : MAX_WEBHOOK_EVENTS;

  let filtered = Array.isArray(allEvents) ? allEvents : [];
  if (eventFilter) {
    filtered = filtered.filter(
      (e) => String(e?.event || e?.payload?.event || '').toLowerCase() === eventFilter
    );
  }
  if (sessionFilter) {
    filtered = filtered.filter(
      (e) => String(e?.session || e?.payload?.session || '').toLowerCase() === sessionFilter
    );
  }
  const sliced = filtered.slice(0, limit);
  res.json({ success: true, count: sliced.length, total: filtered.length, events: sliced });
});

app.delete('/api/waha/webhook/events', (_req, res) => {
  try {
    writeJsonFile(FILE_PATHS.wahaWebhookEvents, []);
    res.json({ success: true, count: 0, events: [] });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Gagal membersihkan log webhook WAHA' });
  }
});

// ==========================================
// 4. CHROME EXTENSION PACKAGE DOWNLOAD API
// ==========================================

app.get('/api/extension/download', (_req, res) => {
  const candidatePaths = [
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
    path.join(process.cwd(), 'src-tauri/resources/extension/gowa-studio-chrome-extension.zip'),
    path.join(process.cwd(), 'dist/gowa-studio-extension.zip'),
    path.join(process.cwd(), 'public/gowa-studio-extension.zip'),
    path.join(process.cwd(), 'chrome-extension/gowa-studio-extension.zip'),
  ].filter(Boolean);

  for (const zipPath of candidatePaths) {
    if (fs.existsSync(zipPath)) {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="gowa-studio-chrome-extension.zip"'
      );
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return res.sendFile(zipPath);
    }
  }

  res.status(404).json({
    error: 'Paket ekstensi belum dibundel. Silakan jalankan npm run build untuk membuat berkas zip.',
  });
});

app.use('/api', createDesktopAndAutomationRouter());

// Unknown /api/* routes should return 404 JSON instead of SPA index.html
app.all('/api/*', (req, res) => {
  res.status(404).json({
    error: 'Endpoint API tidak ditemukan',
    path: req.path,
    requestId: (req as any).requestId,
  });
});

// Final Express error handler (never leaks raw stack traces or HTML on /api/*)
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  serverMetrics.apiErrors += 1;
  console.error(`[${(req as any).requestId || 'err'}] Unhandled Express error:`, err);
  if (res.headersSent) return;
  res.status(err?.status && Number.isInteger(err.status) ? err.status : 500).json({
    error: err?.message || 'Terjadi kesalahan internal pada server backend.',
    requestId: (req as any).requestId,
  });
});

// ==========================================
// 5. VITE MIDDLEWARE & STATIC ASSETS
// ==========================================

async function flushPendingWrites(): Promise<void> {
  try {
    await Promise.allSettled(Array.from(pendingFileWrites.values()));
  } catch {}
}

async function start() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    const assetsPath = path.join(distPath, 'assets');
    const indexHtmlPath = path.join(distPath, 'index.html');

    if (fs.existsSync(assetsPath)) {
      app.use(
        '/assets',
        express.static(assetsPath, {
          maxAge: '1y',
          immutable: true,
        })
      );
    }

    if (fs.existsSync(distPath)) {
      app.use(
        express.static(distPath, {
          index: false,
          setHeaders: (res, filePath) => {
            const normalized = filePath.replace(/\\/g, '/').toLowerCase();
            if (
              normalized.includes('/data/') ||
              normalized.includes('/icons/') ||
              normalized.endsWith('/theme-init.js')
            ) {
              res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
            } else {
              res.setHeader('Cache-Control', 'no-cache, must-revalidate');
            }
          },
        })
      );
    }

    app.get('*', (_req, res) => {
      if (!fs.existsSync(indexHtmlPath)) {
        return res.status(404).json({
          error: 'Frontend web statis belum tersedia (dist/index.html tidak ditemukan).',
        });
      }
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return res.sendFile(indexHtmlPath);
    });
  }

  const bindHost = process.env.GOWA_STUDIO_DESKTOP === '1' ? '127.0.0.1' : '0.0.0.0';
  const server = app.listen(PORT, bindHost, () => {
    console.log('=======================================================');
    console.log('GOWA STUDIO + WAHA GOWS BACKEND ENGINE ONLINE');
    console.log(`URL: http://${bindHost}:${PORT}`);
    console.log('Proxy WAHA: POST /api/waha-proxy | Webhook: /api/waha/webhook');
    console.log('Desktop Hub: /api/desktop/status | Automation: /api/automation/status');
    console.log('=======================================================');

    const engineCfg = loadDesktopEngineConfig();
    if (engineCfg.autoStartDaemon) {
      startAutomationDaemon();
    }
    if (process.env.GOWA_STUDIO_DESKTOP === '1' && engineCfg.autoStartEngine) {
      void startWahaEngine();
    }
  });

  let shuttingDown = false;
  const shutdown = async (signalName: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[${signalName}] Menghentikan server dengan aman...`);
    const forceTimer = setTimeout(() => {
      console.error('Shutdown timeout tercapai (8 detik), keluar paksa.');
      process.exit(1);
    }, 8000);
    forceTimer.unref();

    stopAutomationDaemon();
    await stopWahaEngine().catch(() => {});
    await flushPendingWrites();
    server.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
    // Proactively close idle HTTP keep-alive sockets (Node 18.2+/22) so shutdown completes promptly
    if (typeof (server as any).closeIdleConnections === 'function') {
      (server as any).closeIdleConnections();
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    console.error('[Backend] Unhandled Promise Rejection:', reason);
  });
}

export { app, flushPendingWrites, hashSecret, verifySecret, validateProxyTargetUrl };

if (process.env.DISABLE_SERVER_AUTOSTART !== '1') {
  start();
}
