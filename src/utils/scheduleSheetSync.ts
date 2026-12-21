import { useSyncExternalStore } from 'react';
import {
  DEFAULT_SCHEDULE_GID,
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SPREADSHEET_URL,
  DEFAULT_TEACHERS_GID,
  computeDatasetFingerprint,
  isGoogleAuthHtml,
  looksLikeTeacherHeader,
  parseCsvEarlyStop,
  parseHtmlViewTabs,
  parseScheduleCsvBundle,
  parseScheduleCsvBundleAsync,
  parseXlsxWorkbookBuffer,
  selectScheduleAndTeacherTabs,
} from './scheduleSheetParser';
import {
  fetchSemesterScheduleDataset,
  type SemesterScheduleDataset,
} from './semesterScheduleEngine';
import type {
  WorkerParseRequest,
  WorkerParseResponse,
} from '../workers/scheduleSheetParser.worker';

export {
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SCHEDULE_GID,
  DEFAULT_TEACHERS_GID,
  DEFAULT_SPREADSHEET_URL,
};

export const DEFAULT_SYNC_INTERVAL_SECONDS = 30;
export const ALLOWED_SYNC_INTERVALS = [15, 30, 60, 120, 300] as const;

export type ScheduleSyncStatus =
  | 'idle'
  | 'hydrating'
  | 'syncing'
  | 'synced'
  | 'offline_cached'
  | 'error';

export type ScheduleSyncSource = 'live' | 'cache' | 'static_bundle';

export type ScheduleSyncErrorCode =
  | 'INVALID_URL'
  | 'PUBLISHED_WEB_URL_UNSUPPORTED'
  | 'AUTH_REQUIRED'
  | 'NOT_FOUND'
  | 'OFFLINE'
  | 'CORS_OR_NETWORK'
  | 'INVALID_FORMAT'
  | 'TIMEOUT';

export interface ScheduleSyncConfig {
  spreadsheetUrl: string;
  spreadsheetId: string;
  preferredGid?: string;
  autoSyncEnabled: boolean;
  intervalSeconds: number;
  updatedAt: number;
}

export interface ScheduleSyncError {
  code: ScheduleSyncErrorCode;
  message: string;
  detail?: string;
  httpStatus?: number;
  occurredAt: number;
}

export interface ScheduleSyncState {
  status: ScheduleSyncStatus;
  source: ScheduleSyncSource;
  isSyncing: boolean;
  config: ScheduleSyncConfig;
  discoveredTitle?: string;
  resolvedScheduleGid?: string;
  resolvedTeachersGid?: string;
  fingerprint?: string;
  lastCheckedAt?: number;
  lastSyncedAt?: number;
  lastChangedAt?: number;
  error: ScheduleSyncError | null;
  dataset: SemesterScheduleDataset | null;
}

export type ParsedGoogleSheetTarget =
  | { ok: true; spreadsheetId: string; preferredGid?: string; canonicalUrl: string }
  | { ok: false; errorCode: ScheduleSyncErrorCode; message: string };

const STORAGE_KEY_SYNC_CONFIG = 'catatan_schedule_sync_config_v1';
const IDB_NAME = 'catatan_schedule_cache_db';
const IDB_STORE = 'datasets';
const IDB_VERSION = 1;
const FETCH_TIMEOUT_MS = 16000;
const XLSX_TIMEOUT_MS = 24000;
const VISIBILITY_CATCHUP_THRESHOLD_MS = 15000;

interface CachedScheduleRecord {
  version: 1;
  spreadsheetId: string;
  scheduleGid?: string;
  teachersGid?: string;
  sheetTitle: string;
  discoveredTitle?: string;
  fingerprint: string;
  syncedAt: number;
  lastChangedAt?: number;
  dataset: SemesterScheduleDataset;
}

class SyncFetchError extends Error {
  code: ScheduleSyncErrorCode;
  httpStatus?: number;
  detail?: string;

  constructor(
    code: ScheduleSyncErrorCode,
    message: string,
    opts?: { httpStatus?: number; detail?: string }
  ) {
    super(message);
    this.name = 'SyncFetchError';
    this.code = code;
    this.httpStatus = opts?.httpStatus;
    this.detail = opts?.detail;
  }
}

const GOOGLE_PUBLISHED_WEB_PATH_RE = /\/spreadsheets\/(?:u\/\d+\/)?d\/e\/2PACX-/i;
const GOOGLE_PUBLISHED_WEB_ID_RE = /^2PACX-[A-Za-z0-9_-]+$/i;
const GOOGLE_RAW_SHEET_ID_RE = /^[a-zA-Z0-9_-]{20,80}$/;
const GOOGLE_DOCS_BARE_HOST_RE = /^docs\.google\.com\//i;
const GOOGLE_ALLOWED_HOST_RE = /^(docs|drive)\.google\.com$/i;
const GOOGLE_SHEET_PATH_ID_RE = /\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,80})/;
const GOOGLE_HASH_GID_RE = /gid=(\d+)/i;
const GOOGLE_DIGITS_ONLY_RE = /^\d+$/;
const GOOGLE_ACCOUNTS_URL_RE = /accounts\.google\.com/i;

