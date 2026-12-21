/**
 * Background Automation Runner for WAHA Center:
 * 1. Live Auto-Reply Engine (Hybrid Companion Webhook + Direct WAHA Read-Only Chat Polling)
 * 2. Due Scheduled Message / Broadcast Dispatcher with Cross-Tab Lease Lock
 *
 * Designed for dynamic import from App.tsx so it stays out of the initial bundle
 * until Auto-Reply is enabled or pending scheduled jobs exist.
 */

import {
  getWahaConfig,
  isOnlineStaticOrExtensionRuntime,
  formatWahaChatId,
  extractPhoneFromChatId,
} from './apiConfig';
import {
  type WahaChatMessage,
  STORAGE_SCHEDULED_JOBS_KEY,
  STORAGE_WAHA_SEND_LOGS_KEY,
  getWahaChatsOverview,
  getWahaChatMessages,
  getWahaWebhookEvents,
  getWahaScheduledJobs,
  saveWahaScheduledJobs,
  sendWahaSeen,
  sendWahaTyping,
  sendWahaMessage,
  sleepAbortable,
  isWahaAbortError,
} from './wahaClient';
import {
  loadAutoReplyRulesFromStorage,
  saveAutoReplyRulesToStorage,
  matchAutoReplyRule,
  evaluateAutoReplyMessage,
} from './deviceStorage';
import {
  buildProtectedWhatsAppMessage,
  calculateJitterDelay,
} from './spintaxEngine';
import { safeJsonParse } from './security';

export { STORAGE_SCHEDULED_JOBS_KEY };

export const WAHA_RUNTIME_EVENT = 'waha-runtime-state-change';
export const WAHA_AUTOREPLY_RUNTIME_STORAGE_KEY = 'waha_autoreply_runtime_v1';

const STORAGE_AUTOREPLY_LOGS_KEY = 'waha_autoreply_logs_v1';
const STORAGE_AUTOREPLY_SEEN_IDS_KEY = 'waha_autoreply_seen_ids_v1';
const STORAGE_AUTOREPLY_COOLDOWNS_KEY = 'waha_autoreply_cooldowns_v1';
const STORAGE_SCHED_LOCK_KEY = 'waha_sched_lock_v1';
const STORAGE_AUTOREPLY_LOCK_KEY = 'waha_autoreply_lock_v1';

const MAX_AUTOREPLY_LOGS = 200;
const MAX_SEEN_MESSAGE_IDS = 400;
const MAX_COOLDOWN_ENTRIES = 300;
const MIN_POLL_INTERVAL_MS = 6000;
const MAX_POLL_INTERVAL_MS = 300000;
const SCHED_LOCK_TTL_MS = 60000;
const AUTOREPLY_LOCK_TTL_MS = 35000;
const START_GRACE_MS = 60000;

