import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense, lazy } from 'react';
import {
  LayoutDashboard,
  Smartphone,
  Send,
  Megaphone,
  Users,
  Inbox,
  Reply,
  History,
  Settings,
  X,
  RefreshCw,
  Wifi,
  WifiOff,
  KeyRound,
  CheckCircle2,
  XCircle,
  QrCode,
  MessageSquare,
  CalendarClock,
  TrendingUp,
  Server,
  Menu,
  Eye,
  EyeOff,
  Loader2,
  ArrowRight,
  Clock,
  Cpu,
  Bot,
  Radio,
  Sparkles,
  Tag,
  Laptop,
  Link2,
} from 'lucide-react';
import { Note } from '../types';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  WahaConfig,
  extractPhoneFromChatId,
  getWahaConfig,
  isExtensionOrigin,
  saveWahaConfig,
} from '../utils/apiConfig';
import {
  PendingPairingItem,
  approvePairingRequest,
  getDesktopEngineConfigApi,
  listPendingPairings,
  probeLocalDesktopBackend,
  rejectPairingRequest,
} from '../utils/desktopBridge';
import {
  WahaConnectionState,
  WahaScheduledJob,
  WahaSendLog,
  WahaServerVersion,
  WahaSession,
  diagnoseWahaConnection,
  getWahaScheduledJobs,
  getWahaSendLogs,
  getWahaServerStatus,
  isWahaAbortError,
  saveWahaScheduledJobs,
} from '../utils/wahaClient';
import {
  WAHA_RUNTIME_EVENT,
  WahaAutoReplyLogEntry,
  WahaAutoReplyRuntimeConfig,
  WahaBackgroundRuntimeState,
  getWahaAutoReplyLogs,
  getWahaAutoReplyRuntimeConfig,
  getWahaBackgroundRuntimeState,
  runDueWahaScheduledJobs,
  subscribeWahaRuntimeState,
} from '../utils/wahaBackgroundRunner';
import { DynamicBlastContact, parseDelimitedContacts } from '../utils/blastContactParser';
import { formatWahaUptime } from './waha/WahaPanelShared';
const WahaSessionsPanel = lazy(() =>
  import('./waha/WahaSessionsPanel').then((m) => ({ default: m.WahaSessionsPanel }))
);
const WahaMessagingPanel = lazy(() =>
  import('./waha/WahaMessagingPanel').then((m) => ({ default: m.WahaMessagingPanel }))
);
const WahaInboxContactsPanel = lazy(() =>
  import('./waha/WahaInboxContactsPanel').then((m) => ({ default: m.WahaInboxContactsPanel }))
);
const WahaAutomationPanel = lazy(() =>
  import('./waha/WahaAutomationPanel').then((m) => ({ default: m.WahaAutomationPanel }))
);
const WahaDesktopHubPanel = lazy(() =>
  import('./waha/WahaDesktopHubPanel').then((m) => ({ default: m.WahaDesktopHubPanel }))
);
const WahaStatusPanel = lazy(() =>
  import('./waha/WahaStatusPanel').then((m) => ({ default: m.WahaStatusPanel }))
);
const WahaChannelsPanel = lazy(() =>
  import('./waha/WahaChannelsPanel').then((m) => ({ default: m.WahaChannelsPanel }))
);
const WahaCrmTrackerPanel = lazy(() =>
  import('./waha/WahaCrmTrackerPanel').then((m) => ({ default: m.WahaCrmTrackerPanel }))
);

const WahaSubPanelLoader: React.FC = () => (
  <div className="flex flex-col items-center justify-center py-16 text-zinc-400 gap-2.5">
    <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
    <span className="text-xs font-mono text-zinc-500">Memuat panel WAHA Center...</span>
  </div>
);

export type WahaTab =
  | 'dashboard'
  | 'desktop'
  | 'devices'
  | 'send'
  | 'broadcast'
  | 'status'
  | 'channels'
  | 'contacts'
  | 'inbox'
  | 'crm'
  | 'autoreply'
  | 'logs'
  | 'settings';

export interface WahaBroadcastPrefill {
  text?: string;
  phonesText?: string;
  singleTarget?: string;
}

export interface WahaFonnteModalProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  onSaveAsNote: (title: string, content: string, tag?: 'umum' | 'todo') => void;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
  initialTab?: WahaTab;
  prefillBroadcast?: WahaBroadcastPrefill | null;
  onConsumePrefillBroadcast?: () => void;
}

function parsePrefillBroadcastContacts(rawPhonesText: string): DynamicBlastContact[] {
  const trimmed = rawPhonesText.trim();
  if (!trimmed) return [];

  // Handle single-line comma/semicolon-separated phone list cleanly (e.g. "0812..., 0813...")
  let normalizedInput = trimmed;
  if (!trimmed.includes('\n') && !trimmed.includes('\t')) {
    const sep = trimmed.includes(';') ? ';' : trimmed.includes(',') ? ',' : '';
    if (sep) {
      const parts = trimmed
        .split(sep)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length > 1 && parts.every((p) => /^\+?[\d\s\-()]{8,}$/.test(p))) {
        normalizedInput = parts.join('\n');
      }
    }
  }

  let parsed = parseDelimitedContacts(normalizedInput).contacts;
  if (parsed.length === 0) {
    const extractedMatches = trimmed.match(/(?:\+?62|0)8[\d\s\-()]{7,16}|\b\d{10,15}\b/g) || [];
    if (extractedMatches.length > 0) {
      parsed = parseDelimitedContacts(extractedMatches.join('\n')).contacts;
    }
  }

  // Deduplicate incoming contacts by cleanPhone
  const seen = new Set<string>();
  const unique: DynamicBlastContact[] = [];
  for (const item of parsed) {
    if (!item.cleanPhone || seen.has(item.cleanPhone)) continue;
    seen.add(item.cleanPhone);
    unique.push(item);
  }
  return unique;
}

function hasActiveSchedulerLeaseLock(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem('waha_sched_lock_v1');
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { expiresAt?: number } | null;
    return Boolean(parsed && typeof parsed.expiresAt === 'number' && parsed.expiresAt > Date.now());
  } catch {
    return false;
  }
}

function recoverInterruptedScheduledJobs(jobs: WahaScheduledJob[]): WahaScheduledJob[] {
  // Never disturb a scheduled job that is actively running in the background runner or another tab
  if (getWahaBackgroundRuntimeState().schedulerRunning || hasActiveSchedulerLeaseLock()) {
    return jobs;
  }
  let changed = false;
  const next = jobs.map((j) => {
    if (j.status === 'running') {
      changed = true;
      return {
        ...j,
        status: 'failed' as const,
        lastError: j.lastError || 'Terhenti sebelum selesai (sesi ditutup).',
      };
    }
    return j;
  });
  if (changed) {
    saveWahaScheduledJobs(next);
  }
  return next;
}

interface SidebarItem {
  id: WahaTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}

