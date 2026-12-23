/**
 * Clean REST Client for WAHA (WhatsApp HTTP API - devlikeapro/waha)
 */

import {
  WahaConfig,
  getWahaConfig,
  getApiBaseUrl,
  isDesktopTauriRuntime,
  isOnlineStaticOrExtensionRuntime,
  normalizeWahaBaseUrl,
  cleanWhatsAppNumber,
  formatWahaChatId,
  extractPhoneFromChatId,
} from './apiConfig';
import { safeJsonParse } from './security';

export type WahaConnectionState = 'checking' | 'connected' | 'auth_required' | 'offline';

export type WahaApiErrorKind =
  | 'auth'
  | 'not_found'
  | 'unprocessable'
  | 'network'
  | 'timeout'
  | 'html_response'
  | 'aborted'
  | 'server';

export function isWahaAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof WahaApiError && err.kind === 'aborted') return true;
  if (typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
    return true;
  }
  return false;
}

/**
 * Sleeps for `ms` milliseconds, resolving early with `false` if `signal` aborts.
 */
export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class WahaApiError extends Error {
  status: number;
  kind: WahaApiErrorKind;
  baseUrl: string;
  detail?: string;

  constructor(
    message: string,
    opts: {
      status: number;
      kind: WahaApiErrorKind;
      baseUrl: string;
      detail?: string;
    }
  ) {
    super(message);
    this.name = 'WahaApiError';
    this.status = opts.status;
    this.kind = opts.kind;
    this.baseUrl = opts.baseUrl;
    this.detail = opts.detail;
  }
}

export interface WahaConnectionCheckResult {
  state: Exclude<WahaConnectionState, 'checking'>;
  version: WahaServerVersion | null;
  sessions: WahaSession[];
  httpStatus?: number;
  errorMessage?: string;
}

export type WahaSessionStatus =
  | 'STOPPED'
  | 'STARTING'
  | 'SCAN_QR_CODE'
  | 'WORKING'
  | 'FAILED';

export interface WahaSessionMe {
  id?: string;
  pushName?: string;
  lid?: string;
}

export interface WahaWebhookConfig {
  url: string;
  events: string[];
  hmac?: { key?: string } | null;
  customHeaders?: Array<{ name: string; value: string }> | null;
}

export interface WahaSessionConfig {
  metadata?: Record<string, string>;
  proxy?: {
    server: string;
    username?: string;
    password?: string;
  } | null;
  webhooks?: WahaWebhookConfig[];
}

export interface WahaSession {
  name: string;
  status: WahaSessionStatus;
  me?: WahaSessionMe | null;
  config?: WahaSessionConfig;
  engine?: { engine?: string };
}

export interface WahaServerVersion {
  version?: string;
  engine?: string;
  tier?: string;
}

export interface WahaQrResult {
  format: 'image' | 'raw' | 'unavailable';
  dataUrl?: string;
  rawValue?: string;
  message?: string;
  reason?: 'starting' | 'timeout' | 'error';
}

export interface WahaScreenshotResult {
  format: 'image' | 'unavailable';
  dataUrl?: string;
  message?: string;
}

export interface WahaContact {
  id: string;
  number?: string;
  name?: string;
  pushname?: string;
  shortName?: string;
  isMe?: boolean;
  isUser?: boolean;
  isGroup?: boolean;
  isMyContact?: boolean;
  isBlocked?: boolean;
}

export interface WahaRawParticipant {
  id?: string | { _serialized?: string };
  JID?: string;
  PhoneNumber?: string;
  admin?: string | null;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
}

export interface WahaGroup {
  id: string;
  subject?: string;
  name?: string;
  description?: string;
  size?: number;
  participants?: WahaRawParticipant[];
  groupMetadata?: {
    subject?: string;
    participants?: WahaRawParticipant[];
  };
}

export interface WahaGroupParticipant {
  id: string;
  target: string;
  displayPhone: string;
  role: 'superadmin' | 'admin' | 'member';
}

export interface WahaChatOverview {
  id: string;
  name?: string;
  picture?: string | null;
  lastMessage?: {
    id?: string;
    timestamp?: number;
    from?: string;
    to?: string;
    body?: string;
    fromMe?: boolean;
    ackName?: string;
  };
}

export interface WahaChatMessage {
  id: string;
  timestamp?: number;
  from?: string;
  to?: string;
  fromMe?: boolean;
  body?: string;
  hasMedia?: boolean;
  media?: {
    url?: string;
    mimetype?: string;
    filename?: string;
  } | null;
  ack?: number;
  ackName?: string;
}

export interface WahaBase64Media {
  data: string; // Pure base64 or data URL (stripped automatically before WAHA request)
  mimetype: string;
  filename: string;
  sizeBytes?: number;
}

export interface WahaSendLog {
  id: string;
  session: string;
  chatId: string;
  phone: string;
  recipientName?: string;
  message: string;
  mediaType?: 'text' | 'image' | 'file' | 'video' | 'voice' | 'location' | 'poll' | 'vcard';
  mediaUrl?: string;
  mediaFilename?: string;
  status: 'sent' | 'failed';
  responseId?: string;
  error?: string;
  timestamp: number;
}

export interface WahaSendParams {
  session?: string;
  target: string;
  recipientName?: string;
  text: string;
  mediaUrl?: string;
  mediaFile?: WahaBase64Media;
  mediaType?: 'auto' | 'image' | 'file' | 'video' | 'voice';
  filename?: string;
  replyTo?: string;
  linkPreview?: boolean;
  simulateTyping?: boolean;
}

export interface WahaSendResult {
  success: boolean;
  chatId: string;
  messageId?: string;
  error?: string;
  raw?: unknown;
}

export interface WahaScheduledTarget {
  id: string;
  name: string;
  target: string;
  variables?: Record<string, string>;
}

export interface WahaScheduledJob {
  id: string;
  kind: 'single' | 'broadcast';
  session: string;
  title: string;
  scheduledAt: number;
  targets: WahaScheduledTarget[];
  messageTemplate: string;
  mediaUrl?: string;
  mediaFile?: WahaBase64Media;
  mediaType?: 'auto' | 'image' | 'file' | 'video' | 'voice';
  enableSpintax: boolean;
  enableSalt: boolean;
  simulateTyping: boolean;
  minDelaySec: number;
  maxDelaySec: number;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  sentCount: number;
  failedCount: number;
  lastError?: string;
  createdAt: number;
  executedAt?: number;
}

export interface WahaWebhookEventEntry {
  id: string;
  receivedAt: string;
  payload: any;
}

export const STORAGE_WAHA_SEND_LOGS_KEY = 'catatan_waha_send_logs_v1';
export const STORAGE_SCHEDULED_JOBS_KEY = 'catatan_waha_scheduled_jobs_v1';
const STORAGE_SEND_LOGS_KEY = STORAGE_WAHA_SEND_LOGS_KEY;
const MAX_STORED_LOGS = 300;
const MAX_SCHEDULED_JOBS = 50;
const MAX_LOG_MESSAGE_LEN = 2000;

let cachedSendLogs: WahaSendLog[] | null = null;
let cachedSendLogsRaw: string | null | undefined = undefined;
let cachedScheduledJobs: WahaScheduledJob[] | null = null;
let cachedScheduledJobsRaw: string | null | undefined = undefined;

function cloneScheduledJobs(jobs: WahaScheduledJob[]): WahaScheduledJob[] {
  return jobs.map((j) => ({
    ...j,
    targets: Array.isArray(j.targets) ? [...j.targets] : [],
  }));
}

function persistSendLogsToStorage(logs: WahaSendLog[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const serialized = JSON.stringify(logs);
    localStorage.setItem(STORAGE_SEND_LOGS_KEY, serialized);
    cachedSendLogsRaw = serialized;
    cachedSendLogs = logs;
  } catch {
    // Fallback if storage quota is tight
    try {
      const compactList = logs.slice(0, 100);
      const compact = JSON.stringify(compactList);
      localStorage.setItem(STORAGE_SEND_LOGS_KEY, compact);
      cachedSendLogsRaw = compact;
      cachedSendLogs = compactList;
    } catch {}
  }
}

export function getWahaSendLogs(): WahaSendLog[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_SEND_LOGS_KEY);
    if (raw === cachedSendLogsRaw && cachedSendLogs !== null) {
      return [...cachedSendLogs];
    }
    if (!raw) {
      cachedSendLogsRaw = null;
      cachedSendLogs = [];
      return [];
    }
    const parsed = safeJsonParse(raw);
    const resolved = Array.isArray(parsed) ? parsed : [];
    cachedSendLogsRaw = raw;
    cachedSendLogs = resolved;
    return [...resolved];
  } catch {
    cachedSendLogsRaw = null;
    cachedSendLogs = [];
    return [];
  }
}

