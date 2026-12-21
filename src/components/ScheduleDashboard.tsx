import React, { useState, useMemo, useEffect, useRef, useDeferredValue, useCallback } from 'react';
import { createPortal } from 'react-dom';

const renderModalPortal = (node: React.ReactNode): React.ReactNode =>
  typeof document !== 'undefined' ? createPortal(node, document.body) : node;
import {
  
  BranchScheduleData,
  ClassScheduleRow,
  ParsedScheduleCell,
  AppThemeMode,
  JENJANG_MAP,
  SUBJECT_MASTER_MAP,
  SYLLABUS_SMT1_TARGETS,
  parseScheduleCell,
  getBranchDayTimes,
  getStoredTheme,
  setStoredTheme,
  applyThemeToDocument,
  THEME_CHANGE_EVENT,
} from '../utils/semesterScheduleEngine';
import {
  ALLOWED_SYNC_INTERVALS,
  DEFAULT_SCHEDULE_GID,
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SPREADSHEET_URL,
  DEFAULT_SYNC_INTERVAL_SECONDS,
  ScheduleSyncError,
  ScheduleSyncState,
  getScheduleSyncSnapshot,
  parseGoogleSheetTarget,
  useScheduleSheetSync,
} from '../utils/scheduleSheetSync';
import { getLocalDateString } from '../utils/security';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  renderScheduleStoryPng,
  buildClassGroupBroadcast,
  buildTeacherDayBroadcast,
  buildTeacherWeekBroadcast,
  ScheduleStorySession,
  ClassGroupBroadcastDay,
  TeacherWeekBroadcastDay,
} from '../utils/scheduleStoryExport';

function triggerScheduleBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 10000);
}
import { sendWahaMessage } from '../utils/wahaClient';
import {
  Calendar,
  Clock,
  MapPin,
  Search,
  Copy,
  Check,
  X,
  MessageCircle,
  Share2,
  FileSpreadsheet,
  RotateCcw,
  BookOpen,
  Grid,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  LayoutList,
  ExternalLink,
  AlertTriangle,
  Phone,
  MessageSquare,
  Eye,
  EyeOff,
  Award,
  BarChart3,
  Sun,
  Moon,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  RefreshCw,
  Database,
  WifiOff,
  Loader2,
  Info,
  Download,
  Printer,
} from 'lucide-react';

interface ScheduleDashboardProps {
  onShowToast: (message: string, type?: 'success' | 'info' | 'error') => void;
  isSidebarCompact?: boolean;
  onOpenTasksAlarms?: () => void;
}

type DashboardTabMode = 'spreadsheet' | 'cards' | 'teachers' | 'realisasi';
type CellDisplayStyle = 'readable' | 'code' | 'compact';

function formatSyncIntervalShort(seconds: number): string {
  if (seconds < 60) return `${seconds} dtk`;
  if (seconds % 60 === 0) return `${seconds / 60} mnt`;
  return `${seconds} dtk`;
}