const NAV_GROUPS: Array<{
  title: string;
  items: SidebarItem[];
}> = [
  {
    title: 'Ringkasan',
    items: [
      { id: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard },
      {
        id: 'desktop',
        label: 'Desktop & GOWS Hub',
        shortLabel: 'Desktop Hub',
        icon: Laptop,
      },
      { id: 'devices', label: 'Perangkat & QR', shortLabel: 'Perangkat', icon: Smartphone },
    ],
  },
  {
    title: 'Pengiriman',
    items: [
      { id: 'send', label: 'Kirim Pesan', shortLabel: 'Kirim', icon: Send },
      { id: 'broadcast', label: 'Broadcast', shortLabel: 'Broadcast', icon: Megaphone },
      { id: 'status', label: 'Status / Stories', shortLabel: 'Status WA', icon: Sparkles },
      { id: 'channels', label: 'Channels', shortLabel: 'Channels', icon: Radio },
      { id: 'inbox', label: 'Inbox & Chat', shortLabel: 'Inbox', icon: Inbox },
      { id: 'contacts', label: 'Kontak & Grup', shortLabel: 'Kontak', icon: Users },
    ],
  },
  {
    title: 'Pengelolaan',
    items: [
      { id: 'crm', label: 'CRM, Labels & Calls', shortLabel: 'CRM / Calls', icon: Tag },
      {
        id: 'autoreply',
        label: 'Balas Otomatis & Webhook',
        shortLabel: 'Auto-Reply',
        icon: Reply,
      },
      { id: 'logs', label: 'Riwayat Logs', shortLabel: 'Logs', icon: History },
      { id: 'settings', label: 'API & Server', shortLabel: 'Setelan', icon: Settings },
    ],
  },
];

const FLAT_NAV_ITEMS: SidebarItem[] = NAV_GROUPS.flatMap((g) => g.items);

function getSessionStatusDisplay(status?: string): {
  label: string;
  badgeClass: string;
} {
  if (status === 'WORKING') {
    return {
      label: 'Terhubung',
      badgeClass: 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60',
    };
  }
  if (status === 'SCAN_QR_CODE') {
    return {
      label: 'Menunggu Scan QR',
      badgeClass: 'bg-amber-950/60 text-amber-300 border border-amber-700/60',
    };
  }
  if (status === 'STARTING') {
    return {
      label: 'Menghubungkan...',
      badgeClass: 'bg-blue-950/60 text-blue-300 border border-blue-700/60',
    };
  }
  if (status === 'FAILED') {
    return {
      label: 'Gagal',
      badgeClass: 'bg-rose-950/80 text-rose-300 border border-rose-700/60',
    };
  }
  if (status === 'STOPPED') {
    return {
      label: 'Berhenti',
      badgeClass: 'bg-[#1E222B] text-zinc-300 border border-[#272B35]',
    };
  }
  return {
    label: status || 'Tidak Terdaftar',
    badgeClass: 'bg-[#1E222B] text-zinc-400 border border-[#272B35]',
  };
}