export function appendWahaSendLog(entry: Omit<WahaSendLog, 'id' | 'timestamp'>): WahaSendLog[] {
  const current = getWahaSendLogs();
  const safeMessage =
    entry.message.length > MAX_LOG_MESSAGE_LEN
      ? `${entry.message.slice(0, MAX_LOG_MESSAGE_LEN)}...`
      : entry.message;

  const nextEntry: WahaSendLog = {
    ...entry,
    message: safeMessage,
    id: `waha-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };
  const updated = [nextEntry, ...current].slice(0, MAX_STORED_LOGS);
  cachedSendLogs = updated;
  persistSendLogsToStorage(updated);
  return [...updated];
}

export function clearWahaSendLogs(): void {
  cachedSendLogs = [];
  cachedSendLogsRaw = null;
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_SEND_LOGS_KEY);
  } catch {}
}

export function getWahaScheduledJobs(): WahaScheduledJob[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_SCHEDULED_JOBS_KEY);
    if (raw === cachedScheduledJobsRaw && cachedScheduledJobs !== null) {
      return cloneScheduledJobs(cachedScheduledJobs);
    }
    if (!raw) {
      cachedScheduledJobsRaw = null;
      cachedScheduledJobs = [];
      return [];
    }
    const parsed = safeJsonParse(raw);
    const resolved: WahaScheduledJob[] = Array.isArray(parsed) ? parsed : [];
    cachedScheduledJobsRaw = raw;
    cachedScheduledJobs = resolved;
    return cloneScheduledJobs(resolved);
  } catch {
    cachedScheduledJobsRaw = null;
    cachedScheduledJobs = [];
    return [];
  }
}

export function saveWahaScheduledJobs(jobs: WahaScheduledJob[]): { ok: boolean; strippedMedia?: boolean } {
  if (typeof localStorage === 'undefined') return { ok: true };
  const capped = jobs.slice(0, MAX_SCHEDULED_JOBS);
  try {
    const serialized = JSON.stringify(capped);
    localStorage.setItem(STORAGE_SCHEDULED_JOBS_KEY, serialized);
    cachedScheduledJobsRaw = serialized;
    cachedScheduledJobs = capped;
    return { ok: true };
  } catch {
    // Fallback if Base64 attachment exceeded localStorage quota
    try {
      const compact = capped.map((j) => ({ ...j, mediaFile: undefined }));
      const compactSerialized = JSON.stringify(compact);
      localStorage.setItem(STORAGE_SCHEDULED_JOBS_KEY, compactSerialized);
      cachedScheduledJobsRaw = compactSerialized;
      cachedScheduledJobs = compact;
      return { ok: true, strippedMedia: true };
    } catch {
      return { ok: false };
    }
  }
}

function resolveValidWahaTarget(rawTarget: string | number): {
  valid: boolean;
  chatId: string;
  logPhone: string;
} {
  const trimmed = String(rawTarget ?? '').trim();
  if (!trimmed || /^status@broadcast$/i.test(trimmed)) {
    return { valid: false, chatId: trimmed, logPhone: trimmed };
  }

  const jidMatch = /^([^@\s]+)@(g\.us|c\.us|lid|newsletter|s\.whatsapp\.net)$/i.exec(trimmed);
  if (jidMatch) {
    const localPart = jidMatch[1];
    const domainRaw = jidMatch[2].toLowerCase();
    const domain = domainRaw === 's.whatsapp.net' ? 'c.us' : domainRaw;

    if (domain === 'g.us') {
      const validGroup = /^[0-9-]{5,48}$/.test(localPart);
      const chatId = `${localPart}@g.us`;
      return { valid: validGroup, chatId, logPhone: chatId };
    }

    if (domain === 'lid' || domain === 'newsletter') {
      const validJid = localPart.length >= 4;
      const chatId = `${localPart}@${domain}`;
      return { valid: validJid, chatId, logPhone: chatId };
    }

    const digits = cleanWhatsAppNumber(localPart);
    const validPhone = /^\d{6,20}$/.test(digits);
    const chatId = `${digits}@c.us`;
    return { valid: validPhone, chatId, logPhone: digits || trimmed };
  }

  const chatId = formatWahaChatId(trimmed);
  const cleanPhone = extractPhoneFromChatId(chatId);
  const validPhone = /^\d{6,20}$/.test(cleanPhone);
  return { valid: validPhone, chatId, logPhone: cleanPhone || trimmed };
}

function isWahaPlusOrEngineLimitationText(text: string): boolean {
  return /waha\s*plus|plus\s*version|only\s+in\s+(?:waha\s+)?plus|available\s+in\s+(?:waha\s+)?plus|not\s+available\s+in\s+core|not\s+implemented|not\s+supported\s+by\s+engine|engine\s+does\s+not\s+support|unsupported\s+engine/i.test(
    text
  );
}

function buildFriendlyWahaError(
  status: number,
  bodyText: string,
  baseUrl: string,
  viaProxy = false,
  endpointPath = ''
): WahaApiError {
  let detail = '';
  let parsedObj: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(bodyText);
    if (parsed && typeof parsed === 'object') {
      parsedObj = parsed as Record<string, unknown>;
    }
    const rawDetail = parsed?.message || parsed?.error || parsed?.detail || '';
    detail = Array.isArray(rawDetail) ? rawDetail.join(', ') : String(rawDetail || '');
  } catch {
    detail = bodyText.slice(0, 180);
  }

  const cleanEndpoint = endpointPath ? endpointPath.split('?')[0] : '';
  const endpointHint = cleanEndpoint ? ` pada ${cleanEndpoint}` : '';
  const isRichEndpoint =
    /\/api\/(?:sendPoll|sendVoice|sendVideo|sendContactVcard|reaction|screenshot)/i.test(
      cleanEndpoint
    );

  if (status === 408 || status === 504) {
    return new WahaApiError(
      `Timeout menghubungi server WAHA (${baseUrl}, HTTP ${status}). ${detail || 'Periksa koneksi atau status layanan.'}`,
      { status, kind: 'timeout', baseUrl, detail: detail || undefined }
    );
  }

  if (status === 502 && parsedObj?.errorKind === 'html_response') {
    return new WahaApiError(
      detail ||
        `Server ${baseUrl} mengembalikan HTML alih-alih JSON WAHA API. Periksa Base URL WAHA Anda.`,
      { status, kind: 'html_response', baseUrl, detail: detail || undefined }
    );
  }

  if (status === 502 || status === 503) {
    return new WahaApiError(
      `Layanan server WAHA (${baseUrl}) sedang tidak tersedia sementara / cold-start (HTTP ${status}). ${detail || 'Coba beberapa detik lagi.'}`,
      { status, kind: 'server', baseUrl, detail: detail || undefined }
    );
  }

  if (status === 429) {
    return new WahaApiError(
      `Terlalu banyak permintaan ke server WAHA (HTTP 429). ${detail || 'Tunggu sebentar sebelum mencoba lagi.'}`,
      { status, kind: 'server', baseUrl, detail: detail || undefined }
    );
  }

  if (
    viaProxy &&
    status === 403 &&
    parsedObj &&
    typeof parsedObj.error === 'string' &&
    parsedObj.statusCode === undefined
  ) {
    return new WahaApiError(
      `Permintaan melalui proxy ditolak (HTTP 403): ${detail || 'Host target diblokir oleh kebijakan keamanan proxy.'}`,
      { status, kind: 'network', baseUrl, detail: detail || undefined }
    );
  }

  if (status === 401 || status === 403) {
    return new WahaApiError(
      `API Key WAHA tidak valid atau belum diisi (HTTP ${status}). ${detail || 'Periksa X-Api-Key di Pengaturan Server.'}`,
      { status, kind: 'auth', baseUrl, detail: detail || undefined }
    );
  }
  if (status === 404) {
    return new WahaApiError(
      `Session atau endpoint tidak ditemukan (HTTP ${status}${endpointHint}). ${detail || 'Periksa nama session atau dukungan endpoint layanan WAHA.'}`,
      { status, kind: 'not_found', baseUrl, detail: detail || undefined }
    );
  }
  if (status === 501) {
    return new WahaApiError(
      `Fitur memerlukan WAHA Plus atau belum didukung oleh engine server WAHA saat ini (HTTP 501${endpointHint}). ${detail || 'Gunakan WAHA Plus atau engine yang mendukung endpoint ini.'}`,
      { status, kind: 'unprocessable', baseUrl, detail: detail || undefined }
    );
  }
  if (status === 422) {
    if (isWahaPlusOrEngineLimitationText(detail)) {
      return new WahaApiError(
        `Fitur memerlukan WAHA Plus atau tidak didukung oleh engine WAHA aktif (HTTP 422${endpointHint}): ${detail}`,
        { status, kind: 'unprocessable', baseUrl, detail: detail || undefined }
      );
    }
    if (isRichEndpoint) {
      return new WahaApiError(
        `Permintaan ditolak WAHA (422${endpointHint}): ${detail || 'Pastikan perangkat berstatus WORKING dan fitur didukung oleh server (beberapa fitur seperti Poll/Voice/Video/vCard memerlukan WAHA Plus atau engine yang kompatibel).'}`,
        { status, kind: 'unprocessable', baseUrl, detail: detail || undefined }
      );
    }
    return new WahaApiError(
      `Permintaan ditolak WAHA (422): ${detail || 'Pastikan status perangkat sudah Terhubung sebelum memanggil endpoint ini.'}`,
      { status, kind: 'unprocessable', baseUrl, detail: detail || undefined }
    );
  }
  return new WahaApiError(
    `WAHA Error HTTP ${status} (${baseUrl}): ${detail || 'Permintaan gagal'}`,
    { status, kind: 'server', baseUrl, detail: detail || undefined }
  );
}

function looksLikeHtmlDocument(text: string): boolean {
  return /^\s*(<!doctype\s+html|<html[\s>])/i.test(text);
}

interface WahaRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  responseType?: 'json' | 'blob' | 'text';
  signal?: AbortSignal;
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const seconds = Number(headerVal.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(4000, Math.round(seconds * 1000));
  }
  return null;
}

async function wahaRequest<T = any>(
  endpointPath: string,
  options: WahaRequestOptions = {},
  overrideConfig?: Partial<WahaConfig>
): Promise<T> {
  const cfg = { ...getWahaConfig(), ...overrideConfig };
  const baseUrl = normalizeWahaBaseUrl(cfg.baseUrl || '', '');
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new WahaApiError('URL Server WAHA harus diawali http:// atau https://', {
      status: 0,
      kind: 'network',
      baseUrl,
    });
  }

  if (options.signal?.aborted) {
    throw new WahaApiError('Permintaan dibatalkan.', {
      status: 0,
      kind: 'aborted',
      baseUrl,
    });
  }

  const targetUrl = `${baseUrl}${endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`}`;
  const method = options.method || 'GET';
  const reqHeaders: Record<string, string> = {
    Accept: options.responseType === 'blob' ? 'image/png, application/json' : 'application/json',
    ...options.headers,
  };

  if (cfg.apiKey) {
    reqHeaders['X-Api-Key'] = cfg.apiKey;
  }
  if (options.body !== undefined && !reqHeaders['Content-Type']) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  const defaultTimeoutMs = cfg.useProxy ? 26000 : 20000;
  const effectiveTimeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  // Safe transient retry ONLY for idempotent GET requests (never retry POST/send endpoints)
  const maxAttempts = method === 'GET' ? 3 : 1;
  const TRANSIENT_STATUSES = new Set([429, 502, 503, 504]);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeoutMs);

    const onCallerAbort = () => controller.abort();
    if (options.signal) {
      options.signal.addEventListener('abort', onCallerAbort, { once: true });
    }

    try {
      let response: Response | undefined;
      let usedProxy = Boolean(cfg.useProxy);

      if (cfg.useProxy) {
        const apiBase = getApiBaseUrl();
        const canFallbackDirect = isOnlineStaticOrExtensionRuntime() || isDesktopTauriRuntime();
        let shouldFallbackDirect = false;
        try {
          response = await fetch(`${apiBase}/api/waha-proxy`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              targetUrl,
              method,
              headers: reqHeaders,
              body: options.body,
              responseType: options.responseType || 'json',
              timeoutMs: effectiveTimeoutMs,
            }),
            signal: controller.signal,
          });
          const proxyCt = (response.headers.get('content-type') || '').toLowerCase();
          if (canFallbackDirect) {
            if (proxyCt.includes('text/html') || response.status === 404 || response.status === 405) {
              shouldFallbackDirect = true;
            } else if (response.status === 403) {
              const cloneText = await response.clone().text().catch(() => '');
              const parsed403 = safeJsonParse<Record<string, unknown>>(cloneText);
              if (parsed403 && typeof parsed403.error === 'string' && parsed403.statusCode === undefined) {
                shouldFallbackDirect = true;
              }
            }
          }
        } catch (proxyErr) {
          if (canFallbackDirect && !controller.signal.aborted) {
            shouldFallbackDirect = true;
          } else {
            throw proxyErr;
          }
        }

        if (shouldFallbackDirect || !response) {
          await response?.body?.cancel().catch(() => {});
          usedProxy = false;
          response = await fetch(targetUrl, {
            method,
            headers: reqHeaders,
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
            signal: controller.signal,
          });
        }
      } else {
        response = await fetch(targetUrl, {
          method,
          headers: reqHeaders,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: controller.signal,
        });
      }

      // Detect proxy-reported html_response on HTTP 502 immediately so it is never retried 3x
      let preReadErrorText: string | null = null;
      let isProxyHtmlResponse = false;
      if (usedProxy && response.status === 502) {
        const ct = (response.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json')) {
          preReadErrorText = await response.text().catch(() => '');
          const parsed502 = safeJsonParse<Record<string, unknown>>(preReadErrorText);
          if (parsed502?.errorKind === 'html_response') {
            isProxyHtmlResponse = true;
          }
        }
      }

      // Transient GET retry (e.g. Cloud Run 503 cold-start / brief upstream restart)
      if (
        !isProxyHtmlResponse &&
        attempt < maxAttempts &&
        TRANSIENT_STATUSES.has(response.status) &&
        !options.signal?.aborted
      ) {
        const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
        const baseBackoff = attempt === 1 ? 450 : 1100;
        const backoffMs = retryAfterMs ?? baseBackoff + Math.floor(Math.random() * 250);
        // Consume/cancel body to release socket before retrying
        if (preReadErrorText === null) {
          await response.text().catch(() => '');
        }
        clearTimeout(timer);
        if (options.signal) options.signal.removeEventListener('abort', onCallerAbort);
        const slept = await sleepAbortable(backoffMs, options.signal);
        if (!slept) {
          throw new WahaApiError('Permintaan dibatalkan.', {
            status: 0,
            kind: 'aborted',
            baseUrl,
          });
        }
        continue;
      }

      const contentType = response.headers.get('content-type') || '';

      if (contentType.includes('text/html')) {
        throw new WahaApiError(
          usedProxy
            ? 'Endpoint /api/waha-proxy mengembalikan HTML (bukan backend Node.js). Matikan "Mode Proxy Server" di tab API & Server jika membuka dari hosting online.'
            : `Server ${baseUrl} mengembalikan HTML alih-alih JSON WAHA API. Periksa Base URL WAHA Anda.`,
          { status: response.status, kind: 'html_response', baseUrl }
        );
      }

      if (!response.ok) {
        const text = preReadErrorText ?? (await response.text().catch(() => ''));
        throw buildFriendlyWahaError(response.status, text, baseUrl, usedProxy, endpointPath);
      }

      if (options.responseType === 'blob') {
        if (contentType.includes('application/json')) {
          return (await response.json()) as T;
        }
        const blob = await response.blob();
        if (blob.type && blob.type.includes('text/html')) {
          throw new WahaApiError('Respons gambar WAHA berupa HTML, bukan gambar/JSON.', {
            status: response.status,
            kind: 'html_response',
            baseUrl,
          });
        }
        return blob as unknown as T;
      }

      if (options.responseType === 'text') {
        return (await response.text()) as unknown as T;
      }

      if (response.status === 204) {
        return {} as T;
      }

      if (contentType.includes('application/json')) {
        const jsonText = await response.text();
        if (!jsonText.trim()) return {} as T;
        return JSON.parse(jsonText) as T;
      }

      const text = await response.text();
      if (!text.trim()) return {} as T;
      if (looksLikeHtmlDocument(text)) {
        throw new WahaApiError(
          usedProxy
            ? 'Proxy server tidak aktif (respons HTML SPA). Matikan "Mode Proxy Server" di tab API & Server.'
            : `Respons server ${baseUrl} berupa HTML, bukan WAHA REST API.`,
          { status: response.status, kind: 'html_response', baseUrl }
        );
      }
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new WahaApiError(`Respons WAHA bukan JSON valid: ${text.slice(0, 120)}`, {
          status: response.status,
          kind: 'server',
          baseUrl,
        });
      }
    } catch (err: any) {
      if (err instanceof WahaApiError) {
        throw err;
      }
      if (err?.name === 'AbortError') {
        if (options.signal?.aborted && !timedOut) {
          throw new WahaApiError('Permintaan dibatalkan.', {
            status: 0,
            kind: 'aborted',
            baseUrl,
          });
        }
        const timeoutSec = Math.round(effectiveTimeoutMs / 1000);
        throw new WahaApiError(
          `Timeout menghubungi server WAHA (${baseUrl}) — melebihi ${timeoutSec} dtk. Periksa koneksi atau status layanan.`,
          { status: 0, kind: 'timeout', baseUrl }
        );
      }
      if (err instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(err?.message || '')) {
        if (attempt < maxAttempts && !options.signal?.aborted) {
          clearTimeout(timer);
          if (options.signal) options.signal.removeEventListener('abort', onCallerAbort);
          const backoffMs = (attempt === 1 ? 450 : 1100) + Math.floor(Math.random() * 250);
          const slept = await sleepAbortable(backoffMs, options.signal);
          if (!slept) {
            throw new WahaApiError('Permintaan dibatalkan.', {
              status: 0,
              kind: 'aborted',
              baseUrl,
            });
          }
          continue;
        }
        throw new WahaApiError(
          `Gagal terhubung ke ${baseUrl}. Kemungkinan server tidak aktif, URL salah, atau terblokir CORS browser (aktifkan WHATSAPP_CORS=true di server WAHA Anda).`,
          { status: 0, kind: 'network', baseUrl }
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (options.signal) {
        options.signal.removeEventListener('abort', onCallerAbort);
      }
    }
  }

  throw new WahaApiError(`Gagal menghubungi server WAHA (${baseUrl}) setelah beberapa percobaan.`, {
    status: 0,
    kind: 'network',
    baseUrl,
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca data biner dari WAHA'));
    reader.readAsDataURL(blob);
  });
}

