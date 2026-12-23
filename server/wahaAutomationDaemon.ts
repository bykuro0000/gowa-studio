import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {
  atomicRenameSyncWithRetry,
  getDesktopDataDir,
  loadDesktopEngineConfig,
} from './desktopEngineManager';

export type DaemonBroadcastMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'voice'
  | 'file'
  | 'location'
  | 'poll'
  | 'vcard'
  | 'event'
  | 'list';

export type DaemonBroadcastStatus =
  | 'scheduled'
  | 'running'
  | 'paused'
  | 'paused_timelock'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DaemonBroadcastRecipient {
  target: string;
  name?: string;
  variables?: Record<string, string>;
}

export interface DaemonBroadcastJob {
  id: string;
  title: string;
  session: string;
  sessionsPool?: string[];
  messageType: DaemonBroadcastMessageType;
  template: string;
  mediaUrl?: string;
  mediaFilename?: string;
  location?: {
    latitude: number;
    longitude: number;
    title?: string;
  };
  poll?: {
    name: string;
    options: string[];
    multipleAnswers?: boolean;
  };
  vcard?: {
    fullName: string;
    phoneNumber: string;
    organization?: string;
  };
  eventPayload?: {
    name: string;
    description?: string;
    startTime: number;
    endTime?: number;
    locationName?: string;
    extraGuestsAllowed?: boolean;
  };
  listPayload?: {
    title: string;
    description?: string;
    footer?: string;
    button: string;
    sections: Array<{
      title: string;
      rows: Array<{ title: string; rowId: string; description?: string }>;
    }>;
  };
  recipients: DaemonBroadcastRecipient[];
  delayMinMs: number;
  delayMaxMs: number;
  batchBreakEvery: number;
  batchBreakMs: number;
  scheduledAt: number;
  createdAt: number;
  updatedAt: number;
  status: DaemonBroadcastStatus;
  progress: {
    total: number;
    sent: number;
    failed: number;
    currentIndex: number;
  };
  lastError?: string;
  timelockReason?: string;
}

export interface DaemonAutoReplyRule {
  id: string;
  name: string;
  enabled: boolean;
  session?: string;
  keyword: string;
  matchType: 'exact' | 'contains' | 'startsWith' | 'regex';
  caseSensitive?: boolean;
  replyText: string;
  cooldownSeconds?: number;
  onlyPrivate?: boolean;
  onlyGroups?: boolean;
  markAsSeen?: boolean;
  simulateTyping?: boolean;
  hitCount?: number;
  lastTriggeredAt?: number;
}

export interface DaemonAutoReplyConfig {
  enabled: boolean;
  defaultCooldownSeconds: number;
  ignoreFromMe: boolean;
  ignoreGroups: boolean;
  rules: DaemonAutoReplyRule[];
}

export interface DaemonCallRejectConfig {
  enabled: boolean;
  session?: string;
  autoReplyText: string;
  whitelistPhones: string[];
  allowVideoCalls: boolean;
  rejectedCount: number;
}

export interface DaemonCallRejectLog {
  id: string;
  timestamp: string;
  session: string;
  from: string;
  callId: string;
  isVideo: boolean;
  action: 'rejected' | 'allowed_whitelist' | 'allowed_video' | 'error';
  replySent: boolean;
  error?: string;
}

export interface DaemonScheduledPost {
  id: string;
  targetKind: 'status' | 'channel';
  session: string;
  channelId?: string;
  mediaType: 'text' | 'image' | 'video' | 'voice';
  text: string;
  backgroundColor?: string;
  font?: number;
  mediaUrl?: string;
  contacts?: string[];
  scheduledAt: number;
  status: 'scheduled' | 'sending' | 'sent' | 'failed';
  createdAt: number;
  sentAt?: number;
  error?: string;
}

export interface DaemonCrmTrackerStore {
  pollVotes: Array<{
    id: string;
    timestamp: string;
    session: string;
    pollMessageId: string;
    voterChatId: string;
    selectedOptions: string[];
  }>;
  eventResponses: Array<{
    id: string;
    timestamp: string;
    session: string;
    eventMessageId: string;
    participantId: string;
    response: string;
  }>;
  labels: Array<{
    id: string;
    session: string;
    name: string;
    colorHex?: string;
    updatedAt: string;
  }>;
  chatLabels: Record<string, Record<string, string[]>>; // session -> chatId -> labelIds[]
  autoReplyLogs: Array<{
    id: string;
    timestamp: string;
    session: string;
    chatId: string;
    incomingText: string;
    replyText: string;
    ruleKeyword: string;
    status: 'sent' | 'failed';
    error?: string;
  }>;
  callLogs: DaemonCallRejectLog[];
}

export interface AutomationDaemonState {
  running: boolean;
  tickIntervalMs: number;
  lastTickAt: string | null;
  activeBroadcastId: string | null;
  timelockedSessions: Record<string, { code?: number; reason: string; at: string }>;
  counts: {
    broadcasts: number;
    scheduledBroadcasts: number;
    autoreplyRules: number;
    scheduledPosts: number;
    pollVotes: number;
    eventResponses: number;
    callLogs: number;
  };
}

const DEFAULT_TICK_MS = 12000;
const MAX_TRACKED_ITEMS = 300;