const TAB_OWNER_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `waha_tab_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

export type WahaAutoReplyMode = 'auto' | 'webhook' | 'polling';

export interface WahaAutoReplyRuntimeConfig {
  enabled: boolean;
  mode: WahaAutoReplyMode;
  pollIntervalMs: number;
  markAsSeen: boolean;
  simulateTyping: boolean;
  cooldownSeconds: number;
  maxChatsPerCycle: number;
  startedAt: number;
}

export interface WahaAutoReplyLogEntry {
  id: string;
  timestamp: number;
  chatId: string;
  senderName: string;
  incomingText: string;
  replyText: string;
  ruleKeyword: string;
  status: 'sent' | 'failed';
  error?: string;
}

export interface WahaBackgroundRuntimeState {
  autoReplyRunning: boolean;
  schedulerRunning: boolean;
  runningJobId: string | null;
  runningJobTitle: string | null;
  runningJobProgress: { sent: number; failed: number; total: number } | null;
  lastAutoReplyPollAt: number | null;
  lastAutoReplyMode: 'webhook' | 'polling' | null;
  lastAutoReplyError: string | null;
  lastSchedulerCheckAt: number | null;
  lastSchedulerError: string | null;
}

export interface WahaAutoReplyCycleResult {
  skipped: boolean;
  reason?: string;
  modeUsed?: 'webhook' | 'polling';
  checkedCount: number;
  repliedCount: number;
  failedCount: number;
  logs: WahaAutoReplyLogEntry[];
  error?: string;
}

export interface WahaScheduledRunResult {
  skipped: boolean;
  reason?: string;
  executedJobs: number;
  totalSent: number;
  totalFailed: number;
  error?: string;
}

export const DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG: WahaAutoReplyRuntimeConfig = {
  enabled: false,
  mode: 'auto',
  pollIntervalMs: 12000,
  markAsSeen: true,
  simulateTyping: true,
  cooldownSeconds: 30,
  maxChatsPerCycle: 10,
  startedAt: 0,
};

let isAutoReplyInFlight = false;
let isSchedulerInFlight = false;
let runningJobId: string | null = null;
let runningJobTitle: string | null = null;
let runningJobProgress: { sent: number; failed: number; total: number } | null = null;
let lastAutoReplyPollAt: number | null = null;
let lastAutoReplyMode: 'webhook' | 'polling' | null = null;
let lastAutoReplyError: string | null = null;
let lastSchedulerCheckAt: number | null = null;
let lastSchedulerError: string | null = null;

function emitWahaRuntimeStateChange(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(WAHA_RUNTIME_EVENT));
  }
}

// --- Cross-Tab Distributed Lease Lock ---

function acquireCrossTabLock(key: string, ttlMs: number, ownerId = TAB_OWNER_ID): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    const now = Date.now();
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = safeJsonParse(raw) as { ownerId?: string; expiresAt?: number } | null;
      if (
        parsed &&
        typeof parsed.ownerId === 'string' &&
        parsed.ownerId !== ownerId &&
        typeof parsed.expiresAt === 'number' &&
        parsed.expiresAt > now
      ) {
        return false;
      }
    }
    localStorage.setItem(key, JSON.stringify({ ownerId, expiresAt: now + Math.max(5000, ttlMs) }));
    const verifyRaw = localStorage.getItem(key);
    const verified = verifyRaw ? (safeJsonParse(verifyRaw) as { ownerId?: string } | null) : null;
    return !verified || verified.ownerId === ownerId;
  } catch {
    return true;
  }
}

function renewCrossTabLock(key: string, ttlMs: number, ownerId = TAB_OWNER_ID): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (safeJsonParse(raw) as { ownerId?: string } | null) : null;
    if (!parsed || parsed.ownerId === ownerId) {
      localStorage.setItem(
        key,
        JSON.stringify({ ownerId, expiresAt: Date.now() + Math.max(5000, ttlMs) })
      );
    }
  } catch {
    // ignore storage errors
  }
}

function releaseCrossTabLock(key: string, ownerId = TAB_OWNER_ID): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const parsed = safeJsonParse(raw) as { ownerId?: string } | null;
    if (!parsed || parsed.ownerId === ownerId) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

// --- Config, Logs & Runtime State CRUD ---

function sanitizeRuntimeConfig(
  raw: Partial<WahaAutoReplyRuntimeConfig> | null | undefined
): WahaAutoReplyRuntimeConfig {
  const mode: WahaAutoReplyMode =
    raw?.mode === 'webhook' || raw?.mode === 'polling' || raw?.mode === 'auto'
      ? raw.mode
      : DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG.mode;

  const rawInterval = Number(raw?.pollIntervalMs ?? DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG.pollIntervalMs);
  const pollIntervalMs = Number.isFinite(rawInterval)
    ? Math.max(MIN_POLL_INTERVAL_MS, Math.min(MAX_POLL_INTERVAL_MS, Math.round(rawInterval)))
    : DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG.pollIntervalMs;

  const rawCooldown = Number(raw?.cooldownSeconds ?? DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG.cooldownSeconds);
  const cooldownSeconds = Number.isFinite(rawCooldown)
    ? Math.max(0, Math.min(86400, Math.round(rawCooldown)))
    : DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG.cooldownSeconds;

  const rawMaxChats = Number(raw?.maxChatsPerCycle ?? DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG.maxChatsPerCycle);
  const maxChatsPerCycle = Number.isFinite(rawMaxChats)
    ? Math.max(1, Math.min(30, Math.round(rawMaxChats)))
    : DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG.maxChatsPerCycle;

  const rawStartedAt = Number(raw?.startedAt ?? 0);
  const startedAt = Number.isFinite(rawStartedAt) && rawStartedAt > 0 ? Math.round(rawStartedAt) : 0;

  return {
    enabled: Boolean(raw?.enabled),
    mode,
    pollIntervalMs,
    markAsSeen: raw?.markAsSeen !== undefined ? Boolean(raw.markAsSeen) : true,
    simulateTyping: raw?.simulateTyping !== undefined ? Boolean(raw.simulateTyping) : true,
    cooldownSeconds,
    maxChatsPerCycle,
    startedAt,
  };
}

let cachedArRuntimeRaw: string | null | undefined = undefined;
let cachedArRuntimeConfig: WahaAutoReplyRuntimeConfig | null = null;
let cachedArLogsRaw: string | null | undefined = undefined;
let cachedArLogs: WahaAutoReplyLogEntry[] | null = null;

export function getWahaAutoReplyRuntimeConfig(): WahaAutoReplyRuntimeConfig {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG };
  }
  try {
    const raw = localStorage.getItem(WAHA_AUTOREPLY_RUNTIME_STORAGE_KEY);
    if (raw === cachedArRuntimeRaw && cachedArRuntimeConfig !== null) {
      return { ...cachedArRuntimeConfig };
    }
    if (!raw) {
      cachedArRuntimeRaw = null;
      cachedArRuntimeConfig = { ...DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG };
      return { ...cachedArRuntimeConfig };
    }
    const parsed = safeJsonParse<Partial<WahaAutoReplyRuntimeConfig>>(raw);
    const sanitized = sanitizeRuntimeConfig(parsed);
    cachedArRuntimeRaw = raw;
    cachedArRuntimeConfig = sanitized;
    return { ...sanitized };
  } catch {
    cachedArRuntimeRaw = null;
    cachedArRuntimeConfig = null;
    return { ...DEFAULT_WAHA_AUTOREPLY_RUNTIME_CONFIG };
  }
}

export function saveWahaAutoReplyRuntimeConfig(
  patch: Partial<WahaAutoReplyRuntimeConfig>
): WahaAutoReplyRuntimeConfig {
  const prev = getWahaAutoReplyRuntimeConfig();
  const nextRaw: Partial<WahaAutoReplyRuntimeConfig> = {
    ...prev,
    ...patch,
  };

  // Automatically stamp startedAt when enabling Auto-Reply so old chat history is never spammed
  if (!prev.enabled && patch.enabled === true && patch.startedAt === undefined) {
    nextRaw.startedAt = Date.now();
  }

  const sanitized = sanitizeRuntimeConfig(nextRaw);
  if (typeof localStorage !== 'undefined') {
    try {
      const serialized = JSON.stringify(sanitized);
      localStorage.setItem(WAHA_AUTOREPLY_RUNTIME_STORAGE_KEY, serialized);
      cachedArRuntimeRaw = serialized;
      cachedArRuntimeConfig = sanitized;
    } catch {
      // ignore quota errors
    }
  }
  emitWahaRuntimeStateChange();
  return { ...sanitized };
}

export function getWahaAutoReplyLogs(): WahaAutoReplyLogEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_AUTOREPLY_LOGS_KEY);
    if (raw === cachedArLogsRaw && cachedArLogs !== null) {
      return [...cachedArLogs];
    }
    if (!raw) {
      cachedArLogsRaw = null;
      cachedArLogs = [];
      return [];
    }
    const parsed = safeJsonParse<WahaAutoReplyLogEntry[]>(raw);
    const resolved = Array.isArray(parsed) ? parsed : [];
    cachedArLogsRaw = raw;
    cachedArLogs = resolved;
    return [...resolved];
  } catch {
    cachedArLogsRaw = null;
    cachedArLogs = [];
    return [];
  }
}

function appendWahaAutoReplyLog(
  entry: Omit<WahaAutoReplyLogEntry, 'id' | 'timestamp'>
): WahaAutoReplyLogEntry {
  const created: WahaAutoReplyLogEntry = {
    ...entry,
    id: `ar-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };
  const next = [created, ...getWahaAutoReplyLogs()].slice(0, MAX_AUTOREPLY_LOGS);
  if (typeof localStorage !== 'undefined') {
    try {
      const serialized = JSON.stringify(next);
      localStorage.setItem(STORAGE_AUTOREPLY_LOGS_KEY, serialized);
      cachedArLogsRaw = serialized;
      cachedArLogs = next;
    } catch {
      try {
        const compactList = next.slice(0, 60);
        const compact = JSON.stringify(compactList);
        localStorage.setItem(STORAGE_AUTOREPLY_LOGS_KEY, compact);
        cachedArLogsRaw = compact;
        cachedArLogs = compactList;
      } catch {}
    }
  }
  emitWahaRuntimeStateChange();
  return created;
}