// ============================================================================
// SERVER & VERSION
// ============================================================================

const VERSION_CACHE_TTL_MS = 5 * 60 * 1000;
const serverVersionCache = new Map<string, { value: WahaServerVersion; ts: number }>();

function getVersionCacheKey(cfg?: Partial<WahaConfig>): string {
  const merged = { ...getWahaConfig(), ...cfg };
  return `${merged.baseUrl.trim().replace(/\/+$/, '')}|${merged.apiKey || ''}|${Boolean(merged.useProxy)}`;
}

export async function getWahaServerVersion(
  cfg?: Partial<WahaConfig>,
  opts?: { useCache?: boolean; signal?: AbortSignal }
): Promise<WahaServerVersion> {
  const cacheKey = getVersionCacheKey(cfg);
  if (opts?.useCache) {
    const cached = serverVersionCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < VERSION_CACHE_TTL_MS) {
      return cached.value;
    }
  }

  let res: WahaServerVersion;
  try {
    res = await wahaRequest<WahaServerVersion>(
      '/api/server/version',
      { timeoutMs: 15000, signal: opts?.signal },
      cfg
    );
  } catch (err: any) {
    if (isWahaAbortError(err)) throw err;
    if (err instanceof WahaApiError && err.kind === 'auth') {
      serverVersionCache.delete(cacheKey);
      throw err;
    }
    // Some older WAHA builds expose /api/version instead of /api/server/version
    const is404 =
      err instanceof WahaApiError ? err.status === 404 : String(err?.message || '').includes('404');
    if (is404) {
      res = await wahaRequest<WahaServerVersion>(
        '/api/version',
        { timeoutMs: 15000, signal: opts?.signal },
        cfg
      );
    } else {
      throw err;
    }
  }

  if (!res || typeof res !== 'object' || (!('version' in res) && !('engine' in res) && !('tier' in res))) {
    throw new Error('Respons endpoint versi bukan berasal dari server WAHA yang valid.');
  }
  if (serverVersionCache.size >= 25) {
    const now = Date.now();
    for (const [k, entry] of serverVersionCache) {
      if (now - entry.ts >= VERSION_CACHE_TTL_MS) {
        serverVersionCache.delete(k);
      }
    }
    if (serverVersionCache.size >= 25) {
      const oldestKey = serverVersionCache.keys().next().value;
      if (oldestKey !== undefined) serverVersionCache.delete(oldestKey);
    }
  }
  serverVersionCache.set(cacheKey, { value: res, ts: Date.now() });
  return res;
}

export async function getWahaServerStatus(
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  uptime?: number;
  version?: string;
  engine?: string;
  tier?: string;
  raw?: Record<string, unknown>;
  error?: string;
}> {
  try {
    const rawRes = await wahaRequest<Record<string, unknown>>(
      '/api/server/status',
      { timeoutMs: 12000, signal },
      cfg
    );
    const raw = rawRes && typeof rawRes === 'object' ? rawRes : {};
    let uptime: number | undefined;
    if (typeof raw.uptime === 'number' && Number.isFinite(raw.uptime)) {
      uptime = raw.uptime;
    } else if (typeof raw.startTimestamp === 'number' && Number.isFinite(raw.startTimestamp)) {
      const startMs = raw.startTimestamp < 1e12 ? raw.startTimestamp * 1000 : raw.startTimestamp;
      uptime = Math.max(0, Date.now() - startMs);
    }

    let version = typeof raw.version === 'string' ? raw.version : undefined;
    let engine = typeof raw.engine === 'string' ? raw.engine : undefined;
    let tier = typeof raw.tier === 'string' ? raw.tier : undefined;

    if (!version || !engine || !tier) {
      try {
        const ver = await getWahaServerVersion(cfg, { useCache: true, signal });
        version = version || ver.version;
        engine = engine || ver.engine;
        tier = tier || ver.tier;
      } catch {
        // Status endpoint already succeeded; version enrichment is best-effort
      }
    }

    return { ok: true, uptime, version, engine, tier, raw };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { ok: false, error: 'Permintaan dibatalkan' };
    }
    if (err instanceof WahaApiError && err.kind === 'auth') {
      return { ok: false, error: err.message };
    }
    // Graceful Core/older-build fallback to /api/server/version
    try {
      const ver = await getWahaServerVersion(cfg, { useCache: false, signal });
      return {
        ok: true,
        version: ver.version,
        engine: ver.engine,
        tier: ver.tier,
        raw: ver as unknown as Record<string, unknown>,
      };
    } catch (fallbackErr: any) {
      return {
        ok: false,
        error:
          fallbackErr?.message ||
          err?.message ||
          'Gagal memeriksa status server WAHA.',
      };
    }
  }
}