let daemonDataDirOverride: string | null = null;
let daemonTimer: NodeJS.Timeout | null = null;
let daemonTickRunning = false;
let activeAbortController: AbortController | null = null;
let lastTickIso: string | null = null;
let activeBroadcastId: string | null = null;

// In-memory cooldown & dedup caches (bounded)
const autoReplyCooldownMap = new Map<string, number>();
const processedMessageIds = new Map<string, number>();
const timelockedSessions: Record<string, { code?: number; reason: string; at: string }> = {};

export function configureAutomationDaemon(opts: { dataDir?: string }): void {
  if (opts.dataDir) {
    daemonDataDirOverride = opts.dataDir;
  }
}

function resolveDir(): string {
  const dir = daemonDataDirOverride || getDesktopDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function filePath(name: string): string {
  return path.join(resolveDir(), name);
}

function readStore<T>(filename: string, fallback: T): T {
  const p = filePath(filename);
  if (!fs.existsSync(p)) return fallback;
  try {
    const raw = fs.readFileSync(p, 'utf-8');
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStore(filename: string, data: unknown): void {
  const p = filePath(filename);
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  atomicRenameSyncWithRetry(tmp, p);
}

export function cleanDaemonPhone(raw: string): string {
  return String(raw || '').replace(/[^\d]/g, '');
}

export function formatDaemonChatId(target: string): string {
  const trimmed = String(target || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return trimmed;
  if (digits.startsWith('08')) return `62${digits.slice(1)}@c.us`;
  if (digits.startsWith('8') && digits.length >= 9 && digits.length <= 13) {
    return `62${digits}@c.us`;
  }
  return `${digits}@c.us`;
}

export function isSafeDaemonRegex(pattern: string): boolean {
  if (!pattern || pattern.length > 160) return false;
  if (/(\+|\*|\{)\s*(\+|\*|\{)/.test(pattern)) return false;
  if (/\([^)]*(\+|\*)[^)]*\)\s*(\+|\*|\{)/.test(pattern)) return false;
  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

export function matchDaemonAutoReplyRule(
  rule: Pick<DaemonAutoReplyRule, 'keyword' | 'matchType' | 'caseSensitive' | 'enabled'>,
  incomingText: string
): boolean {
  if (!rule.enabled) return false;
  const kwRaw = String(rule.keyword || '').trim();
  if (!kwRaw) return false;

  const text = rule.caseSensitive ? incomingText.trim() : incomingText.trim().toLowerCase();
  const kw = rule.caseSensitive ? kwRaw : kwRaw.toLowerCase();

  switch (rule.matchType) {
    case 'exact':
      return text === kw;
    case 'startsWith':
      return text.startsWith(kw);
    case 'regex':
      if (!isSafeDaemonRegex(kwRaw)) return false;
      try {
        return new RegExp(kwRaw, rule.caseSensitive ? '' : 'i').test(incomingText);
      } catch {
        return false;
      }
    case 'contains':
    default:
      return text.includes(kw);
  }
}

export function renderDaemonSpintax(
  template: string,
  variables: Record<string, string> = {},
  injectZeroWidthSalt = true
): string {
  let out = String(template || '');

  // Expand innermost {a|b|c} blocks iteratively (max 8 passes for nested spintax)
  for (let pass = 0; pass < 8; pass++) {
    const next = out.replace(/\{([^{}]+)\}/g, (full, inner: string) => {
      if (!inner.includes('|')) return full;
      const options = inner.split('|');
      const pick = options[crypto.randomInt(0, options.length)] ?? '';
      return pick;
    });
    if (next === out) break;
    out = next;
  }

  const now = new Date();
  const defaults: Record<string, string> = {
    tanggal: now.toLocaleDateString('id-ID'),
    waktu: now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
  };
  const merged = { ...defaults, ...variables };

  out = out.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key: string) => {
    const lower = key.toLowerCase();
    return merged[key] ?? merged[lower] ?? '';
  });

  if (injectZeroWidthSalt && out.length > 0) {
    const salts = ['\u200B', '\u200C', '\u200D', '\u2060'];
    const suffix = salts[crypto.randomInt(0, salts.length)] + salts[crypto.randomInt(0, salts.length)];
    out = `${out}${suffix}`;
  }

  return out;
}

export type WahaLocalRequestFn = (
  endpoint: string,
  options?: { method?: string; body?: unknown; timeoutMs?: number }
) => Promise<{ ok: boolean; status: number; data: any }>;

async function defaultCallLocalWaha(
  endpoint: string,
  options: { method?: string; body?: unknown; timeoutMs?: number } = {}
): Promise<{ ok: boolean; status: number; data: any }> {
  const cfg = loadDesktopEngineConfig();
  const method = (options.method || 'GET').toUpperCase();
  const payload = options.body !== undefined ? JSON.stringify(options.body) : null;
  const normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: cfg.wahaPort,
        path: normalizedPath,
        method,
        timeout: options.timeoutMs || 15000,
        headers: {
          Accept: 'application/json',
          ...(cfg.apiKey ? { 'X-Api-Key': cfg.apiKey } : {}),
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
              }
            : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8');
          let parsed: any = text;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            // plain text fallback
          }
          const code = res.statusCode || 0;
          resolve({
            ok: code >= 200 && code < 300,
            status: code,
            data: parsed,
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 504, data: { error: 'WAHA timeout' } });
    });
    req.on('error', (err) => {
      resolve({ ok: false, status: 503, data: { error: err.message } });
    });
    if (payload) req.write(payload);
    req.end();
  });
}

