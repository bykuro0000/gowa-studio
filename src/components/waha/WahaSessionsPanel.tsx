import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Smartphone,
  QrCode,
  KeyRound,
  Plus,
  Play,
  Square,
  RotateCw,
  LogOut,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Wifi,
  WifiOff,
  Loader2,
  Copy,
  Check,
  X,
  Send,
  Settings,
  Camera,
  Radio,
  Cpu,
  Clock,
  UserCog,
} from 'lucide-react';
import {
  WahaApiError,
  WahaConnectionState,
  WahaProfileInfo,
  WahaSession,
  WahaSessionMe,
  WahaQrResult,
  WahaScreenshotResult,
  createWahaSession,
  deleteWahaMyProfilePicture,
  startWahaSession,
  stopWahaSession,
  restartWahaSession,
  logoutWahaSession,
  deleteWahaSession,
  getWahaMyProfile,
  getWahaQrCode,
  getWahaSession,
  getWahaSessionMe,
  getWahaSessionScreenshot,
  requestWahaPairingCode,
  setWahaMyProfileName,
  setWahaMyProfilePicture,
  setWahaMyProfileStatus,
  setWahaPresence,
  isWahaAbortError,
  sleepAbortable,
} from '../../utils/wahaClient';
import { extractPhoneFromChatId } from '../../utils/apiConfig';
import { formatWahaUptime, useModalEscape } from './WahaPanelShared';

export interface WahaSessionsPanelProps {
  sessions: WahaSession[];
  activeSession: string;
  isLoading: boolean;
  serverOnline: boolean;
  connectionState?: WahaConnectionState;
  connectionError?: string | null;
  serverVersion?: string;
  serverTier?: string;
  serverEngine?: string;
  serverUptimeMs?: number;
  onRefreshSessions: () => Promise<void>;
  onSelectSession: (name: string) => void;
  onNavigateTab: (tab: 'send' | 'broadcast' | 'settings') => void;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

const STATUS_BADGE_MAP: Record<
  string,
  { label: string; badgeClass: string; dotClass: string }
> = {
  WORKING: {
    label: 'Terhubung',
    badgeClass: 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60',
    dotClass: 'bg-emerald-400',
  },
  SCAN_QR_CODE: {
    label: 'Menunggu Scan QR',
    badgeClass: 'bg-amber-950/60 text-amber-300 border-amber-700/60',
    dotClass: 'bg-amber-400 animate-pulse',
  },
  STARTING: {
    label: 'Menghubungkan...',
    badgeClass: 'bg-blue-950/60 text-blue-300 border-blue-700/60',
    dotClass: 'bg-blue-400 animate-pulse',
  },
  STOPPED: {
    label: 'Berhenti',
    badgeClass: 'bg-[#1E222B] text-zinc-300 border-[#272B35]',
    dotClass: 'bg-zinc-500',
  },
  FAILED: {
    label: 'Gagal',
    badgeClass: 'bg-rose-950/80 text-rose-300 border-rose-700/60',
    dotClass: 'bg-rose-400',
  },
};

export const WahaSessionsPanel = React.memo<WahaSessionsPanelProps>(({
  sessions,
  activeSession,
  isLoading,
  serverOnline,
  connectionState,
  connectionError,
  serverVersion,
  serverTier,
  serverEngine,
  serverUptimeMs,
  onRefreshSessions,
  onSelectSession,
  onNavigateTab,
  onShowToast,
}) => {
  // === ALL HOOKS UNCONDITIONAL AT TOP ===
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newSessionName, setNewSessionName] = useState('default');
  const [autoStartOnCreate, setAutoStartOnCreate] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [busySession, setBusySession] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    session: string;
    action: 'stop' | 'restart' | 'logout' | 'delete';
  } | null>(null);
  const [confirmQrRestart, setConfirmQrRestart] = useState(false);

  // Presence & Read-Only Account Identity (/api/{session}/me)
  const [presenceBySession, setPresenceBySession] = useState<Record<string, 'online' | 'offline'>>({});
  const [presenceBusySession, setPresenceBusySession] = useState<string | null>(null);
  const [meBySession, setMeBySession] = useState<Record<string, WahaSessionMe | null>>({});

  // Auth Modal (QR Code + 8-Digit Pairing Code)
  const [authModalSession, setAuthModalSession] = useState<string | null>(null);
  const [authTab, setAuthTab] = useState<'qr' | 'pairing'>('qr');
  const [qrState, setQrState] = useState<WahaQrResult>({ format: 'unavailable' });
  const [renderedRawQrUrl, setRenderedRawQrUrl] = useState<string>('');
  const [qrLoading, setQrLoading] = useState(false);
  const [qrActionBusy, setQrActionBusy] = useState(false);
  const [qrAutoRetrying, setQrAutoRetrying] = useState(false);
  const [pairingPhone, setPairingPhone] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [pairingLoading, setPairingLoading] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Troubleshooting Screenshot Modal
  const [screenshotModalSession, setScreenshotModalSession] = useState<string | null>(null);
  const [screenshotResult, setScreenshotResult] = useState<WahaScreenshotResult>({
    format: 'unavailable',
  });
  const [screenshotLoading, setScreenshotLoading] = useState(false);