function formatClockHHMMSS(timestampMs?: number): string {
  if (!timestampMs) return '--:--:--';
  const d = new Date(timestampMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

interface SpreadsheetSourceModalProps {
  isOpen: boolean;
  onClose: () => void;
  isLight: boolean;
  syncState: ScheduleSyncState;
  onApplyConfig: (partial: {
    spreadsheetInput?: string;
    autoSyncEnabled?: boolean;
    intervalSeconds?: number;
  }) => Promise<{ ok: boolean; error?: ScheduleSyncError }>;
  onResetDefault: () => Promise<void>;
  onShowToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

const SpreadsheetSourceModalContent: React.FC<Omit<SpreadsheetSourceModalProps, 'isOpen'>> = ({
  onClose,
  isLight,
  syncState,
  onApplyConfig,
  onResetDefault,
  onShowToast,
}) => {
  const [urlInput, setUrlInput] = useState<string>(syncState.config.spreadsheetUrl);
  const [autoSyncDraft, setAutoSyncDraft] = useState<boolean>(syncState.config.autoSyncEnabled);
  const [intervalDraft, setIntervalDraft] = useState<number>(syncState.config.intervalSeconds);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);

  const parsedPreview = useMemo(() => {
    const trimmed = urlInput.trim();
    if (!trimmed) return null;
    return parseGoogleSheetTarget(trimmed);
  }, [urlInput]);

  const handleToggleAutoSync = async () => {
    const nextVal = !autoSyncDraft;
    setAutoSyncDraft(nextVal);
    await onApplyConfig({ autoSyncEnabled: nextVal });
    onShowToast(
      nextVal
        ? `Auto-Sync diaktifkan (setiap ${formatSyncIntervalShort(intervalDraft)}).`
        : 'Auto-Sync dinonaktifkan (mode sinkron manual).',
      'info'
    );
  };

  const handleSelectInterval = async (seconds: number) => {
    setIntervalDraft(seconds);
    await onApplyConfig({ intervalSeconds: seconds });
    if (autoSyncDraft) {
      onShowToast(`Interval Auto-Sync diubah ke ${formatSyncIntervalShort(seconds)}.`, 'info');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isResetting) return;
    setFormError(null);

    const parsed = parseGoogleSheetTarget(urlInput);
    if ('errorCode' in parsed) {
      setFormError(parsed.message);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await onApplyConfig({
        spreadsheetInput: urlInput,
        autoSyncEnabled: autoSyncDraft,
        intervalSeconds: intervalDraft,
      });
      if (!res.ok && res.error) {
        setFormError(res.error.message);
        onShowToast(res.error.message, 'error');
        return;
      }
      onShowToast('Sumber spreadsheet berhasil diperbarui dan disinkronkan.', 'success');
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = async () => {
    if (isSubmitting || isResetting) return;
    setFormError(null);
    setIsResetting(true);
    try {
      setUrlInput(DEFAULT_SPREADSHEET_URL);
      setAutoSyncDraft(true);
      setIntervalDraft(DEFAULT_SYNC_INTERVAL_SECONDS);
      await onResetDefault();
      const latest = getScheduleSyncSnapshot();
      if (latest.error) {
        setFormError(latest.error.message);
        onShowToast(latest.error.message, 'error');
      } else if (!DEFAULT_SPREADSHEET_ID) {
        onShowToast('Konfigurasi sumber spreadsheet dikosongkan.', 'info');
      } else {
        onShowToast('Sumber spreadsheet dikembalikan ke default dan disinkronkan.', 'success');
      }
    } finally {
      setIsResetting(false);
    }
  };

  const activeErrorMessage = formError || syncState.error?.message || null;
  const activeDataset = syncState.dataset;

  return renderModalPortal(
    <div
      className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-modal-title"
      id="spreadsheet-source-dialog"
      data-schedule-subdialog="true"
    >
      <div
        className={`border rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl ${
          isLight
            ? 'bg-white border-slate-300 text-slate-900'
            : 'bg-[#141822] border-[#293042] text-zinc-100'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#181D29] border-[#262D40]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`p-1.5 rounded-lg border shrink-0 ${
                isLight
                  ? 'bg-blue-50 border-blue-200 text-blue-600'
                  : 'bg-blue-500/15 border-blue-500/30 text-blue-300'
              }`}
            >
              <Database className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="source-modal-title"
                className={`text-sm font-bold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}
              >
                Sumber Spreadsheet Google Sheets
              </h3>
              <p className={`text-[11px] truncate ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                Atur URL spreadsheet, sinkronisasi otomatis, dan metadata aktif
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan sumber spreadsheet"
            className={`p-1.5 rounded-lg cursor-pointer transition-colors shrink-0 ${
              isLight
                ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-auto min-h-0 flex flex-col overflow-hidden">
          <div className="flex-auto min-h-0 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
          {/* Input URL / ID */}
          <div className="space-y-1.5">
            <label
              htmlFor="input-spreadsheet-source"
              className={`block text-xs font-bold ${isLight ? 'text-slate-800' : 'text-zinc-200'}`}
            >
              URL atau ID Google Spreadsheet
            </label>
            <input
              id="input-spreadsheet-source"
              type="text"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="https://docs.google.com/spreadsheets/d/... atau ID sheet"
              className={`w-full px-3 py-2 rounded-xl border text-xs font-mono focus:outline-none focus:border-blue-500 ${
                isLight
                  ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'
                  : 'bg-[#0F1219] border-[#2B3347] text-white placeholder-zinc-500'
              }`}
            />
            {parsedPreview && 'spreadsheetId' in parsedPreview && (
              <div
                className={`text-[11px] flex items-center gap-1.5 font-mono ${
                  isLight ? 'text-emerald-700' : 'text-emerald-300'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  ID: {parsedPreview.spreadsheetId}
                  {parsedPreview.preferredGid ? ` • gid=${parsedPreview.preferredGid}` : ''}
                </span>
              </div>
            )}
            {parsedPreview && 'errorCode' in parsedPreview && urlInput.trim().length > 0 && (
              <div
                className={`text-[11px] flex items-start gap-1.5 ${
                  isLight ? 'text-rose-700' : 'text-rose-300'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{parsedPreview.message}</span>
              </div>
            )}
            <div className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              {DEFAULT_SPREADSHEET_ID ? (
                <>
                  Default sheet ID:{' '}
                  <code className={`font-mono select-all ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                    {DEFAULT_SPREADSHEET_ID}
                  </code>
                </>
              ) : (
                'Tempel tautan Google Sheets publik (Siapa saja yang memiliki link -> Pelihat) untuk sinkronisasi jadwal otomatis.'
              )}
            </div>
          </div>

          {/* Active Error Message Box */}
          {activeErrorMessage && (
            <div
              role="alert"
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                isLight
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-rose-500/10 border-rose-500/35 text-rose-200'
              }`}
            >
              <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${isLight ? 'text-rose-600' : 'text-rose-400'}`} />
              <div className="min-w-0 space-y-1">
                <div className="font-semibold">Sinkronisasi Terkendala</div>
                <p className="leading-relaxed break-words">{activeErrorMessage}</p>
              </div>
            </div>
          )}

          {/* Auto-Sync Switch & Interval */}
          <div
            className={`p-3 rounded-xl border space-y-3 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#181D29] border-[#262D40]'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className={`text-xs font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  Auto-Sync Real-Time
                </div>
                <div className={`text-[11px] ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                  Sinkron otomatis saat Menu Jadwal terbuka dan tab aktif
                </div>
              </div>
              <button
                type="button"
                role="switch"
                id="toggle-schedule-autosync"
                aria-checked={autoSyncDraft}
                onClick={handleToggleAutoSync}
                className={`px-3 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                  autoSyncDraft
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : isLight
                    ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    : 'bg-[#12151E] border-[#2C3449] text-zinc-300 hover:bg-[#1E2434]'
                }`}
              >
                {autoSyncDraft ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="space-y-1.5">
              <div className={`text-[11px] font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                Interval Pembaruan:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALLOWED_SYNC_INTERVALS.map((sec) => {
                  const isSelected = intervalDraft === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => handleSelectInterval(sec)}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-semibold font-mono tabular-nums transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : isLight
                          ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                          : 'bg-[#12151E] border-[#2C3449] text-zinc-300 hover:bg-[#1F2536]'
                      }`}
                    >
                      {formatSyncIntervalShort(sec)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Sharing Permission & Browser Override Guidance */}
          <div
            className={`p-3 rounded-xl border space-y-2 text-[11px] ${
              isLight
                ? 'bg-blue-50/70 border-blue-200 text-slate-700'
                : 'bg-blue-500/10 border-blue-500/25 text-zinc-300'
            }`}
          >
            <div className="flex items-start gap-2">
              <Info className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
              <div>
                <strong className={isLight ? 'text-slate-900' : 'text-white'}>Izin Akses Spreadsheet:</strong>{' '}
                Pastikan Google Sheet diatur menjadi Bagikan &rarr;{' '}
                <strong className={isLight ? 'text-slate-900' : 'text-white'}>
                  &ldquo;Anyone with the link can view&rdquo;
                </strong>{' '}
                (Siapa saja yang memiliki link sebagai Pelihat).
              </div>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2
                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${isLight ? 'text-emerald-600' : 'text-emerald-400'}`}
              />
              <div>
                <strong className={isLight ? 'text-slate-900' : 'text-white'}>Read-Only (Mengikuti Spreadsheet):</strong>{' '}
                Jadwal tampil 100% mengikuti data Google Spreadsheet secara langsung tanpa edit lokal.
              </div>
            </div>
          </div>

          {/* Active Metadata */}
          <div
            className={`p-3 rounded-xl border space-y-1.5 text-[11px] ${
              isLight ? 'bg-white border-slate-200' : 'bg-[#11141D] border-[#252B3B]'
            }`}
          >
            <div className={`font-bold uppercase tracking-wider text-[10px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Metadata Spreadsheet Aktif
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5">
              <div className="min-w-0">
                <span className={isLight ? 'text-slate-500' : 'text-zinc-400'}>Judul Sheet / Tab:</span>
                <div className={`font-semibold truncate ${isLight ? 'text-slate-900' : 'text-zinc-100'}`}>
                  {syncState.discoveredTitle || activeDataset?.sheetTitle || '-'}
                </div>
              </div>
              <div className="min-w-0">
                <span className={isLight ? 'text-slate-500' : 'text-zinc-400'}>GID Jadwal / Pengajar:</span>
                <div className={`font-mono tabular-nums truncate ${isLight ? 'text-slate-900' : 'text-zinc-100'}`}>
                  {syncState.resolvedScheduleGid || '-'} / {syncState.resolvedTeachersGid || '-'}
                </div>
              </div>
              <div className="min-w-0">
                <span className={isLight ? 'text-slate-500' : 'text-zinc-400'}>Terakhir Dicek:</span>
                <div className={`font-mono tabular-nums ${isLight ? 'text-slate-900' : 'text-zinc-100'}`}>
                  {formatClockHHMMSS(syncState.lastCheckedAt)}
                </div>
              </div>
              <div className="min-w-0">
                <span className={isLight ? 'text-slate-500' : 'text-zinc-400'}>Perubahan Terakhir:</span>
                <div className={`font-mono tabular-nums ${isLight ? 'text-slate-900' : 'text-zinc-100'}`}>
                  {formatClockHHMMSS(syncState.lastChangedAt)}
                </div>
              </div>
            </div>
            {activeDataset && (
              <div
                className={`pt-1.5 border-t text-[11px] font-mono tabular-nums ${
                  isLight ? 'border-slate-200 text-slate-700' : 'border-[#222838] text-zinc-300'
                }`}
              >
                Data Aktif: {activeDataset.pekans.length} Pekan &bull; {activeDataset.branches.length} Lokasi &bull;{' '}
                {Object.keys(activeDataset.teachers).length} Pengajar
              </div>
            )}
          </div>

          </div>

          {/* Action Footer */}
          <div
            className={`px-4 py-3 border-t shrink-0 flex flex-wrap items-center justify-between gap-2 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#181D29] border-[#252B3B]'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {(DEFAULT_SPREADSHEET_ID || syncState.config.spreadsheetId) && (
                <button
                  type="button"
                  id="btn-reset-spreadsheet-default"
                  onClick={handleReset}
                  disabled={isSubmitting || isResetting}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
                    isLight
                      ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                      : 'bg-[#1D2332] hover:bg-[#252D40] border-[#303952] text-zinc-200'
                  }`}
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${isResetting ? 'animate-spin' : ''}`} />
                  <span>{DEFAULT_SPREADSHEET_ID ? 'Reset Default' : 'Kosongkan Sumber'}</span>
                </button>
              )}

              {syncState.config.spreadsheetUrl && (
                <a
                  href={syncState.config.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    isLight
                      ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                      : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-300'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Buka Google Sheet</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                  isLight
                    ? 'bg-slate-200/80 hover:bg-slate-300 text-slate-700'
                    : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                }`}
              >
                Tutup
              </button>
              <button
                type="submit"
                id="btn-apply-spreadsheet-source"
                disabled={isSubmitting || isResetting}
                className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSubmitting ? 'Menyinkronkan...' : 'Terapkan & Sinkron'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

const SpreadsheetSourceModal: React.FC<SpreadsheetSourceModalProps> = ({ isOpen, ...props }) => {
  if (!isOpen) return null;
  return <SpreadsheetSourceModalContent {...props} />;
};

export const ScheduleDashboard: React.FC<ScheduleDashboardProps> = ({
  onShowToast,
  isSidebarCompact = false,
  onOpenTasksAlarms,
}) => {
  const {
    state: syncState,
    syncNow,
    updateConfig: updateSyncConfig,
    resetToDefault: resetSyncToDefault,
  } = useScheduleSheetSync();
  const dataset = syncState.dataset;
  const isLoading = !dataset && !syncState.error;
  const loadError = !dataset && syncState.error ? syncState.error.message : null;

  // Theme Mode: 2 Pilihan ('light' = Cerah, 'dark' = Gelap)
  const [themeMode, setThemeMode] = useState<AppThemeMode>(() => getStoredTheme());
  const isLight = themeMode === 'light';

  useEffect(() => {
    applyThemeToDocument(themeMode);
  }, [themeMode]);

  useEffect(() => {
    const handleExternalThemeChange = (e: Event) => {
      const custom = e as CustomEvent<AppThemeMode>;
      if (custom.detail === 'light' || custom.detail === 'dark') {
        setThemeMode(custom.detail);
      } else {
        setThemeMode(getStoredTheme());
      }
    };
    window.addEventListener(THEME_CHANGE_EVENT, handleExternalThemeChange);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, handleExternalThemeChange);
  }, []);

  const handleSelectTheme = (mode: AppThemeMode) => {
    setThemeMode(mode);
    setStoredTheme(mode);
    onShowToast(
      mode === 'light' ? '☀️ Tampilan Cerah (Light Mode) diaktifkan' : '🌙 Tampilan Gelap (Dark Mode) diaktifkan',
      'info'
    );
  };

  // Navigation & Filters
  const [selectedPekan, setSelectedPekan] = useState<number>(1);
  // 'all' = show all 7 days of the Pekan, or 0..6 = specific day (Senin..Ahad)
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | 'all'>(0);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all_active');
  const [selectedJenjangGroup, setSelectedJenjangGroup] = useState<'ALL' | 'SD' | 'SMP' | 'SMA' | 'PPLS'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState<boolean>(false);
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState<boolean>(false);

  // View & Readability Controls
  const [viewMode, setViewMode] = useState<DashboardTabMode>('spreadsheet');
  const [cellStyle, setCellStyle] = useState<CellDisplayStyle>('readable');
  const [hideEmptyRowsAndCols, setHideEmptyRowsAndCols] = useState<boolean>(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [branchRenderLimit, setBranchRenderLimit] = useState<number>(6);
  const [teacherRenderLimit, setTeacherRenderLimit] = useState<number>(24);

  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Selected Cell Modal (Detail Read-Only)
  const [selectedCellModal, setSelectedCellModal] = useState<{
    branch: BranchScheduleData;
    classRow: ClassScheduleRow;
    pekanNumber: number;
    dayIndex: number;
    dayLabel: string;
    slotIndex: number;
    timeStr: string;
    rawValue: string;
    parsed: ParsedScheduleCell | null;
  } | null>(null);

  // Dictionary / Legend Modal & Spreadsheet Source Modal
  const [isLegendOpen, setIsLegendOpen] = useState<boolean>(false);
  const [legendSearch, setLegendSearch] = useState<string>('');
  const [isSourceModalOpen, setIsSourceModalOpen] = useState<boolean>(false);
  const [onboardingUrlInput, setOnboardingUrlInput] = useState<string>('');
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const [isConnectingOnboarding, setIsConnectingOnboarding] = useState<boolean>(false);

  // Share Jadwal Modal state
  const [isShareModalOpen, setIsShareModalOpen] = useState<boolean>(false);
  const [shareTab, setShareTab] = useState<'broadcast' | 'export'>('broadcast');
  const [shareMode, setShareMode] = useState<'class' | 'teacher'>('class');
  const [shareBranchId, setShareBranchId] = useState<string>('');
  const [shareClassCode, setShareClassCode] = useState<string>('');
  const [shareTeacherCode, setShareTeacherCode] = useState<string>('');
  const [sharePekan, setSharePekan] = useState<number>(1);
  const [shareDayIndex, setShareDayIndex] = useState<number | 'all'>('all');
  const [isExportingStoryPng, setIsExportingStoryPng] = useState<boolean>(false);
  const [shareWaTarget, setShareWaTarget] = useState<string>('');
  const [isSendingSharePng, setIsSendingSharePng] = useState<boolean>(false);

  // Clamp selectedPekan and selectedBranchId whenever dataset structure changes
  useEffect(() => {
    if (!dataset || dataset.pekans.length === 0) return;
    const pekanExists = dataset.pekans.some((p) => p.number === selectedPekan);
    if (!pekanExists) {
      setSelectedPekan(dataset.pekans[0].number);
    }
  }, [dataset, selectedPekan]);

  useEffect(() => {
    if (!dataset) return;
    if (selectedBranchId === 'all_active' || selectedBranchId === 'all') return;
    const branchExists = dataset.branches.some((b) => b.id === selectedBranchId);
    if (!branchExists) {
      setSelectedBranchId('all_active');
    }
  }, [dataset, selectedBranchId]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Reset pagination slices when filter/view changes
  useEffect(() => {
    setBranchRenderLimit(6);
    setTeacherRenderLimit(24);
  }, [viewMode, selectedBranchId, selectedJenjangGroup, selectedDayIndex, selectedPekan, deferredSearchQuery]);

  // Helper to get cell value directly from spreadsheet data (Read-Only)
  const getEffectiveCellValue = useCallback(
    (
      _branchId: string,
      _classCode: string,
      classCells: Record<string, string>,
      pekanNum: number,
      dayIdx: number,
      slotIdx: number
    ): string => {
      return classCells[`${pekanNum}_${dayIdx}_${slotIdx}`] || '';
    },
    []
  );

  // Per-dataset parsed cell cache to avoid redundant regex parsing across filters & renders
  const parsedCellCache = useMemo(() => new Map<string, ParsedScheduleCell | null>(), [dataset]);
  const getParsedCell = useCallback(
    (rawVal: string, timeStr: string): ParsedScheduleCell | null => {
      if (!dataset || !rawVal) return null;
      const cacheKey = `${rawVal}__${timeStr}`;
      if (parsedCellCache.has(cacheKey)) {
        return parsedCellCache.get(cacheKey) ?? null;
      }
      const parsed = parseScheduleCell(rawVal, timeStr, dataset.teachers);
      parsedCellCache.set(cacheKey, parsed);
      return parsed;
    },
    [dataset, parsedCellCache]
  );

  // Current Pekan metadata
  const currentPekanMeta = useMemo(() => {
    if (!dataset) return null;
    return dataset.pekans.find((p) => p.number === selectedPekan) || dataset.pekans[0] || null;
  }, [dataset, selectedPekan]);

  // Jump to current date's Pekan (local timezone)
  const handleJumpToCurrentWeek = () => {
    if (!dataset) return;
    const nowIso = getLocalDateString();
    const found = dataset.pekans.find((p) => nowIso >= p.startDate && nowIso <= p.endDate);
    if (found) {
      setSelectedPekan(found.number);
      const dayMatch = found.days.find((d) => d.isoDate === nowIso);
      if (dayMatch) {
        setSelectedDayIndex(dayMatch.dayIndex);
      }
      onShowToast(`Melompat ke ${found.id} (${nowIso})`, 'info');
    } else {
      const firstPekan = dataset.pekans[0];
      if (firstPekan) {
        setSelectedPekan(firstPekan.number);
        setSelectedDayIndex(firstPekan.days[0]?.dayIndex ?? 0);
        const firstDayLabel = firstPekan.days[0]?.label || firstPekan.startDate;
        onShowToast(`Menampilkan ${firstPekan.id} (${firstDayLabel})`, 'info');
      }
    }
  };

  // Branches summary (active vs all)
  const branchesWithStats = useMemo(() => {
    if (!dataset) return [];
    return dataset.branches.map((b) => {
      const totalStudents = b.classes.reduce((acc, c) => acc + (c.students || 0), 0);
      const totalSessionsAllWeeks = b.classes.reduce((acc, c) => acc + (c.totalSessions || 0), 0);
      const densityVal = b.classes.find((c) => c.density)?.density || '-';
      return {
        branch: b,
        totalStudents,
        totalSessionsAllWeeks,
        densityVal,
        isActiveBranch: totalSessionsAllWeeks > 0,
      };
    });
  }, [dataset]);

  // Days to display in the table
  const visibleDays = useMemo(() => {
    if (!currentPekanMeta) return [];
    if (selectedDayIndex === 'all') return currentPekanMeta.days;
    return currentPekanMeta.days.filter((d) => d.dayIndex === selectedDayIndex);
  }, [currentPekanMeta, selectedDayIndex]);

  // Filtered Branches & Classes for current Pekan + Day + Search + Jenjang
  const filteredBranchesData = useMemo(() => {
    if (viewMode === 'teachers' || !dataset || !currentPekanMeta) return [];
    const q = deferredSearchQuery.trim().toLowerCase();

    return branchesWithStats
      .filter(({ branch, isActiveBranch }) => {
        if (selectedBranchId === 'all_active') return isActiveBranch;
        if (selectedBranchId === 'all') return true;
        return branch.id === selectedBranchId;
      })
      .map(({ branch, totalStudents, densityVal }) => {
        // Filter classes
        const matchingClasses = branch.classes.filter((cls) => {
          // Jenjang filter
          if (selectedJenjangGroup !== 'ALL') {
            const jMeta = JENJANG_MAP[cls.jenjang];
            if (!jMeta || jMeta.group !== selectedJenjangGroup) return false;
          }

          // Check if class has any session in visibleDays or matches search query
          let hasSessionInVisibleDays = false;
          let matchesQueryInCells = false;

          for (const d of visibleDays) {
            const times = getBranchDayTimes(branch, currentPekanMeta.number, d.dayIndex);
            for (let si = 0; si < d.slotCount; si++) {
              const rawVal = getEffectiveCellValue(
                branch.id,
                cls.code,
                cls.cells,
                currentPekanMeta.number,
                d.dayIndex,
                si
              );
              if (rawVal) {
                hasSessionInVisibleDays = true;
                if (q && !matchesQueryInCells) {
                  const parsed = getParsedCell(rawVal, times[si] || '');
                  if (
                    rawVal.toLowerCase().includes(q) ||
                    (parsed &&
                      (parsed.subjectName.toLowerCase().includes(q) ||
                        parsed.teacherName.toLowerCase().includes(q) ||
                        parsed.teacherCode.toLowerCase().includes(q) ||
                        parsed.subjectCode.toLowerCase().includes(q)))
                  ) {
                    matchesQueryInCells = true;
                  }
                }
              }
            }
          }

          const matchesClassMeta =
            !q ||
            cls.code.toLowerCase().includes(q) ||
            branch.name.toLowerCase().includes(q) ||
            (JENJANG_MAP[cls.jenjang]?.label.toLowerCase().includes(q) ?? false);

          if (q && !matchesClassMeta && !matchesQueryInCells) {
            return false;
          }

          if (hideEmptyRowsAndCols && !hasSessionInVisibleDays && !q) {
            return false;
          }

          return true;
        });

        // Single-pass determination of active slot indices per day AND active session count
        const activeSlotsByDay: Record<number, number[]> = {};
        let activeSessionsCount = 0;
        for (const d of visibleDays) {
          const times = getBranchDayTimes(branch, currentPekanMeta.number, d.dayIndex);
          const slots: number[] = [];
          for (let si = 0; si < d.slotCount; si++) {
            const timeLabel = times[si] || '';
            let colSessions = 0;
            for (const cls of matchingClasses) {
              const val = getEffectiveCellValue(
                branch.id,
                cls.code,
                cls.cells,
                currentPekanMeta.number,
                d.dayIndex,
                si
              );
              if (val) {
                colSessions++;
              }
            }
            activeSessionsCount += colSessions;
            const hasAnyInCol = colSessions > 0;
            if (!hideEmptyRowsAndCols) {
              if (timeLabel || hasAnyInCol) slots.push(si);
            } else if (hasAnyInCol) {
              slots.push(si);
            }
          }
          // Fallback: if all slots are empty on this day and user didn't hide, show slots that have time labels
          if (slots.length === 0 && !hideEmptyRowsAndCols) {
            for (let si = 0; si < Math.min(d.slotCount, 6); si++) {
              if (times[si]) slots.push(si);
            }
          }
          activeSlotsByDay[d.dayIndex] = slots;
        }

        return {
          branch,
          totalStudents,
          densityVal,
          matchingClasses,
          activeSlotsByDay,
          activeSessionsCount,
        };
      })
      .filter((b) => {
        if (hideEmptyRowsAndCols && b.matchingClasses.length === 0) return false;
        return b.matchingClasses.length > 0 || !hideEmptyRowsAndCols;
      });
  }, [
    viewMode,
    dataset,
    currentPekanMeta,
    branchesWithStats,
    selectedBranchId,
    selectedJenjangGroup,
    visibleDays,
    deferredSearchQuery,
    hideEmptyRowsAndCols,
    getEffectiveCellValue,
    getParsedCell,
  ]);

  // Teacher Schedule Aggregation for "Jadwal Tentor" tab (gated on viewMode === 'teachers')
  const teacherSchedulesList = useMemo(() => {
    if (viewMode !== 'teachers' || !dataset || !currentPekanMeta) return [];
    const q = deferredSearchQuery.trim().toLowerCase();

    const map = new Map<
      string,
      {
        code: string;
        name: string;
        phone: string;
        level: string;
        status: string;
        snbt?: string[];
        note?: string;
        totalMinutes: number;
        sessions: {
          branchName: string;
          classCode: string;
          jenjang: string;
          dayLabel: string;
          dayName: string;
          startTime: string;
          endTime: string;
          duration: number;
          subjectCode: string;
          subjectName: string;
          raw: string;
        }[];
      }
    >();

    // Populate all teachers from Data Pengajar first
    Object.values(dataset.teachers).forEach((t) => {
      map.set(t.code, {
        code: t.code,
        name: t.name,
        phone: t.phone,
        level: t.level,
        status: t.status,
        snbt: t.snbt,
        note: t.note,
        totalMinutes: 0,
        sessions: [],
      });
    });

    // Scan current Pekan across selected branches
    const branchesToScan = dataset.branches.filter((b) => {
      if (selectedBranchId === 'all' || selectedBranchId === 'all_active') return true;
      return b.id === selectedBranchId;
    });

    for (const branch of branchesToScan) {
      for (const cls of branch.classes) {
        if (selectedJenjangGroup !== 'ALL') {
          const jm = JENJANG_MAP[cls.jenjang];
          if (!jm || jm.group !== selectedJenjangGroup) continue;
        }
        for (const d of visibleDays) {
          const times = getBranchDayTimes(branch, currentPekanMeta.number, d.dayIndex);
          for (let si = 0; si < d.slotCount; si++) {
            const raw = getEffectiveCellValue(
              branch.id,
              cls.code,
              cls.cells,
              currentPekanMeta.number,
              d.dayIndex,
              si
            );
            if (!raw) continue;
            const parsed = getParsedCell(raw, times[si] || '');
            if (!parsed || !parsed.teacherCode) continue;

            let entry = map.get(parsed.teacherCode);
            if (!entry) {
              entry = {
                code: parsed.teacherCode,
                name: parsed.teacherName,
                phone: parsed.teacherPhone,
                level: parsed.teacherLevel || 'Umum',
                status: parsed.teacherStatus || 'Mitra',
                totalMinutes: 0,
                sessions: [],
              };
              map.set(parsed.teacherCode, entry);
            }

            entry.totalMinutes += parsed.durationMinutes;
            entry.sessions.push({
              branchName: branch.name,
              classCode: cls.code,
              jenjang: cls.jenjang,
              dayLabel: d.label,
              dayName: d.dayName,
              startTime: parsed.startTime,
              endTime: parsed.endTime,
              duration: parsed.durationMinutes,
              subjectCode: parsed.subjectCode,
              subjectName: parsed.subjectName,
              raw: parsed.raw,
            });
          }
        }
      }
    }

    let list = Array.from(map.values());
    if (hideEmptyRowsAndCols && !q) {
      list = list.filter((t) => t.sessions.length > 0);
    }
    if (q) {
      list = list.filter(
        (t) =>
          t.code.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q) ||
          t.phone.toLowerCase().includes(q) ||
          t.level.toLowerCase().includes(q) ||
          t.sessions.some(
            (s) =>
              s.classCode.toLowerCase().includes(q) ||
              s.branchName.toLowerCase().includes(q) ||
              s.subjectName.toLowerCase().includes(q)
          )
      );
    }

    return list.sort((a, b) => b.sessions.length - a.sessions.length || a.code.localeCompare(b.code));
  }, [
    viewMode,
    dataset,
    currentPekanMeta,
    selectedBranchId,
    selectedJenjangGroup,
    visibleDays,
    hideEmptyRowsAndCols,
    deferredSearchQuery,
    getEffectiveCellValue,
    getParsedCell,
  ]);

  const todayIso = useMemo(() => getLocalDateString(), []);

  // Compute session counts for each day of current pekan
  const daySessionCounts = useMemo(() => {
    if (!dataset || !currentPekanMeta) return {};
    const counts: Record<number, number> = {};
    currentPekanMeta.days.forEach((d) => {
      counts[d.dayIndex] = 0;
    });

    dataset.branches.forEach((b) => {
      b.classes.forEach((cls) => {
        currentPekanMeta.days.forEach((d) => {
          for (let si = 0; si < d.slotCount; si++) {
            const val = getEffectiveCellValue(
              b.id,
              cls.code,
              cls.cells,
              currentPekanMeta.number,
              d.dayIndex,
              si
            );
            if (val) {
              counts[d.dayIndex] = (counts[d.dayIndex] || 0) + 1;
            }
          }
        });
      });
    });
    return counts;
  }, [dataset, currentPekanMeta]);

  // Keyboard accessibility: Escape to dismiss modals
  useEffect(() => {
    if (!selectedCellModal && !isLegendOpen && !isSourceModalOpen && !isShareModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isSourceModalOpen) {
          setIsSourceModalOpen(false);
        } else if (isShareModalOpen) {
          setIsShareModalOpen(false);
        } else if (selectedCellModal) {
          setSelectedCellModal(null);
        } else if (isLegendOpen) {
          setIsLegendOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedCellModal, isLegendOpen, isSourceModalOpen, isShareModalOpen]);

  const handleCopy = useCallback(
    async (text: string, id: string, toastMsg = 'Berhasil disalin ke clipboard!') => {
      const copiedOk = await copyTextToClipboard(text);
      if (!copiedOk) {
        onShowToast('Gagal menyalin ke clipboard', 'error');
        return;
      }
      setCopiedId(id);
      onShowToast(toastMsg, 'success');
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedId(null);
        copyTimerRef.current = null;
      }, 2000);
    },
    [onShowToast]
  );

  const handleCopyBranchWhatsApp = (branch: BranchScheduleData, matchingClasses: ClassScheduleRow[]) => {
    if (!dataset || !currentPekanMeta) return;
    const dayTitle =
      selectedDayIndex === 'all'
        ? `${currentPekanMeta.id} (Senin - Ahad)`
        : visibleDays[0]?.label || currentPekanMeta.id;

    const lines: string[] = [];
    lines.push(`📅 *JADWAL ${branch.name}*`);
    lines.push(`🗓️ *${dayTitle}*`);
    lines.push(`━━━━━━━━━━━━━━━━━━━━`);

    for (const cls of matchingClasses) {
      const jMeta = JENJANG_MAP[cls.jenjang];
      const clsSessions: string[] = [];
      for (const d of visibleDays) {
        const times = getBranchDayTimes(branch, currentPekanMeta.number, d.dayIndex);
        for (let si = 0; si < d.slotCount; si++) {
          const raw = getEffectiveCellValue(
            branch.id,
            cls.code,
            cls.cells,
            currentPekanMeta.number,
            d.dayIndex,
            si
          );
          if (!raw) continue;
          const p = getParsedCell(raw, times[si] || '');
          const dayPrefix = selectedDayIndex === 'all' ? `[${d.dayName}] ` : '';
          if (p && p.isStandard) {
            const timeRange = p.startTime
              ? `${p.startTime}${p.endTime ? `-${p.endTime}` : ''}`
              : `Sesi ${si + 1}`;
            clsSessions.push(
              `  • ${dayPrefix}⏰ ${timeRange}: *${p.subjectShort}* — ${p.teacherName} (${p.teacherCode}) [${p.durationMinutes}m]`
            );
          } else {
            clsSessions.push(`  • ${dayPrefix}📌 ${times[si] || ''}: *${raw}*`);
          }
        }
      }
      if (clsSessions.length > 0) {
        lines.push(`\n🏫 *Kelas ${cls.code}* (${jMeta?.shortLabel || cls.jenjang} • ${cls.students} Siswa)`);
        lines.push(...clsSessions);
      }
    }

    handleCopy(lines.join('\n'), `wa-branch-${branch.id}`, `Jadwal WA ${branch.name} disalin!`);
  };

  const handleCopyTeacherWhatsApp = (t: (typeof teacherSchedulesList)[number]) => {
    if (!currentPekanMeta) return;
    const lines: string[] = [];
    lines.push(`Halo *${t.name}* (${t.code}),`);
    lines.push(`Berikut jadwal mengajar untuk *${currentPekanMeta.id}*:`);
    lines.push(`━━━━━━━━━━━━━━━━━━━━`);
    t.sessions.forEach((s, idx) => {
      const timeRange = s.startTime ? `${s.startTime}${s.endTime ? ` - ${s.endTime}` : ''}` : 'Sesuai Jadwal';
      lines.push(
        `${idx + 1}. 🗓️ *${s.dayLabel}*\n   ⏰ ${timeRange} (${s.duration} mnt)\n   📍 Lokasi *${s.branchName}* — Kelas *${s.classCode}* (${JENJANG_MAP[s.jenjang]?.shortLabel || s.jenjang})\n   📘 Mapel: *${s.subjectName}* (${s.raw})`
      );
    });
    lines.push(`━━━━━━━━━━━━━━━━━━━━`);
    lines.push(`Total Sesi: *${t.sessions.length} Sesi* (${t.totalMinutes} Menit)`);
    lines.push(`Terima kasih!`);

    handleCopy(lines.join('\n'), `wa-tchr-${t.code}`, `Format WA jadwal untuk ${t.name} (${t.code}) disalin!`);
  };

  // NOTE (Rules of Hooks): every hook MUST be declared above the early `return`s below.
  // Declaring hooks after `if (isLoading) return ...` caused React error #310
  // ("Rendered more hooks than during the previous render") once the dataset finished loading.

  // Scroll progress for floating scroll assistant
  const [scrollProgress, setScrollProgress] = useState<{ isScrolled: boolean; percent: number }>({
    isScrolled: false,
    percent: 0,
  });

  // Global Wheel Event Forwarding:
  // When cursor is anywhere on the top bar, header, or filters outside #schedule-main-scroll,
  // forward vertical wheel events smoothly to #schedule-main-scroll so the user never gets stuck!
  useEffect(() => {
    const handleGlobalWheel = (e: WheelEvent) => {
      // If modal is open, let it handle its own scrolling
      if (selectedCellModal || isLegendOpen || isSourceModalOpen || isShareModalOpen) return;

      const mainScroll = mainScrollRef.current;
      if (!mainScroll) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;

      // If already inside main scrollable table, let native browser scroll take over
      if (mainScroll.contains(target)) return;

      // Do not hijack text typing or selects
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      // Smoothly forward vertical scroll
      if (Math.abs(e.deltaY) > 0) {
        mainScroll.scrollBy({ top: e.deltaY, behavior: 'auto' });
      }
    };

    window.addEventListener('wheel', handleGlobalWheel, { passive: true });
    return () => window.removeEventListener('wheel', handleGlobalWheel);
  }, [selectedCellModal, isLegendOpen, isSourceModalOpen, isShareModalOpen]);

  const shareBranch = useMemo(() => {
    if (!dataset) return null;
    return dataset.branches.find((b) => b.id === shareBranchId) || dataset.branches[0] || null;
  }, [dataset, shareBranchId]);

  const shareClassRow = useMemo(() => {
    if (!shareBranch) return null;
    return shareBranch.classes.find((c) => c.code === shareClassCode) || shareBranch.classes[0] || null;
  }, [shareBranch, shareClassCode]);

  const sharePekanData = useMemo(() => {
    if (!dataset) return null;
    return dataset.pekans.find((p) => p.number === sharePekan) || dataset.pekans[0] || null;
  }, [dataset, sharePekan]);

  useEffect(() => {
    if (!sharePekanData || sharePekanData.days.length === 0) return;
    if (typeof shareDayIndex === 'number' && shareDayIndex >= sharePekanData.days.length) {
      setShareDayIndex('all');
    }
  }, [sharePekanData, shareDayIndex]);

  // Only list teachers who actually have >= 1 scheduled session in the chosen branch/location, week, & day
  const shareTeachersList = useMemo(() => {
    if (!isShareModalOpen || !dataset || !sharePekanData) return [];

    const effectiveBranchId =
      shareBranchId === 'all' || !shareBranchId || !dataset.branches.some((b) => b.id === shareBranchId)
        ? 'all'
        : shareBranchId;

    const targetBranches =
      effectiveBranchId === 'all'
        ? dataset.branches
        : dataset.branches.filter((b) => b.id === effectiveBranchId);

    const targetDayIndices =
      shareDayIndex === 'all'
        ? sharePekanData.days.map((_, idx) => idx)
        : sharePekanData.days[shareDayIndex]
          ? [shareDayIndex]
          : [];

    const map = new Map<string, { code: string; name: string; sessionCount: number }>();

    for (const b of targetBranches) {
      for (const dayIdx of targetDayIndices) {
        const times = getBranchDayTimes(b, sharePekanData.number, dayIdx);
        for (const c of b.classes) {
          times.forEach((time, slotIdx) => {
            const raw = (c.cells[`${sharePekanData.number}_${dayIdx}_${slotIdx}`] || '').trim();
            if (!raw) return;
            const parsed = getParsedCell(raw, time);
            if (!parsed?.teacherCode) return;
            const cleanCode = parsed.teacherCode.trim();
            const upper = cleanCode.toUpperCase();
            const existing = map.get(upper);
            if (existing) {
              existing.sessionCount += 1;
            } else {
              map.set(upper, {
                code: cleanCode,
                name:
                  parsed.teacherName?.trim() ||
                  dataset.teachers?.[cleanCode]?.name?.trim() ||
                  cleanCode,
                sessionCount: 1,
              });
            }
          });
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [isShareModalOpen, dataset, sharePekanData, shareBranchId, shareDayIndex, getParsedCell]);

  // Keep selected teacher valid whenever location/week/day filter changes
  useEffect(() => {
    if (!isShareModalOpen || shareMode !== 'teacher') return;
    if (shareTeachersList.length === 0) {
      if (shareTeacherCode !== '') setShareTeacherCode('');
      return;
    }
    const stillValid = shareTeachersList.some(
      (t) => t.code.toUpperCase() === shareTeacherCode.toUpperCase()
    );
    if (!stillValid) {
      setShareTeacherCode(shareTeachersList[0].code);
    }
  }, [isShareModalOpen, shareMode, shareTeachersList, shareTeacherCode]);

  const openShareModal = useCallback(() => {
    if (!dataset) return;
    const targetMode = viewMode === 'teachers' ? 'teacher' : 'class';
    setShareMode(targetMode);

    const defaultBranch =
      (selectedBranchId !== 'all' && selectedBranchId !== 'all_active'
        ? dataset.branches.find((b) => b.id === selectedBranchId)
        : null) ||
      branchesWithStats.find((b) => b.isActiveBranch)?.branch ||
      dataset.branches[0];

    if (targetMode === 'teacher') {
      const initialBranchId =
        selectedBranchId && selectedBranchId !== 'all_active' ? selectedBranchId : 'all';
      setShareBranchId(initialBranchId);
    } else if (defaultBranch) {
      setShareBranchId(defaultBranch.id);
      setShareClassCode(defaultBranch.classes[0]?.code || '');
    }

    setSharePekan(selectedPekan);
    setShareDayIndex(selectedDayIndex);
    setIsShareModalOpen(true);
  }, [dataset, selectedBranchId, branchesWithStats, selectedPekan, selectedDayIndex, viewMode]);

  const openShareModalForTeacher = useCallback(
    (teacherCode: string) => {
      if (!dataset) return;
      const initialBranchId =
        selectedBranchId && selectedBranchId !== 'all_active' ? selectedBranchId : 'all';
      setShareBranchId(initialBranchId);
      setShareMode('teacher');
      setShareTeacherCode(teacherCode);
      setSharePekan(selectedPekan);
      setShareDayIndex(selectedDayIndex);
      setIsShareModalOpen(true);
    },
    [dataset, selectedBranchId, selectedPekan, selectedDayIndex]
  );

  const shareTeacherObj = useMemo(() => {
    if (!shareTeacherCode) return null;
    return (
      dataset?.teachers?.[shareTeacherCode] ||
      shareTeachersList.find((t) => t.code.toUpperCase() === shareTeacherCode.toUpperCase()) ||
      null
    );
  }, [dataset, shareTeacherCode, shareTeachersList]);

  const shareExportRows = useMemo(() => {
    if (!isShareModalOpen || !shareBranch || !shareClassRow || !sharePekanData) return [];
    const targetDays =
      shareDayIndex === 'all'
        ? sharePekanData.days.map((d, idx) => ({ day: d, dayIdx: idx }))
        : sharePekanData.days[shareDayIndex]
          ? [{ day: sharePekanData.days[shareDayIndex], dayIdx: shareDayIndex }]
          : [];

    const rows: Array<{
      dayIdx: number;
      dayName: string;
      dateLabel: string;
      time: string;
      classCode: string;
      subjectName: string;
      subjectCode: string;
      teacherName: string;
      teacherCode: string;
      duration: string;
    }> = [];

    for (const { day, dayIdx } of targetDays) {
      const times = getBranchDayTimes(shareBranch, sharePekanData.number, dayIdx);
      times.forEach((time, slotIdx) => {
        const raw = (shareClassRow.cells[`${sharePekanData.number}_${dayIdx}_${slotIdx}`] || '').trim();
        if (!raw) return;
        const parsed = getParsedCell(raw, time);
        if (!parsed) return;
        rows.push({
          dayIdx,
          dayName: day.dayName,
          dateLabel: day.label,
          time,
          classCode: shareClassRow.code,
          subjectName: parsed.subjectName || parsed.subjectCode || raw,
          subjectCode: parsed.subjectCode || '',
          teacherName: parsed.teacherName || parsed.teacherCode || '-',
          teacherCode: parsed.teacherCode || '',
          duration: parsed.durationMinutes ? `${parsed.durationMinutes} menit` : '',
        });
      });
    }
    return rows;
  }, [isShareModalOpen, shareBranch, shareClassRow, sharePekanData, shareDayIndex, getParsedCell]);

  const shareTeacherRows = useMemo(() => {
    if (!isShareModalOpen || !dataset || !sharePekanData || !shareTeacherCode) return [];

    const targetDays =
      shareDayIndex === 'all'
        ? sharePekanData.days.map((d, idx) => ({ day: d, dayIdx: idx }))
        : sharePekanData.days[shareDayIndex]
          ? [{ day: sharePekanData.days[shareDayIndex], dayIdx: shareDayIndex }]
          : [];

    const effectiveBranchId =
      shareBranchId === 'all' || !shareBranchId || !dataset.branches.some((b) => b.id === shareBranchId)
        ? 'all'
        : shareBranchId;

    const targetBranches =
      effectiveBranchId === 'all'
        ? dataset.branches
        : dataset.branches.filter((b) => b.id === effectiveBranchId);

    const rows: Array<{
      dayIdx: number;
      dayName: string;
      dateLabel: string;
      time: string;
      classCode: string;
      branchName: string;
      subjectName: string;
      subjectCode: string;
      teacherName: string;
      teacherCode: string;
      duration: string;
    }> = [];

    const targetCodeUpper = shareTeacherCode.trim().toUpperCase();

    for (const branch of targetBranches) {
      for (const { day, dayIdx } of targetDays) {
        const times = getBranchDayTimes(branch, sharePekanData.number, dayIdx);
        for (const classRow of branch.classes) {
          times.forEach((time, slotIdx) => {
            const raw = (classRow.cells[`${sharePekanData.number}_${dayIdx}_${slotIdx}`] || '').trim();
            if (!raw) return;
            const parsed = getParsedCell(raw, time);
            if (!parsed || !parsed.teacherCode || parsed.teacherCode.toUpperCase() !== targetCodeUpper) return;
            rows.push({
              dayIdx,
              dayName: day.dayName,
              dateLabel: day.label,
              time,
              classCode: classRow.code,
              branchName: branch.name,
              subjectName: parsed.subjectName || parsed.subjectCode || raw,
              subjectCode: parsed.subjectCode || '',
              teacherName: parsed.teacherName || parsed.teacherCode || shareTeacherCode,
              teacherCode: parsed.teacherCode,
              duration: parsed.durationMinutes ? `${parsed.durationMinutes} menit` : '',
            });
          });
        }
      }
    }
    const normalizeTime = (t: string) => (t || '').trim().replace('.', ':').replace(/^\d:/, '0$&');
    return rows.sort(
      (a, b) =>
        a.dayIdx - b.dayIdx ||
        normalizeTime(a.time).localeCompare(normalizeTime(b.time)) ||
        a.classCode.localeCompare(b.classCode)
    );
  }, [isShareModalOpen, dataset, sharePekanData, shareTeacherCode, shareBranchId, shareDayIndex, getParsedCell]);

  const shareBroadcastText = useMemo(() => {
    if (!isShareModalOpen || !sharePekanData) return '';

    if (shareMode === 'teacher') {
      const teacherName = shareTeacherObj?.name?.trim() || shareTeacherCode?.trim() || '-';
      const branchLabel =
        shareBranchId === 'all' || !shareBranchId ? 'Semua Cabang' : shareBranch?.name?.trim() || 'Umum';

      if (shareDayIndex === 'all') {
        const days: TeacherWeekBroadcastDay[] = sharePekanData.days.map((d, dayIdx) => ({
          dayName: d.dayName,
          dateLabel: d.label,
          sessions: shareTeacherRows
            .filter((r) => r.dayIdx === dayIdx)
            .map((r) => ({
              classCode: r.classCode,
              branchName: r.branchName,
              time: r.time,
              subjectName: r.subjectName,
            })),
        }));
        return buildTeacherWeekBroadcast({
          teacherName,
          teacherCode: shareTeacherCode,
          branchName: branchLabel,
          pekanNumber: sharePekanData.number,
          days,
        });
      }

      const day = sharePekanData.days[shareDayIndex] || sharePekanData.days[0];
      if (!day) return '';
      return buildTeacherDayBroadcast({
        teacherName,
        teacherCode: shareTeacherCode,
        branchName: branchLabel,
        pekanNumber: sharePekanData.number,
        dayName: day.dayName,
        dateLabel: day.label,
        sessions: shareTeacherRows.map((r) => ({
          classCode: r.classCode,
          branchName: r.branchName,
          time: r.time,
          subjectName: r.subjectName,
        })),
      });
    }

    if (!shareBranch || !shareClassRow) return '';
    const targetDays =
      shareDayIndex === 'all'
        ? sharePekanData.days.map((d, idx) => ({ day: d, dayIdx: idx }))
        : sharePekanData.days[shareDayIndex]
          ? [{ day: sharePekanData.days[shareDayIndex], dayIdx: shareDayIndex }]
          : [];

    const days: ClassGroupBroadcastDay[] = targetDays.map(({ day, dayIdx }) => ({
      dayName: day.dayName,
      dateLabel: day.label,
      sessions: shareExportRows
        .filter((r) => r.dayIdx === dayIdx)
        .map((r) => ({
          time: r.time,
          subjectName: r.subjectName,
          teacherName: r.teacherName,
        })),
    }));

    return buildClassGroupBroadcast({
      classCode: shareClassRow.code,
      branchName: shareBranch.name,
      pekanNumber: sharePekanData.number,
      days,
    });
  }, [
    isShareModalOpen,
    shareMode,
    shareBranch,
    shareBranchId,
    shareClassRow,
    sharePekanData,
    shareDayIndex,
    shareExportRows,
    shareTeacherCode,
    shareTeacherRows,
    shareTeacherObj,
  ]);

  const filteredLegendSubjects = useMemo(() => {
    if (!isLegendOpen) return [];
    const q = legendSearch.trim().toLowerCase();
    const list = Object.values(SUBJECT_MASTER_MAP);
    if (!q) return list;
    return list.filter(
      (s) => s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
    );
  }, [isLegendOpen, legendSearch]);

  const filteredLegendTeachers = useMemo(() => {
    if (!isLegendOpen || !dataset) return [];
    const q = legendSearch.trim().toLowerCase();
    const list = Object.values(dataset.teachers);
    if (!q) return list;
    return list.filter(
      (t) => t.code.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)
    );
  }, [isLegendOpen, dataset, legendSearch]);

  const handleDownloadShareStoryPng = useCallback(async () => {
    if (!sharePekanData || isExportingStoryPng) return;
    setIsExportingStoryPng(true);
    try {
      if (shareMode === 'teacher') {
        const teacherName = shareTeacherObj?.name?.trim() || shareTeacherCode?.trim() || '-';
        const branchLabel =
          shareBranchId === 'all' || !shareBranchId ? 'Semua Cabang' : shareBranch?.name?.trim() || 'Umum';
        const dayObj =
          shareDayIndex === 'all'
            ? null
            : sharePekanData.days[shareDayIndex] || sharePekanData.days[0] || null;
        const dayLabel =
          shareDayIndex === 'all'
            ? 'Semua Hari (1 Pekan)'
            : dayObj
              ? `${dayObj.dayName}, ${dayObj.label}`
              : undefined;
        const sessions: ScheduleStorySession[] = shareTeacherRows.map((r) => ({
          time: r.time,
          subjectName: r.subjectName,
          classCode: r.classCode,
          branchName: r.branchName,
          dayName: r.dayName,
          dateLabel: r.dateLabel,
          duration: r.duration,
        }));
        const { blob, filename } = await renderScheduleStoryPng({
          mode: 'teacher',
          branchName: branchLabel,
          pekanNumber: sharePekanData.number,
          dayLabel,
          teacherName,
          teacherCode: shareTeacherCode,
          sessions,
        });
        triggerScheduleBlobDownload(blob, filename);
        onShowToast('PNG Story WhatsApp (1080×1920) berhasil diunduh', 'success');
      } else {
        if (!shareBranch || !shareClassRow) return;
        const dayLabel =
          shareDayIndex === 'all'
            ? 'Semua Hari (1 Pekan)'
            : sharePekanData.days[shareDayIndex]
              ? `${sharePekanData.days[shareDayIndex].dayName}, ${sharePekanData.days[shareDayIndex].label}`
              : undefined;
        const sessions: ScheduleStorySession[] = shareExportRows.map((r) => ({
          time: r.time,
          subjectName: r.subjectName,
          teacherName: r.teacherName,
          teacherCode: r.teacherCode,
          dayName: r.dayName,
          dateLabel: r.dateLabel,
          duration: r.duration,
        }));
        const { blob, filename } = await renderScheduleStoryPng({
          mode: 'class',
          branchName: shareBranch.name,
          pekanNumber: sharePekanData.number,
          dayLabel,
          classCode: shareClassRow.code,
          jenjang: shareClassRow.jenjang,
          sessions,
        });
        triggerScheduleBlobDownload(blob, filename);
        onShowToast('PNG Story WhatsApp (1080×1920) berhasil diunduh', 'success');
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Gagal membuat PNG Story',
        'error'
      );
    } finally {
      setIsExportingStoryPng(false);
    }
  }, [
    sharePekanData,
    isExportingStoryPng,
    shareMode,
    shareTeacherCode,
    shareTeacherObj,
    shareBranchId,
    shareBranch,
    shareTeacherRows,
    shareClassRow,
    shareDayIndex,
    shareExportRows,
    onShowToast,
  ]);

  const handleSendShareStoryPngViaWaha = useCallback(async () => {
    if (!sharePekanData || isSendingSharePng) return;
    const teacherPhone =
      shareTeacherObj && 'phone' in shareTeacherObj ? shareTeacherObj.phone || '' : '';
    const rawTarget = (shareWaTarget.trim() || (shareMode === 'teacher' ? teacherPhone : '')).trim();
    if (!rawTarget) {
      onShowToast('Masukkan nomor WhatsApp atau ID Grup tujuan terlebih dahulu', 'error');
      return;
    }

    setIsSendingSharePng(true);
    try {
      let rendered;
      let caption = '';
      if (shareMode === 'teacher') {
        if (!shareTeacherCode) return;
        const teacherName = shareTeacherObj?.name || `Pengajar ${shareTeacherCode}`;
        const branchLabel =
          shareBranchId === 'all' ? 'Semua Cabang' : shareBranch?.name || 'Semua Cabang';
        const dayLabel =
          shareDayIndex === 'all'
            ? 'Semua Hari (1 Pekan)'
            : sharePekanData.days[shareDayIndex]
              ? `${sharePekanData.days[shareDayIndex].dayName}, ${sharePekanData.days[shareDayIndex].label}`
              : undefined;
        const sessions: ScheduleStorySession[] = shareTeacherRows.map((r) => ({
          time: r.time,
          subjectName: r.subjectName,
          classCode: r.classCode,
          branchName: r.branchName,
          dayName: r.dayName,
          dateLabel: r.dateLabel,
          duration: r.duration,
        }));
        rendered = await renderScheduleStoryPng({
          mode: 'teacher',
          branchName: branchLabel,
          pekanNumber: sharePekanData.number,
          dayLabel,
          teacherName,
          teacherCode: shareTeacherCode,
          sessions,
        });
        caption = `Jadwal Mengajar *${teacherName}* — Pekan ${sharePekanData.number}${dayLabel ? ` (${dayLabel})` : ''}`;
      } else {
        if (!shareBranch || !shareClassRow) return;
        const dayLabel =
          shareDayIndex === 'all'
            ? 'Semua Hari (1 Pekan)'
            : sharePekanData.days[shareDayIndex]
              ? `${sharePekanData.days[shareDayIndex].dayName}, ${sharePekanData.days[shareDayIndex].label}`
              : undefined;
        const sessions: ScheduleStorySession[] = shareExportRows.map((r) => ({
          time: r.time,
          subjectName: r.subjectName,
          teacherName: r.teacherName,
          teacherCode: r.teacherCode,
          dayName: r.dayName,
          dateLabel: r.dateLabel,
          duration: r.duration,
        }));
        rendered = await renderScheduleStoryPng({
          mode: 'class',
          branchName: shareBranch.name,
          pekanNumber: sharePekanData.number,
          dayLabel,
          classCode: shareClassRow.code,
          jenjang: shareClassRow.jenjang,
          sessions,
        });
        caption = `Jadwal Kelas *${shareClassRow.code}* (${shareBranch.name}) — Pekan ${sharePekanData.number}`;
      }

      const result = await sendWahaMessage({
        target: rawTarget,
        text: caption,
        mediaType: 'image',
        mediaFile: {
          data: rendered.dataUrl,
          mimetype: 'image/png',
          filename: rendered.filename,
        },
      });

      if (result.success) {
        onShowToast(`PNG Story berhasil dikirim ke WhatsApp (${rawTarget})`, 'success');
      } else {
        onShowToast(result.error || 'Gagal mengirim PNG Story via WAHA', 'error');
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Gagal mengirim PNG Story via WAHA',
        'error'
      );
    } finally {
      setIsSendingSharePng(false);
    }
  }, [
    sharePekanData,
    isSendingSharePng,
    shareWaTarget,
    shareMode,
    shareTeacherCode,
    shareTeacherObj,
    shareBranchId,
    shareBranch,
    shareTeacherRows,
    shareClassRow,
    shareDayIndex,
    shareExportRows,
    onShowToast,
  ]);

  const handleDownloadShareCsv = useCallback(() => {
    if (!sharePekanData) return;
    const escapeCsv = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;

    if (shareMode === 'teacher') {
      if (shareTeacherRows.length === 0) {
        onShowToast('Tidak ada sesi mengajar untuk diekspor', 'info');
        return;
      }
      const day = shareDayIndex === 'all' ? null : sharePekanData.days[shareDayIndex] || null;
      const header = ['Hari', 'Tanggal', 'Jam', 'Cabang', 'Kode Kelas', 'Mapel', 'Kode Mapel', 'Durasi'];
      const csvLines = [
        header.map(escapeCsv).join(','),
        ...shareTeacherRows.map((r) =>
          [
            r.dayName,
            r.dateLabel,
            r.time,
            r.branchName,
            r.classCode,
            r.subjectName,
            r.subjectCode,
            r.duration,
          ]
            .map(escapeCsv)
            .join(',')
        ),
      ];
      const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const safeTeacher = (shareTeacherCode || 'guru').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const safeDay = shareDayIndex === 'all' ? 'semua-hari' : (day?.dayName || 'hari').toLowerCase();
      triggerScheduleBlobDownload(
        blob,
        `jadwal-guru-${safeTeacher}-pekan-${sharePekanData.number}-${safeDay}.csv`
      );
      onShowToast('File CSV jadwal guru berhasil diunduh', 'success');
      return;
    }

    if (!shareBranch || !shareClassRow) return;
    if (shareExportRows.length === 0) {
      onShowToast('Tidak ada sesi terjadwal untuk diekspor', 'info');
      return;
    }
    const header = ['Hari', 'Tanggal', 'Jam', 'Kode Kelas', 'Mapel', 'Kode Mapel', 'Pengajar', 'Kode Pengajar', 'Durasi'];
    const csvLines = [
      header.map(escapeCsv).join(','),
      ...shareExportRows.map((r) =>
        [
          r.dayName,
          r.dateLabel,
          r.time,
          r.classCode,
          r.subjectName,
          r.subjectCode,
          r.teacherName,
          r.teacherCode,
          r.duration,
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const safeBranch = (shareBranch.id || 'cabang').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const safeClass = shareClassRow.code.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerScheduleBlobDownload(
      blob,
      `jadwal-${safeBranch}-${safeClass}-pekan-${sharePekanData.number}.csv`
    );
    onShowToast('File CSV jadwal berhasil diunduh', 'success');
  }, [
    sharePekanData,
    shareMode,
    shareTeacherRows,
    shareTeacherCode,
    shareDayIndex,
    shareBranch,
    shareClassRow,
    shareExportRows,
    onShowToast,
  ]);

  const handleDownloadShareHtml = useCallback(() => {
    if (!sharePekanData) return;

    const escapeHtml = (str: string | number | undefined | null) =>
      String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    if (shareMode === 'teacher') {
      if (shareTeacherRows.length === 0) {
        onShowToast('Tidak ada sesi mengajar untuk dicetak', 'info');
        return;
      }
      const day = shareDayIndex === 'all' ? null : sharePekanData.days[shareDayIndex] || null;
      const teacherName = shareTeacherObj?.name?.trim() || shareTeacherCode?.trim() || '-';
      const branchLabel =
        shareBranchId === 'all' || !shareBranchId ? 'Semua Cabang' : shareBranch?.name?.trim() || 'Umum';
      const periodLabel =
        shareDayIndex === 'all'
          ? 'Semua Hari (1 Pekan)'
          : `${day?.dayName || '-'}, ${day?.label || '-'}`;

      const rowsHtml = shareTeacherRows
        .map(
          (r) => `<tr>
            <td>${escapeHtml(r.dayName)} (${escapeHtml(r.dateLabel)})</td>
            <td>${escapeHtml(r.time)}</td>
            <td><strong>Kelas ${escapeHtml(r.classCode)}</strong></td>
            <td>${escapeHtml(r.branchName)}</td>
            <td>${escapeHtml(r.subjectName)}</td>
            <td>${escapeHtml(r.duration || '-')}</td>
          </tr>`
        )
        .join('');

      const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Jadwal Mengajar ${escapeHtml(teacherName)} (${escapeHtml(shareTeacherCode)})</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p { font-size: 13px; color: #475569; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <h1>Jadwal Mengajar — ${escapeHtml(teacherName)} (${escapeHtml(shareTeacherCode)})</h1>
  <p>Pekan ${escapeHtml(sharePekanData.number)} • ${escapeHtml(periodLabel)} | Cabang: ${escapeHtml(branchLabel)}</p>
  <table>
    <thead><tr><th>Hari</th><th>Jam</th><th>Kelas</th><th>Cabang</th><th>Mata Pelajaran</th><th>Durasi</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

      const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
      const safeTeacher = (shareTeacherCode || 'guru').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const safeDay =
        shareDayIndex === 'all'
          ? 'semua-hari'
          : (day?.dayName || 'hari').toLowerCase().replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerScheduleBlobDownload(
        blob,
        `jadwal-guru-${safeTeacher}-pekan-${sharePekanData.number}-${safeDay}.html`
      );
      onShowToast('File HTML cetak jadwal guru berhasil diunduh', 'success');
      return;
    }

    if (!shareBranch || !shareClassRow) return;
    if (shareExportRows.length === 0) {
      onShowToast('Tidak ada sesi terjadwal untuk dicetak', 'info');
      return;
    }
    const rowsHtml = shareExportRows
      .map(
        (r) => `<tr>
          <td>${escapeHtml(r.dayName)} (${escapeHtml(r.dateLabel)})</td>
          <td>${escapeHtml(r.time)}</td>
          <td><strong>${escapeHtml(r.subjectName)}</strong></td>
          <td>${escapeHtml(r.teacherName)}</td>
          <td>${escapeHtml(r.duration || '-')}</td>
        </tr>`
      )
      .join('');

    const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Jadwal ${escapeHtml(shareClassRow.code)} - ${escapeHtml(shareBranch.name)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p { font-size: 13px; color: #475569; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <h1>Jadwal — ${escapeHtml(shareBranch.name)}</h1>
  <p>Kelas: <strong>${escapeHtml(shareClassRow.code)}</strong> | Pekan ${escapeHtml(sharePekanData.number)}</p>
  <table>
    <thead><tr><th>Hari</th><th>Jam</th><th>Mata Pelajaran</th><th>Pengajar</th><th>Durasi</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
    const safeBranch = (shareBranch.id || 'cabang').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const safeClass = shareClassRow.code.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerScheduleBlobDownload(
      blob,
      `jadwal-${safeBranch}-${safeClass}-pekan-${sharePekanData.number}.html`
    );
    onShowToast('File HTML cetak jadwal berhasil diunduh', 'success');
  }, [
    shareBranch,
    shareClassRow,
    sharePekanData,
    shareExportRows,
    shareMode,
    shareTeacherRows,
    shareTeacherCode,
    shareDayIndex,
    shareBranchId,
    shareTeacherObj,
    onShowToast,
  ]);

  const activeBranchesCount = useMemo(
    () => branchesWithStats.filter((b) => b.isActiveBranch).length,
    [branchesWithStats]
  );

  const visibleBranchesData = useMemo(
    () => filteredBranchesData.slice(0, branchRenderLimit),
    [filteredBranchesData, branchRenderLimit]
  );

  const visibleTeachersList = useMemo(
    () => teacherSchedulesList.slice(0, teacherRenderLimit),
    [teacherSchedulesList, teacherRenderLimit]
  );

  const currentPekanIndex = useMemo(() => {
    if (!dataset || !currentPekanMeta) return -1;
    return dataset.pekans.findIndex((p) => p.number === currentPekanMeta.number);
  }, [dataset, currentPekanMeta]);

  const activeSheetTitle = (dataset?.sheetTitle || syncState.discoveredTitle || 'Jadwal & Kalender').trim();
  const isDefaultSpreadsheet =
    Boolean(DEFAULT_SPREADSHEET_ID) &&
    syncState.config.spreadsheetId === DEFAULT_SPREADSHEET_ID &&
    (syncState.config.preferredGid || DEFAULT_SCHEDULE_GID) === DEFAULT_SCHEDULE_GID;

  const syncStatusMeta = useMemo(() => {
    const intervalLabel = formatSyncIntervalShort(syncState.config.intervalSeconds);
    const ts = syncState.lastSyncedAt || syncState.lastCheckedAt;
    const timeText = ts ? `Terakhir: ${formatClockHHMMSS(ts)}` : '';

    if (syncState.isSyncing) {
      return {
        tone: 'syncing' as const,
        dotClass: 'bg-blue-500',
        label: 'Menyinkronkan...',
        timeText,
      };
    }

    if (syncState.error) {
      if (syncState.status === 'offline_cached' || (syncState.error.code === 'OFFLINE' && Boolean(dataset))) {
        return {
          tone: 'warning' as const,
          dotClass: 'bg-amber-500',
          label: 'Offline • Cache',
          timeText: timeText || 'Data Tersimpan',
        };
      }
      return {
        tone: 'error' as const,
        dotClass: 'bg-rose-500',
        label: 'Sync Gagal',
        timeText,
      };
    }

    if (!syncState.config.spreadsheetId) {
      return {
        tone: 'fallback' as const,
        dotClass: 'bg-slate-400',
        label: 'Belum Terhubung',
        timeText: '',
      };
    }

    if (syncState.source === 'live') {
      return {
        tone: 'live' as const,
        dotClass: 'bg-emerald-500',
        label: syncState.config.autoSyncEnabled ? `Live • ${intervalLabel}` : 'Tersinkron • Manual',
        timeText,
      };
    }

    if (syncState.source === 'cache') {
      return {
        tone: 'cache' as const,
        dotClass: 'bg-amber-500',
        label: syncState.config.autoSyncEnabled ? `Cache • ${intervalLabel}` : 'Cache • Manual',
        timeText,
      };
    }

    return {
      tone: 'fallback' as const,
      dotClass: 'bg-slate-400',
      label: syncState.config.autoSyncEnabled ? `Cache • ${intervalLabel}` : 'Cadangan',
      timeText,
    };
  }, [
    syncState.isSyncing,
    syncState.error,
    syncState.status,
    syncState.source,
    syncState.config.spreadsheetId,
    syncState.config.autoSyncEnabled,
    syncState.config.intervalSeconds,
    syncState.lastSyncedAt,
    syncState.lastCheckedAt,
    dataset,
  ]);

  const onboardingParsedPreview = useMemo(() => {
    const trimmed = onboardingUrlInput.trim();
    if (!trimmed) return null;
    return parseGoogleSheetTarget(trimmed);
  }, [onboardingUrlInput]);

  const handleOnboardingConnect = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (isConnectingOnboarding) return;
      setOnboardingError(null);
      const parsed = parseGoogleSheetTarget(onboardingUrlInput);
      if ('errorCode' in parsed) {
        setOnboardingError(parsed.message);
        return;
      }
      setIsConnectingOnboarding(true);
      try {
        const res = await updateSyncConfig({
          spreadsheetInput: onboardingUrlInput,
          autoSyncEnabled: true,
        });
        if (!res.ok && res.error) {
          setOnboardingError(res.error.message);
          onShowToast(res.error.message, 'error');
          return;
        }
        setOnboardingUrlInput('');
        onShowToast('Google Sheets berhasil dihubungkan dan disinkronkan!', 'success');
      } finally {
        setIsConnectingOnboarding(false);
      }
    },
    [isConnectingOnboarding, onboardingUrlInput, updateSyncConfig, onShowToast]
  );

  const handleManualSync = useCallback(async () => {
    if (syncState.isSyncing) return;
    if (!syncState.config.spreadsheetId) {
      setIsSourceModalOpen(true);
      onShowToast('Tempel tautan Google Sheets terlebih dahulu untuk menyinkronkan jadwal.', 'info');
      return;
    }
    await syncNow({ force: true });
    const latest = getScheduleSyncSnapshot();
    if (latest.error) {
      onShowToast(latest.error.message, 'error');
    } else {
      onShowToast('Jadwal berhasil disinkronkan dari Google Sheets.', 'success');
    }
  }, [syncState.isSyncing, syncState.config.spreadsheetId, syncNow, onShowToast]);

  const handleQuickResetDefault = useCallback(async () => {
    await resetSyncToDefault();
    const latest = getScheduleSyncSnapshot();
    if (latest.error) {
      onShowToast(latest.error.message, 'error');
    } else if (!DEFAULT_SPREADSHEET_ID) {
      onShowToast('Konfigurasi sumber spreadsheet dikosongkan.', 'info');
    } else {
      onShowToast('Sumber spreadsheet dikembalikan ke default dan disinkronkan.', 'success');
    }
  }, [resetSyncToDefault, onShowToast]);

  if (isLoading) {
    return (
      <div
        className={`flex-1 flex flex-col items-center justify-center p-8 text-center ${
          isLight ? 'bg-slate-50 text-slate-800' : 'bg-[#0F1115] text-zinc-100'
        }`}
      >
        <div
          className={`w-9 h-9 rounded-xl border flex items-center justify-center mb-3 ${
            isLight
              ? 'bg-blue-50 border-blue-200 text-blue-600'
              : 'bg-blue-500/10 border-blue-500/30 text-blue-400'
          }`}
        >
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
        <div className={`text-xs font-semibold ${isLight ? 'text-slate-800' : 'text-zinc-200'}`}>
          Memuat {syncState.discoveredTitle || 'Dashboard Jadwal'}...
        </div>
        <div className={`text-[11px] mt-1 ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
          Menyiapkan data pekan, lokasi, kelas &amp; pengajar...
        </div>
      </div>
    );
  }

  const isUnconfiguredEmptyState =
    !loadError &&
    !syncState.error &&
    (!dataset || !currentPekanMeta || (dataset.pekans.length === 0 && dataset.branches.length === 0));

  if (isUnconfiguredEmptyState) {
    return (
      <div
        className={`flex-1 min-h-0 overflow-y-auto flex items-center justify-center p-4 sm:p-6 ${
          isLight ? 'bg-slate-50 text-slate-800' : 'bg-[#0F1115] text-zinc-100'
        }`}
      >
        <div
          className={`w-full max-w-lg rounded-2xl border p-5 sm:p-6 space-y-4 shadow-lg ${
            isLight
              ? 'bg-white border-slate-200 text-slate-900'
              : 'bg-[#141822] border-[#262D40] text-zinc-100'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                isLight
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                  : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
              }`}
            >
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className={`text-sm sm:text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                Hubungkan Jadwal Google Sheets Anda
              </h2>
              <p className={`text-xs mt-1 leading-relaxed ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                Dashboard Jadwal siap dipakai. Tempel tautan Google Sheets publik untuk sinkronisasi matriks jadwal otomatis,
                atau kelola jadwal dan pengingat manual di menu <strong>Tugas &amp; Alarm</strong>.
              </p>
            </div>
          </div>

          <form onSubmit={handleOnboardingConnect} className="space-y-2.5">
            <label
              htmlFor="input-onboarding-spreadsheet"
              className={`block text-[11px] font-semibold ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}
            >
              URL atau ID Google Sheets (Akses: Siapa saja yang memiliki link → Pelihat)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="input-onboarding-spreadsheet"
                type="text"
                value={onboardingUrlInput}
                onChange={(e) => {
                  setOnboardingUrlInput(e.target.value);
                  if (onboardingError) setOnboardingError(null);
                }}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className={`flex-1 px-3 py-2 rounded-xl border text-xs font-mono focus:outline-none focus:border-blue-500 ${
                  isLight
                    ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'
                    : 'bg-[#0F1219] border-[#2B3347] text-white placeholder-zinc-500'
                }`}
              />
              <button
                type="submit"
                id="btn-onboarding-connect-sheet"
                disabled={isConnectingOnboarding || syncState.isSyncing}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
              >
                {isConnectingOnboarding || syncState.isSyncing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{isConnectingOnboarding ? 'Menghubungkan...' : 'Hubungkan Sheet'}</span>
              </button>
            </div>

            {onboardingParsedPreview && 'spreadsheetId' in onboardingParsedPreview && (
              <div
                className={`text-[11px] flex items-center gap-1.5 font-mono ${
                  isLight ? 'text-emerald-700' : 'text-emerald-300'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Siap dihubungkan • ID: {onboardingParsedPreview.spreadsheetId}
                </span>
              </div>
            )}

            {onboardingError && (
              <div
                role="alert"
                className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
                  isLight
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{onboardingError}</span>
              </div>
            )}
          </form>

          <div
            className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2 ${
              isLight ? 'border-slate-200' : 'border-[#252B3B]'
            }`}
          >
            <button
              type="button"
              onClick={() => setIsSourceModalOpen(true)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                isLight
                  ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                  : 'bg-[#181C26] hover:bg-[#222838] border-[#2A3144] text-zinc-200'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>Pengaturan Sinkronisasi</span>
            </button>

            {onOpenTasksAlarms && (
              <button
                type="button"
                id="btn-onboarding-manual-schedule"
                onClick={onOpenTasksAlarms}
                className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  isLight
                    ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                    : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-300'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Tambah Jadwal Manual / Alarm</span>
              </button>
            )}
          </div>
        </div>

        <SpreadsheetSourceModal
          isOpen={isSourceModalOpen}
          onClose={() => setIsSourceModalOpen(false)}
          isLight={isLight}
          syncState={syncState}
          onApplyConfig={updateSyncConfig}
          onResetDefault={resetSyncToDefault}
          onShowToast={onShowToast}
        />
      </div>
    );
  }

  if (loadError || !dataset || !currentPekanMeta) {
    return (
      <div
        className={`flex-1 flex flex-col items-center justify-center p-6 text-center ${
          isLight ? 'bg-slate-50 text-slate-800' : 'bg-[#0F1115] text-zinc-100'
        }`}
      >
        <AlertTriangle className="w-8 h-8 text-amber-500 mb-2" />
        <div className={`text-sm font-semibold ${isLight ? 'text-slate-900' : 'text-zinc-100'}`}>
          Gagal Memuat Data Jadwal
        </div>
        <p className={`text-xs mt-1 max-w-md ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
          {loadError || syncState.error?.message || 'Format spreadsheet belum terbaca. Periksa tautan dan izin akses Google Sheets Anda.'}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncState.isSyncing}
            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncState.isSyncing ? 'animate-spin' : ''}`} />
            <span>{syncState.isSyncing ? 'Menyinkronkan...' : 'Coba Lagi'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsSourceModalOpen(true)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              isLight
                ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                : 'bg-[#181C26] hover:bg-[#222838] border-[#2A3144] text-zinc-200'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Sumber Spreadsheet</span>
          </button>

          {!isDefaultSpreadsheet && (DEFAULT_SPREADSHEET_ID || syncState.config.spreadsheetId) && (
            <button
              type="button"
              onClick={handleQuickResetDefault}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                isLight
                  ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/35 text-amber-200'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{DEFAULT_SPREADSHEET_ID ? 'Reset Default' : 'Kosongkan Sumber'}</span>
            </button>
          )}
        </div>

        <SpreadsheetSourceModal
          isOpen={isSourceModalOpen}
          onClose={() => setIsSourceModalOpen(false)}
          isLight={isLight}
          syncState={syncState}
          onApplyConfig={updateSyncConfig}
          onResetDefault={resetSyncToDefault}
          onShowToast={onShowToast}
        />
      </div>
    );
  }

  const hasActiveFilters =
    selectedBranchId !== 'all_active' ||
    selectedJenjangGroup !== 'ALL' ||
    searchQuery.trim().length > 0;

  const handleResetFilters = () => {
    setSelectedBranchId('all_active');
    setSelectedJenjangGroup('ALL');
    setSearchQuery('');
  };

  const handleMainScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const maxScroll = el.scrollHeight - el.clientHeight;
      const percent = maxScroll > 0 ? Math.round((el.scrollTop / maxScroll) * 100) : 0;
      const nextScrolled = el.scrollTop > 100;
      setScrollProgress((prev) =>
        prev.isScrolled === nextScrolled && prev.percent === percent
          ? prev
          : { isScrolled: nextScrolled, percent }
      );
    });
  };

  const syncPillToneClass =
    syncStatusMeta.tone === 'error'
      ? isLight
        ? 'bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-800'
        : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/35 text-rose-200'
      : syncStatusMeta.tone === 'warning' || syncStatusMeta.tone === 'cache'
      ? isLight
        ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
        : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/35 text-amber-200'
      : syncStatusMeta.tone === 'syncing'
      ? isLight
        ? 'bg-blue-50 hover:bg-blue-100 border-blue-300 text-blue-800'
        : 'bg-blue-500/15 hover:bg-blue-500/25 border-blue-500/35 text-blue-200'
      : syncStatusMeta.tone === 'live'
      ? isLight
        ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-900'
        : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-200'
      : isLight
      ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
      : 'bg-[#181C26] hover:bg-[#222838] border-[#2A3144] text-zinc-300';

  return (
    <div
      className={`flex-1 flex flex-col min-h-0 overflow-hidden transition-colors duration-200 ${
        isLight ? 'bg-[#F1F5F9] text-slate-900' : 'bg-[#0E1015] text-zinc-100'
      }`}
    >
      {/* TOP CONTROL BAR: Collapsible Ultra-Compact Toolbar */}
      {isHeaderCollapsed ? (
        <div
          className={`border-b px-3 py-1.5 shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs transition-colors ${
            isLight ? 'bg-white border-slate-200 shadow-2xs' : 'bg-[#12151D] border-[#202532]'
          }`}
        >
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar min-w-0">
            <span className={`font-bold whitespace-nowrap ${isLight ? 'text-blue-700' : 'text-blue-400'}`}>
              {activeSheetTitle} &bull; {currentPekanMeta.id}
            </span>
            <span className={isLight ? 'text-slate-300' : 'text-zinc-600'}>|</span>
            <span className={`font-semibold whitespace-nowrap ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
              {viewMode === 'spreadsheet'
                ? 'Matriks Jadwal'
                : viewMode === 'cards'
                ? 'Per Kelas'
                : viewMode === 'teachers'
                ? 'Pengajar'
                : 'Rekap'}
            </span>
            {selectedDayIndex !== 'all' && (
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap ${
                  isLight ? 'bg-blue-50 text-blue-700' : 'bg-blue-500/20 text-blue-300'
                }`}
              >
                {currentPekanMeta.days.find((d) => d.dayIndex === selectedDayIndex)?.dayName}
              </span>
            )}
            {selectedBranchId !== 'all_active' && (
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-medium whitespace-nowrap ${
                  isLight ? 'bg-slate-100 text-slate-800' : 'bg-[#1E2330] text-zinc-300'
                }`}
              >
                📍 {dataset.branches.find((b) => b.id === selectedBranchId)?.name}
              </span>
            )}
            {hasActiveFilters && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold whitespace-nowrap ${
                  isLight ? 'bg-amber-100 text-amber-800' : 'bg-amber-500/20 text-amber-400'
                }`}
              >
                Filter Aktif
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsSourceModalOpen(true)}
              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${syncPillToneClass}`}
              title="Status Sinkronisasi & Sumber Spreadsheet"
            >
              {syncState.isSyncing ? (
                <RefreshCw className="w-3 h-3 animate-spin" />
              ) : (
                <span className={`w-2 h-2 rounded-full ${syncStatusMeta.dotClass}`} />
              )}
              <span>{syncStatusMeta.label}</span>
              {syncStatusMeta.timeText && (
                <span className="hidden sm:inline font-mono tabular-nums opacity-85">
                  &bull; {syncStatusMeta.timeText}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncState.isSyncing}
              className={`p-1.5 rounded-lg border text-xs cursor-pointer transition-colors disabled:opacity-50 ${
                isLight
                  ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                  : 'bg-[#181C26] hover:bg-[#222838] border-[#2A3144] text-zinc-200'
              }`}
              title="Sinkron Sekarang"
              aria-label="Sinkron Sekarang"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncState.isSyncing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setIsHeaderCollapsed(false)}
              className="px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer shadow-xs flex items-center gap-1 transition-all"
              title="Buka menu navigasi dan filter lengkap"
            >
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Buka Menu</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`border-b px-2.5 sm:px-3 py-1.5 shrink-0 space-y-1.5 transition-colors ${
            isLight
              ? 'bg-white border-slate-200/90 shadow-2xs'
              : 'bg-[#12151D] border-[#202532]'
          }`}
        >
          {/* ROW 1: Master Navigation, Tabs, Quick Search, and Actions */}
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            {/* Left: Pekan Stepper + Pekan Ini */}
            <div className="flex items-center gap-1.5 min-w-0 max-w-full shrink-0">
              <div
                className={`flex items-center rounded-xl p-0.5 border transition-all min-w-0 max-w-full ${
                  isLight
                    ? 'bg-slate-50 border-slate-300 shadow-2xs'
                    : 'bg-[#181C26] border-[#282F3F] shadow-inner'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (currentPekanIndex > 0) {
                      setSelectedPekan(dataset.pekans[currentPekanIndex - 1].number);
                    }
                  }}
                  disabled={currentPekanIndex <= 0}
                  className={`min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1.5 sm:p-1 flex items-center justify-center rounded-lg disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer shrink-0 ${
                    isLight
                      ? 'text-slate-700 hover:text-slate-950 hover:bg-white shadow-2xs'
                      : 'text-zinc-300 hover:text-white hover:bg-[#252C3D]'
                  }`}
                  title="Pekan Sebelumnya"
                  aria-label="Pekan Sebelumnya"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>

                <div className="px-1.5 py-0.5 flex flex-col min-w-0">
                  <span
                    className={`text-[8px] font-bold uppercase tracking-wider leading-tight truncate max-w-[130px] sm:max-w-[160px] ${
                      isLight ? 'text-blue-700' : 'text-blue-400'
                    }`}
                    title={syncState.discoveredTitle || activeSheetTitle}
                  >
                    {activeSheetTitle}
                  </span>
                  <select
                    value={currentPekanMeta.number}
                    onChange={(e) => setSelectedPekan(Number(e.target.value))}
                    aria-label="Pilih Pekan Pembelajaran"
                    className={`compact-input bg-transparent text-xs font-bold focus:outline-none cursor-pointer pr-1 -mt-0.5 max-w-[165px] sm:max-w-none truncate ${
                      isLight ? 'text-slate-900' : 'text-zinc-100'
                    }`}
                  >
                    {dataset.pekans.map((p) => (
                      <option
                        key={p.number}
                        value={p.number}
                        className={isLight ? 'bg-white text-slate-900' : 'bg-[#161922] text-zinc-100'}
                      >
                        {p.id} ({p.days[0]?.label.split(' ').slice(1, 3).join(' ')} –{' '}
                        {p.days[p.days.length - 1]?.label.split(' ').slice(1, 3).join(' ')})
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (currentPekanIndex >= 0 && currentPekanIndex < dataset.pekans.length - 1) {
                      setSelectedPekan(dataset.pekans[currentPekanIndex + 1].number);
                    }
                  }}
                  disabled={currentPekanIndex < 0 || currentPekanIndex >= dataset.pekans.length - 1}
                  className={`min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1.5 sm:p-1 flex items-center justify-center rounded-lg disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer shrink-0 ${
                    isLight
                      ? 'text-slate-700 hover:text-slate-950 hover:bg-white shadow-2xs'
                      : 'text-zinc-300 hover:text-white hover:bg-[#252C3D]'
                  }`}
                  title="Pekan Berikutnya"
                  aria-label="Pekan Berikutnya"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleJumpToCurrentWeek}
                className={`min-h-[38px] sm:min-h-0 px-2.5 sm:px-2 py-1.5 sm:py-1 rounded-xl border text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer shadow-2xs shrink-0 ${
                  isLight
                    ? 'bg-blue-50 hover:bg-blue-100/90 border-blue-200 text-blue-700'
                    : 'bg-blue-500/15 hover:bg-blue-500/25 border-blue-500/30 text-blue-300'
                }`}
                title="Lompat ke Pekan Hari Ini"
              >
                <Calendar className="w-3.5 h-3.5 sm:w-3 sm:h-3 shrink-0" />
                <span className="hidden sm:inline">Pekan Ini</span>
              </button>
            </div>

            {/* Center: Modern Segmented Switcher for 4 Views */}
            <div className="max-w-full overflow-x-auto no-scrollbar snap-x shrink-0">
              <div
                className={`inline-flex items-center p-0.5 rounded-xl border text-xs font-medium shadow-2xs ${
                  isLight ? 'bg-slate-100 border-slate-300/80' : 'bg-[#181C26] border-[#272D3C]'
                }`}
                role="tablist"
                aria-label="Mode Tampilan Jadwal"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'spreadsheet'}
                  onClick={() => setViewMode('spreadsheet')}
                  className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                    viewMode === 'spreadsheet'
                      ? 'bg-blue-600 text-white font-bold shadow-xs'
                      : isLight
                      ? 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#222838]'
                  }`}
                >
                  <Grid className="w-3.5 h-3.5 shrink-0" />
                  <span>Matriks</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'cards'}
                  onClick={() => setViewMode('cards')}
                  className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                    viewMode === 'cards'
                      ? 'bg-blue-600 text-white font-bold shadow-xs'
                      : isLight
                      ? 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#222838]'
                  }`}
                >
                  <LayoutList className="w-3.5 h-3.5 shrink-0" />
                  <span>Per Kelas</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'teachers'}
                  onClick={() => setViewMode('teachers')}
                  className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                    viewMode === 'teachers'
                      ? 'bg-blue-600 text-white font-bold shadow-xs'
                      : isLight
                      ? 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#222838]'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Pengajar</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'realisasi'}
                  onClick={() => setViewMode('realisasi')}
                  className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                    viewMode === 'realisasi'
                      ? 'bg-blue-600 text-white font-bold shadow-xs'
                      : isLight
                      ? 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#222838]'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                  <span>Rekap</span>
                </button>
              </div>
            </div>

            {/* Right: Quick Search, Filter Button, Theme, Kamus, Collapse Header */}
            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:shrink-0">
              {/* Inline Quick Search Box */}
              <div className="relative flex-1 min-w-[130px] sm:flex-none sm:w-36 md:w-44">
                <Search
                  className={`w-3.5 h-3.5 absolute left-2.5 sm:left-2 top-1/2 -translate-y-1/2 pointer-events-none ${
                    isLight ? 'text-slate-400' : 'text-zinc-400'
                  }`}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kelas, pengajar..."
                  className={`w-full min-h-[38px] sm:min-h-0 pl-8 sm:pl-7 pr-7 sm:pr-6 py-1.5 sm:py-1 rounded-xl border text-xs focus:outline-none focus:border-blue-500 shadow-2xs transition-all ${
                    isLight
                      ? 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
                      : 'bg-[#181C26] border-[#272D3D] text-zinc-100 placeholder-zinc-500'
                  }`}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className={`absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer p-1 sm:p-0.5 rounded-full ${
                      isLight ? 'text-slate-400 hover:text-slate-800' : 'text-zinc-400 hover:text-white'
                    }`}
                    aria-label="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                  </button>
                )}
              </div>

              {/* Filter Drawer Toggle Button */}
              <button
                type="button"
                onClick={() => setIsFilterPanelOpen((prev) => !prev)}
                className={`min-h-[38px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-xl border text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer shadow-2xs ${
                  isFilterPanelOpen
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : hasActiveFilters
                    ? isLight
                      ? 'bg-blue-50 text-blue-700 border-blue-300 ring-2 ring-blue-400/20'
                      : 'bg-blue-500/20 text-blue-300 border-blue-500/40 ring-2 ring-blue-500/30'
                    : isLight
                    ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
                    : 'bg-[#181C26] hover:bg-[#222838] border-[#2A3144] text-zinc-300'
                }`}
                title="Filter Jenjang, Lokasi & Opsi Tampilan"
                aria-expanded={isFilterPanelOpen}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filter</span>
                {hasActiveFilters && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                )}
                {isFilterPanelOpen ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>

              {/* Quick Theme Toggle: Cerah vs Gelap */}
              <button
                type="button"
                onClick={() => handleSelectTheme(isLight ? 'dark' : 'light')}
                className={`min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-1.5 flex items-center justify-center rounded-xl border text-xs font-bold transition-all cursor-pointer shadow-2xs ${
                  isLight
                    ? 'bg-amber-100/80 hover:bg-amber-200/80 text-amber-900 border-amber-300'
                    : 'bg-[#181C26] hover:bg-[#222838] text-amber-400 border-[#272C3A]'
                }`}
                title={isLight ? 'Ganti ke Mode Gelap' : 'Ganti ke Mode Cerah'}
                aria-label="Ganti Tema Warna"
              >
                {isLight ? <Sun className="w-3.5 h-3.5 text-amber-700" /> : <Moon className="w-3.5 h-3.5 text-indigo-300" />}
              </button>

              {/* Share Jadwal Button */}
              <button
                type="button"
                onClick={openShareModal}
                className={`min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs ${
                  isLight
                    ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-900'
                    : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/30 text-emerald-300'
                }`}
                title="Share Jadwal (Ekspor & Broadcast Per Kelas & Per Pengajar)"
                aria-label="Share Jadwal"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Share Jadwal</span>
              </button>

              {/* Kamus Button */}
              <button
                type="button"
                onClick={() => setIsLegendOpen(true)}
                className={`min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer shadow-2xs ${
                  isLight
                    ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
                    : 'bg-[#181C26] hover:bg-[#222836] border-[#2A3040] text-zinc-300'
                }`}
                title="Kamus Kode Jenjang, Mapel & Pengajar"
                aria-label="Kamus Kode"
              >
                <BookOpen className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
              </button>

              {/* Ciutkan Menu Button */}
              <button
                type="button"
                onClick={() => setIsHeaderCollapsed(true)}
                className={`min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-1.5 flex items-center justify-center rounded-xl border text-xs transition-colors cursor-pointer shadow-2xs ${
                  isLight
                    ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-600'
                    : 'bg-[#181C26] hover:bg-[#222838] border-[#2A3144] text-zinc-400 hover:text-white'
                }`}
                title="Ciutkan Menu (Layar Penuh / Fokus)"
                aria-label="Ciutkan Menu"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* LIVE SYNC STATUS & SOURCE BAR */}
          <div
            className={`pt-1.5 border-t flex flex-wrap items-center justify-between gap-1.5 ${
              isLight ? 'border-slate-200/80' : 'border-[#202636]'
            }`}
          >
            {/* Left: Live Status Indicator Pill (clickable -> opens Sumber Spreadsheet) */}
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <button
                type="button"
                id="schedule-sync-status-pill"
                onClick={() => setIsSourceModalOpen(true)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex flex-wrap items-center gap-1.5 transition-colors cursor-pointer max-w-full ${syncPillToneClass}`}
                title="Klik untuk melihat detail & mengubah Sumber Spreadsheet"
              >
                {syncState.isSyncing ? (
                  <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                ) : (
                  <span className={`w-2 h-2 rounded-full shrink-0 ${syncStatusMeta.dotClass}`} />
                )}
                <span className="whitespace-nowrap">{syncStatusMeta.label}</span>
                {syncStatusMeta.timeText && (
                  <>
                    <span className="opacity-45">|</span>
                    <span className="font-mono tabular-nums whitespace-nowrap">{syncStatusMeta.timeText}</span>
                  </>
                )}
              </button>

              <span
                className={`hidden md:inline-flex items-center text-[11px] font-mono tabular-nums truncate ${
                  isLight ? 'text-slate-600' : 'text-zinc-400'
                }`}
              >
                {dataset.pekans.length} Pekan &bull; {activeBranchesCount} Cabang Aktif
              </span>
            </div>

            {/* Right: Sinkron Sekarang, Sumber Spreadsheet, Buka Google Sheet */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x max-w-full sm:flex-wrap">
              <button
                type="button"
                id="btn-sync-now"
                onClick={handleManualSync}
                disabled={syncState.isSyncing}
                aria-busy={syncState.isSyncing}
                className={`min-h-[36px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0 snap-start ${
                  isLight
                    ? 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-800'
                    : 'bg-blue-500/15 hover:bg-blue-500/25 border-blue-500/35 text-blue-200'
                }`}
                title="Sinkronkan jadwal terbaru dari Google Sheets sekarang"
              >
                <RefreshCw className={`w-3 h-3 shrink-0 ${syncState.isSyncing ? 'animate-spin' : ''}`} />
                <span>Sinkron Sekarang</span>
              </button>

              <button
                type="button"
                id="btn-open-spreadsheet-source"
                onClick={() => setIsSourceModalOpen(true)}
                className={`min-h-[36px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                  isLight
                    ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800'
                    : 'bg-[#181C26] hover:bg-[#222838] border-[#2A3144] text-zinc-200'
                }`}
                title="Ubah URL Google Sheet dan pengaturan Auto-Sync"
              >
                <Database className="w-3 h-3 shrink-0" />
                <span>Sumber Spreadsheet</span>
              </button>

              {syncState.config.spreadsheetUrl && (
                <a
                  id="link-open-google-sheet"
                  href={syncState.config.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`min-h-[36px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 snap-start ${
                    isLight
                      ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                      : 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/30 text-emerald-300'
                  }`}
                  title={`Buka Google Sheet aktif (${syncState.config.spreadsheetId})`}
                  aria-label="Buka Google Sheet"
                >
                  <FileSpreadsheet className="w-3 h-3 shrink-0" />
                  <span>Buka Google Sheet</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                </a>
              )}
            </div>
          </div>

          {/* ROW 2: Interactive Day Strip + Quick Cabang Selector + Mode Ringkas */}
          {viewMode !== 'realisasi' && (
            <div className="flex items-center justify-between gap-2 flex-wrap">
              {/* Left: 7 Days Strip */}
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar snap-x flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedDayIndex('all')}
                  className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 sm:py-0.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer border flex items-center gap-1 shrink-0 snap-start shadow-2xs ${
                    selectedDayIndex === 'all'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : isLight
                      ? 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      : 'bg-[#181C26] text-zinc-400 border-[#252A36] hover:text-zinc-200 hover:bg-[#1E2330]'
                  }`}
                >
                  <Calendar className="w-3 h-3" />
                  <span>Semua Hari</span>
                </button>

                <div className={`h-3.5 w-px shrink-0 mx-0.5 ${isLight ? 'bg-slate-300' : 'bg-zinc-700'}`} />

                {currentPekanMeta.days.map((d) => {
                  const isSelected = selectedDayIndex === d.dayIndex;
                  const isToday = d.isoDate === todayIso;
                  const shortDate = d.label.split(' ').slice(1, 3).join(' ');
                  const sessionCount = daySessionCounts[d.dayIndex] || 0;

                  return (
                    <button
                      key={d.dayIndex}
                      type="button"
                      onClick={() => setSelectedDayIndex(d.dayIndex)}
                      className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 sm:py-0.5 rounded-lg text-xs whitespace-nowrap transition-all cursor-pointer flex items-center gap-1 border shrink-0 snap-start ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-600 font-bold shadow-sm'
                          : isLight
                          ? 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                          : 'bg-[#181C26] text-zinc-300 border-[#252A36] hover:text-white hover:bg-[#1F2533]'
                      }`}
                    >
                      <span className="font-semibold">{d.dayName}</span>
                      <span
                        className={`text-[10px] font-mono px-1 py-0.2 rounded ${
                          isSelected
                            ? 'bg-black/25 text-white font-bold'
                            : isLight
                            ? 'bg-slate-100 text-slate-600'
                            : 'bg-[#12151C] text-zinc-400'
                        }`}
                      >
                        {shortDate}
                      </span>

                      {isToday && (
                        <span
                          className={`text-[8px] font-extrabold uppercase px-1 py-0.2 rounded ${
                            isSelected
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
                          }`}
                        >
                          Hari Ini
                        </span>
                      )}

                      {sessionCount > 0 && (
                        <span
                          className={`text-[9px] font-mono px-1 py-0.2 rounded-full font-semibold ${
                            isSelected
                              ? 'bg-white/20 text-white'
                              : isLight
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {sessionCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Right: Quick Cabang Selector + Mode Ringkas */}
              <div className="flex items-center gap-1.5 w-full sm:w-auto shrink-0">
                <div className="relative flex items-center flex-1 sm:flex-none min-w-0">
                  <MapPin
                    className={`w-3.5 h-3.5 absolute left-2 pointer-events-none ${
                      isLight ? 'text-emerald-600' : 'text-emerald-400'
                    }`}
                  />
                  <select
                    value={selectedBranchId}
                    onChange={(e) => setSelectedBranchId(e.target.value)}
                    aria-label="Pilih Cabang Lokasi"
                    className={`compact-input w-full sm:w-auto min-h-[38px] sm:min-h-0 pl-6 pr-6 py-1 sm:py-0.5 rounded-lg border text-xs font-semibold focus:outline-none focus:border-blue-500 cursor-pointer shadow-2xs max-w-full sm:max-w-[220px] truncate ${
                      isLight
                        ? 'bg-white border-slate-300 text-slate-800'
                        : 'bg-[#181C26] border-[#272D3D] text-zinc-200'
                    }`}
                  >
                    <option value="all_active">Semua Cabang Aktif ({activeBranchesCount})</option>
                    <option value="all">Seluruh Cabang ({dataset.branches.length})</option>
                    <optgroup label="Cabang Aktif Utama">
                      {branchesWithStats
                        .filter((b) => b.isActiveBranch)
                        .map(({ branch, totalStudents }) => (
                          <option key={branch.id} value={branch.id}>
                            {branch.name} ({branch.classes.length} Kls • {totalStudents} Ssw)
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="Lokasi & Kategori Lainnya">
                      {branchesWithStats
                        .filter((b) => !b.isActiveBranch)
                        .map(({ branch }) => (
                          <option key={branch.id} value={branch.id}>
                            {branch.name} ({branch.classes.length} Kls)
                          </option>
                        ))}
                    </optgroup>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setHideEmptyRowsAndCols((prev) => !prev)}
                  className={`min-h-[38px] sm:min-h-0 px-2.5 sm:px-2 py-1 sm:py-0.5 rounded-lg text-xs font-semibold flex items-center gap-1 border transition-all cursor-pointer shadow-2xs whitespace-nowrap shrink-0 ${
                    hideEmptyRowsAndCols
                      ? isLight
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : isLight
                      ? 'bg-white text-slate-600 border-slate-300 hover:text-slate-900'
                      : 'bg-[#181C26] text-zinc-400 border-[#272D3D] hover:text-zinc-200'
                  }`}
                  title="Sembunyikan kelas dan jam kosong agar tampilan fokus & ringkas"
                >
                  {hideEmptyRowsAndCols ? <Eye className="w-3 h-3 text-emerald-600" /> : <EyeOff className="w-3 h-3" />}
                  <span>{hideEmptyRowsAndCols ? 'Ringkas: ON' : 'Semua Jam'}</span>
                </button>
              </div>
            </div>
          )}

          {/* ACTIVE FILTERS MICRO-BAR: Shown when drawer is closed and filter active */}
          {hasActiveFilters && !isFilterPanelOpen && (
            <div
              className={`flex items-center justify-between text-xs px-2 py-0.5 rounded-lg border transition-all ${
                isLight
                  ? 'bg-blue-50/70 border-blue-200 text-blue-900'
                  : 'bg-blue-500/10 border-blue-500/20 text-blue-200'
              }`}
            >
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                <span className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${isLight ? 'text-blue-700' : 'text-blue-400'}`}>
                  Filter:
                </span>
                {selectedBranchId !== 'all_active' && (
                  <span className={`px-1.5 py-0.2 rounded text-[11px] font-medium shrink-0 ${
                    isLight ? 'bg-white border border-blue-200 text-slate-800' : 'bg-[#1A2234] text-zinc-200'
                  }`}>
                    📍 {dataset.branches.find((b) => b.id === selectedBranchId)?.name || selectedBranchId}
                  </span>
                )}
                {selectedJenjangGroup !== 'ALL' && (
                  <span className={`px-1.5 py-0.2 rounded text-[11px] font-medium shrink-0 ${
                    isLight ? 'bg-white border border-blue-200 text-slate-800' : 'bg-[#1A2234] text-zinc-200'
                  }`}>
                    Jenjang: {selectedJenjangGroup === 'PPLS' ? 'Kelas 12 / Alumni' : selectedJenjangGroup}
                  </span>
                )}
                {searchQuery && (
                  <span className={`px-1.5 py-0.2 rounded text-[11px] font-medium shrink-0 ${
                    isLight ? 'bg-amber-100 text-amber-900 border border-amber-200' : 'bg-amber-500/20 text-amber-200'
                  }`}>
                    🔍 &quot;{searchQuery}&quot;
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-2">
                <button
                  type="button"
                  onClick={() => setIsFilterPanelOpen(true)}
                  className={`text-xs font-semibold hover:underline cursor-pointer ${isLight ? 'text-blue-700' : 'text-blue-400'}`}
                >
                  Ubah ▾
                </button>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className={`text-xs font-semibold hover:underline cursor-pointer ${isLight ? 'text-rose-700' : 'text-rose-400'}`}
                >
                  ✕ Reset
                </button>
              </div>
            </div>
          )}

          {/* EXPANDABLE FILTER DRAWER: Opens when user clicks [Filter & Opsi ▾] */}
          {isFilterPanelOpen && (
            <div
              className={`p-2.5 rounded-xl border mt-1 space-y-2 transition-all ${
                isLight
                  ? 'bg-slate-50/95 border-slate-300 shadow-sm'
                  : 'bg-[#161A24] border-[#293042]'
              }`}
            >
              {/* Drawer Row 1: Jenjang + Gaya Sel + Reset Button */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Jenjang Segmented Control */}
                  <div className="flex items-center gap-1">
                    <span className={`text-[11px] font-semibold ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>Jenjang:</span>
                    <div
                      className={`inline-flex items-center p-0.5 rounded-xl border text-xs ${
                        isLight ? 'bg-slate-100 border-slate-300' : 'bg-[#181C26] border-[#272D3D]'
                      }`}
                    >
                      {(['ALL', 'SD', 'SMP', 'SMA', 'PPLS'] as const).map((jg) => (
                        <button
                          key={jg}
                          type="button"
                          onClick={() => setSelectedJenjangGroup(jg)}
                          className={`px-2 py-0.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            selectedJenjangGroup === jg
                              ? isLight
                                ? 'bg-white text-slate-900 border border-slate-300 shadow-2xs font-bold'
                                : 'bg-[#293246] text-white border border-zinc-600/60 shadow-xs'
                              : isLight
                              ? 'text-slate-600 hover:text-slate-900'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {jg === 'ALL' ? 'Semua' : jg === 'PPLS' ? '12 / Alumni' : jg}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Gaya Sel Tampilan */}
                  {viewMode === 'spreadsheet' && (
                    <div className="flex items-center gap-1">
                      <span className={`text-[11px] font-semibold ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>Gaya Sel:</span>
                      <div
                        className={`inline-flex items-center p-0.5 rounded-xl border text-xs ${
                          isLight ? 'bg-slate-100 border-slate-300' : 'bg-[#181C26] border-[#272D3D]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setCellStyle('readable')}
                          className={`px-2 py-0.5 rounded-lg font-semibold transition-all cursor-pointer ${
                            cellStyle === 'readable'
                              ? isLight
                                ? 'bg-emerald-600 text-white shadow-2xs'
                                : 'bg-emerald-500/25 text-emerald-200 border border-emerald-500/40 shadow-xs'
                              : isLight
                              ? 'text-slate-600 hover:text-slate-900'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Nama Jelas
                        </button>
                        <button
                          type="button"
                          onClick={() => setCellStyle('code')}
                          className={`px-2 py-0.5 rounded-lg font-semibold transition-all cursor-pointer ${
                            cellStyle === 'code'
                              ? isLight
                                ? 'bg-blue-600 text-white shadow-2xs'
                                : 'bg-blue-500/25 text-blue-200 border border-blue-500/40 shadow-xs'
                              : isLight
                              ? 'text-slate-600 hover:text-slate-900'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Kode Sheet
                        </button>
                        <button
                          type="button"
                          onClick={() => setCellStyle('compact')}
                          className={`px-2 py-0.5 rounded-lg font-semibold transition-all cursor-pointer ${
                            cellStyle === 'compact'
                              ? isLight
                                ? 'bg-purple-600 text-white shadow-2xs'
                                : 'bg-purple-500/25 text-purple-200 border border-purple-500/40 shadow-xs'
                              : isLight
                              ? 'text-slate-600 hover:text-slate-900'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Padat
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold border flex items-center gap-1 cursor-pointer transition-all ${
                        isLight
                          ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                          : 'bg-[#181C26] hover:bg-[#222838] border-[#272D3D] text-zinc-300'
                      }`}
                    >
                      <RotateCcw className="w-3 h-3 text-rose-500" />
                      <span>Reset Filter</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsFilterPanelOpen(false)}
                    className="px-2.5 py-1 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer shadow-xs flex items-center gap-1 transition-all"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Tutup</span>
                  </button>
                </div>
              </div>

              {/* Drawer Row 2: Lompat Cabang quick chips */}
              {viewMode === 'spreadsheet' && (
                <div className="flex items-center gap-1 overflow-x-auto pt-1 no-scrollbar snap-x text-xs">
                  <span className={`text-[11px] font-semibold shrink-0 flex items-center gap-1 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                    <MapPin className="w-3 h-3 text-blue-500" />
                    Lompat Cabang:
                  </span>
                  {branchesWithStats
                    .filter((b) => b.isActiveBranch)
                    .map(({ branch, totalStudents }) => (
                      <button
                        key={branch.id}
                        type="button"
                        onClick={() => setSelectedBranchId(branch.id)}
                        className={`min-h-[34px] sm:min-h-0 px-2.5 sm:px-2 py-1 sm:py-0.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 snap-start transition-all cursor-pointer shadow-2xs ${
                          selectedBranchId === branch.id
                            ? isLight
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-blue-600 text-white border-blue-500'
                            : isLight
                            ? 'bg-white hover:bg-blue-50 border-slate-300 text-slate-700 hover:text-blue-700'
                            : 'bg-[#181C26] hover:bg-[#222838] border-[#2A3144] text-zinc-300 hover:text-white'
                        }`}
                        title={`Fokus hanya pada Cabang ${branch.name} (${totalStudents} Siswa)`}
                      >
                        {branch.name} ({branch.classes.length})
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* NON-DESTRUCTIVE SYNC ERROR / OFFLINE BANNER */}
      {syncState.error && (
        <div
          id="schedule-sync-error-banner"
          role="alert"
          className={`px-3 py-2 border-b shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs ${
            syncState.error.code === 'OFFLINE'
              ? isLight
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              : isLight
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            {syncState.error.code === 'OFFLINE' ? (
              <WifiOff
                className={`w-4 h-4 shrink-0 mt-0.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`}
              />
            ) : (
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${isLight ? 'text-rose-600' : 'text-rose-400'}`}
              />
            )}
            <div className="min-w-0">
              <span className="font-semibold break-words">{syncState.error.message}</span>
              <span className={`block text-[11px] opacity-90 ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                Menampilkan data jadwal tersimpan terakhir agar tetap dapat dibaca.
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleManualSync}
              disabled={syncState.isSyncing}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50 ${
                isLight
                  ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                  : 'bg-[#181C26] hover:bg-[#222838] border-[#2E364B] text-zinc-100'
              }`}
            >
              <RefreshCw className={`w-3 h-3 ${syncState.isSyncing ? 'animate-spin' : ''}`} />
              <span>Coba Lagi</span>
            </button>

            <button
              type="button"
              onClick={() => setIsSourceModalOpen(true)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                isLight
                  ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                  : 'bg-[#181C26] hover:bg-[#222838] border-[#2E364B] text-zinc-100'
              }`}
            >
              <Database className="w-3 h-3" />
              <span>Sumber Spreadsheet</span>
            </button>

            {!isDefaultSpreadsheet && (DEFAULT_SPREADSHEET_ID || syncState.config.spreadsheetId) && (
              <button
                type="button"
                onClick={handleQuickResetDefault}
                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{DEFAULT_SPREADSHEET_ID ? 'Reset Default' : 'Kosongkan Sumber'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* MAIN CONTENT AREA */}
      <div 
        id="schedule-main-scroll"
        ref={mainScrollRef}
        onScroll={handleMainScroll}
        className={`flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-5 slim-scrollbar scroll-smooth overscroll-y-contain ${
          isSidebarCompact ? 'pb-16' : 'pb-28 md:pb-16'
        }`}
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {/* VIEW 1: SPREADSHEET MATRIX VIEW (CLEAN, LIGHTWEIGHT, READABLE IN BOTH CERAH & GELAP) */}
        {viewMode === 'spreadsheet' && (
          <>
            {filteredBranchesData.length === 0 ? (
              <div
                className={`border rounded-xl p-8 text-center my-4 ${
                  isLight
                    ? 'bg-white border-slate-200 shadow-xs'
                    : 'bg-[#13161F] border-[#222736]'
                }`}
              >
                <Calendar className={`w-8 h-8 mx-auto mb-2 ${isLight ? 'text-slate-400' : 'text-zinc-500'}`} />
                <div className={`text-sm font-semibold ${isLight ? 'text-slate-800' : 'text-zinc-200'}`}>
                  Tidak ada jadwal yang cocok dengan filter saat ini
                </div>
                <p className={`text-xs mt-1 ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                  Coba pilih hari lain, ganti cabang lokasi, atau matikan filter &ldquo;Ringkas Kosong&rdquo;.
                </p>
                {hideEmptyRowsAndCols && (
                  <button
                    type="button"
                    onClick={() => setHideEmptyRowsAndCols(false)}
                    className="mt-3 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
                  >
                    Tampilkan Seluruh Kelas & Kolom Jam
                  </button>
                )}
              </div>
            ) : (
              <>
                {visibleBranchesData.map(
                  ({ branch, totalStudents, densityVal, matchingClasses, activeSlotsByDay, activeSessionsCount }) => (
                  <section
                    key={branch.id}
                    className={`border rounded-xl overflow-hidden transition-colors ${
                      isLight
                        ? 'bg-white border-slate-300 shadow-sm'
                        : 'bg-[#13161E] border-[#242938] shadow-lg'
                    }`}
                  >
                    {/* Branch Section Header */}
                    <div
                      className={`px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${
                        isLight
                          ? 'bg-gradient-to-r from-slate-100 via-slate-50 to-slate-100 border-slate-200'
                          : 'bg-gradient-to-r from-[#181D29] via-[#161A24] to-[#181D29] border-[#262C3C]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-7 h-7 rounded-lg border flex items-center justify-center font-bold text-xs ${
                            isLight
                              ? 'bg-blue-50 border-blue-200 text-blue-600'
                              : 'bg-blue-500/15 border-blue-500/30 text-blue-400'
                          }`}
                        >
                          <MapPin className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3
                              className={`text-sm font-bold tracking-wide ${
                                isLight ? 'text-slate-900' : 'text-white'
                              }`}
                            >
                              {branch.name}
                            </h3>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                                isLight
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                              }`}
                            >
                              {matchingClasses.length} Kelas
                            </span>
                            {densityVal && densityVal !== '-' && (
                              <span
                                className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                                  isLight
                                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                }`}
                                title="Kerapatan Kelas (Rata-rata Siswa per Kelas)"
                              >
                                Kerapatan: {densityVal}
                              </span>
                            )}
                            {totalStudents > 0 && (
                              <span
                                className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                                  isLight
                                    ? 'bg-slate-100 text-slate-700 border-slate-300'
                                    : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                                }`}
                              >
                                👥 {totalStudents} Siswa
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                                isLight
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              }`}
                            >
                              {activeSessionsCount} Sesi Aktif
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyBranchWhatsApp(branch, matchingClasses)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                            isLight
                              ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700 shadow-2xs'
                              : 'bg-[#202636] hover:bg-[#293145] border-[#313950] text-zinc-200'
                          }`}
                          title="Salin Jadwal Cabang ke Format WhatsApp"
                        >
                          {copiedId === `wa-branch-${branch.id}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              <span className={isLight ? 'text-emerald-700 font-semibold' : 'text-emerald-300'}>
                                Tersalin!
                              </span>
                            </>
                          ) : (
                            <>
                              <Share2 className={`w-3.5 h-3.5 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                              <span>Salin WA Cabang</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Responsive Horizontal Scrollable Spreadsheet Table */}
                    <div className="overflow-x-auto slim-scrollbar">
                      <table className="w-full border-collapse text-left">
                        <caption className="sr-only">Jadwal Pembelajaran {activeSheetTitle} Cabang {branch.name}</caption>
                        <thead>
                          {/* Header Row 1: Day Group Headers */}
                          <tr
                            className={`border-b text-[11px] ${
                              isLight
                                ? 'bg-slate-100 border-slate-300'
                                : 'bg-[#161923] border-[#252A3A]'
                            }`}
                          >
                            <th
                              rowSpan={2}
                              className={`sm:sticky sm:left-0 sm:z-20 px-2.5 py-2 font-bold border-r w-[64px] min-w-[64px] text-center ${
                                isLight
                                  ? 'bg-slate-100 text-slate-700 border-slate-300'
                                  : 'bg-[#161923] text-zinc-300 border-[#262C3C]'
                              }`}
                            >
                              Jenjang
                            </th>
                            <th
                              rowSpan={2}
                              className={`sm:sticky sm:left-[64px] sm:z-20 px-2 py-2 font-bold border-r w-[56px] min-w-[56px] text-center ${
                                isLight
                                  ? 'bg-slate-100 text-slate-700 border-slate-300'
                                  : 'bg-[#161923] text-zinc-300 border-[#262C3C]'
                              }`}
                              title="Jumlah Siswa Perkelas"
                            >
                              Siswa
                            </th>
                            <th
                              rowSpan={2}
                              className={`sticky left-0 sm:left-[120px] z-20 px-2 sm:px-3 py-2 font-bold border-r-2 min-w-[78px] sm:min-w-[86px] ${
                                isLight
                                  ? 'bg-slate-100 text-blue-800 border-slate-300 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.12)]'
                                  : 'bg-[#161923] text-blue-300 border-[#31384D] shadow-[2px_0_8px_-2px_rgba(0,0,0,0.45)]'
                              }`}
                            >
                              Kelas
                            </th>

                            {visibleDays.map((d) => {
                              const slots = activeSlotsByDay[d.dayIndex] || [];
                              if (slots.length === 0) {
                                return (
                                  <th
                                    key={d.dayIndex}
                                    colSpan={1}
                                    className={`px-3 py-1.5 text-center font-semibold border-r ${
                                      isLight
                                        ? 'text-slate-400 border-slate-200 bg-slate-50'
                                        : 'text-zinc-500 border-[#262C3C] bg-[#141720]'
                                    }`}
                                  >
                                    {d.label}
                                  </th>
                                );
                              }
                              return (
                                <th
                                  key={d.dayIndex}
                                  colSpan={slots.length}
                                  className={`px-3 py-1.5 text-center font-bold border-r-2 ${
                                    isLight
                                      ? 'text-slate-800 border-slate-300 bg-blue-50/70'
                                      : 'text-zinc-100 border-[#2F364A] bg-[#1B2030]'
                                  }`}
                                >
                                  <div className="flex items-center justify-center gap-1.5">
                                    <Calendar
                                      className={`w-3 h-3 ${isLight ? 'text-blue-600' : 'text-blue-400'}`}
                                    />
                                    <span>{d.label}</span>
                                  </div>
                                </th>
                              );
                            })}
                          </tr>

                          {/* Header Row 2: Branch-Specific Time Slots */}
                          <tr
                            className={`border-b text-[11px] ${
                              isLight
                                ? 'bg-slate-50 border-slate-300'
                                : 'bg-[#141821] border-[#252A3A]'
                            }`}
                          >
                            {visibleDays.map((d) => {
                              const slots = activeSlotsByDay[d.dayIndex] || [];
                              const times = getBranchDayTimes(branch, currentPekanMeta.number, d.dayIndex);
                              if (slots.length === 0) {
                                return (
                                  <th
                                    key={`${d.dayIndex}-empty`}
                                    className={`px-2 py-1 text-center font-mono text-[10px] border-r ${
                                      isLight
                                        ? 'text-slate-400 border-slate-200'
                                        : 'text-zinc-600 border-[#262C3C]'
                                    }`}
                                  >
                                    Kosong
                                  </th>
                                );
                              }
                              return slots.map((si, idxInDay) => {
                                const tLabel = times[si] || `Sesi ${si + 1}`;
                                const isLastInDay = idxInDay === slots.length - 1;
                                return (
                                  <th
                                    key={`${d.dayIndex}-${si}`}
                                    className={`px-2.5 py-1.5 text-center font-mono font-semibold ${
                                      isLight
                                        ? 'text-amber-900 bg-amber-50/60'
                                        : 'text-amber-300/90 bg-[#171B26]'
                                    } ${
                                      isLastInDay
                                        ? isLight
                                          ? 'border-r-2 border-slate-300'
                                          : 'border-r-2 border-[#2F364A]'
                                        : isLight
                                        ? 'border-r border-slate-200'
                                        : 'border-r border-[#232836]'
                                    } ${
                                      cellStyle === 'readable'
                                        ? 'min-w-[148px]'
                                        : cellStyle === 'code'
                                        ? 'min-w-[115px]'
                                        : 'min-w-[92px]'
                                    }`}
                                  >
                                    <div className="flex items-center justify-center gap-1">
                                      <Clock
                                        className={`w-2.5 h-2.5 ${
                                          isLight ? 'text-amber-600' : 'text-amber-400/80'
                                        }`}
                                      />
                                      <span>{tLabel}</span>
                                    </div>
                                  </th>
                                );
                              });
                            })}
                          </tr>
                        </thead>

                        <tbody
                          className={`divide-y ${
                            isLight ? 'divide-slate-200' : 'divide-[#1E2330]'
                          }`}
                        >
                          {matchingClasses.map((cls) => {
                            const jMeta = JENJANG_MAP[cls.jenjang] || {
                              code: cls.jenjang,
                              label: cls.jenjang,
                              shortLabel: cls.jenjang,
                              group: 'SMA',
                              badgeClass: 'bg-zinc-700 text-zinc-200 border-zinc-600',
                              lightBadgeClass: 'bg-slate-200 text-slate-800 border-slate-300',
                            };

                            return (
                              <tr
                                key={cls.code}
                                className={`transition-colors group ${
                                  isLight ? 'hover:bg-slate-50/90' : 'hover:bg-[#181D28]/80'
                                }`}
                              >
                                {/* Sticky Col 1: Jenjang */}
                                <td
                                  className={`sm:sticky sm:left-0 sm:z-10 w-[64px] min-w-[64px] px-2 py-1.5 border-r text-center transition-colors ${
                                    isLight
                                      ? 'bg-white group-hover:bg-slate-50 border-slate-200'
                                      : 'bg-[#13161E] group-hover:bg-[#181D28] border-[#222736]'
                                  }`}
                                >
                                  <span
                                    className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                      isLight ? jMeta.lightBadgeClass : jMeta.badgeClass
                                    }`}
                                    title={jMeta.label}
                                  >
                                    {jMeta.shortLabel}
                                  </span>
                                </td>

                                {/* Sticky Col 2: Jumlah Siswa */}
                                <td
                                  className={`sm:sticky sm:left-[64px] sm:z-10 w-[56px] min-w-[56px] px-2 py-1.5 border-r text-center font-mono text-xs transition-colors ${
                                    isLight
                                      ? 'bg-white group-hover:bg-slate-50 border-slate-200 text-slate-700 font-semibold'
                                      : 'bg-[#13161E] group-hover:bg-[#181D28] border-[#222736] text-zinc-300'
                                  }`}
                                >
                                  {cls.students > 0 ? cls.students : '-'}
                                </td>

                                {/* Sticky Col 3: Kode Kelas */}
                                <td
                                  className={`sticky left-0 sm:left-[120px] z-10 px-2 sm:px-3 py-1.5 border-r-2 min-w-[78px] sm:min-w-[86px] font-mono text-xs font-bold whitespace-nowrap transition-colors ${
                                    isLight
                                      ? 'bg-white group-hover:bg-slate-50 border-slate-300 text-slate-900 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.12)]'
                                      : 'bg-[#13161E] group-hover:bg-[#181D28] border-[#2F364A] text-white shadow-[2px_0_8px_-2px_rgba(0,0,0,0.45)]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span>{cls.code}</span>
                                    {cls.note && (
                                      <span
                                        className={`text-[9px] font-sans font-normal px-1 rounded ${
                                          isLight
                                            ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                            : 'bg-amber-500/20 text-amber-300'
                                        }`}
                                        title={cls.note}
                                      >
                                        {cls.note}
                                      </span>
                                    )}
                                  </div>
                                </td>

                                {/* Schedule Cells per Day & Active Time Slot */}
                                {visibleDays.map((d) => {
                                  const slots = activeSlotsByDay[d.dayIndex] || [];
                                  const times = getBranchDayTimes(branch, currentPekanMeta.number, d.dayIndex);

                                  if (slots.length === 0) {
                                    return (
                                      <td
                                        key={`${cls.code}-${d.dayIndex}-empty`}
                                        className={`px-2 py-1.5 text-center text-[11px] border-r ${
                                          isLight
                                            ? 'text-slate-300 border-slate-200'
                                            : 'text-zinc-700 border-[#222736]'
                                        }`}
                                      >
                                        —
                                      </td>
                                    );
                                  }

                                  return slots.map((si, idxInDay) => {
                                    const isLastInDay = idxInDay === slots.length - 1;
                                    const timeStr = times[si] || '';
                                    const rawVal = getEffectiveCellValue(
                                      branch.id,
                                      cls.code,
                                      cls.cells,
                                      currentPekanMeta.number,
                                      d.dayIndex,
                                      si
                                    );
                                    const parsed = rawVal
                                      ? getParsedCell(rawVal, timeStr)
                                      : null;

                                    const cellBg = parsed
                                      ? isLight
                                        ? parsed.badgeMeta.lightBgClass
                                        : parsed.badgeMeta.bgClass
                                      : '';
                                    const cellBorder = parsed
                                      ? isLight
                                        ? parsed.badgeMeta.lightBorderClass
                                        : parsed.badgeMeta.borderClass
                                      : '';
                                    const cellText = parsed
                                      ? isLight
                                        ? parsed.badgeMeta.lightTextClass
                                        : parsed.badgeMeta.textClass
                                      : '';

                                    return (
                                      <td
                                        key={`${cls.code}-${d.dayIndex}-${si}`}
                                        onClick={() => {
                                          setSelectedCellModal({
                                            branch,
                                            classRow: cls,
                                            pekanNumber: currentPekanMeta.number,
                                            dayIndex: d.dayIndex,
                                            dayLabel: d.label,
                                            slotIndex: si,
                                            timeStr,
                                            rawValue: rawVal,
                                            parsed,
                                          });
                                        }}
                                        className={`p-1 align-middle cursor-pointer transition-all ${
                                          isLastInDay
                                            ? isLight
                                              ? 'border-r-2 border-slate-300'
                                              : 'border-r-2 border-[#2F364A]'
                                            : isLight
                                            ? 'border-r border-slate-200/80'
                                            : 'border-r border-[#1E2330]'
                                        } ${isLight ? 'hover:bg-blue-50/50' : 'hover:bg-[#22283A]'}`}
                                        title={
                                          parsed
                                            ? parsed.isStandard
                                              ? `${cls.code} • ${d.label} (${
                                                  parsed.startTime
                                                }${parsed.endTime ? `–${parsed.endTime}` : ''})\nMapel: ${
                                                  parsed.subjectName
                                                } (${parsed.subjectCode})\nPengajar: ${parsed.teacherName} (${
                                                  parsed.teacherCode
                                                })\nDurasi: ${parsed.durationMinutes} Menit\nKlik untuk detail & salin WA`
                                              : `${cls.code} • ${rawVal}`
                                            : `Slot kosong ${cls.code} (${d.label} ${timeStr})`
                                        }
                                      >
                                        {!parsed ? (
                                          <div
                                            className={`h-full min-h-[34px] flex items-center justify-center text-[10px] rounded border border-transparent hover:border-dashed ${
                                              isLight
                                                ? 'text-slate-300 hover:text-slate-500 hover:border-slate-300'
                                                : 'text-zinc-700/40 hover:text-zinc-400 hover:border-zinc-700'
                                            }`}
                                          >
                                            +
                                          </div>
                                        ) : !parsed.isStandard ? (
                                          /* Exam / Ujian Bersama / TryOut Banner Cell */
                                          <div
                                            className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold text-center shadow-2xs ${
                                              isLight
                                                ? 'bg-amber-100 border-amber-400 text-amber-900'
                                                : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                                            }`}
                                          >
                                            {parsed.raw}
                                          </div>
                                        ) : cellStyle === 'readable' ? (
                                          /* Mode Nama Jelas (Default - Best Readability) */
                                          <div
                                            className={`px-2 py-1.5 rounded-lg border ${cellBg} ${cellBorder} transition-transform active:scale-98`}
                                          >
                                            <div className="flex items-center justify-between gap-1">
                                              <span className={`text-[11px] font-bold ${cellText} truncate`}>
                                                {parsed.subjectShort}
                                              </span>
                                              <span
                                                className={`text-[10px] font-mono px-1 rounded shrink-0 ${
                                                  isLight
                                                    ? 'bg-white/80 text-slate-700 border border-slate-200/80 font-semibold'
                                                    : 'bg-black/30 text-zinc-200'
                                                }`}
                                              >
                                                {parsed.durationMinutes}&apos;
                                              </span>
                                            </div>
                                            <div
                                              className={`text-[11px] font-semibold truncate mt-0.5 ${
                                                isLight ? 'text-slate-900' : 'text-zinc-100'
                                              }`}
                                            >
                                              {parsed.teacherName}
                                            </div>
                                            <div
                                              className={`flex items-center justify-between text-[10px] font-mono mt-0.5 ${
                                                isLight ? 'text-slate-600' : 'text-zinc-400'
                                              }`}
                                            >
                                              <span>
                                                {parsed.subjectCode} - {parsed.teacherCode}
                                              </span>
                                              {parsed.startTime && parsed.endTime && (
                                                <span className={isLight ? 'text-slate-700 font-semibold' : 'text-zinc-300'}>
                                                  {parsed.startTime}–{parsed.endTime}
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                        ) : cellStyle === 'code' ? (
                                          /* Mode Kode Spreadsheet ("MM - MTN - 45" + Sub-label) */
                                          <div
                                            className={`px-2 py-1 rounded-md border ${cellBg} ${cellBorder} text-center`}
                                          >
                                            <div
                                              className={`font-mono text-xs font-bold ${cellText} whitespace-nowrap`}
                                            >
                                              {parsed.raw}
                                            </div>
                                            <div
                                              className={`text-[10px] truncate mt-0.5 ${
                                                isLight ? 'text-slate-700 font-medium' : 'text-zinc-300'
                                              }`}
                                            >
                                              {parsed.teacherName.split(',')[0]}
                                            </div>
                                          </div>
                                        ) : (
                                          /* Mode Ultra Padat */
                                          <div
                                            className={`px-1.5 py-0.5 rounded border ${cellBg} ${cellBorder} font-mono text-[11px] font-bold ${cellText} text-center whitespace-nowrap`}
                                          >
                                            {parsed.raw}
                                          </div>
                                        )}
                                      </td>
                                    );
                                  });
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )
              )}
              {filteredBranchesData.length > branchRenderLimit && (
                <div className="flex flex-wrap items-center justify-center gap-2 py-2">
                  <button
                    type="button"
                    onClick={() => setBranchRenderLimit((prev) => prev + 6)}
                    className={`px-3.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      isLight
                        ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800'
                        : 'bg-[#161A24] hover:bg-[#1E2330] border-[#2C3347] text-zinc-200'
                    }`}
                  >
                    Muat 6 Cabang Berikutnya ({filteredBranchesData.length - branchRenderLimit} tersisa)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBranchRenderLimit(filteredBranchesData.length)}
                    className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    Tampilkan Semua ({filteredBranchesData.length} Cabang)
                  </button>
                </div>
              )}
              </>
            )}
          </>
        )}

        {/* VIEW 2: CARD VIEW PER CLASS (COMFORTABLE FOR MOBILE / SIDEBAR) */}
        {viewMode === 'cards' && (
          <div className="space-y-4">
            {/* If a single branch is filtered, provide a clean return button */}
            {selectedBranchId !== 'all_active' && selectedBranchId !== 'all' && (
              <div className="flex items-center justify-between px-1">
                <button
                  type="button"
                  onClick={() => setSelectedBranchId('all_active')}
                  className={`text-xs font-semibold flex items-center gap-1.5 hover:underline cursor-pointer ${
                    isLight ? 'text-blue-700' : 'text-blue-400'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Kembali ke Tampilan Semua Cabang Aktif</span>
                </button>
                <span className={`text-[11px] font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                  Memfilter 1 Cabang Khusus
                </span>
              </div>
            )}

            {visibleBranchesData.map(({ branch, matchingClasses }) => (
              <div key={branch.id} className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <MapPin className={`w-4 h-4 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                    <h3 className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      {branch.name}
                    </h3>
                    <span className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                      ({matchingClasses.length} Kelas)
                    </span>
                  </div>
                </div>

                <div
                  className={`grid gap-3 ${
                    isSidebarCompact
                      ? 'grid-cols-1'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
                  }`}
                >
                  {matchingClasses.map((cls) => {
                    const jMeta = JENJANG_MAP[cls.jenjang];
                    const classSessions: {
                      dayLabel: string;
                      dayName: string;
                      dayIndex: number;
                      slotIndex: number;
                      timeStr: string;
                      raw: string;
                      parsed: ParsedScheduleCell;
                    }[] = [];

                    for (const d of visibleDays) {
                      const times = getBranchDayTimes(branch, currentPekanMeta.number, d.dayIndex);
                      for (let si = 0; si < d.slotCount; si++) {
                        const raw = getEffectiveCellValue(
                          branch.id,
                          cls.code,
                          cls.cells,
                          currentPekanMeta.number,
                          d.dayIndex,
                          si
                        );
                        if (!raw) continue;
                        const p = getParsedCell(raw, times[si] || '');
                        if (p) {
                          classSessions.push({
                            dayLabel: d.label,
                            dayName: d.dayName,
                            dayIndex: d.dayIndex,
                            slotIndex: si,
                            timeStr: times[si] || '',
                            raw,
                            parsed: p,
                          });
                        }
                      }
                    }

                    return (
                      <div
                        key={cls.code}
                        className={`border rounded-xl overflow-hidden flex flex-col justify-between ${
                          isLight
                            ? 'bg-white border-slate-300 shadow-xs'
                            : 'bg-[#141822] border-[#252B3B] shadow-md'
                        }`}
                      >
                        <div>
                          {/* Card Header */}
                          <div
                            className={`px-3.5 py-2.5 border-b flex items-center justify-between ${
                              isLight
                                ? 'bg-slate-50 border-slate-200'
                                : 'bg-[#191E2B] border-[#252B3B]'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono text-sm font-bold ${
                                  isLight ? 'text-slate-900' : 'text-white'
                                }`}
                              >
                                {cls.code}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                  jMeta
                                    ? isLight
                                      ? jMeta.lightBadgeClass
                                      : jMeta.badgeClass
                                    : isLight
                                    ? 'bg-slate-200 text-slate-700 border-slate-300'
                                    : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                                }`}
                              >
                                {jMeta?.shortLabel || cls.jenjang}
                              </span>
                            </div>
                            <span
                              className={`text-[11px] font-mono ${
                                isLight ? 'text-slate-600' : 'text-zinc-400'
                              }`}
                            >
                              👥 {cls.students || 0} Siswa
                            </span>
                          </div>

                          {/* Sessions List */}
                          <div className="p-2.5 space-y-2">
                            {classSessions.length === 0 ? (
                              <div
                                className={`text-xs text-center py-4 ${
                                  isLight ? 'text-slate-400' : 'text-zinc-500'
                                }`}
                              >
                                Tidak ada jadwal pada hari ini
                              </div>
                            ) : (
                              classSessions.map((ses, idx) => (
                                <div
                                  key={idx}
                                  onClick={() => {
                                    setSelectedCellModal({
                                      branch,
                                      classRow: cls,
                                      pekanNumber: currentPekanMeta.number,
                                      dayIndex: ses.dayIndex,
                                      dayLabel: ses.dayLabel,
                                      slotIndex: ses.slotIndex,
                                      timeStr: ses.timeStr,
                                      rawValue: ses.raw,
                                      parsed: ses.parsed,
                                    });
                                  }}
                                  className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
                                    isLight
                                      ? `${ses.parsed.badgeMeta.lightBgClass} ${ses.parsed.badgeMeta.lightBorderClass} hover:brightness-98`
                                      : `${ses.parsed.badgeMeta.bgClass} ${ses.parsed.badgeMeta.borderClass} hover:brightness-110`
                                  }`}
                                >
                                  <div
                                    className={`flex items-center justify-between text-[11px] font-mono mb-1 ${
                                      isLight ? 'text-slate-600' : 'text-zinc-300'
                                    }`}
                                  >
                                    <span
                                      className={`font-sans font-semibold ${
                                        isLight ? 'text-slate-800' : 'text-zinc-200'
                                      }`}
                                    >
                                      {ses.dayName}
                                    </span>
                                    <span>
                                      ⏰ {ses.parsed.startTime || 'Jadwal'}
                                      {ses.parsed.endTime ? ` – ${ses.parsed.endTime}` : ''} (
                                      {ses.parsed.durationMinutes}m)
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-2">
                                    <div>
                                      <div
                                        className={`text-xs font-bold ${
                                          isLight
                                            ? ses.parsed.badgeMeta.lightTextClass
                                            : ses.parsed.badgeMeta.textClass
                                        }`}
                                      >
                                        {ses.parsed.subjectName}
                                      </div>
                                      {ses.parsed.teacherName && (
                                        <div
                                          className={`text-xs font-medium mt-0.5 ${
                                            isLight ? 'text-slate-800' : 'text-zinc-100'
                                          }`}
                                        >
                                          👨‍🏫 {ses.parsed.teacherName} ({ses.parsed.teacherCode})
                                        </div>
                                      )}
                                    </div>
                                    <span
                                      className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded shrink-0 ${
                                        isLight
                                          ? 'bg-white/90 text-slate-800 border border-slate-300'
                                          : 'bg-black/30 text-zinc-200'
                                      }`}
                                    >
                                      {ses.raw}
                                    </span>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {filteredBranchesData.length > branchRenderLimit && (
              <div className="flex flex-wrap items-center justify-center gap-2 py-2">
                <button
                  type="button"
                  onClick={() => setBranchRenderLimit((prev) => prev + 6)}
                  className={`px-3.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                    isLight
                      ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800'
                      : 'bg-[#161A24] hover:bg-[#1E2330] border-[#2C3347] text-zinc-200'
                  }`}
                >
                  Muat 6 Cabang Berikutnya ({filteredBranchesData.length - branchRenderLimit} tersisa)
                </button>
                <button
                  type="button"
                  onClick={() => setBranchRenderLimit(filteredBranchesData.length)}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Tampilkan Semua ({filteredBranchesData.length} Cabang)
                </button>
              </div>
            )}
          </div>
        )}

        {/* VIEW 3: DATA PENGAJAR & JADWAL PER PENGAJAR */}
        {viewMode === 'teachers' && (
          <div className="space-y-3">
            <div
              className={`border rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 ${
                isLight ? 'bg-white border-slate-300 shadow-2xs' : 'bg-[#141822] border-[#252B3B]'
              }`}
            >
              <div>
                <h3
                  className={`text-xs sm:text-sm font-bold flex items-center gap-2 ${
                    isLight ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  <UserCheck className={`w-4 h-4 ${isLight ? 'text-emerald-600' : 'text-emerald-400'}`} />
                  <span>Direktori Data Pengajar &amp; Beban Mengajar ({teacherSchedulesList.length} Pengajar)</span>
                </h3>
                <p className={`text-[11px] ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                  Terintegrasi langsung dengan sheet &ldquo;Data Pengajar&rdquo; — lengkap dengan No. HP WA, Level, Status Mitra/Tetap, dan Salin Jadwal WA 1-Klik.
                </p>
              </div>
            </div>

            <div
              className={`grid gap-3 ${
                isSidebarCompact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {visibleTeachersList.map((t) => (
                <div
                  key={t.code}
                  className={`border rounded-xl overflow-hidden flex flex-col justify-between ${
                    isLight
                      ? 'bg-white border-slate-300 shadow-xs'
                      : 'bg-[#141822] border-[#252B3B] shadow-md'
                  }`}
                >
                  <div>
                    {/* Teacher Header */}
                    <div
                      className={`p-3 border-b flex items-start justify-between gap-2 ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#191E2B] border-[#252B3B]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-md border font-mono text-xs font-bold ${
                              isLight
                                ? 'bg-blue-100 border-blue-300 text-blue-800'
                                : 'bg-blue-500/20 border-blue-500/40 text-blue-300'
                            }`}
                          >
                            {t.code}
                          </span>
                          <h4
                            className={`text-xs sm:text-sm font-bold ${
                              isLight ? 'text-slate-900' : 'text-white'
                            }`}
                          >
                            {t.name}
                          </h4>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap mt-1.5 text-[11px]">
                          <span
                            className={`px-1.5 py-0.5 rounded border ${
                              isLight
                                ? 'bg-white text-slate-700 border-slate-300'
                                : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                            }`}
                          >
                            Level: {t.level}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded border ${
                              t.status === 'Tetap' || t.status === 'ZT Plus'
                                ? isLight
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300 font-semibold'
                                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : isLight
                                ? 'bg-slate-100 text-slate-700 border-slate-300'
                                : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                            }`}
                          >
                            {t.status}
                          </span>
                          {t.snbt && t.snbt.length > 0 && (
                            <span
                              className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                                isLight
                                  ? 'bg-purple-100 text-purple-800 border-purple-300'
                                  : 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                              }`}
                            >
                              SNBT: {t.snbt.join(', ')}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-xs font-bold font-mono ${
                            isLight ? 'text-emerald-700' : 'text-emerald-300'
                          }`}
                        >
                          {t.sessions.length} Sesi
                        </div>
                        <div className={`text-[10px] font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                          {t.totalMinutes} mnt
                        </div>
                      </div>
                    </div>

                    {/* Teacher Sessions in Current Pekan */}
                    <div className="p-2.5 space-y-1.5 max-h-60 overflow-y-auto">
                      {t.sessions.length === 0 ? (
                        <div
                          className={`text-xs text-center py-3 ${
                            isLight ? 'text-slate-400' : 'text-zinc-500'
                          }`}
                        >
                          Tidak ada sesi mengajar pada filter pekan/hari ini
                        </div>
                      ) : (
                        t.sessions.map((s, idx) => (
                          <div
                            key={idx}
                            className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 text-xs ${
                              isLight
                                ? 'bg-slate-50 border-slate-200'
                                : 'bg-[#1A202E] border-[#283044]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div
                                className={`font-semibold truncate ${
                                  isLight ? 'text-slate-800' : 'text-zinc-200'
                                }`}
                              >
                                {s.dayLabel} •{' '}
                                <span
                                  className={`font-mono ${
                                    isLight ? 'text-amber-700' : 'text-amber-300'
                                  }`}
                                >
                                  {s.startTime}
                                  {s.endTime ? `–${s.endTime}` : ''}
                                </span>
                              </div>
                              <div
                                className={`text-[11px] truncate ${
                                  isLight ? 'text-slate-600' : 'text-zinc-400'
                                }`}
                              >
                                📍 {s.branchName} • Kelas{' '}
                                <strong className={isLight ? 'text-slate-900' : 'text-white'}>
                                  {s.classCode}
                                </strong>{' '}
                                ({s.subjectName})
                              </div>
                            </div>
                            <span
                              className={`font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                                isLight
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200 font-semibold'
                                  : 'bg-black/30 text-blue-300'
                              }`}
                            >
                              {s.duration}&apos;
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Teacher Footer Actions (Phone & WA Copy) */}
                  <div
                    className={`px-3 py-2 border-t flex items-center justify-between gap-2 ${
                      isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#161A25] border-[#242A3A]'
                    }`}
                  >
                    <div
                      className={`text-[11px] font-mono flex items-center gap-1.5 truncate ${
                        isLight ? 'text-slate-700' : 'text-zinc-300'
                      }`}
                    >
                      <Phone
                        className={`w-3 h-3 shrink-0 ${
                          isLight ? 'text-emerald-600' : 'text-emerald-400'
                        }`}
                      />
                      <span>{t.phone || 'No HP belum tercatat'}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {t.phone && (
                        <a
                          href={`https://wa.me/${t.phone.replace(/[^0-9]/g, '').replace(/^0/, '62')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 ${
                            isLight
                              ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                              : 'bg-emerald-600/20 hover:bg-emerald-600/30 border-emerald-500/40 text-emerald-300'
                          }`}
                          title="Chat WhatsApp Pengajar"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>WA</span>
                        </a>
                      )}
                      {t.sessions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleCopyTeacherWhatsApp(t)}
                          className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                            isLight
                              ? 'bg-blue-50 hover:bg-blue-100 border-blue-300 text-blue-800'
                              : 'bg-blue-600/20 hover:bg-blue-600/30 border-blue-500/40 text-blue-300'
                          }`}
                          title="Salin Format WA Jadwal Mengajar Pengajar"
                        >
                          {copiedId === `wa-tchr-${t.code}` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span>Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Salin Jadwal</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openShareModalForTeacher(t.code)}
                        className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                          isLight
                            ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                            : 'bg-emerald-600/20 hover:bg-emerald-600/30 border-emerald-500/40 text-emerald-300'
                        }`}
                        title="Share Jadwal & Unduh Story PNG WhatsApp Pengajar"
                      >
                        <Share2 className="w-3 h-3" />
                        <span>Share</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {teacherSchedulesList.length > teacherRenderLimit && (
              <div className="flex flex-wrap items-center justify-center gap-2 py-2">
                <button
                  type="button"
                  onClick={() => setTeacherRenderLimit((prev) => prev + 24)}
                  className={`px-3.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                    isLight
                      ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800'
                      : 'bg-[#161A24] hover:bg-[#1E2330] border-[#2C3347] text-zinc-200'
                  }`}
                >
                  Muat 24 Pengajar Berikutnya ({teacherSchedulesList.length - teacherRenderLimit} tersisa)
                </button>
                <button
                  type="button"
                  onClick={() => setTeacherRenderLimit(teacherSchedulesList.length)}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Tampilkan Semua ({teacherSchedulesList.length} Pengajar)
                </button>
              </div>
            )}
          </div>
        )}

        {/* VIEW 4: REALISASI PERTEMUAN & TARGET SILABUS */}
        {viewMode === 'realisasi' && (
          <div className="space-y-4">
            <div
              className={`border rounded-xl p-3.5 ${
                isLight ? 'bg-white border-slate-300 shadow-2xs' : 'bg-[#141822] border-[#252B3B]'
              }`}
            >
              <h3
                className={`text-sm font-bold flex items-center gap-2 ${
                  isLight ? 'text-slate-900' : 'text-white'
                }`}
              >
                <Award className={`w-4 h-4 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                <span>Rekap Realisasi Pertemuan &amp; Target Silabus ({activeSheetTitle})</span>
              </h3>
              <p className={`text-xs mt-1 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                Menampilkan jumlah pertemuan yang telah terjadwal pada{' '}
                <strong className={isLight ? 'text-slate-900' : 'text-zinc-200'}>
                  &ldquo;{activeSheetTitle}&rdquo;
                </strong>{' '}
                dibandingkan dengan target silabus acuan. Angka hijau menunjukkan sesuai target, angka merah menunjukkan kekurangan sesi.
              </p>
            </div>

            {/* If a single branch is filtered, provide a clean return button */}
            {selectedBranchId !== 'all_active' && selectedBranchId !== 'all' && (
              <div className="flex items-center justify-between px-1">
                <button
                  type="button"
                  onClick={() => setSelectedBranchId('all_active')}
                  className={`text-xs font-semibold flex items-center gap-1.5 hover:underline cursor-pointer ${
                    isLight ? 'text-blue-700' : 'text-blue-400'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Kembali ke Tampilan Semua Cabang Aktif</span>
                </button>
                <span className={`text-[11px] font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                  Memfilter 1 Cabang Khusus
                </span>
              </div>
            )}

            {visibleBranchesData.map(({ branch, matchingClasses }) => {
              const subjSet = new Set<string>();
              matchingClasses.forEach((cls) => {
                if (cls.realisasi) {
                  Object.keys(cls.realisasi).forEach((k) => subjSet.add(k));
                }
              });
              const activeSubjCodes = Array.from(subjSet).sort();

              if (activeSubjCodes.length === 0) return null;

              return (
                <div
                  key={branch.id}
                  className={`border rounded-xl overflow-hidden ${
                    isLight
                      ? 'bg-white border-slate-300 shadow-xs'
                      : 'bg-[#13161E] border-[#242938] shadow-md'
                  }`}
                >
                  <div
                    className={`px-3.5 py-2.5 border-b flex items-center justify-between ${
                      isLight ? 'bg-slate-100 border-slate-200' : 'bg-[#181D29] border-[#262C3C]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <MapPin className={`w-4 h-4 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                      <h4
                        className={`text-xs sm:text-sm font-bold ${
                          isLight ? 'text-slate-900' : 'text-white'
                        }`}
                      >
                        {branch.name}
                      </h4>
                    </div>
                    <span className={`text-[11px] font-mono ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                      {matchingClasses.length} Kelas
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <caption className="sr-only">Rekap Realisasi Pertemuan dan Target Silabus {activeSheetTitle} Cabang {branch.name}</caption>
                      <thead>
                        <tr
                          className={`border-b text-[11px] ${
                            isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-700'
                              : 'bg-[#161A25] border-[#252A3A] text-zinc-300'
                          }`}
                        >
                          <th
                            className={`sticky left-0 z-10 px-2.5 py-2 border-r ${
                              isLight ? 'bg-slate-50 border-slate-300' : 'bg-[#161A25] border-[#252A3A]'
                            }`}
                          >
                            Kelas
                          </th>
                          <th
                            className={`px-2.5 py-2 border-r text-center ${
                              isLight ? 'border-slate-300' : 'border-[#252A3A]'
                            }`}
                          >
                            Jenjang
                          </th>
                          <th
                            className={`px-2.5 py-2 border-r text-center ${
                              isLight ? 'border-slate-300' : 'border-[#252A3A]'
                            }`}
                          >
                            Awal Mulai
                          </th>
                          {activeSubjCodes.map((sc) => (
                            <th
                              key={sc}
                              className={`px-2.5 py-2 border-r text-center font-mono ${
                                isLight ? 'border-slate-300' : 'border-[#252A3A]'
                              }`}
                              title={SUBJECT_MASTER_MAP[sc]?.name || sc}
                            >
                              <div>{sc}</div>
                              <div
                                className={`text-[9px] font-sans font-normal truncate max-w-[64px] ${
                                  isLight ? 'text-slate-500' : 'text-zinc-400'
                                }`}
                              >
                                {SUBJECT_MASTER_MAP[sc]?.shortName || sc}
                              </div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-[#1E2330]'}`}>
                        {matchingClasses.map((cls) => {
                          const jMeta = JENJANG_MAP[cls.jenjang];
                          const targets = SYLLABUS_SMT1_TARGETS[cls.jenjang] || {};

                          return (
                            <tr
                              key={cls.code}
                              className={isLight ? 'hover:bg-slate-50' : 'hover:bg-[#181D28]'}
                            >
                              <td
                                className={`sticky left-0 z-10 px-2.5 py-1.5 border-r font-mono font-bold ${
                                  isLight
                                    ? 'bg-white border-slate-300 text-slate-900'
                                    : 'bg-[#13161E] border-[#222736] text-white'
                                }`}
                              >
                                {cls.code}
                              </td>
                              <td
                                className={`px-2 py-1.5 border-r text-center ${
                                  isLight ? 'border-slate-200' : 'border-[#222736]'
                                }`}
                              >
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    jMeta
                                      ? isLight
                                        ? jMeta.lightBadgeClass
                                        : jMeta.badgeClass
                                      : 'bg-zinc-800 text-zinc-300'
                                  }`}
                                >
                                  {jMeta?.shortLabel || cls.jenjang}
                                </span>
                              </td>
                              <td
                                className={`px-2 py-1.5 border-r text-center font-mono text-[11px] ${
                                  isLight
                                    ? 'border-slate-200 text-slate-700'
                                    : 'border-[#222736] text-zinc-300'
                                }`}
                              >
                                {cls.awalKbm || cls.note || '-'}
                              </td>
                              {activeSubjCodes.map((sc) => {
                                const pair = cls.realisasi?.[sc];
                                const target = targets[sc];
                                if (!pair) {
                                  return (
                                    <td
                                      key={sc}
                                      className={`px-2 py-1.5 border-r text-center font-mono ${
                                        isLight
                                          ? 'border-slate-200 text-slate-300'
                                          : 'border-[#1E2330] text-zinc-600'
                                      }`}
                                    >
                                      —
                                    </td>
                                  );
                                }
                                const [done, diff] = pair;
                                return (
                                  <td
                                    key={sc}
                                    className={`px-2 py-1.5 border-r text-center font-mono ${
                                      isLight ? 'border-slate-200' : 'border-[#1E2330]'
                                    }`}
                                    title={`Realisasi: ${done} pertemuan${
                                      target ? ` | Target Silabus: ${target}` : ''
                                    }${diff !== 0 ? ` | Selisih: ${diff}` : ''}`}
                                  >
                                    <div
                                      className={`font-bold ${
                                        isLight ? 'text-slate-900' : 'text-zinc-100'
                                      }`}
                                    >
                                      {done > 0 ? done : 0}
                                    </div>
                                    {diff !== 0 && (
                                      <div
                                        className={`text-[10px] font-bold ${
                                          diff < 0
                                            ? isLight
                                              ? 'text-rose-600'
                                              : 'text-rose-400'
                                            : isLight
                                            ? 'text-emerald-600'
                                            : 'text-emerald-400'
                                        }`}
                                      >
                                        {diff > 0 ? `+${diff}` : diff}
                                      </div>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}

            {filteredBranchesData.length > branchRenderLimit && (
              <div className="flex flex-wrap items-center justify-center gap-2 py-2">
                <button
                  type="button"
                  onClick={() => setBranchRenderLimit((prev) => prev + 6)}
                  className={`px-3.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                    isLight
                      ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800'
                      : 'bg-[#161A24] hover:bg-[#1E2330] border-[#2C3347] text-zinc-200'
                  }`}
                >
                  Muat 6 Cabang Berikutnya ({filteredBranchesData.length - branchRenderLimit} tersisa)
                </button>
                <button
                  type="button"
                  onClick={() => setBranchRenderLimit(filteredBranchesData.length)}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Tampilkan Semua ({filteredBranchesData.length} Cabang)
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* FLOATING QUICK SCROLL CONTROLLER (Ke Atas / Ke Bawah) */}
      <div className="fixed mobile-fab-offset right-3 sm:right-5 z-30 flex items-center gap-2 select-none pointer-events-auto">
        {!scrollProgress.isScrolled ? (
          <button
            type="button"
            onClick={() => {
              mainScrollRef.current?.scrollBy({ top: 480, behavior: 'smooth' });
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-xl shadow-blue-600/30 transition-all hover:scale-105 cursor-pointer ring-2 ring-blue-400/30"
            title="Klik untuk Scroll Tabel Jadwal ke Bawah"
          >
            <ChevronDown className="w-4 h-4 animate-bounce" />
            <span>Scroll ke Bawah</span>
          </button>
        ) : (
          <div className={`flex items-center gap-1.5 backdrop-blur-md border p-1.5 rounded-full ${
            isLight
              ? 'bg-white/95 border-slate-300 shadow-xl'
              : 'bg-[#161922]/95 border-[#2A3144] shadow-2xl'
          }`}>
            <button
              type="button"
              onClick={() => {
                mainScrollRef.current?.scrollBy({ top: 400, behavior: 'smooth' });
              }}
              className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                isLight
                  ? 'hover:bg-slate-100 text-slate-600 hover:text-slate-900'
                  : 'hover:bg-white/10 text-zinc-300 hover:text-white'
              }`}
              title="Scroll Lebih ke Bawah"
              aria-label="Scroll Lebih ke Bawah"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
            <span className={`text-[10px] font-mono font-bold px-1.5 min-w-[36px] text-center ${
              isLight ? 'text-blue-700' : 'text-blue-400'
            }`}>
              {scrollProgress.percent}%
            </span>
            <button
              type="button"
              onClick={() => {
                mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition-all cursor-pointer shadow-md hover:scale-105"
              title="Kembali ke Paling Atas"
            >
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Ke Atas</span>
            </button>
          </div>
        )}
      </div>

      {/* MODAL 1: CELL DETAIL, TEACHER WA CONTACT, & QUICK EDIT */}
      {selectedCellModal &&
        renderModalPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
            onClick={() => setSelectedCellModal(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="cell-detail-modal-title"
            data-schedule-subdialog="true"
          >
          <div
            className={`border rounded-2xl w-full max-w-md overflow-hidden shadow-2xl ${
              isLight
                ? 'bg-white border-slate-300 text-slate-900'
                : 'bg-[#151923] border-[#2A3142] text-zinc-100'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div
              className={`px-4 py-3 border-b flex items-center justify-between ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#1A1F2C] border-[#282F40]'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono text-sm font-bold px-2 py-0.5 rounded border ${
                    isLight
                      ? 'bg-blue-100 text-blue-800 border-blue-300'
                      : 'bg-blue-500/20 text-white border-blue-500/40'
                  }`}
                >
                  {selectedCellModal.classRow.code}
                </span>
                <div>
                  <h3 id="cell-detail-modal-title" className={`text-xs font-bold ${isLight ? 'text-slate-900' : 'text-zinc-100'}`}>
                    Cabang {selectedCellModal.branch.name}
                  </h3>
                  <div className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                    {selectedCellModal.dayLabel} • Jam{' '}
                    {selectedCellModal.timeStr || `Sesi ${selectedCellModal.slotIndex + 1}`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCellModal(null)}
                aria-label="Tutup jendela detail sesi"
                className={`p-1 rounded-lg cursor-pointer ${
                  isLight
                    ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
                    : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 space-y-4">
              {selectedCellModal.parsed && selectedCellModal.parsed.isStandard && (
                <div
                  className={`p-3.5 rounded-xl border space-y-2.5 ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#1A202E] border-[#2C354B]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`px-2 py-0.5 rounded-md text-xs font-bold border ${
                        isLight
                          ? `${selectedCellModal.parsed.badgeMeta.lightBgClass} ${selectedCellModal.parsed.badgeMeta.lightTextClass} ${selectedCellModal.parsed.badgeMeta.lightBorderClass}`
                          : `${selectedCellModal.parsed.badgeMeta.bgClass} ${selectedCellModal.parsed.badgeMeta.textClass} ${selectedCellModal.parsed.badgeMeta.borderClass}`
                      }`}
                    >
                      {selectedCellModal.parsed.subjectCode} — {selectedCellModal.parsed.subjectName}
                    </span>
                    <span
                      className={`font-mono text-xs font-semibold ${
                        isLight ? 'text-amber-700' : 'text-amber-300'
                      }`}
                    >
                      ⏰ {selectedCellModal.parsed.startTime}
                      {selectedCellModal.parsed.endTime ? ` – ${selectedCellModal.parsed.endTime}` : ''} (
                      {selectedCellModal.parsed.durationMinutes} mnt)
                    </span>
                  </div>

                  <div
                    className={`pt-2 border-t flex items-center justify-between gap-2 ${
                      isLight ? 'border-slate-200' : 'border-[#262E42]'
                    }`}
                  >
                    <div>
                      <div className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                        Pengajar:
                      </div>
                      <div className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                        {selectedCellModal.parsed.teacherName}{' '}
                        <span className={`font-mono ${isLight ? 'text-blue-700' : 'text-blue-300'}`}>
                          ({selectedCellModal.parsed.teacherCode})
                        </span>
                      </div>
                      <div
                        className={`text-xs font-mono mt-0.5 ${
                          isLight ? 'text-slate-600' : 'text-zinc-400'
                        }`}
                      >
                        📱 {selectedCellModal.parsed.teacherPhone || 'Nomor WA belum terdaftar'} •{' '}
                        {selectedCellModal.parsed.teacherStatus}
                      </div>
                    </div>

                    {selectedCellModal.parsed.teacherPhone && (
                      <a
                        href={`https://wa.me/${selectedCellModal.parsed.teacherPhone
                          .replace(/[^0-9]/g, '')
                          .replace(/^0/, '62')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 shadow-sm"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Chat WA</span>
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Read-Only Footer Actions */}
              <div className="flex items-center justify-between gap-2 pt-2">
                {selectedCellModal.rawValue && (
                  <button
                    type="button"
                    onClick={() => {
                      const p = selectedCellModal.parsed;
                      const text = p?.isStandard
                        ? `📍 *${selectedCellModal.branch.name} — Kelas ${selectedCellModal.classRow.code}*\n🗓️ ${selectedCellModal.dayLabel}\n⏰ ${p.startTime}${p.endTime ? ` - ${p.endTime}` : ''} (${p.durationMinutes} mnt)\n📘 Mapel: *${p.subjectName}* (${p.subjectCode})\n👨‍🏫 Pengajar: *${p.teacherName}* (${p.teacherCode})`
                        : `📍 ${selectedCellModal.branch.name} (${selectedCellModal.classRow.code}) • ${selectedCellModal.dayLabel} ${selectedCellModal.timeStr}: ${selectedCellModal.rawValue}`;
                      handleCopy(text, 'modal-copy', 'Detail sesi disalin ke clipboard!');
                    }}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                      isLight
                        ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                        : 'bg-[#202636] hover:bg-[#283044] border-[#323B52] text-zinc-200'
                    }`}
                  >
                    <Copy className={`w-3.5 h-3.5 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                    <span>Salin Info Sesi</span>
                  </button>
                )}

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setSelectedCellModal(null)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      isLight
                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                    }`}
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: KAMUS KODE MAPEL, JENJANG, & PENGAJAR */}
      {isLegendOpen &&
        renderModalPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
            onClick={() => setIsLegendOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="legend-modal-title"
            data-schedule-subdialog="true"
          >
          <div
            className={`border rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl ${
              isLight
                ? 'bg-white border-slate-300 text-slate-900'
                : 'bg-[#141822] border-[#282F42] text-zinc-100'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`px-4 py-3 border-b flex items-center justify-between ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#191E2B] border-[#262D40]'
              }`}
            >
              <div className="flex items-center gap-2">
                <BookOpen className={`w-4 h-4 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                <h3 id="legend-modal-title" className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  Kamus Kode Jadwal ({activeSheetTitle} &bull; {Object.keys(dataset.teachers).length} Pengajar)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsLegendOpen(false)}
                aria-label="Tutup jendela kamus kode"
                className={`p-1 rounded-lg cursor-pointer ${
                  isLight
                    ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
                    : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`p-3 border-b ${isLight ? 'border-slate-200' : 'border-[#222838]'}`}>
              <input
                type="text"
                value={legendSearch}
                onChange={(e) => setLegendSearch(e.target.value)}
                placeholder="Cari kode mapel (MM, EE, II), jenjang (V, H, E, L, Z), atau nama/kode pengajar..."
                className={`w-full px-3 py-1.5 rounded-lg border text-xs focus:outline-none focus:border-blue-500 ${
                  isLight
                    ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'
                    : 'bg-[#0F1219] border-[#272E40] text-white placeholder-zinc-500'
                }`}
              />
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Section 1: Kode Jenjang */}
              <div>
                <h4
                  className={`text-xs font-bold uppercase tracking-wider mb-2 ${
                    isLight ? 'text-blue-700' : 'text-blue-300'
                  }`}
                >
                  1. Kode Jenjang Kelas ({activeSheetTitle})
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {Object.values(JENJANG_MAP).map((j) => (
                    <div
                      key={j.code}
                      className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-2 ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#181D29] border-[#262D40]'
                      }`}
                    >
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-xs font-bold border ${
                          isLight ? j.lightBadgeClass : j.badgeClass
                        }`}
                      >
                        {j.code}
                      </span>
                      <span className={`text-xs ${isLight ? 'text-slate-800' : 'text-zinc-200'}`}>
                        {j.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 2: Kode Bidang Studi */}
              <div>
                <h4
                  className={`text-xs font-bold uppercase tracking-wider mb-2 ${
                    isLight ? 'text-emerald-700' : 'text-emerald-300'
                  }`}
                >
                  2. Kode Bidang Studi / Mata Pelajaran
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {filteredLegendSubjects.map((s) => (
                      <div
                        key={s.code}
                        className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-2 ${
                          isLight
                            ? `${s.lightBgClass} ${s.lightBorderClass}`
                            : `${s.bgClass} ${s.borderClass}`
                        }`}
                      >
                        <span
                          className={`font-mono text-xs font-bold w-7 ${
                            isLight ? s.lightTextClass : s.textClass
                          }`}
                        >
                          {s.code}
                        </span>
                        <span
                          className={`text-xs truncate ${
                            isLight ? 'text-slate-900 font-medium' : 'text-zinc-100'
                          }`}
                        >
                          {s.name}
                        </span>
                      </div>
                    ))}
                </div>
              </div>

              {/* Section 3: Kode Pengajar */}
              <div>
                <h4
                  className={`text-xs font-bold uppercase tracking-wider mb-2 ${
                    isLight ? 'text-amber-700' : 'text-amber-300'
                  }`}
                >
                  3. Daftar Kode Pengajar (Data Pengajar)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {filteredLegendTeachers.map((t) => (
                      <div
                        key={t.code}
                        className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                          isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#181D29] border-[#262D40]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-mono text-xs font-bold ${
                                isLight ? 'text-blue-700' : 'text-blue-300'
                              }`}
                            >
                              {t.code}
                            </span>
                            <span
                              className={`text-xs font-medium truncate ${
                                isLight ? 'text-slate-900' : 'text-zinc-100'
                              }`}
                            >
                              {t.name}
                            </span>
                          </div>
                          <div
                            className={`text-[10px] font-mono ${
                              isLight ? 'text-slate-500' : 'text-zinc-400'
                            }`}
                          >
                            {t.phone || '-'} • {t.level}
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2.5: SHARE JADWAL (EKSPOR PER KELAS & BROADCAST TEXT) */}
      {isShareModalOpen &&
        dataset &&
        renderModalPortal(
          <div
            data-schedule-subdialog="true"
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
            onClick={() => setIsShareModalOpen(false)}
          >
            <div
              className={`w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
                isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-[#12151E] border-[#252B3B] text-white'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div
                className={`px-5 py-4 border-b flex items-center justify-between ${
                  isLight ? 'border-slate-200 bg-slate-50' : 'border-[#202636] bg-[#161A25]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      isLight ? 'bg-emerald-100 text-emerald-700' : 'bg-emerald-500/15 text-emerald-400'
                    }`}
                  >
                    <Share2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Share Jadwal
                    </h3>
                    <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                      Broadcast WhatsApp & Ekspor Jadwal (Per Kelas & Per Guru)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsShareModalOpen(false)}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    isLight ? 'text-slate-500 hover:bg-slate-200' : 'text-zinc-400 hover:bg-[#222836] hover:text-white'
                  }`}
                  aria-label="Tutup Share Jadwal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Mode Switcher: Per Kelas vs Per Guru */}
              <div
                className={`px-3.5 sm:px-5 py-2.5 border-b flex items-center gap-2 overflow-x-auto no-scrollbar snap-x ${
                  isLight ? 'border-slate-200 bg-slate-50/90' : 'border-[#202636] bg-[#131722]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setShareMode('class');
                    if (shareBranchId === 'all') {
                      const firstBranch = dataset.branches[0];
                      if (firstBranch) {
                        setShareBranchId(firstBranch.id);
                        setShareClassCode(firstBranch.classes[0]?.code || '');
                      }
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    shareMode === 'class'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : isLight
                        ? 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                        : 'bg-[#1A202E] border border-[#2C3447] text-zinc-300 hover:bg-[#22293A]'
                  }`}
                >
                  Per Kelas (Grup Kelas)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShareMode('teacher');
                    if (!shareTeacherCode && shareTeachersList.length > 0) {
                      setShareTeacherCode(shareTeachersList[0].code);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    shareMode === 'teacher'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : isLight
                        ? 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                        : 'bg-[#1A202E] border border-[#2C3447] text-zinc-300 hover:bg-[#22293A]'
                  }`}
                >
                  Per Guru (Harian / Pekan)
                </button>
              </div>

              {/* Filter Controls */}
              <div
                className={`px-5 py-3 border-b grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 ${
                  isLight ? 'border-slate-200 bg-slate-50/60' : 'border-[#202636] bg-[#141822]'
                }`}
              >
                <div>
                  <label className={`block text-[11px] font-semibold mb-1 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                    Cabang
                  </label>
                  <select
                    value={
                      shareMode === 'teacher'
                        ? shareBranchId === 'all' || !shareBranchId
                          ? 'all'
                          : shareBranchId
                        : shareBranch?.id || ''
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setShareBranchId(val);
                      if (val !== 'all') {
                        const nextBranch = dataset.branches.find((b) => b.id === val);
                        setShareClassCode(nextBranch?.classes[0]?.code || '');
                      }
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none ${
                      isLight
                        ? 'bg-white border-slate-300 text-slate-900'
                        : 'bg-[#1A202E] border-[#2C3447] text-white'
                    }`}
                  >
                    {shareMode === 'teacher' && <option value="all">Semua Cabang</option>}
                    {dataset.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {shareMode === 'class' ? (
                  <div>
                    <label className={`block text-[11px] font-semibold mb-1 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                      Kelas
                    </label>
                    <select
                      value={shareClassRow?.code || ''}
                      onChange={(e) => setShareClassCode(e.target.value)}
                      className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none ${
                        isLight
                          ? 'bg-white border-slate-300 text-slate-900'
                          : 'bg-[#1A202E] border-[#2C3447] text-white'
                      }`}
                    >
                      {(shareBranch?.classes || []).length === 0 ? (
                        <option value="">(Belum ada kelas)</option>
                      ) : (
                        (shareBranch?.classes || []).map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} {c.jenjang ? `(${c.jenjang})` : ''}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className={`block text-[11px] font-semibold mb-1 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                      Guru ({shareTeachersList.length} mengajar)
                    </label>
                    <select
                      value={shareTeacherCode}
                      onChange={(e) => setShareTeacherCode(e.target.value)}
                      className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none ${
                        isLight
                          ? 'bg-white border-slate-300 text-slate-900'
                          : 'bg-[#1A202E] border-[#2C3447] text-white'
                      }`}
                    >
                      {shareTeachersList.length === 0 ? (
                        <option value="">(Tidak ada guru terjadwal di lokasi/waktu ini)</option>
                      ) : (
                        shareTeachersList.map((t) => (
                          <option key={t.code} value={t.code}>
                            {t.name} ({t.code}) • {t.sessionCount} sesi
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}

                <div>
                  <label className={`block text-[11px] font-semibold mb-1 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                    Pekan
                  </label>
                  <select
                    value={sharePekan}
                    onChange={(e) => setSharePekan(Number(e.target.value))}
                    className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none ${
                      isLight
                        ? 'bg-white border-slate-300 text-slate-900'
                        : 'bg-[#1A202E] border-[#2C3447] text-white'
                    }`}
                  >
                    {dataset.pekans.map((p) => (
                      <option key={p.number} value={p.number}>
                        Pekan {p.number}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={`block text-[11px] font-semibold mb-1 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                    Hari / Rentang
                  </label>
                  <select
                    value={shareDayIndex}
                    onChange={(e) =>
                      setShareDayIndex(e.target.value === 'all' ? 'all' : Number(e.target.value))
                    }
                    className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none ${
                      isLight
                        ? 'bg-white border-slate-300 text-slate-900'
                        : 'bg-[#1A202E] border-[#2C3447] text-white'
                    }`}
                  >
                    <option value="all">Semua Hari (1 Pekan)</option>
                    {(sharePekanData?.days || []).map((d, idx) => (
                      <option key={idx} value={idx}>
                        {d.dayName} ({d.label})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Mode Tabs */}
              <div
                className={`px-3.5 sm:px-5 pt-3 flex items-center gap-2 border-b overflow-x-auto no-scrollbar snap-x ${
                  isLight ? 'border-slate-200' : 'border-[#202636]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setShareTab('broadcast')}
                  className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                    shareTab === 'broadcast'
                      ? isLight
                        ? 'border-emerald-600 text-emerald-700'
                        : 'border-emerald-400 text-emerald-300'
                      : isLight
                        ? 'border-transparent text-slate-500 hover:text-slate-800'
                        : 'border-transparent text-zinc-400 hover:text-white'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Broadcast Text (WhatsApp)
                </button>
                <button
                  type="button"
                  onClick={() => setShareTab('export')}
                  className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                    shareTab === 'export'
                      ? isLight
                        ? 'border-emerald-600 text-emerald-700'
                        : 'border-emerald-400 text-emerald-300'
                      : isLight
                        ? 'border-transparent text-slate-500 hover:text-slate-800'
                        : 'border-transparent text-zinc-400 hover:text-white'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  Ekspor & Story PNG ({shareMode === 'teacher' ? shareTeacherRows.length : shareExportRows.length} Sesi)
                </button>
              </div>

              {/* Body */}
              <div className="p-5 overflow-y-auto flex-1 space-y-4">
                {shareTab === 'broadcast' ? (
                  <div className="space-y-3">
                    <textarea
                      readOnly
                      value={shareBroadcastText}
                      rows={11}
                      className={`w-full rounded-xl border p-3.5 text-xs font-mono leading-relaxed outline-none resize-none ${
                        isLight
                          ? 'bg-slate-50 border-slate-300 text-slate-800'
                          : 'bg-[#0D1017] border-[#252B3B] text-zinc-200'
                      }`}
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadShareStoryPng}
                        disabled={isExportingStoryPng}
                        className={`px-4 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                          isLight
                            ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                            : 'bg-[#1A202E] hover:bg-[#22293A] border-[#2C3447] text-zinc-100'
                        } disabled:opacity-50`}
                      >
                        {isExportingStoryPng ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Membuat PNG...
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            Unduh PNG Story (1080×1920)
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy(shareBroadcastText, 'share-broadcast')}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                      >
                        {copiedId === 'share-broadcast' ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Tersalin!
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Salin Broadcast Text
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div
                      className={`rounded-xl border p-4 space-y-1.5 ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#161B26] border-[#252B3B]'
                      }`}
                    >
                      <div className="text-xs font-bold flex items-center justify-between">
                        <span>
                          {shareMode === 'teacher'
                            ? shareTeacherCode
                              ? `Ringkasan: ${shareTeacherObj?.name || shareTeacherCode} (${shareTeacherCode})`
                              : 'Ringkasan: Tidak ada guru terjadwal'
                            : `Ringkasan: Kelas ${shareClassRow?.code || '-'} (${shareBranch?.name || '-'})`}
                        </span>
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
                            isLight ? 'bg-emerald-100 text-emerald-800' : 'bg-emerald-900/50 text-emerald-300'
                          }`}
                        >
                          Pekan {sharePekanData?.number || '-'}
                        </span>
                      </div>
                      <div className={`text-xs ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                        {shareMode === 'teacher' ? (
                          <>
                            Total <strong className="text-emerald-600">{shareTeacherRows.length} sesi mengajar</strong> pada{' '}
                            <strong>
                              {shareDayIndex === 'all'
                                ? 'Semua Hari (1 Pekan)'
                                : `${sharePekanData?.days[shareDayIndex]?.dayName || 'Hari'} (${
                                    sharePekanData?.days[shareDayIndex]?.label || '-'
                                  })`}
                            </strong>
                            {shareBranchId === 'all' || !shareBranchId
                              ? ' (Semua Cabang)'
                              : ` (Cabang ${shareBranch?.name || ''})`}
                            .
                          </>
                        ) : (
                          <>
                            Total <strong className="text-emerald-600">{shareExportRows.length} sesi terjadwal</strong> pada{' '}
                            <strong>
                              {shareDayIndex === 'all'
                                ? 'Semua Hari (1 Pekan)'
                                : `${sharePekanData?.days[shareDayIndex]?.dayName || ''} (${sharePekanData?.days[shareDayIndex]?.label || ''})`}
                            </strong>.
                          </>
                        )}
                      </div>
                    </div>

                    {/* Featured Action: Unduh PNG Story WhatsApp */}
                    <div
                      className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isLight
                          ? 'bg-gradient-to-r from-emerald-50 to-teal-50/50 border-emerald-200'
                          : 'bg-gradient-to-r from-emerald-950/25 to-[#161B26] border-emerald-900/40'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isLight ? 'bg-emerald-600 text-white shadow-sm' : 'bg-emerald-500 text-slate-950 font-bold'
                          }`}
                        >
                          <Download className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="text-xs font-bold flex items-center gap-2">
                            <span>PNG Story WhatsApp (1080×1920)</span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                isLight
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              }`}
                            >
                              Rasio 9:16
                            </span>
                          </div>
                          <p className={`text-[11px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                            Tata letak jadwal proporsional & rapi, siap diposting langsung ke status/story WhatsApp.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleDownloadShareStoryPng}
                        disabled={isExportingStoryPng}
                        className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm disabled:opacity-50 shrink-0"
                      >
                        {isExportingStoryPng ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Membuat PNG...
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            Unduh PNG Story
                          </>
                        )}
                      </button>
                    </div>

                    {/* Kirim PNG Story langsung via WAHA (/api/sendImage) */}
                    <div
                      className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center gap-2.5 ${
                        isLight
                          ? 'bg-white border-emerald-200/80'
                          : 'bg-[#141822] border-emerald-900/35'
                      }`}
                    >
                      <input
                        type="text"
                        value={shareWaTarget}
                        onChange={(e) => setShareWaTarget(e.target.value)}
                        placeholder={
                          shareMode === 'teacher' &&
                          shareTeacherObj &&
                          'phone' in shareTeacherObj &&
                          shareTeacherObj.phone
                            ? `Otomatis: ${shareTeacherObj.phone} (atau ketik nomor/ID grup lain)`
                            : 'Nomor WA (08xx / 628xx) atau ID Grup (@g.us)...'
                        }
                        className={`flex-1 px-3 py-2 rounded-lg border text-xs focus:outline-none ${
                          isLight
                            ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-emerald-500'
                            : 'bg-[#181D29] border-[#2A3144] text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={handleSendShareStoryPngViaWaha}
                        disabled={isSendingSharePng}
                        className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm disabled:opacity-50 shrink-0"
                      >
                        {isSendingSharePng ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Mengirim PNG...
                          </>
                        ) : (
                          <>
                            <MessageCircle className="w-3.5 h-3.5" />
                            Kirim PNG ke WA
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={handleDownloadShareCsv}
                        className={`p-4 rounded-xl border text-left transition-colors cursor-pointer flex items-start gap-3 ${
                          isLight
                            ? 'bg-white hover:bg-slate-50 border-slate-300'
                            : 'bg-[#181D29] hover:bg-[#202636] border-[#2A3144]'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isLight ? 'bg-emerald-100 text-emerald-700' : 'bg-emerald-500/15 text-emerald-400'
                          }`}
                        >
                          <FileSpreadsheet className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold">
                            Unduh CSV ({shareMode === 'teacher' ? 'Jadwal Guru' : 'Per Kelas'})
                          </div>
                          <div className={`text-[11px] mt-0.5 ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                            Format spreadsheet rapi (UTF-8) siap buka di Excel / Google Sheets.
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadShareHtml}
                        className={`p-4 rounded-xl border text-left transition-colors cursor-pointer flex items-start gap-3 ${
                          isLight
                            ? 'bg-white hover:bg-slate-50 border-slate-300'
                            : 'bg-[#181D29] hover:bg-[#202636] border-[#2A3144]'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isLight ? 'bg-indigo-100 text-indigo-700' : 'bg-indigo-500/15 text-indigo-400'
                          }`}
                        >
                          <Printer className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold">
                            Unduh HTML Cetak Rapi ({shareMode === 'teacher' ? 'Jadwal Guru' : 'Per Kelas'})
                          </div>
                          <div className={`text-[11px] mt-0.5 ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                            Tabel jadwal bersih siap cetak atau simpan sebagai PDF.
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

      {/* MODAL 3: SUMBER SPREADSHEET GOOGLE SHEETS & AUTO-SYNC */}
      <SpreadsheetSourceModal
        isOpen={isSourceModalOpen}
        onClose={() => setIsSourceModalOpen(false)}
        isLight={isLight}
        syncState={syncState}
        onApplyConfig={updateSyncConfig}
        onResetDefault={resetSyncToDefault}
        onShowToast={onShowToast}
      />
    </div>
  );
};