let wahaCaller: WahaLocalRequestFn = defaultCallLocalWaha;

export function setDaemonWahaCallerForTests(fn: WahaLocalRequestFn | null): void {
  wahaCaller = fn || defaultCallLocalWaha;
}

// ---------- Persistence Getters / Setters ----------

export function listBroadcastJobs(): DaemonBroadcastJob[] {
  return readStore<DaemonBroadcastJob[]>('automation-broadcasts.json', []);
}

export function saveBroadcastJobs(jobs: DaemonBroadcastJob[]): DaemonBroadcastJob[] {
  const safe = Array.isArray(jobs) ? jobs.slice(0, 100) : [];
  writeStore('automation-broadcasts.json', safe);
  return safe;
}

export function upsertBroadcastJob(input: Partial<DaemonBroadcastJob> & { title: string; recipients: DaemonBroadcastRecipient[] }): DaemonBroadcastJob {
  const jobs = listBroadcastJobs();
  const now = Date.now();
  const existingIdx = input.id ? jobs.findIndex((j) => j.id === input.id) : -1;

  const recipients = Array.isArray(input.recipients) ? input.recipients.filter((r) => r && r.target) : [];
  if (existingIdx >= 0) {
    const prev = jobs[existingIdx];
    const updated: DaemonBroadcastJob = {
      ...prev,
      ...input,
      recipients: recipients.length > 0 ? recipients : prev.recipients,
      progress: input.progress || {
        ...prev.progress,
        total: (recipients.length > 0 ? recipients : prev.recipients).length,
      },
      updatedAt: now,
    };
    jobs[existingIdx] = updated;
    saveBroadcastJobs(jobs);
    return updated;
  }

  const created: DaemonBroadcastJob = {
    id: input.id || `bc-${now}-${crypto.randomBytes(3).toString('hex')}`,
    title: String(input.title || 'Broadcast WAHA'),
    session: String(input.session || 'default'),
    sessionsPool: Array.isArray(input.sessionsPool) ? input.sessionsPool : undefined,
    messageType: input.messageType || 'text',
    template: String(input.template || ''),
    mediaUrl: input.mediaUrl,
    mediaFilename: input.mediaFilename,
    location: input.location,
    poll: input.poll,
    vcard: input.vcard,
    eventPayload: input.eventPayload,
    listPayload: input.listPayload,
    recipients,
    delayMinMs: Math.max(500, Number(input.delayMinMs) || 3500),
    delayMaxMs: Math.max(800, Number(input.delayMaxMs) || 7500),
    batchBreakEvery: Math.max(0, Number(input.batchBreakEvery) || 20),
    batchBreakMs: Math.max(0, Number(input.batchBreakMs) || 30000),
    scheduledAt: typeof input.scheduledAt === 'number' ? input.scheduledAt : now,
    createdAt: now,
    updatedAt: now,
    status: input.status || 'scheduled',
    progress: {
      total: recipients.length,
      sent: 0,
      failed: 0,
      currentIndex: 0,
    },
  };
  saveBroadcastJobs([created, ...jobs]);
  return created;
}

export function deleteBroadcastJob(id: string): boolean {
  const jobs = listBroadcastJobs();
  const next = jobs.filter((j) => j.id !== id);
  if (next.length === jobs.length) return false;
  saveBroadcastJobs(next);
  return true;
}

export function getAutoReplyConfig(): DaemonAutoReplyConfig {
  return readStore<DaemonAutoReplyConfig>('automation-autoreply.json', {
    enabled: false,
    defaultCooldownSeconds: 30,
    ignoreFromMe: true,
    ignoreGroups: false,
    rules: [],
  });
}

export function saveAutoReplyConfig(patch: Partial<DaemonAutoReplyConfig>): DaemonAutoReplyConfig {
  const current = getAutoReplyConfig();
  const next: DaemonAutoReplyConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    defaultCooldownSeconds:
      typeof patch.defaultCooldownSeconds === 'number'
        ? Math.max(0, Math.min(86400, patch.defaultCooldownSeconds))
        : current.defaultCooldownSeconds,
    ignoreFromMe: typeof patch.ignoreFromMe === 'boolean' ? patch.ignoreFromMe : current.ignoreFromMe,
    ignoreGroups: typeof patch.ignoreGroups === 'boolean' ? patch.ignoreGroups : current.ignoreGroups,
    rules: Array.isArray(patch.rules) ? patch.rules.slice(0, 200) : current.rules,
  };
  writeStore('automation-autoreply.json', next);
  return next;
}

export function getCallRejectConfig(): DaemonCallRejectConfig {
  return readStore<DaemonCallRejectConfig>('automation-call-reject.json', {
    enabled: false,
    session: '',
    autoReplyText:
      'Maaf, nomor ini tidak menerima panggilan telepon langsung. Silakan kirim pesan teks.',
    whitelistPhones: [],
    allowVideoCalls: false,
    rejectedCount: 0,
  });
}