export const WahaFonnteModal: React.FC<WahaFonnteModalProps> = ({
  isOpen,
  onClose,
  notes,
  onSaveAsNote,
  onShowToast,
  initialTab = 'dashboard',
  prefillBroadcast = null,
  onConsumePrefillBroadcast,
}) => {
  // === ALL HOOKS MUST REMAIN UNCONDITIONAL BEFORE `if (!isOpen) return null` ===
  const [activeTab, setActiveTab] = useState<WahaTab>(initialTab);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [config, setConfig] = useState<WahaConfig>(() => getWahaConfig());
  const [sessions, setSessions] = useState<WahaSession[]>([]);
  const [serverVersion, setServerVersion] = useState<WahaServerVersion | null>(null);
  const [serverStatus, setServerStatus] = useState<{
    uptime?: number;
    version?: string;
    engine?: string;
    tier?: string;
  } | null>(null);
  const [connectionState, setConnectionState] = useState<WahaConnectionState>('checking');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Live Background Runner Telemetry (Auto-Reply + Scheduled Jobs + Send Logs)
  const [autoReplyConfig, setAutoReplyConfig] = useState<WahaAutoReplyRuntimeConfig>(() =>
    getWahaAutoReplyRuntimeConfig()
  );
  const [autoReplyLogs, setAutoReplyLogs] = useState<WahaAutoReplyLogEntry[]>(() =>
    getWahaAutoReplyLogs()
  );
  const [bgRuntimeState, setBgRuntimeState] = useState<WahaBackgroundRuntimeState>(() =>
    getWahaBackgroundRuntimeState()
  );

  // Inline Quick-Connect state (when HTTP 401 auth_required)
  const [quickUrl, setQuickUrl] = useState<string>(() => config.baseUrl);
  const [quickApiKey, setQuickApiKey] = useState<string>(() => config.apiKey);
  const [showQuickKey, setShowQuickKey] = useState(false);
  const [quickConnectBusy, setQuickConnectBusy] = useState(false);
  const [quickConnectFeedback, setQuickConnectFeedback] = useState<string | null>(null);

  const [sendLogs, setSendLogs] = useState<WahaSendLog[]>(() => getWahaSendLogs());
  const [daemonAvailable, setDaemonAvailable] = useState(false);
  const [pendingPairings, setPendingPairings] = useState<PendingPairingItem[]>([]);
  const [singleTargetPrefill, setSingleTargetPrefill] = useState('');
  const [broadcastTemplatePrefill, setBroadcastTemplatePrefill] = useState<{
    text: string;
    nonce: number;
  } | null>(null);
  const [broadcastContacts, setBroadcastContacts] = useState<DynamicBlastContact[]>([]);
  const [scheduledJobs, setScheduledJobs] = useState<WahaScheduledJob[]>(() =>
    recoverInterruptedScheduledJobs(getWahaScheduledJobs())
  );

  const prefillNonceRef = useRef(0);
  const lastConsumedPrefillRef = useRef<WahaBroadcastPrefill | null>(null);

  const isMountedRef = useRef(true);
  const diagnoseAbortRef = useRef<AbortController | null>(null);
  const jobsRef = useRef<WahaScheduledJob[]>(scheduledJobs);
  const broadcastContactsRef = useRef<DynamicBlastContact[]>(broadcastContacts);
  broadcastContactsRef.current = broadcastContacts;
  const connectionStateRef = useRef<WahaConnectionState>(connectionState);
  connectionStateRef.current = connectionState;
  const didInitialOpenSyncRef = useRef(false);
  const didInitialLogMountRef = useRef(true);
  const didAutoSyncDesktopCredsRef = useRef(false);
  const prevDesktopReachableRef = useRef(false);
  const prevEngineStateRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    jobsRef.current = scheduledJobs;
  }, [scheduledJobs]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      diagnoseAbortRef.current?.abort();
    };
  }, []);

  // Subscribe to WAHA Background Runner runtime events so Scheduled Jobs, Auto-Reply & Send Logs stay live-synced
  useEffect(() => {
    const syncRuntime = () => {
      if (!isMountedRef.current) return;
      const latestJobs = getWahaScheduledJobs();
      jobsRef.current = latestJobs;
      setScheduledJobs(latestJobs);
      setSendLogs(getWahaSendLogs());
      setAutoReplyConfig(getWahaAutoReplyRuntimeConfig());
      setAutoReplyLogs(getWahaAutoReplyLogs());
      setBgRuntimeState(getWahaBackgroundRuntimeState());
    };
    syncRuntime();
    return subscribeWahaRuntimeState(syncRuntime);
  }, []);

  useEffect(() => {
    setQuickUrl(config.baseUrl);
    setQuickApiKey(config.apiKey);
  }, [config.baseUrl, config.apiKey]);

  const persistScheduledJobs = useCallback(
    (updater: (prev: WahaScheduledJob[]) => WahaScheduledJob[]) => {
      const next = updater(jobsRef.current);
      jobsRef.current = next;
      saveWahaScheduledJobs(next);
      setScheduledJobs(next);
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(WAHA_RUNTIME_EVENT));
      }
    },
    []
  );

  const refreshWahaState = useCallback(async (overrideCfg?: WahaConfig) => {
    diagnoseAbortRef.current?.abort();
    const controller = new AbortController();
    diagnoseAbortRef.current = controller;

    const activeCfg = overrideCfg || getWahaConfig();
    setConfig(activeCfg);
    setIsLoading(true);
    setConnectionState((prev) => (prev === 'connected' ? prev : 'checking'));
    try {
      const [diagSettled, statusSettled] = await Promise.allSettled([
        diagnoseWahaConnection(activeCfg, controller.signal),
        getWahaServerStatus(activeCfg, controller.signal),
      ]);
      if (controller.signal.aborted || !isMountedRef.current) return undefined;

      if (diagSettled.status === 'rejected') {
        if (isWahaAbortError(diagSettled.reason)) return undefined;
        throw diagSettled.reason;
      }

      const diag = diagSettled.value;
      const statusVal =
        statusSettled.status === 'fulfilled' && statusSettled.value.ok
          ? statusSettled.value
          : null;

      setConnectionState(diag.state);
      const mergedVersion: WahaServerVersion | null =
        diag.version || statusVal
          ? {
              version: diag.version?.version || statusVal?.version,
              engine: diag.version?.engine || statusVal?.engine,
              tier: diag.version?.tier || statusVal?.tier,
            }
          : null;
      setServerVersion(mergedVersion);
      setServerStatus(
        diag.state === 'connected' && statusVal
          ? {
              uptime: statusVal.uptime,
              version: statusVal.version,
              engine: statusVal.engine,
              tier: statusVal.tier,
            }
          : null
      );
      setSessions(diag.sessions);
      setConnectionError(diag.errorMessage || null);
      if (diag.state === 'connected') {
        setQuickConnectFeedback(null);
      }
      return diag;
    } catch (err) {
      if (isWahaAbortError(err) || controller.signal.aborted) return undefined;
      throw err;
    } finally {
      if (diagnoseAbortRef.current === controller) {
        diagnoseAbortRef.current = null;
        if (isMountedRef.current) setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      diagnoseAbortRef.current?.abort();
      didInitialOpenSyncRef.current = false;
      didAutoSyncDesktopCredsRef.current = false;
      prevDesktopReachableRef.current = false;
      prevEngineStateRef.current = undefined;
      setBroadcastTemplatePrefill(null);
      return;
    }
    setActiveTab(initialTab);
    setMobileNavOpen(false);
    setQuickConnectFeedback(null);
    if (didInitialOpenSyncRef.current) {
      setSendLogs(getWahaSendLogs());
      setScheduledJobs(recoverInterruptedScheduledJobs(getWahaScheduledJobs()));
      setAutoReplyConfig(getWahaAutoReplyRuntimeConfig());
      setAutoReplyLogs(getWahaAutoReplyLogs());
      setBgRuntimeState(getWahaBackgroundRuntimeState());
    } else {
      didInitialOpenSyncRef.current = true;
    }
    void refreshWahaState();
  }, [isOpen, initialTab, refreshWahaState]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    let timerId: number | null = null;

    const pollDesktop = async () => {
      const probe = await probeLocalDesktopBackend();
      if (cancelled || !isMountedRef.current) return;

      const wasReachable = prevDesktopReachableRef.current;
      const prevEngineState = prevEngineStateRef.current;
      prevDesktopReachableRef.current = probe.reachable;
      prevEngineStateRef.current = probe.engineState;
      setDaemonAvailable(probe.reachable);

      let triggeredRefresh = false;

      if (probe.reachable) {
        // Auto-sync local Desktop GOWS WAHA_API_KEY & baseUrl when targeting localhost/127.0.0.1
        const currentCfg = getWahaConfig();
        const isLocalTarget =
          !currentCfg.baseUrl ||
          /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(currentCfg.baseUrl);
        const shouldAttemptSync =
          isLocalTarget &&
          (!didAutoSyncDesktopCredsRef.current || connectionStateRef.current === 'auth_required');

        if (shouldAttemptSync) {
          try {
            const cfgRes = await getDesktopEngineConfigApi();
            if (cancelled || !isMountedRef.current) return;
            if (cfgRes?.ok && cfgRes.config?.apiKey) {
              didAutoSyncDesktopCredsRef.current = true;
              const desiredWahaUrl = cfgRes.wahaUrl || `http://127.0.0.1:${cfgRes.config.wahaPort}`;
              const needsUpdate =
                currentCfg.baseUrl !== desiredWahaUrl ||
                currentCfg.apiKey !== cfgRes.config.apiKey ||
                currentCfg.useProxy;
              if (needsUpdate) {
                const synced = saveWahaConfig({
                  baseUrl: desiredWahaUrl,
                  apiKey: cfgRes.config.apiKey,
                  preferredEngine: 'GOWS',
                  useProxy: false,
                });
                setConfig(synced);
                triggeredRefresh = true;
                void refreshWahaState(synced);
              }
            }
          } catch {
            // Will retry on next poll if backend config endpoint is not ready yet
          }
        }

        // Auto-refresh WAHA state when backend comes online or engine transitions to running/external
        const becameReachable = !wasReachable && probe.reachable;
        const engineBecameReady =
          (probe.engineState === 'running' || probe.engineState === 'external') &&
          prevEngineState !== 'running' &&
          prevEngineState !== 'external';
        if (
          !triggeredRefresh &&
          (becameReachable || engineBecameReady) &&
          connectionStateRef.current !== 'connected'
        ) {
          void refreshWahaState();
        }

        if (!isExtensionOrigin()) {
          try {
            const res = await listPendingPairings();
            if (!cancelled && isMountedRef.current) {
              setPendingPairings(res.pending || []);
            }
          } catch {
            // ignore pending pairing poll failures
          }
        }
      } else {
        setPendingPairings([]);
      }

      if (!cancelled && isMountedRef.current) {
        const nextDelayMs = !probe.reachable || probe.engineState === 'starting' ? 2500 : 6000;
        timerId = window.setTimeout(() => void pollDesktop(), nextDelayMs);
      }
    };

    void pollDesktop();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [isOpen, refreshWahaState]);

  // Apply one-shot Broadcast or Single Target prefill cleanly
  useEffect(() => {
    if (!isOpen || !prefillBroadcast) return;
    if (lastConsumedPrefillRef.current === prefillBroadcast) return;
    lastConsumedPrefillRef.current = prefillBroadcast;

    const singleTargetVal = prefillBroadcast.singleTarget?.trim() || '';
    if (singleTargetVal) {
      setSingleTargetPrefill(singleTargetVal);
      setActiveTab('send');
      onConsumePrefillBroadcast?.();
      return;
    }

    const incomingText = prefillBroadcast.text?.trim() || '';
    const incomingPhonesText = prefillBroadcast.phonesText?.trim() || '';
    if (!incomingText && !incomingPhonesText) {
      onConsumePrefillBroadcast?.();
      return;
    }

    setActiveTab('broadcast');

    if (incomingText) {
      prefillNonceRef.current += 1;
      setBroadcastTemplatePrefill({
        text: prefillBroadcast.text || incomingText,
        nonce: prefillNonceRef.current,
      });
    }

    let importedTotal = 0;
    let addedCount = 0;
    if (incomingPhonesText) {
      const parsedContacts = parsePrefillBroadcastContacts(incomingPhonesText);
      importedTotal = parsedContacts.length;
      if (parsedContacts.length > 0) {
        const existingCurrent = new Set(broadcastContactsRef.current.map((x) => x.cleanPhone));
        const incomingPhoneSet = new Set(parsedContacts.map((p) => p.cleanPhone));
        addedCount = parsedContacts.filter((p) => !existingCurrent.has(p.cleanPhone)).length;
        setBroadcastContacts((prev) => {
          const existing = new Set(prev.map((x) => x.cleanPhone));
          const updatedPrev = prev.map((x) =>
            incomingPhoneSet.has(x.cleanPhone) ? { ...x, selected: true } : x
          );
          const fresh = parsedContacts.filter((p) => !existing.has(p.cleanPhone));
          return fresh.length > 0 ? [...updatedPrev, ...fresh] : updatedPrev;
        });
      }
    }

    if (importedTotal > 0 && incomingText) {
      onShowToast(
        `${addedCount > 0 ? addedCount : importedTotal} target & template pesan siap di Broadcast.`,
        'success'
      );
    } else if (importedTotal > 0) {
      onShowToast(
        `${addedCount > 0 ? addedCount : importedTotal} target siap di antrean Broadcast.`,
        'success'
      );
    } else if (incomingText) {
      onShowToast('Template pesan Broadcast berhasil diisi otomatis.', 'success');
    } else if (incomingPhonesText) {
      onShowToast('Tidak ada nomor WA valid yang dapat dimuat ke antrean Broadcast.', 'info');
    }

    onConsumePrefillBroadcast?.();
  }, [isOpen, prefillBroadcast, onConsumePrefillBroadcast, onShowToast]);

  // Bubble-phase Escape closes main modal when no child sub-modal captured Escape first
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleSelectSession = useCallback((sessionName: string) => {
    const next = saveWahaConfig({ session: sessionName });
    setConfig(next);
  }, []);

  const handleConfigSaved = useCallback(
    async (next: WahaConfig) => {
      setConfig(next);
      await refreshWahaState(next);
    },
    [refreshWahaState]
  );

  const handleQuickConnectSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmedUrl = quickUrl.trim().replace(/\/+$/, '');
      const trimmedKey = quickApiKey.trim();
      if (!trimmedKey) {
        setQuickConnectFeedback('Masukkan X-Api-Key terlebih dahulu.');
        onShowToast('Masukkan X-Api-Key terlebih dahulu.', 'error');
        return;
      }

      setQuickConnectBusy(true);
      setQuickConnectFeedback(null);
      try {
        const saved = saveWahaConfig({
          baseUrl: trimmedUrl || config.baseUrl,
          apiKey: trimmedKey,
        });
        const result = await refreshWahaState(saved);
        if (result?.state === 'connected') {
          onShowToast('Berhasil terhubung ke server WAHA.', 'success');
        } else if (result?.state === 'auth_required') {
          const msg = 'API Key ditolak server WAHA (HTTP 401). Periksa kembali key Anda.';
          setQuickConnectFeedback(msg);
          onShowToast(msg, 'error');
        } else {
          const msg = result?.errorMessage || 'Server WAHA tidak dapat dijangkau.';
          setQuickConnectFeedback(msg);
          onShowToast(msg, 'error');
        }
      } finally {
        setQuickConnectBusy(false);
      }
    },
    [config.baseUrl, onShowToast, quickApiKey, quickUrl, refreshWahaState]
  );

  const handleRefreshLogs = useCallback(() => {
    setSendLogs(getWahaSendLogs());
  }, []);

  // Refresh log metrics when switching to dashboard or logs tab
  useEffect(() => {
    if (!isOpen) return;
    if (didInitialLogMountRef.current) {
      didInitialLogMountRef.current = false;
      return;
    }
    if (activeTab === 'dashboard' || activeTab === 'logs') {
      setSendLogs(getWahaSendLogs());
    }
  }, [isOpen, activeTab]);

  // Delegate due scheduled job execution to wahaBackgroundRunner (cross-tab lease lock guarantees 0 duplicate sends)
  const triggerDueScheduledJobs = useCallback(async () => {
    const res = await runDueWahaScheduledJobs();
    if (!isMountedRef.current) return;
    if (!res.skipped && res.executedJobs > 0) {
      setScheduledJobs(getWahaScheduledJobs());
      setSendLogs(getWahaSendLogs());
      onShowToast(
        `Jadwal selesai dieksekusi: ${res.totalSent} terkirim${
          res.totalFailed > 0 ? `, ${res.totalFailed} gagal` : ''
        }.`,
        res.totalFailed > 0 && res.totalSent === 0 ? 'error' : 'success'
      );
    }
  }, [onShowToast]);

  // Automatic 5s scheduler check while WhatsApp Gateway is open & connected
  useEffect(() => {
    if (!isOpen || connectionState !== 'connected') return;
    const checkDueJobs = () => {
      const now = Date.now();
      const hasDue = jobsRef.current.some(
        (j) => j.status === 'pending' && j.scheduledAt <= now
      );
      if (hasDue) {
        void triggerDueScheduledJobs();
      }
    };
    checkDueJobs();
    const timer = window.setInterval(checkDueJobs, 5000);
    return () => window.clearInterval(timer);
  }, [isOpen, connectionState, triggerDueScheduledJobs]);

  const handleScheduleJob = useCallback(
    (
      draft: Omit<
        WahaScheduledJob,
        'id' | 'createdAt' | 'status' | 'sentCount' | 'failedCount'
      >
    ) => {
      const created: WahaScheduledJob = {
        ...draft,
        id: `sched-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        status: 'pending',
        sentCount: 0,
        failedCount: 0,
        createdAt: Date.now(),
      };
      persistScheduledJobs((prev) => [created, ...prev]);
      onShowToast(
        `Dijadwalkan "${created.title}" pada ${new Date(
          created.scheduledAt
        ).toLocaleString('id-ID')}.`,
        'success'
      );
    },
    [onShowToast, persistScheduledJobs]
  );

  const handleCancelScheduledJob = useCallback(
    (jobId: string) => {
      // wahaBackgroundRunner checks latest status === 'cancelled' before every recipient in the loop
      persistScheduledJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                status: 'cancelled',
                lastError: j.status === 'running' ? 'Dibatalkan saat berjalan.' : j.lastError,
                executedAt: j.status === 'running' ? Date.now() : j.executedAt,
              }
            : j
        )
      );
      onShowToast('Jadwal dibatalkan.', 'info');
    },
    [onShowToast, persistScheduledJobs]
  );

  const handleDeleteScheduledJob = useCallback(
    (jobId: string) => {
      persistScheduledJobs((prev) => prev.filter((j) => j.id !== jobId));
      onShowToast('Jadwal dihapus.', 'info');
    },
    [onShowToast, persistScheduledJobs]
  );

  const analytics = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayTs = startOfToday.getTime();

    let sentSuccessCount = 0;
    let sentFailCount = 0;
    let sentTodayCount = 0;
    for (let i = 0; i < sendLogs.length; i++) {
      const l = sendLogs[i];
      if (l.status === 'sent') {
        sentSuccessCount++;
        if (l.timestamp >= todayTs) sentTodayCount++;
      } else if (l.status === 'failed') {
        sentFailCount++;
      }
    }
    const totalAttempts = sentSuccessCount + sentFailCount;
    const successRatePct =
      totalAttempts > 0 ? Math.round((sentSuccessCount / totalAttempts) * 100) : 100;

    return {
      sentSuccessCount,
      sentFailCount,
      sentTodayCount,
      totalAttempts,
      successRatePct,
    };
  }, [sendLogs]);

  const activeSessionObj = useMemo(
    () => sessions.find((s) => s.name === config.session) || null,
    [sessions, config.session]
  );

  const { workingCount, qrWaitingCount } = useMemo(() => {
    let working = 0;
    let qrWaiting = 0;
    for (let i = 0; i < sessions.length; i++) {
      const status = sessions[i].status;
      if (status === 'WORKING') working++;
      else if (status === 'SCAN_QR_CODE') qrWaiting++;
    }
    return { workingCount: working, qrWaitingCount: qrWaiting };
  }, [sessions]);

  const pendingScheduledCount = useMemo(() => {
    let count = 0;
    for (let i = 0; i < scheduledJobs.length; i++) {
      if (scheduledJobs[i].status === 'pending') count++;
    }
    return count;
  }, [scheduledJobs]);

  const autoReplySentCount = useMemo(() => {
    let count = 0;
    for (let i = 0; i < autoReplyLogs.length; i++) {
      if (autoReplyLogs[i].status === 'sent') count++;
    }
    return count;
  }, [autoReplyLogs]);

  const recentLogs = useMemo(() => sendLogs.slice(0, 5), [sendLogs]);

  const handleSelectNavTab = useCallback((tab: WahaTab) => {
    setActiveTab(tab);
    setMobileNavOpen(false);
  }, []);

  const handleRefreshSessions = useCallback(async () => {
    await refreshWahaState();
  }, [refreshWahaState]);

  const handleRunScheduledJobNow = useCallback(
    (jobId: string) => {
      const target = jobsRef.current.find((j) => j.id === jobId);
      if (!target || target.status !== 'pending') return;
      const now = Date.now() - 1000;
      persistScheduledJobs((prev) =>
        prev.map((j) =>
          j.id === jobId ? { ...j, scheduledAt: Math.min(j.scheduledAt, now) } : j
        )
      );
      if (getWahaBackgroundRuntimeState().schedulerRunning) {
        onShowToast('Jadwal lain sedang berjalan; jadwal ini akan dieksekusi berikutnya.', 'info');
        return;
      }
      void triggerDueScheduledJobs();
    },
    [onShowToast, persistScheduledJobs, triggerDueScheduledJobs]
  );

  const handleQuickSendTo = useCallback(
    (target: string) => {
      setSingleTargetPrefill(target);
      handleSelectNavTab('send');
    },
    [handleSelectNavTab]
  );

  const handleAddContactsToBroadcast = useCallback(
    (items: DynamicBlastContact[]) => {
      const existingCurrent = new Set(broadcastContactsRef.current.map((x) => x.cleanPhone));
      const added = items.filter((i) => !existingCurrent.has(i.cleanPhone)).length;
      setBroadcastContacts((prev) => {
        const existing = new Set(prev.map((x) => x.cleanPhone));
        const fresh = items.filter((i) => !existing.has(i.cleanPhone));
        return fresh.length > 0 ? [...prev, ...fresh] : prev;
      });
      onShowToast(
        `${added > 0 ? added : items.length} kontak siap di antrean Broadcast.`,
        'success'
      );
      handleSelectNavTab('broadcast');
    },
    [handleSelectNavTab, onShowToast]
  );

  // === SAFE EARLY RETURN AFTER ALL HOOKS ===
  if (!isOpen) return null;

  const serverOnline = connectionState === 'connected';
  const activeSessionPhone = activeSessionObj?.me?.id
    ? `+${extractPhoneFromChatId(activeSessionObj.me.id)}`
    : null;
  const activeStatusDisplay = getSessionStatusDisplay(
    activeSessionObj?.status ||
      (connectionState === 'connected'
        ? 'Tidak Terdaftar'
        : connectionState === 'auth_required'
        ? 'Butuh API Key'
        : 'Offline')
  );
  const resolvedEngine = serverStatus?.engine || serverVersion?.engine;
  const resolvedTier = serverStatus?.tier || serverVersion?.tier;
  const resolvedVersion = serverStatus?.version || serverVersion?.version;
  const formattedServerUptime = formatWahaUptime(serverStatus?.uptime);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-label="WhatsApp Gateway"
        className="inset-0 translate-x-0 translate-y-0 sm:inset-auto sm:left-[50%] sm:top-[50%] sm:translate-x-[-50%] sm:translate-y-[-50%] p-0 gap-0 w-screen h-[100dvh] max-w-none m-0 rounded-none border-0 sm:w-[96vw] sm:h-[92dvh] sm:max-w-6xl sm:max-h-[860px] sm:rounded-2xl sm:border bg-[#111317] border-[#262A34] shadow-2xl flex flex-col overflow-hidden text-zinc-100"
      >
        {/* Top Context Bar */}
        <header className="px-3 sm:px-5 py-2.5 sm:py-3 border-b border-[#262A34] bg-[#13151B] flex flex-wrap items-center justify-between gap-2 shrink-0 pt-safe">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="lg:hidden min-h-[38px] min-w-[38px] flex items-center justify-center p-2 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 cursor-pointer shrink-0"
              aria-label="Menu Navigasi WhatsApp Gateway"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>

            <div className="w-9 h-9 rounded-xl bg-emerald-950/60 border border-emerald-700/60 flex items-center justify-center text-emerald-400 shrink-0">
              <MessageSquare className="w-4.5 h-4.5" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <DialogTitle className="text-sm font-bold text-zinc-100 truncate">WhatsApp Gateway</DialogTitle>
                <Badge variant="outline" className="px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border-emerald-700/60 text-[10px] font-semibold">
                  WAHA
                </Badge>

                {connectionState === 'connected' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-700/60 tabular-nums">
                    <Wifi className="w-3 h-3" />
                    <span>Terhubung • {workingCount} Perangkat</span>
                  </span>
                )}
                {connectionState === 'auth_required' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-950/60 text-amber-300 border border-amber-700/60">
                    <KeyRound className="w-3 h-3" />
                    <span>Butuh API Key</span>
                  </span>
                )}
                {connectionState === 'offline' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-950/80 text-rose-300 border border-rose-700/60">
                    <WifiOff className="w-3 h-3" />
                    <span>Server Offline</span>
                  </span>
                )}
                {connectionState === 'checking' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#181B22] text-zinc-300 border border-[#272B35]">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Memeriksa...</span>
                  </span>
                )}
                {autoReplyConfig.enabled && (
                  <button
                    type="button"
                    onClick={() => handleSelectNavTab('autoreply')}
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-950/60 text-blue-300 border border-blue-700/60 cursor-pointer"
                    title="Auto-Reply WAHA sedang aktif berjalan"
                  >
                    <Bot className="w-3 h-3" />
                    <span>Auto-Reply Aktif</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-zinc-400 font-mono truncate max-w-[200px] sm:max-w-md">
                {config.baseUrl}
                {resolvedVersion ? ` · v${resolvedVersion}` : ''}
                {resolvedEngine ? ` · ${resolvedEngine}` : ''}
                {formattedServerUptime ? ` · Up ${formattedServerUptime}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Active Session Switcher */}
            <div className="flex items-center gap-1.5 bg-[#16181F] border border-[#272B35] rounded-lg px-2 sm:px-2.5 py-1.5 min-h-[38px]">
              <span className="text-[10px] text-zinc-400 font-semibold hidden sm:inline">
                Perangkat:
              </span>
              {sessions.length > 0 ? (
                <select
                  value={config.session}
                  onChange={(e) => handleSelectSession(e.target.value)}
                  className="bg-transparent text-xs font-mono text-emerald-300 focus:outline-none cursor-pointer max-w-[115px] sm:max-w-none compact-input"
                >
                  {!sessions.some((s) => s.name === config.session) && (
                    <option value={config.session} className="bg-[#13151B] text-zinc-200">
                      {config.session}
                    </option>
                  )}
                  {sessions.map((s) => (
                    <option key={s.name} value={s.name} className="bg-[#13151B] text-zinc-200">
                      {s.name} ({getSessionStatusDisplay(s.status).label})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs font-mono text-emerald-300">{config.session}</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void refreshWahaState()}
              disabled={isLoading}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center p-2 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 cursor-pointer disabled:opacity-50"
              title="Muat ulang status dan daftar perangkat WAHA"
            >
              <RefreshCw
                className={`w-4 h-4 ${isLoading ? 'animate-spin text-emerald-400' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center p-2 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-300 hover:text-white cursor-pointer"
              title="Tutup WhatsApp Gateway"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Pending Chrome Extension 1-Klik Pairing Banner (Desktop Host Mode) */}
        {pendingPairings.length > 0 && (
          <div className="px-3 sm:px-5 py-2.5 bg-violet-950/70 border-b border-violet-700/60 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Link2 className="w-4 h-4 text-violet-300 shrink-0" />
              <span className="text-violet-100 truncate">
                Permintaan Pairing Ekstensi: <strong>{pendingPairings[0].deviceName}</strong> · PIN{' '}
                <code className="font-mono font-bold text-white px-1.5 py-0.5 rounded bg-violet-700/60">
                  {pendingPairings[0].code}
                </code>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const reqId = pendingPairings[0].requestId;
                    const res = await approvePairingRequest(reqId);
                    setPendingPairings((prev) => prev.filter((p) => p.requestId !== reqId));
                    onShowToast(`Ekstensi "${res.deviceName}" berhasil dihubungkan!`, 'success');
                  } catch (err: any) {
                    onShowToast(err?.message || 'Gagal menyetujui pairing.', 'error');
                  }
                }}
                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
              >
                Setujui Pairing
              </button>
              <button
                type="button"
                onClick={async () => {
                  const reqId = pendingPairings[0].requestId;
                  await rejectPairingRequest(reqId).catch(() => {});
                  setPendingPairings((prev) => prev.filter((p) => p.requestId !== reqId));
                }}
                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
              >
                Tolak
              </button>
            </div>
          </div>
        )}

        {/* Inline Quick-Connect Bar when HTTP 401 auth_required */}
        {connectionState === 'auth_required' && activeTab !== 'settings' && (
          <div className="px-3 sm:px-5 py-2.5 bg-amber-950/60 border-b border-amber-700/60 shrink-0 space-y-2">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2 text-xs">
                <KeyRound className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-semibold text-amber-200">
                    Server merespons (HTTP 401). Masukkan X-Api-Key untuk menghubungkan.
                  </p>
                  {quickConnectFeedback && (
                    <p className="text-[11px] text-rose-300 mt-0.5">{quickConnectFeedback}</p>
                  )}
                </div>
              </div>

              <form
                onSubmit={handleQuickConnectSubmit}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0"
              >
                <input
                  type="url"
                  value={quickUrl}
                  onChange={(e) => setQuickUrl(e.target.value)}
                  placeholder="https://..."
                  className="px-2.5 py-1.5 rounded-lg bg-[#16181F] border border-[#272B35] focus:border-emerald-500 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none sm:w-52"
                />
                <div className="relative flex items-center">
                  <input
                    type={showQuickKey ? 'text' : 'password'}
                    value={quickApiKey}
                    onChange={(e) => setQuickApiKey(e.target.value)}
                    placeholder="Masukkan X-Api-Key WAHA..."
                    className="w-full sm:w-52 pl-2.5 pr-8 py-1.5 rounded-lg bg-[#16181F] border border-[#272B35] focus:border-emerald-500 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowQuickKey((v) => !v)}
                    className="absolute right-2 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                    title={showQuickKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
                  >
                    {showQuickKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={quickConnectBusy}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {quickConnectBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Hubungkan</span>
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Compact Offline Bar when truly unreachable */}
        {connectionState === 'offline' && activeTab !== 'settings' && (
          <div className="px-3 sm:px-5 py-2.5 bg-rose-950/80 border-b border-rose-700/60 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2 text-xs min-w-0">
              <WifiOff className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-semibold text-rose-200 truncate">
                  Server WAHA tidak dapat dihubungi ({config.baseUrl})
                </p>
                {connectionError && (
                  <p className="text-[11px] text-rose-300/90 truncate">{connectionError}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void refreshWahaState()}
                disabled={isLoading}
                className="px-3 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 font-medium text-xs cursor-pointer disabled:opacity-50"
              >
                Coba Lagi
              </button>
              <button
                type="button"
                onClick={() => handleSelectNavTab('settings')}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs cursor-pointer"
              >
                Atur Server
              </button>
            </div>
          </div>
        )}

        {/* Mobile & Tablet Drawer Navigation (toggled from header Menu button) */}
        {mobileNavOpen && (
          <div className="lg:hidden bg-[#16181F] border-b border-[#262A34] px-3 py-3 space-y-3 overflow-y-auto max-h-[55vh] shrink-0">
            {NAV_GROUPS.map((group) => (
              <div key={group.title} className="space-y-1">
                <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  {group.title}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectNavTab(item.id)}
                        className={`min-h-[40px] flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer text-left ${
                          isActive
                            ? 'bg-[#1E222B] text-zinc-100 border-l-2 border-emerald-500 font-semibold'
                            : 'text-zinc-300 hover:bg-[#1E222B]'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-emerald-400' : 'text-zinc-400'}`} />
                        <span className="truncate">{item.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Sticky Mobile & Tablet Quick-Tab Strip (1-thumb-tap access to all 10 WAHA tabs) */}
        <nav
          className="lg:hidden sticky top-0 z-20 flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x flex-nowrap px-3 py-2 bg-[#16181F] border-b border-[#262A34] shrink-0"
          aria-label="Navigasi Cepat WhatsApp Gateway"
        >
          {FLAT_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNavTab(item.id)}
                className={`snap-start min-h-[38px] flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'bg-[#1E222B] text-zinc-300 border border-[#272B35]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.shortLabel}</span>
                {item.id === 'devices' && workingCount > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums ${
                      isActive
                        ? 'bg-emerald-700/80'
                        : 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60'
                    }`}
                  >
                    {workingCount}
                  </span>
                )}
                {item.id === 'broadcast' && pendingScheduledCount > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums ${
                      isActive
                        ? 'bg-emerald-700/80'
                        : 'bg-blue-950/60 text-blue-300 border border-blue-700/60'
                    }`}
                  >
                    {pendingScheduledCount}
                  </span>
                )}
                {item.id === 'autoreply' && autoReplyConfig.enabled && (
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Body Layout: Desktop Grouped Sidebar + Main Content */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:flex lg:w-56 shrink-0 bg-[#16181F] border-r border-[#262A34] p-2.5 flex-col gap-4 overflow-y-auto slim-scrollbar">
            {NAV_GROUPS.map((group) => (
              <div key={group.title} className="space-y-1">
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  {group.title}
                </p>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNavTab(item.id)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-xs transition-colors cursor-pointer text-left ${
                        isActive
                          ? 'bg-[#1E222B] text-zinc-100 border-l-2 border-emerald-500 font-semibold rounded-r-lg'
                          : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#1E222B] border-l-2 border-transparent rounded-lg font-medium'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-emerald-400' : 'text-zinc-400'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                      {item.id === 'devices' && workingCount > 0 && (
                        <span className="ml-auto px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums bg-emerald-950/60 text-emerald-300 border border-emerald-700/60">
                          {workingCount}
                        </span>
                      )}
                      {item.id === 'broadcast' && pendingScheduledCount > 0 && (
                        <span
                          className="ml-auto px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums bg-blue-950/60 text-blue-300 border border-blue-700/60"
                          title="Jadwal antrean menunggu eksekusi"
                        >
                          {pendingScheduledCount}
                        </span>
                      )}
                      {item.id === 'autoreply' && autoReplyConfig.enabled && (
                        <span
                          className="ml-auto px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-700/60"
                          title="Auto-Reply WAHA aktif berjalan"
                        >
                          ON
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </aside>

          {/* Main Workspace */}
          <main className="flex-1 overflow-y-auto p-3 sm:p-5 bg-[#0D0F14] slim-scrollbar pb-safe">
            {activeTab === 'dashboard' && (
              <div className="space-y-4">
                {/* 4 Scannable KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                  <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-1">
                    <span className="text-[11px] font-medium text-zinc-400">Perangkat Aktif</span>
                    <p className="text-xl sm:text-2xl font-bold text-emerald-400 font-mono tabular-nums">
                      {workingCount}{' '}
                      <span className="text-xs font-normal text-zinc-500">/ {sessions.length}</span>
                    </p>
                    <p className="text-[11px] text-zinc-400 tabular-nums truncate">
                      Menunggu QR: {qrWaitingCount} · Aktif: {config.session}
                    </p>
                  </div>

                  <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-1">
                    <span className="text-[11px] font-medium text-zinc-400">Terkirim Hari Ini</span>
                    <p className="text-xl sm:text-2xl font-bold text-zinc-100 font-mono tabular-nums">
                      {analytics.sentTodayCount}
                    </p>
                    <p className="text-[11px] text-zinc-400 tabular-nums truncate">
                      Total berhasil: {analytics.sentSuccessCount} pesan
                    </p>
                  </div>

                  <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400 gap-1">
                      <span className="flex items-center gap-1 font-medium truncate">
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="truncate">Keberhasilan</span>
                      </span>
                      <span className="font-mono font-bold text-emerald-300 tabular-nums shrink-0">
                        {analytics.successRatePct}%
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#1E222B] overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${analytics.successRatePct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-zinc-400 tabular-nums truncate">
                      {analytics.sentSuccessCount} sukses · {analytics.sentFailCount} gagal
                    </p>
                  </div>

                  <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-1">
                    <span className="text-[11px] font-medium text-zinc-400 flex items-center gap-1">
                      <CalendarClock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="truncate">Jadwal Menunggu</span>
                    </span>
                    <p className="text-xl sm:text-2xl font-bold text-blue-400 font-mono tabular-nums">
                      {pendingScheduledCount}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {bgRuntimeState.schedulerRunning && bgRuntimeState.runningJobProgress
                        ? `Berjalan: ${bgRuntimeState.runningJobProgress.sent}/${bgRuntimeState.runningJobProgress.total}`
                        : analytics.sentFailCount > 0
                        ? `${analytics.sentFailCount} gagal di Logs`
                        : 'Jadwal siap dijalankan'}
                    </p>
                  </div>
                </div>

                {/* Active Device & Live Server Telemetry + Auto-Reply Status Card */}
                <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-3 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#181B22] border border-[#272B35] flex items-center justify-center shrink-0 text-emerald-400">
                        <Server className="w-4.5 h-4.5" />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-zinc-100">
                            Perangkat Aktif: <code className="font-mono">{config.session}</code>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${activeStatusDisplay.badgeClass}`}
                          >
                            {activeStatusDisplay.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 break-words">
                          {activeSessionObj?.me?.pushName ? (
                            <>
                              Terhubung sebagai{' '}
                              <strong className="text-zinc-200">{activeSessionObj.me.pushName}</strong>{' '}
                              {activeSessionPhone && (
                                <span className="font-mono tabular-nums text-emerald-300">
                                  ({activeSessionPhone})
                                </span>
                              )}
                            </>
                          ) : (
                            'Belum ada akun WhatsApp tertaut pada sesi aktif ini.'
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSelectNavTab('devices')}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 font-medium cursor-pointer"
                      >
                        Kelola Perangkat
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectNavTab('send')}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                      >
                        Kirim Pesan
                      </button>
                      {analytics.sentFailCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleSelectNavTab('logs')}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-950 border border-rose-700/60 text-rose-200 font-semibold cursor-pointer tabular-nums"
                        >
                          Ulangi Gagal ({analytics.sentFailCount})
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Live Server Telemetry & Auto-Reply Engine Status Strip */}
                  <div className="pt-2.5 border-t border-[#262A34] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {formattedServerUptime && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-950/60 border border-emerald-700/60 text-[11px] font-mono text-emerald-300 tabular-nums">
                          <Clock className="w-3 h-3" />
                          <span>Uptime: {formattedServerUptime}</span>
                        </span>
                      )}
                      {resolvedEngine && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#16181F] border border-[#272B35] text-[11px] font-mono text-zinc-300">
                          <Cpu className="w-3 h-3 text-blue-400" />
                          <span>
                            {resolvedEngine}
                            {resolvedTier ? ` · ${resolvedTier}` : ''}
                          </span>
                        </span>
                      )}
                      {resolvedVersion && (
                        <span className="px-2 py-0.5 rounded-md bg-[#16181F] border border-[#272B35] text-[11px] font-mono text-zinc-400">
                          v{resolvedVersion}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectNavTab('autoreply')}
                      className={`inline-flex items-center justify-between sm:justify-start gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                        autoReplyConfig.enabled
                          ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                          : 'bg-[#16181F] border-[#272B35] text-zinc-300 hover:bg-[#1E222B]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Bot className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Auto-Reply:{' '}
                          {autoReplyConfig.enabled ? 'AKTIF' : 'NONAKTIF'}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] opacity-90">
                        {autoReplyConfig.enabled
                          ? `${autoReplyConfig.mode.toUpperCase()} · ${autoReplySentCount} balasan`
                          : 'Atur →'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Quick Action Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <button
                    type="button"
                    onClick={() => handleSelectNavTab('desktop')}
                    className="p-4 rounded-xl bg-[#13151B] hover:bg-[#1E222B] border border-emerald-700/60 hover:border-emerald-500 text-left transition-colors space-y-1.5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Laptop className="w-5 h-5 text-emerald-400" />
                      <span className="px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-700/60 text-[10px] font-semibold text-emerald-300">
                        GOWS 24/7
                      </span>
                    </div>
                    <p className="text-sm font-bold text-zinc-100">Desktop &amp; GOWS Hub</p>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Kontrol engine lokal tanpa Docker, daemon 24/7, ekstrak ekstensi &amp; pairing Chrome 1-klik.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectNavTab('devices')}
                    className="p-4 rounded-xl bg-[#13151B] hover:bg-[#1E222B] border border-[#262A34] hover:border-emerald-500/60 text-left transition-colors space-y-1.5 cursor-pointer"
                  >
                    <QrCode className="w-5 h-5 text-emerald-400" />
                    <p className="text-sm font-bold text-zinc-100">Perangkat &amp; Scan QR</p>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Kelola sesi WAHA, atur Presence Online/Offline, Pairing Code 8 digit, &amp; screenshot.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectNavTab('send')}
                    className="p-4 rounded-xl bg-[#13151B] hover:bg-[#1E222B] border border-[#262A34] hover:border-emerald-500/60 text-left transition-colors space-y-1.5 cursor-pointer"
                  >
                    <Send className="w-5 h-5 text-blue-400" />
                    <p className="text-sm font-bold text-zinc-100">Kirim &amp; Jadwalkan Pesan</p>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Kirim teks, media, video, voice note, lokasi GPS, polling, &amp; kartu kontak vCard.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectNavTab('broadcast')}
                    className="p-4 rounded-xl bg-[#13151B] hover:bg-[#1E222B] border border-[#262A34] hover:border-emerald-500/60 text-left transition-colors space-y-1.5 cursor-pointer"
                  >
                    <Megaphone className="w-5 h-5 text-amber-400" />
                    <p className="text-sm font-bold text-zinc-100">Broadcast &amp; Ekstrak Grup</p>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Kirim massal dari kontak atau anggota grup dengan jeda pengiriman &amp; penjadwal.
                    </p>
                  </button>
                </div>

                {/* Bottom 2-Column Overview: Device Status + Recent Activity */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {/* Status Perangkat */}
                  <div className="p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <span>Status Perangkat</span>
                      </h4>
                      <button
                        type="button"
                        onClick={() => handleSelectNavTab('devices')}
                        className="text-[11px] text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Kelola Semua</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>

                    {sessions.length === 0 ? (
                      <p className="text-xs text-zinc-400 py-2">
                        {connectionState === 'auth_required'
                          ? 'Masukkan API Key untuk melihat daftar perangkat.'
                          : connectionState === 'offline'
                          ? 'Server WAHA sedang offline.'
                          : 'Belum ada perangkat terdaftar.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-[#262A34] text-xs">
                        {sessions.map((s) => {
                          const disp = getSessionStatusDisplay(s.status);
                          const phone = s.me?.id ? `+${extractPhoneFromChatId(s.me.id)}` : '';
                          return (
                            <div
                              key={s.name}
                              className="py-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-semibold text-zinc-100 truncate">
                                    {s.name}
                                  </span>
                                  {s.me?.pushName && (
                                    <span className="text-zinc-400 truncate">
                                      ({s.me.pushName})
                                    </span>
                                  )}
                                </div>
                                {phone && (
                                  <p className="text-[11px] font-mono tabular-nums text-zinc-500">
                                    {phone}
                                  </p>
                                )}
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${disp.badgeClass}`}
                              >
                                {disp.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Aktivitas Terakhir (5 log terbaru) */}
                  <div className="p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
                        <History className="w-4 h-4 text-blue-400" />
                        <span>Aktivitas Terakhir</span>
                      </h4>
                      <button
                        type="button"
                        onClick={() => handleSelectNavTab('logs')}
                        className="text-[11px] text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Lihat Semua Logs</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>

                    {recentLogs.length === 0 ? (
                      <p className="text-xs text-zinc-400 py-2">
                        Belum ada riwayat pengiriman pesan.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#262A34] text-xs">
                        {recentLogs.map((log) => (
                          <div
                            key={log.id}
                            className="py-2.5 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2">
                                {log.status === 'sent' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                )}
                                <span className="font-semibold text-zinc-100 truncate">
                                  {log.recipientName || log.phone}
                                </span>
                                <span className="font-mono tabular-nums text-[10px] text-zinc-500 shrink-0">
                                  {new Date(log.timestamp).toLocaleTimeString('id-ID', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="text-[11px] text-zinc-400 truncate pl-5">
                                {log.message}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                                log.status === 'sent'
                                  ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60'
                                  : 'bg-rose-950/80 text-rose-300 border border-rose-700/60'
                              }`}
                            >
                              {log.status === 'sent' ? 'Terkirim' : 'Gagal'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <Suspense fallback={<WahaSubPanelLoader />}>
              {activeTab === 'devices' && (
                <WahaSessionsPanel
                  sessions={sessions}
                  activeSession={config.session}
                  isLoading={isLoading}
                  serverOnline={serverOnline}
                  connectionState={connectionState}
                  connectionError={connectionError}
                  serverVersion={resolvedVersion}
                  serverTier={resolvedTier}
                  serverEngine={resolvedEngine}
                  serverUptimeMs={serverStatus?.uptime}
                  onRefreshSessions={handleRefreshSessions}
                  onSelectSession={handleSelectSession}
                  onNavigateTab={handleSelectNavTab}
                  onShowToast={onShowToast}
                />
              )}

              {(activeTab === 'send' || activeTab === 'broadcast') && (
                <WahaMessagingPanel
                  mode={activeTab}
                  activeSession={config.session}
                  sessionStatus={activeSessionObj?.status}
                  serverOnline={serverOnline}
                  connectionState={connectionState}
                  daemonAvailable={daemonAvailable}
                  notes={notes}
                  singleTargetPrefill={singleTargetPrefill}
                  broadcastTemplatePrefill={broadcastTemplatePrefill}
                  broadcastContacts={broadcastContacts}
                  onUpdateBroadcastContacts={setBroadcastContacts}
                  scheduledJobs={scheduledJobs}
                  onScheduleJob={handleScheduleJob}
                  onRunScheduledJobNow={handleRunScheduledJobNow}
                  onCancelScheduledJob={handleCancelScheduledJob}
                  onDeleteScheduledJob={handleDeleteScheduledJob}
                  onNavigateTab={handleSelectNavTab}
                  onRefreshLogs={handleRefreshLogs}
                  onShowToast={onShowToast}
                />
              )}

              {activeTab === 'desktop' && (
                <WahaDesktopHubPanel
                  config={config}
                  onSaveConfig={(partial) => {
                    const updated = saveWahaConfig(partial);
                    handleConfigSaved(updated);
                  }}
                  onRefreshConnection={() => void refreshWahaState()}
                  onShowToast={onShowToast}
                />
              )}

              {activeTab === 'status' && (
                <WahaStatusPanel
                  config={config}
                  sessions={sessions}
                  daemonAvailable={daemonAvailable}
                  onShowToast={onShowToast}
                />
              )}

              {activeTab === 'channels' && (
                <WahaChannelsPanel
                  config={config}
                  sessions={sessions}
                  daemonAvailable={daemonAvailable}
                  onShowToast={onShowToast}
                />
              )}

              {activeTab === 'crm' && (
                <WahaCrmTrackerPanel
                  config={config}
                  sessions={sessions}
                  daemonAvailable={daemonAvailable}
                  onShowToast={onShowToast}
                />
              )}

              {(activeTab === 'contacts' || activeTab === 'inbox') && (
                <WahaInboxContactsPanel
                  mode={activeTab}
                  activeSession={config.session}
                  sessionStatus={activeSessionObj?.status}
                  serverOnline={serverOnline}
                  connectionState={connectionState}
                  onNavigateTab={handleSelectNavTab}
                  onQuickSendTo={handleQuickSendTo}
                  onAddContactsToBroadcast={handleAddContactsToBroadcast}
                  onSaveAsNote={onSaveAsNote}
                  onShowToast={onShowToast}
                />
              )}

              {(activeTab === 'autoreply' || activeTab === 'logs' || activeTab === 'settings') && (
                <WahaAutomationPanel
                  mode={activeTab}
                  config={config}
                  activeSessionStatus={activeSessionObj?.status}
                  connectionState={connectionState}
                  connectionError={connectionError}
                  sendLogs={sendLogs}
                  onRefreshLogs={handleRefreshLogs}
                  onConfigSaved={handleConfigSaved}
                  onSaveAsNote={onSaveAsNote}
                  onShowToast={onShowToast}
                />
              )}
            </Suspense>
          </main>
        </div>
      </DialogContent>
    </Dialog>
  );
};