  // GOWS Profile Self-Manager Modal
  const [profileModalSession, setProfileModalSession] = useState<string | null>(null);
  const [profileInfo, setProfileInfo] = useState<WahaProfileInfo | null>(null);
  const [profileName, setProfileName] = useState('');
  const [profileStatusText, setProfileStatusText] = useState('');
  const [profilePicUrl, setProfilePicUrl] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);

  // GOWS Optional Create-Session Config (Proxy + Ignore flags)
  const [newProxyServer, setNewProxyServer] = useState('');
  const [newIgnoreStatus, setNewIgnoreStatus] = useState(false);
  const [newIgnoreGroups, setNewIgnoreGroups] = useState(false);
  const [newIgnoreChannels, setNewIgnoreChannels] = useState(false);

  const isMountedRef = useRef(true);
  const qrAbortRef = useRef<AbortController | null>(null);
  const qrActionBusyRef = useRef(false);
  const qrConsecutiveErrorsRef = useRef(0);
  const qrPollTimerRef = useRef<number | null>(null);
  const qrPollTriggerRef = useRef<(() => void) | null>(null);
  const pairingAbortRef = useRef<AbortController | null>(null);
  const screenshotAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const autoStartAttemptedRef = useRef<string | null>(null);

  const clearQrPollTimer = useCallback(() => {
    if (qrPollTimerRef.current !== null) {
      window.clearTimeout(qrPollTimerRef.current);
      qrPollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearQrPollTimer();
      qrPollTriggerRef.current = null;
      qrAbortRef.current?.abort();
      pairingAbortRef.current?.abort();
      screenshotAbortRef.current?.abort();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [clearQrPollTimer]);

  const closeCreateDialog = useCallback(() => setCreateDialogOpen(false), []);
  const closeAuthModal = useCallback(() => setAuthModalSession(null), []);
  const closeScreenshotModal = useCallback(() => setScreenshotModalSession(null), []);

  useModalEscape(createDialogOpen, closeCreateDialog);
  useModalEscape(Boolean(authModalSession), closeAuthModal);
  useModalEscape(Boolean(screenshotModalSession), closeScreenshotModal);

  const loadQrForSession = useCallback(
    async (
      sessionName: string
    ): Promise<'ok' | 'working' | 'starting' | 'timeout' | 'error' | 'aborted'> => {
      qrAbortRef.current?.abort();
      const controller = new AbortController();
      qrAbortRef.current = controller;

      setQrLoading(true);
      try {
        const sessionInfo = await getWahaSession(sessionName, undefined, controller.signal);
        if (controller.signal.aborted || !isMountedRef.current) return 'aborted';

        if (sessionInfo.status === 'WORKING') {
          qrConsecutiveErrorsRef.current = 0;
          setQrAutoRetrying(false);
          setAuthModalSession(null);
          onSelectSession(sessionName);
          await onRefreshSessions();
          if (isMountedRef.current) {
            onShowToast(`Perangkat "${sessionName}" sudah terhubung ke WhatsApp.`, 'success');
          }
          return 'working';
        }

        if (sessionInfo.status === 'STARTING') {
          qrConsecutiveErrorsRef.current = 0;
          setQrAutoRetrying(true);
          setRenderedRawQrUrl('');
          setQrState({
            format: 'unavailable',
            reason: 'starting',
            message: 'Session WAHA sedang dimulai (STARTING), menunggu QR siap...',
          });
          return 'starting';
        }

        if (sessionInfo.status === 'STOPPED') {
          qrConsecutiveErrorsRef.current = 0;
          setQrAutoRetrying(true);
          setRenderedRawQrUrl('');
          if (autoStartAttemptedRef.current !== sessionName) {
            autoStartAttemptedRef.current = sessionName;
            setQrState({
              format: 'unavailable',
              reason: 'starting',
              message: 'Session berstatus STOPPED. Menjalankan session...',
            });
            await startWahaSession(sessionName, undefined, controller.signal);
            if (controller.signal.aborted || !isMountedRef.current) return 'aborted';
          } else {
            setQrState({
              format: 'unavailable',
              reason: 'starting',
              message: 'Session berstatus STOPPED. Menjalankan session...',
            });
          }
          return 'starting';
        }

        if (sessionInfo.status === 'FAILED') {
          qrConsecutiveErrorsRef.current = 0;
          setQrAutoRetrying(false);
          setRenderedRawQrUrl('');
          setQrState({
            format: 'unavailable',
            reason: 'error',
            message: 'Session berstatus FAILED. Klik "Restart Session" di bawah untuk mencoba ulang.',
          });
          return 'error';
        }

        if (sessionInfo.status !== 'SCAN_QR_CODE') {
          qrConsecutiveErrorsRef.current = 0;
          setQrAutoRetrying(true);
          setRenderedRawQrUrl('');
          setQrState({
            format: 'unavailable',
            reason: 'starting',
            message: `Status session saat ini: ${sessionInfo.status}. Menunggu QR siap...`,
          });
          return 'starting';
        }

        const res = await getWahaQrCode(sessionName, undefined, controller.signal);
        if (controller.signal.aborted || !isMountedRef.current) return 'aborted';

        if (res.format === 'unavailable') {
          setRenderedRawQrUrl('');
          if (res.reason === 'starting') {
            qrConsecutiveErrorsRef.current = 0;
            setQrAutoRetrying(true);
            setQrState(res);
            return 'starting';
          }
          if (res.reason === 'timeout') {
            const nextErrCount = qrConsecutiveErrorsRef.current + 1;
            qrConsecutiveErrorsRef.current = nextErrCount;
            const retrySec = nextErrCount >= 2 ? 15 : 10;
            setQrAutoRetrying(true);
            setQrState({
              format: 'unavailable',
              reason: 'timeout',
              message: `Server WAHA sedang sibuk menyinkronkan sesi WhatsApp — mencoba ulang otomatis dalam ${retrySec} detik...`,
            });
            return 'timeout';
          }
          const nextErrCount = qrConsecutiveErrorsRef.current + 1;
          qrConsecutiveErrorsRef.current = nextErrCount;
          const retrySec = nextErrCount >= 2 ? 15 : 10;
          setQrAutoRetrying(true);
          setQrState({
            format: 'unavailable',
            reason: 'error',
            message: `${res.message || 'Gagal memuat QR Code'} — mencoba ulang otomatis dalam ${retrySec} detik...`,
          });
          return 'error';
        }

        qrConsecutiveErrorsRef.current = 0;
        setQrAutoRetrying(false);
        setQrState(res);

        if (res.format === 'raw' && res.rawValue) {
          const { default: QRCode } = await import('qrcode');
          if (controller.signal.aborted || !isMountedRef.current) return 'aborted';
          const dataUrl = await QRCode.toDataURL(res.rawValue, { width: 260, margin: 2 });
          if (controller.signal.aborted || !isMountedRef.current) return 'aborted';
          setRenderedRawQrUrl(dataUrl);
        } else {
          setRenderedRawQrUrl('');
        }
        return 'ok';
      } catch (err: any) {
        if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) {
          return 'aborted';
        }
        setRenderedRawQrUrl('');
        const isTimeout = err instanceof WahaApiError && err.kind === 'timeout';
        const nextErrCount = qrConsecutiveErrorsRef.current + 1;
        qrConsecutiveErrorsRef.current = nextErrCount;
        const retrySec = nextErrCount >= 2 ? 15 : 10;
        setQrAutoRetrying(true);
        if (isTimeout) {
          setQrState({
            format: 'unavailable',
            reason: 'timeout',
            message: `Server WAHA sedang sibuk menyinkronkan sesi WhatsApp — mencoba ulang otomatis dalam ${retrySec} detik...`,
          });
          return 'timeout';
        }
        setQrState({
          format: 'unavailable',
          reason: 'error',
          message: `${err?.message || 'Gagal memuat QR Code'} — mencoba ulang otomatis dalam ${retrySec} detik...`,
        });
        return 'error';
      } finally {
        if (qrAbortRef.current === controller) {
          qrAbortRef.current = null;
          if (isMountedRef.current) setQrLoading(false);
        }
      }
    },
    [onRefreshSessions, onSelectSession, onShowToast]
  );

  const handleRestartQrSession = useCallback(async () => {
    if (!authModalSession || qrActionBusyRef.current) return;
    const targetSession = authModalSession;

    clearQrPollTimer();
    qrAbortRef.current?.abort();
    const controller = new AbortController();
    qrAbortRef.current = controller;

    autoStartAttemptedRef.current = null;
    qrConsecutiveErrorsRef.current = 0;
    qrActionBusyRef.current = true;
    setQrActionBusy(true);
    setQrAutoRetrying(true);
    setRenderedRawQrUrl('');
    setQrState({
      format: 'unavailable',
      reason: 'starting',
      message: 'Merestart session WAHA (dapat memakan waktu hingga 15–30 detik)...',
    });

    let restartFailed = false;
    try {
      await restartWahaSession(targetSession, undefined, controller.signal);
      if (controller.signal.aborted || !isMountedRef.current) return;
      setQrState({
        format: 'unavailable',
        reason: 'starting',
        message: 'Session WAHA dimulai ulang. Menyiapkan QR Code...',
      });
      const completed = await sleepAbortable(2000, controller.signal);
      if (!completed || controller.signal.aborted || !isMountedRef.current) return;
    } catch (err: any) {
      if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
      restartFailed = true;
      const nextErrCount = qrConsecutiveErrorsRef.current + 1;
      qrConsecutiveErrorsRef.current = nextErrCount;
      const retrySec = nextErrCount >= 2 ? 15 : 10;
      const isTimeout = err instanceof WahaApiError && err.kind === 'timeout';
      setQrState({
        format: 'unavailable',
        reason: isTimeout ? 'timeout' : 'error',
        message: isTimeout
          ? `Server WAHA sedang sibuk merestart sesi — memeriksa ulang otomatis dalam ${retrySec} detik...`
          : `${err?.message || 'Gagal merestart session WAHA'} — mencoba ulang otomatis dalam ${retrySec} detik...`,
      });
      onShowToast(err?.message || 'Gagal merestart session WAHA', 'error');
    } finally {
      if (qrAbortRef.current === controller) {
        qrAbortRef.current = null;
      }
      qrActionBusyRef.current = false;
      if (isMountedRef.current) {
        setQrActionBusy(false);
      }
    }

    if (!isMountedRef.current || controller.signal.aborted) return;

    if (restartFailed) {
      const delayMs = qrConsecutiveErrorsRef.current >= 2 ? 15000 : 10000;
      clearQrPollTimer();
      qrPollTimerRef.current = window.setTimeout(() => {
        qrPollTimerRef.current = null;
        qrPollTriggerRef.current?.();
      }, delayMs);
    } else {
      qrPollTriggerRef.current?.();
    }
  }, [authModalSession, clearQrPollTimer, onShowToast]);

  const checkPairingConnected = useCallback(
    async (sessionName: string) => {
      pairingAbortRef.current?.abort();
      const controller = new AbortController();
      pairingAbortRef.current = controller;

      try {
        const sessionInfo = await getWahaSession(sessionName, undefined, controller.signal);
        if (controller.signal.aborted || !isMountedRef.current) return;

        if (sessionInfo.status === 'WORKING') {
          setAuthModalSession(null);
          onSelectSession(sessionName);
          await onRefreshSessions();
          if (isMountedRef.current) {
            onShowToast(`Perangkat "${sessionName}" berhasil tertaut melalui Pairing Code.`, 'success');
          }
        }
      } catch (err) {
        if (isWahaAbortError(err) || controller.signal.aborted) return;
        // Ignore transient poll errors while waiting for phone confirmation
      } finally {
        if (pairingAbortRef.current === controller) {
          pairingAbortRef.current = null;
        }
      }
    },
    [onRefreshSessions, onSelectSession, onShowToast]
  );

  const loadScreenshotForSession = useCallback(async (sessionName: string) => {
    screenshotAbortRef.current?.abort();
    const controller = new AbortController();
    screenshotAbortRef.current = controller;

    setScreenshotLoading(true);
    try {
      const res = await getWahaSessionScreenshot(sessionName, undefined, controller.signal);
      if (controller.signal.aborted || !isMountedRef.current) return;
      setScreenshotResult(res);
    } catch (err: any) {
      if (isWahaAbortError(err) || controller.signal.aborted || !isMountedRef.current) return;
      setScreenshotResult({
        format: 'unavailable',
        message: err?.message || 'Gagal mengambil tangkapan layar dari WAHA.',
      });
    } finally {
      if (screenshotAbortRef.current === controller) {
        screenshotAbortRef.current = null;
        if (isMountedRef.current) setScreenshotLoading(false);
      }
    }
  }, []);

  // Reset transient auth state whenever target session changes
  useEffect(() => {
    autoStartAttemptedRef.current = null;
    qrConsecutiveErrorsRef.current = 0;
    qrActionBusyRef.current = false;
    setQrActionBusy(false);
    setQrAutoRetrying(false);
    setConfirmQrRestart(false);
    setQrState({ format: 'unavailable' });
    setRenderedRawQrUrl('');
    setPairingCode('');
    setCopiedCode(false);
  }, [authModalSession]);

  // Read-only enrichment of WORKING session profile (/api/{session}/me)
  const fetchedMeKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!serverOnline) return;
    const workingToFetch = sessions.filter(
      (s) => s.status === 'WORKING' && !fetchedMeKeysRef.current.has(s.name)
    );
    if (workingToFetch.length === 0) return;

    const controller = new AbortController();
    for (const s of workingToFetch) {
      fetchedMeKeysRef.current.add(s.name);
      void getWahaSessionMe(s.name, undefined, controller.signal).then((me) => {
        if (controller.signal.aborted || !isMountedRef.current) return;
        if (me) {
          setMeBySession((prev) => ({ ...prev, [s.name]: me }));
        }
      });
    }
    return () => {
      controller.abort();
    };
  }, [sessions, serverOnline]);

  // Single-flight sequential polling with adaptive backoff prevents overlapping requests on WAHA
  useEffect(() => {
    if (!authModalSession) {
      clearQrPollTimer();
      qrPollTriggerRef.current = null;
      qrAbortRef.current?.abort();
      pairingAbortRef.current?.abort();
      return;
    }

    let cancelled = false;
    let pairingTimerId: number | null = null;

    if (authTab === 'qr') {
      const pollQr = async () => {
        if (cancelled || qrActionBusyRef.current) return;
        clearQrPollTimer();
        const outcome = await loadQrForSession(authModalSession);
        if (cancelled || qrActionBusyRef.current || outcome === 'working' || outcome === 'aborted') {
          return;
        }
        const delayMs =
          outcome === 'timeout' || outcome === 'error'
            ? qrConsecutiveErrorsRef.current >= 2
              ? 15000
              : 10000
            : 6000;
        qrPollTimerRef.current = window.setTimeout(() => {
          qrPollTimerRef.current = null;
          void pollQr();
        }, delayMs);
      };

      qrPollTriggerRef.current = () => {
        if (cancelled || qrActionBusyRef.current) return;
        clearQrPollTimer();
        void pollQr();
      };

      void pollQr();
    } else {
      qrPollTriggerRef.current = null;
      clearQrPollTimer();
      const pollPairing = async () => {
        if (cancelled) return;
        await checkPairingConnected(authModalSession);
        if (!cancelled) {
          pairingTimerId = window.setTimeout(() => {
            void pollPairing();
          }, 5000);
        }
      };
      void pollPairing();
    }

    return () => {
      cancelled = true;
      clearQrPollTimer();
      qrPollTriggerRef.current = null;
      if (pairingTimerId !== null) window.clearTimeout(pairingTimerId);
      qrAbortRef.current?.abort();
      pairingAbortRef.current?.abort();
    };
  }, [authModalSession, authTab, loadQrForSession, checkPairingConnected, clearQrPollTimer]);

  // Load screenshot when troubleshooting modal opens
  useEffect(() => {
    if (!screenshotModalSession) {
      screenshotAbortRef.current?.abort();
      return;
    }
    setScreenshotResult({ format: 'unavailable' });
    void loadScreenshotForSession(screenshotModalSession);
    return () => {
      screenshotAbortRef.current?.abort();
    };
  }, [screenshotModalSession, loadScreenshotForSession]);

  const executeCreateSession = useCallback(
    async (requestedName: string, shouldStart: boolean) => {
      const targetName = requestedName.trim() || 'default';
      setIsCreating(true);
      try {
        const sessionConfig: Record<string, unknown> = {};
        if (newProxyServer.trim()) {
          sessionConfig.proxy = { server: newProxyServer.trim() };
        }
        if (newIgnoreStatus || newIgnoreGroups || newIgnoreChannels) {
          sessionConfig.ignore = {
            ...(newIgnoreStatus ? { status: true } : {}),
            ...(newIgnoreGroups ? { groups: true } : {}),
            ...(newIgnoreChannels ? { channels: true } : {}),
          };
        }
        await createWahaSession(targetName, sessionConfig, shouldStart);
        if (!isMountedRef.current) return;
        onSelectSession(targetName);
        await onRefreshSessions();
        if (!isMountedRef.current) return;
        setCreateDialogOpen(false);
        onShowToast(
          shouldStart
            ? `Perangkat "${targetName}" dibuat dan dijalankan.`
            : `Perangkat "${targetName}" berhasil dibuat.`,
          'success'
        );
        if (shouldStart) {
          setAuthModalSession(targetName);
          setAuthTab('qr');
        }
      } catch (err: any) {
        if (!isMountedRef.current) return;
        const msg = String(err?.message || '');
        const alreadyExists =
          (err instanceof WahaApiError && (err.status === 422 || err.status === 409)) ||
          /already\s*exists|422|409/i.test(msg);

        if (alreadyExists) {
          const existingMatch = sessions.find((s) => s.name === targetName);
          if (existingMatch) {
            if (existingMatch.status === 'STOPPED' || existingMatch.status === 'FAILED') {
              try {
                await startWahaSession(targetName);
                if (!isMountedRef.current) return;
                onSelectSession(targetName);
                await onRefreshSessions();
                if (!isMountedRef.current) return;
                setCreateDialogOpen(false);
                onShowToast(`Perangkat "${targetName}" sudah ada dan dijalankan ulang.`, 'info');
                setAuthModalSession(targetName);
                setAuthTab('qr');
                return;
              } catch {}
            } else if (existingMatch.status === 'SCAN_QR_CODE') {
              onSelectSession(targetName);
              setCreateDialogOpen(false);
              setAuthModalSession(targetName);
              setAuthTab('qr');
              onShowToast(`Perangkat "${targetName}" siap untuk scan QR.`, 'info');
              return;
            } else if (existingMatch.status === 'WORKING') {
              onSelectSession(targetName);
              setCreateDialogOpen(false);
              onShowToast(`Perangkat "${targetName}" sudah aktif terhubung.`, 'success');
              return;
            }
          }

          if (targetName !== 'default') {
            onShowToast(
              msg || `Gagal membuat session "${targetName}". Periksa nama session atau status server WAHA.`,
              'error'
            );
            return;
          }
        }

        onShowToast(msg || 'Gagal membuat perangkat WAHA', 'error');
      } finally {
        if (isMountedRef.current) setIsCreating(false);
      }
    },
    [
      newIgnoreChannels,
      newIgnoreGroups,
      newIgnoreStatus,
      newProxyServer,
      onRefreshSessions,
      onSelectSession,
      onShowToast,
      sessions,
    ]
  );

  const openProfileModal = async (sessionName: string) => {
    setProfileModalSession(sessionName);
    setProfileBusy(true);
    try {
      const info = await getWahaMyProfile(sessionName);
      setProfileInfo(info);
      setProfileName(info?.name || info?.pushName || '');
      setProfileStatusText(info?.status || '');
      setProfilePicUrl('');
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal memuat profil WhatsApp sesi ini.', 'error');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileModalSession) return;
    setProfileBusy(true);
    try {
      if (profileName.trim()) {
        await setWahaMyProfileName(profileModalSession, profileName.trim());
      }
      if (profileStatusText.trim()) {
        await setWahaMyProfileStatus(profileModalSession, profileStatusText.trim());
      }
      if (profilePicUrl.trim()) {
        await setWahaMyProfilePicture(profileModalSession, { url: profilePicUrl.trim() });
      }
      onShowToast(`Profil WhatsApp (${profileModalSession}) diperbarui!`, 'success');
      setProfileModalSession(null);
      await onRefreshSessions();
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal memperbarui profil WhatsApp.', 'error');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeCreateSession(newSessionName, autoStartOnCreate);
  };

  const handleSessionAction = async (
    sessionName: string,
    action: 'start' | 'stop' | 'restart' | 'logout' | 'delete'
  ) => {
    setBusySession(sessionName);
    setConfirmAction(null);
    try {
      if (action === 'start') {
        await startWahaSession(sessionName);
        onShowToast(`Perangkat "${sessionName}" dijalankan.`, 'success');
      } else if (action === 'stop') {
        await stopWahaSession(sessionName);
        onShowToast(`Perangkat "${sessionName}" dihentikan.`, 'info');
      } else if (action === 'restart') {
        await restartWahaSession(sessionName);
        onShowToast(`Perangkat "${sessionName}" sedang dimulai ulang...`, 'info');
      } else if (action === 'logout') {
        await logoutWahaSession(sessionName);
        onShowToast(`Perangkat "${sessionName}" telah keluar dari WhatsApp.`, 'info');
      } else if (action === 'delete') {
        await deleteWahaSession(sessionName);
        onShowToast(`Perangkat "${sessionName}" dihapus.`, 'info');
      }
      await onRefreshSessions();
    } catch (err: any) {
      if (isMountedRef.current) {
        onShowToast(err?.message || `Gagal menjalankan aksi ${action}`, 'error');
      }
    } finally {
      if (isMountedRef.current) setBusySession(null);
    }
  };

  const handleSetPresence = useCallback(
    async (sessionName: string, presence: 'online' | 'offline') => {
      setPresenceBusySession(sessionName);
      try {
        const res = await setWahaPresence({ session: sessionName, presence });
        if (!isMountedRef.current) return;
        if (res.ok) {
          setPresenceBySession((prev) => ({ ...prev, [sessionName]: presence }));
          onShowToast(
            `Status kehadiran "${sessionName}" diatur ke ${
              presence === 'online' ? 'Online' : 'Offline'
            }.`,
            'success'
          );
        } else {
          onShowToast(res.error || 'Gagal memperbarui status kehadiran WAHA.', 'error');
        }
      } catch (err: any) {
        if (isMountedRef.current) {
          onShowToast(err?.message || 'Gagal memperbarui status kehadiran WAHA.', 'error');
        }
      } finally {
        if (isMountedRef.current) setPresenceBusySession(null);
      }
    },
    [onShowToast]
  );

  const handleRequestPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authModalSession || !pairingPhone.trim()) return;
    setPairingLoading(true);
    setPairingCode('');
    try {
      const res = await requestWahaPairingCode(authModalSession, pairingPhone);
      if (!isMountedRef.current) return;
      if (res?.code) {
        setPairingCode(res.code);
        onShowToast('Kode pairing 8-digit berhasil dibuat.', 'success');
      } else {
        onShowToast('Server tidak mengembalikan kode pairing.', 'error');
      }
    } catch (err: any) {
      if (isMountedRef.current) {
        onShowToast(err?.message || 'Gagal meminta kode pairing WAHA', 'error');
      }
    } finally {
      if (isMountedRef.current) setPairingLoading(false);
    }
  };

  const handleCopyPairing = async () => {
    if (!pairingCode) return;
    try {
      await navigator.clipboard.writeText(pairingCode);
      setCopiedCode(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        if (isMountedRef.current) setCopiedCode(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {}
  };

  const effectiveConnection: WahaConnectionState =
    connectionState || (serverOnline ? 'connected' : 'offline');
  const qrImageSrc = qrState.format === 'image' ? qrState.dataUrl : renderedRawQrUrl;
  const connectedCount = useMemo(
    () => sessions.filter((s) => s.status === 'WORKING').length,
    [sessions]
  );
  const formattedUptime = useMemo(() => formatWahaUptime(serverUptimeMs), [serverUptimeMs]);

  return (
    <div className="space-y-4">
      {/* Auth / Offline Guard Banner */}
      {effectiveConnection === 'auth_required' && (
        <div className="p-3.5 rounded-xl bg-amber-950/60 border border-amber-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <KeyRound className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5 min-w-0">
              <p className="font-semibold text-amber-200">Memerlukan API Key valid</p>
              <p className="text-[11px] text-amber-300/90 break-words">
                Gunakan bar koneksi di atas atau atur X-Api-Key melalui menu API &amp; Server.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('settings')}
            className="w-full sm:w-auto min-h-[40px] px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Buka API &amp; Server</span>
          </button>
        </div>
      )}

      {effectiveConnection === 'offline' && (
        <div className="p-3.5 rounded-xl bg-rose-950/80 border border-rose-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <WifiOff className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5 min-w-0">
              <p className="font-semibold text-rose-200">
                Server WAHA offline atau terblokir CORS
              </p>
              <p className="text-[11px] text-rose-300/90 break-words">
                {connectionError ||
                  'Pastikan layanan WAHA berjalan dan URL server sudah diatur dengan benar.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('settings')}
            className="w-full sm:w-auto min-h-[40px] px-3 py-2 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 font-semibold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Atur Server</span>
          </button>
        </div>
      )}

      {/* Top Action Header */}
      <div className="p-3.5 sm:p-4 rounded-xl bg-[#13151B] border border-[#262A34] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h3 className="text-sm font-semibold text-zinc-100">Perangkat &amp; Sesi WAHA</h3>
            <span className="px-2 py-0.5 rounded-full bg-[#181B22] border border-[#272B35] text-[11px] text-zinc-300 tabular-nums font-medium">
              {connectedCount} terhubung / {sessions.length} total
            </span>
            {serverVersion && (
              <span className="px-2 py-0.5 rounded bg-[#16181F] border border-[#272B35] text-[11px] font-mono text-zinc-300">
                v{serverVersion}
                {serverTier ? ` · ${serverTier}` : ''}
              </span>
            )}
            {serverEngine && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-950/60 border border-blue-700/60 text-[11px] font-mono text-blue-300">
                <Cpu className="w-3 h-3" />
                <span>{serverEngine}</span>
              </span>
            )}
            {formattedUptime && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/60 text-[11px] font-mono text-emerald-300 tabular-nums">
                <Clock className="w-3 h-3" />
                <span>Uptime {formattedUptime}</span>
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            WAHA mendukung <span className="text-emerald-300 font-medium">multi-perangkat</span>, pengaturan Presence Online/Offline, dan pemantauan sesi real-time tanpa memutus login aktif.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => void onRefreshSessions()}
            disabled={isLoading}
            className="min-h-[40px] px-3 py-2 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setNewSessionName('default');
              setAutoStartOnCreate(true);
              setCreateDialogOpen(true);
            }}
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Perangkat</span>
          </button>
        </div>
      </div>

      {/* Session List / Empty State */}
      {sessions.length === 0 ? (
        <div className="p-8 rounded-xl border border-dashed border-[#272B35] bg-[#13151B] text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-[#181B22] border border-[#272B35] flex items-center justify-center mx-auto text-zinc-400">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-zinc-100">
              {isLoading ? 'Memuat daftar perangkat dari WAHA...' : 'Belum ada perangkat terdaftar'}
            </p>
            <p className="text-xs text-zinc-400 max-w-md mx-auto">
              Buat sesi <code className="font-mono text-emerald-300">default</code> untuk mulai memindai QR Code atau menautkan nomor WhatsApp Anda.
            </p>
          </div>
          {!isLoading && effectiveConnection === 'connected' && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={isCreating}
                onClick={() => void executeCreateSession('default', true)}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isCreating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Buat &amp; Jalankan (default)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewSessionName('');
                  setCreateDialogOpen(true);
                }}
                className="px-3.5 py-2 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 font-medium text-xs cursor-pointer"
              >
                Nama Sesi Kustom
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {sessions.map((session) => {
            const statusInfo = STATUS_BADGE_MAP[session.status] || STATUS_BADGE_MAP.STOPPED;
            const isSelected = session.name === activeSession;
            const isBusy = busySession === session.name;
            const isPresenceBusy = presenceBusySession === session.name;
            const currentPresence = presenceBySession[session.name];
            const activeConfirm =
              confirmAction && confirmAction.session === session.name ? confirmAction.action : null;
            const resolvedMe = meBySession[session.name] || session.me || null;
            const resolvedPushName = resolvedMe?.pushName || session.me?.pushName || '';
            const resolvedId = resolvedMe?.id || session.me?.id || '';
            const resolvedLid = resolvedMe?.lid || session.me?.lid || '';
            const connectedPhone = resolvedId ? extractPhoneFromChatId(resolvedId) : '';
            const driverName = session.engine?.engine || serverEngine || 'Standar WAHA';

            return (
              <div
                key={session.name}
                className={`p-3.5 sm:p-4 rounded-xl bg-[#13151B] border transition-colors flex flex-col justify-between gap-3.5 ${
                  isSelected
                    ? 'border-emerald-500/70'
                    : 'border-[#262A34] hover:border-zinc-600'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                        session.status === 'WORKING'
                          ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-400'
                          : session.status === 'SCAN_QR_CODE'
                          ? 'bg-amber-950/60 border-amber-700/60 text-amber-400'
                          : 'bg-[#181B22] border-[#272B35] text-zinc-400'
                      }`}
                    >
                      <Smartphone className="w-4.5 h-4.5" />
                    </div>

                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-bold text-zinc-100 font-mono truncate">
                          {session.name}
                        </span>
                        {isSelected && (
                          <span className="px-2 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-700/60 text-[10px] font-semibold">
                            Perangkat Aktif
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusInfo.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${statusInfo.dotClass}`} />
                          <span>{statusInfo.label}</span>
                        </span>
                      </div>

                      {session.status === 'WORKING' && (resolvedPushName || connectedPhone) ? (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-300">
                          <span className="inline-flex items-center gap-1 font-medium truncate">
                            <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>{resolvedPushName || 'Akun WhatsApp'}</span>
                          </span>
                          {connectedPhone && (
                            <span className="text-emerald-300 font-mono tabular-nums text-[11px]">
                              +{connectedPhone}
                            </span>
                          )}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400">
                        <span>
                          Engine: <strong className="text-zinc-300 font-mono">{driverName}</strong>
                          {serverTier ? ` (${serverTier})` : ''}
                        </span>
                        {resolvedId && (
                          <span className="font-mono text-zinc-500 truncate max-w-[190px]">
                            · {resolvedId}
                          </span>
                        )}
                        {resolvedLid && (
                          <span className="font-mono text-zinc-500 truncate max-w-[160px]">
                            · LID {resolvedLid}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {!isSelected && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSession(session.name);
                        onShowToast(`Perangkat aktif diubah ke "${session.name}".`, 'info');
                      }}
                      className="w-full sm:w-auto min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs sm:text-[11px] text-zinc-200 font-semibold shrink-0 cursor-pointer"
                    >
                      Jadikan Aktif
                    </button>
                  )}
                </div>

                {/* Live Presence Quick Toggle (Online / Offline) for WORKING sessions — strictly presence-only */}
                {session.status === 'WORKING' && (
                  <div className="p-2.5 rounded-lg bg-[#16181F] border border-[#272B35] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[11px] text-zinc-300 min-w-0">
                      <Radio
                        className={`w-3.5 h-3.5 shrink-0 ${
                          currentPresence === 'offline' ? 'text-zinc-400' : 'text-emerald-400'
                        }`}
                      />
                      <span className="font-medium truncate">
                        Presence WhatsApp:{' '}
                        <strong className="text-zinc-100">
                          {currentPresence === 'online'
                            ? 'Online'
                            : currentPresence === 'offline'
                            ? 'Offline'
                            : 'Default'}
                        </strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:inline-flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isPresenceBusy || isBusy}
                        onClick={() => void handleSetPresence(session.name, 'online')}
                        className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
                          currentPresence === 'online'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200'
                        }`}
                      >
                        {isPresenceBusy && currentPresence !== 'online' ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        )}
                        <span>Online</span>
                      </button>
                      <button
                        type="button"
                        disabled={isPresenceBusy || isBusy}
                        onClick={() => void handleSetPresence(session.name, 'offline')}
                        className={`min-h-[34px] px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
                          currentPresence === 'offline'
                            ? 'bg-[#252934] border border-zinc-500 text-zinc-100'
                            : 'bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200'
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
                        <span>Offline</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Confirmation Banner for Destructive Session Actions (Stop / Restart / Logout / Delete) */}
                {activeConfirm && (
                  <div className="p-2.5 rounded-lg bg-amber-950/60 border border-amber-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <span className="text-amber-200 font-medium leading-snug">
                      {activeConfirm === 'stop'
                        ? `Hentikan sesi "${session.name}"? Pengiriman WA akan berhenti sementara.`
                        : activeConfirm === 'restart'
                        ? `Restart sesi "${session.name}"? Proses dapat memakan waktu 15–30 detik.`
                        : activeConfirm === 'logout'
                        ? `Logout akun WhatsApp dari "${session.name}"? Anda perlu Scan QR ulang.`
                        : `Hapus permanen sesi "${session.name}" dari server WAHA?`}
                    </span>
                    <div className="grid grid-cols-2 sm:flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSessionAction(session.name, activeConfirm)}
                        className={`min-h-[36px] px-3 py-1 rounded-lg text-white font-semibold text-[11px] cursor-pointer disabled:opacity-50 ${
                          activeConfirm === 'delete'
                            ? 'bg-rose-600 hover:bg-rose-500'
                            : 'bg-amber-600 hover:bg-amber-500'
                        }`}
                      >
                        {activeConfirm === 'stop'
                          ? 'Yakin Stop'
                          : activeConfirm === 'restart'
                          ? 'Yakin Restart'
                          : activeConfirm === 'logout'
                          ? 'Yakin Logout'
                          : 'Yakin Hapus'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction(null)}
                        className="min-h-[36px] px-3 py-1 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 font-medium text-[11px] cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                )}

                {/* Hierarchical Action Toolbar */}
                <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-[#262A34]">
                  {session.status === 'SCAN_QR_CODE' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthModalSession(session.name);
                          setAuthTab('qr');
                        }}
                        className="flex-1 sm:flex-none min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs sm:text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>Scan QR</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthModalSession(session.name);
                          setAuthTab('pairing');
                        }}
                        className="flex-1 sm:flex-none min-h-[38px] px-3 py-1.5 rounded-lg bg-blue-950/60 hover:bg-blue-950 text-blue-300 border border-blue-700/60 font-semibold text-xs sm:text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Pairing Code</span>
                      </button>
                    </>
                  )}

                  {session.status === 'WORKING' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSession(session.name);
                          onNavigateTab('send');
                        }}
                        className="w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs sm:text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Kirim Pesan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void openProfileModal(session.name)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 text-[11px] flex items-center gap-1 cursor-pointer"
                        title="Kelola Nama, Bio & Foto Profil WhatsApp"
                      >
                        <UserCog className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Profil WA</span>
                      </button>
                    </>
                  )}

                  {(session.status === 'STOPPED' || session.status === 'FAILED') && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSessionAction(session.name, 'start')}
                      className="w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Jalankan</span>
                    </button>
                  )}

                  {session.status !== 'STOPPED' && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setConfirmAction({ session: session.name, action: 'restart' })
                        }
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                        <span>Restart</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setConfirmAction({ session: session.name, action: 'stop' })
                        }
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Square className="w-3 h-3" />
                        <span>Stop</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setScreenshotModalSession(session.name)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-blue-300 text-[11px] flex items-center gap-1 cursor-pointer"
                        title="Lihat tangkapan layar sesi (GET /api/screenshot)"
                      >
                        <Camera className="w-3 h-3" />
                        <span>Screenshot</span>
                      </button>
                    </>
                  )}

                  {session.status === 'WORKING' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setConfirmAction({ session: session.name, action: 'logout' })
                      }
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-amber-950/60 hover:bg-amber-950 text-amber-300 border border-amber-700/60 text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>Logout</span>
                    </button>
                  )}

                  <div className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setConfirmAction({ session: session.name, action: 'delete' })
                      }
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-rose-400 hover:bg-rose-950/80 text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="Hapus Perangkat dari WAHA"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Responsive Create Device Dialog */}
      {createDialogOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tambah Perangkat WAHA"
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs"
        >
          <div className="w-full max-w-md max-h-[92dvh] flex flex-col rounded-2xl bg-[#13151B] border border-[#262A34] shadow-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#262A34] flex items-center justify-between bg-[#16181F] shrink-0">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-bold text-zinc-100">Tambah Perangkat WAHA</span>
              </div>
              <button
                type="button"
                onClick={() => setCreateDialogOpen(false)}
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1E222B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto slim-scrollbar">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-zinc-200">
                    Nama Sesi / Perangkat
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewSessionName('default')}
                    className="text-[11px] font-mono text-emerald-300 hover:underline cursor-pointer"
                  >
                    Pakai &quot;default&quot;
                  </button>
                </div>
                <input
                  type="text"
                  value={newSessionName}
                  onChange={(e) => setNewSessionName(e.target.value)}
                  placeholder="default"
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[#16181F] border border-[#272B35] focus:border-emerald-500 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none font-mono"
                />
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Mendukung banyak sesi sekaligus (misal <code className="font-mono text-emerald-300">default</code>,{' '}
                  <code className="font-mono text-emerald-300">ro-depok</code>,{' '}
                  <code className="font-mono text-emerald-300">admin-jadwal</code>).
                </p>
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-lg bg-[#16181F] border border-[#272B35] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoStartOnCreate}
                  onChange={(e) => setAutoStartOnCreate(e.target.checked)}
                  className="rounded border-[#272B35] accent-emerald-500"
                />
                <span className="text-xs text-zinc-200">
                  Langsung jalankan perangkat dan buka Scan QR
                </span>
              </label>

              <div className="p-3 rounded-lg bg-[#16181F] border border-[#272B35] space-y-2 text-xs">
                <p className="text-[11px] font-semibold text-zinc-300">
                  Opsi GOWS Sesi (Opsional)
                </p>
                <input
                  type="text"
                  value={newProxyServer}
                  onChange={(e) => setNewProxyServer(e.target.value)}
                  placeholder="Proxy URL (opsional: socks5://user:pass@ip:port)"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#13151B] border border-[#272B35] text-xs text-zinc-100 placeholder:text-zinc-500 font-mono"
                />
                <div className="flex flex-wrap gap-3 text-[11px] text-zinc-300 pt-0.5">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newIgnoreStatus}
                      onChange={(e) => setNewIgnoreStatus(e.target.checked)}
                    />
                    <span>Abaikan Status</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newIgnoreGroups}
                      onChange={(e) => setNewIgnoreGroups(e.target.checked)}
                    />
                    <span>Abaikan Grup</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newIgnoreChannels}
                      onChange={(e) => setNewIgnoreChannels(e.target.checked)}
                    />
                    <span>Abaikan Channel</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:flex items-center sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateDialogOpen(false)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs font-medium text-zinc-200 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isCreating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>{autoStartOnCreate ? 'Buat & Jalankan' : 'Buat Perangkat'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Code & 8-Digit Pairing Code Modal */}
      {authModalSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Tautkan Perangkat ${authModalSession}`}
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs"
        >
          <div className="w-full max-w-md max-h-[92dvh] flex flex-col rounded-2xl bg-[#13151B] border border-[#262A34] shadow-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#262A34] flex items-center justify-between bg-[#16181F] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <QrCode className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-sm font-bold text-zinc-100 truncate">
                  Tautkan Perangkat ({authModalSession})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalSession(null)}
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1E222B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Auth Method Tabs */}
            <div className="p-2.5 bg-[#16181F] border-b border-[#262A34] grid grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setAuthTab('qr')}
                className={`min-h-[40px] py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  authTab === 'qr'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#1E222B] text-zinc-300 hover:bg-zinc-800 border border-[#272B35]'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Scan QR Code</span>
              </button>
              <button
                type="button"
                onClick={() => setAuthTab('pairing')}
                className={`min-h-[40px] py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  authTab === 'pairing'
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#1E222B] text-zinc-300 hover:bg-zinc-800 border border-[#272B35]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Pairing Code (8 Digit)</span>
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto slim-scrollbar">
              {authTab === 'qr' ? (
                <div className="flex flex-col items-center space-y-4">
                  <div className="w-52 h-52 sm:w-60 sm:h-60 rounded-xl bg-white p-3 flex items-center justify-center border border-[#272B35]">
                    {qrImageSrc ? (
                      <img
                        src={qrImageSrc}
                        alt="WAHA WhatsApp QR Code"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="text-zinc-700 text-xs flex flex-col items-center gap-2 text-center p-3">
                        {qrLoading || qrActionBusy || qrAutoRetrying ? (
                          <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
                        ) : (
                          <AlertTriangle className="w-6 h-6 text-amber-600" />
                        )}
                        <span>{qrState.message || 'Menyiapkan QR Code WAHA...'}</span>
                      </div>
                    )}
                  </div>

                  <ol className="w-full space-y-1.5 text-[11px] text-zinc-300 bg-[#16181F] border border-[#272B35] rounded-xl p-3">
                    <li className="flex items-start gap-2">
                      <span className="font-mono font-bold text-emerald-400">1.</span>
                      <span>Buka aplikasi WhatsApp di ponsel Anda.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="font-mono font-bold text-emerald-400">2.</span>
                      <span>
                        Masuk ke <strong>Perangkat Tertaut</strong> lalu pilih{' '}
                        <strong>Tautkan Perangkat</strong>.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="font-mono font-bold text-emerald-400">3.</span>
                      <span>Arahkan kamera ke kode QR di atas (diperbarui otomatis).</span>
                    </li>
                  </ol>

                  {confirmQrRestart ? (
                    <div className="w-full p-2.5 rounded-xl bg-amber-950/60 border border-amber-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <span className="text-amber-200 font-medium">
                        Yakin ingin merestart sesi ini?
                      </span>
                      <div className="grid grid-cols-2 sm:flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={qrLoading || qrActionBusy}
                          onClick={() => {
                            setConfirmQrRestart(false);
                            void handleRestartQrSession();
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
                        >
                          Ya, Restart
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmQrRestart(false)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1E222B] border border-[#272B35] text-zinc-200 text-xs cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={qrLoading || qrActionBusy}
                        onClick={() => qrPollTriggerRef.current?.()}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${qrLoading ? 'animate-spin' : ''}`} />
                        <span>Muat Ulang QR</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmQrRestart(true)}
                        disabled={qrLoading || qrActionBusy}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-950/60 hover:bg-amber-950 border border-amber-700/60 text-xs font-medium text-amber-300 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${qrActionBusy ? 'animate-spin' : ''}`} />
                        <span>{qrActionBusy ? 'Merestart...' : 'Restart Session'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleRequestPairing} className="space-y-4">
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Masukkan nomor WhatsApp yang akan ditautkan (format{' '}
                    <code className="font-mono text-blue-300">628xxx</code>). Server WAHA akan menghasilkan kode 8 digit.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={pairingPhone}
                      onChange={(e) => setPairingPhone(e.target.value)}
                      placeholder="Contoh: 081234567890"
                      className="flex-1 min-h-[40px] px-3 py-2 rounded-lg bg-[#16181F] border border-[#272B35] focus:border-emerald-500 text-xs text-zinc-100 placeholder:text-zinc-500 font-mono tabular-nums focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={pairingLoading}
                      className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold text-xs shrink-0 cursor-pointer"
                    >
                      {pairingLoading ? 'Meminta...' : 'Minta Kode'}
                    </button>
                  </div>

                  {pairingCode && (
                    <div className="p-4 rounded-xl bg-blue-950/60 border border-blue-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase tracking-wider text-blue-300 font-semibold block">
                          Kode Pairing 8-Digit
                        </span>
                        <span className="text-2xl sm:text-3xl font-mono font-bold tracking-[0.2em] tabular-nums text-zinc-100 break-all">
                          {pairingCode}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyPairing()}
                        className="w-full sm:w-auto min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-100 text-xs font-medium flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedCode ? 'Disalin' : 'Salin'}</span>
                      </button>
                    </div>
                  )}

                  <div className="text-[11px] text-zinc-300 flex items-start gap-2 p-3 rounded-xl bg-[#16181F] border border-[#272B35]">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>
                      Di WhatsApp ponsel: <strong>Perangkat Tertaut</strong> →{' '}
                      <strong>Tautkan dengan nomor telepon</strong> → masukkan 8 digit kode di atas.
                    </span>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Session Screenshot Troubleshooting Modal */}
      {screenshotModalSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Screenshot Sesi ${screenshotModalSession}`}
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs"
        >
          <div className="w-full max-w-xl max-h-[92dvh] flex flex-col rounded-2xl bg-[#13151B] border border-[#262A34] shadow-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#262A34] flex items-center justify-between bg-[#16181F] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Camera className="w-4 h-4 text-blue-400 shrink-0" />
                <span className="text-sm font-bold text-zinc-100 truncate">
                  Screenshot Sesi ({screenshotModalSession})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setScreenshotModalSession(null)}
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1E222B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3 overflow-y-auto slim-scrollbar">
              <div className="min-h-[240px] rounded-xl bg-[#16181F] border border-[#272B35] flex items-center justify-center overflow-hidden p-2">
                {screenshotLoading ? (
                  <div className="flex flex-col items-center gap-2 text-xs text-zinc-400 py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    <span>Mengambil tangkapan layar dari WAHA...</span>
                  </div>
                ) : screenshotResult.format === 'image' && screenshotResult.dataUrl ? (
                  <img
                    src={screenshotResult.dataUrl}
                    alt={`WAHA Screenshot ${screenshotModalSession}`}
                    className="max-h-[400px] w-auto object-contain rounded-lg"
                  />
                ) : (
                  <div className="p-6 text-center space-y-2 max-w-md">
                    <AlertTriangle className="w-7 h-7 text-amber-400 mx-auto" />
                    <p className="text-xs font-semibold text-zinc-200">
                      Screenshot tidak tersedia untuk sesi ini
                    </p>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      {screenshotResult.message}{' '}
                      <span className="block mt-1 text-emerald-300/90">
                        Catatan: Engine GOWS berjalan murni headless tanpa browser Chromium sehingga jauh lebih hemat RAM dan autentikasi dilakukan via QR/Pairing Code.
                      </span>
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span className="min-w-0 max-w-full break-all">
                  Endpoint: <code className="font-mono text-blue-300">GET /api/screenshot?session={screenshotModalSession}</code>
                </span>
                <button
                  type="button"
                  disabled={screenshotLoading}
                  onClick={() => void loadScreenshotForSession(screenshotModalSession)}
                  className="px-3 py-1.5 rounded-lg bg-[#1E222B] hover:bg-zinc-800 border border-[#272B35] text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${screenshotLoading ? 'animate-spin' : ''}`} />
                  <span>Muat Ulang</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Profile Self-Manager Modal (GOWS) */}
      {profileModalSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Profil WhatsApp ${profileModalSession}`}
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#13151B] border border-[#262A34] shadow-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#262A34] flex items-center justify-between bg-[#16181F]">
              <div className="flex items-center gap-2">
                <UserCog className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-bold text-zinc-100">
                  Profil WhatsApp ({profileModalSession})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalSession(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveProfile(e)} className="p-4 space-y-3 text-xs">
              {profileInfo?.id && (
                <div className="text-[11px] font-mono text-zinc-400">
                  ID Akun: {profileInfo.id}
                </div>
              )}
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Nama Tampilan WA</label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Nama Bisnis / Operator"
                  className="w-full px-3 py-2 rounded-lg bg-[#16181F] border border-[#272B35] text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Bio / Status Info</label>
                <input
                  type="text"
                  value={profileStatusText}
                  onChange={(e) => setProfileStatusText(e.target.value)}
                  placeholder="Tersedia Senin–Sabtu"
                  className="w-full px-3 py-2 rounded-lg bg-[#16181F] border border-[#272B35] text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  URL Foto Profil Baru (opsional HTTPS)
                </label>
                <input
                  type="url"
                  value={profilePicUrl}
                  onChange={(e) => setProfilePicUrl(e.target.value)}
                  placeholder="https://example.com/avatar.jpg"
                  className="w-full px-3 py-2 rounded-lg bg-[#16181F] border border-[#272B35] text-zinc-100 font-mono"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  disabled={profileBusy}
                  onClick={async () => {
                    if (!profileModalSession) return;
                    setProfileBusy(true);
                    try {
                      await deleteWahaMyProfilePicture(profileModalSession);
                      onShowToast('Foto profil dihapus.', 'info');
                    } catch (err: any) {
                      onShowToast(err?.message || 'Gagal menghapus foto profil.', 'error');
                    } finally {
                      setProfileBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-600 border border-rose-700/60 text-rose-300 hover:text-white text-[11px]"
                >
                  Hapus Foto
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setProfileModalSession(null)}
                    className="px-3 py-1.5 rounded-lg bg-[#1E222B] text-zinc-300"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={profileBusy}
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                  >
                    {profileBusy ? 'Menyimpan...' : 'Simpan Profil'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});