export function saveCallRejectConfig(patch: Partial<DaemonCallRejectConfig>): DaemonCallRejectConfig {
  const current = getCallRejectConfig();
  const next: DaemonCallRejectConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    session: typeof patch.session === 'string' ? patch.session.trim() : current.session,
    autoReplyText:
      typeof patch.autoReplyText === 'string' ? patch.autoReplyText : current.autoReplyText,
    whitelistPhones: Array.isArray(patch.whitelistPhones)
      ? patch.whitelistPhones.map((p) => cleanDaemonPhone(p)).filter(Boolean)
      : current.whitelistPhones,
    allowVideoCalls:
      typeof patch.allowVideoCalls === 'boolean' ? patch.allowVideoCalls : current.allowVideoCalls,
    rejectedCount:
      typeof patch.rejectedCount === 'number' ? patch.rejectedCount : current.rejectedCount,
  };
  writeStore('automation-call-reject.json', next);
  return next;
}

export function listScheduledPosts(): DaemonScheduledPost[] {
  return readStore<DaemonScheduledPost[]>('automation-scheduled-posts.json', []);
}

export function saveScheduledPosts(posts: DaemonScheduledPost[]): DaemonScheduledPost[] {
  const safe = Array.isArray(posts) ? posts.slice(0, 200) : [];
  writeStore('automation-scheduled-posts.json', safe);
  return safe;
}

export function upsertScheduledPost(input: Partial<DaemonScheduledPost> & { session: string; text?: string }): DaemonScheduledPost {
  const posts = listScheduledPosts();
  const now = Date.now();
  const post: DaemonScheduledPost = {
    id: input.id || `post-${now}-${crypto.randomBytes(3).toString('hex')}`,
    targetKind: input.targetKind === 'channel' ? 'channel' : 'status',
    session: input.session || 'default',
    channelId: input.channelId,
    mediaType: input.mediaType || 'text',
    text: String(input.text || ''),
    backgroundColor: input.backgroundColor || '#0f766e',
    font: typeof input.font === 'number' ? input.font : 1,
    mediaUrl: input.mediaUrl,
    contacts: Array.isArray(input.contacts) ? input.contacts : undefined,
    scheduledAt: typeof input.scheduledAt === 'number' ? input.scheduledAt : now,
    status: input.status || 'scheduled',
    createdAt: input.createdAt || now,
  };
  saveScheduledPosts([post, ...posts.filter((p) => p.id !== post.id)]);
  return post;
}

export function deleteScheduledPost(id: string): boolean {
  const posts = listScheduledPosts();
  const next = posts.filter((p) => p.id !== id);
  if (next.length === posts.length) return false;
  saveScheduledPosts(next);
  return true;
}

export function getCrmTrackerStore(): DaemonCrmTrackerStore {
  return readStore<DaemonCrmTrackerStore>('automation-crm-tracker.json', {
    pollVotes: [],
    eventResponses: [],
    labels: [],
    chatLabels: {},
    autoReplyLogs: [],
    callLogs: [],
  });
}

function saveCrmTrackerStore(store: DaemonCrmTrackerStore): void {
  writeStore('automation-crm-tracker.json', {
    pollVotes: store.pollVotes.slice(0, MAX_TRACKED_ITEMS),
    eventResponses: store.eventResponses.slice(0, MAX_TRACKED_ITEMS),
    labels: store.labels.slice(0, 200),
    chatLabels: store.chatLabels || {},
    autoReplyLogs: store.autoReplyLogs.slice(0, MAX_TRACKED_ITEMS),
    callLogs: store.callLogs.slice(0, MAX_TRACKED_ITEMS),
  });
}

export function pauseBroadcastsForTimelock(session: string, code: number, reason: string): number {
  timelockedSessions[session] = {
    code,
    reason,
    at: new Date().toISOString(),
  };
  const jobs = listBroadcastJobs();
  let changed = 0;
  const next = jobs.map((job) => {
    const usesSession =
      job.session === session || (Array.isArray(job.sessionsPool) && job.sessionsPool.includes(session));
    if (usesSession && (job.status === 'running' || job.status === 'scheduled')) {
      changed += 1;
      return {
        ...job,
        status: 'paused_timelock' as const,
        timelockReason: reason,
        updatedAt: Date.now(),
      };
    }
    return job;
  });
  if (changed > 0) {
    saveBroadcastJobs(next);
  }
  return changed;
}

// ---------- Webhook Event Processor ----------