export async function diagnoseWahaConnection(
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaConnectionCheckResult> {
  const cacheKey = getVersionCacheKey(cfg);
  const [verResult, sessionsResult] = await Promise.allSettled([
    getWahaServerVersion(cfg, { useCache: true, signal }),
    listWahaSessions(true, cfg, signal),
  ]);

  const verErr = verResult.status === 'rejected' ? verResult.reason : null;
  const sessErr = sessionsResult.status === 'rejected' ? sessionsResult.reason : null;

  if (isWahaAbortError(verErr) || isWahaAbortError(sessErr)) {
    throw verErr || sessErr;
  }

  const version = verResult.status === 'fulfilled' ? verResult.value : null;
  const sessions = sessionsResult.status === 'fulfilled' ? sessionsResult.value : [];

  const isAuthError = (err: unknown): err is WahaApiError =>
    err instanceof WahaApiError && err.kind === 'auth';

  const authErr = isAuthError(sessErr) ? sessErr : isAuthError(verErr) ? verErr : null;
  if (authErr) {
    serverVersionCache.delete(cacheKey);
    return {
      state: 'auth_required',
      version: null,
      sessions: [],
      httpStatus: authErr.status,
      errorMessage: authErr.message,
    };
  }

  // Only consider connected when /api/sessions actually succeeded (version alone may be unauthenticated/cached)
  if (sessionsResult.status === 'fulfilled') {
    return {
      state: 'connected',
      version,
      sessions,
    };
  }

  const primaryErr = sessErr || verErr;
  const httpStatus = primaryErr instanceof WahaApiError ? primaryErr.status : undefined;
  const errorMessage =
    primaryErr instanceof Error
      ? primaryErr.message
      : String(primaryErr || 'Tidak dapat menghubungi server WAHA.');

  return {
    state: 'offline',
    version: null,
    sessions: [],
    httpStatus,
    errorMessage,
  };
}

export interface WahaHealthCheckResult {
  ok: boolean;
  state: Exclude<WahaConnectionState, 'checking'>;
  latencyMs: number;
  version: WahaServerVersion | null;
  activeSessions: number;
  totalSessions: number;
  httpStatus?: number;
  error?: string;
}

/**
 * Lightweight WAHA server health & latency probe built on top of diagnoseWahaConnection.
 */
export async function checkWahaHealth(
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaHealthCheckResult> {
  const startedAt = Date.now();
  const diag = await diagnoseWahaConnection(cfg, signal);
  const latencyMs = Math.max(0, Date.now() - startedAt);
  const activeSessions = diag.sessions.filter((s) => s.status === 'WORKING').length;

  return {
    ok: diag.state === 'connected',
    state: diag.state,
    latencyMs,
    version: diag.version,
    activeSessions,
    totalSessions: diag.sessions.length,
    httpStatus: diag.httpStatus,
    error: diag.errorMessage,
  };
}

// ============================================================================
// SESSIONS LIFECYCLE (MULTI-DEVICE)
// ============================================================================

export async function listWahaSessions(
  includeStopped = true,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSession[]> {
  const res = await wahaRequest<WahaSession[] | { sessions?: WahaSession[] }>(
    `/api/sessions?all=${includeStopped ? 'true' : 'false'}`,
    { timeoutMs: 25000, signal },
    cfg
  );
  if (Array.isArray(res)) return res;
  if (res && typeof res === 'object' && Array.isArray(res.sessions)) return res.sessions;
  throw new Error('Format respons /api/sessions tidak valid.');
}

export async function getWahaSession(
  session: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal,
  timeoutMs = 25000
): Promise<WahaSession> {
  return await wahaRequest<WahaSession>(
    `/api/sessions/${encodeURIComponent(session)}`,
    { timeoutMs, signal },
    cfg
  );
}

export async function getWahaSessionMe(
  session: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSessionMe | null> {
  const activeSession = session?.trim() || cfg?.session || getWahaConfig().session || 'default';
  const encoded = encodeURIComponent(activeSession);

  const normalizeMe = (data: unknown): WahaSessionMe | null => {
    if (!data || typeof data !== 'object') return null;
    const obj = data as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id : undefined;
    const pushName = typeof obj.pushName === 'string' ? obj.pushName : undefined;
    const lid = typeof obj.lid === 'string' ? obj.lid : undefined;
    if (!id && !pushName && !lid) return null;
    return { id, pushName, lid };
  };

  try {
    const res = await wahaRequest<WahaSessionMe>(
      `/api/${encoded}/me`,
      { timeoutMs: 12000, signal },
      cfg
    );
    return normalizeMe(res);
  } catch (err: any) {
    if (isWahaAbortError(err)) return null;
    if (err instanceof WahaApiError && (err.status === 404 || err.status === 405)) {
      try {
        const alt = await wahaRequest<WahaSessionMe>(
          `/api/sessions/${encoded}/me`,
          { timeoutMs: 12000, signal },
          cfg
        );
        return normalizeMe(alt);
      } catch (altErr: any) {
        if (isWahaAbortError(altErr)) return null;
        try {
          const sess = await getWahaSession(activeSession, cfg, signal, 12000);
          return normalizeMe(sess?.me);
        } catch {
          return null;
        }
      }
    }
    return null;
  }
}

export async function createWahaSession(
  name: string,
  config?: WahaSessionConfig,
  start = true,
  cfg?: Partial<WahaConfig>
): Promise<WahaSession> {
  return await wahaRequest<WahaSession>(
    '/api/sessions',
    {
      method: 'POST',
      body: {
        name: name.trim() || 'default',
        start,
        config: config || {},
      },
      timeoutMs: 45000,
    },
    cfg
  );
}

/**
 * Updates WAHA session config safely by merging existing metadata/proxy/webhooks
 * instead of overwriting other session fields.
 */
export async function updateWahaSession(
  session: string,
  config: WahaSessionConfig,
  cfg?: Partial<WahaConfig>
): Promise<WahaSession> {
  let existingConfig: WahaSessionConfig = {};
  try {
    const current = await getWahaSession(session, cfg);
    if (current?.config && typeof current.config === 'object') {
      existingConfig = current.config;
    }
  } catch {
    // Proceed even if session metadata fetch fails
  }

  const mergedConfig: WahaSessionConfig = {
    ...existingConfig,
    ...config,
  };

  return await wahaRequest<WahaSession>(
    `/api/sessions/${encodeURIComponent(session)}`,
    {
      method: 'PUT',
      body: { config: mergedConfig },
    },
    cfg
  );
}

export async function startWahaSession(
  session: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSession> {
  return await wahaRequest<WahaSession>(
    `/api/sessions/${encodeURIComponent(session)}/start`,
    { method: 'POST', timeoutMs: 45000, signal },
    cfg
  );
}

export async function stopWahaSession(session: string, cfg?: Partial<WahaConfig>): Promise<WahaSession> {
  return await wahaRequest<WahaSession>(
    `/api/sessions/${encodeURIComponent(session)}/stop`,
    { method: 'POST', timeoutMs: 35000 },
    cfg
  );
}

export async function restartWahaSession(
  session: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSession> {
  return await wahaRequest<WahaSession>(
    `/api/sessions/${encodeURIComponent(session)}/restart`,
    { method: 'POST', timeoutMs: 45000, signal },
    cfg
  );
}

export async function logoutWahaSession(session: string, cfg?: Partial<WahaConfig>): Promise<unknown> {
  return await wahaRequest(
    `/api/sessions/${encodeURIComponent(session)}/logout`,
    { method: 'POST', timeoutMs: 45000 },
    cfg
  );
}

export async function deleteWahaSession(session: string, cfg?: Partial<WahaConfig>): Promise<unknown> {
  return await wahaRequest(
    `/api/sessions/${encodeURIComponent(session)}`,
    { method: 'DELETE', timeoutMs: 45000 },
    cfg
  );
}

// ============================================================================
// AUTHENTICATION: REAL QR CODE, 8-DIGIT PAIRING CODE & TROUBLESHOOT SCREENSHOT
// ============================================================================

export async function getWahaQrCode(
  session: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaQrResult> {
  try {
    const res = await wahaRequest<Blob | { mimetype?: string; data?: string; value?: string }>(
      `/api/${encodeURIComponent(session)}/auth/qr`,
      {
        headers: { Accept: 'application/json' },
        responseType: 'blob',
        timeoutMs: 25000,
        signal,
      },
      cfg
    );

    if (res instanceof Blob) {
      if (res.size === 0) {
        return { format: 'unavailable', reason: 'error', message: 'QR Code kosong dari WAHA.' };
      }
      const dataUrl = await blobToDataUrl(res);
      return { format: 'image', dataUrl };
    }

    if (res && typeof res === 'object') {
      if (res.data) {
        const mime = res.mimetype || 'image/png';
        const dataUrl = res.data.startsWith('data:') ? res.data : `data:${mime};base64,${res.data}`;
        return { format: 'image', dataUrl };
      }
      if (res.value) {
        return { format: 'raw', rawValue: res.value };
      }
    }

    return { format: 'unavailable', reason: 'error', message: 'Format respons QR WAHA tidak dikenali.' };
  } catch (err: any) {
    if (isWahaAbortError(err)) throw err;
    if (err instanceof WahaApiError && err.status === 422) {
      const detailText = `${err.detail || ''} ${err.message || ''}`;
      if (/STARTING/i.test(detailText)) {
        return {
          format: 'unavailable',
          reason: 'starting',
          message: 'Session WAHA sedang memulai ulang / menyinkronkan perangkat, menunggu QR siap...',
        };
      }
    }
    if (err instanceof WahaApiError && err.kind === 'timeout') {
      return {
        format: 'unavailable',
        reason: 'timeout',
        message: err.message,
      };
    }
    return {
      format: 'unavailable',
      reason: 'error',
      message: err?.message || 'QR belum tersedia. Pastikan status session SCAN_QR_CODE.',
    };
  }
}

export async function requestWahaPairingCode(
  session: string,
  phoneNumber: string,
  cfg?: Partial<WahaConfig>
): Promise<{ code: string }> {
  const clean = cleanWhatsAppNumber(phoneNumber);
  if (!clean || clean.length < 9) {
    throw new Error('Nomor WhatsApp tidak valid untuk Pairing Code (gunakan format 628xxx).');
  }
  return await wahaRequest<{ code: string }>(
    `/api/${encodeURIComponent(session)}/auth/request-code`,
    {
      method: 'POST',
      body: { phoneNumber: clean },
      timeoutMs: 30000,
    },
    cfg
  );
}

export async function getWahaSessionScreenshot(
  session: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaScreenshotResult> {
  try {
    const res = await wahaRequest<Blob | { mimetype?: string; data?: string }>(
      `/api/screenshot?session=${encodeURIComponent(session)}`,
      {
        headers: { Accept: 'image/png, application/json' },
        responseType: 'blob',
        timeoutMs: 20000,
        signal,
      },
      cfg
    );

    if (res instanceof Blob) {
      if (res.size === 0) {
        return { format: 'unavailable', message: 'Screenshot kosong dari WAHA.' };
      }
      const dataUrl = await blobToDataUrl(res);
      return { format: 'image', dataUrl };
    }

    if (res && typeof res === 'object' && res.data) {
      const mime = res.mimetype || 'image/png';
      const dataUrl = res.data.startsWith('data:') ? res.data : `data:${mime};base64,${res.data}`;
      return { format: 'image', dataUrl };
    }

    return { format: 'unavailable', message: 'Format screenshot WAHA tidak dikenali.' };
  } catch (err: any) {
    if (isWahaAbortError(err)) throw err;
    return {
      format: 'unavailable',
      message:
        err?.message ||
        'Screenshot tidak tersedia (endpoint /api/screenshot memerlukan driver browser seperti WEBJS, bukan NOWEB).',
    };
  }
}

// ============================================================================
// CONTACTS, NUMBER CHECKER & GROUPS + PARTICIPANTS EXTRACTION
// ============================================================================

export async function checkWahaNumberExists(
  phone: string,
  session?: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<{ numberExists: boolean; chatId?: string; cleanPhone: string }> {
  const cleanPhone = cleanWhatsAppNumber(phone);
  if (!cleanPhone || cleanPhone.length < 8) {
    return { numberExists: false, cleanPhone };
  }
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<{ numberExists?: boolean; chatId?: string }>(
    `/api/contacts/check-exists?phone=${encodeURIComponent(cleanPhone)}&session=${encodeURIComponent(activeSession)}`,
    { signal },
    cfg
  );
  return {
    numberExists: Boolean(res?.numberExists),
    chatId: res?.chatId,
    cleanPhone,
  };
}

export async function getWahaContacts(
  session?: string,
  limit = 200,
  offset = 0,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaContact[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<WahaContact[] | { contacts?: WahaContact[] }>(
    `/api/contacts/all?session=${encodeURIComponent(activeSession)}&limit=${limit}&offset=${offset}&sortBy=name&sortOrder=asc`,
    { signal },
    cfg
  );
  const rawList = Array.isArray(res) ? res : Array.isArray(res?.contacts) ? res.contacts : [];
  return rawList.filter((c) => c && c.id && !c.isMe && c.id !== 'status@broadcast');
}

export async function getWahaGroups(
  session?: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaGroup[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<WahaGroup[] | Record<string, WahaGroup>>(
    `/api/${encodeURIComponent(activeSession)}/groups`,
    { signal },
    cfg
  );
  if (Array.isArray(res)) return res;
  if (res && typeof res === 'object') {
    return Object.values(res).filter((g): g is WahaGroup => Boolean(g && g.id));
  }
  return [];
}

export async function getWahaGroupDetails(
  groupId: string,
  session?: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaGroup> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest<WahaGroup>(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}`,
    { signal },
    cfg
  );
}

export function extractWahaGroupParticipants(group: WahaGroup): WahaGroupParticipant[] {
  const raw = group.participants || group.groupMetadata?.participants || [];
  if (!Array.isArray(raw)) return [];

  const seen = new Set<string>();
  const list: WahaGroupParticipant[] = [];

  for (const p of raw) {
    if (!p) continue;
    const rawId =
      typeof p.id === 'string'
        ? p.id
        : p.id?._serialized || p.JID || p.PhoneNumber || '';
    if (!rawId) continue;

    const cleanId = String(rawId).trim();
    const phoneDigits = p.PhoneNumber
      ? cleanWhatsAppNumber(p.PhoneNumber)
      : cleanId.endsWith('@lid')
      ? ''
      : cleanWhatsAppNumber(extractPhoneFromChatId(cleanId));

    const target = phoneDigits && phoneDigits.length >= 6 ? phoneDigits : cleanId;
    if (!target || seen.has(target)) continue;
    seen.add(target);

    const displayPhone = phoneDigits && phoneDigits.length >= 6 ? `+${phoneDigits}` : cleanId;
    const isSuper = Boolean(p.isSuperAdmin || p.admin === 'superadmin');
    const isAdm = Boolean(p.isAdmin || p.admin === 'admin');

    list.push({
      id: cleanId,
      target,
      displayPhone,
      role: isSuper ? 'superadmin' : isAdm ? 'admin' : 'member',
    });
  }

  return list;
}

export async function refreshWahaGroups(
  session?: string,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/refresh`,
    { method: 'POST' },
    cfg
  );
}

export async function getWahaGroupInviteCode(
  session: string,
  groupId: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<{ ok: boolean; inviteCode?: string; inviteUrl?: string; error?: string }> {
  const activeSession = session?.trim() || cfg?.session || getWahaConfig().session || 'default';
  const cleanGroupId = String(groupId || '').trim();
  if (!cleanGroupId) {
    return { ok: false, error: 'Group ID wajib diisi.' };
  }

  try {
    const rawText = await wahaRequest<string>(
      `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(cleanGroupId)}/invite-code`,
      { responseType: 'text', timeoutMs: 15000, signal },
      cfg
    );

    let extracted = '';
    const trimmed = String(rawText || '').trim();
    if (trimmed) {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === 'string') {
          extracted = parsed.trim();
        } else if (parsed && typeof parsed === 'object') {
          extracted = String(
            parsed.inviteCode || parsed.code || parsed.inviteUrl || parsed.url || ''
          ).trim();
        }
      } catch {
        extracted = trimmed.replace(/^["']|["']$/g, '').trim();
      }
    }

    if (!extracted) {
      return { ok: false, error: 'Kode undangan grup tidak tersedia dari WAHA.' };
    }

    const codeOnly = extracted.replace(/^https?:\/\/chat\.whatsapp\.com\//i, '').trim();
    const inviteUrl = /^https?:\/\//i.test(extracted)
      ? extracted
      : `https://chat.whatsapp.com/${codeOnly}`;

    return {
      ok: true,
      inviteCode: codeOnly,
      inviteUrl,
    };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { ok: false, error: 'Permintaan dibatalkan' };
    }
    return {
      ok: false,
      error:
        err?.message ||
        'Gagal mengambil link undangan grup (pastikan Anda adalah admin grup).',
    };
  }
}

export async function getWahaContactAbout(
  session: string,
  contactId: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<{ ok: boolean; about?: string; error?: string }> {
  const activeSession = session?.trim() || cfg?.session || getWahaConfig().session || 'default';
  const cleanTarget = String(contactId || '').trim();
  if (!cleanTarget) {
    return { ok: false, error: 'Contact ID wajib diisi.' };
  }
  const formattedId = formatWahaChatId(cleanTarget);

  try {
    const res = await wahaRequest<{ about?: string | null } | string>(
      `/api/contacts/about?contactId=${encodeURIComponent(formattedId)}&session=${encodeURIComponent(activeSession)}`,
      { timeoutMs: 12000, signal },
      cfg
    );
    const about =
      typeof res === 'string'
        ? res
        : typeof res?.about === 'string'
        ? res.about
        : '';
    return { ok: true, about };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { ok: false, error: 'Permintaan dibatalkan' };
    }
    return {
      ok: false,
      error: err?.message || 'Gagal mengambil info bio/about kontak.',
    };
  }
}

export async function getWahaContactProfilePic(
  session: string,
  contactId: string,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<{ ok: boolean; profilePictureURL?: string | null; error?: string }> {
  const activeSession = session?.trim() || cfg?.session || getWahaConfig().session || 'default';
  const cleanTarget = String(contactId || '').trim();
  if (!cleanTarget) {
    return { ok: false, profilePictureURL: null, error: 'Contact ID wajib diisi.' };
  }
  const formattedId = formatWahaChatId(cleanTarget);

  try {
    const res = await wahaRequest<{
      profilePictureURL?: string | null;
      profilePictureUrl?: string | null;
      url?: string | null;
    }>(
      `/api/contacts/profile-picture?contactId=${encodeURIComponent(formattedId)}&session=${encodeURIComponent(activeSession)}`,
      { timeoutMs: 12000, signal },
      cfg
    );
    const picUrl = res?.profilePictureURL ?? res?.profilePictureUrl ?? res?.url ?? null;
    return { ok: true, profilePictureURL: picUrl || null };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { ok: false, profilePictureURL: null, error: 'Permintaan dibatalkan' };
    }
    return {
      ok: false,
      profilePictureURL: null,
      error: err?.message || 'Gagal mengambil foto profil kontak.',
    };
  }
}

// ============================================================================
// CHATS OVERVIEW & MESSAGE HISTORY (INBOX)
// ============================================================================

export async function getWahaChatsOverview(
  session?: string,
  limit = 30,
  offset = 0,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaChatOverview[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<WahaChatOverview[] | { chats?: WahaChatOverview[] }>(
    `/api/${encodeURIComponent(activeSession)}/chats/overview?limit=${limit}&offset=${offset}`,
    { signal },
    cfg
  );
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.chats)) return res.chats;
  return [];
}

export async function getWahaChatMessages(
  chatId: string,
  session?: string,
  limit = 30,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaChatMessage[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<WahaChatMessage[] | { messages?: WahaChatMessage[] }>(
    `/api/${encodeURIComponent(activeSession)}/chats/${encodeURIComponent(chatId)}/messages?limit=${limit}&downloadMedia=false`,
    { signal },
    cfg
  );
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.messages)) return res.messages;
  return [];
}

// ============================================================================
// WEBHOOK EVENTS VIEWER (COMPANION EXPRESS BACKEND)
// ============================================================================

export async function getWahaWebhookEvents(signal?: AbortSignal): Promise<{
  supported: boolean;
  events: WahaWebhookEventEntry[];
  message?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const onCallerAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new WahaApiError('Permintaan dibatalkan.', { status: 0, kind: 'aborted', baseUrl: '' });
    }
    signal.addEventListener('abort', onCallerAbort, { once: true });
  }

  try {
    const apiBase = getApiBaseUrl();
    const resp = await fetch(`${apiBase}/api/waha/webhook/events`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        supported: false,
        events: [],
        message: 'Endpoint pemantau webhook hanya tersedia saat menjalankan backend Node.js pendamping.',
      };
    }
    if (!resp.ok) {
      return { supported: false, events: [], message: `HTTP ${resp.status}` };
    }
    const data = await resp.json();
    return {
      supported: true,
      events: Array.isArray(data?.events) ? data.events : [],
    };
  } catch (err: any) {
    if (signal?.aborted) {
      throw new WahaApiError('Permintaan dibatalkan.', { status: 0, kind: 'aborted', baseUrl: '' });
    }
    return {
      supported: false,
      events: [],
      message: 'Backend pemantau webhook tidak terdeteksi pada runtime ini.',
    };
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onCallerAbort);
    }
  }
}

export async function clearWahaWebhookEvents(): Promise<boolean> {
  try {
    const apiBase = getApiBaseUrl();
    const resp = await fetch(`${apiBase}/api/waha/webhook/events`, {
      method: 'DELETE',
    });
    return resp.ok;
  } catch {
    return false;
  }
}

// ============================================================================
// MESSAGING: SEND TEXT, IMAGE, FILE, VIDEO, VOICE, LOCATION, POLL, VCARD + PRESENCE
// ============================================================================

function inferMediaKindAndMime(
  url: string,
  hint?: 'auto' | 'image' | 'file' | 'video' | 'voice'
): {
  kind: 'image' | 'file' | 'video' | 'voice';
  mimetype: string;
  filename: string;
} {
  const cleanUrl = url.split('?')[0].split('#')[0];
  const filename = cleanUrl.split('/').pop() || 'attachment';
  const ext = (filename.split('.').pop() || '').toLowerCase();

  const imageExts: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
  };

  const videoExts: Record<string, string> = {
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
    m4v: 'video/mp4',
    '3gp': 'video/3gpp',
  };

  const voiceExts: Record<string, string> = {
    ogg: 'audio/ogg; codecs=opus',
    opus: 'audio/ogg; codecs=opus',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
  };

  if (hint === 'image' || ((!hint || hint === 'auto') && ext in imageExts)) {
    return {
      kind: 'image',
      mimetype: imageExts[ext] || 'image/jpeg',
      filename: filename.includes('.') ? filename : 'image.jpg',
    };
  }

  if (hint === 'video' || ((!hint || hint === 'auto') && ext in videoExts)) {
    return {
      kind: 'video',
      mimetype: videoExts[ext] || 'video/mp4',
      filename: filename.includes('.') ? filename : 'video.mp4',
    };
  }

  if (hint === 'voice' || ((!hint || hint === 'auto') && ext in voiceExts)) {
    return {
      kind: 'voice',
      mimetype: voiceExts[ext] || 'audio/ogg; codecs=opus',
      filename: filename.includes('.') ? filename : 'voice.ogg',
    };
  }

  const docMimes: Record<string, string> = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    csv: 'text/csv',
    txt: 'text/plain',
    zip: 'application/zip',
    mp4: 'video/mp4',
  };

  return {
    kind: 'file',
    mimetype: docMimes[ext] || 'application/octet-stream',
    filename,
  };
}

function stripBase64DataUrlPrefix(rawData: string): string {
  return String(rawData || '').replace(/^data:[^;]+;base64,/i, '').trim();
}

export async function readFileAsWahaBase64(file: File): Promise<WahaBase64Media> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const base64 = stripBase64DataUrlPrefix(result);
      if (!base64) {
        reject(new Error('File kosong atau gagal dikonversi ke Base64.'));
        return;
      }
      resolve({
        data: base64,
        mimetype: file.type || 'application/octet-stream',
        filename: file.name || 'attachment',
        sizeBytes: file.size,
      });
    };
    reader.onerror = () => reject(new Error('Gagal membaca berkas dari perangkat'));
    reader.readAsDataURL(file);
  });
}

