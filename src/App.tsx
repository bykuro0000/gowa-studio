import React, { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue, Suspense, lazy } from 'react';
import { 
  FileText, 
  ClipboardPaste, 
  AlertCircle, 
  Inbox, 
  Maximize2, 
  ArrowUpDown, 
  HardDrive, 
  Calendar, 
  CheckSquare, 
  Bell, 
  ChevronUp, 
  ChevronDown, 
  Pin, 
  PinOff,
} from 'lucide-react';
import { Note, NoteCategory, FilterTag, ViewMode, SortMode, DropPosition, TaskItem, CustomAlarm, ScheduleItem } from './types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  getStoredNotes, 
  saveStoredNotes, 
  exportNotesToJson, 
  exportNotesToTxt, 
  fetchChromeExtensionNotes,
  isChromeExtension,
  downloadExtensionZip,
  reorderNotes,
  getStorageUsageMetrics,
  syncNotesWithServer,
  shouldProbeNotesBackend,
} from './utils/storage';
import { fastSearchNotes } from './utils/searchIndex';
import { readTextFromClipboard } from './utils/clipboard';
import { isAppUnlocked, setAppUnlocked } from './utils/pinStorage';
import { getLocalDateString } from './utils/security';
import { getApiBaseUrl } from './utils/apiConfig';
import { Header } from './components/Header';
import { NoteEditor } from './components/NoteEditor';
import { NoteCard } from './components/NoteCard';
import { SearchBar } from './components/SearchBar';
import { PinGateway } from './components/PinGateway';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer, ToastInfo } from './components/Toast';
import { getStoredTasks, saveStoredTasks, getStoredAlarms, saveStoredAlarms } from './utils/taskAlarmStorage';
import { playAlarmSound, stopCurrentAlarmSound, sendDesktopNotification } from './utils/alarmAudio';
import type { AuthState } from './utils/auth';
import { applyThemeToDocument, getStoredTheme } from './utils/theme';
import type { WahaTab, WahaBroadcastPrefill } from './components/WahaFonnteModal';

const WAHA_RUNTIME_EVENT = 'waha-runtime-state-change';
const WAHA_AUTOREPLY_RUNTIME_KEY = 'waha_autoreply_runtime_v1';
const WAHA_SCHEDULED_JOBS_KEY = 'catatan_waha_scheduled_jobs_v1';
const GDRIVE_SESSION_HINT_KEY = 'catatan_gdrive_has_session';

// O(1) raw-string memoization caches so background timers & storage checks skip repeated JSON.parse
let cachedWahaJobsRaw: string | null = null;
let cachedWahaPendingSig = '';

function getPendingWahaJobsSignatureQuick(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    const raw = localStorage.getItem(WAHA_SCHEDULED_JOBS_KEY);
    if (!raw) {
      cachedWahaJobsRaw = null;
      cachedWahaPendingSig = '';
      return '';
    }
    if (raw === cachedWahaJobsRaw) return cachedWahaPendingSig;
    cachedWahaJobsRaw = raw;
    if (!raw.includes('"pending"')) {
      cachedWahaPendingSig = '';
      return '';
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedWahaPendingSig = '';
      return '';
    }
    cachedWahaPendingSig = parsed
      .filter((j) => j && typeof j === 'object' && j.status === 'pending')
      .map((j) => `${String(j.id ?? '')}:${String(j.scheduledAt ?? '')}`)
      .sort()
      .join('|');
    return cachedWahaPendingSig;
  } catch {
    cachedWahaJobsRaw = null;
    cachedWahaPendingSig = '';
    return '';
  }
}

let cachedWahaAutoReplyRaw: string | null = null;
let cachedWahaAutoReplyEnabled = false;

function isWahaAutoReplyEnabledQuick(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const rawAr = localStorage.getItem(WAHA_AUTOREPLY_RUNTIME_KEY);
    if (!rawAr) {
      cachedWahaAutoReplyRaw = null;
      cachedWahaAutoReplyEnabled = false;
      return false;
    }
    if (rawAr === cachedWahaAutoReplyRaw) return cachedWahaAutoReplyEnabled;
    cachedWahaAutoReplyRaw = rawAr;
    const parsedAr = JSON.parse(rawAr);
    cachedWahaAutoReplyEnabled = Boolean(parsedAr && typeof parsedAr === 'object' && parsedAr.enabled === true);
    return cachedWahaAutoReplyEnabled;
  } catch {
    cachedWahaAutoReplyRaw = null;
    cachedWahaAutoReplyEnabled = false;
    return false;
  }
}

function hasActiveWahaBackgroundWorkQuick(): boolean {
  return isWahaAutoReplyEnabledQuick() || getPendingWahaJobsSignatureQuick().length > 0;
}

// Resilient dynamic import wrapper that automatically recovers from stale chunks after a new deployment
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (err: any) {
      const isChunkLoadFailed =
        err?.name === 'ChunkLoadError' ||
        err?.message?.includes('Failed to fetch dynamically imported module') ||
        err?.message?.includes('Importing a module script failed');

      if (isChunkLoadFailed && typeof window !== 'undefined') {
        const reloaded = sessionStorage.getItem('lazy_reload_once');
        if (!reloaded) {
          sessionStorage.setItem('lazy_reload_once', 'true');
          window.location.reload();
          return { default: (() => null) as unknown as T };
        }
      }
      throw err;
    }
  });
}

// High-performance Code Splitting: Lazy load heavy dashboards & modals on-demand
const ScheduleDashboard = lazyWithRetry(() => import('./components/ScheduleDashboard').then(m => ({ default: m.ScheduleDashboard })));
const TaskAlarmDashboard = lazyWithRetry(() => import('./components/TaskAlarmDashboard').then(m => ({ default: m.TaskAlarmDashboard })));
const GoogleDriveModal = lazyWithRetry(() => import('./components/GoogleDriveModal').then(m => ({ default: m.GoogleDriveModal })));
const WahaFonnteModal = lazyWithRetry(() => import('./components/WahaFonnteModal').then(m => ({ default: m.WahaFonnteModal })));
const ExtensionGuideModal = lazyWithRetry(() => import('./components/ExtensionGuideModal').then(m => ({ default: m.ExtensionGuideModal })));
const ImportExportModal = lazyWithRetry(() => import('./components/ImportExportModal').then(m => ({ default: m.ImportExportModal })));
const TabRevolverModal = lazyWithRetry(() => import('./components/TabRevolverModal').then(m => ({ default: m.TabRevolverModal })));
const ScheduleModal = lazyWithRetry(() => import('./components/ScheduleModal').then(m => ({ default: m.ScheduleModal })));
const AlarmRingingModal = lazyWithRetry(() => import('./components/AlarmRingingModal').then(m => ({ default: m.AlarmRingingModal })));
const CommandPaletteModal = lazyWithRetry(() => import('./components/CommandPaletteModal').then(m => ({ default: m.CommandPaletteModal })));
const ChangePinModal = lazyWithRetry(() => import('./components/ChangePinModal').then(m => ({ default: m.ChangePinModal })));

// Minimalist Loading Fallback matching Obsidian Slate theme
const ComponentLoader = () => (
  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-zinc-400">
    <div className="w-6 h-6 border-2 border-blue-500/20 border-t-blue-500 rounded-full animate-spin mb-3" />
    <span className="text-[11px] font-mono text-zinc-500">Memuat modul antarmuka...</span>
  </div>
);