export async function processWahaWebhookForAutomation(
  eventName: string,
  sessionName: string,
  payload: any
): Promise<{ handledActions: string[] }> {
  const handledActions: string[] = [];
  const data = payload?.payload || payload || {};

  // 1. Session status / Timelock 463 guard
  if (eventName === 'session.status') {
    const statusStr = String(data.status || '').toUpperCase();
    const errCode = Number(data.code || data.statusCode || 0);
    const errMsg = String(data.message || data.reason || statusStr);
    if (errCode === 463 || /timelock|463|logged.?out|banned/i.test(errMsg)) {
      const paused = pauseBroadcastsForTimelock(
        sessionName,
        errCode || 463,
        `Session ${sessionName}: ${errMsg}`
      );
      handledActions.push(`timelock_guard(paused=${paused})`);
    } else if (statusStr === 'WORKING') {
      delete timelockedSessions[sessionName];
      handledActions.push('session_working');
    }
  }

  // 2. Call Auto-Rejector
  if (eventName === 'call.received') {
    const cfg = getCallRejectConfig();
    const callerRaw = String(data.from || data.caller || data.chatId || '');
    const callId = String(data.id || data.callId || '');
    const isVideo = Boolean(data.isVideo);
    const callerDigits = cleanDaemonPhone(callerRaw);
    const sessionMatches = !cfg.session || cfg.session === sessionName;

    if (cfg.enabled && sessionMatches && callerRaw && callId) {
      const isWhitelisted = cfg.whitelistPhones.some((w) => w && callerDigits.endsWith(w));
      const store = getCrmTrackerStore();

      if (isWhitelisted) {
        store.callLogs.unshift({
          id: `call-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: new Date().toISOString(),
          session: sessionName,
          from: callerRaw,
          callId,
          isVideo,
          action: 'allowed_whitelist',
          replySent: false,
        });
        saveCrmTrackerStore(store);
        handledActions.push('call_allowed_whitelist');
      } else if (isVideo && cfg.allowVideoCalls) {
        store.callLogs.unshift({
          id: `call-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: new Date().toISOString(),
          session: sessionName,
          from: callerRaw,
          callId,
          isVideo,
          action: 'allowed_video',
          replySent: false,
        });
        saveCrmTrackerStore(store);
        handledActions.push('call_allowed_video');
      } else {
        const rejectRes = await wahaCaller(`/api/${encodeURIComponent(sessionName)}/calls/reject`, {
          method: 'POST',
          body: { from: callerRaw, id: callId },
        });
        let replySent = false;
        if (rejectRes.ok && cfg.autoReplyText.trim()) {
          const replyRes = await wahaCaller('/api/sendText', {
            method: 'POST',
            body: {
              session: sessionName,
              chatId: formatDaemonChatId(callerRaw),
              text: renderDaemonSpintax(cfg.autoReplyText, { hp: callerDigits }, false),
            },
          });
          replySent = replyRes.ok;
        }
        saveCallRejectConfig({ rejectedCount: cfg.rejectedCount + (rejectRes.ok ? 1 : 0) });
        store.callLogs.unshift({
          id: `call-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: new Date().toISOString(),
          session: sessionName,
          from: callerRaw,
          callId,
          isVideo,
          action: rejectRes.ok ? 'rejected' : 'error',
          replySent,
          error: rejectRes.ok ? undefined : String(rejectRes.data?.error || `HTTP ${rejectRes.status}`),
        });
        saveCrmTrackerStore(store);
        handledActions.push(rejectRes.ok ? 'call_rejected' : 'call_reject_failed');
      }
    }
  }

  // 3. Poll Votes Live Tracker
  if (eventName === 'poll.vote' || eventName === 'poll.vote.failed') {
    const store = getCrmTrackerStore();
    const voteObj = data.vote || data;
    const pollMsgId = String(
      data.poll?.id || data.pollMessageId || voteMsgFallbackId(data)
    );
    const voterChatId = String(voteObj.from || data.from || data.voter || 'unknown');
    const selectedOptions = Array.isArray(voteObj.selectedOptions)
      ? voteObj.selectedOptions.map(String)
      : Array.isArray(data.selectedOptions)
      ? data.selectedOptions.map(String)
      : [];

    store.pollVotes.unshift({
      id: `pv-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: new Date().toISOString(),
      session: sessionName,
      pollMessageId: pollMsgId,
      voterChatId,
      selectedOptions,
    });
    saveCrmTrackerStore(store);
    handledActions.push('poll_vote_tracked');
  }

  // 4. Event RSVP Live Tracker (GOWS Exclusive)
  if (eventName === 'event.response' || eventName === 'event.response.failed') {
    const store = getCrmTrackerStore();
    const eventMessageId = String(
      data.eventCreationKey?.id || data.eventMessageId || data.id || 'unknown'
    );
    const participantId = String(
      data.sender || data.from || data.participant || 'unknown'
    );
    const response = String(
      data.eventResponseMessage?.response || data.response || 'UNKNOWN'
    );
    store.eventResponses.unshift({
      id: `ev-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: new Date().toISOString(),
      session: sessionName,
      eventMessageId,
      participantId,
      response,
    });
    saveCrmTrackerStore(store);
    handledActions.push('event_response_tracked');
  }

  // 5. CRM Labels Live Sync
  if (eventName === 'label.upsert' && data.id) {
    const store = getCrmTrackerStore();
    const idx = store.labels.findIndex(
      (l) => l.session === sessionName && l.id === String(data.id)
    );
    const entry = {
      id: String(data.id),
      session: sessionName,
      name: String(data.name || 'Label'),
      colorHex: data.colorHex ? String(data.colorHex) : undefined,
      updatedAt: new Date().toISOString(),
    };
    if (idx >= 0) store.labels[idx] = entry;
    else store.labels.unshift(entry);
    saveCrmTrackerStore(store);
    handledActions.push('label_upserted');
  } else if (eventName === 'label.deleted' && data.id) {
    const store = getCrmTrackerStore();
    store.labels = store.labels.filter(
      (l) => !(l.session === sessionName && l.id === String(data.id))
    );
    saveCrmTrackerStore(store);
    handledActions.push('label_deleted');
  } else if (eventName === 'label.chat.added' && data.chatId && data.labelId) {
    const store = getCrmTrackerStore();
    store.chatLabels[sessionName] ||= {};
    store.chatLabels[sessionName][data.chatId] ||= [];
    if (!store.chatLabels[sessionName][data.chatId].includes(String(data.labelId))) {
      store.chatLabels[sessionName][data.chatId].push(String(data.labelId));
    }
    saveCrmTrackerStore(store);
    handledActions.push('label_chat_added');
  } else if (eventName === 'label.chat.deleted' && data.chatId && data.labelId) {
    const store = getCrmTrackerStore();
    if (store.chatLabels[sessionName]?.[data.chatId]) {
      store.chatLabels[sessionName][data.chatId] = store.chatLabels[sessionName][
        data.chatId
      ].filter((id) => id !== String(data.labelId));
    }
    saveCrmTrackerStore(store);
    handledActions.push('label_chat_deleted');
  }

  // 6. Server-Side 24/7 Auto-Reply Engine
  if (eventName === 'message' || eventName === 'message.any') {
    const cfg = getAutoReplyConfig();
    const fromMe = Boolean(data.fromMe);
    const chatId = String(data.from || data.chatId || '');
    const msgId = String(data.id || '');
    const text = String(data.body || data.text || data.caption || '').trim();
    const isGroup = chatId.endsWith('@g.us');
    const isStatus = chatId === 'status@broadcast' || chatId.endsWith('@newsletter');

    if (
      cfg.enabled &&
      chatId &&
      text &&
      !isStatus &&
      !(cfg.ignoreFromMe && fromMe) &&
      !(cfg.ignoreGroups && isGroup)
    ) {
      if (msgId && processedMessageIds.has(msgId)) {
        return { handledActions };
      }
      if (msgId) {
        processedMessageIds.set(msgId, Date.now());
        if (processedMessageIds.size > 500) {
          const firstKey = processedMessageIds.keys().next().value;
          if (firstKey) processedMessageIds.delete(firstKey);
        }
      }

      const matched = cfg.rules.find((rule) => {
        if (!rule.enabled) return false;
        if (rule.session && rule.session !== sessionName) return false;
        if (rule.onlyPrivate && isGroup) return false;
        if (rule.onlyGroups && !isGroup) return false;
        return matchDaemonAutoReplyRule(rule, text);
      });

      if (matched) {
        const cdKey = `${sessionName}:${chatId}:${matched.id}`;
        const cdSec =
          typeof matched.cooldownSeconds === 'number'
            ? matched.cooldownSeconds
            : cfg.defaultCooldownSeconds;
        const lastHit = autoReplyCooldownMap.get(cdKey) || 0;

        if (Date.now() - lastHit >= cdSec * 1000) {
          autoReplyCooldownMap.set(cdKey, Date.now());
          if (matched.markAsSeen) {
            await wahaCaller('/api/sendSeen', {
              method: 'POST',
              body: { session: sessionName, chatId },
            });
          }
          if (matched.simulateTyping) {
            await wahaCaller('/api/startTyping', {
              method: 'POST',
              body: { session: sessionName, chatId },
            });
          }

          const renderedReply = renderDaemonSpintax(
            matched.replyText,
            {
              nama: String(data._data?.notifyName || data.pushName || ''),
              hp: cleanDaemonPhone(chatId),
            },
            true
          );

          const sendRes = await wahaCaller('/api/sendText', {
            method: 'POST',
            body: {
              session: sessionName,
              chatId,
              text: renderedReply,
              ...(msgId ? { reply_to: msgId } : {}),
            },
          });

          if (matched.simulateTyping) {
            void wahaCaller('/api/stopTyping', {
              method: 'POST',
              body: { session: sessionName, chatId },
            });
          }

          const updatedRules = cfg.rules.map((r) =>
            r.id === matched.id
              ? { ...r, hitCount: (r.hitCount || 0) + 1, lastTriggeredAt: Date.now() }
              : r
          );
          saveAutoReplyConfig({ rules: updatedRules });

          const store = getCrmTrackerStore();
          store.autoReplyLogs.unshift({
            id: `ar-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: new Date().toISOString(),
            session: sessionName,
            chatId,
            incomingText: text.slice(0, 300),
            replyText: renderedReply.slice(0, 300),
            ruleKeyword: matched.keyword,
            status: sendRes.ok ? 'sent' : 'failed',
            error: sendRes.ok ? undefined : String(sendRes.data?.error || `HTTP ${sendRes.status}`),
          });
          saveCrmTrackerStore(store);
          handledActions.push(sendRes.ok ? 'autoreply_sent' : 'autoreply_failed');
        }
      }
    }
  }

  return { handledActions };
}