export async function sendWahaTyping(
  session: string,
  chatId: string,
  isTyping: boolean,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  try {
    await wahaRequest(
      isTyping ? '/api/startTyping' : '/api/stopTyping',
      {
        method: 'POST',
        body: { session, chatId },
        timeoutMs: 5000,
      },
      cfg
    );
  } catch {
    // Non-fatal: typing indicator may not be supported across all engines
  }
}

export async function sendWahaMessage(
  params: WahaSendParams,
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSendResult> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  const resolvedTarget = resolveValidWahaTarget(params.target);
  const { chatId, logPhone } = resolvedTarget;

  if (signal?.aborted) {
    return { success: false, chatId, error: 'Pengiriman dibatalkan' };
  }

  if (!resolvedTarget.valid) {
    const err = 'Nomor tujuan atau Chat ID WhatsApp tidak valid';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      recipientName: params.recipientName,
      message: params.text,
      mediaType: 'text',
      status: 'failed',
      error: err,
    });
    return { success: false, chatId, error: err };
  }

  const mediaFile = params.mediaFile && params.mediaFile.data ? params.mediaFile : null;
  const mediaUrl = params.mediaUrl?.trim();
  const hasUrlMedia = !mediaFile && Boolean(mediaUrl && /^https?:\/\//i.test(mediaUrl));
  const replyTo = params.replyTo?.trim() || undefined;

  let resolvedKind: 'text' | 'image' | 'file' | 'video' | 'voice' = 'text';
  let resolvedFilename: string | undefined;
  let filePayload: { url?: string; data?: string; mimetype: string; filename: string } | null = null;

  if (mediaFile) {
    const mimeLower = (mediaFile.mimetype || '').toLowerCase();
    if (params.mediaType === 'image' || ((!params.mediaType || params.mediaType === 'auto') && mimeLower.startsWith('image/'))) {
      resolvedKind = 'image';
    } else if (params.mediaType === 'video' || ((!params.mediaType || params.mediaType === 'auto') && mimeLower.startsWith('video/'))) {
      resolvedKind = 'video';
    } else if (params.mediaType === 'voice' || ((!params.mediaType || params.mediaType === 'auto') && mimeLower.startsWith('audio/'))) {
      resolvedKind = 'voice';
    } else {
      resolvedKind = 'file';
    }
    resolvedFilename = params.filename || mediaFile.filename;
    const defaultMime =
      resolvedKind === 'image'
        ? 'image/jpeg'
        : resolvedKind === 'video'
        ? 'video/mp4'
        : resolvedKind === 'voice'
        ? 'audio/ogg; codecs=opus'
        : 'application/octet-stream';
    filePayload = {
      mimetype: mediaFile.mimetype || defaultMime,
      filename: resolvedFilename,
      data: stripBase64DataUrlPrefix(mediaFile.data),
    };
  } else if (hasUrlMedia && mediaUrl) {
    const meta = inferMediaKindAndMime(mediaUrl, params.mediaType);
    resolvedKind = meta.kind;
    resolvedFilename = params.filename || meta.filename;
    filePayload = {
      url: mediaUrl,
      mimetype: meta.mimetype,
      filename: resolvedFilename,
    };
  }

  try {
    if (params.simulateTyping) {
      await sendWahaTyping(session, chatId, true, cfg);
      const completed = await sleepAbortable(650, signal);
      if (!completed) {
        void sendWahaTyping(session, chatId, false, cfg);
        return { success: false, chatId, error: 'Pengiriman dibatalkan' };
      }
    }

    let rawResp: any;
    if (filePayload && resolvedKind !== 'text') {
      const endpoint =
        resolvedKind === 'image'
          ? '/api/sendImage'
          : resolvedKind === 'video'
          ? '/api/sendVideo'
          : resolvedKind === 'voice'
          ? '/api/sendVoice'
          : '/api/sendFile';

      const mediaBody: Record<string, unknown> = {
        session,
        chatId,
        file: filePayload,
      };
      if (resolvedKind !== 'voice') {
        mediaBody.caption = params.text || '';
      }
      if (replyTo) {
        mediaBody.reply_to = replyTo;
      }

      try {
        rawResp = await wahaRequest(
          endpoint,
          {
            method: 'POST',
            body: mediaBody,
            signal,
          },
          cfg
        );
      } catch (mediaErr: any) {
        // Graceful WAHA Core/Plus fallback when /api/sendVideo or /api/sendVoice is unimplemented (404/405/501) or gated by Plus tier (422)
        const isUnsupportedEndpoint =
          (resolvedKind === 'video' || resolvedKind === 'voice') &&
          mediaErr instanceof WahaApiError &&
          (mediaErr.status === 404 ||
            mediaErr.status === 405 ||
            mediaErr.status === 501 ||
            (mediaErr.status === 422 &&
              isWahaPlusOrEngineLimitationText(`${mediaErr.detail || ''} ${mediaErr.message || ''}`)));

        if (isUnsupportedEndpoint && !signal?.aborted) {
          rawResp = await wahaRequest(
            '/api/sendFile',
            {
              method: 'POST',
              body: {
                session,
                chatId,
                file: filePayload,
                caption: params.text || '',
                ...(replyTo ? { reply_to: replyTo } : {}),
              },
              signal,
            },
            cfg
          );
        } else {
          throw mediaErr;
        }
      }
    } else {
      rawResp = await wahaRequest(
        '/api/sendText',
        {
          method: 'POST',
          body: {
            session,
            chatId,
            text: params.text,
            linkPreview: params.linkPreview ?? true,
            ...(replyTo ? { reply_to: replyTo } : {}),
          },
          signal,
        },
        cfg
      );
    }

    if (params.simulateTyping) {
      void sendWahaTyping(session, chatId, false, cfg);
    }

    const messageId = rawResp?.id?._serialized || rawResp?.id || rawResp?.key?.id || '';

    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      recipientName: params.recipientName,
      message: params.text || (resolvedFilename ? `[Lampiran: ${resolvedFilename}]` : ''),
      mediaType: resolvedKind,
      mediaUrl: hasUrlMedia ? mediaUrl : undefined,
      mediaFilename: mediaFile ? resolvedFilename : undefined,
      status: 'sent',
      responseId: typeof messageId === 'string' ? messageId : undefined,
    });

    return {
      success: true,
      chatId,
      messageId: typeof messageId === 'string' ? messageId : undefined,
      raw: rawResp,
    };
  } catch (err: any) {
    if (params.simulateTyping) {
      void sendWahaTyping(session, chatId, false, cfg);
    }

    if (isWahaAbortError(err)) {
      return {
        success: false,
        chatId,
        error: 'Pengiriman dibatalkan',
      };
    }

    const errorMsg = err?.message || 'Gagal mengirim pesan melalui WAHA API';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      recipientName: params.recipientName,
      message: params.text || (resolvedFilename ? `[Lampiran: ${resolvedFilename}]` : ''),
      mediaType: resolvedKind,
      mediaUrl: hasUrlMedia ? mediaUrl : undefined,
      mediaFilename: mediaFile ? resolvedFilename : undefined,
      status: 'failed',
      error: errorMsg,
    });

    return {
      success: false,
      chatId,
      error: errorMsg,
    };
  }
}