export function clearWahaAutoReplyLogs(): void {
  cachedArLogsRaw = null;
  cachedArLogs = [];
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(STORAGE_AUTOREPLY_LOGS_KEY);
    } catch {}
  }
  emitWahaRuntimeStateChange();
}

export function getWahaBackgroundRuntimeState(): WahaBackgroundRuntimeState {
  return {
    autoReplyRunning: isAutoReplyInFlight,
    schedulerRunning: isSchedulerInFlight,
    runningJobId,
    runningJobTitle,
    runningJobProgress: runningJobProgress ? { ...runningJobProgress } : null,
    lastAutoReplyPollAt,
    lastAutoReplyMode,
    lastAutoReplyError,
    lastSchedulerCheckAt,
    lastSchedulerError,
  };
}

export function subscribeWahaRuntimeState(listener: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const onStorage = (e: StorageEvent) => {
    if (
      !e.key ||
      e.key === WAHA_AUTOREPLY_RUNTIME_STORAGE_KEY ||
      e.key === STORAGE_AUTOREPLY_LOGS_KEY ||
      e.key === STORAGE_SCHEDULED_JOBS_KEY ||
      e.key === STORAGE_WAHA_SEND_LOGS_KEY
    ) {
      listener();
    }
  };
  window.addEventListener(WAHA_RUNTIME_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(WAHA_RUNTIME_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Fast synchronous check used by App.tsx to decide whether the background runner
 * needs to be dynamically imported and polled.
 */
export function hasActiveWahaBackgroundWork(): boolean {
  if (typeof localStorage === 'undefined') return false;
  if (getWahaAutoReplyRuntimeConfig().enabled) return true;
  return getWahaScheduledJobs().some((j) => Boolean(j && j.status === 'pending'));
}

// --- Persistent Auto-Reply Deduplication & Per-Chat Cooldown ---

function loadSeenMessageIds(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_AUTOREPLY_SEEN_IDS_KEY);
    if (!raw) return [];
    const parsed = safeJsonParse<unknown>(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function saveSeenMessageIds(ids: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const bounded = ids.slice(-MAX_SEEN_MESSAGE_IDS);
    localStorage.setItem(STORAGE_AUTOREPLY_SEEN_IDS_KEY, JSON.stringify(bounded));
  } catch {}
}

const MAX_COOLDOWN_RETENTION_MS = 24 * 60 * 60 * 1000;

function loadChatCooldowns(maxAgeMs = MAX_COOLDOWN_RETENTION_MS): Record<string, number> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_AUTOREPLY_COOLDOWNS_KEY);
    if (!raw) return {};
    const parsed = safeJsonParse<Record<string, unknown>>(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const cutoff = now - Math.max(60_000, maxAgeMs);
    const entries: Array<[string, number]> = [];
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= cutoff && v <= now + 60_000) {
        entries.push([k, v]);
      }
    }
    if (entries.length > MAX_COOLDOWN_ENTRIES) {
      entries.sort((a, b) => b[1] - a[1]);
      entries.length = MAX_COOLDOWN_ENTRIES;
    }
    return Object.fromEntries(entries);
  } catch {
    return {};
  }
}

function saveChatCooldowns(
  map: Record<string, number>,
  maxAgeMs = MAX_COOLDOWN_RETENTION_MS
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const now = Date.now();
    const cutoff = now - Math.max(60_000, maxAgeMs);
    const entries = Object.entries(map)
      .filter(([, ts]) => typeof ts === 'number' && Number.isFinite(ts) && ts >= cutoff)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_COOLDOWN_ENTRIES);
    localStorage.setItem(STORAGE_AUTOREPLY_COOLDOWNS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
}

function isNonReplyableBroadcastJid(chatId: string): boolean {
  const lower = chatId.trim().toLowerCase();
  return !lower || lower === 'status@broadcast' || lower.endsWith('@newsletter');
}