function voteMsgFallbackId(data: any): string {
  if (data?.pollCreationMessageKey?.id) return String(data.pollCreationMessageKey.id);
  if (data?.id) return String(data.id);
  return 'unknown';
}

// ---------- Dispatch Helpers ----------

async function dispatchBroadcastRecipient(
  job: DaemonBroadcastJob,
  sessionName: string,
  rec: DaemonBroadcastRecipient
): Promise<{ ok: boolean; status: number; error?: string }> {
  const chatId = formatDaemonChatId(rec.target);
  const vars = {
    nama: rec.name || '',
    hp: cleanDaemonPhone(rec.target),
    ...(rec.variables || {}),
  };
  const renderedText = renderDaemonSpintax(job.template, vars, true);

  let endpoint = '/api/sendText';
  let body: Record<string, unknown> = {
    session: sessionName,
    chatId,
    text: renderedText,
    linkPreview: true,
  };

  switch (job.messageType) {
    case 'image':
      endpoint = '/api/sendImage';
      body = {
        session: sessionName,
        chatId,
        file: { url: job.mediaUrl || '' },
        caption: renderedText,
      };
      break;
    case 'video':
      endpoint = '/api/sendVideo';
      body = {
        session: sessionName,
        chatId,
        file: { url: job.mediaUrl || '' },
        caption: renderedText,
      };
      break;
    case 'voice':
      endpoint = '/api/sendVoice';
      body = {
        session: sessionName,
        chatId,
        file: { url: job.mediaUrl || '' },
      };
      break;
    case 'file':
      endpoint = '/api/sendFile';
      body = {
        session: sessionName,
        chatId,
        file: { url: job.mediaUrl || '', filename: job.mediaFilename || 'lampiran' },
        caption: renderedText,
      };
      break;
    case 'location':
      endpoint = '/api/sendLocation';
      body = {
        session: sessionName,
        chatId,
        latitude: job.location?.latitude ?? 0,
        longitude: job.location?.longitude ?? 0,
        title: job.location?.title || renderedText,
      };
      break;
    case 'poll':
      endpoint = '/api/sendPoll';
      body = {
        session: sessionName,
        chatId,
        poll: {
          name: renderDaemonSpintax(job.poll?.name || renderedText, vars, false),
          options: job.poll?.options || ['Ya', 'Tidak'],
          multipleAnswers: Boolean(job.poll?.multipleAnswers),
        },
      };
      break;
    case 'vcard':
      endpoint = '/api/sendContactVcard';
      body = {
        session: sessionName,
        chatId,
        contacts: [
          {
            fullName: job.vcard?.fullName || rec.name || 'Kontak',
            phoneNumber: job.vcard?.phoneNumber || rec.target,
            organization: job.vcard?.organization,
          },
        ],
      };
      break;
    case 'event':
      endpoint = `/api/${encodeURIComponent(sessionName)}/events`;
      body = {
        chatId,
        event: {
          name: job.eventPayload?.name || renderedText || 'Acara',
          description: job.eventPayload?.description || '',
          startTime: job.eventPayload?.startTime || Math.floor(Date.now() / 1000) + 3600,
          ...(job.eventPayload?.endTime ? { endTime: job.eventPayload.endTime } : {}),
          ...(job.eventPayload?.locationName
            ? { location: { name: job.eventPayload.locationName } }
            : {}),
          extraGuestsAllowed: job.eventPayload?.extraGuestsAllowed ?? true,
        },
      };
      break;
    case 'list':
      endpoint = '/api/sendList';
      body = {
        session: sessionName,
        chatId,
        message: {
          title: job.listPayload?.title || 'Menu Pilihan',
          description: job.listPayload?.description || renderedText,
          footer: job.listPayload?.footer || 'GoWa Studio',
          button: job.listPayload?.button || 'Buka Menu',
          sections: job.listPayload?.sections || [],
        },
      };
      break;
  }

  const res = await wahaCaller(endpoint, { method: 'POST', body });
  return {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : String(res.data?.message || res.data?.error || `HTTP ${res.status}`),
  };
}

