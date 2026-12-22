import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Tv, 
  X, 
  Play, 
  Square, 
  RotateCw, 
  Zap, 
  Clock, 
  Info,
  ExternalLink,
  ArrowUp,
  ArrowDown,
  Eye,
  ShieldCheck
} from 'lucide-react';

declare const chrome: any;

interface TabItem {
  id: number;
  title: string;
  url: string;
  favIconUrl?: string;
  isRestricted?: boolean;
  active?: boolean;
}

interface TabRevolverModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const DURATION_PRESETS = [5, 10, 15, 30, 60];

export const TabRevolverModal: React.FC<TabRevolverModalProps> = ({
  isOpen,
  onClose,
  onShowToast
}) => {
  const [tabs, setTabs] = useState<TabItem[]>([]);
  const [selectedTabIds, setSelectedTabIds] = useState<number[]>([]);
  const [intervalSeconds, setIntervalSeconds] = useState<number>(10);
  const [autoReload, setAutoReload] = useState<boolean>(true);
  const [warmUpBeforeStart, setWarmUpBeforeStart] = useState<boolean>(true);
  const [forceLockFullscreen, setForceLockFullscreen] = useState<boolean>(true);
  const [isRotating, setIsRotating] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [currentWindowId, setCurrentWindowId] = useState<number | null>(null);
  const [hasTabsPermission, setHasTabsPermission] = useState<boolean | null>(null);
  const [isRequestingPermission, setIsRequestingPermission] = useState<boolean>(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  // Check if running in real Chrome extension context
  const isExtension =
    typeof window !== 'undefined' &&
    typeof chrome !== 'undefined' &&
    Boolean(chrome.runtime?.id || (chrome.tabs && chrome.windows));

  const isRestrictedUrl = (url: string) => {
    if (!url) return false;
    return url.startsWith('chrome://') || 
           url.startsWith('chrome-extension://') || 
           url.startsWith('edge://') || 
           url.startsWith('about:') || 
           url.startsWith('devtools://');
  };

  // Fetch tabs in current window (checking optional 'tabs' permission first)
  const loadTabsAndState = useCallback(async (preserveOrder = false): Promise<{ windowId: number | null; tabs: TabItem[] } | null> => {
    if (isExtension) {
      if (chrome.permissions?.contains) {
        try {
          const granted = Boolean(await chrome.permissions.contains({ permissions: ['tabs'] }));
          if (!isMountedRef.current) return null;
          setHasTabsPermission(granted);
          if (!granted) {
            setTabs([]);
            setSelectedTabIds([]);
            setIsRotating(false);
            return null;
          }
        } catch {
          if (!isMountedRef.current) return null;
          setHasTabsPermission(false);
          setTabs([]);
          setSelectedTabIds([]);
          setIsRotating(false);
          return null;
        }
      } else {
        setHasTabsPermission(true);
      }

      try {
        const currentWin = await chrome.windows.getCurrent({ populate: true });
        if (!isMountedRef.current) return null;
        const winId: number | null = currentWin && currentWin.id ? currentWin.id : null;
        if (winId !== null) {
          setCurrentWindowId(winId);
        }

        const rawTabs = currentWin?.tabs || [];
        const formatted: TabItem[] = rawTabs.map((t: any) => ({
          id: t.id || 0,
          title: t.title || 'Tab Tanpa Judul',
          url: t.url || '',
          favIconUrl: t.favIconUrl,
          isRestricted: isRestrictedUrl(t.url || ''),
          active: Boolean(t.active)
        })).filter((t: TabItem) => t.id !== 0);

        setTabs(prev => {
          if (!preserveOrder || prev.length === 0) return formatted;
          // Preserve custom user ordering for existing tabs
          const prevOrderIds = prev.map(p => p.id);
          return [...formatted].sort((a, b) => {
            const idxA = prevOrderIds.indexOf(a.id);
            const idxB = prevOrderIds.indexOf(b.id);
            if (idxA === -1 && idxB === -1) return 0;
            if (idxA === -1) return 1;
            if (idxB === -1) return -1;
            return idxA - idxB;
          });
        });

        // Fetch state from background worker
        chrome.runtime.sendMessage({ action: 'GET_STATE' }, (response: any) => {
          if (!isMountedRef.current || chrome.runtime.lastError) {
            return;
          }
          if (response && response.success && response.state) {
            const st = response.state;
            const rotating = !!(st.isRotating && (!st.activeWindowId || st.activeWindowId === winId));
            setIsRotating(rotating);

            if (st.intervalSeconds) setIntervalSeconds(st.intervalSeconds);
            if (st.autoReload !== undefined) setAutoReload(st.autoReload);
            if (st.warmUpBeforeStart !== undefined) setWarmUpBeforeStart(st.warmUpBeforeStart);
            if (st.forceLockFullscreen !== undefined) setForceLockFullscreen(st.forceLockFullscreen);

            if (st.tabIds && st.tabIds.length > 0) {
              setSelectedTabIds(st.tabIds);
            } else if (!preserveOrder) {
              setSelectedTabIds(formatted.filter(t => !t.isRestricted).map(t => t.id));
            }
          } else if (!preserveOrder) {
            setSelectedTabIds(formatted.filter(t => !t.isRestricted).map(t => t.id));
          }
        });

        return { windowId: winId, tabs: formatted };
      } catch (err) {
        console.warn('Gagal membaca tabs dari window:', err);
        return null;
      }
    } else if (!preserveOrder) {
      setHasTabsPermission(false);
      setTabs([]);
      setSelectedTabIds([]);
      setIsRotating(false);
    }
    return null;
  }, [isExtension]);

  useEffect(() => {
    if (!isOpen) return;
    loadTabsAndState(false);
    if (!isExtension) return;
    const interval = setInterval(() => loadTabsAndState(true), 3000);
    return () => clearInterval(interval);
  }, [isOpen, isExtension, loadTabsAndState]);

  const handleRequestTabsPermission = async () => {
    if (!isExtension) return;
    if (!chrome.permissions?.request) {
      setHasTabsPermission(true);
      await loadTabsAndState(false);
      return;
    }

    setIsRequestingPermission(true);
    try {
      const granted = Boolean(await chrome.permissions.request({ permissions: ['tabs'] }));
      if (!isMountedRef.current) return;
      setHasTabsPermission(granted);
      if (granted) {
        onShowToast?.('Akses tab diizinkan! Memuat daftar tab aktif...', 'success');
        await loadTabsAndState(false);
      } else {
        onShowToast?.(
          'Izin akses tab belum diberikan. Tab Revolver memerlukan izin opsional "tabs" untuk membaca & merotasi tab.',
          'info'
        );
      }
    } catch (err: any) {
      if (isMountedRef.current) {
        onShowToast?.(`Gagal meminta izin akses tab: ${err?.message || 'Unknown error'}`, 'error');
      }
    } finally {
      if (isMountedRef.current) {
        setIsRequestingPermission(false);
      }
    }
  };

  // Handle Tab Toggle
  const handleToggleTab = (tabId: number) => {
    if (isRotating) return;
    setSelectedTabIds(prev => 
      prev.includes(tabId) ? prev.filter(id => id !== tabId) : [...prev, tabId]
    );
  };

  // Move tab up/down in rotation order
  const handleMoveTab = (index: number, direction: 'up' | 'down', e: React.MouseEvent) => {
    e.stopPropagation();
    if (isRotating) return;
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= tabs.length) return;

    const updated = [...tabs];
    const [moved] = updated.splice(index, 1);
    updated.splice(targetIdx, 0, moved);
    setTabs(updated);
  };

  // Focus/Preview a specific tab
  const handleFocusTab = async (tab: TabItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isExtension) {
      try {
        await chrome.tabs.update(tab.id, { active: true });
        onShowToast?.(`Beralih ke tab: ${tab.title}`, 'info');
      } catch {}
    } else {
      window.open(tab.url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleSelectAll = () => {
    if (isRotating) return;
    const allValid = tabs.filter(t => !t.isRestricted).map(t => t.id);
    setSelectedTabIds(allValid);
  };

  const handleDeselectAll = () => {
    if (isRotating) return;
    setSelectedTabIds([]);
  };

  // Start Fullscreen Rotation preserving user's visual tab sequence
  const handleStartRotation = async () => {
    if (!isExtension) {
      onShowToast?.('Tab Revolver membutuhkan Ekstensi Chrome GoWa Studio agar dapat mengontrol tab browser.', 'error');
      return;
    }

    let effectiveWindowId = currentWindowId;
    let orderedSelectedIds = tabs
      .filter(t => !t.isRestricted && selectedTabIds.includes(t.id))
      .map(t => t.id);

    if (chrome.permissions?.request) {
      let alreadyGranted = false;
      if (hasTabsPermission === true) {
        try {
          alreadyGranted = chrome.permissions.contains
            ? Boolean(await chrome.permissions.contains({ permissions: ['tabs'] }))
            : true;
        } catch {
          alreadyGranted = false;
        }
      }

      if (!alreadyGranted) {
        setIsRequestingPermission(true);
        let granted = false;
        try {
          granted = Boolean(await chrome.permissions.request({ permissions: ['tabs'] }));
        } catch (err: any) {
          if (isMountedRef.current) {
            setIsRequestingPermission(false);
            onShowToast?.(`Gagal meminta izin akses tab: ${err?.message || 'Unknown error'}`, 'error');
          }
          return;
        }
        if (!isMountedRef.current) return;
        setIsRequestingPermission(false);
        setHasTabsPermission(granted);

        if (!granted) {
          onShowToast?.(
            'Izin akses tab diperlukan untuk menjalankan Tab Revolver. Klik "Izinkan Akses Tab untuk Tab Revolver" untuk mengaktifkan.',
            'error'
          );
          return;
        }

        const loaded = await loadTabsAndState(false);
        if (!isMountedRef.current) return;
        if (loaded) {
          effectiveWindowId = loaded.windowId;
          if (orderedSelectedIds.length === 0) {
            orderedSelectedIds = loaded.tabs
              .filter(t => !t.isRestricted)
              .map(t => t.id);
          }
        }
      }
    }

    if (orderedSelectedIds.length === 0) {
      onShowToast?.('Pilih minimal 1 tab untuk dirotasi!', 'error');
      return;
    }

    setIsLoading(true);
    try {
      const config = {
        windowId: effectiveWindowId,
        tabIds: orderedSelectedIds,
        intervalSeconds: Math.max(3, intervalSeconds),
        autoReload,
        warmUpBeforeStart,
        forceLockFullscreen
      };

      chrome.runtime.sendMessage({ action: 'START_ROTATION', config }, (response: any) => {
        if (!isMountedRef.current) return;
        setIsLoading(false);
        if (chrome.runtime.lastError) {
          onShowToast?.(`Gagal memulai: ${chrome.runtime.lastError.message}`, 'error');
          return;
        }
        if (response && response.success) {
          setIsRotating(true);
          onShowToast?.(`Rotasi fullscreen aktif untuk ${orderedSelectedIds.length} tab!`, 'success');
          onClose();
        } else {
          onShowToast?.(`Gagal: ${response?.error || 'Unknown error'}`, 'error');
        }
      });
    } catch (e: any) {
      if (isMountedRef.current) {
        setIsLoading(false);
        onShowToast?.(`Error: ${e.message}`, 'error');
      }
    }
  };

  // Stop Fullscreen Rotation
  const handleStopRotation = async () => {
    if (!isExtension) {
      setIsRotating(false);
      return;
    }
    setIsLoading(true);
    chrome.runtime.sendMessage({ action: 'STOP_ROTATION' }, (response: any) => {
      if (!isMountedRef.current) return;
      setIsLoading(false);
      if (chrome.runtime.lastError) {
        onShowToast?.(`Gagal menghentikan: ${chrome.runtime.lastError.message}`, 'error');
        return;
      }
      if (response && response.success) {
        setIsRotating(false);
        onShowToast?.('Rotasi tab dihentikan. Window dipulihkan ke ukuran semula.', 'info');
      }
    });
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Seamless Fullscreen Tab Revolver"
      onClick={onClose}
    >
      <div
        className="bg-[#12141A] border border-[#272B35] text-zinc-100 rounded-xl shadow-2xl w-full max-w-lg flex flex-col overflow-hidden max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#232731] flex items-center justify-between bg-[#161820]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400">
              <Tv className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-sm text-white">Seamless Fullscreen Tab Revolver</h3>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-950/80 text-purple-300 border border-purple-700/50">
                  MV3 KIOSK
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">Rotasi tab otomatis tanpa white-flash dengan window fullscreen lock</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 custom-scrollbar">
          {/* Status Banner */}
          <div className="bg-[#181B24] border border-[#2B303C] rounded-lg p-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="relative flex items-center justify-center">
                <span className={`w-2.5 h-2.5 rounded-full ${isRotating ? 'bg-emerald-400 shadow-[0_0_10px_#10b981]' : 'bg-zinc-500'}`} />
                {isRotating && (
                  <span className="absolute w-4 h-4 rounded-full bg-emerald-400/40 animate-ping" />
                )}
              </div>
              <div>
                <div className="text-xs font-bold tracking-wide">
                  {isRotating ? (
                    <span className="text-emerald-400">STATUS: BERJALAN (FULLSCREEN LOCK)</span>
                  ) : (
                    <span className="text-zinc-300">STATUS: IDLE / SIAP ROTASI</span>
                  )}
                </div>
                <div className="text-[10px] text-zinc-400">
                  {isRotating 
                    ? `Sedang me-rotasi ${selectedTabIds.length} tab setiap ${intervalSeconds} detik` 
                    : 'Pilih & urutkan tab, atur durasi, lalu klik Start'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 bg-black/40 border border-white/10 px-2 py-1 rounded-md text-[10px] text-zinc-300 font-mono shrink-0">
              <span className="text-zinc-500">Hotkey:</span>
              <kbd className="font-bold text-purple-300">Alt+Shift+R</kbd>
            </div>
          </div>

          {/* Tab Checklist Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
              <div className="flex items-center gap-1.5">
                <span>Daftar & Urutan Tab</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-300 border border-zinc-700">
                  {selectedTabIds.length} / {tabs.filter(t => !t.isRestricted).length} Terpilih
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => loadTabsAndState(false)}
                  title="Segarkan daftar tab"
                  className="text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
                {!isRotating && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="text-purple-400 hover:text-purple-300 font-medium hover:underline cursor-pointer"
                    >
                      Pilih Semua
                    </button>
                    <span className="text-zinc-600">·</span>
                    <button
                      type="button"
                      onClick={handleDeselectAll}
                      className="text-zinc-400 hover:text-zinc-300 hover:underline cursor-pointer"
                    >
                      Batal
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="bg-[#15171F] border border-[#252934] rounded-lg max-h-52 overflow-y-auto divide-y divide-[#20242E]">
              {!isExtension ? (
                <div className="p-5 text-center space-y-1.5">
                  <div className="text-xs font-semibold text-amber-300">
                    Memerlukan Ekstensi Chrome GoWa Studio
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Kontrol rotasi tab &amp; kunci layar penuh menggunakan Chrome Tabs/Windows API. Buka GoWa Studio lewat Side Panel Ekstensi Chrome untuk menampilkan tab aktif di jendela ini.
                  </p>
                </div>
              ) : hasTabsPermission === false ? (
                <div className="p-4 text-center space-y-2.5 bg-amber-950/20">
                  <div className="w-9 h-9 mx-auto rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-amber-300">
                      Izin Akses Tab Opsional Diperlukan
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-relaxed max-w-sm mx-auto">
                      Demi privasi minimal, GoWa Studio tidak membaca daftar tab secara otomatis. Berikan izin opsional <code className="px-1 py-0.5 rounded bg-black/40 border border-white/10 text-amber-300 font-mono text-[10px]">tabs</code> agar Tab Revolver dapat menampilkan dan merotasi tab di jendela ini.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleRequestTabsPermission}
                    disabled={isRequestingPermission}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-60 text-white font-semibold text-xs shadow-sm transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {isRequestingPermission
                        ? 'Meminta Izin Akses Tab...'
                        : 'Izinkan Akses Tab untuk Tab Revolver'}
                    </span>
                  </button>
                </div>
              ) : hasTabsPermission === null ? (
                <div className="p-4 text-center text-xs text-zinc-400">
                  Memeriksa izin akses tab...
                </div>
              ) : tabs.length === 0 ? (
                <div className="p-4 text-center text-xs text-zinc-500">
                  Tidak ada tab yang terdeteksi
                </div>
              ) : (
                tabs.map((tab, idx) => {
                  const isChecked = selectedTabIds.includes(tab.id);
                  const disabled = !!tab.isRestricted || isRotating;

                  return (
                    <div
                      key={tab.id}
                      onClick={() => !disabled && handleToggleTab(tab.id)}
                      className={`px-3 py-2 flex items-center gap-2.5 transition-colors text-xs ${
                        disabled 
                          ? 'opacity-40 cursor-not-allowed bg-black/20' 
                          : 'hover:bg-[#1C1F2A] cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked && !tab.isRestricted}
                        disabled={disabled}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => !disabled && handleToggleTab(tab.id)}
                        className="rounded border-zinc-700 text-emerald-500 focus:ring-0 focus:ring-offset-0 cursor-pointer accent-emerald-500 shrink-0"
                        aria-label={`Pilih tab ${tab.title}`}
                      />

                      <div className="w-4 h-4 shrink-0 flex items-center justify-center">
                        {tab.favIconUrl ? (
                          <img
                            src={tab.favIconUrl}
                            alt=""
                            className="w-3.5 h-3.5 rounded-xs object-cover"
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <ExternalLink className="w-3.5 h-3.5 text-zinc-500" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-zinc-200 truncate flex items-center gap-1.5">
                          <span className="truncate">{tab.title}</span>
                          {tab.active && (
                            <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-950 text-emerald-400 border border-emerald-800/50 shrink-0">
                              Aktif
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-zinc-500 truncate">
                          {tab.url}
                        </div>
                      </div>

                      {tab.isRestricted ? (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-500 border border-zinc-700 shrink-0">
                          Restricted
                        </span>
                      ) : (
                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {!isRotating && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => handleMoveTab(idx, 'up', e)}
                                disabled={idx === 0}
                                title="Geser urutan ke atas"
                                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleMoveTab(idx, 'down', e)}
                                disabled={idx === tabs.length - 1}
                                title="Geser urutan ke bawah"
                                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={(e) => handleFocusTab(tab, e)}
                            title="Lihat / fokus ke tab ini"
                            className="p-1 rounded hover:bg-purple-500/20 text-zinc-400 hover:text-purple-300 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Settings Section */}
          <div className="bg-[#15171F] border border-[#252934] rounded-lg p-3.5 space-y-3">
            <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
              <Zap className="w-3 h-3 text-amber-400" />
              <span>Pengaturan & Performa Zero-Latency</span>
            </div>

            {/* Rotation Interval + Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <label className="text-xs font-medium text-zinc-200 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-400" />
                    <span>Durasi Per Tab (Detik)</span>
                  </label>
                  <p className="text-[10px] text-zinc-500">Waktu tayang setiap halaman sebelum berpindah (Min. 3 detik)</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={3}
                    max={3600}
                    value={intervalSeconds}
                    disabled={isRotating}
                    onChange={(e) => setIntervalSeconds(Math.max(3, parseInt(e.target.value) || 3))}
                    className="w-20 px-2.5 py-1.5 bg-[#1C1F2A] border border-[#2D3342] rounded-md text-xs text-white text-center font-mono focus:outline-hidden focus:border-purple-500"
                  />
                  <span className="text-xs text-zinc-400 font-mono">detik</span>
                </div>
              </div>

              {!isRotating && (
                <div className="flex items-center gap-1.5 pt-0.5">
                  <span className="text-[10px] text-zinc-500 mr-1">Preset Cepat:</span>
                  {DURATION_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setIntervalSeconds(sec)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer border ${
                        intervalSeconds === sec
                          ? 'bg-purple-600/30 border-purple-500 text-purple-200 font-bold'
                          : 'bg-[#1C1F2A] border-[#2A2F3D] text-zinc-400 hover:text-white'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#232731] space-y-2.5">
              {/* Pre-Reload Checkbox */}
              <label className="flex items-start gap-2.5 cursor-pointer group">
                <input
                  type="checkbox"
                  checked={autoReload}
                  disabled={isRotating}
                  onChange={(e) => setAutoReload(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-700 text-emerald-500 focus:ring-0 accent-emerald-500"
                />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-200 group-hover:text-white">
                    Pre-reload tab di background (Lookahead Refresh)
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    Muat ulang tab giliran berikutnya di background agar sudah 100% siap dan bebas white-flash
                  </div>
                </div>
              </label>

              {/* Warm-Up Checkbox */}
              <label className="flex items-start gap-2.5 cursor-pointer group">
                <input
                  type="checkbox"
                  checked={warmUpBeforeStart}
                  disabled={isRotating}
                  onChange={(e) => setWarmUpBeforeStart(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-700 text-emerald-500 focus:ring-0 accent-emerald-500"
                />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-200 group-hover:text-white">
                    Warm-up tab sebelum mulai (GPU Texture Pre-Cache)
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    Aktifkan setiap tab selama 400ms sebelum rotasi untuk memuat tekstur ke VRAM memori
                  </div>
                </div>
              </label>

              {/* Force Fullscreen Checkbox */}
              <label className="flex items-start gap-2.5 cursor-pointer group">
                <input
                  type="checkbox"
                  checked={forceLockFullscreen}
                  disabled={isRotating}
                  onChange={(e) => setForceLockFullscreen(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-700 text-emerald-500 focus:ring-0 accent-emerald-500"
                />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-200 group-hover:text-white">
                    Force lock fullscreen tingkat OS / Window
                  </div>
                  <div className="text-[10px] text-zinc-400">
                    Gunakan Native Window Fullscreen (setara F11) dan otomatis paksa kembali jika terlepas
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Informational Notice */}
          <div className="bg-purple-950/20 border border-purple-800/30 rounded-lg p-2.5 flex items-start gap-2 text-[11px] text-purple-200">
            <Info className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-medium text-purple-300">Memory Lock & Anti-Discard:</span> Ekstensi ini secara otomatis mengunci tab yang dipilih agar tidak dibekukan oleh Chrome Memory Saver selama rotasi berjalan.
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-[#232731] bg-[#161820] flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-xs text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            Tutup
          </button>

          {isRotating ? (
            <button
              type="button"
              onClick={handleStopRotation}
              disabled={isLoading}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-xs flex items-center gap-2 shadow-lg shadow-red-950/50 transition-all cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>{isLoading ? 'Menghentikan...' : 'Stop & Exit Fullscreen'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartRotation}
              disabled={!isExtension || isLoading || isRequestingPermission || (hasTabsPermission !== false && selectedTabIds.length === 0)}
              className="px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs flex items-center gap-2 shadow-lg shadow-emerald-950/50 transition-all cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>
                {isRequestingPermission
                  ? 'Meminta Izin...'
                  : isLoading
                    ? 'Menyiapkan...'
                    : 'Start Fullscreen Rotate'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
