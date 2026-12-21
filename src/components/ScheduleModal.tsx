import React, { Suspense, lazy } from 'react';
import { X, Calendar, Maximize2, Minimize2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  AppThemeMode,
  getStoredTheme,
  THEME_CHANGE_EVENT,
} from '../utils/semesterScheduleEngine';
import { useScheduleSheetSync } from '../utils/scheduleSheetSync';

const ScheduleDashboard = lazy(() =>
  import('./ScheduleDashboard').then((m) => ({ default: m.ScheduleDashboard }))
);

interface ScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

interface ScheduleModalContentProps {
  onClose: () => void;
  onShowToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

const ScheduleModalContent: React.FC<ScheduleModalContentProps> = ({
  onClose,
  onShowToast,
}) => {
  const [isMaximized, setIsMaximized] = React.useState(true);
  const [themeMode, setThemeMode] = React.useState<AppThemeMode>(() => getStoredTheme());
  const { state: syncState } = useScheduleSheetSync();

  React.useEffect(() => {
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

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (document.querySelector('[data-schedule-subdialog="true"]')) {
          return;
        }
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const isLight = themeMode === 'light';
  const modalTitle =
    syncState.discoveredTitle ||
    syncState.dataset?.sheetTitle ||
    'Dashboard Jadwal';
  const sheetTabLabel = syncState.dataset?.sheetTitle || 'Jadwal';
  const hasScheduleData = Boolean(
    syncState.dataset &&
      (syncState.dataset.pekans.length > 0 || syncState.dataset.branches.length > 0)
  );
  const datasetSummary = hasScheduleData && syncState.dataset
    ? `${syncState.dataset.pekans.length} Pekan • ${syncState.dataset.branches.length} Lokasi`
    : syncState.dataset
    ? 'Belum ada Google Sheets terhubung'
    : 'Memuat data jadwal...';

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        id="schedule-dashboard-modal"
        showCloseButton={false}
        onEscapeKeyDown={(e) => {
          if (document.querySelector('[data-schedule-subdialog="true"]')) {
            e.preventDefault();
          }
        }}
        className={`p-0 gap-0 border rounded-xl flex flex-col overflow-hidden shadow-2xl transition-all duration-200 ${
          isLight
            ? 'bg-white border-slate-300 text-slate-900'
            : 'bg-[#13151A] border-[#21252D] text-neutral-100'
        } ${
          isMaximized
            ? 'w-full h-full max-w-[98vw] sm:max-w-[98vw] max-h-[96vh]'
            : 'w-full max-w-4xl sm:max-w-4xl h-[700px] max-h-[90vh]'
        }`}
      >
        {/* Modal Top Header */}
        <div
          className={`px-3.5 sm:px-4 py-2.5 border-b flex items-center justify-between gap-2 shrink-0 ${
            isLight
              ? 'bg-slate-50 border-slate-200'
              : 'bg-[#16181F] border-[#21252D]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`p-1 rounded-md border shrink-0 ${
                isLight
                  ? 'bg-blue-50 border-blue-200 text-blue-600'
                  : 'bg-blue-500/10 border-blue-500/20 text-blue-400'
              }`}
            >
              <Calendar className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <DialogTitle
                  id="modal-schedule-title"
                  className={`text-xs sm:text-sm font-semibold truncate ${
                    isLight ? 'text-slate-900' : 'text-neutral-100'
                  }`}
                >
                  {modalTitle}
                </DialogTitle>
                <Badge
                  variant="outline"
                  className={`text-[10px] font-semibold px-1.5 py-0.2 rounded font-mono shrink-0 ${
                    isLight
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : 'bg-[#181B22] text-blue-300 border-blue-500/30'
                  }`}
                >
                  {sheetTabLabel}
                </Badge>
              </div>
              <p
                className={`text-[10px] hidden sm:block truncate ${
                  isLight ? 'text-slate-600' : 'text-zinc-400'
                }`}
              >
                Tabel Matriks Jadwal, Direktori Pengajar, dan Rekap Pertemuan • {datasetSummary}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setIsMaximized(!isMaximized)}
              className={`h-7 w-7 rounded-md cursor-pointer ${
                isLight
                  ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
              }`}
              title={isMaximized ? 'Perkecil jendela' : 'Perbesar jendela'}
              aria-label={isMaximized ? 'Perkecil jendela' : 'Perbesar jendela'}
              id="btn-maximize-schedule"
            >
              {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              className={`h-7 w-7 rounded-md cursor-pointer ${
                isLight
                  ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
              }`}
              title="Tutup (Esc)"
              aria-label="Tutup jendela jadwal"
              id="btn-close-schedule"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Dashboard Body */}
        <div className="flex-1 overflow-hidden flex flex-col min-h-0 h-full">
          <Suspense
            fallback={
              <div
                className={`flex-1 flex flex-col items-center justify-center gap-2 ${
                  isLight ? 'text-slate-600' : 'text-zinc-400'
                }`}
              >
                <Loader2 className={`w-6 h-6 animate-spin ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                <span className="text-xs">Memuat dashboard jadwal...</span>
              </div>
            }
          >
            <ScheduleDashboard onShowToast={onShowToast} isSidebarCompact={!isMaximized} />
          </Suspense>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const ScheduleModal: React.FC<ScheduleModalProps> = ({
  isOpen,
  onClose,
  onShowToast,
}) => {
  if (!isOpen) return null;
  return <ScheduleModalContent onClose={onClose} onShowToast={onShowToast} />;
};