function isGroupJid(chatId: string): boolean {
  return /@g\.us$/i.test(chatId.trim());
}

function normalizeIncomingChatId(rawChatId: string): string {
  const trimmed = rawChatId.trim();
  const match = /^([^@\s]+)@(g\.us|c\.us|lid|s\.whatsapp\.net)$/i.exec(trimmed);
  if (!match) return trimmed;
  const domainRaw = match[2].toLowerCase();
  const domain = domainRaw === 's.whatsapp.net' ? 'c.us' : domainRaw;
  return `${match[1]}@${domain}`;
}

function normalizeTimestampMs(ts: unknown): number {
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
    return ts < 1e12 ? Math.round(ts * 1000) : Math.round(ts);
  }
  if (typeof ts === 'string' && ts.trim()) {
    const asNum = Number(ts.trim());
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum < 1e12 ? Math.round(asNum * 1000) : Math.round(asNum);
    }
    const parsed = Date.parse(ts);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

interface IncomingCandidate {
  id: string;
  chatId: string;
  senderName: string;
  body: string;
  timestampMs: number;
  fromMe: boolean;
  isGroup: boolean;
  participant?: string;
}

function extractCandidateFromWebhookEvent(
  entry: { id: string; receivedAt?: string; payload?: any },
  targetSession: string
): IncomingCandidate | null {
  const outer = entry?.payload;
  if (!outer || typeof outer !== 'object') return null;

  const eventType = String(outer.event || '').toLowerCase();
  if (eventType && eventType !== 'message' && eventType !== 'message.any') {
    return null;
  }

  const eventSession = typeof outer.session === 'string' ? outer.session.trim() : '';
  if (eventSession && targetSession && eventSession !== targetSession) {
    return null;
  }

  const msg = outer.payload && typeof outer.payload === 'object' ? outer.payload : outer;
  if (!msg || typeof msg !== 'object') return null;

  // Absolute guard: NEVER reply to our own outgoing messages
  if (msg.fromMe === true) return null;

  const rawChatId = String(msg.from || msg.chatId || msg.key?.remoteJid || '').trim();
  if (isNonReplyableBroadcastJid(rawChatId)) return null;
  const chatId = normalizeIncomingChatId(rawChatId);

  const body = String(msg.body ?? msg.text ?? '').trim();
  if (!body) return null;

  const rawId =
    typeof msg.id === 'string'
      ? msg.id
      : typeof msg.id?._serialized === 'string'
      ? msg.id._serialized
      : typeof msg.key?.id === 'string'
      ? msg.key.id
      : entry.id;
  if (!rawId) return null;

  const isGroup = isGroupJid(chatId);
  const rawParticipant =
    typeof msg.participant === 'string'
      ? msg.participant.trim()
      : typeof msg.author === 'string'
      ? msg.author.trim()
      : typeof msg.key?.participant === 'string'
      ? msg.key.participant.trim()
      : '';
  const participant = rawParticipant ? normalizeIncomingChatId(rawParticipant) : undefined;
  const fallbackSenderSource = participant || chatId;
  const fallbackLabel = /@lid$/i.test(fallbackSenderSource)
    ? 'Kak'
    : extractPhoneFromChatId(fallbackSenderSource);

  const senderName =
    String(
      msg._data?.notifyName ||
        msg.pushName ||
        msg.notifyName ||
        msg.senderName ||
        fallbackLabel
    ).trim() || fallbackLabel;

  const timestampMs = normalizeTimestampMs(msg.timestamp ?? entry.receivedAt);

  return {
    id: String(rawId),
    chatId,
    senderName,
    body,
    timestampMs,
    fromMe: false,
    isGroup,
    participant,
  };
}

// --- Auto-Reply Runner ---