function sleepAbortableMs(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    timer.unref();
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function processScheduledPosts(): Promise<void> {
  const posts = listScheduledPosts();
  const now = Date.now();
  let modified = false;

  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    if (post.status !== 'scheduled' || post.scheduledAt > now) continue;

    modified = true;
    post.status = 'sending';
    saveScheduledPosts(posts);

    let endpoint = `/api/${encodeURIComponent(post.session)}/status/text`;
    let body: Record<string, unknown> = {
      text: renderDaemonSpintax(post.text, {}, false),
      backgroundColor: post.backgroundColor || '#0f766e',
      font: post.font ?? 1,
      ...(post.contacts?.length ? { contacts: post.contacts } : {}),
    };

    if (post.targetKind === 'channel' && post.channelId) {
      const chId = post.channelId.includes('@') ? post.channelId : `${post.channelId}@newsletter`;
      if (post.mediaType === 'image' && post.mediaUrl) {
        endpoint = '/api/sendImage';
        body = { session: post.session, chatId: chId, file: { url: post.mediaUrl }, caption: post.text };
      } else if (post.mediaType === 'video' && post.mediaUrl) {
        endpoint = '/api/sendVideo';
        body = { session: post.session, chatId: chId, file: { url: post.mediaUrl }, caption: post.text };
      } else {
        endpoint = '/api/sendText';
        body = { session: post.session, chatId: chId, text: post.text };
      }
    } else if (post.mediaType === 'image' && post.mediaUrl) {
      endpoint = `/api/${encodeURIComponent(post.session)}/status/image`;
      body = {
        file: { url: post.mediaUrl },
        caption: post.text,
        ...(post.contacts?.length ? { contacts: post.contacts } : {}),
      };
    } else if (post.mediaType === 'video' && post.mediaUrl) {
      endpoint = `/api/${encodeURIComponent(post.session)}/status/video`;
      body = {
        file: { url: post.mediaUrl },
        caption: post.text,
        ...(post.contacts?.length ? { contacts: post.contacts } : {}),
      };
    } else if (post.mediaType === 'voice' && post.mediaUrl) {
      endpoint = `/api/${encodeURIComponent(post.session)}/status/voice`;
      body = {
        file: { url: post.mediaUrl },
        backgroundColor: post.backgroundColor || '#0f766e',
        ...(post.contacts?.length ? { contacts: post.contacts } : {}),
      };
    }

    const res = await wahaCaller(endpoint, { method: 'POST', body });
    post.status = res.ok ? 'sent' : 'failed';
    post.sentAt = res.ok ? Date.now() : undefined;
    post.error = res.ok ? undefined : String(res.data?.error || `HTTP ${res.status}`);
  }

  if (modified) {
    saveScheduledPosts(posts);
  }
}

