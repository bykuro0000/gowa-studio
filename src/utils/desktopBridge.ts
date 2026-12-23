/**
 * Bridge client communicating with GoWa Studio Desktop Backend (/api/desktop/* and /api/automation/*)
 * Used seamlessly from both the native Desktop App (127.0.0.1:3030) and the Chrome Extension Connector.
 */

import {
  getApiBaseUrl,
  getWahaConfig,
  isDesktopTauriRuntime,
  LOCAL_DESKTOP_BACKEND_URL,
  saveWahaConfig,
} from './apiConfig';

export interface DesktopEngineStatusView {
  state: 'unbundled' | 'stopped' | 'starting' | 'running' | 'external' | 'error';
  platform: string;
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
  assets: {
    bundleDir: string | null;
    gowsBinary: string | null;
    wahaEntry: string | null;
    nodeBinary: string | null;
    ffmpegBinary: string | null;
    extensionZip: string | null;
    canStartBundled: boolean;
  };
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

export interface DesktopEngineConfigView {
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

export interface DesktopEngineLogLine {
  id: string;
  timestamp: string;
  source: 'manager' | 'gows' | 'waha';
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface PendingPairingItem {
  requestId: string;
  code: string;
  deviceName: string;
  origin: string;
  browserInfo: string;
  createdAt: number;
  expiresAt: number;
}

export interface PairedDeviceView {
  id: string;
  deviceName: string;
  origin: string;
  browserInfo: string;
  createdAt: string;
  lastSeenAt: string;
}

export interface DaemonAutomationStateView {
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

export interface ServerBroadcastJobView {
  id: string;
  title: string;
  session: string;
  sessionsPool?: string[];
  messageType:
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
  template: string;
  mediaUrl?: string;
  mediaFilename?: string;
  location?: { latitude: number; longitude: number; title?: string };
  poll?: { name: string; options: string[]; multipleAnswers?: boolean };
  vcard?: { fullName: string; phoneNumber: string; organization?: string };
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
  recipients: Array<{ target: string; name?: string; variables?: Record<string, string> }>;
  delayMinMs: number;
  delayMaxMs: number;
  batchBreakEvery: number;
  batchBreakMs: number;
  scheduledAt: number;
  createdAt: number;
  updatedAt: number;
  status:
    | 'scheduled'
    | 'running'
    | 'paused'
    | 'paused_timelock'
    | 'completed'
    | 'failed'
    | 'cancelled';
  progress: { total: number; sent: number; failed: number; currentIndex: number };
  lastError?: string;
  timelockReason?: string;
}

export interface ServerAutoReplyRuleView {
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

export interface ServerAutoReplyConfigView {
  enabled: boolean;
  defaultCooldownSeconds: number;
  ignoreFromMe: boolean;
  ignoreGroups: boolean;
  rules: ServerAutoReplyRuleView[];
}

export interface ServerCallRejectConfigView {
  enabled: boolean;
  session?: string;
  autoReplyText: string;
  whitelistPhones: string[];
  allowVideoCalls: boolean;
  rejectedCount: number;
}

export interface ServerScheduledPostView {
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

export interface ServerCrmTrackerView {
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
  chatLabels: Record<string, Record<string, string[]>>;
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
  callLogs: Array<{
    id: string;
    timestamp: string;
    session: string;
    from: string;
    callId: string;
    isVideo: boolean;
    action: 'rejected' | 'allowed_whitelist' | 'allowed_video' | 'error';
    replySent: boolean;
    error?: string;
  }>;
}

export function resolveDesktopBackendUrl(explicitUrl?: string): string {
  if (explicitUrl && explicitUrl.trim()) {
    return explicitUrl.trim().replace(/\/+$/, '');
  }
  if (isDesktopTauriRuntime()) {
    return getApiBaseUrl() || LOCAL_DESKTOP_BACKEND_URL;
  }
  const cfg = getWahaConfig();
  if (cfg.backendUrl && cfg.backendUrl.trim()) {
    return cfg.backendUrl.trim().replace(/\/+$/, '');
  }
  const apiBase = getApiBaseUrl();
  if (apiBase) return apiBase;
  if (typeof window !== 'undefined' && ['127.0.0.1', 'localhost'].includes(window.location.hostname)) {
    return '';
  }
  return LOCAL_DESKTOP_BACKEND_URL;
}

async function desktopFetch<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    backendUrl?: string;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const base = resolveDesktopBackendUrl(options.backendUrl);
  const url = `${base}${path}`;
  const cfg = getWahaConfig();
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (cfg.pairToken) {
    headers['X-Pair-Token'] = cfg.pairToken;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 12000);

  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { error: text || `HTTP ${res.status}` };
    }
    if (!res.ok) {
      throw new Error(json?.error || `Permintaan desktop gagal (HTTP ${res.status})`);
    }
    return json as T;
  } finally {
    clearTimeout(timeout);
  }
}

export async function probeLocalDesktopBackend(backendUrl?: string): Promise<{
  reachable: boolean;
  desktopMode: boolean;
  engineState?: DesktopEngineStatusView['state'];
  wahaUrl?: string;
  daemonRunning?: boolean;
}> {
  try {
    const resolvedBackendUrl = resolveDesktopBackendUrl(backendUrl);
    const res = await desktopFetch<{
      ok: boolean;
      desktopMode: boolean;
      engine: DesktopEngineStatusView;
      daemon: DaemonAutomationStateView;
    }>('/api/desktop/status', {
      backendUrl: resolvedBackendUrl,
      timeoutMs: 2500,
    });
    return {
      reachable: Boolean(res?.ok),
      desktopMode: Boolean(res?.desktopMode),
      engineState: res?.engine?.state,
      wahaUrl: res?.engine?.wahaUrl,
      daemonRunning: res?.daemon?.running,
    };
  } catch {
    return { reachable: false, desktopMode: false };
  }
}

export async function getDesktopStatus(backendUrl?: string) {
  return desktopFetch<{
    ok: boolean;
    desktopMode: boolean;
    engine: DesktopEngineStatusView;
    daemon: DaemonAutomationStateView;
    pairedDevicesCount: number;
    pendingPairingsCount: number;
  }>('/api/desktop/status', { backendUrl });
}

export async function getDesktopEngineConfigApi(backendUrl?: string) {
  return desktopFetch<{
    ok: boolean;
    config: DesktopEngineConfigView;
    wahaUrl: string;
    backendUrl: string;
  }>('/api/desktop/engine/config', { backendUrl });
}

export async function saveDesktopEngineConfigApi(
  patch: Partial<DesktopEngineConfigView>,
  backendUrl?: string
) {
  return desktopFetch<{
    ok: boolean;
    config: DesktopEngineConfigView;
    status: DesktopEngineStatusView;
  }>('/api/desktop/engine/config', { method: 'POST', body: patch, backendUrl });
}

export async function controlDesktopEngine(
  action: 'start' | 'stop' | 'restart',
  backendUrl?: string
) {
  return desktopFetch<{ ok: boolean; status: DesktopEngineStatusView }>(
    `/api/desktop/engine/${action}`,
    { method: 'POST', backendUrl, timeoutMs: 45000 }
  );
}

export async function getDesktopEngineLogsApi(limit = 150, backendUrl?: string) {
  return desktopFetch<{ ok: boolean; logs: DesktopEngineLogLine[] }>(
    `/api/desktop/engine/logs?limit=${encodeURIComponent(String(limit))}`,
    { backendUrl }
  );
}

export async function clearDesktopEngineLogsApi(backendUrl?: string) {
  return desktopFetch<{ ok: boolean }>('/api/desktop/engine/logs', {
    method: 'DELETE',
    backendUrl,
  });
}

export async function extractDesktopExtensionZip(targetDir?: string, backendUrl?: string) {
  return desktopFetch<{
    ok: boolean;
    extractedDir: string;
    fileCount: number;
    manifestVersion: string;
    chromeExtensionsUrl: string;
  }>('/api/desktop/extension/extract', {
    method: 'POST',
    body: targetDir ? { targetDir } : {},
    backendUrl,
    timeoutMs: 25000,
  });
}

// --- 1-Klik Pairing ---

export async function requestExtensionPairing(
  info: { deviceName?: string; origin?: string; browserInfo?: string } = {},
  backendUrl = LOCAL_DESKTOP_BACKEND_URL
) {
  return desktopFetch<{
    ok: boolean;
    requestId: string;
    code: string;
    expiresAt: number;
  }>('/api/desktop/pair/request', {
    method: 'POST',
    body: {
      deviceName: info.deviceName || 'GoWa Studio Chrome Extension',
      origin: info.origin || (typeof window !== 'undefined' ? window.location.origin : ''),
      browserInfo: info.browserInfo || (typeof navigator !== 'undefined' ? navigator.userAgent : 'Chrome'),
    },
    backendUrl,
  });
}

export async function listPendingPairings(backendUrl?: string) {
  return desktopFetch<{ ok: boolean; pending: PendingPairingItem[] }>(
    '/api/desktop/pair/pending',
    { backendUrl }
  );
}

export async function approvePairingRequest(requestId: string, backendUrl?: string) {
  return desktopFetch<{ ok: boolean; requestId: string; deviceId: string; deviceName: string }>(
    '/api/desktop/pair/approve',
    { method: 'POST', body: { requestId }, backendUrl }
  );
}

export async function rejectPairingRequest(requestId: string, backendUrl?: string) {
  return desktopFetch<{ ok: boolean; requestId: string }>('/api/desktop/pair/reject', {
    method: 'POST',
    body: { requestId },
    backendUrl,
  });
}

export async function pollExtensionPairing(
  requestId: string,
  backendUrl = LOCAL_DESKTOP_BACKEND_URL
) {
  const res = await desktopFetch<{
    ok: boolean;
    status: 'pending' | 'approved' | 'rejected' | 'expired';
    expiresAt?: number;
    credentials?: {
      pairToken: string;
      deviceId: string;
      backendUrl: string;
      wahaUrl: string;
      wahaApiKey: string;
      defaultSession: string;
      engine: 'GOWS';
    };
  }>(`/api/desktop/pair/poll/${encodeURIComponent(requestId)}`, { backendUrl });

  if (res.status === 'approved' && res.credentials) {
    saveWahaConfig({
      baseUrl: res.credentials.wahaUrl,
      apiKey: res.credentials.wahaApiKey,
      backendUrl: res.credentials.backendUrl,
      pairToken: res.credentials.pairToken,
      preferredEngine: 'GOWS',
      useProxy: false,
    });
  }
  return res;
}

export async function listPairedDevices(backendUrl?: string) {
  return desktopFetch<{ ok: boolean; devices: PairedDeviceView[] }>(
    '/api/desktop/pair/devices',
    { backendUrl }
  );
}

export async function revokePairedDevice(id: string, backendUrl?: string) {
  return desktopFetch<{ ok: boolean }>(`/api/desktop/pair/devices/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    backendUrl,
  });
}

// --- 24/7 Server Automation Daemon ---

export async function getAutomationStatus(backendUrl?: string) {
  return desktopFetch<{ ok: boolean; state: DaemonAutomationStateView }>(
    '/api/automation/status',
    { backendUrl }
  );
}

export async function controlAutomationDaemon(
  action: 'start' | 'stop' | 'tick',
  backendUrl?: string
) {
  return desktopFetch<{ ok: boolean; state: DaemonAutomationStateView; processedBroadcasts?: number }>(
    `/api/automation/daemon/${action}`,
    { method: 'POST', backendUrl }
  );
}

export async function listServerBroadcasts(backendUrl?: string) {
  return desktopFetch<{ ok: boolean; broadcasts: ServerBroadcastJobView[] }>(
    '/api/automation/broadcasts',
    { backendUrl }
  );
}

export async function createServerBroadcast(
  payload: Partial<ServerBroadcastJobView> & {
    title: string;
    recipients: Array<{ target: string; name?: string; variables?: Record<string, string> }>;
  },
  backendUrl?: string
) {
  return desktopFetch<{ ok: boolean; broadcast: ServerBroadcastJobView }>(
    '/api/automation/broadcasts',
    { method: 'POST', body: payload, backendUrl }
  );
}

export async function updateServerBroadcastAction(
  id: string,
  action: 'pause' | 'resume' | 'cancel',
  backendUrl?: string
) {
  return desktopFetch<{ ok: boolean; broadcast: ServerBroadcastJobView }>(
    `/api/automation/broadcasts/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: { action }, backendUrl }
  );
}

export async function deleteServerBroadcast(id: string, backendUrl?: string) {
  return desktopFetch<{ ok: boolean }>(`/api/automation/broadcasts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    backendUrl,
  });
}

export async function getServerAutoReply(backendUrl?: string) {
  return desktopFetch<{
    ok: boolean;
    config: ServerAutoReplyConfigView;
    logs: ServerCrmTrackerView['autoReplyLogs'];
  }>('/api/automation/autoreply', { backendUrl });
}

export async function saveServerAutoReply(
  config: Partial<ServerAutoReplyConfigView>,
  backendUrl?: string
) {
  return desktopFetch<{ ok: boolean; config: ServerAutoReplyConfigView }>(
    '/api/automation/autoreply',
    { method: 'PUT', body: config, backendUrl }
  );
}

export async function getServerCallReject(backendUrl?: string) {
  return desktopFetch<{
    ok: boolean;
    config: ServerCallRejectConfigView;
    logs: ServerCrmTrackerView['callLogs'];
  }>('/api/automation/call-reject', { backendUrl });
}

export async function saveServerCallReject(
  config: Partial<ServerCallRejectConfigView>,
  backendUrl?: string
) {
  return desktopFetch<{ ok: boolean; config: ServerCallRejectConfigView }>(
    '/api/automation/call-reject',
    { method: 'PUT', body: config, backendUrl }
  );
}

export async function listServerScheduledPosts(backendUrl?: string) {
  return desktopFetch<{ ok: boolean; posts: ServerScheduledPostView[] }>(
    '/api/automation/scheduled-posts',
    { backendUrl }
  );
}

export async function createServerScheduledPost(
  payload: Partial<ServerScheduledPostView>,
  backendUrl?: string
) {
  return desktopFetch<{ ok: boolean; post: ServerScheduledPostView }>(
    '/api/automation/scheduled-posts',
    { method: 'POST', body: payload, backendUrl }
  );
}

export async function deleteServerScheduledPost(id: string, backendUrl?: string) {
  return desktopFetch<{ ok: boolean }>(
    `/api/automation/scheduled-posts/${encodeURIComponent(id)}`,
    { method: 'DELETE', backendUrl }
  );
}

export async function getServerCrmTracker(backendUrl?: string) {
  return desktopFetch<{ ok: boolean; tracker: ServerCrmTrackerView }>(
    '/api/automation/tracker',
    { backendUrl }
  );
}
