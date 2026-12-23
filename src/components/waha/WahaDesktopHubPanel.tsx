import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Chrome,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  Laptop,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  RotateCw,
  Save,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  Unplug,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_WAHA_URL,
  WahaConfig,
  isDesktopTauriRuntime,
  isExtensionOrigin,
} from '../../utils/apiConfig';
import { downloadExtensionZip } from '../../utils/storage';
import {
  DaemonAutomationStateView,
  DesktopEngineConfigView,
  DesktopEngineLogLine,
  DesktopEngineStatusView,
  PairedDeviceView,
  PendingPairingItem,
  approvePairingRequest,
  clearDesktopEngineLogsApi,
  controlDesktopEngine,
  extractDesktopExtensionZip,
  getDesktopEngineConfigApi,
  getDesktopEngineLogsApi,
  getDesktopStatus,
  listPairedDevices,
  listPendingPairings,
  pollExtensionPairing,
  rejectPairingRequest,
  requestExtensionPairing,
  revokePairedDevice,
  saveDesktopEngineConfigApi,
} from '../../utils/desktopBridge';

export interface WahaDesktopHubPanelProps {
  config: WahaConfig;
  onSaveConfig: (partial: Partial<WahaConfig>) => void;
  onRefreshConnection: () => void;
  onShowToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

const STATE_BADGES: Record<
  DesktopEngineStatusView['state'],
  { label: string; badgeClass: string }
> = {
  running: {
    label: 'GOWS Aktif (Bundled)',
    badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  },
  external: {
    label: 'WAHA Eksternal Terdeteksi',
    badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  },
  starting: {
    label: 'Memulai Engine...',
    badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  },
  stopped: {
    label: 'Berhenti',
    badgeClass: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
  },
  unbundled: {
    label: 'Biner GOWS Belum Dibundel',
    badgeClass: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
  },
  error: {
    label: 'Error Engine',
    badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  },
};

export const WahaDesktopHubPanel: React.FC<WahaDesktopHubPanelProps> = ({
  config,
  onSaveConfig,
  onRefreshConnection,
  onShowToast,
}) => {
  const isTauri = isDesktopTauriRuntime();
  const isExt = isExtensionOrigin();

  const [backendReachable, setBackendReachable] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [engineStatus, setEngineStatus] = useState<DesktopEngineStatusView | null>(null);
  const [daemonState, setDaemonState] = useState<DaemonAutomationStateView | null>(null);
  const [engineCfg, setEngineCfg] = useState<DesktopEngineConfigView | null>(null);
  const [wahaPortInput, setWahaPortInput] = useState('3000');
  const [gowsPortInput, setGowsPortInput] = useState('3009');
  const [showSecrets, setShowSecrets] = useState(false);

  const [logs, setLogs] = useState<DesktopEngineLogLine[]>([]);
  const [logFilter, setLogFilter] = useState<'all' | 'gows' | 'waha' | 'manager'>('all');
  const [autoRefreshLogs, setAutoRefreshLogs] = useState(true);

  const [pendingPairings, setPendingPairings] = useState<PendingPairingItem[]>([]);
  const [pairedDevices, setPairedDevices] = useState<PairedDeviceView[]>([]);

  // Client pairing wizard state (when clicked from Chrome Extension or Web)
  const [pairTargetUrl, setPairTargetUrl] = useState(config.backendUrl || 'http://127.0.0.1:3030');
  const [pairRequestId, setPairRequestId] = useState<string | null>(null);
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [pairStatusMsg, setPairStatusMsg] = useState<string>('');

  // Extract & download extension zip state
  const [extractDir, setExtractDir] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [extractedResult, setExtractedResult] = useState<{
    extractedDir: string;
    fileCount: number;
    manifestVersion: string;
  } | null>(null);

  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const loadAllDesktopInfo = useCallback(async () => {
    try {
      const statusRes = await getDesktopStatus();
      setBackendReachable(true);
      setEngineStatus(statusRes.engine);
      setDaemonState(statusRes.daemon);

      const [cfgRes, logsRes, pendingRes, devicesRes] = await Promise.allSettled([
        getDesktopEngineConfigApi(),
        getDesktopEngineLogsApi(200),
        isExt ? Promise.resolve({ ok: true, pending: [] as PendingPairingItem[] }) : listPendingPairings(),
        isExt ? Promise.resolve({ ok: true, devices: [] as PairedDeviceView[] }) : listPairedDevices(),
      ]);

      if (cfgRes.status === 'fulfilled') {
        setEngineCfg(cfgRes.value.config);
        setWahaPortInput(String(cfgRes.value.config.wahaPort));
        setGowsPortInput(String(cfgRes.value.config.gowsPort));
      }
      if (logsRes.status === 'fulfilled') setLogs(logsRes.value.logs);
      if (pendingRes.status === 'fulfilled') setPendingPairings(pendingRes.value.pending);
      if (devicesRes.status === 'fulfilled') setPairedDevices(devicesRes.value.devices);
    } catch {
      setBackendReachable(false);
    } finally {
      setLoading(false);
    }
  }, [isExt]);

  useEffect(() => {
    void loadAllDesktopInfo();
  }, [loadAllDesktopInfo]);

  // Auto-retry every 2.5s while backend is unreachable (e.g. still booting on app launch)
  useEffect(() => {
    if (backendReachable !== false) return;
    const timer = setInterval(() => {
      void loadAllDesktopInfo();
    }, 2500);
    return () => clearInterval(timer);
  }, [backendReachable, loadAllDesktopInfo]);

  useEffect(() => {
    if (!backendReachable || !autoRefreshLogs) return;
    const timer = setInterval(() => {
      void Promise.allSettled([
        getDesktopStatus().then((r) => {
          setEngineStatus(r.engine);
          setDaemonState(r.daemon);
        }),
        getDesktopEngineLogsApi(200).then((r) => setLogs(r.logs)),
        ...(isExt ? [] : [listPendingPairings().then((r) => setPendingPairings(r.pending))]),
      ]);
    }, 4000);
    return () => clearInterval(timer);
  }, [backendReachable, autoRefreshLogs, isExt]);

  // Poll client-side pairing request until approved/rejected/expired
  useEffect(() => {
    if (!pairRequestId) return;
    const timer = setInterval(async () => {
      try {
        const res = await pollExtensionPairing(pairRequestId, pairTargetUrl);
        if (res.status === 'approved' && res.credentials) {
          setPairRequestId(null);
          setPairCode(null);
          setPairStatusMsg('Pairing berhasil! Konfigurasi GOWS otomatis tersimpan.');
          onSaveConfig({
            baseUrl: res.credentials.wahaUrl,
            apiKey: res.credentials.wahaApiKey,
            backendUrl: res.credentials.backendUrl,
            pairToken: res.credentials.pairToken,
            preferredEngine: 'GOWS',
            useProxy: false,
          });
          onShowToast('Berhasil terhubung ke Desktop WAHA + GOWS!', 'success');
          void loadAllDesktopInfo();
        } else if (res.status === 'rejected') {
          setPairRequestId(null);
          setPairCode(null);
          setPairStatusMsg('Permintaan pairing ditolak dari Desktop App.');
          onShowToast('Permintaan pairing ditolak oleh Desktop.', 'error');
        } else if (res.status === 'expired') {
          setPairRequestId(null);
          setPairCode(null);
          setPairStatusMsg('Kode pairing kedaluwarsa. Silakan ulangi.');
        }
      } catch {
        // retry on next tick
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [pairRequestId, pairTargetUrl, onSaveConfig, onShowToast, loadAllDesktopInfo]);

  const handleEngineControl = async (action: 'start' | 'stop' | 'restart') => {
    setActionBusy(action);
    try {
      const res = await controlDesktopEngine(action);
      setEngineStatus(res.status);
      onShowToast(
        action === 'start'
          ? `Engine WAHA GOWS status: ${res.status.state}`
          : action === 'stop'
          ? 'Engine WAHA GOWS dihentikan.'
          : 'Engine WAHA GOWS di-restart.',
        res.status.state === 'error' ? 'error' : 'success'
      );
      void loadAllDesktopInfo();
      onRefreshConnection();
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal mengontrol engine desktop.', 'error');
    } finally {
      setActionBusy(null);
    }
  };

  const handleSaveEngineConfig = async () => {
    if (!engineCfg) return;
    const parsedWahaPort = Number(wahaPortInput);
    const parsedGowsPort = Number(gowsPortInput);
    if (!Number.isInteger(parsedWahaPort) || parsedWahaPort < 1024 || parsedWahaPort > 65535) {
      onShowToast('Port WAHA REST harus berupa angka antara 1024 hingga 65535.', 'error');
      return;
    }
    if (!Number.isInteger(parsedGowsPort) || parsedGowsPort < 1024 || parsedGowsPort > 65535) {
      onShowToast('Port GOWS gRPC harus berupa angka antara 1024 hingga 65535.', 'error');
      return;
    }

    const payload: DesktopEngineConfigView = {
      ...engineCfg,
      wahaPort: parsedWahaPort,
      gowsPort: parsedGowsPort,
    };

    setActionBusy('saveCfg');
    try {
      const wasRunning = engineStatus?.state === 'running';
      const res = await saveDesktopEngineConfigApi(payload);
      setEngineCfg(res.config);
      setWahaPortInput(String(res.config.wahaPort));
      setGowsPortInput(String(res.config.gowsPort));
      let latestStatus = res.status;
      setEngineStatus(latestStatus);

      if (wasRunning) {
        const restartRes = await controlDesktopEngine('restart');
        latestStatus = restartRes.status;
        setEngineStatus(latestStatus);
      }

      onSaveConfig({
        baseUrl: `http://127.0.0.1:${res.config.wahaPort}`,
        apiKey: res.config.apiKey,
        preferredEngine: 'GOWS',
        useProxy: false,
      });
      onShowToast(
        wasRunning
          ? 'Konfigurasi Engine GOWS disimpan & engine di-restart otomatis.'
          : 'Konfigurasi Engine GOWS disimpan & disinkronkan.',
        latestStatus.state === 'error' ? 'error' : 'success'
      );
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal menyimpan konfigurasi.', 'error');
    } finally {
      setActionBusy(null);
    }
  };

  const handleApplyCredentialsToLocalUi = () => {
    if (!engineCfg) return;
    onSaveConfig({
      baseUrl: `http://127.0.0.1:${engineCfg.wahaPort}`,
      apiKey: engineCfg.apiKey,
      backendUrl: `http://127.0.0.1:${engineStatus?.backendPort || 3030}`,
      preferredEngine: 'GOWS',
      useProxy: false,
    });
    onShowToast('WAHA Center terhubung ke GOWS Lokal.', 'success');
  };

  const handleUseStandaloneLocalWaha = async () => {
    try {
      const cfgRes = await getDesktopEngineConfigApi();
      if (cfgRes?.ok && cfgRes.config?.apiKey) {
        const localUrl = cfgRes.wahaUrl || `http://127.0.0.1:${cfgRes.config.wahaPort}`;
        onSaveConfig({
          baseUrl: localUrl,
          apiKey: cfgRes.config.apiKey,
          preferredEngine: 'GOWS',
          useProxy: false,
        });
        onShowToast(`Endpoint & API Key WAHA GOWS disinkronkan ke ${localUrl}.`, 'success');
        return;
      }
    } catch {
      // Desktop backend not reachable; fall back to standalone default local WAHA URL
    }
    onSaveConfig({
      baseUrl: DEFAULT_WAHA_URL,
      preferredEngine: 'GOWS',
      useProxy: false,
    });
    onShowToast(`Endpoint WAHA GOWS diatur ke ${DEFAULT_WAHA_URL}.`, 'success');
  };

  const handleDownloadExtensionZip = async () => {
    setDownloadingZip(true);
    try {
      const ok = await downloadExtensionZip();
      if (ok) {
        onShowToast('Mengunduh gowa-studio-chrome-extension.zip...', 'success');
      } else {
        onShowToast(
          'Paket ZIP Ekstensi Chrome belum tersedia. Jalankan npm run build terlebih dahulu.',
          'error'
        );
      }
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal mengunduh ZIP Ekstensi Chrome.', 'error');
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleExtractExtension = async () => {
    setExtracting(true);
    try {
      const res = await extractDesktopExtensionZip(extractDir.trim() || undefined);
      setExtractedResult(res);
      onShowToast(`Ekstensi (${res.fileCount} berkas) diekstrak ke ${res.extractedDir}`, 'success');
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal mengekstrak Ekstensi Chrome.', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleStartClientPairing = async () => {
    setActionBusy('pair');
    setPairStatusMsg('');
    try {
      const res = await requestExtensionPairing(
        {
          deviceName: isExt ? 'GoWa Studio Chrome Extension' : 'GoWa Studio Web Client',
        },
        pairTargetUrl
      );
      setPairRequestId(res.requestId);
      setPairCode(res.code);
      setPairStatusMsg('Buka Desktop App GoWa Studio -> klik Setujui Pairing.');
    } catch (err: any) {
      onShowToast(
        err?.message || 'Tidak dapat menjangkau Desktop App di ' + pairTargetUrl,
        'error'
      );
    } finally {
      setActionBusy(null);
    }
  };

  const handleApprovePairing = async (reqId: string) => {
    try {
      const res = await approvePairingRequest(reqId);
      onShowToast(`Perangkat "${res.deviceName}" disetujui & terhubung.`, 'success');
      void loadAllDesktopInfo();
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal menyetujui pairing.', 'error');
    }
  };

  const handleRejectPairing = async (reqId: string) => {
    try {
      await rejectPairingRequest(reqId);
      onShowToast('Permintaan pairing ditolak.', 'info');
      void loadAllDesktopInfo();
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal menolak pairing.', 'error');
    }
  };

  const handleRevokeDevice = async (id: string) => {
    try {
      await revokePairedDevice(id);
      onShowToast('Akses ekstensi dicabut.', 'info');
      void loadAllDesktopInfo();
    } catch (err: any) {
      onShowToast(err?.message || 'Gagal mencabut perangkat.', 'error');
    }
  };

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      onShowToast(`${label} disalin ke clipboard.`, 'success');
    } catch {
      onShowToast(`Salin manual: ${txt}`, 'info');
    }
  };

  const filteredLogs = logs.filter((l) => logFilter === 'all' || l.source === logFilter);
  const badge = engineStatus ? STATE_BADGES[engineStatus.state] : STATE_BADGES.stopped;

  return (
    <div className="space-y-4">
      {/* Header card */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-500">
              {isTauri ? <Laptop className="w-5 h-5" /> : <Cpu className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Desktop Engine & Extension Connector (GOWS)
                </h3>
                {engineStatus && (
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${badge.badgeClass}`}
                  >
                    {badge.label}
                  </span>
                )}
                {isExt && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-400 border border-violet-500/30">
                    Mode Chrome Extension
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {backendReachable
                  ? `Transport: ${
                      engineStatus?.transportMode === 'tcp'
                        ? `Windows Native TCP (${engineStatus?.gowsEndpoint})`
                        : `Linux Unix Socket (${engineStatus?.gowsEndpoint})`
                    } • RAM bebas ${engineStatus?.system.freeMemoryMb ?? 0}/${
                      engineStatus?.system.totalMemoryMb ?? 0
                    } MB`
                  : 'Hubungkan Browser/Ekstensi ke Aplikasi Desktop Lokal (127.0.0.1) atau nyalakan backend desktop.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void loadAllDesktopInfo()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {backendReachable && (
              <>
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => void handleEngineControl('start')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
                >
                  {actionBusy === 'start' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  Start GOWS
                </button>
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => void handleEngineControl('restart')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50"
                >
                  {actionBusy === 'restart' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCw className="w-3.5 h-3.5" />
                  )}
                  Restart
                </button>
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => void handleEngineControl('stop')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600/90 hover:bg-rose-500 text-white disabled:opacity-50"
                >
                  {actionBusy === 'stop' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Square className="w-3.5 h-3.5" />
                  )}
                  Stop
                </button>
              </>
            )}
          </div>
        </div>

        {engineStatus?.lastError && (
          <div className="mt-3 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-400">
            {engineStatus.lastError}
          </div>
        )}

        {daemonState && (
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 p-2.5">
              <div className="text-zinc-500">Daemon 24/7</div>
              <div className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-500" />
                {daemonState.running ? 'Berjalan Aktif' : 'Standby'}
              </div>
            </div>
            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 p-2.5">
              <div className="text-zinc-500">Antrean Broadcast</div>
              <div className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                {daemonState.counts.scheduledBroadcasts} aktif / {daemonState.counts.broadcasts} total
              </div>
            </div>
            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 p-2.5">
              <div className="text-zinc-500">Status/Channel Terjadwal</div>
              <div className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                {daemonState.counts.scheduledPosts} jadwal
              </div>
            </div>
            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 p-2.5">
              <div className="text-zinc-500">Ekstensi Terhubung</div>
              <div className="font-semibold text-zinc-900 dark:text-zinc-100 mt-0.5">
                {pairedDevices.length} perangkat
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Standalone local WAHA GOWS (http://127.0.0.1:3000) quick hint when Desktop Backend is not running */}
      {!loading && backendReachable === false && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              Menjalankan WAHA GOWS Lokal Secara Mandiri ({DEFAULT_WAHA_URL})?
            </div>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Backend Desktop Hub (<code className="font-mono">127.0.0.1:3030</code>) saat ini tidak aktif (mencoba ulang otomatis tiap 2,5 detik).
              Jika Anda menjalankan WAHA GOWS langsung di <code className="font-mono">{DEFAULT_WAHA_URL}</code>{' '}
              (Docker atau binary native), hubungkan langsung dengan satu klik atau atur API Key di tab{' '}
              <strong>Pengaturan</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleUseStandaloneLocalWaha()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Pakai WAHA Lokal (3000)</span>
          </button>
        </div>
      )}

      {/* Section: 1-Klik Pairing Client (shown especially in Extension/Web or when Desktop unreachable) */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-violet-500 dark:text-violet-400" />
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
              1-Klik Pairing Chrome Extension ↔ Desktop App
            </h4>
          </div>
          {config.pairToken && (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/30">
              <ShieldCheck className="w-3 h-3" />
              Paired Token Tersimpan
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
          <div className="md:col-span-2">
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Alamat Backend Desktop Lokal
            </label>
            <input
              type="text"
              value={pairTargetUrl}
              onChange={(e) => setPairTargetUrl(e.target.value)}
              placeholder="http://127.0.0.1:3030"
              className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-mono"
            />
          </div>
          <button
            type="button"
            disabled={actionBusy === 'pair'}
            onClick={() => void handleStartClientPairing()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50"
          >
            {actionBusy === 'pair' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Link2 className="w-3.5 h-3.5" />
            )}
            Minta Pairing 1-Klik
          </button>
        </div>

        {pairCode && (
          <div className="p-3 rounded-lg border border-violet-500/30 bg-violet-500/10 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] text-violet-700 dark:text-violet-300">Kode Verifikasi Pairing Anda:</div>
              <div className="text-xl font-bold font-mono tracking-widest text-violet-950 dark:text-white">{pairCode}</div>
            </div>
            <div className="text-xs text-violet-800 dark:text-violet-200">{pairStatusMsg}</div>
          </div>
        )}
        {!pairCode && pairStatusMsg && (
          <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">{pairStatusMsg}</div>
        )}
      </div>

      {/* Section: Desktop side controls (when Desktop Backend reachable) */}
      {backendReachable && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Extension Distributor & Pending Approvals */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Chrome className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                Ekstensi Chrome Tertanam &amp; Daftar Perangkat
              </h4>
            </div>

            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={extractDir}
                  onChange={(e) => setExtractDir(e.target.value)}
                  placeholder="Folder tujuan (kosong = ~/GoWa-Studio-Chrome-Extension)"
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-mono"
                />
                <button
                  type="button"
                  disabled={extracting}
                  onClick={() => void handleExtractExtension()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
                >
                  {extracting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FolderOpen className="w-3.5 h-3.5" />
                  )}
                  Ekstrak Ekstensi
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                <span>Lalu buka chrome://extensions → Developer mode → Load unpacked.</span>
                <button
                  type="button"
                  disabled={downloadingZip}
                  onClick={() => void handleDownloadExtensionZip()}
                  className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline font-medium shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  {downloadingZip ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Download className="w-3 h-3" />
                  )}
                  Unduh ZIP
                </button>
              </div>
              {extractedResult && (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-800 dark:text-emerald-300 space-y-1">
                  <div>
                    Diekstrak ({extractedResult.fileCount} berkas, v{extractedResult.manifestVersion || '?'})
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] break-all">
                    <span>{extractedResult.extractedDir}</span>
                    <button
                      type="button"
                      onClick={() => void copyText(extractedResult.extractedDir, 'Path folder')}
                      className="p-1 rounded hover:bg-emerald-500/20"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Pending pairing requests */}
            {pendingPairings.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                  Permintaan Pairing Masuk ({pendingPairings.length})
                </div>
                {pendingPairings.map((p) => (
                  <div
                    key={p.requestId}
                    className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {p.deviceName}{' '}
                        <span className="font-mono text-amber-700 dark:text-amber-300 ml-1">PIN: {p.code}</span>
                      </div>
                      <div className="text-[11px] text-zinc-600 dark:text-zinc-400">{p.origin}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleApprovePairing(p.requestId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Setujui
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectPairing(p.requestId)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-700 hover:bg-zinc-600 text-white text-xs"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Paired devices list */}
            <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5">
              <div className="text-[11px] font-medium text-zinc-500">
                Perangkat Ekstensi Terhubung ({pairedDevices.length})
              </div>
              {pairedDevices.length === 0 ? (
                <div className="text-xs text-zinc-500 italic">Belum ada ekstensi yang dipairing.</div>
              ) : (
                pairedDevices.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{d.deviceName}</div>
                      <div className="text-[11px] text-zinc-500 truncate">{d.origin}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevokeDevice(d.id)}
                      className="inline-flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300 px-2 py-1 rounded hover:bg-rose-500/10"
                    >
                      <Unplug className="w-3 h-3" />
                      Cabut
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Desktop GOWS Engine Configuration */}
          {engineCfg && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  Konfigurasi Engine GOWS Lokal
                </h4>
                <button
                  type="button"
                  onClick={handleApplyCredentialsToLocalUi}
                  className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
                >
                  Terapkan ke Panel WAHA Ini →
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Port WAHA REST</label>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={wahaPortInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setWahaPortInput(raw);
                      const num = Number(raw);
                      if (Number.isInteger(num) && num >= 1024 && num <= 65535) {
                        setEngineCfg({ ...engineCfg, wahaPort: num });
                      }
                    }}
                    onBlur={() => {
                      const num = Number(wahaPortInput);
                      if (!Number.isInteger(num) || num < 1024 || num > 65535) {
                        setWahaPortInput(String(engineCfg.wahaPort));
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">
                    Port GOWS gRPC (Windows TCP)
                  </label>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={gowsPortInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setGowsPortInput(raw);
                      const num = Number(raw);
                      if (Number.isInteger(num) && num >= 1024 && num <= 65535) {
                        setEngineCfg({ ...engineCfg, gowsPort: num });
                      }
                    }}
                    onBlur={() => {
                      const num = Number(gowsPortInput);
                      if (!Number.isInteger(num) || num < 1024 || num > 65535) {
                        setGowsPortInput(String(engineCfg.gowsPort));
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">History Sync (Hari)</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={engineCfg.historySyncFullDays}
                    onChange={(e) =>
                      setEngineCfg({
                        ...engineCfg,
                        historySyncFullDays: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Proxy HTTP/SOCKS5</label>
                  <input
                    type="text"
                    value={engineCfg.upstreamProxyUrl}
                    onChange={(e) =>
                      setEngineCfg({ ...engineCfg, upstreamProxyUrl: e.target.value })
                    }
                    placeholder="Opsional: socks5://127.0.0.1:9050"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">WAHA API Key Lokal</label>
                <div className="flex gap-1.5">
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={engineCfg.apiKey}
                    onChange={(e) => setEngineCfg({ ...engineCfg, apiKey: e.target.value })}
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecrets((v) => !v)}
                    className="px-2 rounded-lg border border-zinc-200 dark:border-zinc-700"
                    title="Tampilkan / Sembunyikan API Key"
                  >
                    {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText(engineCfg.apiKey, 'API Key')}
                    className="px-2 rounded-lg border border-zinc-200 dark:border-zinc-700"
                    title="Salin API Key"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-xs pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={engineCfg.autoStartEngine}
                    onChange={(e) =>
                      setEngineCfg({ ...engineCfg, autoStartEngine: e.target.checked })
                    }
                    className="rounded border-zinc-600"
                  />
                  <span>Auto-Start WAHA + GOWS saat App dibuka</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={engineCfg.autoStartDaemon}
                    onChange={(e) =>
                      setEngineCfg({ ...engineCfg, autoStartDaemon: e.target.checked })
                    }
                    className="rounded border-zinc-600"
                  />
                  <span>Auto-Start Daemon 24/7</span>
                </label>
              </div>

              <button
                type="button"
                disabled={actionBusy === 'saveCfg'}
                onClick={() => void handleSaveEngineConfig()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                Simpan Konfigurasi Engine
              </button>
            </div>
          )}
        </div>
      )}

      {/* Live Engine Logs */}
      {backendReachable && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-200 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-semibold">Live Console Engine (GOWS + WAHA)</span>
              <span className="text-[11px] text-zinc-500">({filteredLogs.length} baris)</span>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              {(['all', 'gows', 'waha', 'manager'] as const).map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setLogFilter(src)}
                  className={`px-2 py-0.5 rounded ${
                    logFilter === src ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {src.toUpperCase()}
                </button>
              ))}
              <label className="inline-flex items-center gap-1 text-zinc-400 cursor-pointer ml-1">
                <input
                  type="checkbox"
                  checked={autoRefreshLogs}
                  onChange={(e) => setAutoRefreshLogs(e.target.checked)}
                />
                Auto
              </label>
              <button
                type="button"
                onClick={() => {
                  void clearDesktopEngineLogsApi().then(() => setLogs([]));
                }}
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-rose-400"
                title="Bersihkan Log"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto font-mono text-[11px] leading-relaxed bg-black/50 rounded-lg p-2.5 space-y-0.5 border border-zinc-800">
            {filteredLogs.length === 0 ? (
              <div className="text-zinc-500 italic">Belum ada output log engine...</div>
            ) : (
              filteredLogs.map((l) => (
                <div key={l.id} className="break-words">
                  <span className="text-zinc-500">{l.timestamp.slice(11, 19)} </span>
                  <span
                    className={
                      l.source === 'gows'
                        ? 'text-cyan-400'
                        : l.source === 'waha'
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }
                  >
                    [{l.source}]
                  </span>{' '}
                  <span className={l.level === 'error' ? 'text-rose-400' : 'text-zinc-200'}>
                    {l.message}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