export async function tickAutomationDaemon(): Promise<{ processedBroadcasts: number }> {
  if (daemonTickRunning) return { processedBroadcasts: 0 };
  daemonTickRunning = true;
  lastTickIso = new Date().toISOString();
  activeAbortController = new AbortController();
  const signal = activeAbortController.signal;
  let processedBroadcasts = 0;

  try {
    await processScheduledPosts();

    const jobs = listBroadcastJobs();
    const now = Date.now();
    const dueJob = jobs.find(
      (j) =>
        (j.status === 'scheduled' && j.scheduledAt <= now) ||
        j.status === 'running'
    );

    if (!dueJob) {
      return { processedBroadcasts };
    }

    activeBroadcastId = dueJob.id;
    const pool =
      Array.isArray(dueJob.sessionsPool) && dueJob.sessionsPool.length > 0
        ? dueJob.sessionsPool
        : [dueJob.session || 'default'];

    dueJob.status = 'running';
    dueJob.updatedAt = Date.now();
    saveBroadcastJobs(jobs);

    // Run up to 1 batch per tick (or full queue if small) so timer never stalls indefinitely
    for (let idx = dueJob.progress.currentIndex; idx < dueJob.recipients.length; idx++) {
      if (signal.aborted) break;

      // Refresh status from disk in case user clicked pause/cancel via API
      const latestList = listBroadcastJobs();
      const latest = latestList.find((x) => x.id === dueJob.id);
      if (!latest || latest.status === 'paused' || latest.status === 'cancelled' || latest.status === 'paused_timelock') {
        break;
      }

      const sessionName = pool[idx % pool.length];
      if (timelockedSessions[sessionName]) {
        latest.status = 'paused_timelock';
        latest.timelockReason = timelockedSessions[sessionName].reason;
        latest.updatedAt = Date.now();
        saveBroadcastJobs(latestList);
        break;
      }

      const recipient = dueJob.recipients[idx];
      const result = await dispatchBroadcastRecipient(dueJob, sessionName, recipient);

      if (result.status === 463 || /463|timelock/i.test(result.error || '')) {
        pauseBroadcastsForTimelock(sessionName, 463, result.error || 'Timelock 463 terdeteksi');
        break;
      }

      if (result.ok) {
        latest.progress.sent += 1;
      } else {
        latest.progress.failed += 1;
        latest.lastError = result.error;
      }
      latest.progress.currentIndex = idx + 1;
      latest.updatedAt = Date.now();

      if (latest.progress.currentIndex >= dueJob.recipients.length) {
        latest.status =
          latest.progress.sent === 0 && latest.progress.failed > 0 ? 'failed' : 'completed';
      }
      saveBroadcastJobs(latestList);
      processedBroadcasts += 1;

      if (latest.progress.currentIndex < dueJob.recipients.length) {
        const minD = Math.max(200, dueJob.delayMinMs);
        const maxD = Math.max(minD, dueJob.delayMaxMs);
        const jitter = minD + crypto.randomInt(0, maxD - minD + 1);
        const isBatchBreak =
          dueJob.batchBreakEvery > 0 &&
          latest.progress.currentIndex % dueJob.batchBreakEvery === 0;
        const sleepMs = isBatchBreak ? dueJob.batchBreakMs : jitter;
        const ok = await sleepAbortableMs(sleepMs, signal);
        if (!ok) break;
      }
    }
  } finally {
    activeBroadcastId = null;
    activeAbortController = null;
    daemonTickRunning = false;
  }

  return { processedBroadcasts };
}

export function startAutomationDaemon(): void {
  if (daemonTimer) return;
  daemonTimer = setInterval(() => {
    void tickAutomationDaemon();
  }, DEFAULT_TICK_MS);
  daemonTimer.unref();
}

export function stopAutomationDaemon(): void {
  if (daemonTimer) {
    clearInterval(daemonTimer);
    daemonTimer = null;
  }
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
}

export function getAutomationDaemonState(): AutomationDaemonState {
  const broadcasts = listBroadcastJobs();
  const autoReply = getAutoReplyConfig();
  const posts = listScheduledPosts();
  const store = getCrmTrackerStore();

  return {
    running: Boolean(daemonTimer),
    tickIntervalMs: DEFAULT_TICK_MS,
    lastTickAt: lastTickIso,
    activeBroadcastId,
    timelockedSessions: { ...timelockedSessions },
    counts: {
      broadcasts: broadcasts.length,
      scheduledBroadcasts: broadcasts.filter((b) => b.status === 'scheduled' || b.status === 'running').length,
      autoreplyRules: autoReply.rules.length,
      scheduledPosts: posts.filter((p) => p.status === 'scheduled').length,
      pollVotes: store.pollVotes.length,
      eventResponses: store.eventResponses.length,
      callLogs: store.callLogs.length,
    },
  };
}