export async function sendWahaSeen(
  params: { session?: string; chatId: string; messageId?: string; participant?: string },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<{ ok: boolean; error?: string }> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  const rawChat = String(params.chatId || '').trim();
  if (!rawChat) {
    return { ok: false, error: 'Chat ID wajib diisi.' };
  }
  const chatId = formatWahaChatId(rawChat);

  try {
    await wahaRequest(
      '/api/sendSeen',
      {
        method: 'POST',
        body: {
          session,
          chatId,
          ...(params.messageId?.trim() ? { messageId: params.messageId.trim() } : {}),
          ...(params.participant?.trim() ? { participant: params.participant.trim() } : {}),
        },
        timeoutMs: 10000,
        signal,
      },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { ok: false, error: 'Permintaan dibatalkan' };
    }
    return { ok: false, error: err?.message || 'Gagal menandai pesan telah dibaca (sendSeen).' };
  }
}

export async function sendWahaReaction(
  params: { session?: string; messageId: string; reaction: string },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<{ ok: boolean; error?: string }> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  const messageId = String(params.messageId || '').trim();
  if (!messageId) {
    return { ok: false, error: 'Message ID wajib diisi untuk mengirim reaksi.' };
  }

  try {
    await wahaRequest(
      '/api/reaction',
      {
        method: 'PUT',
        body: {
          session,
          messageId,
          reaction: params.reaction ?? '',
        },
        timeoutMs: 12000,
        signal,
      },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { ok: false, error: 'Permintaan dibatalkan' };
    }
    return { ok: false, error: err?.message || 'Gagal mengirim reaksi emoji melalui WAHA.' };
  }
}

export async function sendWahaLocation(
  params: {
    session?: string;
    phone: string;
    latitude: number;
    longitude: number;
    title?: string;
    replyTo?: string;
  },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSendResult> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  const resolvedTarget = resolveValidWahaTarget(params.phone);
  const { chatId, logPhone } = resolvedTarget;
  const label = params.title?.trim()
    ? `[Lokasi] ${params.title.trim()} (${params.latitude}, ${params.longitude})`
    : `[Lokasi] ${params.latitude}, ${params.longitude}`;

  if (signal?.aborted) {
    return { success: false, chatId, error: 'Pengiriman dibatalkan' };
  }

  if (!resolvedTarget.valid) {
    const err = 'Nomor tujuan atau Chat ID WhatsApp tidak valid';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'location',
      status: 'failed',
      error: err,
    });
    return { success: false, chatId, error: err };
  }

  if (!Number.isFinite(params.latitude) || !Number.isFinite(params.longitude)) {
    const err = 'Koordinat latitude/longitude lokasi tidak valid';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'location',
      status: 'failed',
      error: err,
    });
    return { success: false, chatId, error: err };
  }

  const replyTo = params.replyTo?.trim() || undefined;

  try {
    const rawResp = await wahaRequest(
      '/api/sendLocation',
      {
        method: 'POST',
        body: {
          session,
          chatId,
          latitude: params.latitude,
          longitude: params.longitude,
          ...(params.title?.trim() ? { title: params.title.trim() } : {}),
          ...(replyTo ? { reply_to: replyTo } : {}),
        },
        signal,
      },
      cfg
    );

    const messageId = rawResp?.id?._serialized || rawResp?.id || rawResp?.key?.id || '';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'location',
      status: 'sent',
      responseId: typeof messageId === 'string' ? messageId : undefined,
    });

    return {
      success: true,
      chatId,
      messageId: typeof messageId === 'string' ? messageId : undefined,
      raw: rawResp,
    };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { success: false, chatId, error: 'Pengiriman dibatalkan' };
    }
    const errorMsg = err?.message || 'Gagal mengirim lokasi melalui WAHA API';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'location',
      status: 'failed',
      error: errorMsg,
    });
    return { success: false, chatId, error: errorMsg };
  }
}

export async function sendWahaPoll(
  params: {
    session?: string;
    phone: string;
    name: string;
    options: string[];
    multipleAnswers?: boolean;
    replyTo?: string;
  },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSendResult> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  const resolvedTarget = resolveValidWahaTarget(params.phone);
  const { chatId, logPhone } = resolvedTarget;
  const cleanName = String(params.name || '').trim();
  const cleanOptions = (Array.isArray(params.options) ? params.options : [])
    .map((o) => String(o || '').trim())
    .filter(Boolean);
  const label = `[Polling] ${cleanName || '(Tanpa Judul)'} (${cleanOptions.join(', ')})`;

  if (signal?.aborted) {
    return { success: false, chatId, error: 'Pengiriman dibatalkan' };
  }

  if (!resolvedTarget.valid) {
    const err = 'Nomor tujuan atau Chat ID WhatsApp tidak valid';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'poll',
      status: 'failed',
      error: err,
    });
    return { success: false, chatId, error: err };
  }

  if (!cleanName || cleanOptions.length < 2) {
    const err = 'Polling membutuhkan judul dan minimal 2 pilihan jawaban.';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'poll',
      status: 'failed',
      error: err,
    });
    return { success: false, chatId, error: err };
  }

  const replyTo = params.replyTo?.trim() || undefined;

  try {
    const rawResp = await wahaRequest(
      '/api/sendPoll',
      {
        method: 'POST',
        body: {
          session,
          chatId,
          poll: {
            name: cleanName,
            options: cleanOptions,
            multipleAnswers: Boolean(params.multipleAnswers),
          },
          ...(replyTo ? { reply_to: replyTo } : {}),
        },
        signal,
      },
      cfg
    );

    const messageId = rawResp?.id?._serialized || rawResp?.id || rawResp?.key?.id || '';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'poll',
      status: 'sent',
      responseId: typeof messageId === 'string' ? messageId : undefined,
    });

    return {
      success: true,
      chatId,
      messageId: typeof messageId === 'string' ? messageId : undefined,
      raw: rawResp,
    };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { success: false, chatId, error: 'Pengiriman dibatalkan' };
    }
    const errorMsg = err?.message || 'Gagal mengirim polling melalui WAHA API';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'poll',
      status: 'failed',
      error: errorMsg,
    });
    return { success: false, chatId, error: errorMsg };
  }
}

export async function sendWahaContactVcard(
  params: {
    session?: string;
    phone: string;
    contacts: Array<{ fullName: string; phoneNumber: string; organization?: string }>;
    replyTo?: string;
  },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSendResult> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  const resolvedTarget = resolveValidWahaTarget(params.phone);
  const { chatId, logPhone } = resolvedTarget;

  const formattedContacts = (Array.isArray(params.contacts) ? params.contacts : [])
    .map((c) => {
      const fullName = String(c?.fullName || '').trim();
      const digits = cleanWhatsAppNumber(c?.phoneNumber || '');
      const organization = c?.organization?.trim() || undefined;
      if (!fullName || !digits || digits.length < 6) return null;
      return {
        fullName,
        whatsappId: digits,
        phoneNumber: c.phoneNumber.trim().startsWith('+') ? c.phoneNumber.trim() : `+${digits}`,
        ...(organization ? { organization } : {}),
      };
    })
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const label = `[Kontak vCard] ${formattedContacts.map((c) => c.fullName).join(', ') || '(Kosong)'}`;

  if (signal?.aborted) {
    return { success: false, chatId, error: 'Pengiriman dibatalkan' };
  }

  if (!resolvedTarget.valid) {
    const err = 'Nomor tujuan atau Chat ID WhatsApp tidak valid';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'vcard',
      status: 'failed',
      error: err,
    });
    return { success: false, chatId, error: err };
  }

  if (formattedContacts.length === 0) {
    const err = 'Minimal 1 kontak dengan nama dan nomor valid diperlukan.';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'vcard',
      status: 'failed',
      error: err,
    });
    return { success: false, chatId, error: err };
  }

  const replyTo = params.replyTo?.trim() || undefined;

  try {
    const rawResp = await wahaRequest(
      '/api/sendContactVcard',
      {
        method: 'POST',
        body: {
          session,
          chatId,
          contacts: formattedContacts,
          ...(replyTo ? { reply_to: replyTo } : {}),
        },
        signal,
      },
      cfg
    );

    const messageId = rawResp?.id?._serialized || rawResp?.id || rawResp?.key?.id || '';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'vcard',
      status: 'sent',
      responseId: typeof messageId === 'string' ? messageId : undefined,
    });

    return {
      success: true,
      chatId,
      messageId: typeof messageId === 'string' ? messageId : undefined,
      raw: rawResp,
    };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { success: false, chatId, error: 'Pengiriman dibatalkan' };
    }
    const errorMsg = err?.message || 'Gagal mengirim kartu kontak vCard melalui WAHA API';
    appendWahaSendLog({
      session,
      chatId,
      phone: logPhone,
      message: label,
      mediaType: 'vcard',
      status: 'failed',
      error: errorMsg,
    });
    return { success: false, chatId, error: errorMsg };
  }
}

export async function setWahaPresence(
  params: {
    session?: string;
    presence: 'online' | 'offline' | 'typing' | 'paused';
    chatId?: string;
  },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<{ ok: boolean; error?: string }> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';

  try {
    await wahaRequest(
      `/api/${encodeURIComponent(session)}/presence`,
      {
        method: 'POST',
        body: {
          presence: params.presence,
          ...(params.chatId?.trim() ? { chatId: formatWahaChatId(params.chatId.trim()) } : {}),
        },
        timeoutMs: 10000,
        signal,
      },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    if (isWahaAbortError(err)) {
      return { ok: false, error: 'Permintaan dibatalkan' };
    }
    return { ok: false, error: err?.message || 'Gagal memperbarui status kehadiran (presence).' };
  }
}

// ============================================================================
// 100% WAHA GOWS SUITE ENDPOINTS (EVENTS, LISTS, STATUS, CHANNELS, GROUPS PRO,
// LIDS, LABELS CRM, CALLS, MEDIA CONVERTER, PROFILE & WEBSOCKET)
// ============================================================================

export interface WahaEventMessagePayload {
  name: string;
  description?: string;
  startTime: number;
  endTime?: number;
  location?: { name: string };
  extraGuestsAllowed?: boolean;
}

export interface WahaListMessagePayload {
  title: string;
  description?: string;
  footer?: string;
  button: string;
  sections: Array<{
    title: string;
    rows: Array<{ title: string; rowId: string; description?: string }>;
  }>;
}

export interface WahaChannelSummary {
  id: string;
  name: string;
  description?: string;
  invite?: string;
  preview?: string;
  picture?: string;
  verified?: boolean;
  role?: 'OWNER' | 'ADMIN' | 'SUBSCRIBER' | 'GUEST' | string;
  subscribersCount?: number;
  muted?: boolean;
}

export interface WahaLabel {
  id: string;
  name: string;
  color?: number;
  colorHex?: string;
}

export interface WahaLidEntry {
  lid: string;
  pn?: string;
}

export interface WahaGroupJoinRequest {
  jid?: string;
  id?: string;
  participant?: string;
  requestedAt?: number;
}

export interface WahaProfileInfo {
  id?: string;
  name?: string;
  pushName?: string;
  status?: string;
  picture?: string | null;
}

export interface WahaFileInput {
  url?: string;
  data?: string;
  mimetype?: string;
  filename?: string;
}

export async function sendWahaEventMessage(
  params: {
    session?: string;
    to: string;
    event: WahaEventMessagePayload;
    replyTo?: string;
  },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSendResult> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  const chatId = formatWahaChatId(params.to);
  try {
    const raw = await wahaRequest<any>(
      `/api/${encodeURIComponent(session)}/events`,
      {
        method: 'POST',
        body: {
          chatId,
          event: params.event,
          ...(params.replyTo ? { reply_to: params.replyTo } : {}),
        },
        signal,
      },
      cfg
    );
    const messageId = raw?.id?._serialized || raw?.id || raw?.key?.id || '';
    appendWahaSendLog({
      session,
      chatId,
      phone: extractPhoneFromChatId(chatId),
      message: `[Event] ${params.event.name}`,
      mediaType: 'text',
      status: 'sent',
      responseId: typeof messageId === 'string' ? messageId : undefined,
    });
    return { success: true, chatId, messageId: typeof messageId === 'string' ? messageId : undefined, raw };
  } catch (err: any) {
    return { success: false, chatId, error: err?.message || 'Gagal mengirim Calendar Event (khusus engine GOWS).' };
  }
}

export async function sendWahaListMessage(
  params: {
    session?: string;
    to: string;
    message: WahaListMessagePayload;
    replyTo?: string;
  },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSendResult> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  const chatId = formatWahaChatId(params.to);
  try {
    const raw = await wahaRequest<any>(
      '/api/sendList',
      {
        method: 'POST',
        body: {
          session,
          chatId,
          message: params.message,
          ...(params.replyTo ? { reply_to: params.replyTo } : {}),
        },
        signal,
      },
      cfg
    );
    const messageId = raw?.id?._serialized || raw?.id || raw?.key?.id || '';
    appendWahaSendLog({
      session,
      chatId,
      phone: extractPhoneFromChatId(chatId),
      message: `[List] ${params.message.title}`,
      mediaType: 'text',
      status: 'sent',
      responseId: typeof messageId === 'string' ? messageId : undefined,
    });
    return { success: true, chatId, messageId: typeof messageId === 'string' ? messageId : undefined, raw };
  } catch (err: any) {
    return { success: false, chatId, error: err?.message || 'Gagal mengirim Interactive List.' };
  }
}

export async function sendWahaLinkCustomPreview(
  params: {
    session?: string;
    to: string;
    text: string;
    url: string;
    title: string;
    description?: string;
    imageUrl?: string;
    highQuality?: boolean;
    replyTo?: string;
  },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<WahaSendResult> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  const chatId = formatWahaChatId(params.to);
  try {
    const raw = await wahaRequest<any>(
      '/api/send/link-custom-preview',
      {
        method: 'POST',
        body: {
          session,
          chatId,
          text: params.text,
          linkPreviewHighQuality: params.highQuality ?? true,
          preview: {
            url: params.url,
            title: params.title,
            ...(params.description ? { description: params.description } : {}),
            ...(params.imageUrl ? { image: { url: params.imageUrl } } : {}),
          },
          ...(params.replyTo ? { reply_to: params.replyTo } : {}),
        },
        signal,
      },
      cfg
    );
    const messageId = raw?.id?._serialized || raw?.id || '';
    return { success: true, chatId, messageId: typeof messageId === 'string' ? messageId : undefined, raw };
  } catch (err: any) {
    return { success: false, chatId, error: err?.message || 'Gagal mengirim link preview kustom.' };
  }
}

export async function sendWahaPollVote(
  params: {
    session?: string;
    chatId: string;
    pollMessageId: string;
    pollServerId?: number;
    votes: string[];
  },
  cfg?: Partial<WahaConfig>,
  signal?: AbortSignal
): Promise<{ ok: boolean; raw?: any; error?: string }> {
  const config = { ...getWahaConfig(), ...cfg };
  const session = params.session || config.session || 'default';
  try {
    const raw = await wahaRequest(
      '/api/sendPollVote',
      {
        method: 'POST',
        body: {
          session,
          chatId: formatWahaChatId(params.chatId),
          pollMessageId: params.pollMessageId,
          ...(typeof params.pollServerId === 'number' ? { pollServerId: params.pollServerId } : {}),
          votes: params.votes,
        },
        signal,
      },
      cfg
    );
    return { ok: true, raw };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal mengirim suara polling.' };
  }
}

export async function editWahaMessage(
  session: string,
  chatId: string,
  messageId: string,
  text: string,
  linkPreview = true,
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; raw?: any; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    const raw = await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/chats/${encodeURIComponent(formatWahaChatId(chatId))}/messages/${encodeURIComponent(messageId)}`,
      {
        method: 'PUT',
        body: { text, linkPreview },
      },
      cfg
    );
    return { ok: true, raw };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal mengedit pesan.' };
  }
}

export async function deleteWahaMessage(
  session: string,
  chatId: string,
  messageId: string,
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/chats/${encodeURIComponent(formatWahaChatId(chatId))}/messages/${encodeURIComponent(messageId)}`,
      { method: 'DELETE' },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal menghapus pesan.' };
  }
}