export default function App() {
  useEffect(() => {
    applyThemeToDocument(getStoredTheme());
  }, []);

  const [notes, setNotes] = useState<Note[]>(() => getStoredNotes());
  const isRealExt = useMemo(() => isChromeExtension(), []);
  
  const isSidebarParam = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'sidebar';
  }, []);

  const isPopupParam = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'popup';
  }, []);

  // Determine if physically constrained inside the small Chrome extension popup
  const isConstrainedPopup = useMemo(() => {
    if (!isRealExt) return false;
    return isPopupParam && window.innerWidth <= 450;
  }, [isRealExt, isPopupParam]);

  // View mode with intelligent multi-size automatic adaptation
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'expanded';
    const params = new URLSearchParams(window.location.search);
    const m = params.get('mode');
    if (m === 'sidebar') return 'sidebar';
    if (m === 'popup' && window.innerWidth <= 450) return 'popup';
    if (m === 'expanded') return 'expanded';

    try {
      const saved = localStorage.getItem('catatan_preferred_view_mode') as ViewMode | null;
      if (saved && (saved === 'expanded' || saved === 'sidebar' || saved === 'popup')) {
        return saved;
      }
    } catch {}

    // Default to 'expanded' (full responsive auto-adjusting across mobile, tablet, laptop, desktop)
    return 'expanded';
  });

  // Keep DOM class and localStorage in sync whenever viewMode changes
  useEffect(() => {
    try {
      localStorage.setItem('catatan_preferred_view_mode', viewMode);
      if (viewMode === 'popup' && isConstrainedPopup) {
        document.documentElement.classList.add('is-extension-popup');
        document.documentElement.classList.remove('is-extension-sidebar', 'is-extension-expanded');
      } else if (viewMode === 'sidebar' || isSidebarParam) {
        document.documentElement.classList.add('is-extension-sidebar');
        document.documentElement.classList.remove('is-extension-popup', 'is-extension-expanded');
      } else {
        document.documentElement.classList.add('is-extension-expanded');
        document.documentElement.classList.remove('is-extension-popup', 'is-extension-sidebar');
      }
    } catch {}
  }, [viewMode, isConstrainedPopup, isSidebarParam]);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const editingNoteRef = useRef<Note | null>(editingNote);
  editingNoteRef.current = editingNote;

  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [activeFilter, setActiveFilter] = useState<FilterTag>('all');
  const [toasts, setToasts] = useState<ToastInfo[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const createNoteFocusTimerRef = useRef<number | null>(null);
  const navCollapseTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'info' | 'error' = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    const timerId = window.setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
    toastTimersRef.current.set(id, timerId);
  }, []);

  const handleDismissToast = useCallback((id: string) => {
    const timerId = toastTimersRef.current.get(id);
    if (timerId !== undefined) {
      clearTimeout(timerId);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const toastTimers = toastTimersRef.current;
    return () => {
      toastTimers.forEach((timerId) => clearTimeout(timerId));
      toastTimers.clear();
      if (createNoteFocusTimerRef.current !== null) {
        clearTimeout(createNoteFocusTimerRef.current);
      }
      if (navCollapseTimerRef.current !== null) {
        clearTimeout(navCollapseTimerRef.current);
      }
    };
  }, []);
  
  // Modals & Popups
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isGoogleDriveModalOpen, setIsGoogleDriveModalOpen] = useState(false);
  const [isWABlastModalOpen, setIsWABlastModalOpen] = useState(false);
  const [waBlastInitialTab, setWaBlastInitialTab] = useState<WahaTab>('dashboard');
  const [wahaBroadcastPrefill, setWahaBroadcastPrefill] = useState<WahaBroadcastPrefill | null>(null);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [isTabRevolverModalOpen, setIsTabRevolverModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  const handleOpenWABlast = useCallback((tab: WahaTab = 'dashboard') => {
    setWaBlastInitialTab(tab);
    setIsWABlastModalOpen(true);
  }, []);

  const handleConsumeWahaBroadcastPrefill = useCallback(() => {
    setWahaBroadcastPrefill(null);
  }, []);
  
  // Main Dashboard Tab & Smooth Transition Direction State (3 Menu Utama: Catatan, Jadwal, Tugas & Alarm)
  type MainTab = 'notes' | 'schedule' | 'tasks_alarms';
  const TAB_ORDER: Record<MainTab, number> = useMemo(() => ({
    notes: 0,
    schedule: 1,
    tasks_alarms: 2,
  }), []);

  const [activeMainTab, setActiveMainTab] = useState<MainTab>('notes');
  const [tabSlideDirection, setTabSlideDirection] = useState<'right' | 'left' | 'none'>('none');

  const handleSwitchTab = useCallback((newTab: MainTab) => {
    setActiveMainTab((prev) => {
      if (newTab === prev) return prev;
      const prevOrder = TAB_ORDER[prev] ?? 0;
      const newOrder = TAB_ORDER[newTab] ?? 0;
      setTabSlideDirection(newOrder > prevOrder ? 'right' : 'left');
      return newTab;
    });
  }, [TAB_ORDER]);

  // Tasks & Customizable Alarms State
  const [tasks, setTasks] = useState<TaskItem[]>(() => getStoredTasks());
  const [alarms, setAlarms] = useState<CustomAlarm[]>(() => getStoredAlarms());
  const [activeRingingAlarm, setActiveRingingAlarm] = useState<CustomAlarm | null>(null);
  const [activeRingingTaskReminder, setActiveRingingTaskReminder] = useState<TaskItem | null>(null);
  const [isAlarmModalOpen, setIsAlarmModalOpen] = useState(false);

  // Cached schedules loaded on demand when needed (avoids bundling default dataset into initial chunk)
  const [currentSchedules, setCurrentSchedules] = useState<ScheduleItem[]>([]);
  useEffect(() => {
    if (activeMainTab !== 'tasks_alarms' && !isScheduleModalOpen) return;
    let active = true;
    import('./utils/scheduleStorage')
      .then(({ loadSchedulesFromStorage }) => {
        if (active) setCurrentSchedules(loadSchedulesFromStorage());
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeMainTab, isScheduleModalOpen]);

  const handleUpdateTasks = useCallback((newTasks: TaskItem[]) => {
    setTasks(newTasks);
    saveStoredTasks(newTasks);
  }, []);

  const handleUpdateAlarms = useCallback((newAlarms: CustomAlarm[]) => {
    setAlarms(newAlarms);
    saveStoredAlarms(newAlarms);
  }, []);

  // Sync state into refs so the interval timer never needs to tear down and recreate
  const alarmsRef = useRef(alarms);
  alarmsRef.current = alarms;

  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  const isAlarmModalOpenRef = useRef(isAlarmModalOpen);
  isAlarmModalOpenRef.current = isAlarmModalOpen;

  // Background interval timer to check custom alarms & task reminders (created once on mount)
  useEffect(() => {
    const parseHHMM = (hhmm: string): { hours: number; minutes: number } | null => {
      const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
      if (!match) return null;
      const hours = Number(match[1]);
      const minutes = Number(match[2]);
      if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
      return { hours, minutes };
    };

    const checkScheduleAndReminders = () => {
      if (isAlarmModalOpenRef.current) return;

      const now = new Date();
      const nowMs = now.getTime();
      const currentDay = now.getDay();
      const nowTotalMinutes = now.getHours() * 60 + now.getMinutes();
      const todayDateStr = getLocalDateString(now);

      const currentAlarms = alarmsRef.current;
      const currentTasks = tasksRef.current;

      // 1. Check Alarms (allow up to 1 min catch-up if tab interval was throttled)
      const matchedAlarm = currentAlarms.find((a) => {
        if (!a.isEnabled) return false;
        if (!a.days.includes(currentDay)) return false;
        if (a.snoozeTargetDate && a.snoozeTargetDate !== todayDateStr) return false;
        if (a.lastTriggeredDate === todayDateStr) return false;
        const parsed = parseHHMM(a.time);
        if (!parsed) return false;
        const alarmTotalMinutes = parsed.hours * 60 + parsed.minutes;
        const diff = nowTotalMinutes - alarmTotalMinutes;
        return diff >= 0 && diff <= 1;
      });

      if (matchedAlarm) {
        const isOneShotSnooze = matchedAlarm.id.startsWith('snooze-');
        const updatedAlarms = isOneShotSnooze
          ? currentAlarms.filter((a) => a.id !== matchedAlarm.id)
          : currentAlarms.map((a) =>
              a.id === matchedAlarm.id
                ? {
                    ...a,
                    lastTriggeredDate: todayDateStr,
                    isEnabled: a.repeatWeekly === false ? false : a.isEnabled,
                  }
                : a
            );
        setAlarms(updatedAlarms);
        saveStoredAlarms(updatedAlarms);

        playAlarmSound(matchedAlarm.soundType, matchedAlarm.volume ?? 0.8);
        setActiveRingingAlarm(matchedAlarm);
        setActiveRingingTaskReminder(null);
        setIsAlarmModalOpen(true);
        sendDesktopNotification(matchedAlarm.title, `Waktu ${matchedAlarm.time} WIB - ${matchedAlarm.notes || 'Pengingat Waktu'}`);
        return;
      }

      // 2. Check Tasks Reminders (supports reminderMinutesBefore & midnight/throttle catch-up up to 10m)
      const matchedTask = currentTasks.find((t) => {
        if (t.isCompleted || !t.hasReminder || t.reminded) return false;
        if (!t.dueTime || !t.dueDate) return false;
        const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.dueDate);
        const timeParts = parseHHMM(t.dueTime);
        if (!dateParts || !timeParts) return false;

        const dueMs = new Date(
          Number(dateParts[1]),
          Number(dateParts[2]) - 1,
          Number(dateParts[3]),
          timeParts.hours,
          timeParts.minutes,
          0,
          0
        ).getTime();
        const leadMs = Math.max(0, Number(t.reminderMinutesBefore) || 0) * 60_000;
        const triggerMs = dueMs - leadMs;
        const elapsedMs = nowMs - triggerMs;
        return elapsedMs >= 0 && elapsedMs <= 10 * 60_000;
      });

      if (matchedTask) {
        const updatedTasks = currentTasks.map((t) =>
          t.id === matchedTask.id ? { ...t, reminded: true } : t
        );
        setTasks(updatedTasks);
        saveStoredTasks(updatedTasks);

        playAlarmSound('chime', 0.6);
        setActiveRingingTaskReminder(matchedTask);
        setActiveRingingAlarm(null);
        setIsAlarmModalOpen(true);
        sendDesktopNotification(
          `Pengingat Tugas: ${matchedTask.title}`,
          matchedTask.reminderMinutesBefore
            ? `Pengingat ${matchedTask.reminderMinutesBefore} menit sebelum tenggat (${matchedTask.dueTime} WIB)`
            : `Batas waktu sekarang (${matchedTask.dueTime} WIB)`
        );
      }
    };

    const intervalId = setInterval(checkScheduleAndReminders, 2500);
    return () => clearInterval(intervalId);
  }, []);

  const handleSnoozeAlarm = useCallback((minutes: number = 5) => {
    stopCurrentAlarmSound();
    setIsAlarmModalOpen(false);

    const snoozeTarget = new Date(Date.now() + minutes * 60_000);
    const snoozeDateStr = getLocalDateString(snoozeTarget);
    const snoozeHours = String(snoozeTarget.getHours()).padStart(2, '0');
    const snoozeMinutes = String(snoozeTarget.getMinutes()).padStart(2, '0');
    const snoozeTime = `${snoozeHours}:${snoozeMinutes}`;

    if (activeRingingAlarm) {
      const cleanTitle = activeRingingAlarm.title.replace(/^(?:\(Tunda \d+m\)\s*)+/, '');
      const snoozedAlarm: CustomAlarm = {
        ...activeRingingAlarm,
        id: `snooze-${Date.now()}`,
        title: `(Tunda ${minutes}m) ${cleanTitle}`,
        time: snoozeTime,
        days: [snoozeTarget.getDay()],
        repeatWeekly: false,
        snoozeTargetDate: snoozeDateStr,
        isEnabled: true,
        lastTriggeredDate: undefined,
      };

      const updated = [...alarmsRef.current, snoozedAlarm].sort((a, b) => a.time.localeCompare(b.time));
      handleUpdateAlarms(updated);
      setActiveRingingAlarm(null);
      setActiveRingingTaskReminder(null);
      showToast(`Alarm ditunda ${minutes} menit hingga pukul ${snoozeTime} WIB`, 'info');
    } else if (activeRingingTaskReminder) {
      const updatedTasks = tasksRef.current.map((t) =>
        t.id === activeRingingTaskReminder.id
          ? {
              ...t,
              dueDate: snoozeDateStr,
              dueTime: snoozeTime,
              hasReminder: true,
              reminderMinutesBefore: 0,
              reminded: false,
            }
          : t
      );
      handleUpdateTasks(updatedTasks);
      setActiveRingingAlarm(null);
      setActiveRingingTaskReminder(null);
      showToast(`Pengingat tugas ditunda ${minutes} menit hingga pukul ${snoozeTime} WIB`, 'info');
    }
  }, [activeRingingAlarm, activeRingingTaskReminder, handleUpdateAlarms, handleUpdateTasks, showToast]);

  const handleDismissRingingAlarm = useCallback(() => {
    stopCurrentAlarmSound();
    setIsAlarmModalOpen(false);
    setActiveRingingAlarm(null);
    setActiveRingingTaskReminder(null);
    showToast('Alarm dimatikan', 'info');
  }, [showToast]);

  // Global Shortcut for Raycast Command Palette (Alt+K or Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.altKey && e.key.toLowerCase() === 'k') || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);

    const handleRuntimeMessage = (message: any) => {
      if (message?.action === 'TOGGLE_COMMAND_PALETTE') {
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    if (typeof (window as any).chrome !== 'undefined' && (window as any).chrome?.runtime?.onMessage) {
      (window as any).chrome.runtime.onMessage.addListener(handleRuntimeMessage);
    }

    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      if (typeof (window as any).chrome !== 'undefined' && (window as any).chrome?.runtime?.onMessage) {
        (window as any).chrome.runtime.onMessage.removeListener(handleRuntimeMessage);
      }
    };
  }, []);

  // Application PIN Lock & Security State (6-Digit Numeric PIN)
  const [isUnlocked, setIsUnlocked] = useState<boolean>(() => isAppUnlocked());
  const [isChangePinOpen, setIsChangePinOpen] = useState(false);

  const handleUnlockSuccess = useCallback(() => {
    setAppUnlocked(true);
    setIsUnlocked(true);
    showToast('Akses terbuka dengan PIN.', 'success');
  }, [showToast]);

  const handleLockApp = useCallback(() => {
    setAppUnlocked(false);
    setIsUnlocked(false);
    showToast('Aplikasi berhasil dikunci.', 'info');
  }, [showToast]);

  // Global background runner for WAHA Scheduled Messages/Broadcasts & Live Auto-Reply Engine
  // Keeps running even when WahaFonnteModal is closed or another dashboard tab is active.
  // Loaded dynamically on-demand so initial app boot avoids pulling WAHA modules when idle.
  useEffect(() => {
    if (!isUnlocked) return;
    let active = true;
    let autoReplyTimerId: number | null = null;
    let schedulerTimerId: number | null = null;
    let currentAutoReplyIntervalMs = 0;
    let prevAutoReplyEnabled = false;
    let prevPendingJobsSig = '';
    let wahaMod: typeof import('./utils/wahaBackgroundRunner') | null = null;
    let loadingMod: Promise<typeof import('./utils/wahaBackgroundRunner')> | null = null;

    const clearAutoReplyTimer = () => {
      if (autoReplyTimerId !== null) {
        window.clearInterval(autoReplyTimerId);
        autoReplyTimerId = null;
      }
      currentAutoReplyIntervalMs = 0;
    };

    const clearSchedulerTimer = () => {
      if (schedulerTimerId !== null) {
        window.clearInterval(schedulerTimerId);
        schedulerTimerId = null;
      }
    };

    const clearAllTimers = () => {
      clearAutoReplyTimer();
      clearSchedulerTimer();
    };

    const executeDueScheduledJobs = async (mod: typeof import('./utils/wahaBackgroundRunner')) => {
      if (!active) return;
      try {
        const res = await mod.runDueWahaScheduledJobs();
        if (active && !res.skipped && res.executedJobs > 0 && res.totalSent > 0) {
          showToast(
            `Jadwal WAHA terkirim: ${res.totalSent} pesan berhasil${res.totalFailed > 0 ? `, ${res.totalFailed} gagal` : ''}.`,
            res.totalFailed > 0 ? 'info' : 'success'
          );
        }
      } catch {
        // Error is captured in wahaBackgroundRunner runtime state
      }
    };

    const executeAutoReplyCycle = async (mod: typeof import('./utils/wahaBackgroundRunner')) => {
      if (!active) return;
      const cfg = mod.getWahaAutoReplyRuntimeConfig();
      if (!cfg.enabled) return;
      try {
        const res = await mod.runWahaAutoReplyCycle({ manual: false });
        if (active && !res.skipped && res.repliedCount > 0) {
          showToast(
            `Auto-Reply WAHA membalas ${res.repliedCount} pesan masuk.`,
            'success'
          );
        }
      } catch {
        // Error is captured in wahaBackgroundRunner runtime state
      }
    };

    const syncTimersWithModule = (mod: typeof import('./utils/wahaBackgroundRunner')) => {
      if (!active) return;
      const cfg = mod.getWahaAutoReplyRuntimeConfig();
      const isAutoReplyEnabled = cfg.enabled === true;
      const nextAutoReplyMs = isAutoReplyEnabled
        ? Math.max(6000, cfg.pollIntervalMs || 12000)
        : 0;

      if (nextAutoReplyMs !== currentAutoReplyIntervalMs) {
        clearAutoReplyTimer();
        currentAutoReplyIntervalMs = nextAutoReplyMs;
        if (nextAutoReplyMs > 0) {
          autoReplyTimerId = window.setInterval(() => {
            void executeAutoReplyCycle(mod);
          }, nextAutoReplyMs);
        }
      }

      const justEnabledAutoReply = !prevAutoReplyEnabled && isAutoReplyEnabled;
      prevAutoReplyEnabled = isAutoReplyEnabled;

      const nextPendingSig = getPendingWahaJobsSignatureQuick();
      const hasPendingJobs = nextPendingSig.length > 0;
      const hasNewPendingJobs = hasPendingJobs && nextPendingSig !== prevPendingJobsSig;
      prevPendingJobsSig = nextPendingSig;

      if (hasPendingJobs) {
        if (schedulerTimerId === null) {
          schedulerTimerId = window.setInterval(() => {
            void executeDueScheduledJobs(mod);
          }, 10000);
        }
      } else {
        clearSchedulerTimer();
      }

      if (justEnabledAutoReply) {
        void executeAutoReplyCycle(mod);
      }
      if (hasNewPendingJobs) {
        void executeDueScheduledJobs(mod);
      }
    };

    const ensureModuleAndSync = () => {
      if (!active) return;
      if (wahaMod) {
        syncTimersWithModule(wahaMod);
        return;
      }
      if (!hasActiveWahaBackgroundWorkQuick()) {
        clearAllTimers();
        prevAutoReplyEnabled = false;
        prevPendingJobsSig = '';
        return;
      }
      if (!loadingMod) {
        loadingMod = import('./utils/wahaBackgroundRunner');
      }
      void loadingMod
        .then((mod) => {
          if (!active) return;
          wahaMod = mod;
          syncTimersWithModule(mod);
        })
        .catch(() => {
          loadingMod = null;
        });
    };

    const onExternalWahaChange = () => ensureModuleAndSync();
    const onStorageWahaChange = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === WAHA_AUTOREPLY_RUNTIME_KEY ||
        e.key === WAHA_SCHEDULED_JOBS_KEY
      ) {
        ensureModuleAndSync();
      }
    };

    ensureModuleAndSync();
    window.addEventListener(WAHA_RUNTIME_EVENT, onExternalWahaChange);
    window.addEventListener('storage', onStorageWahaChange);

    return () => {
      active = false;
      clearAllTimers();
      window.removeEventListener(WAHA_RUNTIME_EVENT, onExternalWahaChange);
      window.removeEventListener('storage', onStorageWahaChange);
    };
  }, [isUnlocked, showToast]);

  // Chrome Extension context-menu quick-send / number check relay into WAHA modal
  useEffect(() => {
    if (!isUnlocked) return;
    const chromeObj = ((globalThis as any)?.chrome || (window as any)?.chrome || null) as any;
    const storageLocal = chromeObj?.storage?.local;
    const storageOnChanged = chromeObj?.storage?.onChanged;
    if (!storageLocal) return;

    const handlePendingWaAction = (pending: any) => {
      if (!pending || typeof pending.selectionText !== 'string') return;
      const ageMs = Date.now() - Number(pending.ts || 0);
      if (ageMs > 120000) return;
      const raw = pending.selectionText.trim();
      const digits = raw.replace(/\D/g, '');
      const targetVal = digits.length >= 8 ? digits : raw;
      if (!targetVal) return;

      storageLocal.remove('gowa_pending_wa_action');
      setWahaBroadcastPrefill({ singleTarget: targetVal });
      setWaBlastInitialTab('send');
      setIsWABlastModalOpen(true);
      showToast(
        pending.action === 'gowa-wa-check-number'
          ? `Siap memeriksa nomor ${targetVal} di WAHA GOWS.`
          : `Nomor ${targetVal} dimuat ke form Kirim Pesan WAHA.`,
        'info'
      );
    };

    try {
      storageLocal.get(['gowa_pending_wa_action'], (res: Record<string, any>) => {
        if (res?.gowa_pending_wa_action) {
          handlePendingWaAction(res.gowa_pending_wa_action);
        }
      });
    } catch {
      // ignore outside extension runtime
    }

    const listener = (changes: Record<string, { newValue?: any }>, areaName: string) => {
      if (areaName === 'local' && changes?.gowa_pending_wa_action?.newValue) {
        handlePendingWaAction(changes.gowa_pending_wa_action.newValue);
      }
    };
    storageOnChanged?.addListener?.(listener);
    return () => {
      storageOnChanged?.removeListener?.(listener);
    };
  }, [isUnlocked, showToast]);

  // Sticky Menu Auto-Collapse (Hover on Touch / Click)
  const [isStickyAutoCollapse, setIsStickyAutoCollapse] = useState<boolean>(() => {
    try {
      return localStorage.getItem('catatan_sticky_menu_autocollapse') === 'true';
    } catch {
      return false;
    }
  });
  const [isNavExpanded, setIsNavExpanded] = useState<boolean>(false);
  const navContainerRef = useRef<HTMLDivElement>(null);

  const handleToggleStickyAutoCollapse = useCallback(() => {
    setIsStickyAutoCollapse((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('catatan_sticky_menu_autocollapse', String(next));
      } catch {}
      setIsNavExpanded(false);
      return next;
    });
  }, []);

  const stickyToastInitRef = useRef(false);
  useEffect(() => {
    if (!stickyToastInitRef.current) {
      stickyToastInitRef.current = true;
      return;
    }
    showToast(
      isStickyAutoCollapse
        ? 'Mode Sticky Mengambang Aktif. Menu diminimalkan agar tidak menghalangi tampilan (Buka via Hover/Touch).'
        : 'Menu Dipin Permanen di atas layar.',
      'info'
    );
  }, [isStickyAutoCollapse, showToast]);

  const handleNavMouseEnter = useCallback(() => {
    if (!isStickyAutoCollapse) return;
    if (navCollapseTimerRef.current !== null) {
      clearTimeout(navCollapseTimerRef.current);
      navCollapseTimerRef.current = null;
    }
    setIsNavExpanded(true);
  }, [isStickyAutoCollapse]);

  const handleNavMouseLeave = useCallback(() => {
    if (!isStickyAutoCollapse) return;
    if (navCollapseTimerRef.current !== null) {
      clearTimeout(navCollapseTimerRef.current);
    }
    navCollapseTimerRef.current = window.setTimeout(() => {
      navCollapseTimerRef.current = null;
      setIsNavExpanded(false);
    }, 320);
  }, [isStickyAutoCollapse]);

  const handleNavToggleClick = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (!isStickyAutoCollapse) return;
    e.stopPropagation();
    setIsNavExpanded((prev) => !prev);
  }, [isStickyAutoCollapse]);

  // Close floating nav on outside click when expanded in sticky auto-collapse mode
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      if (isStickyAutoCollapse && isNavExpanded && navContainerRef.current) {
        if (!navContainerRef.current.contains(e.target as Node)) {
          setIsNavExpanded(false);
        }
      }
    };
    if (isNavExpanded) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('touchstart', handleOutsideClick, { passive: true });
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isStickyAutoCollapse, isNavExpanded]);

  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Drag & Drop and Architecture Performance State
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: DropPosition } | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('custom');
  const [storageMetrics, setStorageMetrics] = useState(() => getStorageUsageMetrics(notes.length));
  const [serverSyncStatus, setServerSyncStatus] = useState<'synced' | 'online' | 'syncing'>('online');

  const notesRef = useRef(notes);
  notesRef.current = notes;
  const draggingNoteIdRef = useRef(draggingNoteId);
  draggingNoteIdRef.current = draggingNoteId;
  const dropTargetRef = useRef(dropTarget);
  dropTargetRef.current = dropTarget;
  const activeMainTabRef = useRef(activeMainTab);
  activeMainTabRef.current = activeMainTab;

  // Google Auth State
  const [authState, setAuthState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    accessToken: null,
  });

  // Lazily load Firebase Auth listener only when a previous Google Drive session exists or Auth is active
  // (avoids downloading the 97 KB vendor-firebase chunk on cold boot or when opening GoogleDriveModal signed-out)
  useEffect(() => {
    if (!isUnlocked) return;
    let hasSessionHint = authState.isAuthenticated;
    if (!hasSessionHint && typeof localStorage !== 'undefined') {
      try {
        hasSessionHint = localStorage.getItem(GDRIVE_SESSION_HINT_KEY) === '1';
      } catch {}
    }
    if (!hasSessionHint) return;

    let active = true;
    let unsubscribe: (() => void) | undefined;

    import('./utils/auth')
      .then(({ initAuth }) => {
        if (!active) return;
        unsubscribe = initAuth((state) => {
          setAuthState(state);
          if (!state.user) {
            try {
              localStorage.removeItem(GDRIVE_SESSION_HINT_KEY);
            } catch {}
          }
        });
      })
      .catch(() => {});

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [isUnlocked, authState.isAuthenticated]);

  // Asynchronously sync with chrome.storage.local or backend server if available
  useEffect(() => {
    let active = true;
    async function loadExtNotes() {
      const extNotes = await fetchChromeExtensionNotes();
      if (!active) return;
      if (extNotes && extNotes.length > 0) {
        setNotes(extNotes);
        return;
      }

      if (!shouldProbeNotesBackend()) {
        return;
      }

      // Check server backup only on localhost dev host if local only has initial defaults
      try {
        const resp = await fetch(`${getApiBaseUrl()}/api/notes/backup`);
        const contentType = resp.headers.get('content-type') || '';
        if (resp.ok && contentType.includes('application/json') && active) {
          const srvData = await resp.json();
          if (active && Array.isArray(srvData.notes) && srvData.notes.length > 0) {
            const local = getStoredNotes();
            if (local.length <= 3 && local[0]?.id === 'note-welcome-1') {
              setNotes(srvData.notes);
              saveStoredNotes(srvData.notes);
              setServerSyncStatus('synced');
            }
          }
        }
      } catch {}
    }
    loadExtNotes();
    return () => {
      active = false;
    };
  }, []);

  // Sync with storage whenever notes state changes (skip initial synchronous mount write/POST)
  const didNotesMountRef = useRef(false);
  useEffect(() => {
    if (!didNotesMountRef.current) {
      didNotesMountRef.current = true;
      return;
    }

    const res = saveStoredNotes(notes);
    if (!res.success && res.error) {
      showToast(res.error, 'error');
    }
    setStorageMetrics(getStorageUsageMetrics(notes.length));

    if (!shouldProbeNotesBackend()) {
      setServerSyncStatus('online');
      return;
    }

    // Debounced background backup sync to backend server (localhost dev only)
    const timer = setTimeout(async () => {
      try {
        const syncRes = await syncNotesWithServer(notes);
        if (syncRes.success) {
          setServerSyncStatus('synced');
        } else {
          setServerSyncStatus('online');
        }
      } catch {
        setServerSyncStatus('online');
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [notes, showToast]);

  const handleDownloadZip = useCallback(async () => {
    const ok = await downloadExtensionZip();
    if (ok) {
      showToast('Paket .ZIP ekstensi berhasil diunduh! Ekstrak lalu muat di chrome://extensions', 'success');
    } else {
      setIsGuideOpen(true);
      showToast('Buka panduan untuk melihat petunjuk dan file manifest.', 'info');
    }
  }, [showToast]);

  // Add or Update Note (reads editingNoteRef to stay StrictMode-safe without nested state updaters)
  const handleSaveNote = useCallback((title: string, content: string, tag: NoteCategory, imageUrl?: string) => {
    const now = Date.now();
    const currentEditing = editingNoteRef.current;

    if (currentEditing) {
      setNotes((prev) =>
        prev.map((n) =>
          n.id === currentEditing.id
            ? { ...n, title, content, tag, imageUrl, updatedAt: now }
            : n
        )
      );
      setEditingNote(null);
      showToast('Catatan berhasil diperbarui!', 'success');
    } else {
      const newNote: Note = {
        id: `note-${now}-${Math.random().toString(36).substring(2, 7)}`,
        title,
        content,
        isPinned: false,
        tag,
        imageUrl,
        createdAt: now,
        updatedAt: now,
        order: 0,
      };
      setNotes((prev) => [newNote, ...prev]);
      setEditingNote(null);
      showToast('Catatan baru tersimpan otomatis!', 'success');
    }
  }, [showToast]);

  // Pin / Unpin Note
  const handleTogglePin = useCallback((id: string) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isPinned: !n.isPinned } : n))
    );
  }, []);

  // Delete Note
  const handleDeleteNote = useCallback((id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
    setEditingNote((prev) => (prev && prev.id === id ? null : prev));
    showToast('Catatan telah dihapus.', 'info');
  }, [showToast]);

  // Quick Paste as a brand new note
  const handleQuickPasteAsNewNote = useCallback(async () => {
    const res = await readTextFromClipboard();
    if (res.success && res.text) {
      const cleanContent = res.text.trim();
      if (!cleanContent) {
        showToast('Clipboard tidak berisi teks yang valid.', 'info');
        return;
      }
      const lines = cleanContent.split('\n');
      const firstLine = lines[0]?.slice(0, 50).trim() || '';
      const hasMultipleLines = lines.length > 1;

      const newNote: Note = {
        id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        title: hasMultipleLines ? firstLine : '',
        content: cleanContent,
        isPinned: false,
        tag: 'umum',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setNotes((prev) => [newNote, ...prev]);
      showToast('Catatan baru dibuat langsung dari clipboard!', 'success');
    } else if (res.error) {
      showToast(res.error, 'info');
    }
  }, [showToast]);

  // Clear All Notes
  const handleExecuteClearAll = useCallback(() => {
    setNotes([]);
    setEditingNote(null);
    setConfirmClearAll(false);
    showToast('Semua catatan telah dibersihkan dari penyimpanan browser.', 'info');
  }, [showToast]);

  const handleEditNote = useCallback((note: Note) => {
    setEditingNote(note);
    const container = document.getElementById('notes-scrollable-container');
    if (container) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleCancelEdit = useCallback(() => setEditingNote(null), []);

  // Drag and Drop Event Handlers
  const handleDragStart = useCallback((e: React.DragEvent<HTMLDivElement>, id: string) => {
    setDraggingNoteId(id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>, targetId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const position: DropPosition = offsetY < rect.height / 2 ? 'before' : 'after';

    const currentDropTarget = dropTargetRef.current;
    if (!currentDropTarget || currentDropTarget.id !== targetId || currentDropTarget.position !== position) {
      setDropTarget({ id: targetId, position });
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>, targetId: string) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (dropTargetRef.current?.id === targetId) {
      setDropTarget(null);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>, targetId: string) => {
    e.preventDefault();
    const currentDraggingId = draggingNoteIdRef.current;
    if (!currentDraggingId || currentDraggingId === targetId) {
      setDraggingNoteId(null);
      setDropTarget(null);
      return;
    }

    const position = dropTargetRef.current?.position || 'before';
    const nextNotes = reorderNotes(notesRef.current, currentDraggingId, targetId, position);
    setNotes(nextNotes);
    setSortMode('custom');
    setDraggingNoteId(null);
    setDropTarget(null);
    showToast('Urutan catatan berhasil diubah (Drag & Drop disimpan)!', 'success');
  }, [showToast]);

  const handleDragEnd = useCallback(() => {
    setDraggingNoteId(null);
    setDropTarget(null);
  }, []);

  const handleMoveUp = useCallback((id: string) => {
    const currentNotes = notesRef.current;
    const idx = currentNotes.findIndex((n) => n.id === id);
    if (idx > 0) {
      const prevNote = currentNotes[idx - 1];
      const nextNotes = reorderNotes(currentNotes, id, prevNote.id, 'before');
      setNotes(nextNotes);
      setSortMode('custom');
      showToast('Catatan dipindah ke atas', 'info');
    }
  }, [showToast]);

  const handleMoveDown = useCallback((id: string) => {
    const currentNotes = notesRef.current;
    const idx = currentNotes.findIndex((n) => n.id === id);
    if (idx >= 0 && idx < currentNotes.length - 1) {
      const nextNote = currentNotes[idx + 1];
      const nextNotes = reorderNotes(currentNotes, id, nextNote.id, 'after');
      setNotes(nextNotes);
      setSortMode('custom');
      showToast('Catatan dipindah ke bawah', 'info');
    }
  }, [showToast]);

  // Filtered and Sorted Notes (High-performance indexing + Deferred query + Sort Mode)
  const filteredNotes = useMemo(() => {
    let pool = notes;

    // Fast indexed full-text search with deferred value to keep input typing snappy
    if (deferredSearchQuery.trim()) {
      pool = fastSearchNotes(pool, deferredSearchQuery);
    }

    // Tag and pin filtering
    pool = pool.filter((note) => {
      if (activeFilter === 'pinned' && !note.isPinned) return false;
      if (activeFilter !== 'all' && activeFilter !== 'pinned' && note.tag !== activeFilter) {
        return false;
      }
      return true;
    });

    // Sorting according to selected mode
    return [...pool].sort((a, b) => {
      // Pinned notes always come first
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;

      if (sortMode === 'custom') {
        const orderA = typeof a.order === 'number' ? a.order : 0;
        const orderB = typeof b.order === 'number' ? b.order : 0;
        if (orderA !== orderB) return orderA - orderB;
        return b.updatedAt - a.updatedAt;
      } else if (sortMode === 'newest') {
        return b.updatedAt - a.updatedAt;
      } else if (sortMode === 'oldest') {
        return a.updatedAt - b.updatedAt;
      } else if (sortMode === 'alphabetical') {
        return (a.title || a.content).localeCompare(b.title || b.content);
      }
      return 0;
    });
  }, [notes, activeFilter, deferredSearchQuery, sortMode]);

  const handleRestoreNotes = useCallback((restoredNotes: Note[], mode: 'replace' | 'merge') => {
    if (mode === 'replace') {
      setNotes(restoredNotes);
    } else {
      const restoredById = new Map(restoredNotes.map((r) => [r.id, r]));
      setNotes((prev) => {
        const existingIds = new Set(prev.map((n) => n.id));
        const newOnes = restoredNotes.filter((n) => !existingIds.has(n.id));
        const updatedExisting = prev.map((n) => {
          const match = restoredById.get(n.id);
          return match && match.updatedAt > n.updatedAt ? match : n;
        });
        return [...newOnes, ...updatedExisting];
      });
    }
  }, []);

  const handleOpenSidebar = useCallback(async () => {
    if ((window as any).chrome?.sidePanel?.open) {
      try {
        const win = await (window as any).chrome.windows.getCurrent();
        await (window as any).chrome.sidePanel.open({ windowId: win.id });
        if (!isSidebarParam) {
          window.close();
        }
      } catch {
        showToast('Buka ikon Side Panel di toolbar Chrome', 'info');
      }
    } else {
      setViewMode((prev) => (prev === 'sidebar' ? 'popup' : 'sidebar'));
    }
  }, [isSidebarParam, showToast]);

  const handleToggleFullscreen = useCallback(() => {
    if (isRealExt) {
      try {
        if ((window as any).chrome?.tabs?.create) {
          (window as any).chrome.tabs.create({ url: (window as any).chrome.runtime.getURL('index.html?mode=expanded') });
          return;
        }
      } catch {}
      window.open(window.location.href.split('?')[0] + '?mode=expanded', '_blank');
      return;
    }

    setViewMode((prev) => {
      const nextMode = prev === 'expanded' ? 'sidebar' : 'expanded';
      try {
        localStorage.setItem('catatan_preferred_view_mode', nextMode);
      } catch {}
      if (typeof document !== 'undefined') {
        if (nextMode === 'expanded' && !document.fullscreenElement && document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else if (nextMode !== 'expanded' && document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
      return nextMode;
    });
  }, [isRealExt]);

  const handleOpenCommandPalette = useCallback(() => setIsCommandPaletteOpen(true), []);
  const handleOpenChangePin = useCallback(() => setIsChangePinOpen(true), []);
  const handleOpenGoogleDrive = useCallback(() => setIsGoogleDriveModalOpen(true), []);
  const handleOpenTabRevolver = useCallback(() => setIsTabRevolverModalOpen(true), []);
  const handleOpenGuide = useCallback(() => setIsGuideOpen(true), []);
  const handleOpenBackupModal = useCallback(() => setIsBackupModalOpen(true), []);
  const handleRequestClearAll = useCallback(() => setConfirmClearAll(true), []);

  const handleOpenTasksAlarmsFromHeader = useCallback(() => {
    handleSwitchTab('tasks_alarms');
    setIsNavExpanded(false);
  }, [handleSwitchTab]);

  const handleOpenScheduleFromTasks = useCallback(() => {
    handleSwitchTab('schedule');
  }, [handleSwitchTab]);

  const handleTriggerAlarmTest = useCallback((alarm: CustomAlarm) => {
    playAlarmSound(alarm.soundType, alarm.volume ?? 0.8);
    setActiveRingingAlarm(alarm);
    setActiveRingingTaskReminder(null);
    setIsAlarmModalOpen(true);
  }, []);

  const handleDriveAuthSuccess = useCallback((user: AuthState['user']) => {
    try {
      if (user) localStorage.setItem(GDRIVE_SESSION_HINT_KEY, '1');
    } catch {}
    setAuthState((prev) => ({ ...prev, user, isAuthenticated: Boolean(user) }));
  }, []);

  const handleDriveLogout = useCallback(() => {
    try {
      localStorage.removeItem(GDRIVE_SESSION_HINT_KEY);
    } catch {}
    setAuthState({ user: null, isAuthenticated: false, accessToken: null });
  }, []);

  const handleOpenScheduleDashboardFromHeader = useCallback(() => {
    if (activeMainTabRef.current === 'schedule') {
      setIsScheduleModalOpen(true);
    } else {
      handleSwitchTab('schedule');
    }
    setIsNavExpanded(false);
  }, [handleSwitchTab]);

  const handleExportJson = useCallback(() => {
    exportNotesToJson(notesRef.current);
    showToast('Cadangan JSON berhasil diunduh!', 'success');
  }, [showToast]);

  const handleExportTxt = useCallback(() => {
    exportNotesToTxt(notesRef.current);
    showToast('File teks catatan berhasil diunduh!', 'success');
  }, [showToast]);

  const handleSelectViewMode = useCallback((mode: ViewMode) => {
    if (mode === 'expanded' && isRealExt) {
      try {
        if ((window as any).chrome?.tabs?.create) {
          (window as any).chrome.tabs.create({ url: (window as any).chrome.runtime.getURL('index.html?mode=expanded') });
          return;
        }
      } catch {}
      window.open(window.location.href.split('?')[0] + '?mode=expanded', '_blank');
      return;
    }

    if (mode === 'sidebar' && isRealExt && (window as any).chrome?.sidePanel?.open) {
      handleOpenSidebar();
      return;
    }

    setViewMode(mode);
    try {
      localStorage.setItem('catatan_preferred_view_mode', mode);
    } catch {}
  }, [isRealExt, handleOpenSidebar]);

  // Shared Modals & Notifications
  const modalsAndToasts = (
    <>
      {/* Clear All Confirmation Modal */}
      {confirmClearAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="bg-[#14161D] rounded-xl shadow-2xl border border-[#272B35] w-full max-w-sm p-5 animate-in fade-in">
            <div className="flex items-center gap-2.5 text-red-400 mb-2">
              <AlertCircle className="w-5 h-5" />
              <h3 className="text-sm font-bold text-white">Hapus Semua Catatan?</h3>
            </div>
            <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
              Tindakan ini akan menghapus seluruh {notes.length} catatan secara permanen dari penyimpanan browser Anda.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setConfirmClearAll(false)}
                className="min-h-[40px] sm:min-h-0 px-3.5 sm:px-3 py-1.5 rounded-md border border-[#272B35] text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
              >
                Batal
              </button>
              <button
                onClick={handleExecuteClearAll}
                className="min-h-[40px] sm:min-h-0 px-3.5 sm:px-3 py-1.5 rounded-md bg-red-600 text-white text-xs font-medium hover:bg-red-500 shadow-md shadow-red-950/50 cursor-pointer"
              >
                Ya, Hapus Semua
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Guide Modal */}
      {isGuideOpen && (
        <Suspense fallback={null}>
          <ExtensionGuideModal
            isOpen={isGuideOpen}
            onClose={() => setIsGuideOpen(false)}
            onShowToast={showToast}
            onDownloadZip={handleDownloadZip}
          />
        </Suspense>
      )}

      {/* Backup & Restore Modal */}
      {isBackupModalOpen && (
        <Suspense fallback={null}>
          <ImportExportModal
            isOpen={isBackupModalOpen}
            onClose={() => setIsBackupModalOpen(false)}
            notes={notes}
            onImportSuccess={(newNotes) => setNotes(newNotes)}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {/* Google Drive Backup & Restore Modal */}
      {isGoogleDriveModalOpen && (
        <Suspense fallback={null}>
          <GoogleDriveModal
            isOpen={isGoogleDriveModalOpen}
            onClose={() => setIsGoogleDriveModalOpen(false)}
            notes={notes}
            onRestoreNotes={handleRestoreNotes}
            currentUser={authState.user}
            isAuthenticated={authState.isAuthenticated}
            onAuthSuccess={handleDriveAuthSuccess}
            onLogout={handleDriveLogout}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {/* WAHA Center (Fonnte Mode) Modal */}
      {isWABlastModalOpen && (
        <Suspense fallback={null}>
          <WahaFonnteModal
            isOpen={isWABlastModalOpen}
            onClose={() => {
              setIsWABlastModalOpen(false);
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent(WAHA_RUNTIME_EVENT));
              }
            }}
            notes={notes}
            onSaveAsNote={(title, content, tag) => {
              handleSaveNote(title, content, tag || 'umum');
            }}
            onShowToast={showToast}
            initialTab={waBlastInitialTab}
            prefillBroadcast={wahaBroadcastPrefill}
            onConsumePrefillBroadcast={handleConsumeWahaBroadcastPrefill}
          />
        </Suspense>
      )}

      {/* Dashboard Jadwal Modal */}
      {isScheduleModalOpen && (
        <Suspense fallback={null}>
          <ScheduleModal
            isOpen={isScheduleModalOpen}
            onClose={() => setIsScheduleModalOpen(false)}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {/* Seamless Fullscreen Tab Revolver Modal (Kiosk Mode) */}
      {isTabRevolverModalOpen && (
        <Suspense fallback={null}>
          <TabRevolverModal
            isOpen={isTabRevolverModalOpen}
            onClose={() => setIsTabRevolverModalOpen(false)}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {/* Change PIN Modal (6-Digit PIN Security) */}
      {isChangePinOpen && (
        <Suspense fallback={null}>
          <ChangePinModal
            isOpen={isChangePinOpen}
            onClose={() => setIsChangePinOpen(false)}
            onShowToast={showToast}
          />
        </Suspense>
      )}


      {/* Active Alarm & Task Reminder Ringing Modal */}
      {isAlarmModalOpen && (
        <Suspense fallback={null}>
          <AlarmRingingModal
            isOpen={isAlarmModalOpen}
            activeAlarm={activeRingingAlarm}
            activeTaskReminder={activeRingingTaskReminder}
            onDismiss={handleDismissRingingAlarm}
            onSnooze={handleSnoozeAlarm}
          />
        </Suspense>
      )}

      {/* Command Palette Modal */}
      {isCommandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            isOpen={isCommandPaletteOpen}
            onClose={() => setIsCommandPaletteOpen(false)}
            onCreateNote={() => {
              handleSwitchTab('notes');
              if (createNoteFocusTimerRef.current !== null) {
                clearTimeout(createNoteFocusTimerRef.current);
              }
              createNoteFocusTimerRef.current = window.setTimeout(() => {
                const expandBtn = document.getElementById('btn-tulis-catatan-ringkas');
                if (expandBtn) expandBtn.click();
                createNoteFocusTimerRef.current = window.setTimeout(() => {
                  const titleInput =
                    document.getElementById('input-note-title') ||
                    document.getElementById('textarea-note-content');
                  if (titleInput) {
                    titleInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    titleInput.focus();
                  }
                }, 60);
              }, 60);
            }}
            onPasteClipboard={handleQuickPasteAsNewNote}
            onExportJson={() => {
              exportNotesToJson(notesRef.current);
              showToast('Cadangan JSON berhasil diunduh!', 'success');
            }}
            onExportTxt={() => {
              exportNotesToTxt(notesRef.current);
              showToast('File teks catatan berhasil diunduh!', 'success');
            }}
            onOpenGoogleDrive={() => setIsGoogleDriveModalOpen(true)}
            onDownloadZip={handleDownloadZip}
            onSwitchTab={handleSwitchTab}
            onOpenWABlast={handleOpenWABlast}
            onOpenScheduleModal={() => setIsScheduleModalOpen(true)}
            viewMode={viewMode}
            onSelectViewMode={handleSelectViewMode}
            onOpenGuide={() => setIsGuideOpen(true)}
            onOpenTabRevolver={() => setIsTabRevolverModalOpen(true)}
            onTestAlarmSound={() => playAlarmSound('gentle', 0.8)}
            notesCount={notes.length}
          />
        </Suspense>
      )}

      {/* Toast Notification Container */}
      <ToastContainer toasts={toasts} onDismiss={handleDismissToast} />
    </>
  );

  const pendingTasksCount = useMemo(
    () => tasks.filter((t) => !t.isCompleted).length,
    [tasks]
  );
  const hasActiveAlarms = useMemo(
    () => alarms.some((a) => a.isEnabled),
    [alarms]
  );

  // Preserve Chrome Extension Popup (400x600) & Side Panel layouts untouched; render mobile bottom nav on responsive web/expanded viewports
  const isPopupMode = viewMode === 'popup' && isConstrainedPopup;
  const isSidebarMode = viewMode === 'sidebar' || isSidebarParam;
  const showMobileBottomNav = !isPopupMode && !isSidebarMode;

  const mobileBottomNavItems = useMemo<{
    id: MainTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount?: number;
    hasPulseDot?: boolean;
  }[]>(() => [
    { id: 'notes', label: 'Catatan', icon: FileText },
    { id: 'schedule', label: 'Jadwal', icon: Calendar },
    {
      id: 'tasks_alarms',
      label: 'Tugas',
      icon: CheckSquare,
      badgeCount: pendingTasksCount,
      hasPulseDot: hasActiveAlarms,
    },
  ], [pendingTasksCount, hasActiveAlarms]);

  // App core content
  const appContent = (
    <>
      {/* Sticky Floating Dock Pill (Rendered when Sticky Auto-Collapse mode is enabled and menu is collapsed) */}
      {isStickyAutoCollapse && !isNavExpanded ? (
        <div 
          className="sticky top-1.5 z-40 mx-auto flex items-center justify-center pointer-events-auto px-2 shrink-0 animate-in fade-in zoom-in-95"
          onMouseEnter={handleNavMouseEnter}
          onMouseLeave={handleNavMouseLeave}
        >
          <div 
            onClick={handleNavToggleClick}
            onTouchStart={handleNavToggleClick}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#14161D]/90 hover:bg-[#1A1D26] backdrop-blur-md border border-[#272B35] hover:border-zinc-500 shadow-xl text-xs cursor-pointer transition-all hover:scale-[1.02] group select-none"
            title="Klik, Sentuh, atau Hover untuk membuka menu lengkap (Header & Navigasi)"
          >
            {/* Active Tab indicator */}
            <div className="flex items-center gap-1.5 font-medium text-neutral-100 text-xs">
              {activeMainTab === 'notes' && <FileText className="w-3.5 h-3.5 text-blue-400" />}
              {activeMainTab === 'schedule' && <Calendar className="w-3.5 h-3.5 text-blue-400" />}
              {activeMainTab === 'tasks_alarms' && <CheckSquare className="w-3.5 h-3.5 text-blue-400" />}
              <span>
                {activeMainTab === 'notes' && `Catatan (${notes.length})`}
                {activeMainTab === 'schedule' && 'Jadwal'}
                {activeMainTab === 'tasks_alarms' && `Tugas (${pendingTasksCount}) & Alarm`}
              </span>
            </div>

            <span className="text-zinc-600">·</span>

            {/* Hover / Touch trigger text */}
            <span className="text-[11px] text-amber-300 font-medium flex items-center gap-1 group-hover:text-amber-200">
              <span>Buka Menu</span>
              <ChevronDown className="w-3 h-3 text-amber-400 transition-transform group-hover:translate-y-0.5" />
            </span>

            <span className="text-zinc-600">·</span>

            {/* Pin button */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleToggleStickyAutoCollapse();
              }}
              title="Pin Menu Permanen (Selalu Tampilkan Menu di Atas)"
              className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <Pin className="w-3 h-3" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Full Header and Nav (Rendered when pinned, or when expanded in sticky mode) */}
      {(!isStickyAutoCollapse || isNavExpanded) && (
        <div
          ref={navContainerRef}
          className={
            isStickyAutoCollapse
              ? 'sticky top-0 z-40 w-full shadow-2xl transition-all duration-200 animate-in fade-in slide-in-from-top-1 bg-[#111317]/95 backdrop-blur-md border-b border-[#262A34]'
              : 'contents'
          }
          onMouseEnter={handleNavMouseEnter}
          onMouseLeave={handleNavMouseLeave}
        >
          {/* Header Bar */}
          <Header
            viewMode={viewMode}
            onSelectViewMode={handleSelectViewMode}
            onToggleViewMode={handleToggleFullscreen}
            onOpenSidebar={handleOpenSidebar}
            isSidebar={isRealExt ? isSidebarParam : viewMode === 'sidebar'}
            notesCount={notes.length}
            onOpenCommandPalette={handleOpenCommandPalette}
            serverSyncStatus={serverSyncStatus}
            currentUser={authState.user}
            onLockApp={handleLockApp}
            onOpenChangePin={handleOpenChangePin}
            isAuthenticated={authState.isAuthenticated}
            onOpenGoogleDrive={handleOpenGoogleDrive}
            onOpenWABlast={handleOpenWABlast}
            onOpenTasksAlarms={handleOpenTasksAlarmsFromHeader}
            onOpenTabRevolver={handleOpenTabRevolver}
            onOpenScheduleDashboard={handleOpenScheduleDashboardFromHeader}
            onOpenGuide={handleOpenGuide}
            onDownloadZip={handleDownloadZip}
            onExportJson={handleExportJson}
            onExportTxt={handleExportTxt}
            onImportClick={handleOpenBackupModal}
            onClearAll={handleRequestClearAll}
            isStickyAutoCollapse={isStickyAutoCollapse}
            onToggleStickyAutoCollapse={handleToggleStickyAutoCollapse}
          />

          {/* Main Tab Switcher Navbar: Catatan | Jadwal | Tugas & Alarm */}
          <nav
            aria-label="Navigasi Utama"
            className={`w-full border-b border-border/80 bg-background/95 backdrop-blur-sm px-2.5 sm:px-4 py-2 shrink-0 items-center justify-center relative ${
              showMobileBottomNav ? 'hidden md:flex' : 'flex'
            }`}
          >
            <Tabs
              value={activeMainTab}
              onValueChange={(val) => {
                handleSwitchTab(val as MainTab);
                if (isStickyAutoCollapse) setIsNavExpanded(false);
              }}
              className="mx-auto max-w-full overflow-x-auto no-scrollbar"
            >
              <TabsList className="h-9 w-max flex-nowrap bg-muted/70 border border-border/80 p-1 rounded-xl gap-1 shadow-xs">
                <TabsTrigger
                  value="notes"
                  id="tab-btn-notes"
                  title="Catatan Pribadi & Cepat"
                  className="gap-1.5 px-2.5 sm:px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-all duration-150 data-[state=active]:bg-card data-[state=active]:text-card-foreground data-[state=active]:shadow-xs"
                >
                  <FileText className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>Catatan</span>
                  <Badge variant="secondary" className="px-1.5 py-0 h-4 text-[10px] font-mono shrink-0">
                    {notes.length}
                  </Badge>
                </TabsTrigger>

                <TabsTrigger
                  value="schedule"
                  id="tab-btn-schedule"
                  title="Dashboard Jadwal & Sinkronisasi Google Sheets"
                  className="gap-1.5 px-2.5 sm:px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-all duration-150 data-[state=active]:bg-card data-[state=active]:text-card-foreground data-[state=active]:shadow-xs"
                >
                  <Calendar className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>Jadwal</span>
                </TabsTrigger>

                <TabsTrigger
                  value="tasks_alarms"
                  id="tab-btn-tasks-alarms"
                  title="Daftar Tugas Checklist & Pengatur Alarm Pengingat"
                  className="gap-1.5 px-2.5 sm:px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-all duration-150 data-[state=active]:bg-card data-[state=active]:text-card-foreground data-[state=active]:shadow-xs"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="hidden sm:inline">Tugas &amp; Alarm</span>
                  <span className="sm:hidden">Tugas</span>
                  <Badge variant="secondary" className="px-1.5 py-0 h-4 text-[10px] font-mono shrink-0">
                    {pendingTasksCount}
                  </Badge>
                  {hasActiveAlarms && (
                    <span title="Alarm Bel Aktif" className="shrink-0">
                      <Bell className="w-3 h-3 text-amber-400 animate-pulse" />
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {/* Schedule expand full-screen modal trigger on larger screens */}
            {activeMainTab === 'schedule' && (
              <div className="absolute right-3 hidden lg:flex items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsScheduleModalOpen(true)}
                  title="Perbesar Jadwal ke Modal Layar Penuh"
                  className="h-7 px-2.5 gap-1.5 text-[11px] text-muted-foreground hover:text-foreground shrink-0"
                  id="btn-expand-schedule"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-primary" />
                  <span>Layar Penuh</span>
                </Button>
              </div>
            )}
          </nav>

          {/* Collapsible close helper when expanded in sticky auto-collapse mode */}
          {isStickyAutoCollapse && (
            <div className="flex items-center justify-between px-3 py-1 bg-[#14161D] border-t border-[#1C2028] text-[10px] text-zinc-400">
              <span className="flex items-center gap-1 text-amber-300 font-medium">
                <PinOff className="w-3 h-3" />
                <span>Mode Sticky Mengambang (Hover on Touch/Click Aktif)</span>
              </span>
              <button
                type="button"
                onClick={() => setIsNavExpanded(false)}
                className="px-2 py-0.5 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 flex items-center gap-1 transition-colors cursor-pointer"
                title="Sembunyikan Menu agar Tidak Menghalangi Layar"
              >
                <ChevronUp className="w-3 h-3" />
                <span>Tutup Menu</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Dynamic Animated Dashboard Content (Fade-in Slide Transitions) */}
      <div 
        key={activeMainTab}
        className={`flex-1 flex flex-col min-h-0 overflow-hidden ${
          tabSlideDirection === 'right'
            ? 'animate-tab-slide-right'
            : tabSlideDirection === 'left'
            ? 'animate-tab-slide-left'
            : 'animate-tab-fade-slide'
        }`}
      >
        {activeMainTab === 'tasks_alarms' ? (
          <div className="flex-1 overflow-hidden flex flex-col min-h-0">
            <Suspense fallback={<ComponentLoader />}>
              <TaskAlarmDashboard
                tasks={tasks}
                alarms={alarms}
                onUpdateTasks={handleUpdateTasks}
                onUpdateAlarms={handleUpdateAlarms}
                onShowToast={showToast}
                isSidebarCompact={viewMode === 'sidebar' || viewMode === 'popup'}
                schedules={currentSchedules}
                onOpenScheduleView={handleOpenScheduleFromTasks}
                onTriggerAlarmTest={handleTriggerAlarmTest}
              />
            </Suspense>
          </div>
        ) : activeMainTab === 'schedule' ? (
          <div className="flex-1 overflow-hidden flex flex-col min-h-0">
            <Suspense fallback={<ComponentLoader />}>
              <ScheduleDashboard
                onShowToast={showToast}
                isSidebarCompact={viewMode === 'sidebar' || viewMode === 'popup'}
                onOpenTasksAlarms={handleOpenTasksAlarmsFromHeader}
              />
            </Suspense>
          </div>
        ) : (
        <div 
          className="flex-1 overflow-y-auto overscroll-contain-y flex flex-col min-h-0 bg-[#0D0F12] scroll-smooth relative"
          id="notes-scrollable-container"
        >
          {/* Note Editor Area (Tulis Catatan Baru - Scrollable) */}
          <div className="shrink-0 bg-[#13151A] border-b border-[#21252D]" id="section-tulis-catatan-baru">
            <NoteEditor
              editingNote={editingNote}
              onSave={handleSaveNote}
              onCancelEdit={handleCancelEdit}
              onShowToast={showToast}
            />
          </div>

          {/* Search & Tag Filter Bar (Kolom Pencarian & Navbar Semua, Disematkan, Umum, Ide, Tautan - Scrollable) */}
          <div className="shrink-0 bg-[#111318] border-b border-[#21252D]" id="section-kolom-pencarian-kategori">
            <SearchBar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              activeFilter={activeFilter}
              onFilterChange={setActiveFilter}
              notes={notes}
            />
          </div>

          {/* Quick Paste Shortcut Action Bar & Sort Controls */}
          <div className="px-3 sm:px-4 py-2 bg-[#111318] border-b border-[#21252D] flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 shrink-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="shrink-0">
                {filteredNotes.length === notes.length
                  ? `${notes.length} catatan`
                  : `${filteredNotes.length}/${notes.length} catatan`}
              </span>

              {/* Sort Mode Selector */}
              <div className="flex items-center gap-1 bg-[#181B22] border border-[#272B35] rounded-md px-2 py-1 sm:py-0.5 text-zinc-300 min-w-0 max-w-full">
                <ArrowUpDown className="w-2.5 h-2.5 text-blue-400 shrink-0" />
                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="compact-input bg-transparent text-[11px] text-zinc-300 border-none outline-none cursor-pointer pr-1 max-w-[175px] sm:max-w-none truncate"
                  title="Pilih mode urutan catatan"
                  id="select-sort-mode"
                >
                  <option value="custom" className="bg-[#181B22] text-zinc-200">⇅ Urutan Bebas (Drag & Drop)</option>
                  <option value="newest" className="bg-[#181B22] text-zinc-200">Terbaru</option>
                  <option value="oldest" className="bg-[#181B22] text-zinc-200">Terlama</option>
                  <option value="alphabetical" className="bg-[#181B22] text-zinc-200">A-Z Judul</option>
                </select>
              </div>

              {/* Storage Quota Usage Badge */}
              <span 
                className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#181B22] border border-[#272B35] text-[10px] text-zinc-400 font-mono"
                title={`Kapasitas penyimpanan browser: ${storageMetrics.bytesUsed} bytes (${storageMetrics.percentage}% dari kuota)`}
              >
                <HardDrive className="w-2.5 h-2.5 text-zinc-400" />
                {storageMetrics.formattedSize}
              </span>
            </div>

            <button
              type="button"
              onClick={handleQuickPasteAsNewNote}
              title="Buat catatan baru langsung dari clipboard"
              className="min-h-[34px] sm:min-h-0 px-2 sm:px-0 py-1 sm:py-0 rounded-md flex items-center gap-1 font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer shrink-0"
              id="btn-quick-paste-new"
            >
              <ClipboardPaste className="w-3.5 h-3.5 sm:w-3 sm:h-3 text-zinc-400 shrink-0" />
              <span>Tempel Catatan Baru</span>
            </button>
          </div>

          {/* Notes List / Empty State */}
          <div className={`flex-1 p-3 sm:p-4 md:p-6 ${showMobileBottomNav ? 'pb-24 md:pb-6' : 'pb-6'} bg-[#0D0F12] ${
            viewMode === 'expanded'
              ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3.5 items-start content-start'
              : 'space-y-2.5'
          }`}>
            {filteredNotes.length > 0 ? (
              filteredNotes.map((note, idx) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  index={idx}
                  totalNotes={filteredNotes.length}
                  isDragging={draggingNoteId === note.id}
                  dropPosition={dropTarget?.id === note.id ? dropTarget.position : null}
                  onTogglePin={handleTogglePin}
                  onEdit={handleEditNote}
                  onDelete={handleDeleteNote}
                  onShowToast={showToast}
                  onDragStart={handleDragStart}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onDragEnd={handleDragEnd}
                  onMoveUp={handleMoveUp}
                  onMoveDown={handleMoveDown}
                />
              ))
            ) : (
              <div className="py-12 px-4 text-center">
                <div className="w-10 h-10 rounded-full bg-[#181B22] text-zinc-400 border border-[#272B35] flex items-center justify-center mx-auto mb-2.5">
                  <Inbox className="w-5 h-5" />
                </div>
                <h4 className="text-xs font-semibold text-zinc-200 mb-1">
                  {searchQuery || activeFilter !== 'all'
                    ? 'Tidak ada catatan yang cocok'
                    : 'Belum ada catatan'}
                </h4>
                <p className="text-[11px] text-zinc-400 max-w-xs mx-auto mb-3">
                  {searchQuery || activeFilter !== 'all'
                    ? 'Coba ubah kata kunci pencarian atau ganti filter kategori di atas.'
                    : 'Ketik di kotak atas atau klik tombol "Tempel Catatan Baru" untuk mulai mencatat.'}
                </p>
                <button
                  onClick={handleQuickPasteAsNewNote}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-blue-600 text-white rounded-md text-xs font-medium transition-colors shadow-xs cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>Tempel dari Clipboard</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>

      {/* Footer info bar (Desktop & Extension Popup/Sidebar; replaced on < md mobile by fixed bottom nav) */}
      <div className={`px-4 py-2 border-t border-[#21252D] bg-[#111317] text-[11px] text-zinc-400 items-center justify-between shrink-0 ${
        showMobileBottomNav ? 'hidden md:flex' : 'flex'
      }`}>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                serverSyncStatus === 'syncing' ? 'bg-amber-400 animate-pulse' : 'bg-emerald-500'
              }`}
            />
            {serverSyncStatus === 'syncing'
              ? 'Menyinkronkan...'
              : serverSyncStatus === 'synced'
              ? 'Cloud Server & Browser Tersinkron'
              : authState.isAuthenticated
              ? 'Tersimpan di Browser & Drive'
              : 'Tersimpan Otomatis (Online Browser)'}
          </span>
          <span className="text-zinc-600 hidden md:inline">·</span>
          <span className="text-[10px] text-zinc-500 hidden md:inline">
            Tahan & geser ikon ⋮⋮ untuk susun urutan
          </span>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleDownloadZip}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition-colors cursor-pointer"
            id="btn-footer-download-zip"
          >
            Unduh Ekstensi (.ZIP)
          </button>
          <button
            onClick={() => setIsGuideOpen(true)}
            className="text-zinc-400 hover:text-white font-medium cursor-pointer"
          >
            Cara Pasang di Chrome
          </button>
        </div>
      </div>

      {/* Mobile-First Fixed Bottom Navigation Bar (< md on responsive web / expanded mode) */}
      {showMobileBottomNav && (
        <nav
          aria-label="Navigasi Bawah Mobile"
          id="mobile-bottom-nav"
          className="mobile-bottom-nav fixed bottom-0 inset-x-0 z-40 md:hidden bg-card/95 backdrop-blur-md border-t border-border pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-3 items-stretch px-1">
            {mobileBottomNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeMainTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  id={`mobile-nav-btn-${item.id}`}
                  data-active={isActive ? 'true' : 'false'}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    handleSwitchTab(item.id);
                    if (isStickyAutoCollapse) setIsNavExpanded(false);
                  }}
                  className="mobile-bottom-nav-btn min-h-[54px] flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 transition-colors cursor-pointer select-none touch-manipulation active:scale-95 relative"
                >
                  <span className="mobile-bottom-nav-pill relative flex items-center justify-center w-11 h-7 rounded-full transition-colors">
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    {typeof item.badgeCount === 'number' && item.badgeCount > 0 ? (
                      <span
                        className="absolute -top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[9px] font-mono font-bold flex items-center justify-center leading-none shadow-xs"
                        aria-label={`${item.badgeCount} tugas belum selesai`}
                      >
                        {item.badgeCount > 99 ? '99+' : item.badgeCount}
                      </span>
                    ) : item.hasPulseDot ? (
                      <span
                        className="absolute top-0.5 right-1.5 w-2 h-2 rounded-full bg-amber-400 animate-pulse"
                        title="Alarm Bel Aktif"
                      />
                    ) : null}
                  </span>
                  <span className={`text-[10px] leading-tight truncate max-w-full ${isActive ? 'font-bold' : 'font-medium'}`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </>
  );

  // ZERO-BYPASS PIN GATE: If app is not unlocked with 6-digit PIN, do not display any feature.
  if (!isUnlocked) {
    if (isConstrainedPopup) {
      return (
        <ErrorBoundary>
          <div 
            className="w-[400px] h-[600px] max-h-[600px] bg-background text-foreground flex flex-col overflow-hidden font-sans antialiased selection:bg-primary/25 selection:text-foreground"
            id="chrome-extension-root"
          >
            <PinGateway
              onUnlockSuccess={handleUnlockSuccess}
              viewMode="popup"
              onToggleViewMode={handleToggleFullscreen}
              onDownloadZip={handleDownloadZip}
              onOpenGuide={() => setIsGuideOpen(true)}
            />
            {isGuideOpen && (
              <Suspense fallback={null}>
                <ExtensionGuideModal
                  isOpen={isGuideOpen}
                  onClose={() => setIsGuideOpen(false)}
                  onShowToast={showToast}
                  onDownloadZip={handleDownloadZip}
                />
              </Suspense>
            )}
            <ToastContainer toasts={toasts} onDismiss={handleDismissToast} />
          </div>
        </ErrorBoundary>
      );
    }

    if (isRealExt && isSidebarParam) {
      return (
        <ErrorBoundary>
          <div 
            className="w-full h-screen max-h-screen bg-background text-foreground flex flex-col overflow-hidden font-sans antialiased selection:bg-primary/25 selection:text-foreground"
            id="chrome-extension-sidebar-root"
          >
            <PinGateway
              onUnlockSuccess={handleUnlockSuccess}
              viewMode="sidebar"
              onToggleViewMode={handleToggleFullscreen}
              onDownloadZip={handleDownloadZip}
              onOpenGuide={() => setIsGuideOpen(true)}
            />
            {isGuideOpen && (
              <Suspense fallback={null}>
                <ExtensionGuideModal
                  isOpen={isGuideOpen}
                  onClose={() => setIsGuideOpen(false)}
                  onShowToast={showToast}
                  onDownloadZip={handleDownloadZip}
                />
              </Suspense>
            )}
            <ToastContainer toasts={toasts} onDismiss={handleDismissToast} />
          </div>
        </ErrorBoundary>
      );
    }

    // Full responsive multi-size layout (Web browser, full tab, laptop, desktop, mobile)
    return (
      <ErrorBoundary>
        <div className="min-h-dvh-fallback w-full bg-background text-foreground flex flex-col font-sans antialiased selection:bg-primary/25 selection:text-foreground">
          <PinGateway
            onUnlockSuccess={handleUnlockSuccess}
            viewMode={viewMode}
            onToggleViewMode={handleToggleFullscreen}
            onDownloadZip={handleDownloadZip}
            onOpenGuide={() => setIsGuideOpen(true)}
          />
          {isGuideOpen && (
            <Suspense fallback={null}>
              <ExtensionGuideModal
                isOpen={isGuideOpen}
                onClose={() => setIsGuideOpen(false)}
                onShowToast={showToast}
                onDownloadZip={handleDownloadZip}
              />
            </Suspense>
          )}
          <ToastContainer toasts={toasts} onDismiss={handleDismissToast} />
        </div>
      </ErrorBoundary>
    );
  }

  // Constrained Chrome extension popup window (fixed 400x600 in toolbar popup)
  if (isConstrainedPopup) {
    return (
      <ErrorBoundary>
        <div 
          className="w-[400px] h-[600px] max-h-[600px] bg-background text-foreground flex flex-col overflow-hidden font-sans antialiased selection:bg-primary/25 selection:text-foreground"
          id="chrome-extension-root"
        >
          {appContent}
          {modalsAndToasts}
        </div>
      </ErrorBoundary>
    );
  }

  // Real Chrome Side Panel window
  if (isRealExt && isSidebarParam) {
    return (
      <ErrorBoundary>
        <div 
          className="w-full h-screen max-h-screen bg-background text-foreground flex flex-col overflow-hidden font-sans antialiased selection:bg-primary/25 selection:text-foreground"
          id="chrome-extension-sidebar-root"
        >
          {appContent}
          {modalsAndToasts}
        </div>
      </ErrorBoundary>
    );
  }

  // Main Extension Interface (Full viewport, responsive for Side Panel, Tab, and Preview)
  return (
    <ErrorBoundary>
      <div 
        className="w-full h-dvh-fallback min-h-dvh-fallback bg-background text-foreground flex flex-col overflow-hidden font-sans antialiased selection:bg-primary/25 selection:text-foreground"
        id="chrome-extension-root"
      >
        <main
          className="w-full h-full flex-1 flex flex-col overflow-hidden"
          id="chrome-extension-container"
        >
          {appContent}
        </main>

        {modalsAndToasts}
      </div>
    </ErrorBoundary>
  );
}
