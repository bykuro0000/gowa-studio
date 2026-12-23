import React, { useState, useEffect, useMemo, useCallback, useRef, useDeferredValue } from 'react';
import {
  Activity,
  AlertTriangle,
  BookmarkPlus,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Reply,
  RotateCcw,
  Save,
  Search,
  Settings,
  Terminal,
  Trash2,
  Webhook,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { AutoReplyMatchType, AutoReplyRule, AutoReplyScope } from '../../types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  CLOUD_RUN_WAHA_URL,
  LOCAL_DESKTOP_WAHA_URL,
  WahaConfig,
  getApiBaseUrl,
  getLocalIsoDateStamp,
  isOnlineStaticOrExtensionRuntime,
  saveWahaConfig,
} from '../../utils/apiConfig';
import {
  WahaSendLog,
  WahaWebhookEventEntry,
  clearWahaSendLogs,
  clearWahaWebhookEvents,
  diagnoseWahaConnection,
  getWahaSession,
  getWahaWebhookEvents,
  isWahaAbortError,
  sendWahaMessage,
  sleepAbortable,
  updateWahaSession,
} from '../../utils/wahaClient';
import {
  WahaAutoReplyLogEntry,
  WahaAutoReplyMode,
  WahaAutoReplyRuntimeConfig,
  WahaBackgroundRuntimeState,
  clearWahaAutoReplyLogs,
  getWahaAutoReplyLogs,
  getWahaAutoReplyRuntimeConfig,
  getWahaBackgroundRuntimeState,
  runWahaAutoReplyCycle,
  saveWahaAutoReplyRuntimeConfig,
  subscribeWahaRuntimeState,
} from '../../utils/wahaBackgroundRunner';
import { escapeCsvCell, triggerTextFileDownload } from '../../utils/blastContactParser';
import {
  evaluateAutoReplyMessage,
  loadAutoReplyRulesFromStorage,
  matchAutoReplyRule,
  saveAutoReplyRulesToStorage,
} from '../../utils/deviceStorage';
import { getDesktopEngineConfigApi, saveServerAutoReply } from '../../utils/desktopBridge';
import { WahaPanelConnectionState } from './WahaPanelShared';

type SnippetLang = 'curl' | 'fetch' | 'php';
type SnippetEndpoint =
  | 'sendText'
  | 'sendImage'
  | 'sendFile'
  | 'sendPoll'
  | 'sendEvent'
  | 'sendList'
  | 'sendStatusText'
  | 'createChannel'
  | 'rejectCall'
  | 'sendLocation'
  | 'sendSeen'
  | 'reaction'
  | 'check-exists'
  | 'sessions';

function buildWahaCodeSnippet(
  lang: SnippetLang,
  endpoint: SnippetEndpoint,
  baseUrl: string,
  sessionName: string,
  apiKey: string
): string {
  const cleanUrl = (baseUrl || CLOUD_RUN_WAHA_URL || LOCAL_DESKTOP_WAHA_URL).trim().replace(/\/+$/, '');
  const session = (sessionName || 'default').trim();
  const keyDisplay = apiKey.trim() || 'YOUR_WAHA_API_KEY';
  const needsKey = Boolean(apiKey.trim());

  let method: 'GET' | 'POST' | 'PUT' = 'POST';
  let path = '/api/sendText';
  let bodyObj: Record<string, unknown> | null = null;

  if (endpoint === 'sendText') {
    method = 'POST';
    path = '/api/sendText';
    bodyObj = {
      session,
      chatId: '6281234567890@c.us',
      text: 'Halo, pesan ini dikirim melalui WhatsApp Gateway WAHA GOWS.',
      linkPreview: true,
    };
  } else if (endpoint === 'sendEvent') {
    method = 'POST';
    path = `/api/${encodeURIComponent(session)}/events`;
    bodyObj = {
      chatId: '6281234567890@c.us',
      event: {
        name: 'Rapat Tim Mingguan',
        description: 'Mohon konfirmasi kehadiran via WhatsApp Event.',
        startTime: Math.floor(Date.now() / 1000) + 86400,
        location: { name: 'Ruang Meeting Utama' },
        extraGuestsAllowed: false,
      },
    };
  } else if (endpoint === 'sendList') {
    method = 'POST';
    path = '/api/sendList';
    bodyObj = {
      session,
      chatId: '6281234567890@c.us',
      message: {
        title: 'Menu Layanan GoWa Studio',
        description: 'Pilih layanan yang Anda butuhkan:',
        footer: 'GoWa Studio Desktop',
        button: 'Buka Menu',
        sections: [
          {
            title: 'Menu Utama',
            rows: [
              { title: 'Cek Jadwal Hari Ini', rowId: 'jadwal' },
              { title: 'Hubungi Admin', rowId: 'admin' },
            ],
          },
        ],
      },
    };
  } else if (endpoint === 'sendStatusText') {
    method = 'POST';
    path = `/api/${encodeURIComponent(session)}/status/text`;
    bodyObj = {
      text: 'Info terbaru dari GoWa Studio!',
      backgroundColor: '#0f766e',
      font: 1,
    };
  } else if (endpoint === 'createChannel') {
    method = 'POST';
    path = `/api/${encodeURIComponent(session)}/channels`;
    bodyObj = {
      name: 'Channel Informasi Resmi',
      description: 'Channel pengumuman otomatis via WAHA GOWS',
    };
  } else if (endpoint === 'rejectCall') {
    method = 'POST';
    path = `/api/${encodeURIComponent(session)}/calls/reject`;
    bodyObj = {
      from: '6281234567890@c.us',
      id: 'CALL_ID_FROM_WEBHOOK',
    };
  } else if (endpoint === 'sendImage') {
    method = 'POST';
    path = '/api/sendImage';
    bodyObj = {
      session,
      chatId: '6281234567890@c.us',
      caption: 'Pengumuman terbaru',
      file: {
        mimetype: 'image/jpeg',
        filename: 'gambar.jpg',
        url: 'https://example.com/gambar.jpg',
      },
    };
  } else if (endpoint === 'sendFile') {
    method = 'POST';
    path = '/api/sendFile';
    bodyObj = {
      session,
      chatId: '6281234567890@c.us',
      caption: 'Lampiran dokumen PDF',
      file: {
        mimetype: 'application/pdf',
        filename: 'dokumen.pdf',
        url: 'https://example.com/dokumen.pdf',
      },
    };
  } else if (endpoint === 'sendPoll') {
    method = 'POST';
    path = '/api/sendPoll';
    bodyObj = {
      session,
      chatId: '6281234567890@c.us',
      poll: {
        name: 'Pilih jadwal pertemuan orangtua:',
        options: ['Sabtu 09:00 WIB', 'Sabtu 13:00 WIB', 'Minggu 09:00 WIB'],
        multipleAnswers: false,
      },
    };
  } else if (endpoint === 'sendLocation') {
    method = 'POST';
    path = '/api/sendLocation';
    bodyObj = {
      session,
      chatId: '6281234567890@c.us',
      latitude: -6.2,
      longitude: 106.816666,
      title: 'Lokasi Cabang Utama',
    };
  } else if (endpoint === 'sendSeen') {
    method = 'POST';
    path = '/api/sendSeen';
    bodyObj = {
      session,
      chatId: '6281234567890@c.us',
    };
  } else if (endpoint === 'reaction') {
    method = 'PUT';
    path = '/api/reaction';
    bodyObj = {
      session,
      messageId: 'false_6281234567890@c.us_3EB0C767D097B7C7C030',
      reaction: '👍',
    };
  } else if (endpoint === 'check-exists') {
    method = 'GET';
    path = `/api/contacts/check-exists?phone=6281234567890&session=${encodeURIComponent(session)}`;
  } else {
    method = 'GET';
    path = '/api/sessions?all=true';
  }

  const fullUrl = `${cleanUrl}${path}`;
  const jsonBody = bodyObj ? JSON.stringify(bodyObj, null, 2) : '';

  if (lang === 'curl') {
    const lines = [`curl -X ${method} "${fullUrl}" \\`];
    if (bodyObj) lines.push(`  -H "Content-Type: application/json" \\`);
    if (needsKey) {
      lines.push(`  -H "X-Api-Key: ${keyDisplay}"${bodyObj ? ' \\' : ''}`);
    } else if (!bodyObj) {
      lines[0] = lines[0].replace(/ \\$/, '');
    } else {
      lines.push(`  # -H "X-Api-Key: YOUR_KEY" \\`);
    }
    if (bodyObj) {
      lines.push(`  -d '${jsonBody}'`);
    }
    return lines.join('\n');
  }

  if (lang === 'fetch') {
    const headers: Record<string, string> = {};
    if (bodyObj) headers['Content-Type'] = 'application/json';
    if (needsKey) headers['X-Api-Key'] = keyDisplay;
    return `const response = await fetch("${fullUrl}", {\n  method: "${method}",\n  headers: ${JSON.stringify(
      headers,
      null,
      2
    ).replace(/\n/g, '\n  ')}${
      bodyObj ? `,\n  body: JSON.stringify(${jsonBody.replace(/\n/g, '\n  ')})` : ''
    }\n});\nconst data = await response.json();\nconsole.log(data);`;
  }

  const phpHeaders = [
    ...(bodyObj ? [`"Content-Type: application/json"`] : []),
    ...(needsKey ? [`"X-Api-Key: ${keyDisplay}"`] : [`// "X-Api-Key: YOUR_KEY"`]),
  ];
  return `<?php\n$curl = curl_init();\ncurl_setopt_array($curl, [\n  CURLOPT_URL => "${fullUrl}",\n  CURLOPT_RETURNTRANSFER => true,\n  CURLOPT_CUSTOMREQUEST => "${method}",${
    bodyObj
      ? `\n  CURLOPT_POSTFIELDS => json_encode(${JSON.stringify(bodyObj, null, 2)}),`
      : ''
  }\n  CURLOPT_HTTPHEADER => [\n    ${phpHeaders.join(',\n    ')}\n  ],\n]);\n$response = curl_exec($curl);\ncurl_close($curl);\necho $response;`;
}

const LOGS_PAGE_SIZE = 50;