export async function forwardWahaMessageWorkaround(
  params: {
    session?: string;
    targetChatId: string;
    text?: string;
    mediaUrl?: string;
    mediaType?: WahaSendParams['mediaType'];
    filename?: string;
  },
  cfg?: Partial<WahaConfig>
): Promise<WahaSendResult> {
  return sendWahaMessage(
    {
      session: params.session,
      target: params.targetChatId,
      text: params.text || '',
      mediaUrl: params.mediaUrl,
      mediaType: params.mediaType,
      filename: params.filename,
    },
    cfg
  );
}

export async function convertWahaVoice(
  session: string,
  file: { url?: string; data?: string; mimetype?: string },
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; mimetype?: string; data?: string; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    const raw = await wahaRequest<any>(
      `/api/${encodeURIComponent(activeSession)}/media/convert/voice`,
      { method: 'POST', body: file, timeoutMs: 30000 },
      cfg
    );
    return { ok: true, mimetype: raw?.mimetype, data: raw?.data };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal mengonversi audio voice note.' };
  }
}

export async function convertWahaVideo(
  session: string,
  file: { url?: string; data?: string; mimetype?: string },
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; mimetype?: string; data?: string; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    const raw = await wahaRequest<any>(
      `/api/${encodeURIComponent(activeSession)}/media/convert/video`,
      { method: 'POST', body: file, timeoutMs: 45000 },
      cfg
    );
    return { ok: true, mimetype: raw?.mimetype, data: raw?.data };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal mengonversi video WhatsApp.' };
  }
}

// --- STATUS / STORIES ---

export async function getWahaStatusNewMessageId(
  session?: string,
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; id?: string; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    const raw = await wahaRequest<any>(
      `/api/${encodeURIComponent(activeSession)}/status/new-message-id`,
      {},
      cfg
    );
    return { ok: true, id: typeof raw === 'string' ? raw : raw?.id };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal membuat ID Status WA baru.' };
  }
}

export async function sendWahaStatusText(
  params: {
    session?: string;
    id?: string;
    text: string;
    backgroundColor?: string;
    font?: number;
    linkPreview?: boolean;
    contacts?: string[];
  },
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; raw?: any; error?: string }> {
  const activeSession = params.session || cfg?.session || getWahaConfig().session || 'default';
  try {
    const raw = await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/status/text`,
      {
        method: 'POST',
        body: {
          ...(params.id ? { id: params.id } : {}),
          text: params.text,
          backgroundColor: params.backgroundColor || '#0f766e',
          font: params.font ?? 1,
          linkPreview: params.linkPreview ?? true,
          ...(params.contacts?.length ? { contacts: params.contacts.map(formatWahaChatId) } : {}),
        },
      },
      cfg
    );
    return { ok: true, raw };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal memposting Status teks WhatsApp.' };
  }
}

export async function sendWahaStatusImage(
  params: {
    session?: string;
    id?: string;
    file: WahaFileInput;
    caption?: string;
    contacts?: string[];
  },
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; raw?: any; error?: string }> {
  const activeSession = params.session || cfg?.session || getWahaConfig().session || 'default';
  try {
    const raw = await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/status/image`,
      {
        method: 'POST',
        body: {
          ...(params.id ? { id: params.id } : {}),
          file: params.file,
          caption: params.caption || '',
          ...(params.contacts?.length ? { contacts: params.contacts.map(formatWahaChatId) } : {}),
        },
      },
      cfg
    );
    return { ok: true, raw };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal memposting Status gambar.' };
  }
}

export async function sendWahaStatusVideo(
  params: {
    session?: string;
    id?: string;
    file: WahaFileInput;
    caption?: string;
    contacts?: string[];
  },
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; raw?: any; error?: string }> {
  const activeSession = params.session || cfg?.session || getWahaConfig().session || 'default';
  try {
    const raw = await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/status/video`,
      {
        method: 'POST',
        body: {
          ...(params.id ? { id: params.id } : {}),
          file: params.file,
          caption: params.caption || '',
          ...(params.contacts?.length ? { contacts: params.contacts.map(formatWahaChatId) } : {}),
        },
      },
      cfg
    );
    return { ok: true, raw };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal memposting Status video.' };
  }
}

export async function sendWahaStatusVoice(
  params: {
    session?: string;
    id?: string;
    file: WahaFileInput;
    backgroundColor?: string;
    contacts?: string[];
  },
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; raw?: any; error?: string }> {
  const activeSession = params.session || cfg?.session || getWahaConfig().session || 'default';
  try {
    const raw = await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/status/voice`,
      {
        method: 'POST',
        body: {
          ...(params.id ? { id: params.id } : {}),
          file: params.file,
          backgroundColor: params.backgroundColor || '#0f766e',
          ...(params.contacts?.length ? { contacts: params.contacts.map(formatWahaChatId) } : {}),
        },
      },
      cfg
    );
    return { ok: true, raw };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal memposting Status voice note.' };
  }
}

export async function deleteWahaStatus(
  session: string,
  id: string,
  contacts?: string[],
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/status/delete`,
      {
        method: 'POST',
        body: {
          id,
          ...(contacts?.length ? { contacts: contacts.map(formatWahaChatId) } : {}),
        },
      },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal menghapus Status WhatsApp.' };
  }
}

// --- CHANNELS / NEWSLETTER ---

export async function listWahaChannels(
  session?: string,
  role?: 'OWNER' | 'ADMIN' | 'SUBSCRIBER' | 'GUEST',
  cfg?: Partial<WahaConfig>
): Promise<WahaChannelSummary[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const query = role ? `?role=${encodeURIComponent(role)}` : '';
  const res = await wahaRequest<WahaChannelSummary[] | { channels?: WahaChannelSummary[] }>(
    `/api/${encodeURIComponent(activeSession)}/channels${query}`,
    {},
    cfg
  );
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.channels)) return res.channels;
  return [];
}

export async function createWahaChannel(
  session: string,
  payload: { name: string; description?: string; picture?: WahaFileInput },
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; channel?: WahaChannelSummary; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    const channel = await wahaRequest<WahaChannelSummary>(
      `/api/${encodeURIComponent(activeSession)}/channels`,
      { method: 'POST', body: payload },
      cfg
    );
    return { ok: true, channel };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal membuat WhatsApp Channel.' };
  }
}

export async function getWahaChannel(
  session: string,
  channelId: string,
  cfg?: Partial<WahaConfig>
): Promise<WahaChannelSummary> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest<WahaChannelSummary>(
    `/api/${encodeURIComponent(activeSession)}/channels/${encodeURIComponent(channelId)}`,
    {},
    cfg
  );
}

export async function followWahaChannel(
  session: string,
  channelId: string,
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/channels/${encodeURIComponent(channelId)}/follow`,
      { method: 'POST' },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal mengikuti channel.' };
  }
}

export async function unfollowWahaChannel(
  session: string,
  channelId: string,
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/channels/${encodeURIComponent(channelId)}/unfollow`,
      { method: 'POST' },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal berhenti mengikuti channel.' };
  }
}

export async function muteWahaChannel(
  session: string,
  channelId: string,
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/channels/${encodeURIComponent(channelId)}/mute`,
      { method: 'POST' },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal membisukan channel.' };
  }
}

export async function unmuteWahaChannel(
  session: string,
  channelId: string,
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/channels/${encodeURIComponent(channelId)}/unmute`,
      { method: 'POST' },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal membunyikan channel.' };
  }
}

export async function previewWahaChannelMessages(
  session: string,
  channelId: string,
  limit = 20,
  cfg?: Partial<WahaConfig>
): Promise<any[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<any[] | { messages?: any[] }>(
    `/api/${encodeURIComponent(activeSession)}/channels/${encodeURIComponent(channelId)}/messages/preview?limit=${limit}`,
    {},
    cfg
  );
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.messages)) return res.messages;
  return [];
}

export async function searchWahaChannelsByView(
  session: string,
  payload: { view?: string; countries?: string[]; categories?: string[]; limit?: number; startCursor?: string },
  cfg?: Partial<WahaConfig>
): Promise<{ channels: WahaChannelSummary[]; page?: any }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<any>(
    `/api/${encodeURIComponent(activeSession)}/channels/search/by-view`,
    { method: 'POST', body: payload },
    cfg
  );
  return {
    channels: Array.isArray(res?.channels) ? res.channels : Array.isArray(res) ? res : [],
    page: res?.page,
  };
}

export async function searchWahaChannelsByText(
  session: string,
  payload: { text: string; categories?: string[]; limit?: number; startCursor?: string },
  cfg?: Partial<WahaConfig>
): Promise<{ channels: WahaChannelSummary[]; page?: any }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<any>(
    `/api/${encodeURIComponent(activeSession)}/channels/search/by-text`,
    { method: 'POST', body: payload },
    cfg
  );
  return {
    channels: Array.isArray(res?.channels) ? res.channels : Array.isArray(res) ? res : [],
    page: res?.page,
  };
}

export async function getWahaChannelSearchViews(session?: string, cfg?: Partial<WahaConfig>): Promise<any[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<any[]>(`/api/${encodeURIComponent(activeSession)}/channels/search/views`, {}, cfg);
  return Array.isArray(res) ? res : [];
}

export async function getWahaChannelSearchCountries(session?: string, cfg?: Partial<WahaConfig>): Promise<any[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<any[]>(`/api/${encodeURIComponent(activeSession)}/channels/search/countries`, {}, cfg);
  return Array.isArray(res) ? res : [];
}

export async function getWahaChannelSearchCategories(session?: string, cfg?: Partial<WahaConfig>): Promise<any[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<any[]>(`/api/${encodeURIComponent(activeSession)}/channels/search/categories`, {}, cfg);
  return Array.isArray(res) ? res : [];
}

// --- GROUPS PRO (GOWS) ---

export async function getWahaGroupPicture(
  session: string,
  groupId: string,
  cfg?: Partial<WahaConfig>
): Promise<{ url?: string | null }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest(`/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/picture`, {}, cfg);
}

export async function setWahaGroupPicture(
  session: string,
  groupId: string,
  file: WahaFileInput,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/picture`,
    { method: 'PUT', body: { file } },
    cfg
  );
}