export async function runWahaAutoReplyCycle(opts?: {
  manual?: boolean;
  signal?: AbortSignal;
}): Promise<WahaAutoReplyCycleResult> {
  if (opts?.signal?.aborted) {
    return {
      skipped: true,
      reason: 'aborted',
      checkedCount: 0,
      repliedCount: 0,
      failedCount: 0,
      logs: [],
    };
  }

  if (isAutoReplyInFlight) {
    return {
      skipped: true,
      reason: 'in_flight',
      checkedCount: 0,
      repliedCount: 0,
      failedCount: 0,
      logs: [],
    };
  }

  const runtimeCfg = getWahaAutoReplyRuntimeConfig();
  const manual = Boolean(opts?.manual);

  if (!manual && !runtimeCfg.enabled) {
    return {
      skipped: true,
      reason: 'disabled',
      checkedCount: 0,
      repliedCount: 0,
      failedCount: 0,
      logs: [],
    };
  }

  const allRules = loadAutoReplyRulesFromStorage();
  const activeRules = allRules.filter((r) => r.isActive);
  if (activeRules.length === 0) {
    return {
      skipped: true,
      reason: 'no_active_rules',
      checkedCount: 0,
      repliedCount: 0,
      failedCount: 0,
      logs: [],
    };
  }

  if (!acquireCrossTabLock(STORAGE_AUTOREPLY_LOCK_KEY, AUTOREPLY_LOCK_TTL_MS)) {
    return {
      skipped: true,
      reason: 'locked_by_other_tab',
      checkedCount: 0,
      repliedCount: 0,
      failedCount: 0,
      logs: [],
    };
  }

  isAutoReplyInFlight = true;
  lastAutoReplyError = null;
  emitWahaRuntimeStateChange();

  const wahaCfg = getWahaConfig();
  const session = wahaCfg.session || 'default';
  const seenList = loadSeenMessageIds();
  const seenSet = new Set(seenList);
  const cooldownRetentionMs = Math.max(runtimeCfg.cooldownSeconds * 1000 * 2, 3_600_000);
  const cooldowns = loadChatCooldowns(cooldownRetentionMs);
  let cooldownsDirty = false;
  const cycleLogs: WahaAutoReplyLogEntry[] = [];
  let checkedCount = 0;
  let repliedCount = 0;
  let failedCount = 0;
  let modeUsed: 'webhook' | 'polling' = 'polling';
  let rulesMutated = false;

  // Cutoff guard: automatic cycles NEVER reply to messages older than (startedAt - 60s grace)
  const cutoffMs =
    !manual && runtimeCfg.startedAt > 0 ? Math.max(0, runtimeCfg.startedAt - START_GRACE_MS) : 0;

  const markSeen = (id: string) => {
    if (!id || seenSet.has(id)) return;
    seenSet.add(id);
    seenList.push(id);
    if (seenList.length > MAX_SEEN_MESSAGE_IDS) {
      const removed = seenList.splice(0, seenList.length - MAX_SEEN_MESSAGE_IDS);
      for (const oldId of removed) {
        seenSet.delete(oldId);
      }
    }
    saveSeenMessageIds(seenList);
  };

  try {
    const candidates: IncomingCandidate[] = [];
    let resolvedViaWebhook = false;

    // Step 1: Prefer Companion Webhook Receiver when configured and reachable
    const shouldTryWebhook =
      runtimeCfg.mode === 'webhook' ||
      (runtimeCfg.mode === 'auto' && !isOnlineStaticOrExtensionRuntime());

    if (shouldTryWebhook) {
      const wh = await getWahaWebhookEvents(opts?.signal);
      if (wh.supported) {
        resolvedViaWebhook = true;
        modeUsed = 'webhook';
        // Webhook events come newest-first; iterate oldest-first for natural chronological replies
        const chronological = [...wh.events].reverse();
        for (const ev of chronological) {
          const cand = extractCandidateFromWebhookEvent(ev, session);
          if (cand) candidates.push(cand);
        }
      } else if (runtimeCfg.mode === 'webhook') {
        lastAutoReplyMode = 'webhook';
        lastAutoReplyPollAt = Date.now();
        lastAutoReplyError =
          wh.message || 'Endpoint webhook backend tidak tersedia pada runtime ini.';
        return {
          skipped: false,
          modeUsed: 'webhook',
          checkedCount: 0,
          repliedCount: 0,
          failedCount: 0,
          logs: [],
          error: lastAutoReplyError,
        };
      }
    }

    // Step 2: Direct WAHA Read-Only Chat Polling (works live on Firebase Hosting & Chrome Extension)
    if (!resolvedViaWebhook) {
      modeUsed = 'polling';
      const overviewLimit = Math.min(40, Math.max(runtimeCfg.maxChatsPerCycle * 2, 15));
      const chats = await getWahaChatsOverview(session, overviewLimit, 0, wahaCfg, opts?.signal);

      const eligibleChats = chats
        .filter((chat) => {
          if (!chat || !chat.id || isNonReplyableBroadcastJid(chat.id)) return false;
          const lm = chat.lastMessage;
          if (lm) {
            if (lm.fromMe === true) return false;
            const lmId = typeof lm.id === 'string' ? lm.id : '';
            if (lmId && seenSet.has(lmId)) return false;
            const lmTs = normalizeTimestampMs(lm.timestamp);
            if (cutoffMs > 0 && lmTs > 0 && lmTs < cutoffMs) return false;
          }
          return true;
        })
        .slice(0, runtimeCfg.maxChatsPerCycle);

      for (const chat of eligibleChats) {
        if (opts?.signal?.aborted) break;
        renewCrossTabLock(STORAGE_AUTOREPLY_LOCK_KEY, AUTOREPLY_LOCK_TTL_MS);

        const normalizedChatId = normalizeIncomingChatId(chat.id);
        const chatIsGroup = isGroupJid(normalizedChatId);
        const fallbackChatLabel = /@lid$/i.test(normalizedChatId)
          ? 'Kak'
          : extractPhoneFromChatId(normalizedChatId);
        const chatDisplayName = chat.name?.trim() || fallbackChatLabel;
        let chatMessagesLoaded = false;

        try {
          const msgs = await getWahaChatMessages(chat.id, session, 5, wahaCfg, opts?.signal);
          chatMessagesLoaded = true;
          const incoming = msgs
            .filter((m) => {
              if (!m || m.fromMe === true) return false;
              const body = String(m.body || '').trim();
              return Boolean(m.id && body);
            })
            .sort(
              (a, b) => normalizeTimestampMs(a.timestamp) - normalizeTimestampMs(b.timestamp)
            );

          for (const m of incoming) {
            const rawMsg = m as WahaChatMessage & {
              participant?: string;
              author?: string;
              pushName?: string;
              notifyName?: string;
              _data?: { notifyName?: string };
            };
            const rawParticipant =
              typeof rawMsg.participant === 'string'
                ? rawMsg.participant.trim()
                : typeof rawMsg.author === 'string'
                ? rawMsg.author.trim()
                : '';
            const participant = rawParticipant ? normalizeIncomingChatId(rawParticipant) : undefined;
            const msgPushName = String(
              rawMsg._data?.notifyName || rawMsg.pushName || rawMsg.notifyName || ''
            ).trim();
            const resolvedSenderName = chatIsGroup
              ? msgPushName || (participant ? extractPhoneFromChatId(participant) : chatDisplayName)
              : chat.name?.trim() || msgPushName || fallbackChatLabel;

            candidates.push({
              id: String(m.id),
              chatId: normalizedChatId,
              senderName: resolvedSenderName,
              body: String(m.body || '').trim(),
              timestampMs: normalizeTimestampMs(m.timestamp),
              fromMe: false,
              isGroup: chatIsGroup,
              participant,
            });
          }
        } catch (chatErr) {
          if (isWahaAbortError(chatErr)) throw chatErr;
          // Graceful fallback to lastMessage from overview if per-chat history fetch is unsupported
          if (!chatMessagesLoaded && chat.lastMessage && chat.lastMessage.fromMe !== true) {
            const body = String(chat.lastMessage.body || '').trim();
            const lmId = String(chat.lastMessage.id || '').trim();
            if (lmId && body) {
              candidates.push({
                id: lmId,
                chatId: normalizedChatId,
                senderName: chatDisplayName,
                body,
                timestampMs: normalizeTimestampMs(chat.lastMessage.timestamp),
                fromMe: false,
                isGroup: chatIsGroup,
              });
            }
          }
        }
      }
    }

    // Step 3: Evaluate candidates with strict safety guards & dispatch replies
    for (const candidate of candidates) {
      if (opts?.signal?.aborted) break;
      renewCrossTabLock(STORAGE_AUTOREPLY_LOCK_KEY, AUTOREPLY_LOCK_TTL_MS);

      // Strict double-check guards
      if (candidate.fromMe === true) continue;
      if (!candidate.id || !candidate.chatId || !candidate.body) continue;
      if (isNonReplyableBroadcastJid(candidate.chatId)) continue;

      if (seenSet.has(candidate.id)) continue;

      // Never spam historical messages older than startedAt (minus 60s grace) on automatic runs
      if (cutoffMs > 0) {
        if (candidate.timestampMs === 0 || candidate.timestampMs < cutoffMs) {
          markSeen(candidate.id);
          continue;
        }
      }

      checkedCount++;

      // Per-chat cooldown guard (marks burst messages seen so they don't trigger delayed ghost replies later)
      if (runtimeCfg.cooldownSeconds > 0) {
        const lastRepliedAt = cooldowns[candidate.chatId] || 0;
        if (lastRepliedAt > 0) {
          const elapsed = Date.now() - lastRepliedAt;
          if (elapsed < runtimeCfg.cooldownSeconds * 1000) {
            markSeen(candidate.id);
            continue;
          }
          if (elapsed >= cooldownRetentionMs) {
            delete cooldowns[candidate.chatId];
            cooldownsDirty = true;
          }
        }
      }

      const matchedRule = matchAutoReplyRule(
        candidate.body,
        candidate.isGroup,
        activeRules,
        session
      );
      if (!matchedRule) {
        markSeen(candidate.id);
        continue;
      }

      const senderPhoneSource =
        candidate.isGroup && candidate.participant ? candidate.participant : candidate.chatId;
      const replyText = evaluateAutoReplyMessage(
        matchedRule,
        extractPhoneFromChatId(senderPhoneSource),
        candidate.senderName
      );
      if (!replyText.trim()) {
        markSeen(candidate.id);
        continue;
      }

      // Persist seen ID before sending so reloads or concurrent polls never duplicate a reply
      markSeen(candidate.id);

      // Optional rule delay (capped safely at 10s so cycles stay responsive)
      const ruleDelayMs = Math.min(10000, Math.max(0, Math.round((matchedRule.delaySeconds || 0) * 1000)));
      if (ruleDelayMs > 0) {
        const slept = await sleepAbortable(ruleDelayMs, opts?.signal);
        if (!slept) break;
      }

      if (runtimeCfg.markAsSeen) {
        await sendWahaSeen(
          {
            session,
            chatId: candidate.chatId,
            messageId: candidate.id,
            participant: candidate.participant,
          },
          wahaCfg,
          opts?.signal
        ).catch(() => {});
      }

      if (runtimeCfg.simulateTyping) {
        try {
          await sendWahaTyping(session, formatWahaChatId(candidate.chatId), true, wahaCfg);
          const typedOk = await sleepAbortable(700, opts?.signal);
          if (!typedOk) {
            void sendWahaTyping(session, formatWahaChatId(candidate.chatId), false, wahaCfg);
            break;
          }
        } catch {}
      }

      if (opts?.signal?.aborted) {
        if (runtimeCfg.simulateTyping) {
          void sendWahaTyping(session, formatWahaChatId(candidate.chatId), false, wahaCfg);
        }
        break;
      }

      // Note: sendWahaMessage automatically records to appendWahaSendLog
      const sendRes = await sendWahaMessage(
        {
          session,
          target: candidate.chatId,
          recipientName: candidate.senderName,
          text: replyText,
          mediaUrl: matchedRule.mediaUrl,
          replyTo: candidate.id,
          simulateTyping: false,
        },
        wahaCfg,
        opts?.signal
      );

      if (runtimeCfg.simulateTyping) {
        void sendWahaTyping(session, formatWahaChatId(candidate.chatId), false, wahaCfg);
      }

      if (opts?.signal?.aborted && !sendRes.success) {
        break;
      }

      if (sendRes.success) {
        repliedCount++;
        cooldowns[candidate.chatId] = Date.now();
        cooldownsDirty = false;
        saveChatCooldowns(cooldowns, cooldownRetentionMs);

        const targetRule = allRules.find((r) => r.id === matchedRule.id);
        if (targetRule) {
          targetRule.usageCount = (targetRule.usageCount || 0) + 1;
          rulesMutated = true;
        }

        const logEntry = appendWahaAutoReplyLog({
          chatId: candidate.chatId,
          senderName: candidate.senderName,
          incomingText: candidate.body.slice(0, 300),
          replyText: replyText.slice(0, 500),
          ruleKeyword: matchedRule.triggerKeyword || matchedRule.title,
          status: 'sent',
        });
        cycleLogs.push(logEntry);
      } else {
        failedCount++;
        const logEntry = appendWahaAutoReplyLog({
          chatId: candidate.chatId,
          senderName: candidate.senderName,
          incomingText: candidate.body.slice(0, 300),
          replyText: replyText.slice(0, 500),
          ruleKeyword: matchedRule.triggerKeyword || matchedRule.title,
          status: 'failed',
          error: sendRes.error || 'Gagal mengirim balasan otomatis WAHA.',
        });
        cycleLogs.push(logEntry);
      }
    }

    if (cooldownsDirty) {
      saveChatCooldowns(cooldowns, cooldownRetentionMs);
    }

    if (rulesMutated) {
      saveAutoReplyRulesToStorage(allRules);
    }

    lastAutoReplyMode = modeUsed;
    lastAutoReplyPollAt = Date.now();

    return {
      skipped: false,
      modeUsed,
      checkedCount,
      repliedCount,
      failedCount,
      logs: cycleLogs,
    };
  } catch (err: any) {
    if (isWahaAbortError(err) || opts?.signal?.aborted) {
      return {
        skipped: false,
        modeUsed,
        checkedCount,
        repliedCount,
        failedCount,
        logs: cycleLogs,
        error: 'Siklus Auto-Reply dibatalkan.',
      };
    }
    const errMsg = err?.message || 'Gagal menjalankan siklus Auto-Reply WAHA.';
    lastAutoReplyError = errMsg;
    lastAutoReplyPollAt = Date.now();
    return {
      skipped: false,
      modeUsed,
      checkedCount,
      repliedCount,
      failedCount,
      logs: cycleLogs,
      error: errMsg,
    };
  } finally {
    isAutoReplyInFlight = false;
    releaseCrossTabLock(STORAGE_AUTOREPLY_LOCK_KEY);
    emitWahaRuntimeStateChange();
  }
}