function resolveRetryMediaType(
  mediaType?: WahaSendLog['mediaType']
): 'auto' | 'image' | 'file' | 'video' | 'voice' {
  if (
    mediaType === 'image' ||
    mediaType === 'file' ||
    mediaType === 'video' ||
    mediaType === 'voice'
  ) {
    return mediaType;
  }
  return 'auto';
}

function exportLogsToCsv(logs: WahaSendLog[]): void {
  if (logs.length === 0) return;
  const headers = ['Waktu', 'Session', 'Tujuan', 'Nama', 'Status', 'Media', 'Pesan', 'Error'];
  const rows = logs.map((l) => [
    escapeCsvCell(new Date(l.timestamp).toLocaleString('id-ID')),
    escapeCsvCell(l.session),
    escapeCsvCell(l.phone),
    escapeCsvCell(l.recipientName || ''),
    escapeCsvCell(l.status.toUpperCase()),
    escapeCsvCell(l.mediaFilename || l.mediaUrl || l.mediaType || 'text'),
    escapeCsvCell(l.message),
    escapeCsvCell(l.error || ''),
  ]);
  const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  triggerTextFileDownload(
    `riwayat-waha-${getLocalIsoDateStamp()}.csv`,
    csv,
    'text/csv;charset=utf-8;'
  );
}

function exportLogsToJson(logs: WahaSendLog[]): void {
  if (logs.length === 0) return;
  triggerTextFileDownload(
    `riwayat-waha-${getLocalIsoDateStamp()}.json`,
    JSON.stringify(logs, null, 2),
    'application/json;charset=utf-8;'
  );
}

interface WahaAutomationPanelProps {
  mode: 'autoreply' | 'logs' | 'settings';
  config: WahaConfig;
  activeSessionStatus?: string;
  connectionState?: WahaPanelConnectionState;
  connectionError?: string | null;
  sendLogs: WahaSendLog[];
  onRefreshLogs: () => void;
  onConfigSaved: (next: WahaConfig) => Promise<void>;
  onSaveAsNote: (title: string, content: string, tag?: 'umum' | 'todo') => void;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const WahaAutomationPanel = React.memo<WahaAutomationPanelProps>(({
  mode,
  config,
  activeSessionStatus,
  connectionState,
  connectionError,
  sendLogs,
  onRefreshLogs,
  onConfigSaved,
  onSaveAsNote,
  onShowToast,
}) => {
  // === ALL HOOKS UNCONDITIONAL AT TOP ===

  // Live Background Auto-Reply Engine state
  const [arRuntimeConfig, setArRuntimeConfig] = useState<WahaAutoReplyRuntimeConfig>(() =>
    getWahaAutoReplyRuntimeConfig()
  );
  const [arRuntimeState, setArRuntimeState] = useState<WahaBackgroundRuntimeState>(() =>
    getWahaBackgroundRuntimeState()
  );
  const [arExecutionLogs, setArExecutionLogs] = useState<WahaAutoReplyLogEntry[]>(() =>
    getWahaAutoReplyLogs()
  );
  const [isManualCycleRunning, setIsManualCycleRunning] = useState(false);

  // Settings form state
  const [formBaseUrl, setFormBaseUrl] = useState(config.baseUrl);
  const [formApiKey, setFormApiKey] = useState(config.apiKey);
  const [formSession, setFormSession] = useState(config.session);
  const [formUseProxy, setFormUseProxy] = useState(config.useProxy);
  const [showApiKey, setShowApiKey] = useState(false);
  const [copiedApiKey, setCopiedApiKey] = useState(false);
  const [isTestingConn, setIsTestingConn] = useState(false);
  const [connTestMsg, setConnTestMsg] = useState('');
  const [connTestTone, setConnTestTone] = useState<'ok' | 'auth' | 'err' | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [copiedCloudUrl, setCopiedCloudUrl] = useState(false);
  const [snippetLang, setSnippetLang] = useState<SnippetLang>('curl');
  const [snippetEndpoint, setSnippetEndpoint] = useState<SnippetEndpoint>('sendText');

  // Webhook & Autoreply state
  const [webhookUrl, setWebhookUrl] = useState(() => {
    try {
      return localStorage.getItem('catatan_waha_webhook_url_v1') || '';
    } catch {
      return '';
    }
  });
  const [webhookEvents, setWebhookEvents] = useState<string[]>([
    'message',
    'session.status',
  ]);
  const [isApplyingWebhook, setIsApplyingWebhook] = useState(false);
  const [incomingEvents, setIncomingEvents] = useState<WahaWebhookEventEntry[]>([]);
  const [webhookEventsSupported, setWebhookEventsSupported] = useState<boolean>(true);
  const [webhookEventsHint, setWebhookEventsHint] = useState<string>('');
  const [isLoadingWebhookEvents, setIsLoadingWebhookEvents] = useState(false);
  const [autoPollEvents, setAutoPollEvents] = useState(false);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);

  const [rules, setRules] = useState<AutoReplyRule[]>(() =>
    loadAutoReplyRulesFromStorage()
  );
  const [newRuleTitle, setNewRuleTitle] = useState('');
  const [newRuleKeyword, setNewRuleKeyword] = useState('');
  const [newRuleMatch, setNewRuleMatch] = useState<AutoReplyMatchType>('contains');
  const [newRuleScope, setNewRuleScope] = useState<AutoReplyScope>('all');
  const [newRuleReply, setNewRuleReply] = useState('');

  // Rule Tester
  const [simInput, setSimInput] = useState('halo admin, jadwal hari ini jam berapa?');
  const [simPhone, setSimPhone] = useState('6281234567890');
  const [simOutput, setSimOutput] = useState('');
  const [sendRealTest, setSendRealTest] = useState(false);
  const [isRunningSimTest, setIsRunningSimTest] = useState(false);

  // Logs filter & retry state
  const [logSearch, setLogSearch] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'sent' | 'failed'>('all');
  const [logsVisibleLimit, setLogsVisibleLimit] = useState(LOGS_PAGE_SIZE);
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);
  const [isBulkRetryingLogs, setIsBulkRetryingLogs] = useState(false);

  const deferredLogSearch = useDeferredValue(logSearch);