export async function deleteWahaGroupPicture(
  session: string,
  groupId: string,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/picture`,
    { method: 'DELETE' },
    cfg
  );
}

export async function setWahaGroupSubject(
  session: string,
  groupId: string,
  subject: string,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/subject`,
    { method: 'PUT', body: { subject } },
    cfg
  );
}

export async function setWahaGroupDescription(
  session: string,
  groupId: string,
  description: string,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/description`,
    { method: 'PUT', body: { description } },
    cfg
  );
}

export async function setWahaGroupInfoAdminOnly(
  session: string,
  groupId: string,
  adminsOnly: boolean,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/settings/security/info-admin-only`,
    { method: 'PUT', body: { adminsOnly } },
    cfg
  );
}

export async function setWahaGroupMessagesAdminOnly(
  session: string,
  groupId: string,
  adminsOnly: boolean,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/settings/security/messages-admin-only`,
    { method: 'PUT', body: { adminsOnly } },
    cfg
  );
}

export async function revokeWahaGroupInviteCode(
  session: string,
  groupId: string,
  cfg?: Partial<WahaConfig>
): Promise<{ inviteCode?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/invite-code/revoke`,
    { method: 'POST' },
    cfg
  );
}

export async function joinWahaGroupByCode(
  session: string,
  code: string,
  cfg?: Partial<WahaConfig>
): Promise<any> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const cleanCode = code.replace(/^https?:\/\/chat\.whatsapp\.com\//i, '').trim();
  return await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/join`,
    { method: 'POST', body: { code: cleanCode } },
    cfg
  );
}

export async function getWahaGroupJoinInfo(
  session: string,
  code: string,
  cfg?: Partial<WahaConfig>
): Promise<any> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const cleanCode = code.replace(/^https?:\/\/chat\.whatsapp\.com\//i, '').trim();
  return await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/join-info?code=${encodeURIComponent(cleanCode)}`,
    {},
    cfg
  );
}

export async function listWahaGroupJoinRequests(
  session: string,
  groupId: string,
  cfg?: Partial<WahaConfig>
): Promise<WahaGroupJoinRequest[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<WahaGroupJoinRequest[] | { requests?: WahaGroupJoinRequest[] }>(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/join-requests`,
    {},
    cfg
  );
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.requests)) return res.requests;
  return [];
}

export async function approveWahaGroupJoinRequests(
  session: string,
  groupId: string,
  participants: string[],
  cfg?: Partial<WahaConfig>
): Promise<any> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/join-requests/approve`,
    { method: 'POST', body: { participants } },
    cfg
  );
}

export async function rejectWahaGroupJoinRequests(
  session: string,
  groupId: string,
  participants: string[],
  cfg?: Partial<WahaConfig>
): Promise<any> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/join-requests/reject`,
    { method: 'POST', body: { participants } },
    cfg
  );
}

export async function setWahaGroupMemberTag(
  session: string,
  groupId: string,
  participant: string,
  tag: string,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/groups/${encodeURIComponent(groupId)}/v2/tags`,
    { method: 'PUT', body: { participant, tag } },
    cfg
  );
}

// --- CONTACTS & LIDS ---

export async function upsertWahaContact(
  session: string,
  chatId: string,
  payload: { firstName: string; lastName?: string },
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/contacts/${encodeURIComponent(formatWahaChatId(chatId))}`,
      { method: 'PUT', body: payload },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal memperbarui kontak.' };
  }
}

export async function listWahaLids(
  session?: string,
  limit = 100,
  offset = 0,
  cfg?: Partial<WahaConfig>
): Promise<WahaLidEntry[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<WahaLidEntry[] | { lids?: WahaLidEntry[] }>(
    `/api/${encodeURIComponent(activeSession)}/lids?limit=${limit}&offset=${offset}`,
    {},
    cfg
  );
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.lids)) return res.lids;
  return [];
}

export async function getWahaLidsCount(
  session?: string,
  cfg?: Partial<WahaConfig>
): Promise<number> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<{ count?: number } | number>(
    `/api/${encodeURIComponent(activeSession)}/lids/count`,
    {},
    cfg
  );
  if (typeof res === 'number') return res;
  return Number(res?.count || 0);
}

export async function resolveWahaLidToPhone(
  session: string,
  lid: string,
  cfg?: Partial<WahaConfig>
): Promise<WahaLidEntry> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest<WahaLidEntry>(
    `/api/${encodeURIComponent(activeSession)}/lids/${encodeURIComponent(lid)}`,
    {},
    cfg
  );
}

export async function resolveWahaPhoneToLid(
  session: string,
  phoneNumber: string,
  cfg?: Partial<WahaConfig>
): Promise<WahaLidEntry> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const clean = cleanWhatsAppNumber(phoneNumber) || phoneNumber;
  return await wahaRequest<WahaLidEntry>(
    `/api/${encodeURIComponent(activeSession)}/lids/pn/${encodeURIComponent(clean)}`,
    {},
    cfg
  );
}

// --- LABELS CRM ---

export async function listWahaLabels(
  session?: string,
  cfg?: Partial<WahaConfig>
): Promise<WahaLabel[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<WahaLabel[] | { labels?: WahaLabel[] }>(
    `/api/${encodeURIComponent(activeSession)}/labels`,
    {},
    cfg
  );
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.labels)) return res.labels;
  return [];
}

export async function createWahaLabel(
  session: string,
  payload: { name: string; color?: number; colorHex?: string },
  cfg?: Partial<WahaConfig>
): Promise<WahaLabel> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest<WahaLabel>(
    `/api/${encodeURIComponent(activeSession)}/labels`,
    { method: 'POST', body: payload },
    cfg
  );
}

export async function updateWahaLabel(
  session: string,
  labelId: string,
  payload: { name: string; color?: number; colorHex?: string },
  cfg?: Partial<WahaConfig>
): Promise<WahaLabel> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest<WahaLabel>(
    `/api/${encodeURIComponent(activeSession)}/labels/${encodeURIComponent(labelId)}`,
    { method: 'PUT', body: payload },
    cfg
  );
}

export async function deleteWahaLabel(
  session: string,
  labelId: string,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/labels/${encodeURIComponent(labelId)}`,
    { method: 'DELETE' },
    cfg
  );
}

export async function getWahaChatLabels(
  session: string,
  chatId: string,
  cfg?: Partial<WahaConfig>
): Promise<WahaLabel[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<WahaLabel[]>(
    `/api/${encodeURIComponent(activeSession)}/labels/chats/${encodeURIComponent(formatWahaChatId(chatId))}`,
    {},
    cfg
  );
  return Array.isArray(res) ? res : [];
}

export async function setWahaChatLabels(
  session: string,
  chatId: string,
  labelIds: string[],
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/labels/chats/${encodeURIComponent(formatWahaChatId(chatId))}`,
    { method: 'PUT', body: { labels: labelIds.map((id) => ({ id })) } },
    cfg
  );
}

export async function listWahaChatsByLabel(
  session: string,
  labelId: string,
  cfg?: Partial<WahaConfig>
): Promise<any[]> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  const res = await wahaRequest<any[]>(
    `/api/${encodeURIComponent(activeSession)}/labels/${encodeURIComponent(labelId)}/chats`,
    {},
    cfg
  );
  return Array.isArray(res) ? res : [];
}

// --- CALLS ---

export async function rejectWahaCall(
  session: string,
  payload: { from: string; id: string },
  cfg?: Partial<WahaConfig>
): Promise<{ ok: boolean; error?: string }> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  try {
    await wahaRequest(
      `/api/${encodeURIComponent(activeSession)}/calls/reject`,
      { method: 'POST', body: payload },
      cfg
    );
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal menolak panggilan WhatsApp.' };
  }
}

// --- PROFILE & SERVER ---

export async function getWahaMyProfile(
  session?: string,
  cfg?: Partial<WahaConfig>
): Promise<WahaProfileInfo> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  return await wahaRequest<WahaProfileInfo>(
    `/api/${encodeURIComponent(activeSession)}/profile`,
    {},
    cfg
  );
}

export async function setWahaMyProfileName(
  session: string,
  name: string,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/profile/name`,
    { method: 'PUT', body: { name } },
    cfg
  );
}

export async function setWahaMyProfileStatus(
  session: string,
  status: string,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/profile/status`,
    { method: 'PUT', body: { status } },
    cfg
  );
}

export async function setWahaMyProfilePicture(
  session: string,
  file: WahaFileInput,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/profile/picture`,
    { method: 'PUT', body: { file } },
    cfg
  );
}

export async function deleteWahaMyProfilePicture(
  session: string,
  cfg?: Partial<WahaConfig>
): Promise<void> {
  const activeSession = session || cfg?.session || getWahaConfig().session || 'default';
  await wahaRequest(
    `/api/${encodeURIComponent(activeSession)}/profile/picture`,
    { method: 'DELETE' },
    cfg
  );
}

export async function pingWahaServer(cfg?: Partial<WahaConfig>): Promise<{ ok: boolean; latencyMs: number }> {
  const start = Date.now();
  try {
    await wahaRequest('/ping', { timeoutMs: 5000 }, cfg);
    return { ok: true, latencyMs: Math.max(0, Date.now() - start) };
  } catch {
    return { ok: false, latencyMs: Math.max(0, Date.now() - start) };
  }
}

export async function getWahaServerEnvironment(cfg?: Partial<WahaConfig>): Promise<Record<string, any>> {
  return await wahaRequest<Record<string, any>>('/api/server/environment', {}, cfg);
}

// --- REALTIME WEBSOCKET CLIENT ---

export function connectWahaWebSocket(
  opts: {
    session?: string;
    events?: string[];
    onEvent?: (evt: { event: string; session: string; payload: any }) => void;
    onStatusChange?: (status: 'connecting' | 'open' | 'closed' | 'error') => void;
  },
  cfg?: Partial<WahaConfig>
): { close: () => void } {
  const config = { ...getWahaConfig(), ...cfg };
  if (typeof WebSocket === 'undefined' || !config.baseUrl) {
    opts.onStatusChange?.('error');
    return { close: () => {} };
  }

  let closedByUser = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const open = () => {
    if (closedByUser) return;
    opts.onStatusChange?.('connecting');
    try {
      const parsed = new URL(config.baseUrl);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams();
      if (opts.session) qs.set('session', opts.session);
      for (const ev of opts.events && opts.events.length > 0 ? opts.events : ['*']) {
        qs.append('events', ev);
      }
      if (config.apiKey) qs.set('x-api-key', config.apiKey);

      const basePath = parsed.pathname.replace(/\/+$/, '');
      const wsUrl = `${wsProto}//${parsed.host}${basePath}/ws?${qs.toString()}`;
      socket = new WebSocket(wsUrl);

      socket.onopen = () => {
        attempt = 0;
        opts.onStatusChange?.('open');
      };
      socket.onmessage = (msg) => {
        try {
          const parsedMsg = JSON.parse(String(msg.data || '{}'));
          opts.onEvent?.({
            event: String(parsedMsg.event || 'unknown'),
            session: String(parsedMsg.session || opts.session || 'default'),
            payload: parsedMsg.payload ?? parsedMsg,
          });
        } catch {
          // ignore non-json frames
        }
      };
      socket.onerror = () => {
        opts.onStatusChange?.('error');
      };
      socket.onclose = () => {
        opts.onStatusChange?.('closed');
        if (!closedByUser) {
          attempt = Math.min(attempt + 1, 5);
          const backoff = Math.min(30000, 1500 * Math.pow(2, attempt - 1));
          reconnectTimer = setTimeout(open, backoff);
        }
      };
    } catch {
      opts.onStatusChange?.('error');
    }
  };

  open();

  return {
    close: () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        socket?.close();
      } catch {
        // ignore close errors
      }
    },
  };
}