export function parseGoogleSheetTarget(input: string): ParsedGoogleSheetTarget {
  const raw = (input || '').trim();
  if (!raw) {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      message: 'Masukkan URL atau ID Google Spreadsheet.',
    };
  }

  // Reject Google "Publish to Web" links (/spreadsheets/d/e/2PACX-...)
  if (GOOGLE_PUBLISHED_WEB_PATH_RE.test(raw) || GOOGLE_PUBLISHED_WEB_ID_RE.test(raw)) {
    return {
      ok: false,
      errorCode: 'PUBLISHED_WEB_URL_UNSUPPORTED',
      message:
        'Tautan "Publish to Web" (/d/e/2PACX-...) tidak didukung. Gunakan tautan berbagi standar (/spreadsheets/d/<ID>/edit) dengan akses "Siapa saja yang memiliki link -> Pelihat".',
    };
  }

  // Raw Spreadsheet ID
  if (GOOGLE_RAW_SHEET_ID_RE.test(raw) && !raw.includes('.')) {
    return {
      ok: true,
      spreadsheetId: raw,
      canonicalUrl: `https://docs.google.com/spreadsheets/d/${raw}/edit`,
    };
  }

  // Normalize missing protocol if user pasted docs.google.com/...
  const normalizedUrlStr = GOOGLE_DOCS_BARE_HOST_RE.test(raw) ? `https://${raw}` : raw;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalizedUrlStr);
  } catch {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      message:
        'Format URL/ID Google Spreadsheet tidak valid. Gunakan link https://docs.google.com/spreadsheets/d/<ID>/edit atau ID sheet.',
    };
  }

  if (!GOOGLE_ALLOWED_HOST_RE.test(parsedUrl.hostname)) {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      message: 'URL harus berasal dari domain docs.google.com/spreadsheets/d/<ID>.',
    };
  }

  const idMatch = parsedUrl.pathname.match(GOOGLE_SHEET_PATH_ID_RE);
  if (!idMatch) {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      message: 'ID Google Spreadsheet tidak ditemukan dalam URL tersebut.',
    };
  }

  const spreadsheetId = idMatch[1];

  // Prefer hash gid (#gid=...) over query gid (?gid=...) if both exist
  let preferredGid: string | undefined;
  const hashGidMatch = parsedUrl.hash.match(GOOGLE_HASH_GID_RE);
  const queryGid = parsedUrl.searchParams.get('gid');
  if (hashGidMatch?.[1]) {
    preferredGid = hashGidMatch[1];
  } else if (queryGid && GOOGLE_DIGITS_ONLY_RE.test(queryGid.trim())) {
    preferredGid = queryGid.trim();
  }

  const canonicalUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit${
    preferredGid ? `?gid=${preferredGid}#gid=${preferredGid}` : ''
  }`;

  return {
    ok: true,
    spreadsheetId,
    ...(preferredGid ? { preferredGid } : {}),
    canonicalUrl,
  };
}

function getDefaultConfig(): ScheduleSyncConfig {
  return {
    spreadsheetUrl: DEFAULT_SPREADSHEET_URL,
    spreadsheetId: DEFAULT_SPREADSHEET_ID,
    preferredGid: DEFAULT_SCHEDULE_GID,
    autoSyncEnabled: true,
    intervalSeconds: DEFAULT_SYNC_INTERVAL_SECONDS,
    updatedAt: 0,
  };
}

function sanitizeIntervalSeconds(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val);
  if ((ALLOWED_SYNC_INTERVALS as readonly number[]).includes(num)) {
    return num;
  }
  return DEFAULT_SYNC_INTERVAL_SECONDS;
}

function getBrowserLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage || null;
  } catch {
    return null;
  }
}

function loadSavedConfig(): ScheduleSyncConfig {
  const fallback = getDefaultConfig();
  const storage = getBrowserLocalStorage();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(STORAGE_KEY_SYNC_CONFIG);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ScheduleSyncConfig>;
    const target = parseGoogleSheetTarget(parsed.spreadsheetUrl || parsed.spreadsheetId || '');
    if (!target.ok) return fallback;
    return {
      spreadsheetUrl: target.canonicalUrl,
      spreadsheetId: target.spreadsheetId,
      preferredGid:
        target.preferredGid ??
        (DEFAULT_SPREADSHEET_ID && target.spreadsheetId === DEFAULT_SPREADSHEET_ID
          ? DEFAULT_SCHEDULE_GID
          : undefined),
      autoSyncEnabled: typeof parsed.autoSyncEnabled === 'boolean' ? parsed.autoSyncEnabled : true,
      intervalSeconds: sanitizeIntervalSeconds(parsed.intervalSeconds),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return fallback;
  }
}

function persistConfig(config: ScheduleSyncConfig): void {
  const storage = getBrowserLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY_SYNC_CONFIG, JSON.stringify(config));
  } catch {
    // Ignore quota errors on tiny config key
  }
}

// --- IndexedDB Persistence ---

function openScheduleCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'spreadsheetId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCachedDataset(spreadsheetId: string): Promise<CachedScheduleRecord | null> {
  const db = await openScheduleCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(spreadsheetId);
      req.onsuccess = () => {
        const rec = req.result as CachedScheduleRecord | undefined;
        if (rec && rec.dataset && Array.isArray(rec.dataset.pekans) && Array.isArray(rec.dataset.branches)) {
          resolve(rec);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeCachedDataset(record: CachedScheduleRecord): Promise<void> {
  const db = await openScheduleCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

// --- Web Worker & Chunked Parser Runner ---

let workerDisabled = false;
let activeWorker: Worker | null = null;
let workerReqSeq = 0;

function getOrCreateParserWorker(): Worker | null {
  if (workerDisabled || typeof Worker === 'undefined') return null;
  if (activeWorker) return activeWorker;
  try {
    activeWorker = new Worker(new URL('../workers/scheduleSheetParser.worker.ts', import.meta.url), {
      type: 'module',
    });
    activeWorker.addEventListener('error', () => {
      workerDisabled = true;
      activeWorker?.terminate();
      activeWorker = null;
    });
    return activeWorker;
  } catch {
    workerDisabled = true;
    return null;
  }
}

const WORKER_PARSE_TIMEOUT_MS = 30000;

function runWorkerRequest(req: Omit<WorkerParseRequest, 'id'>, signal?: AbortSignal): Promise<WorkerParseResponse> {
  const worker = getOrCreateParserWorker();
  if (!worker) {
    return Promise.reject(new Error('WORKER_UNAVAILABLE'));
  }

  const id = ++workerReqSeq;
  const fullReq = { ...req, id } as WorkerParseRequest;

  return new Promise((resolve, reject) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      activeWorker?.terminate();
      activeWorker = null;
      reject(new Error('WORKER_PARSE_TIMEOUT'));
    }, WORKER_PARSE_TIMEOUT_MS);

    const cleanup = () => {
      clearTimeout(timeoutId);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    const onError = (err: ErrorEvent) => {
      if (settled) return;
      settled = true;
      cleanup();
      workerDisabled = true;
      activeWorker?.terminate();
      activeWorker = null;
      reject(new Error(err.message || 'WORKER_RUNTIME_ERROR'));
    };

    const onMessage = (event: MessageEvent<WorkerParseResponse>) => {
      if (settled || event.data?.id !== id) return;
      settled = true;
      cleanup();
      resolve(event.data);
    };

    if (signal?.aborted) {
      settled = true;
      clearTimeout(timeoutId);
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    signal?.addEventListener('abort', onAbort, { once: true });
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);

    try {
      if (fullReq.type === 'parse-xlsx') {
        const copy = fullReq.payload.xlsxBuffer.slice(0);
        worker.postMessage(
          { ...fullReq, payload: { ...fullReq.payload, xlsxBuffer: copy } },
          [copy]
        );
      } else {
        worker.postMessage(fullReq);
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        workerDisabled = true;
        reject(err);
      }
    }
  });
}

async function parseCsvOffMainThread(
  input: {
    spreadsheetId: string;
    sheetTitle: string;
    scheduleCsv: string;
    teachersCsv?: string;
  },
  signal?: AbortSignal
): Promise<{ dataset: SemesterScheduleDataset; fingerprint: string }> {
  if (typeof Worker !== 'undefined' && !workerDisabled) {
    try {
      const resp = await runWorkerRequest({ type: 'parse-csv', payload: input }, signal);
      if ('dataset' in resp) {
        return { dataset: resp.dataset, fingerprint: resp.fingerprint };
      }
      throw new SyncFetchError('INVALID_FORMAT', resp.errorMessage);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof SyncFetchError) throw err;
      // Fall through to non-blocking chunked main-thread parser
    }
  }

  return parseScheduleCsvBundleAsync(input);
}

async function parseXlsxOffMainThread(
  input: {
    spreadsheetId: string;
    preferredGid?: string;
    fallbackTitle?: string;
    xlsxBuffer: ArrayBuffer;
  },
  signal?: AbortSignal
): Promise<{
  dataset: SemesterScheduleDataset;
  fingerprint: string;
  resolvedScheduleTabName?: string;
  resolvedTeachersTabName?: string;
}> {
  if (typeof Worker !== 'undefined' && !workerDisabled) {
    try {
      const resp = await runWorkerRequest({ type: 'parse-xlsx', payload: input }, signal);
      if ('dataset' in resp) {
        return {
          dataset: resp.dataset,
          fingerprint: resp.fingerprint,
          resolvedScheduleTabName: resp.resolvedScheduleTabName,
          resolvedTeachersTabName: resp.resolvedTeachersTabName,
        };
      }
      throw new SyncFetchError('INVALID_FORMAT', resp.errorMessage);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof SyncFetchError) throw err;
    }
  }

  const parsed = await parseXlsxWorkbookBuffer(input.xlsxBuffer, {
    spreadsheetId: input.spreadsheetId,
    preferredGid: input.preferredGid,
    fallbackTitle: input.fallbackTitle,
  });
  return {
    dataset: parsed.dataset,
    fingerprint: computeDatasetFingerprint(parsed.dataset),
    resolvedScheduleTabName: parsed.resolvedScheduleTabName,
    resolvedTeachersTabName: parsed.resolvedTeachersTabName,
  };
}

// --- Live Fetch Helpers ---

const TRANSIENT_SHEET_HTTP = new Set([429, 502, 503, 504]);

async function fetchWithTimeout(
  url: string,
  signal: AbortSignal | undefined,
  timeoutMs: number
): Promise<Response> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new SyncFetchError(
      'OFFLINE',
      'Perangkat sedang offline. Menampilkan data jadwal tersimpan terakhir.'
    );
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onParentAbort = () => controller.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'follow',
      });

      if (attempt === 1 && TRANSIENT_SHEET_HTTP.has(res.status) && !signal?.aborted) {
        await res.text().catch(() => '');
        clearTimeout(timer);
        signal?.removeEventListener('abort', onParentAbort);
        await new Promise((r) => setTimeout(r, 500));
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        continue;
      }
      return res;
    } catch (err) {
      if (timedOut) {
        throw new SyncFetchError(
          'TIMEOUT',
          'Permintaan ke Google Sheets melebihi batas waktu. Periksa koneksi internet lalu coba lagi.'
        );
      }
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new SyncFetchError(
          'OFFLINE',
          'Koneksi terputus (offline). Menampilkan data jadwal tersimpan terakhir.'
        );
      }
      throw new SyncFetchError(
        'CORS_OR_NETWORK',
        'Gagal menghubungi Google Sheets. Periksa koneksi internet atau akses berbagi spreadsheet.',
        { detail: err instanceof Error ? err.message : String(err) }
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw new SyncFetchError(
    'CORS_OR_NETWORK',
    'Gagal menghubungi Google Sheets setelah percobaan ulang.'
  );
}

function assertHttpNotAuthOrMissing(res: Response, bodyText?: string): void {
  if (res.status === 401 || res.status === 403 || (res.url && GOOGLE_ACCOUNTS_URL_RE.test(res.url))) {
    throw new SyncFetchError(
      'AUTH_REQUIRED',
      'Spreadsheet bersifat privat atau memerlukan login Google. Ubah akses bagikan menjadi "Siapa saja yang memiliki link -> Pelihat".',
      { httpStatus: res.status }
    );
  }
  if (res.status === 404) {
    throw new SyncFetchError(
      'NOT_FOUND',
      'Spreadsheet tidak ditemukan (HTTP 404). Pastikan URL atau ID Google Sheet benar dan belum dihapus.',
      { httpStatus: 404 }
    );
  }
  if (bodyText && isGoogleAuthHtml(bodyText, res.url)) {
    throw new SyncFetchError(
      'AUTH_REQUIRED',
      'Google Sheets meminta akses login. Pastikan pengaturan berbagi adalah "Siapa saja yang memiliki link -> Pelihat".',
      { httpStatus: res.status }
    );
  }
}

export interface LiveFetchResult {
  dataset: SemesterScheduleDataset;
  fingerprint: string;
  discoveredTitle?: string;
  resolvedScheduleGid?: string;
  resolvedTeachersGid?: string;
  transport: 'csv' | 'xlsx';
}

export interface LiveFetchOptions {
  signal?: AbortSignal;
  forceTabDiscovery?: boolean;
  cachedScheduleGid?: string;
  cachedTeachersGid?: string;
  cachedScheduleTabName?: string;
  cachedDiscoveredTitle?: string;
  useWorker?: boolean;
}

export async function fetchAndParseLiveGoogleSheet(
  config: ScheduleSyncConfig,
  options: LiveFetchOptions = {}
): Promise<LiveFetchResult> {
  const { spreadsheetId, preferredGid } = config;
  const signal = options.signal;

  let scheduleGid = options.cachedScheduleGid ?? preferredGid;
  let teachersGid = options.cachedTeachersGid; // undefined = unknown, '' = probed & absent
  let scheduleTabName = options.cachedScheduleTabName;
  let discoveredTitle = options.cachedDiscoveredTitle;
  let preloadedTeachersCsv: string | undefined;
  let needXlsxFallback = false;

  const shouldDiscover =
    options.forceTabDiscovery ||
    !scheduleGid ||
    teachersGid === undefined ||
    !scheduleTabName;

  if (shouldDiscover) {
    try {
      const htmlRes = await fetchWithTimeout(
        `https://docs.google.com/spreadsheets/d/${spreadsheetId}/htmlview`,
        signal,
        FETCH_TIMEOUT_MS
      );
      const htmlText = await htmlRes.text();
      assertHttpNotAuthOrMissing(htmlRes, htmlText);

      if (!htmlRes.ok) {
        needXlsxFallback = true;
      } else {
        const discovery = parseHtmlViewTabs(htmlText);
        if (discovery.tabs.length > 0) {
          const selected = selectScheduleAndTeacherTabs(discovery.tabs, preferredGid);
          if (selected.scheduleTab) {
            scheduleGid = selected.scheduleTab.gid;
            scheduleTabName = selected.scheduleTab.name;
          }
          if (selected.teachersTab) {
            teachersGid = selected.teachersTab.gid;
          } else if (selected.candidateTeacherProbeTabs.length > 0 && teachersGid === undefined) {
            // Probe non-schedule candidate tabs (max 3) to detect custom teacher sheet names
            const candidates = selected.candidateTeacherProbeTabs.slice(0, 3);
            const probeResults = await Promise.allSettled(
              candidates.map(async (tab) => {
                const probeRes = await fetchWithTimeout(
                  `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${tab.gid}`,
                  signal,
                  FETCH_TIMEOUT_MS
                );
                if (!probeRes.ok) return null;
                const probeText = await probeRes.text();
                assertHttpNotAuthOrMissing(probeRes, probeText);
                const contentType = probeRes.headers.get('content-type') || '';
                if (contentType.includes('text/html')) return null;
                const previewRows = parseCsvEarlyStop(probeText, { maxRows: 5 });
                if (looksLikeTeacherHeader(previewRows)) {
                  return { gid: tab.gid, csv: probeText };
                }
                return null;
              })
            );
            let foundTeacher: { gid: string; csv: string } | null = null;
            for (const pr of probeResults) {
              if (pr.status === 'fulfilled' && pr.value) {
                foundTeacher = pr.value;
                break;
              }
            }
            if (foundTeacher) {
              teachersGid = foundTeacher.gid;
              preloadedTeachersCsv = foundTeacher.csv;
            } else {
              teachersGid = '';
            }
          } else if (teachersGid === undefined) {
            teachersGid = '';
          }

          discoveredTitle = discovery.workbookTitle || scheduleTabName || discoveredTitle;
        } else {
          // htmlview parsed 0 tabs — try direct gid if known or fallback to XLSX
          if (!scheduleGid) {
            needXlsxFallback = true;
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof SyncFetchError && (err.code === 'AUTH_REQUIRED' || err.code === 'NOT_FOUND' || err.code === 'OFFLINE')) {
        throw err;
      }
      if (!scheduleGid) {
        needXlsxFallback = true;
      }
    }
  }

  // Fallback defaults if discovering default spreadsheet without htmlview tabs
  if (!scheduleGid && DEFAULT_SPREADSHEET_ID && spreadsheetId === DEFAULT_SPREADSHEET_ID) {
    scheduleGid = DEFAULT_SCHEDULE_GID;
    teachersGid = teachersGid ?? DEFAULT_TEACHERS_GID;
    scheduleTabName = scheduleTabName || 'JADWAL SEMESTER 1';
  }

  // Primary CSV transport
  if (!needXlsxFallback && scheduleGid !== undefined) {
    try {
      const scheduleUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${scheduleGid}`;
      const fetchTeachers =
        Boolean(teachersGid) && preloadedTeachersCsv === undefined;
      const teachersUrl = fetchTeachers
        ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${teachersGid}`
        : null;

      const [scheduleRes, teachersRes] = await Promise.all([
        fetchWithTimeout(scheduleUrl, signal, FETCH_TIMEOUT_MS),
        teachersUrl ? fetchWithTimeout(teachersUrl, signal, FETCH_TIMEOUT_MS) : Promise.resolve(null),
      ]);

      const scheduleText = await scheduleRes.text();
      assertHttpNotAuthOrMissing(scheduleRes, scheduleText);

      const scheduleCt = scheduleRes.headers.get('content-type') || '';
      if (!scheduleRes.ok || scheduleCt.includes('text/html')) {
        needXlsxFallback = true;
      } else {
        let teachersText = preloadedTeachersCsv;
        if (teachersRes) {
          const tText = await teachersRes.text();
          assertHttpNotAuthOrMissing(teachersRes, tText);
          const tCt = teachersRes.headers.get('content-type') || '';
          if (teachersRes.ok && !tCt.includes('text/html')) {
            teachersText = tText;
          }
        }

        const effectiveTitle =
          scheduleTabName ||
          (DEFAULT_SPREADSHEET_ID && spreadsheetId === DEFAULT_SPREADSHEET_ID ? 'JADWAL SEMESTER 1' : 'Jadwal Sheet');

        const parsed =
          options.useWorker === false
            ? parseScheduleCsvBundle({
                spreadsheetId,
                sheetTitle: effectiveTitle,
                scheduleCsv: scheduleText,
                teachersCsv: teachersText,
              })
            : await parseCsvOffMainThread(
                {
                  spreadsheetId,
                  sheetTitle: effectiveTitle,
                  scheduleCsv: scheduleText,
                  teachersCsv: teachersText,
                },
                signal
              );

        if (parsed.dataset.pekans.length === 0 || parsed.dataset.branches.length === 0) {
          throw new SyncFetchError(
            'INVALID_FORMAT',
            'Format tab jadwal tidak sesuai (header PEKAN atau baris cabang tidak ditemukan).'
          );
        }

        return {
          dataset: parsed.dataset,
          fingerprint: parsed.fingerprint,
          discoveredTitle: discoveredTitle || parsed.dataset.sheetTitle,
          resolvedScheduleGid: scheduleGid,
          resolvedTeachersGid: teachersGid,
          transport: 'csv',
        };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof SyncFetchError) {
        if (
          err.code === 'AUTH_REQUIRED' ||
          err.code === 'NOT_FOUND' ||
          err.code === 'OFFLINE' ||
          err.code === 'INVALID_FORMAT'
        ) {
          throw err;
        }
      }
      needXlsxFallback = true;
    }
  }

  // Secondary XLSX Fallback via JSZip
  if (needXlsxFallback) {
    const xlsxRes = await fetchWithTimeout(
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=xlsx`,
      signal,
      XLSX_TIMEOUT_MS
    );

    const xlsxCt = xlsxRes.headers.get('content-type') || '';
    if (xlsxRes.status === 401 || xlsxRes.status === 403 || xlsxRes.status === 404) {
      assertHttpNotAuthOrMissing(xlsxRes);
    }
    if (xlsxCt.includes('text/html')) {
      const htmlErr = await xlsxRes.text();
      assertHttpNotAuthOrMissing(xlsxRes, htmlErr);
      throw new SyncFetchError(
        'INVALID_FORMAT',
        'Google Sheets mengembalikan halaman HTML alih-alih file spreadsheet.'
      );
    }
    if (!xlsxRes.ok) {
      throw new SyncFetchError(
        'CORS_OR_NETWORK',
        `Gagal mengunduh spreadsheet (HTTP ${xlsxRes.status}).`,
        { httpStatus: xlsxRes.status }
      );
    }

    const xlsxBuffer = await xlsxRes.arrayBuffer();
    const parsed =
      options.useWorker === false
        ? await (async () => {
            const res = await parseXlsxWorkbookBuffer(xlsxBuffer, {
              spreadsheetId,
              preferredGid,
              fallbackTitle: scheduleTabName || discoveredTitle,
            });
            return {
              dataset: res.dataset,
              fingerprint: computeDatasetFingerprint(res.dataset),
              resolvedScheduleTabName: res.resolvedScheduleTabName,
              resolvedTeachersTabName: res.resolvedTeachersTabName,
            };
          })()
        : await parseXlsxOffMainThread(
            {
              spreadsheetId,
              preferredGid,
              fallbackTitle: scheduleTabName || discoveredTitle,
              xlsxBuffer,
            },
            signal
          );

    if (parsed.dataset.pekans.length === 0 || parsed.dataset.branches.length === 0) {
      throw new SyncFetchError(
        'INVALID_FORMAT',
        'Spreadsheet berhasil diunduh, tetapi header PEKAN atau baris cabang tidak ditemukan.'
      );
    }

    return {
      dataset: parsed.dataset,
      fingerprint: parsed.fingerprint,
      discoveredTitle: discoveredTitle || parsed.resolvedScheduleTabName || parsed.dataset.sheetTitle,
      resolvedScheduleGid: scheduleGid,
      resolvedTeachersGid: teachersGid,
      transport: 'xlsx',
    };
  }

  throw new SyncFetchError(
    'CORS_OR_NETWORK',
    'Tidak dapat menyelesaikan tab Google Spreadsheet. Pastikan link valid dan akses terbuka untuk dilihat.'
  );
}

// --- Singleton Sync Controller ---

const initialConfig = loadSavedConfig();

let currentState: ScheduleSyncState = {
  status: 'idle',
  source: 'static_bundle',
  isSyncing: false,
  config: initialConfig,
  error: null,
  dataset: null,
};

const listeners = new Set<(state: ScheduleSyncState) => void>();
let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
let activeAbortController: AbortController | null = null;
let inFlightPromise: Promise<void> | null = null;
let inFlightForce = false;
let hasHydratedSession = false;
let discoveryCycleCount = 0;
let lastDiscoveredTargetKey = '';
let cachedScheduleTabName: string | undefined;
let windowListenersAttached = false;

function emitState(patch: Partial<ScheduleSyncState>): void {
  currentState = { ...currentState, ...patch };
  for (const listener of listeners) {
    try {
      listener(currentState);
    } catch {
      // Protect other subscribers
    }
  }
}

function clearAutoSyncTimer(): void {
  if (autoSyncTimer !== null) {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = null;
  }
}

function scheduleNextAutoSync(): void {
  clearAutoSyncTimer();
  if (listeners.size === 0) return;
  if (!currentState.config.autoSyncEnabled) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const delayMs = sanitizeIntervalSeconds(currentState.config.intervalSeconds) * 1000;
  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = null;
    if (listeners.size === 0) return;
    if (!currentState.config.autoSyncEnabled) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void syncNow({ force: false });
  }, delayMs);
}

function handleVisibilityChange(): void {
  if (typeof document === 'undefined') return;
  if (document.visibilityState === 'hidden') {
    clearAutoSyncTimer();
    return;
  }
  if (listeners.size === 0 || !currentState.config.autoSyncEnabled) return;
  const elapsed = Date.now() - (currentState.lastCheckedAt || 0);
  if (elapsed >= VISIBILITY_CATCHUP_THRESHOLD_MS) {
    void syncNow({ force: false });
  } else {
    scheduleNextAutoSync();
  }
}

function handleOnlineEvent(): void {
  if (listeners.size === 0) return;
  const elapsed = Date.now() - (currentState.lastCheckedAt || 0);
  if (currentState.config.autoSyncEnabled && elapsed >= VISIBILITY_CATCHUP_THRESHOLD_MS) {
    void syncNow({ force: false });
  } else if (currentState.config.autoSyncEnabled) {
    scheduleNextAutoSync();
  }
}

function handleOfflineEvent(): void {
  clearAutoSyncTimer();
  const offlineError: ScheduleSyncError = {
    code: 'OFFLINE',
    message: 'Perangkat sedang offline. Menampilkan data jadwal tersimpan terakhir.',
    occurredAt: Date.now(),
  };
  emitState({
    status: currentState.dataset ? 'offline_cached' : 'error',
    isSyncing: false,
    error: offlineError,
  });
}

function attachEnvironmentListeners(): void {
  if (windowListenersAttached) return;
  windowListenersAttached = true;
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnlineEvent);
    window.addEventListener('offline', handleOfflineEvent);
  }
}

function detachEnvironmentListeners(): void {
  if (!windowListenersAttached) return;
  windowListenersAttached = false;
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('online', handleOnlineEvent);
    window.removeEventListener('offline', handleOfflineEvent);
  }
}

async function hydrateInitialDataset(): Promise<void> {
  if (hasHydratedSession && currentState.dataset) return;
  hasHydratedSession = true;

  const targetId = currentState.config.spreadsheetId;
  if (!targetId) {
    try {
      const staticData = await fetchSemesterScheduleDataset();
      cachedScheduleTabName = staticData.sheetTitle;
      emitState({
        status: 'idle',
        source: 'static_bundle',
        dataset: staticData,
        fingerprint: computeDatasetFingerprint(staticData),
        discoveredTitle: staticData.sheetTitle,
        error: null,
      });
    } catch {
      emitState({ status: 'idle', error: null });
    }
    return;
  }

  if (!currentState.dataset) {
    emitState({ status: 'hydrating' });
  }

  const cached = await readCachedDataset(targetId);
  // Only apply cached hydrate if live data for this target hasn't already landed
  if (cached && currentState.config.spreadsheetId === targetId && (!currentState.dataset || currentState.source === 'static_bundle')) {
    cachedScheduleTabName = cached.sheetTitle;
    emitState({
      status: currentState.isSyncing ? 'syncing' : 'synced',
      source: 'cache',
      dataset: cached.dataset,
      fingerprint: cached.fingerprint || computeDatasetFingerprint(cached.dataset),
      discoveredTitle: cached.discoveredTitle || cached.sheetTitle,
      resolvedScheduleGid: cached.scheduleGid,
      resolvedTeachersGid: cached.teachersGid,
      lastSyncedAt: cached.syncedAt,
      lastChangedAt: cached.lastChangedAt ?? cached.syncedAt,
    });
    return;
  }

  if (DEFAULT_SPREADSHEET_ID && targetId === DEFAULT_SPREADSHEET_ID && !currentState.dataset) {
    try {
      const staticData = await fetchSemesterScheduleDataset();
      // Do not overwrite if live sync or cache won the race
      if (!currentState.dataset && currentState.config.spreadsheetId === targetId) {
        const fp = computeDatasetFingerprint(staticData);
        cachedScheduleTabName = staticData.sheetTitle;
        emitState({
          status: currentState.isSyncing ? 'syncing' : 'idle',
          source: 'static_bundle',
          dataset: staticData,
          fingerprint: fp,
          discoveredTitle: staticData.sheetTitle,
        });
      }
    } catch {
      // Static bundle optional if live succeeds
    }
  }
}

function toScheduleSyncError(err: unknown): ScheduleSyncError {
  const now = Date.now();
  if (err instanceof SyncFetchError) {
    return {
      code: err.code,
      message: err.message,
      detail: err.detail,
      httpStatus: err.httpStatus,
      occurredAt: now,
    };
  }
  return {
    code: 'CORS_OR_NETWORK',
    message: err instanceof Error ? err.message : 'Gagal menyinkronkan Google Sheets.',
    occurredAt: now,
  };
}

export async function syncNow(opts: { force?: boolean } = {}): Promise<void> {
  const force = opts.force ?? false;

  if (inFlightPromise) {
    if (!force || inFlightForce) {
      return inFlightPromise;
    }
    // Manual override aborts an in-flight background auto-sync
    activeAbortController?.abort();
  }

  clearAutoSyncTimer();
  const targetConfig = currentState.config;
  if (!targetConfig.spreadsheetId) {
    activeAbortController = null;
    inFlightForce = false;
    emitState({
      isSyncing: false,
      status: currentState.dataset ? 'idle' : 'idle',
      error: null,
    });
    return;
  }

  const controller = new AbortController();
  activeAbortController = controller;
  inFlightForce = force;

  const targetKey = `${targetConfig.spreadsheetId}__${targetConfig.preferredGid || ''}`;
  const isNewTarget = lastDiscoveredTargetKey !== targetKey;
  if (isNewTarget) {
    discoveryCycleCount = 0;
  }
  const forceTabDiscovery = force || isNewTarget || discoveryCycleCount % 5 === 0;

  emitState({
    isSyncing: true,
    status: currentState.dataset ? currentState.status : 'syncing',
  });

  const runPromise = (async () => {
    try {
      const result = await fetchAndParseLiveGoogleSheet(targetConfig, {
        signal: controller.signal,
        forceTabDiscovery,
        cachedScheduleGid: isNewTarget ? undefined : currentState.resolvedScheduleGid,
        cachedTeachersGid: isNewTarget ? undefined : currentState.resolvedTeachersGid,
        cachedScheduleTabName: isNewTarget ? undefined : cachedScheduleTabName,
        cachedDiscoveredTitle: isNewTarget ? undefined : currentState.discoveredTitle,
      });

      if (controller.signal.aborted) return;

      lastDiscoveredTargetKey = targetKey;
      discoveryCycleCount++;
      cachedScheduleTabName = result.dataset.sheetTitle;

      const now = Date.now();
      const sameSpreadsheet = currentState.dataset?.spreadsheetId === result.dataset.spreadsheetId;
      const isDataChanged =
        !currentState.dataset || !sameSpreadsheet || currentState.fingerprint !== result.fingerprint;

      if (isDataChanged) {
        emitState({
          status: 'synced',
          source: 'live',
          isSyncing: false,
          dataset: result.dataset,
          fingerprint: result.fingerprint,
          discoveredTitle: result.discoveredTitle || result.dataset.sheetTitle,
          resolvedScheduleGid: result.resolvedScheduleGid,
          resolvedTeachersGid: result.resolvedTeachersGid,
          lastCheckedAt: now,
          lastSyncedAt: now,
          lastChangedAt: now,
          error: null,
        });

        void writeCachedDataset({
          version: 1,
          spreadsheetId: targetConfig.spreadsheetId,
          scheduleGid: result.resolvedScheduleGid,
          teachersGid: result.resolvedTeachersGid,
          sheetTitle: result.dataset.sheetTitle,
          discoveredTitle: result.discoveredTitle || result.dataset.sheetTitle,
          fingerprint: result.fingerprint,
          syncedAt: now,
          lastChangedAt: now,
          dataset: result.dataset,
        });
      } else {
        // Identical content: preserve dataset object reference to skip redundant grid re-renders
        emitState({
          status: 'synced',
          source: 'live',
          isSyncing: false,
          discoveredTitle: result.discoveredTitle || currentState.discoveredTitle,
          resolvedScheduleGid: result.resolvedScheduleGid,
          resolvedTeachersGid: result.resolvedTeachersGid,
          lastCheckedAt: now,
          lastSyncedAt: now,
          error: null,
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (controller.signal.aborted) {
        return;
      }
      const syncErr = toScheduleSyncError(err);
      const hasFallbackData = Boolean(currentState.dataset);
      emitState({
        status: syncErr.code === 'OFFLINE' && hasFallbackData ? 'offline_cached' : 'error',
        isSyncing: false,
        lastCheckedAt: Date.now(),
        error: syncErr,
      });
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
        inFlightPromise = null;
        inFlightForce = false;
        scheduleNextAutoSync();
      }
    }
  })();

  inFlightPromise = runPromise;
  return runPromise;
}

export async function updateScheduleSyncConfig(partial: {
  spreadsheetInput?: string;
  autoSyncEnabled?: boolean;
  intervalSeconds?: number;
}): Promise<{ ok: boolean; error?: ScheduleSyncError }> {
  const prevConfig = currentState.config;
  let nextUrl = prevConfig.spreadsheetUrl;
  let nextId = prevConfig.spreadsheetId;
  let nextPreferredGid = prevConfig.preferredGid;
  let targetChanged = false;

  if (partial.spreadsheetInput !== undefined) {
    const parsed = parseGoogleSheetTarget(partial.spreadsheetInput);
    if ('errorCode' in parsed) {
      const validationErr: ScheduleSyncError = {
        code: parsed.errorCode,
        message: parsed.message,
        occurredAt: Date.now(),
      };
      return { ok: false, error: validationErr };
    }
    nextUrl = parsed.canonicalUrl;
    nextId = parsed.spreadsheetId;
    nextPreferredGid =
      parsed.preferredGid ??
      (DEFAULT_SPREADSHEET_ID && nextId === DEFAULT_SPREADSHEET_ID
        ? DEFAULT_SCHEDULE_GID
        : undefined);
    targetChanged =
      nextId !== prevConfig.spreadsheetId || nextPreferredGid !== prevConfig.preferredGid;
  }

  const nextConfig: ScheduleSyncConfig = {
    spreadsheetUrl: nextUrl,
    spreadsheetId: nextId,
    ...(nextPreferredGid ? { preferredGid: nextPreferredGid } : {}),
    autoSyncEnabled:
      typeof partial.autoSyncEnabled === 'boolean'
        ? partial.autoSyncEnabled
        : prevConfig.autoSyncEnabled,
    intervalSeconds:
      partial.intervalSeconds !== undefined
        ? sanitizeIntervalSeconds(partial.intervalSeconds)
        : prevConfig.intervalSeconds,
    updatedAt: Date.now(),
  };

  persistConfig(nextConfig);

  if (targetChanged) {
    activeAbortController?.abort();
    inFlightPromise = null;
    inFlightForce = false;
    lastDiscoveredTargetKey = '';
    cachedScheduleTabName = undefined;

    // Try hydrating cached dataset for the new spreadsheet ID before fetching live,
    // while keeping existing fallback dataset readable if the new sheet fails.
    if (nextId !== prevConfig.spreadsheetId) {
      const cached = await readCachedDataset(nextId);
      if (cached) {
        cachedScheduleTabName = cached.sheetTitle;
        emitState({
          config: nextConfig,
          source: 'cache',
          dataset: cached.dataset,
          fingerprint: cached.fingerprint || computeDatasetFingerprint(cached.dataset),
          discoveredTitle: cached.discoveredTitle || cached.sheetTitle,
          resolvedScheduleGid: cached.scheduleGid,
          resolvedTeachersGid: cached.teachersGid,
          lastSyncedAt: cached.syncedAt,
          lastChangedAt: cached.lastChangedAt ?? cached.syncedAt,
          error: null,
        });
      } else {
        emitState({
          config: nextConfig,
          resolvedScheduleGid: nextPreferredGid,
          resolvedTeachersGid: undefined,
          error: null,
        });
      }
    } else {
      emitState({
        config: nextConfig,
        resolvedScheduleGid: nextPreferredGid,
        resolvedTeachersGid: undefined,
        error: null,
      });
    }

    await syncNow({ force: true });
    if (currentState.error) {
      return { ok: false, error: currentState.error };
    }
    return { ok: true };
  }

  emitState({ config: nextConfig });
  if (nextConfig.autoSyncEnabled) {
    scheduleNextAutoSync();
  } else {
    clearAutoSyncTimer();
  }
  return { ok: true };
}

export async function resetScheduleSyncToDefault(): Promise<void> {
  const defaultCfg = getDefaultConfig();
  defaultCfg.updatedAt = Date.now();
  persistConfig(defaultCfg);

  activeAbortController?.abort();
  inFlightPromise = null;
  inFlightForce = false;
  lastDiscoveredTargetKey = '';
  cachedScheduleTabName = undefined;

  if (!DEFAULT_SPREADSHEET_ID) {
    try {
      const staticData = await fetchSemesterScheduleDataset();
      cachedScheduleTabName = staticData.sheetTitle;
      emitState({
        config: defaultCfg,
        status: 'idle',
        source: 'static_bundle',
        dataset: staticData,
        fingerprint: computeDatasetFingerprint(staticData),
        discoveredTitle: staticData.sheetTitle,
        resolvedScheduleGid: undefined,
        resolvedTeachersGid: undefined,
        error: null,
      });
    } catch {
      emitState({
        config: defaultCfg,
        status: 'idle',
        resolvedScheduleGid: undefined,
        resolvedTeachersGid: undefined,
        error: null,
      });
    }
    return;
  }

  const cached = await readCachedDataset(DEFAULT_SPREADSHEET_ID);
  if (cached) {
    cachedScheduleTabName = cached.sheetTitle;
    emitState({
      config: defaultCfg,
      source: 'cache',
      dataset: cached.dataset,
      fingerprint: cached.fingerprint || computeDatasetFingerprint(cached.dataset),
      discoveredTitle: cached.discoveredTitle || cached.sheetTitle,
      resolvedScheduleGid: cached.scheduleGid || DEFAULT_SCHEDULE_GID,
      resolvedTeachersGid: cached.teachersGid || DEFAULT_TEACHERS_GID,
      error: null,
    });
  } else {
    if (!currentState.dataset || currentState.dataset.spreadsheetId !== DEFAULT_SPREADSHEET_ID) {
      try {
        const staticData = await fetchSemesterScheduleDataset();
        cachedScheduleTabName = staticData.sheetTitle;
        emitState({
          config: defaultCfg,
          source: 'static_bundle',
          dataset: staticData,
          fingerprint: computeDatasetFingerprint(staticData),
          discoveredTitle: staticData.sheetTitle,
          resolvedScheduleGid: DEFAULT_SCHEDULE_GID,
          resolvedTeachersGid: DEFAULT_TEACHERS_GID,
          error: null,
        });
      } catch {
        emitState({
          config: defaultCfg,
          resolvedScheduleGid: DEFAULT_SCHEDULE_GID,
          resolvedTeachersGid: DEFAULT_TEACHERS_GID,
          error: null,
        });
      }
    } else {
      emitState({
        config: defaultCfg,
        resolvedScheduleGid: DEFAULT_SCHEDULE_GID,
        resolvedTeachersGid: DEFAULT_TEACHERS_GID,
        error: null,
      });
    }
  }

  await syncNow({ force: true });
}

export function getScheduleSyncSnapshot(): ScheduleSyncState {
  return currentState;
}

export function subscribeScheduleSync(listener: (state: ScheduleSyncState) => void): () => void {
  const wasEmpty = listeners.size === 0;
  listeners.add(listener);

  if (wasEmpty) {
    attachEnvironmentListeners();
    void hydrateInitialDataset().finally(() => {
      if (listeners.size > 0 && currentState.config.spreadsheetId) {
        if (currentState.config.autoSyncEnabled || !currentState.dataset) {
          void syncNow({ force: false });
        }
      }
    });
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearAutoSyncTimer();
      detachEnvironmentListeners();
      activeAbortController?.abort();
      activeAbortController = null;
      inFlightPromise = null;
      inFlightForce = false;
    }
  };
}

export function useScheduleSheetSync(): {
  state: ScheduleSyncState;
  syncNow: (opts?: { force?: boolean }) => Promise<void>;
  updateConfig: (partial: {
    spreadsheetInput?: string;
    autoSyncEnabled?: boolean;
    intervalSeconds?: number;
  }) => Promise<{ ok: boolean; error?: ScheduleSyncError }>;
  resetToDefault: () => Promise<void>;
} {
  const state = useSyncExternalStore(
    subscribeScheduleSync,
    getScheduleSyncSnapshot,
    getScheduleSyncSnapshot
  );

  return {
    state,
    syncNow,
    updateConfig: updateScheduleSyncConfig,
    resetToDefault: resetScheduleSyncToDefault,
  };
}