  const isMountedRef = useRef(true);
  const baseUrlInputRef = useRef<HTMLInputElement | null>(null);
  const webhookAbortRef = useRef<AbortController | null>(null);
  const sessionHookAbortRef = useRef<AbortController | null>(null);
  const simAbortRef = useRef<AbortController | null>(null);
  const manualCycleAbortRef = useRef<AbortController | null>(null);
  const bulkRetryAbortRef = useRef<AbortController | null>(null);
  const singleRetryAbortRef = useRef<AbortController | null>(null);
  const connTestAbortRef = useRef<AbortController | null>(null);
  const copyApiKeyTimerRef = useRef<number | null>(null);
  const copySnippetTimerRef = useRef<number | null>(null);
  const copyCloudUrlTimerRef = useRef<number | null>(null);
  const lastAppliedSessionHookRef = useRef<{ session: string; url: string } | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      webhookAbortRef.current?.abort();
      sessionHookAbortRef.current?.abort();
      simAbortRef.current?.abort();
      manualCycleAbortRef.current?.abort();
      bulkRetryAbortRef.current?.abort();
      singleRetryAbortRef.current?.abort();
      connTestAbortRef.current?.abort();
      if (copyApiKeyTimerRef.current !== null) window.clearTimeout(copyApiKeyTimerRef.current);
      if (copySnippetTimerRef.current !== null) window.clearTimeout(copySnippetTimerRef.current);
      if (copyCloudUrlTimerRef.current !== null) window.clearTimeout(copyCloudUrlTimerRef.current);
    };
  }, []);

  // Live subscription to background Auto-Reply & Scheduler runtime state
  useEffect(() => {
    const syncRuntime = () => {
      if (!isMountedRef.current) return;
      setArRuntimeConfig(getWahaAutoReplyRuntimeConfig());
      setArRuntimeState(getWahaBackgroundRuntimeState());
      setArExecutionLogs(getWahaAutoReplyLogs());
      setRules(loadAutoReplyRulesFromStorage());
    };
    syncRuntime();
    return subscribeWahaRuntimeState(syncRuntime);
  }, []);

  useEffect(() => {
    setLogsVisibleLimit(LOGS_PAGE_SIZE);
  }, [deferredLogSearch, logStatusFilter]);

  useEffect(() => {
    setFormBaseUrl(config.baseUrl);
    setFormApiKey(config.apiKey);
    setFormSession(config.session);
    setFormUseProxy(config.useProxy);
  }, [config.baseUrl, config.apiKey, config.session, config.useProxy]);

  const loadIncomingWebhookEvents = useCallback(async () => {
    webhookAbortRef.current?.abort();
    const controller = new AbortController();
    webhookAbortRef.current = controller;

    setIsLoadingWebhookEvents(true);
    try {
      const res = await getWahaWebhookEvents(controller.signal);
      if (controller.signal.aborted || !isMountedRef.current) return;
      setWebhookEventsSupported(res.supported);
      setIncomingEvents(res.events);
      setWebhookEventsHint(res.message || '');
    } catch (err) {
      if (isWahaAbortError(err) || controller.signal.aborted) return;
    } finally {
      if (webhookAbortRef.current === controller) {
        webhookAbortRef.current = null;
        if (isMountedRef.current) setIsLoadingWebhookEvents(false);
      }
    }
  }, []);

  useEffect(() => {
    if (mode !== 'autoreply') return;

    void loadIncomingWebhookEvents();

    if (connectionState !== 'connected') {
      return () => {
        webhookAbortRef.current?.abort();
      };
    }

    sessionHookAbortRef.current?.abort();
    const controller = new AbortController();
    sessionHookAbortRef.current = controller;

    (async () => {
      try {
        const sessionObj = await getWahaSession(config.session, undefined, controller.signal);
        if (controller.signal.aborted || !isMountedRef.current) return;
        const firstHook = sessionObj?.config?.webhooks?.[0];
        if (firstHook?.url) {
          setWebhookUrl((prev) => {
            const lastApplied = lastAppliedSessionHookRef.current;
            const isStaleSessionHook =
              lastApplied && lastApplied.session !== config.session && prev === lastApplied.url;
            return !prev || isStaleSessionHook ? firstHook.url : prev;
          });
          lastAppliedSessionHookRef.current = { session: config.session, url: firstHook.url };
          if (Array.isArray(firstHook.events) && firstHook.events.length > 0) {
            setWebhookEvents(firstHook.events);
          }
        }
      } catch (err) {
        if (isWahaAbortError(err) || controller.signal.aborted) return;
      }
    })();

    return () => {
      controller.abort();
      webhookAbortRef.current?.abort();
    };
  }, [mode, config.session, connectionState, loadIncomingWebhookEvents]);

  // Sequential polling prevents overlapping webhook log requests
  useEffect(() => {
    if (mode !== 'autoreply' || !autoPollEvents || !webhookEventsSupported) return;
    let cancelled = false;
    let timerId: number | null = null;

    const pollEvents = async () => {
      if (cancelled) return;
      await loadIncomingWebhookEvents();
      if (!cancelled) {
        timerId = window.setTimeout(() => {
          void pollEvents();
        }, 5000);
      }
    };
    timerId = window.setTimeout(() => {
      void pollEvents();
    }, 5000);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      webhookAbortRef.current?.abort();
    };
  }, [mode, autoPollEvents, webhookEventsSupported, loadIncomingWebhookEvents]);

  const { arSentCount, arFailedCount } = useMemo(() => {
    let sent = 0;
    let failed = 0;
    for (let i = 0; i < arExecutionLogs.length; i++) {
      if (arExecutionLogs[i].status === 'sent') sent++;
      else failed++;
    }
    return { arSentCount: sent, arFailedCount: failed };
  }, [arExecutionLogs]);

  const activeRulesCount = useMemo(() => {
    let count = 0;
    for (let i = 0; i < rules.length; i++) {
      if (rules[i].isActive) count++;
    }
    return count;
  }, [rules]);

  const { failedLogs, sentTotal } = useMemo(() => {
    const failed: WahaSendLog[] = [];
    let sent = 0;
    for (let i = 0; i < sendLogs.length; i++) {
      const l = sendLogs[i];
      if (l.status === 'sent') sent++;
      else if (l.status === 'failed') failed.push(l);
    }
    return { failedLogs: failed, sentTotal: sent };
  }, [sendLogs]);

  const filteredLogs = useMemo(() => {
    const q = deferredLogSearch.trim().toLowerCase();
    return sendLogs.filter((l) => {
      if (logStatusFilter !== 'all' && l.status !== logStatusFilter) return false;
      if (!q) return true;
      return (
        l.phone.toLowerCase().includes(q) ||
        (l.recipientName || '').toLowerCase().includes(q) ||
        l.message.toLowerCase().includes(q) ||
        (l.error || '').toLowerCase().includes(q)
      );
    });
  }, [sendLogs, logStatusFilter, deferredLogSearch]);

  const visibleLogs = useMemo(
    () => filteredLogs.slice(0, logsVisibleLimit),
    [filteredLogs, logsVisibleLimit]
  );

  const apiSnippet = useMemo(
    () =>
      buildWahaCodeSnippet(
        snippetLang,
        snippetEndpoint,
        formBaseUrl,
        formSession,
        formApiKey
      ),
    [snippetLang, snippetEndpoint, formBaseUrl, formSession, formApiKey]
  );

  // === HANDLERS ===

  const handleUpdateAutoReplyRuntime = useCallback(
    (patch: Partial<WahaAutoReplyRuntimeConfig>, toastMessage?: string) => {
      const next = saveWahaAutoReplyRuntimeConfig(patch);
      setArRuntimeConfig(next);
      if (toastMessage) {
        onShowToast(toastMessage, 'success');
      }
    },
    [onShowToast]
  );

  const handleToggleMasterAutoReply = useCallback(
    (enabled: boolean) => {
      const next = saveWahaAutoReplyRuntimeConfig({ enabled });
      setArRuntimeConfig(next);
      if (enabled) {
        if (activeRulesCount === 0) {
          onShowToast(
            'Mesin Auto-Reply diaktifkan. Pastikan minimal 1 aturan aktif di bawah agar balasan otomatis berjalan.',
            'info'
          );
        } else {
          onShowToast(
            `Mesin Auto-Reply AKTIF (${activeRulesCount} aturan · cek tiap ${Math.round(
              next.pollIntervalMs / 1000
            )} dtk).`,
            'success'
          );
        }
      } else {
        onShowToast('Mesin Auto-Reply background dinonaktifkan.', 'info');
      }
    },
    [activeRulesCount, onShowToast]
  );

  const handleRunManualAutoReplyCycle = async () => {
    if (isManualCycleRunning) return;
    manualCycleAbortRef.current?.abort();
    const controller = new AbortController();
    manualCycleAbortRef.current = controller;

    setIsManualCycleRunning(true);
    try {
      const result = await runWahaAutoReplyCycle({ manual: true, signal: controller.signal });
      if (controller.signal.aborted || !isMountedRef.current) return;

      setArRuntimeState(getWahaBackgroundRuntimeState());
      setArExecutionLogs(getWahaAutoReplyLogs());
      setRules(loadAutoReplyRulesFromStorage());
      onRefreshLogs();

      if (result.skipped) {
        const msg =
          result.reason === 'no_active_rules'
            ? 'Tidak ada aturan balas otomatis yang aktif.'
            : result.reason === 'locked_by_other_tab'
            ? 'Siklus Auto-Reply sedang dijalankan oleh tab browser lain.'
            : result.reason === 'in_flight'
            ? 'Siklus Auto-Reply sedang berjalan.'
            : 'Siklus dilewati.';
        onShowToast(msg, 'info');
      } else if (result.error) {
        onShowToast(result.error, 'error');
      } else {
        const modeLabel = result.modeUsed === 'webhook' ? 'Webhook' : 'Polling WAHA';
        onShowToast(
          `Cek selesai (${modeLabel}): ${result.checkedCount} pesan dicek, ${result.repliedCount} dibalas${
            result.failedCount > 0 ? `, ${result.failedCount} gagal` : ''
          }.`,
          result.repliedCount > 0 ? 'success' : 'info'
        );
      }
    } finally {
      if (manualCycleAbortRef.current === controller) {
        manualCycleAbortRef.current = null;
        if (isMountedRef.current) setIsManualCycleRunning(false);
      }
    }
  };

  const persistRules = (next: AutoReplyRule[]) => {
    setRules(next);
    saveAutoReplyRulesToStorage(next);
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleKeyword.trim() || !newRuleReply.trim()) {
      onShowToast('Kata kunci dan pesan balasan wajib diisi.', 'error');
      return;
    }
    const item: AutoReplyRule = {
      id: `rule-${Date.now()}`,
      title: newRuleTitle.trim() || `Aturan: ${newRuleKeyword.split(',')[0]}`,
      triggerKeyword: newRuleKeyword.trim(),
      matchType: newRuleMatch,
      replyMessage: newRuleReply.trim(),
      scope: newRuleScope,
      isActive: true,
      delaySeconds: 1,
      usageCount: 0,
      createdAt: Date.now(),
    };
    persistRules([item, ...rules]);
    setNewRuleTitle('');
    setNewRuleKeyword('');
    setNewRuleReply('');
    onShowToast('Aturan balasan otomatis ditambahkan.', 'success');
  };

  const handleRunSimulator = async () => {
    if (isRunningSimTest) return;
    const matched = matchAutoReplyRule(simInput, false, rules, config.session);
    if (!matched) {
      setSimOutput('Tidak ada aturan aktif yang cocok dengan pesan uji coba.');
      return;
    }
    const reply = evaluateAutoReplyMessage(matched, simPhone, 'Pengguna Uji');
    setSimOutput(`[Cocok: "${matched.title}"]\n${reply}`);

    if (sendRealTest && simPhone.trim()) {
      simAbortRef.current?.abort();
      const controller = new AbortController();
      simAbortRef.current = controller;

      setIsRunningSimTest(true);
      try {
        const res = await sendWahaMessage(
          {
            session: config.session,
            target: simPhone,
            text: reply,
            recipientName: 'Uji Balasan',
          },
          undefined,
          controller.signal
        );
        if (controller.signal.aborted || !isMountedRef.current) return;
        onRefreshLogs();
        onShowToast(
          res.success ? 'Balasan uji dikirim via WAHA.' : res.error || 'Gagal mengirim balasan uji',
          res.success ? 'success' : 'error'
        );
      } finally {
        if (simAbortRef.current === controller) {
          simAbortRef.current = null;
          if (isMountedRef.current) setIsRunningSimTest(false);
        }
      }
    }
  };

  const handleApplyWebhookToWaha = async () => {
    const cleanWebhook = webhookUrl.trim();
    if (!/^https?:\/\//i.test(cleanWebhook)) {
      onShowToast('Masukkan URL Webhook http:// atau https:// yang valid.', 'error');
      return;
    }
    setIsApplyingWebhook(true);
    try {
      try {
        localStorage.setItem('catatan_waha_webhook_url_v1', cleanWebhook);
      } catch {}

      await updateWahaSession(config.session, {
        webhooks: [
          {
            url: cleanWebhook,
            events: webhookEvents.length > 0 ? webhookEvents : ['message'],
          },
        ],
      });
      if (!isMountedRef.current) return;
      onShowToast(`Webhook berhasil disimpan ke perangkat "${config.session}".`, 'success');
    } catch (err: any) {
      if (!isMountedRef.current) return;
      onShowToast(err?.message || 'Gagal menerapkan webhook ke perangkat WAHA', 'error');
    } finally {
      if (isMountedRef.current) setIsApplyingWebhook(false);
    }
  };

  const handleClearWebhookEvents = async () => {
    const ok = await clearWahaWebhookEvents();
    if (!isMountedRef.current) return;
    if (ok) {
      setIncomingEvents([]);
      onShowToast('Log event webhook server dibersihkan.', 'info');
    } else {
      onShowToast('Gagal menghapus event webhook di backend server.', 'error');
    }
  };

  const handleRetrySingleLog = async (log: WahaSendLog) => {
    singleRetryAbortRef.current?.abort();
    const controller = new AbortController();
    singleRetryAbortRef.current = controller;

    setRetryingLogId(log.id);
    try {
      const res = await sendWahaMessage(
        {
          session: log.session || config.session,
          target: log.chatId || log.phone,
          recipientName: log.recipientName,
          text: log.message,
          mediaUrl: log.mediaUrl,
          mediaType: resolveRetryMediaType(log.mediaType),
        },
        undefined,
        controller.signal
      );
      if (controller.signal.aborted || !isMountedRef.current) return;
      onRefreshLogs();
      onShowToast(
        res.success
          ? `Pengiriman ulang ke ${log.phone} berhasil.`
          : res.error || `Gagal kirim ulang ke ${log.phone}`,
        res.success ? 'success' : 'error'
      );
    } finally {
      if (singleRetryAbortRef.current === controller) {
        singleRetryAbortRef.current = null;
        if (isMountedRef.current) setRetryingLogId(null);
      }
    }
  };

  const handleBulkRetryFailedLogs = async () => {
    if (failedLogs.length === 0) return;
    bulkRetryAbortRef.current?.abort();
    const controller = new AbortController();
    bulkRetryAbortRef.current = controller;

    setIsBulkRetryingLogs(true);
    let okCount = 0;
    const total = failedLogs.length;
    try {
      for (let i = 0; i < failedLogs.length; i++) {
        if (controller.signal.aborted || !isMountedRef.current) break;
        const log = failedLogs[i];
        const res = await sendWahaMessage(
          {
            session: log.session || config.session,
            target: log.chatId || log.phone,
            recipientName: log.recipientName,
            text: log.message,
            mediaUrl: log.mediaUrl,
            mediaType: resolveRetryMediaType(log.mediaType),
          },
          undefined,
          controller.signal
        );
        if (res.success) okCount++;
        if (controller.signal.aborted || !isMountedRef.current) break;
        onRefreshLogs();
        if (i < failedLogs.length - 1) {
          const slept = await sleepAbortable(1200, controller.signal);
          if (!slept) break;
        }
      }
      if (isMountedRef.current) {
        onShowToast(
          controller.signal.aborted
            ? `Pengiriman ulang dihentikan (${okCount}/${total} berhasil).`
            : `Pengiriman ulang selesai: ${okCount}/${total} pesan terkirim.`,
          okCount > 0 ? 'success' : 'info'
        );
      }
    } finally {
      if (bulkRetryAbortRef.current === controller) {
        bulkRetryAbortRef.current = null;
        if (isMountedRef.current) setIsBulkRetryingLogs(false);
      }
    }
  };

  const handleTestAndSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    connTestAbortRef.current?.abort();
    const controller = new AbortController();
    connTestAbortRef.current = controller;

    const nextCfg = saveWahaConfig({
      baseUrl: formBaseUrl,
      apiKey: formApiKey,
      session: formSession,
      useProxy: formUseProxy,
    });
    setFormBaseUrl(nextCfg.baseUrl);
    setFormApiKey(nextCfg.apiKey);
    setFormSession(nextCfg.session);
    setFormUseProxy(nextCfg.useProxy);

    setIsTestingConn(true);
    setConnTestMsg('');
    setConnTestTone(null);
    try {
      const diag = await diagnoseWahaConnection(nextCfg, controller.signal);
      if (controller.signal.aborted || !isMountedRef.current) return;

      if (diag.state === 'connected') {
        const ver = diag.version;
        const summary = `Terhubung ke WAHA ${ver?.version || ''} (Driver: ${ver?.engine || 'default'}${
          ver?.tier ? ` · Tier: ${ver.tier}` : ''
        } · ${diag.sessions.length} sesi)`;
        setConnTestMsg(summary);
        setConnTestTone('ok');
        await onConfigSaved(nextCfg);
        if (isMountedRef.current) onShowToast(summary, 'success');
      } else if (diag.state === 'auth_required') {
        const errMsg =
          diag.errorMessage ||
          'API Key WAHA tidak valid atau belum diisi (HTTP 401). Periksa X-Api-Key Anda.';
        setConnTestMsg(errMsg);
        setConnTestTone('auth');
        await onConfigSaved(nextCfg);
        if (isMountedRef.current) onShowToast(errMsg, 'error');
      } else {
        const errMsg =
          diag.errorMessage ||
          'Gagal terhubung ke server WAHA. Periksa URL, X-Api-Key, atau pengaturan CORS.';
        setConnTestMsg(errMsg);
        setConnTestTone('err');
        await onConfigSaved(nextCfg);
        if (isMountedRef.current) onShowToast(errMsg, 'error');
      }
    } catch (err: any) {
      if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
      const errMsg =
        err?.message ||
        'Gagal terhubung ke server WAHA. Periksa URL, X-Api-Key, atau pengaturan CORS.';
      const isAuthErr =
        err?.kind === 'auth' ||
        err?.status === 401 ||
        err?.status === 403 ||
        /401|403|X-Api-Key/i.test(errMsg);
      setConnTestMsg(errMsg);
      setConnTestTone(isAuthErr ? 'auth' : 'err');
      await onConfigSaved(nextCfg);
      if (isMountedRef.current) onShowToast(errMsg, 'error');
    } finally {
      if (connTestAbortRef.current === controller) {
        connTestAbortRef.current = null;
        if (isMountedRef.current) setIsTestingConn(false);
      }
    }
  };

  const isOnlineStaticOrExt = isOnlineStaticOrExtensionRuntime();

  /* ================= MODE: AUTOREPLY & WEBHOOK ================= */
  if (mode === 'autoreply') {
    const pollIntervalSec = Math.max(6, Math.min(60, Math.round(arRuntimeConfig.pollIntervalMs / 1000)));
    const cooldownSec = Math.max(10, Math.min(300, Math.round(arRuntimeConfig.cooldownSeconds)));

    return (
      <div className="space-y-4 min-w-0">
        {/* Card 0 (Prominent Top): Live Background Auto-Reply Engine Control Card */}
        <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#262A34]">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Bot className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-sm font-bold text-zinc-100">
                  Mesin Balas Otomatis Live (Background)
                </h3>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border ${
                    arRuntimeConfig.enabled
                      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                      : 'bg-[#181B22] text-zinc-400 border-[#272B35]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      arRuntimeConfig.enabled
                        ? arRuntimeState.autoReplyRunning
                          ? 'bg-emerald-400 animate-ping'
                          : 'bg-emerald-400'
                        : 'bg-zinc-500'
                    }`}
                  />
                  <span>{arRuntimeConfig.enabled ? 'AKTIF BERJALAN' : 'NONAKTIF'}</span>
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Membalas pesan WhatsApp masuk secara otomatis sesuai aturan aktif di bawah (berjalan otomatis di latar belakang, aman anti-duplikat lintas tab).
              </p>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 px-3 py-2 rounded-xl bg-[#16181F] border border-[#272B35] shrink-0">
              <span className="text-xs font-semibold text-zinc-200">
                {arRuntimeConfig.enabled ? 'Auto-Reply ON' : 'Auto-Reply OFF'}
              </span>
              <Switch
                checked={arRuntimeConfig.enabled}
                onCheckedChange={handleToggleMasterAutoReply}
                aria-label="Aktifkan atau matikan Mesin Auto-Reply background"
                className="data-[state=checked]:bg-emerald-600"
              />
            </div>
          </div>

          {/* Live Metrics Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-xl bg-[#16181F] border border-[#272B35]">
              <span className="text-[10px] text-zinc-400 block">Balasan Terkirim</span>
              <p className="text-base font-bold font-mono tabular-nums text-emerald-400">
                {arSentCount}
                {arFailedCount > 0 && (
                  <span className="text-[10px] font-normal text-rose-300 ml-1.5">
                    ({arFailedCount} gagal)
                  </span>
                )}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-[#16181F] border border-[#272B35]">
              <span className="text-[10px] text-zinc-400 block">Aturan Aktif</span>
              <p className="text-base font-bold font-mono tabular-nums text-zinc-100">
                {activeRulesCount}
                <span className="text-[10px] font-normal text-zinc-400"> / {rules.length}</span>
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-[#16181F] border border-[#272B35]">
              <span className="text-[10px] text-zinc-400 block">Mode Aktif</span>
              <p className="text-xs font-semibold text-blue-300 mt-1 truncate">
                {arRuntimeState.lastAutoReplyMode === 'webhook'
                  ? 'Webhook Server'
                  : arRuntimeState.lastAutoReplyMode === 'polling'
                  ? 'Polling WAHA'
                  : arRuntimeConfig.mode === 'polling'
                  ? 'Polling WAHA'
                  : arRuntimeConfig.mode === 'webhook'
                  ? 'Webhook'
                  : 'Otomatis'}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-[#16181F] border border-[#272B35]">
              <span className="text-[10px] text-zinc-400 block">Cek Terakhir</span>
              <p className="text-xs font-mono tabular-nums text-zinc-200 mt-1 truncate">
                {arRuntimeState.lastAutoReplyPollAt
                  ? new Date(arRuntimeState.lastAutoReplyPollAt).toLocaleTimeString('id-ID')
                  : 'Belum dicek'}
              </p>
            </div>
          </div>

          {/* Engine Configuration Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-300 block">
                Mode Deteksi Pesan
              </label>
              <select
                value={arRuntimeConfig.mode}
                onChange={(e) =>
                  handleUpdateAutoReplyRuntime({
                    mode: e.target.value as WahaAutoReplyMode,
                  })
                }
                className="w-full px-2.5 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                <option value="auto">Otomatis (Webhook / Polling WAHA Langsung)</option>
                <option value="polling">Polling WAHA Langsung (Web/Hosting)</option>
                <option value="webhook">Webhook Server (Backend Node.js)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-300 block tabular-nums">
                Interval Cek (6–60 detik)
              </label>
              <input
                type="number"
                min={6}
                max={60}
                value={pollIntervalSec}
                onChange={(e) => {
                  const sec = Math.max(6, Math.min(60, Number(e.target.value) || 12));
                  handleUpdateAutoReplyRuntime({ pollIntervalMs: sec * 1000 });
                }}
                className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-300 block tabular-nums">
                Cooldown per Chat (10–300 detik)
              </label>
              <input
                type="number"
                min={10}
                max={300}
                value={cooldownSec}
                onChange={(e) => {
                  const sec = Math.max(10, Math.min(300, Number(e.target.value) || 30));
                  handleUpdateAutoReplyRuntime({ cooldownSeconds: sec });
                }}
                className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-300">
              <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={arRuntimeConfig.markAsSeen}
                  onChange={(e) => handleUpdateAutoReplyRuntime({ markAsSeen: e.target.checked })}
                  className="accent-emerald-500 w-4 h-4 shrink-0"
                />
                <span>Tandai Dibaca (markAsSeen)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={arRuntimeConfig.simulateTyping}
                  onChange={(e) =>
                    handleUpdateAutoReplyRuntime({ simulateTyping: e.target.checked })
                  }
                  className="accent-emerald-500 w-4 h-4 shrink-0"
                />
                <span>Simulasi Mengetik (simulateTyping)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const mapped = rules.map((r) => ({
                      id: r.id,
                      name: r.title,
                      enabled: r.isActive,
                      keyword: r.matchType === 'fallback' ? '.*' : r.triggerKeyword,
                      matchType: (r.matchType === 'starts_with'
                        ? 'startsWith'
                        : r.matchType === 'fallback'
                        ? 'regex'
                        : r.matchType) as 'exact' | 'contains' | 'startsWith' | 'regex',
                      replyText: r.replyMessage,
                      onlyPrivate: r.scope === 'personal',
                      onlyGroups: r.scope === 'group',
                      markAsSeen: arRuntimeConfig.markAsSeen,
                      simulateTyping: arRuntimeConfig.simulateTyping,
                      cooldownSeconds: Math.round(arRuntimeConfig.cooldownSeconds || 30),
                    }));
                    await saveServerAutoReply({
                      enabled: arRuntimeConfig.enabled,
                      defaultCooldownSeconds: arRuntimeConfig.cooldownSeconds || 30,
                      rules: mapped,
                    });
                    onShowToast(
                      `${mapped.length} aturan Auto-Reply disinkronkan ke Daemon Desktop 24/7!`,
                      'success'
                    );
                  } catch (err: any) {
                    onShowToast(
                      err?.message || 'Daemon Desktop 24/7 belum terhubung (gunakan Aplikasi Desktop / Backend Lokal).',
                      'error'
                    );
                  }
                }}
                className="w-full sm:w-auto px-3 py-2 min-h-[42px] rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                title="Jalankan Auto-Reply 24/7 via Webhook Backend meskipun Chrome ditutup"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>Sinkron ke Daemon 24/7</span>
              </button>
              <button
                type="button"
                disabled={isManualCycleRunning || arRuntimeState.autoReplyRunning}
                onClick={() => void handleRunManualAutoReplyCycle()}
                className="w-full sm:w-auto px-4 py-2 min-h-[42px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
              >
                {isManualCycleRunning || arRuntimeState.autoReplyRunning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Zap className="w-3.5 h-3.5" />
                )}
                <span>
                  {isManualCycleRunning || arRuntimeState.autoReplyRunning
                    ? 'Memeriksa Chat...'
                    : 'Jalankan Cek Sekarang'}
                </span>
              </button>
            </div>
          </div>

          {arRuntimeState.lastAutoReplyError && (
            <div className="p-2.5 rounded-lg bg-rose-950/80 border border-rose-700/60 text-[11px] text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span className="break-words">{arRuntimeState.lastAutoReplyError}</span>
            </div>
          )}

          {/* Riwayat Eksekusi Auto-Reply */}
          <div className="pt-2.5 border-t border-[#262A34] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-zinc-200 flex items-center gap-1.5 tabular-nums">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                <span>Riwayat Eksekusi Auto-Reply ({arExecutionLogs.length})</span>
              </h4>
              {arExecutionLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearWahaAutoReplyLogs();
                    setArExecutionLogs([]);
                    onShowToast('Riwayat eksekusi Auto-Reply dibersihkan.', 'info');
                  }}
                  className="px-2.5 py-1.5 min-h-[32px] rounded-lg bg-rose-950/80 hover:bg-rose-600 border border-rose-700/60 text-[11px] text-rose-300 hover:text-white cursor-pointer transition-colors"
                >
                  Bersihkan Riwayat
                </button>
              )}
            </div>

            {arExecutionLogs.length === 0 ? (
              <p className="text-[11px] text-zinc-500">
                Belum ada balasan otomatis yang dieksekusi. Aktifkan sakelar di atas atau klik &ldquo;Jalankan Cek Sekarang&rdquo;.
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5 slim-scrollbar">
                {arExecutionLogs.slice(0, 30).map((entry) => (
                  <div
                    key={entry.id}
                    className="p-2.5 rounded-xl bg-[#16181F] border border-[#272B35] text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-zinc-100 truncate">
                          {entry.senderName}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-emerald-300 truncate max-w-[160px]">
                          {entry.ruleKeyword}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                          {new Date(entry.timestamp).toLocaleTimeString('id-ID')}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            entry.status === 'sent'
                              ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                              : 'bg-rose-950/80 text-rose-300 border-rose-700/60'
                          }`}
                        >
                          {entry.status === 'sent' ? 'Terkirim' : 'Gagal'}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-zinc-400 break-words">
                      <span className="text-zinc-500">Masuk:</span> {entry.incomingText}
                    </p>
                    <p className="text-[11px] text-zinc-200 break-words">
                      <span className="text-emerald-400">Balas:</span> {entry.replyText}
                    </p>
                    {entry.error && (
                      <p className="text-[10px] text-rose-300 break-words">{entry.error}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Autoreply Rules & Tester */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 space-y-3 p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] min-w-0">
            <h4 className="text-xs font-bold text-zinc-100 flex items-center gap-2 tabular-nums">
              <Reply className="w-4 h-4 text-emerald-400" />
              <span>Aturan Balasan Otomatis ({rules.length})</span>
            </h4>

            <form
              onSubmit={handleAddRule}
              className="p-3 rounded-xl bg-[#16181F] border border-[#272B35] space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newRuleTitle}
                  onChange={(e) => setNewRuleTitle(e.target.value)}
                  placeholder="Nama aturan"
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
                <input
                  type="text"
                  value={newRuleKeyword}
                  onChange={(e) => setNewRuleKeyword(e.target.value)}
                  placeholder="Kata kunci (pisah koma)"
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
                <select
                  value={newRuleMatch}
                  onChange={(e) => setNewRuleMatch(e.target.value as AutoReplyMatchType)}
                  className="w-full px-2.5 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="contains">Pencocokan: Contains</option>
                  <option value="exact">Pencocokan: Exact</option>
                  <option value="starts_with">Pencocokan: Starts With</option>
                  <option value="regex">Pencocokan: Regex</option>
                  <option value="fallback">Pencocokan: Fallback</option>
                </select>
                <select
                  value={newRuleScope}
                  onChange={(e) => setNewRuleScope(e.target.value as AutoReplyScope)}
                  className="w-full px-2.5 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="all">Cakupan: Semua Chat</option>
                  <option value="personal">Cakupan: Personal</option>
                  <option value="group">Cakupan: Grup</option>
                </select>
              </div>
              <textarea
                rows={2}
                value={newRuleReply}
                onChange={(e) => setNewRuleReply(e.target.value)}
                placeholder="Isi balasan (mendukung {Halo|Hai} dan {{nama}})"
                className="w-full p-2.5 rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Simpan Aturan</span>
              </button>
            </form>

            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5 slim-scrollbar">
              {rules.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">
                  Belum ada aturan balas otomatis. Tambahkan aturan pertama Anda di atas.
                </p>
              ) : (
                rules.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-[#16181F] border border-[#272B35] flex flex-col sm:flex-row sm:items-start justify-between gap-2.5"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-zinc-100">{r.title}</span>
                        <span className="px-2 py-0.5 rounded bg-[#181B22] border border-[#272B35] text-[10px] font-mono text-emerald-300 break-all">
                          {r.matchType}: {r.triggerKeyword}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] text-[10px] text-zinc-400">
                          {r.scope}
                        </span>
                        {r.usageCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-950/60 border border-blue-700/60 text-[10px] font-mono tabular-nums text-blue-300">
                            {r.usageCount}x dipakai
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-400 whitespace-pre-wrap line-clamp-2 break-words">
                        {r.replyMessage}
                      </p>
                    </div>
                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={r.isActive}
                        onClick={() =>
                          persistRules(
                            rules.map((x) => (x.id === r.id ? { ...x, isActive: !x.isActive } : x))
                          )
                        }
                        className={`px-3 py-1.5 min-h-[34px] rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                          r.isActive
                            ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                            : 'bg-[#181B22] text-zinc-400 border-[#272B35]'
                        }`}
                      >
                        {r.isActive ? 'Aktif' : 'Nonaktif'}
                      </button>
                      <button
                        type="button"
                        onClick={() => persistRules(rules.filter((x) => x.id !== r.id))}
                        className="p-2 min-h-[34px] min-w-[34px] rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-950/80 flex items-center justify-center cursor-pointer transition-colors"
                        title="Hapus aturan"
                        aria-label={`Hapus aturan ${r.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right: Rule Tester */}
          <div className="lg:col-span-5 space-y-3 p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] min-w-0">
            <h4 className="text-xs font-bold text-zinc-100 flex items-center gap-2">
              <Play className="w-3.5 h-3.5 text-amber-400" />
              <span>Uji Coba Aturan Balasan</span>
            </h4>
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400 block">Nomor Pengirim Uji</label>
              <input
                type="text"
                value={simPhone}
                onChange={(e) => setSimPhone(e.target.value)}
                placeholder="6281234567890"
                className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 font-mono focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400 block">Contoh Pesan Masuk</label>
              <textarea
                rows={3}
                value={simInput}
                onChange={(e) => setSimInput(e.target.value)}
                placeholder="Ketik pesan masuk untuk menguji aturan..."
                className="w-full p-2.5 rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer min-h-[34px]">
              <input
                type="checkbox"
                checked={sendRealTest}
                onChange={(e) => setSendRealTest(e.target.checked)}
                className="accent-emerald-500 w-4 h-4 shrink-0"
              />
              <span>Kirim balasan uji langsung ke nomor di atas via WAHA</span>
            </label>
            <button
              type="button"
              disabled={isRunningSimTest}
              onClick={() => void handleRunSimulator()}
              className="w-full py-2.5 min-h-[42px] rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              {isRunningSimTest && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isRunningSimTest ? 'Mengirim Balasan Uji...' : 'Uji Kecocokan Aturan'}</span>
            </button>
            <pre className="p-3 rounded-lg bg-[#181B22] border border-[#272B35] text-[11px] text-emerald-300 whitespace-pre-wrap break-words min-h-[92px] font-mono">
              {simOutput || '// Hasil uji balasan tampil di sini'}
            </pre>
          </div>
        </div>

        {/* Card: Pengaturan Webhook */}
        <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-zinc-100 flex flex-wrap items-center gap-2">
                <Webhook className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Pengaturan Webhook</span>
                <span className="px-2 py-0.5 rounded bg-[#181B22] border border-[#272B35] font-mono text-[10px] text-zinc-300">
                  {config.session}
                </span>
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5 break-words">
                WAHA mengirim event pesan masuk real-time ke URL webhook melalui{' '}
                <code className="font-mono text-zinc-300">PUT /api/sessions/{config.session}</code>.
              </p>
            </div>
            {!isOnlineStaticOrExt && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const origin =
                      getApiBaseUrl() ||
                      (typeof window !== 'undefined'
                        ? window.location.origin
                        : 'http://localhost:3030');
                    setWebhookUrl(`${origin}/api/waha/webhook`);
                  }}
                  className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] text-zinc-200 cursor-pointer transition-colors"
                >
                  Endpoint Server (/api/waha/webhook)
                </button>
                <button
                  type="button"
                  onClick={() => setWebhookUrl('http://host.docker.internal:3030/api/waha/webhook')}
                  className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] text-blue-300 font-mono cursor-pointer transition-colors"
                  title="Gunakan preset ini jika WAHA berjalan di container dan server pendamping di port 3030"
                >
                  host.docker.internal:3030
                </button>
              </div>
            )}
          </div>

          {activeSessionStatus && activeSessionStatus !== 'WORKING' && (
            <div className="px-3 py-2 rounded-lg bg-amber-950/60 border border-amber-700/60 text-[11px] text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>
                Perangkat <code className="font-mono">{config.session}</code> berstatus{' '}
                <code className="font-mono">{activeSessionStatus}</code>. Pengaturan tetap dapat disimpan, namun event baru terkirim setelah perangkat terhubung.
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://domain-anda.com/api/waha/webhook"
              className="flex-1 min-w-0 px-3 py-2 min-h-[42px] h-auto rounded-lg bg-[#181B22] border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 font-mono focus-visible:border-emerald-500"
            />
            <Button
              type="button"
              disabled={isApplyingWebhook}
              onClick={() => void handleApplyWebhookToWaha()}
              className="w-full sm:w-auto px-4 py-2 min-h-[42px] h-auto rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              {isApplyingWebhook ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Simpan Webhook</span>
            </Button>
          </div>

          <div className="flex flex-wrap gap-3 sm:gap-4 text-[11px] text-zinc-300">
            {['message', 'message.any', 'session.status', 'message.ack'].map((ev) => (
              <label key={ev} className="flex items-center gap-1.5 cursor-pointer font-mono min-h-[32px]">
                <input
                  type="checkbox"
                  checked={webhookEvents.includes(ev)}
                  onChange={(e) =>
                    setWebhookEvents((prev) =>
                      e.target.checked ? [...prev, ev] : prev.filter((x) => x !== ev)
                    )
                  }
                  className="accent-emerald-500 w-4 h-4"
                />
                <span>{ev}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Card: Log Event Webhook Masuk */}
        <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-zinc-100 flex items-center gap-2 tabular-nums">
              <Radio className="w-4 h-4 text-blue-400" />
              <span>Log Event Webhook Masuk ({incomingEvents.length})</span>
              {autoPollEvents && (
                <span
                  className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                  title="Auto-refresh aktif"
                />
              )}
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              {webhookEventsSupported && (
                <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer min-h-[34px]">
                  <input
                    type="checkbox"
                    checked={autoPollEvents}
                    onChange={(e) => setAutoPollEvents(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4"
                  />
                  <span>Auto-refresh (5 dtk)</span>
                </label>
              )}
              <button
                type="button"
                disabled={isLoadingWebhookEvents}
                onClick={() => void loadIncomingWebhookEvents()}
                className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] text-zinc-200 flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw
                  className={`w-3 h-3 ${isLoadingWebhookEvents ? 'animate-spin' : ''}`}
                />
                <span>Segarkan</span>
              </button>
              {incomingEvents.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearWebhookEvents()}
                  className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-rose-950/80 hover:bg-rose-600 border border-rose-700/60 text-[11px] text-rose-300 hover:text-white cursor-pointer transition-colors"
                >
                  Kosongkan
                </button>
              )}
            </div>
          </div>

          {!webhookEventsSupported ? (
            <p className="text-[11px] text-amber-300 bg-amber-950/60 border border-amber-700/60 rounded-lg p-2.5 leading-relaxed">
              {webhookEventsHint ||
                'Pemantau webhook bawaan memerlukan backend Node.js aktif. Pada hosting cloud statis, gunakan Mode "Polling WAHA Langsung" di kartu Mesin Balas Otomatis di atas agar Auto-Reply tetap berjalan 100% live.'}
            </p>
          ) : incomingEvents.length === 0 ? (
            <p className="text-xs text-zinc-500">
              Belum ada event webhook diterima di endpoint{' '}
              <code className="font-mono">/api/waha/webhook</code>.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5 slim-scrollbar">
              {incomingEvents.map((ev) => {
                const isExpanded = expandedEventId === ev.id;
                const eventName = ev.payload?.event || 'webhook';
                const sessionId = ev.payload?.session || '-';
                const previewText =
                  ev.payload?.payload?.body ||
                  ev.payload?.payload?.status ||
                  ev.payload?.payload?.from ||
                  '';
                return (
                  <div
                    key={ev.id}
                    className="rounded-lg bg-[#16181F] border border-[#272B35] text-xs overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedEventId(isExpanded ? null : ev.id)}
                      className="w-full px-3 py-2.5 min-h-[40px] flex items-center justify-between gap-2 text-left hover:bg-[#1E222B] cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 font-mono text-[10px] shrink-0">
                          {eventName}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                          [{sessionId}]
                        </span>
                        <span className="text-[11px] text-zinc-200 truncate">
                          {String(previewText || JSON.stringify(ev.payload).slice(0, 60))}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[10px] text-zinc-400 font-mono tabular-nums">
                        <span>{new Date(ev.receivedAt).toLocaleTimeString('id-ID')}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </div>
                    </button>
                    {isExpanded && (
                      <pre className="p-3 border-t border-[#262A34] bg-[#181B22] text-[10px] font-mono text-emerald-300 overflow-x-auto max-h-44 slim-scrollbar">
                        {JSON.stringify(ev.payload, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ================= MODE: RIWAYAT LOGS ================= */
  if (mode === 'logs') {
    const failedTotal = failedLogs.length;

    return (
      <div className="space-y-3 min-w-0">
        {/* Top Toolbar (Mobile-First Stacked) */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-400 shrink-0" />
              <h3 className="text-sm font-bold text-zinc-100 tabular-nums">
                Riwayat Pengiriman ({sendLogs.length})
              </h3>
            </div>

            <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 bg-[#181B22] border border-[#272B35] rounded-lg p-1 text-[11px] tabular-nums">
              {(
                [
                  { id: 'all', label: `Semua (${sendLogs.length})` },
                  { id: 'sent', label: `Terkirim (${sentTotal})` },
                  { id: 'failed', label: `Gagal (${failedTotal})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLogStatusFilter(tab.id)}
                  className={`px-1.5 sm:px-2.5 py-1.5 min-h-[34px] rounded-md cursor-pointer transition-colors truncate ${
                    logStatusFilter === tab.id
                      ? 'bg-[#252934] text-zinc-100 font-semibold border border-[#272B35]'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="relative flex-1 min-w-0 sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Cari nomor, pesan, atau error..."
                className="w-full pl-9 pr-8 py-2 min-h-[40px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
              />
              {logSearch && (
                <button
                  type="button"
                  onClick={() => setLogSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                  aria-label="Hapus pencarian log"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {failedTotal > 0 && !isBulkRetryingLogs && (
                <button
                  type="button"
                  onClick={() => void handleBulkRetryFailedLogs()}
                  className="flex-1 sm:flex-none px-3 py-2 min-h-[38px] rounded-lg bg-rose-950/80 hover:bg-rose-600 border border-rose-700/60 text-rose-300 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors tabular-nums"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Ulangi Gagal ({failedTotal})</span>
                </button>
              )}
              {isBulkRetryingLogs && (
                <button
                  type="button"
                  onClick={() => bulkRetryAbortRef.current?.abort()}
                  className="flex-1 sm:flex-none px-3 py-2 min-h-[38px] rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Hentikan Ulangi</span>
                </button>
              )}

              {sendLogs.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => exportLogsToCsv(filteredLogs)}
                    className="px-2.5 py-2 min-h-[38px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                    title="Ekspor riwayat sesuai filter ke CSV"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportLogsToJson(filteredLogs)}
                    className="px-2.5 py-2 min-h-[38px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                    title="Ekspor riwayat sesuai filter ke JSON"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-400" />
                    <span>JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const summary = sendLogs
                        .slice(0, 30)
                        .map(
                          (l) =>
                            `[${new Date(l.timestamp).toLocaleString(
                              'id-ID'
                            )}] ${l.status.toUpperCase()} -> ${l.phone}: ${l.message.slice(0, 70)}`
                        )
                        .join('\n');
                      onSaveAsNote('Laporan Riwayat WAHA', summary, 'umum');
                    }}
                    className="px-2.5 py-2 min-h-[38px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5 text-amber-400" />
                    <span>Catatan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearWahaSendLogs();
                      onRefreshLogs();
                      onShowToast('Riwayat pengiriman dibersihkan.', 'info');
                    }}
                    className="px-2.5 py-2 min-h-[38px] rounded-lg bg-rose-950/80 hover:bg-rose-600 border border-rose-700/60 text-rose-300 hover:text-white text-xs cursor-pointer transition-colors"
                  >
                    Hapus Log
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Logs Container: Mobile Cards (< sm) + Desktop Table (>= sm) */}
        <div className="border border-[#262A34] rounded-xl overflow-hidden bg-[#13151B] max-h-[500px] overflow-y-auto slim-scrollbar">
          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500 space-y-1.5">
              <History className="w-7 h-7 text-zinc-500 mx-auto" />
              <p className="text-zinc-300 font-medium">
                {sendLogs.length === 0
                  ? 'Belum ada riwayat pengiriman pesan.'
                  : 'Tidak ada log yang cocok dengan filter pencarian.'}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Cards (< sm) */}
              <div className="sm:hidden divide-y divide-[#262A34]">
                {visibleLogs.map((l) => (
                  <div key={l.id} className="p-3.5 space-y-2 bg-[#13151B]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-100 truncate">
                          {l.recipientName || l.phone}
                        </p>
                        {l.recipientName && (
                          <p className="text-[11px] font-mono tabular-nums text-zinc-400 truncate">
                            {l.phone}
                          </p>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                          l.status === 'sent'
                            ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                            : 'bg-rose-950/80 text-rose-300 border-rose-700/60'
                        }`}
                      >
                        {l.status === 'sent' ? 'Terkirim' : 'Gagal'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400 font-mono tabular-nums">
                      <span>{new Date(l.timestamp).toLocaleString('id-ID')}</span>
                      <span>·</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] text-zinc-300">
                        {l.session}
                      </span>
                      {l.mediaType && l.mediaType !== 'text' && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-950/60 border border-blue-700/60 text-blue-300">
                          {l.mediaType}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-zinc-200 whitespace-pre-wrap break-words line-clamp-3">
                      {l.message}
                    </p>

                    {(l.mediaFilename || l.mediaUrl) && (
                      <p className="text-[10px] font-mono text-blue-300 break-all bg-[#16181F] border border-[#272B35] rounded-lg px-2 py-1">
                        {l.mediaFilename || l.mediaUrl}
                      </p>
                    )}

                    {l.error && (
                      <p className="text-[11px] text-rose-300 bg-rose-950/80 border border-rose-700/60 rounded-lg px-2.5 py-1.5 break-words">
                        {l.error}
                      </p>
                    )}

                    {l.status === 'failed' && (
                      <button
                        type="button"
                        disabled={retryingLogId === l.id || isBulkRetryingLogs}
                        onClick={() => void handleRetrySingleLog(l)}
                        className="w-full py-2 min-h-[38px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] disabled:opacity-50 text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        {retryingLogId === l.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                        )}
                        <span>Kirim Ulang Pesan Ini</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Table (>= sm) */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#16181F] text-[11px] text-zinc-400 sticky top-0 border-b border-[#262A34]">
                    <tr>
                      <th className="p-3 font-semibold">Waktu</th>
                      <th className="p-3 font-semibold">Session</th>
                      <th className="p-3 font-semibold">Tujuan</th>
                      <th className="p-3 font-semibold">Pesan &amp; Lampiran</th>
                      <th className="p-3 font-semibold">Status</th>
                      <th className="p-3 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262A34]">
                    {visibleLogs.map((l) => (
                      <tr key={l.id} className="hover:bg-[#1E222B] align-top transition-colors">
                        <td className="p-3 text-[11px] text-zinc-400 font-mono tabular-nums whitespace-nowrap">
                          {new Date(l.timestamp).toLocaleString('id-ID')}
                        </td>
                        <td className="p-3 font-mono text-[11px] text-zinc-300">{l.session}</td>
                        <td className="p-3 font-mono tabular-nums text-[11px] text-zinc-200">
                          {l.recipientName ? `${l.recipientName} (${l.phone})` : l.phone}
                        </td>
                        <td className="p-3 text-zinc-200 max-w-[280px]">
                          <p className="line-clamp-2 break-words">{l.message}</p>
                          {(l.mediaFilename || l.mediaUrl || (l.mediaType && l.mediaType !== 'text')) && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] text-[10px] font-mono text-blue-300">
                              [{l.mediaType || 'media'}] {l.mediaFilename || l.mediaUrl || ''}
                            </span>
                          )}
                          {l.error && (
                            <p className="mt-1 text-[10px] text-rose-300 break-words">{l.error}</p>
                          )}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <span
                            title={l.error || l.responseId || undefined}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              l.status === 'sent'
                                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                                : 'bg-rose-950/80 text-rose-300 border-rose-700/60'
                            }`}
                          >
                            {l.status === 'sent' ? 'Terkirim' : 'Gagal'}
                          </span>
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          {l.status === 'failed' && (
                            <button
                              type="button"
                              disabled={retryingLogId === l.id || isBulkRetryingLogs}
                              onClick={() => void handleRetrySingleLog(l)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] disabled:opacity-50 text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
                              title="Kirim ulang pesan gagal ini"
                            >
                              {retryingLogId === l.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3 h-3 text-amber-400" />
                              )}
                              <span>Ulangi</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {filteredLogs.length > visibleLogs.length && (
            <div className="px-3 py-2.5 bg-[#16181F] border-t border-[#262A34] flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span className="tabular-nums">
                Menampilkan {visibleLogs.length} dari {filteredLogs.length} log
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLogsVisibleLimit((n) => n + LOGS_PAGE_SIZE)}
                  className="px-2.5 py-1.5 rounded bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 cursor-pointer"
                >
                  +{LOGS_PAGE_SIZE} lagi
                </button>
                <button
                  type="button"
                  onClick={() => setLogsVisibleLimit(filteredLogs.length)}
                  className="px-2.5 py-1.5 rounded bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 cursor-pointer"
                >
                  Semua
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ================= MODE: API & SERVER SETTINGS ================= */
  const defaultPresetUrl = LOCAL_DESKTOP_WAHA_URL || CLOUD_RUN_WAHA_URL || 'http://127.0.0.1:3000';
  const cleanUrl = (formBaseUrl || defaultPresetUrl).trim().replace(/\/+$/, '');
  const isAuthNeeded = connectionState === 'auth_required';
  const isLocalPreset = formBaseUrl.trim() === LOCAL_DESKTOP_WAHA_URL;
  const isCloudRunPreset = Boolean(CLOUD_RUN_WAHA_URL) && formBaseUrl.trim() === CLOUD_RUN_WAHA_URL;
  const isCustomPreset = !isLocalPreset && !isCloudRunPreset;

  return (
    <div className="space-y-4 min-w-0">
      {/* Contextual Connection Status Banner */}
      {isAuthNeeded && (
        <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-700/60 flex items-start gap-2.5 text-xs text-amber-200">
          <KeyRound className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <p className="font-semibold">Autentikasi X-Api-Key Diperlukan (HTTP 401)</p>
            <p className="text-[11px] text-amber-300">
              Server WAHA aktif namun menolak permintaan tanpa API Key. Isi kolom WAHA API Key di bawah lalu klik Simpan &amp; Uji Koneksi (pengaturan API Key tersimpan per domain browser).
            </p>
          </div>
        </div>
      )}

      {connectionState === 'offline' && (
        <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-700/60 flex items-start gap-2.5 text-xs text-rose-200">
          <WifiOff className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <p className="font-semibold">Server WAHA Tidak Terjangkau</p>
            <p className="text-[11px] text-rose-300 break-words">
              {connectionError ||
                'Pastikan Desktop App GoWa Studio (WAHA GOWS lokal) atau server WAHA mandiri Anda aktif dan CORS diizinkan.'}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Server Connection Form */}
        <form
          onSubmit={(e) => void handleTestAndSaveSettings(e)}
          className="lg:col-span-6 space-y-3.5 p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] min-w-0"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#262A34]">
            <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
              <Settings className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Koneksi Server WAHA</span>
            </h3>
            {connectionState === 'connected' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 text-[10px] font-semibold shrink-0">
                <CheckCircle2 className="w-3 h-3" />
                <span>Terhubung</span>
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-300 block">WAHA Base URL</label>
            <input
              ref={baseUrlInputRef}
              type="url"
              value={formBaseUrl}
              onChange={(e) => setFormBaseUrl(e.target.value)}
              placeholder={`${LOCAL_DESKTOP_WAHA_URL} atau https://waha-anda.domain.com`}
              className="w-full px-3 py-2 min-h-[42px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 font-mono focus:outline-none focus:border-emerald-500"
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    setFormBaseUrl(LOCAL_DESKTOP_WAHA_URL);
                    setFormUseProxy(false);
                    try {
                      const cfgRes = await getDesktopEngineConfigApi();
                      if (!isMountedRef.current) return;
                      if (cfgRes?.ok) {
                        const localUrl = cfgRes.wahaUrl || LOCAL_DESKTOP_WAHA_URL;
                        setFormBaseUrl(localUrl);
                        if (cfgRes.config?.apiKey) {
                          setFormApiKey(cfgRes.config.apiKey);
                          onShowToast('URL & API Key WAHA GOWS lokal berhasil disinkronkan.', 'success');
                        }
                      }
                    } catch {
                      // Desktop backend offline; keep default local URL without clearing manual key
                    }
                  })();
                }}
                className={`px-3 py-1.5 min-h-[34px] rounded-lg border text-[11px] cursor-pointer transition-colors ${
                  isLocalPreset
                    ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300 font-semibold'
                    : 'bg-[#1E222B] hover:bg-zinc-800 border-[#272B35] text-zinc-300'
                }`}
              >
                Server Lokal WAHA GOWS
              </button>
              {CLOUD_RUN_WAHA_URL && (
                <button
                  type="button"
                  onClick={() => {
                    setFormBaseUrl(CLOUD_RUN_WAHA_URL);
                    setFormUseProxy(false);
                  }}
                  className={`px-3 py-1.5 min-h-[34px] rounded-lg border text-[11px] cursor-pointer transition-colors ${
                    isCloudRunPreset
                      ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300 font-semibold'
                      : 'bg-[#1E222B] hover:bg-zinc-800 border-[#272B35] text-zinc-300'
                  }`}
                >
                  Server Cloud WAHA
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (formBaseUrl.trim() === LOCAL_DESKTOP_WAHA_URL || (CLOUD_RUN_WAHA_URL && formBaseUrl.trim() === CLOUD_RUN_WAHA_URL)) {
                    setFormBaseUrl('');
                  }
                  baseUrlInputRef.current?.focus();
                }}
                className={`px-3 py-1.5 min-h-[34px] rounded-lg border text-[11px] cursor-pointer transition-colors ${
                  isCustomPreset
                    ? 'bg-[#252934] border-emerald-700/60 text-zinc-100 font-semibold'
                    : 'bg-[#1E222B] hover:bg-zinc-800 border-[#272B35] text-zinc-300'
                }`}
              >
                Server Custom / Mandiri
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-300 block">
              WAHA API Key (Header <code className="font-mono text-emerald-300">X-Api-Key</code>)
            </label>
            <div className="relative flex items-center">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={formApiKey}
                onChange={(e) => setFormApiKey(e.target.value)}
                placeholder="Kosongkan jika server tanpa X-Api-Key"
                className={`w-full pl-3 pr-16 py-2 min-h-[42px] rounded-lg bg-[#181B22] border text-xs text-zinc-100 placeholder:text-zinc-500 font-mono focus:outline-none ${
                  isAuthNeeded
                    ? 'border-amber-500 focus:border-amber-400'
                    : 'border-[#272B35] focus:border-emerald-500'
                }`}
              />
              <div className="absolute right-2 flex items-center gap-1">
                {formApiKey && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(formApiKey);
                        setCopiedApiKey(true);
                        if (copyApiKeyTimerRef.current !== null) {
                          window.clearTimeout(copyApiKeyTimerRef.current);
                        }
                        copyApiKeyTimerRef.current = window.setTimeout(() => {
                          if (isMountedRef.current) setCopiedApiKey(false);
                          copyApiKeyTimerRef.current = null;
                        }, 1600);
                      } catch {}
                    }}
                    className="p-1.5 rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
                    title="Salin API Key"
                    aria-label="Salin API Key"
                  >
                    {copiedApiKey ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="p-1.5 rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
                  title={showApiKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
                  aria-label={showApiKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
                >
                  {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-300 block">
              Nama Session Default
            </label>
            <input
              type="text"
              value={formSession}
              onChange={(e) => setFormSession(e.target.value)}
              placeholder="default"
              className="w-full px-3 py-2 min-h-[42px] rounded-lg bg-[#181B22] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 font-mono focus:outline-none focus:border-emerald-500"
            />
          </div>

          {(!isOnlineStaticOrExt || formUseProxy) && (
            <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer p-3 rounded-xl bg-[#16181F] border border-[#272B35]">
              <input
                type="checkbox"
                checked={formUseProxy}
                onChange={(e) => setFormUseProxy(e.target.checked)}
                className="accent-emerald-500 w-4 h-4 mt-0.5 shrink-0"
              />
              <div>
                <span className="font-semibold block text-zinc-100">
                  Gunakan Proxy Server (/api/waha-proxy)
                </span>
                <span className="text-[11px] text-zinc-400">
                  Aktifkan hanya jika menjalankan backend Node.js pendamping saat server WAHA membatasi CORS browser.
                </span>
              </div>
            </label>
          )}

          {connTestMsg && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                connTestTone === 'ok'
                  ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                  : connTestTone === 'auth'
                  ? 'bg-amber-950/60 border-amber-700/60 text-amber-300'
                  : 'bg-rose-950/80 border-rose-700/60 text-rose-300'
              }`}
            >
              {connTestTone === 'ok' ? (
                <Wifi className="w-4 h-4 shrink-0 mt-0.5" />
              ) : connTestTone === 'auth' ? (
                <KeyRound className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed break-words">{connTestMsg}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="submit"
              disabled={isTestingConn}
              className="w-full sm:flex-1 py-2.5 px-4 min-h-[44px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              {isTestingConn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>Simpan &amp; Uji Koneksi</span>
            </button>
            <div className="grid grid-cols-2 sm:flex gap-2">
              <a
                href={`${cleanUrl}/dashboard`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2.5 min-h-[44px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>Dashboard</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href={`${cleanUrl}/swagger`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2.5 min-h-[44px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>Swagger</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </form>

        {/* Right: Code Snippets & Cloud/Custom Server Guide */}
        <div className="lg:col-span-6 space-y-3.5 p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#262A34]">
            <h4 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Cuplikan Kode REST API</span>
            </h4>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(apiSnippet);
                  setCopiedSnippet(true);
                  if (copySnippetTimerRef.current !== null) {
                    window.clearTimeout(copySnippetTimerRef.current);
                  }
                  copySnippetTimerRef.current = window.setTimeout(() => {
                    if (isMountedRef.current) setCopiedSnippet(false);
                    copySnippetTimerRef.current = null;
                  }, 1800);
                } catch {}
              }}
              className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[11px] font-medium text-zinc-200 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {copiedSnippet ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedSnippet ? 'Tersalin' : 'Salin Kode'}</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 bg-[#181B22] border border-[#272B35] rounded-lg p-1 text-[11px]">
              {(
                [
                  { id: 'curl', label: 'cURL' },
                  { id: 'fetch', label: 'JS Fetch' },
                  { id: 'php', label: 'PHP' },
                ] as const
              ).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setSnippetLang(l.id)}
                  className={`px-2.5 py-1.5 min-h-[32px] rounded-md font-mono cursor-pointer transition-colors ${
                    snippetLang === l.id
                      ? 'bg-[#252934] text-zinc-100 font-semibold border border-[#272B35]'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <select
              value={snippetEndpoint}
              onChange={(e) => setSnippetEndpoint(e.target.value as SnippetEndpoint)}
              className="w-full sm:w-auto px-2.5 py-2 min-h-[38px] rounded-lg bg-[#181B22] border border-[#272B35] text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
            >
              <option value="sendText">POST /api/sendText</option>
              <option value="sendEvent">POST /api/{'{session}'}/events (GOWS)</option>
              <option value="sendList">POST /api/sendList</option>
              <option value="sendStatusText">POST /api/{'{session}'}/status/text</option>
              <option value="createChannel">POST /api/{'{session}'}/channels</option>
              <option value="rejectCall">POST /api/{'{session}'}/calls/reject</option>
              <option value="sendImage">POST /api/sendImage</option>
              <option value="sendFile">POST /api/sendFile</option>
              <option value="sendPoll">POST /api/sendPoll</option>
              <option value="sendLocation">POST /api/sendLocation</option>
              <option value="sendSeen">POST /api/sendSeen</option>
              <option value="reaction">PUT /api/reaction</option>
              <option value="check-exists">GET /api/contacts/check-exists</option>
              <option value="sessions">GET /api/sessions</option>
            </select>
          </div>

          <pre className="p-3 rounded-xl bg-[#181B22] border border-[#272B35] text-[11px] font-mono text-emerald-300 overflow-x-auto leading-relaxed max-h-60 slim-scrollbar">
            {apiSnippet}
          </pre>

          <div className="p-3 rounded-xl bg-[#16181F] border border-[#272B35] space-y-2 text-[11px] text-zinc-300">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-zinc-100">Integrasi Server WAHA GOWS (Lokal &amp; Mandiri)</p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(CLOUD_RUN_WAHA_URL || LOCAL_DESKTOP_WAHA_URL);
                    setCopiedCloudUrl(true);
                    if (copyCloudUrlTimerRef.current !== null) {
                      window.clearTimeout(copyCloudUrlTimerRef.current);
                    }
                    copyCloudUrlTimerRef.current = window.setTimeout(() => {
                      if (isMountedRef.current) setCopiedCloudUrl(false);
                      copyCloudUrlTimerRef.current = null;
                    }, 1600);
                  } catch {}
                }}
                className="px-2.5 py-1 min-h-[30px] rounded bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-[10px] text-zinc-200 flex items-center gap-1 cursor-pointer"
              >
                {copiedCloudUrl ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedCloudUrl ? 'Tersalin' : 'Salin URL'}</span>
              </button>
            </div>
            <pre className="p-2.5 rounded-lg bg-[#181B22] border border-[#272B35] text-blue-300 font-mono overflow-x-auto slim-scrollbar">
              {CLOUD_RUN_WAHA_URL || LOCAL_DESKTOP_WAHA_URL}
            </pre>
            <p className="text-zinc-400 leading-relaxed">
              Aplikasi Desktop GoWa Studio menjalankan engine native <strong className="text-zinc-200">WAHA GOWS</strong> di{' '}
              <code className="font-mono text-emerald-300">{LOCAL_DESKTOP_WAHA_URL}</code> secara otomatis. Untuk menghubungkan server WAHA mandiri via HTTPS/Docker, pilih{' '}
              <strong className="text-zinc-200">Server Custom / Mandiri</strong> lalu pastikan variabel{' '}
              <code className="font-mono text-emerald-300">WHATSAPP_CORS=true</code> aktif di server Anda.
            </p>
            <p className="text-zinc-400 leading-relaxed break-words">
              Endpoint aktif: <code className="font-mono">/api/sendText</code>,{' '}
              <code className="font-mono">/api/sendImage</code>,{' '}
              <code className="font-mono">/api/sendFile</code>,{' '}
              <code className="font-mono">/api/sendVideo</code>,{' '}
              <code className="font-mono">/api/sendVoice</code>,{' '}
              <code className="font-mono">/api/sendLocation</code>,{' '}
              <code className="font-mono">/api/sendPoll</code>,{' '}
              <code className="font-mono">/api/sendContactVcard</code>,{' '}
              <code className="font-mono">/api/sendSeen</code>,{' '}
              <code className="font-mono">/api/reaction</code>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
});