// --- Due Scheduled Jobs Runner ---

const SCHED_LOCK_HEARTBEAT_MS = 15000;
const SCHED_DELAY_SLICE_MS = 5000;

async function sleepScheduledDelayWithLease(
  totalMs: number,
  jobId: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; cancelledExternally: boolean }> {
  let remaining = Math.max(0, Math.round(totalMs));
  while (remaining > 0) {
    if (signal?.aborted) return { ok: false, cancelledExternally: false };
    renewCrossTabLock(STORAGE_SCHED_LOCK_KEY, SCHED_LOCK_TTL_MS);
    const slice = Math.min(remaining, SCHED_DELAY_SLICE_MS);
    const slept = await sleepAbortable(slice, signal);
    if (!slept) return { ok: false, cancelledExternally: false };
    remaining -= slice;
    renewCrossTabLock(STORAGE_SCHED_LOCK_KEY, SCHED_LOCK_TTL_MS);
    const latestJob = getWahaScheduledJobs().find((j) => j.id === jobId);
    if (!latestJob || latestJob.status === 'cancelled') {
      return { ok: false, cancelledExternally: true };
    }
  }
  return { ok: true, cancelledExternally: false };
}

export async function runDueWahaScheduledJobs(opts?: {
  signal?: AbortSignal;
}): Promise<WahaScheduledRunResult> {
  if (opts?.signal?.aborted) {
    return {
      skipped: true,
      reason: 'aborted',
      executedJobs: 0,
      totalSent: 0,
      totalFailed: 0,
    };
  }

  if (isSchedulerInFlight) {
    return {
      skipped: true,
      reason: 'in_flight',
      executedJobs: 0,
      totalSent: 0,
      totalFailed: 0,
    };
  }

  const now = Date.now();
  const initialJobs = getWahaScheduledJobs();
  const dueIds = initialJobs
    .filter((j) => j.status === 'pending' && Number.isFinite(j.scheduledAt) && j.scheduledAt <= now)
    .sort((a, b) => a.scheduledAt - b.scheduledAt)
    .map((j) => j.id);

  if (dueIds.length === 0) {
    lastSchedulerCheckAt = now;
    return {
      skipped: true,
      reason: 'no_due_jobs',
      executedJobs: 0,
      totalSent: 0,
      totalFailed: 0,
    };
  }

  // Cross-tab lease lock (TTL 60s) prevents duplicate broadcasts across open tabs
  if (!acquireCrossTabLock(STORAGE_SCHED_LOCK_KEY, SCHED_LOCK_TTL_MS)) {
    return {
      skipped: true,
      reason: 'locked_by_other_tab',
      executedJobs: 0,
      totalSent: 0,
      totalFailed: 0,
    };
  }

  isSchedulerInFlight = true;
  lastSchedulerError = null;
  emitWahaRuntimeStateChange();

  let executedJobs = 0;
  let totalSent = 0;
  let totalFailed = 0;

  // Periodic heartbeat keeps the 60s lease lock alive during slow media uploads & multi-minute 200+ contact broadcasts
  const lockHeartbeat = setInterval(() => {
    renewCrossTabLock(STORAGE_SCHED_LOCK_KEY, SCHED_LOCK_TTL_MS);
  }, SCHED_LOCK_HEARTBEAT_MS);
  if (typeof (lockHeartbeat as unknown as { unref?: () => void })?.unref === 'function') {
    (lockHeartbeat as unknown as { unref: () => void }).unref();
  }

  try {
    for (const jobId of dueIds) {
      if (opts?.signal?.aborted) break;
      renewCrossTabLock(STORAGE_SCHED_LOCK_KEY, SCHED_LOCK_TTL_MS);

      const currentJobs = getWahaScheduledJobs();
      const targetJob = currentJobs.find((j) => j.id === jobId);
      if (!targetJob || targetJob.status !== 'pending') {
        continue;
      }

      // Mark job as running immediately before dispatching
      const startedJobs = currentJobs.map((j) =>
        j.id === jobId ? { ...j, status: 'running' as const, lastError: undefined } : j
      );
      saveWahaScheduledJobs(startedJobs);

      runningJobId = targetJob.id;
      runningJobTitle = targetJob.title;
      runningJobProgress = { sent: 0, failed: 0, total: targetJob.targets.length };
      emitWahaRuntimeStateChange();

      let sentCount = 0;
      let failedCount = 0;
      let lastError: string | undefined;
      let cancelledExternally = false;

      for (let i = 0; i < targetJob.targets.length; i++) {
        if (opts?.signal?.aborted) break;
        renewCrossTabLock(STORAGE_SCHED_LOCK_KEY, SCHED_LOCK_TTL_MS);

        // Check whether user cancelled this job in the UI while running
        const latestJob = getWahaScheduledJobs().find((j) => j.id === jobId);
        if (!latestJob || latestJob.status === 'cancelled') {
          cancelledExternally = true;
          break;
        }

        const item = targetJob.targets[i];
        const finalMsg = buildProtectedWhatsAppMessage(
          targetJob.messageTemplate,
          item.variables || { nama: item.name, nomor: item.target },
          {
            enableSpintax: targetJob.enableSpintax,
            enableZeroWidthSalt: targetJob.enableSalt,
          }
        );

        const chatId = formatWahaChatId(item.target);
        if (targetJob.simulateTyping) {
          try {
            await sendWahaTyping(targetJob.session, chatId, true);
            const typedOk = await sleepAbortable(650, opts?.signal);
            if (!typedOk) {
              void sendWahaTyping(targetJob.session, chatId, false);
              break;
            }
          } catch {}
        }

        const res = await sendWahaMessage(
          {
            session: targetJob.session,
            target: item.target,
            recipientName: item.name,
            text: finalMsg,
            mediaUrl: !targetJob.mediaFile ? targetJob.mediaUrl : undefined,
            mediaFile: targetJob.mediaFile,
            mediaType: targetJob.mediaType,
            simulateTyping: false,
          },
          undefined,
          opts?.signal
        );
        renewCrossTabLock(STORAGE_SCHED_LOCK_KEY, SCHED_LOCK_TTL_MS);

        if (targetJob.simulateTyping) {
          void sendWahaTyping(targetJob.session, chatId, false);
        }

        if (!res.success && opts?.signal?.aborted) {
          break;
        }

        if (res.success) {
          sentCount++;
          totalSent++;
        } else {
          failedCount++;
          totalFailed++;
          lastError = res.error;
        }

        runningJobProgress = {
          sent: sentCount,
          failed: failedCount,
          total: targetJob.targets.length,
        };

        // Persist incremental progress periodically (every 3 messages or last target)
        if ((i + 1) % 3 === 0 || i === targetJob.targets.length - 1) {
          const updatedMid = getWahaScheduledJobs().map((j) =>
            j.id === jobId && j.status === 'running'
              ? { ...j, sentCount, failedCount, lastError }
              : j
          );
          saveWahaScheduledJobs(updatedMid);
        }
        emitWahaRuntimeStateChange();

        if (i < targetJob.targets.length - 1 && !opts?.signal?.aborted) {
          const waitMs = calculateJitterDelay(targetJob.minDelaySec, targetJob.maxDelaySec);
          const delayOutcome = await sleepScheduledDelayWithLease(waitMs, jobId, opts?.signal);
          if (delayOutcome.cancelledExternally) {
            cancelledExternally = true;
            break;
          }
          if (!delayOutcome.ok) break;
        }
      }

      // Finalize job status in localStorage
      const postJobs = getWahaScheduledJobs();
      const postTarget = postJobs.find((j) => j.id === jobId);
      if (postTarget) {
        const finalStatus: 'completed' | 'failed' | 'cancelled' =
          cancelledExternally || postTarget.status === 'cancelled'
            ? 'cancelled'
            : opts?.signal?.aborted
            ? 'failed'
            : failedCount > 0 && sentCount === 0
            ? 'failed'
            : 'completed';

        const finalized = postJobs.map((j) =>
          j.id === jobId
            ? {
                ...j,
                status: finalStatus,
                sentCount,
                failedCount,
                lastError:
                  finalStatus === 'failed'
                    ? lastError || (opts?.signal?.aborted ? 'Dibatalkan sebelum selesai.' : 'Semua pengiriman gagal.')
                    : lastError,
                executedAt: Date.now(),
              }
            : j
        );
        saveWahaScheduledJobs(finalized);
      }

      executedJobs++;
      emitWahaRuntimeStateChange();
    }

    lastSchedulerCheckAt = Date.now();
    return {
      skipped: false,
      executedJobs,
      totalSent,
      totalFailed,
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Gagal mengeksekusi jadwal kirim WAHA.';
    lastSchedulerError = errMsg;
    lastSchedulerCheckAt = Date.now();
    return {
      skipped: false,
      executedJobs,
      totalSent,
      totalFailed,
      error: errMsg,
    };
  } finally {
    clearInterval(lockHeartbeat);
    isSchedulerInFlight = false;
    runningJobId = null;
    runningJobTitle = null;
    runningJobProgress = null;
    releaseCrossTabLock(STORAGE_SCHED_LOCK_KEY);
    emitWahaRuntimeStateChange();
  }
}
