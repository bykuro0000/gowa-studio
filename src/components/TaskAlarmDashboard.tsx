import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CheckSquare,
  Square,
  Bell,
  Clock,
  Calendar,
  Plus,
  Trash2,
  Edit3,
  Search,
  CheckCircle2,
  Volume2,
  Zap,
  
  Sliders,
} from 'lucide-react';
import { TaskItem, CustomAlarm, TaskPriority, TaskCategory, AlarmCategory, AlarmSoundType, ScheduleItem } from '../types';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  playAlarmSound,
  playSuccessChime,
  requestDesktopNotificationPermission,
} from '../utils/alarmAudio';
import { generateAlarmsFromSchedules } from '../utils/taskAlarmStorage';
import { getLocalDateString } from '../utils/security';

const LiveClock: React.FC = React.memo(() => {
  const [timeStr, setTimeStr] = useState<string>(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [dateStr, setDateStr] = useState<string>(() =>
    new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
  );

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeStr(now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setDateStr(now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }));
    };
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#181B22] border border-[#272B35] font-mono text-xs">
      <Clock className="w-3.5 h-3.5 text-amber-400" />
      <span className="font-bold text-neutral-100">{timeStr}</span>
      <span className="text-zinc-600">|</span>
      <span className="text-zinc-400 text-[10px]">{dateStr}</span>
    </div>
  );
});

LiveClock.displayName = 'LiveClock';

interface TaskAlarmDashboardProps {
  tasks: TaskItem[];
  alarms: CustomAlarm[];
  onUpdateTasks: (tasks: TaskItem[]) => void;
  onUpdateAlarms: (alarms: CustomAlarm[]) => void;
  onShowToast: (message: string, type?: 'success' | 'info' | 'error') => void;
  isSidebarCompact?: boolean;
  schedules?: ScheduleItem[];
  onOpenScheduleView?: () => void;
  onTriggerAlarmTest?: (alarm: CustomAlarm) => void;
}

const TaskAlarmDashboardComponent: React.FC<TaskAlarmDashboardProps> = ({
  tasks,
  alarms,
  onUpdateTasks,
  onUpdateAlarms,
  onShowToast,
  isSidebarCompact = false,
  schedules = [],
  onOpenScheduleView,
  onTriggerAlarmTest,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'tasks' | 'alarms'>('tasks');
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const handleRequestNotifications = useCallback(async () => {
    const res = await requestDesktopNotificationPermission();
    setNotifPermission(res);
    if (res === 'granted') {
      onShowToast('Notifikasi desktop diaktifkan!', 'success');
    } else if (res === 'denied') {
      onShowToast('Izin notifikasi desktop ditolak oleh browser.', 'error');
    }
  }, [onShowToast]);

  // ==========================================
  // TASKS MANAGEMENT STATE & HANDLERS
  // ==========================================
  const [taskSearch, setTaskSearch] = useState('');
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [taskCategoryFilter, setTaskCategoryFilter] = useState<'all' | TaskCategory>('all');
  const [taskPriorityFilter, setTaskPriorityFilter] = useState<'all' | TaskPriority>('all');

  // Quick Add Task Form State
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<TaskCategory>('rutin');
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium');
  const [newDueDate, setNewDueDate] = useState<string>(() => getLocalDateString());
  const [newDueTime, setNewDueTime] = useState<string>('08:00');
  const [newHasReminder, setNewHasReminder] = useState<boolean>(true);
  const [newReminderMinutesBefore, setNewReminderMinutesBefore] = useState<number>(0);
  const [showTaskFormModal, setShowTaskFormModal] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);

  const handleToggleTask = (taskId: string) => {
    const updated = tasks.map((t) => {
      if (t.id === taskId) {
        const nextState = !t.isCompleted;
        return {
          ...t,
          isCompleted: nextState,
          completedAt: nextState ? Date.now() : undefined,
        };
      }
      return t;
    });
    onUpdateTasks(updated);
    const toggled = updated.find((t) => t.id === taskId);
    if (toggled?.isCompleted) {
      onShowToast(`Tugas "${toggled.title.substring(0, 30)}..." selesai!`, 'success');
      playSuccessChime();
    }
  };

  const handleDeleteTask = (taskId: string) => {
    const updated = tasks.filter((t) => t.id !== taskId);
    onUpdateTasks(updated);
    onShowToast('Tugas berhasil dihapus', 'info');
  };

  const handleSaveTaskForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      onShowToast('Judul tugas tidak boleh kosong', 'error');
      return;
    }

    if (editingTask) {
      const nextDueDate = newDueDate || undefined;
      const nextDueTime = newDueTime || undefined;
      const scheduleChanged =
        nextDueDate !== editingTask.dueDate ||
        nextDueTime !== editingTask.dueTime ||
        newReminderMinutesBefore !== (editingTask.reminderMinutesBefore ?? 0) ||
        (!editingTask.hasReminder && newHasReminder);

      const updated = tasks.map((t) => {
        if (t.id === editingTask.id) {
          return {
            ...t,
            title: newTitle.trim(),
            category: newCategory,
            priority: newPriority,
            dueDate: nextDueDate,
            dueTime: nextDueTime,
            hasReminder: newHasReminder,
            reminderMinutesBefore: newReminderMinutesBefore,
            reminded: scheduleChanged ? false : t.reminded,
          };
        }
        return t;
      });
      onUpdateTasks(updated);
      onShowToast('Tugas berhasil diperbarui', 'success');
    } else {
      const newTask: TaskItem = {
        id: `task-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        title: newTitle.trim(),
        isCompleted: false,
        priority: newPriority,
        category: newCategory,
        dueDate: newDueDate || undefined,
        dueTime: newDueTime || undefined,
        hasReminder: newHasReminder,
        reminderMinutesBefore: newReminderMinutesBefore,
        createdAt: Date.now(),
      };
      onUpdateTasks([newTask, ...tasks]);
      onShowToast('Tugas baru berhasil ditambahkan!', 'success');
    }

    // Reset Form
    setNewTitle('');
    setNewReminderMinutesBefore(0);
    setEditingTask(null);
    setShowTaskFormModal(false);
  };

  const handleOpenEditTask = (task: TaskItem) => {
    setEditingTask(task);
    setNewTitle(task.title);
    setNewCategory(task.category);
    setNewPriority(task.priority);
    setNewDueDate(task.dueDate || getLocalDateString());
    setNewDueTime(task.dueTime || '08:00');
    setNewHasReminder(task.hasReminder);
    setNewReminderMinutesBefore(task.reminderMinutesBefore ?? 0);
    setShowTaskFormModal(true);
  };

  // Filtered Tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (taskStatusFilter === 'pending' && t.isCompleted) return false;
      if (taskStatusFilter === 'completed' && !t.isCompleted) return false;
      if (taskCategoryFilter !== 'all' && t.category !== taskCategoryFilter) return false;
      if (taskPriorityFilter !== 'all' && t.priority !== taskPriorityFilter) return false;
      if (taskSearch.trim()) {
        const q = taskSearch.toLowerCase();
        return t.title.toLowerCase().includes(q) || (t.description && t.description.toLowerCase().includes(q));
      }
      return true;
    });
  }, [tasks, taskStatusFilter, taskCategoryFilter, taskPriorityFilter, taskSearch]);

  const taskStats = useMemo(() => {
    const total = tasks.length;
    let completed = 0;
    let withReminder = 0;
    for (let i = 0; i < total; i++) {
      const t = tasks[i];
      if (t.isCompleted) {
        completed++;
      } else if (t.hasReminder) {
        withReminder++;
      }
    }
    const pending = total - completed;
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, pending, withReminder, percent };
  }, [tasks]);

  const enabledAlarmsCount = useMemo(() => {
    let count = 0;
    for (let i = 0; i < alarms.length; i++) {
      if (alarms[i].isEnabled) count++;
    }
    return count;
  }, [alarms]);

  // ==========================================
  // ALARMS MANAGEMENT STATE & HANDLERS
  // ==========================================
  const [alarmSearch, setAlarmSearch] = useState('');
  const [alarmCategoryFilter, setAlarmCategoryFilter] = useState<'all' | AlarmCategory>('all');
  const [showAlarmFormModal, setShowAlarmFormModal] = useState(false);
  const [editingAlarm, setEditingAlarm] = useState<CustomAlarm | null>(null);

  // Alarm Form State
  const [alarmFormTitle, setAlarmFormTitle] = useState('');
  const [alarmFormTime, setAlarmFormTime] = useState('07:00');
  const [alarmFormCategory, setAlarmFormCategory] = useState<AlarmCategory>('masuk_kelas');
  const [alarmFormSound, setAlarmFormSound] = useState<AlarmSoundType>('school_bell');
  const [alarmFormDays, setAlarmFormDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [alarmFormNotes, setAlarmFormNotes] = useState('');

  const handleToggleAlarm = (alarmId: string) => {
    const updated = alarms.map((a) => (a.id === alarmId ? { ...a, isEnabled: !a.isEnabled } : a));
    onUpdateAlarms(updated);
    const toggled = updated.find((a) => a.id === alarmId);
    onShowToast(`Alarm "${toggled?.title}" ${toggled?.isEnabled ? 'diaktifkan' : 'dinonaktifkan'}`, 'info');
  };

  const handleDeleteAlarm = (alarmId: string) => {
    const updated = alarms.filter((a) => a.id !== alarmId);
    onUpdateAlarms(updated);
    onShowToast('Alarm berhasil dihapus', 'info');
  };

  const handleSaveAlarmForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!alarmFormTitle.trim()) {
      onShowToast('Judul alarm tidak boleh kosong', 'error');
      return;
    }
    if (!alarmFormTime.match(/^\d{2}:\d{2}$/)) {
      onShowToast('Format jam harus HH:mm (contoh: 07:30)', 'error');
      return;
    }

    if (editingAlarm) {
      const updated = alarms.map((a) => {
        if (a.id === editingAlarm.id) {
          return {
            ...a,
            title: alarmFormTitle.trim(),
            time: alarmFormTime,
            category: alarmFormCategory,
            soundType: alarmFormSound,
            days: alarmFormDays,
            notes: alarmFormNotes.trim(),
            lastTriggeredDate: a.time !== alarmFormTime ? undefined : a.lastTriggeredDate,
          };
        }
        return a;
      });
      onUpdateAlarms(updated);
      onShowToast('Alarm berhasil diperbarui', 'success');
    } else {
      const newAlarm: CustomAlarm = {
        id: `alarm-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        title: alarmFormTitle.trim(),
        time: alarmFormTime,
        category: alarmFormCategory,
        soundType: alarmFormSound,
        days: alarmFormDays,
        isEnabled: true,
        repeatWeekly: true,
        volume: 0.8,
        notes: alarmFormNotes.trim(),
      };
      const sorted = [...alarms, newAlarm].sort((a, b) => a.time.localeCompare(b.time));
      onUpdateAlarms(sorted);
      onShowToast('Alarm baru berhasil dibuat!', 'success');
    }

    // Reset Form
    setEditingAlarm(null);
    setShowAlarmFormModal(false);
  };

  const handleOpenEditAlarm = (alarm: CustomAlarm) => {
    setEditingAlarm(alarm);
    setAlarmFormTitle(alarm.title);
    setAlarmFormTime(alarm.time);
    setAlarmFormCategory(alarm.category);
    setAlarmFormSound(alarm.soundType);
    setAlarmFormDays(alarm.days);
    setAlarmFormNotes(alarm.notes || '');
    setShowAlarmFormModal(true);
  };

  const handleOpenAddAlarm = () => {
    setEditingAlarm(null);
    setAlarmFormTitle('');
    setAlarmFormTime('07:00');
    setAlarmFormCategory('masuk_kelas');
    setAlarmFormSound('school_bell');
    setAlarmFormDays([1, 2, 3, 4, 5]);
    setAlarmFormNotes('');
    setShowAlarmFormModal(true);
  };

  const handleSyncWithSchedules = () => {
    if (schedules.length === 0) {
      onShowToast('Tidak ada data jadwal untuk disinkronkan', 'info');
      return;
    }
    const merged = generateAlarmsFromSchedules(schedules, alarms);
    onUpdateAlarms(merged);
    const addedCount = merged.length - alarms.length;
    onShowToast(`Berhasil menyinkronkan jadwal! ${addedCount > 0 ? `${addedCount} alarm baru ditambahkan.` : 'Semua slot jadwal sudah ada.'}`, 'success');
  };

  const handleTestSound = (sound: AlarmSoundType) => {
    playAlarmSound(sound, 0.7);
    onShowToast(`Memainkan uji coba suara: ${sound === 'school_bell' ? 'Bel Klasik' : sound === 'chime' ? 'Chime Melodi' : sound === 'digital' ? 'Digital Beep' : 'Chime Lembut'}`, 'info');
  };

  const filteredAlarms = useMemo(() => {
    const q = alarmSearch.trim().toLowerCase();
    return alarms.filter((a) => {
      if (alarmCategoryFilter !== 'all' && a.category !== alarmCategoryFilter) return false;
      if (q) {
        return a.title.toLowerCase().includes(q) || a.time.includes(q) || Boolean(a.notes && a.notes.toLowerCase().includes(q));
      }
      return true;
    });
  }, [alarms, alarmCategoryFilter, alarmSearch]);

  const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const todayStr = getLocalDateString();

  return (
    <div className="flex-1 overflow-y-auto overscroll-contain-y flex flex-col min-h-0 bg-[#0D0F12] text-[#E2E8F0]">
      {/* Top Banner / Dashboard Header Strip */}
      <div className="shrink-0 bg-[#13151A] border-b border-[#21252D] px-3 sm:px-4 py-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-blue-950/70 border border-blue-800/60 flex items-center justify-center text-blue-400 shrink-0 shadow-xs">
            {activeSubTab === 'tasks' ? <CheckSquare className="w-5 h-5 text-blue-400" /> : <Bell className="w-5 h-5 text-amber-400 animate-pulse" />}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h2 className="text-sm font-bold text-neutral-100 truncate">
                {activeSubTab === 'tasks' ? 'Daftar Tugas & Checklist' : 'Pengatur Alarm & Jadwal Bel'}
              </h2>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono border shrink-0 ${
                activeSubTab === 'tasks'
                  ? 'bg-blue-950/80 text-blue-300 border-blue-800/60'
                  : 'bg-amber-950/80 text-amber-300 border-amber-800/60'
              }`}>
                {activeSubTab === 'tasks' ? `${taskStats.pending} Belum Selesai` : `${enabledAlarmsCount} Alarm Aktif`}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 line-clamp-2 sm:line-clamp-none">
              {activeSubTab === 'tasks'
                ? 'Checklist pekerjaan operasional, pengingat tenggat waktu, dan integrasi presensi.'
                : 'Alarm bel pelajaran, jam istirahat, dan pengingat waktu otomatis yang dapat dicustomisasi.'}
            </p>
          </div>
        </div>

        {/* Real-time Clock Widget & Subtab Toggle */}
        <div className="flex items-center gap-2.5 w-full sm:w-auto sm:ml-auto">
          {/* Isolated 1Hz Digital Clock Display */}
          <LiveClock />

          {/* Subtab Segmented Switcher */}
          <Tabs value={activeSubTab} onValueChange={(v) => setActiveSubTab(v as 'tasks' | 'alarms')} className="w-full sm:w-auto">
            <TabsList className="bg-muted/70 p-1 rounded-xl border border-border/80 h-auto grid grid-cols-2 w-full sm:inline-flex sm:w-auto shadow-xs">
              <TabsTrigger
                value="tasks"
                className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 data-[state=active]:bg-card data-[state=active]:text-card-foreground data-[state=active]:border data-[state=active]:border-border data-[state=active]:shadow-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>Tugas ({tasks.length})</span>
              </TabsTrigger>
              <TabsTrigger
                value="alarms"
                className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 data-[state=active]:bg-card data-[state=active]:text-card-foreground data-[state=active]:border data-[state=active]:border-amber-500/60 data-[state=active]:shadow-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Alarm Bel ({alarms.length})</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* Main Content Area */}
      <div className={`flex-1 p-3 sm:p-4 md:p-6 space-y-4 ${isSidebarCompact ? 'pb-6' : 'pb-24 md:pb-12'}`}>
        {/* ======================================================== */}
        {/* SUBTAB 1: TASKS & CHECKLIST                              */}
        {/* ======================================================== */}
        {activeSubTab === 'tasks' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            {/* Progress & Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              <div className="p-3 bg-[#13151A] border border-[#21252D] rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-[10px] uppercase font-semibold text-zinc-500">Total Tugas</div>
                  <div className="text-lg font-bold text-neutral-100 font-mono">{taskStats.total}</div>
                </div>
                <div className="w-8 h-8 rounded-lg bg-blue-950/60 border border-blue-900/50 flex items-center justify-center text-blue-400">
                  <CheckSquare className="w-4 h-4" />
                </div>
              </div>

              <div className="p-3 bg-[#13151A] border border-[#21252D] rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-[10px] uppercase font-semibold text-zinc-500">Belum Selesai</div>
                  <div className="text-lg font-bold text-amber-400 font-mono">{taskStats.pending}</div>
                </div>
                <div className="w-8 h-8 rounded-lg bg-amber-950/60 border border-amber-900/50 flex items-center justify-center text-amber-400">
                  <Clock className="w-4 h-4" />
                </div>
              </div>

              <div className="p-3 bg-[#13151A] border border-[#21252D] rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-[10px] uppercase font-semibold text-zinc-500">Selesai</div>
                  <div className="text-lg font-bold text-emerald-400 font-mono">{taskStats.completed}</div>
                </div>
                <div className="w-8 h-8 rounded-lg bg-emerald-950/60 border border-emerald-900/50 flex items-center justify-center text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>

              <div className="p-3 bg-[#13151A] border border-[#21252D] rounded-xl flex flex-col justify-between">
                <div className="flex items-center justify-between text-[10px] uppercase font-semibold text-zinc-500">
                  <span>Progres</span>
                  <span className="text-emerald-400 font-mono">{taskStats.percent}%</span>
                </div>
                <div className="w-full bg-[#181B22] rounded-full h-2 overflow-hidden mt-2 border border-[#272B35]">
                  <div 
                    className="bg-gradient-to-r from-blue-500 to-emerald-400 h-full rounded-full transition-all duration-300"
                    style={{ width: `${taskStats.percent}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Quick Add Bar & Toolbar */}
            <div className="p-3 bg-[#13151A] border border-[#21252D] rounded-xl space-y-3">
              <form onSubmit={handleSaveTaskForm} className="grid grid-cols-2 sm:flex sm:flex-nowrap items-center gap-2">
                <div className="relative col-span-2 sm:flex-1 sm:min-w-[180px]">
                  <Input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Ketik nama tugas baru..."
                    className="w-full min-h-[42px] sm:min-h-0 bg-[#181B22] border-[#272B35] rounded-lg px-3 py-2 h-auto text-sm sm:text-xs text-neutral-100 placeholder:text-zinc-500 focus-visible:border-blue-500 font-medium"
                    id="input-quick-add-task"
                  />
                </div>

                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as TaskCategory)}
                  className="col-span-1 sm:w-auto min-w-0 min-h-[40px] sm:min-h-0 bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-2 text-xs text-zinc-300 focus:outline-none cursor-pointer"
                  title="Kategori Tugas"
                >
                  <option value="rutin">📌 Rutin / Harian</option>
                  <option value="akademik">🎓 Akademik / Pembelajaran</option>
                  <option value="administrasi">📁 Administrasi</option>
                  <option value="umum">📝 Umum / Catatan</option>
                </select>

                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                  className="col-span-1 sm:w-auto min-w-0 min-h-[40px] sm:min-h-0 bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-2 text-xs text-zinc-300 focus:outline-none cursor-pointer"
                  title="Prioritas"
                >
                  <option value="high">🔴 Prioritas Tinggi</option>
                  <option value="medium">🟡 Sedang</option>
                  <option value="low">🟢 Rendah</option>
                </select>

                <input
                  type="time"
                  value={newDueTime}
                  onChange={(e) => setNewDueTime(e.target.value)}
                  className="col-span-1 sm:w-auto min-w-0 min-h-[40px] sm:min-h-0 bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-2 text-xs text-zinc-300 focus:outline-none font-mono"
                  title="Jam Pengingat"
                />

                <button
                  type="submit"
                  className="col-span-1 sm:w-auto min-h-[40px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs flex items-center justify-center gap-1.5 transition-colors shrink-0 shadow-xs cursor-pointer active:scale-95"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Tambah Tugas</span>
                </button>
              </form>

              {/* Filter Row */}
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 pt-2 border-t border-[#1C2028]">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <div className="relative w-full sm:w-48">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                    <input
                      type="text"
                      value={taskSearch}
                      onChange={(e) => setTaskSearch(e.target.value)}
                      placeholder="Cari tugas..."
                      className="w-full min-h-[40px] sm:min-h-0 bg-[#181B22] border border-[#272B35] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-zinc-300 placeholder-zinc-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  {/* Status Pills */}
                  <div className="flex items-center gap-1 bg-[#181B22] p-0.5 rounded-lg border border-[#272B35] text-[11px] overflow-x-auto no-scrollbar snap-x max-w-full">
                    <button
                      type="button"
                      onClick={() => setTaskStatusFilter('all')}
                      className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                        taskStatusFilter === 'all' ? 'bg-[#252934] text-neutral-100 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Semua ({tasks.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTaskStatusFilter('pending')}
                      className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                        taskStatusFilter === 'pending' ? 'bg-[#252934] text-amber-300 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Belum ({taskStats.pending})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTaskStatusFilter('completed')}
                      className={`min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                        taskStatusFilter === 'completed' ? 'bg-[#252934] text-emerald-300 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Selesai ({taskStats.completed})
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                    <select
                      value={taskCategoryFilter}
                      onChange={(e) => setTaskCategoryFilter(e.target.value as 'all' | TaskCategory)}
                      className="min-w-0 min-h-[38px] sm:min-h-0 bg-[#181B22] border border-[#272B35] rounded-lg px-2 py-1.5 sm:py-1 text-[11px] text-zinc-300 focus:outline-none cursor-pointer"
                      aria-label="Filter kategori tugas"
                    >
                      <option value="all">Semua Kategori</option>
                      <option value="rutin">📌 Rutin / Harian</option>
                      <option value="akademik">🎓 Akademik</option>
                      <option value="administrasi">📁 Administrasi</option>
                      <option value="umum">📝 Umum</option>
                    </select>

                    <select
                      value={taskPriorityFilter}
                      onChange={(e) => setTaskPriorityFilter(e.target.value as 'all' | TaskPriority)}
                      className="min-w-0 min-h-[38px] sm:min-h-0 bg-[#181B22] border border-[#272B35] rounded-lg px-2 py-1.5 sm:py-1 text-[11px] text-zinc-300 focus:outline-none cursor-pointer"
                      aria-label="Filter prioritas tugas"
                    >
                      <option value="all">Semua Prioritas</option>
                      <option value="high">🔴 Tinggi</option>
                      <option value="medium">🟡 Sedang</option>
                      <option value="low">🟢 Rendah</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setNewTitle('');
                      setNewReminderMinutesBefore(0);
                      setEditingTask(null);
                      setShowTaskFormModal(true);
                    }}
                    className="min-h-[38px] sm:min-h-0 px-2.5 py-1.5 sm:px-1 sm:py-0 rounded-lg text-blue-400 hover:text-blue-300 hover:bg-blue-500/10 sm:hover:bg-transparent flex items-center gap-1 font-medium cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Opsi Lengkap</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Task Checklist Items */}
            <div className={isSidebarCompact ? "space-y-2" : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 items-start"}>
              {filteredTasks.length > 0 ? (
                filteredTasks.map((task) => {
                  const isOverdue = !task.isCompleted && Boolean(task.dueDate && task.dueDate < todayStr);
                  const isToday = task.dueDate === todayStr;

                  return (
                    <div
                      key={task.id}
                      className={`p-3 rounded-xl border transition-all duration-200 flex items-start justify-between gap-3 ${
                        task.isCompleted
                          ? 'bg-[#121419]/60 border-[#1F232B] opacity-75'
                          : 'bg-[#14161D] border-[#242834] hover:border-zinc-500 shadow-sm'
                      }`}
                    >
                      {/* Checkbox & Details */}
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handleToggleTask(task.id)}
                          className="-m-1.5 p-1.5 mt-0 text-zinc-400 hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
                          title={task.isCompleted ? 'Tandai belum selesai' : 'Tandai selesai'}
                        >
                          {task.isCompleted ? (
                            <CheckSquare className="w-5 h-5 text-emerald-400 animate-in zoom-in-75 duration-150" />
                          ) : (
                            <Square className="w-5 h-5 hover:text-blue-400" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`text-xs font-semibold ${task.isCompleted ? 'line-through text-zinc-500' : 'text-neutral-100'}`}>
                              {task.title}
                            </span>

                            {/* Priority Badge */}
                            {task.priority === 'high' && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-950/80 text-rose-300 border border-rose-800/60 font-mono">
                                URGENT
                              </span>
                            )}

                            {/* Category Badge */}
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-medium bg-[#1A1D25] text-zinc-400 border border-[#272B35]">
                              {task.category === 'rutin' ? '📌 Rutin' : task.category === 'akademik' ? '🎓 Akademik' : task.category === 'administrasi' ? '📁 Admin' : '📝 Umum'}
                            </span>
                          </div>

                          {task.description && (
                            <p className="text-[11px] text-zinc-400 leading-relaxed">
                              {task.description}
                            </p>
                          )}

                          {/* Reminder / Due Date info */}
                          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px]">
                            {task.dueTime && (
                              <span className={`flex items-center gap-1 font-mono ${
                                isOverdue
                                  ? 'text-rose-400 font-bold'
                                  : isToday
                                  ? 'text-amber-300'
                                  : 'text-zinc-400'
                              }`}>
                                <Clock className="w-3 h-3" />
                                <span>{task.dueTime} WIB</span>
                                {task.dueDate && <span>({task.dueDate})</span>}
                              </span>
                            )}

                            {task.hasReminder && !task.isCompleted && (
                              <span className="flex items-center gap-1 text-blue-400">
                                <Bell className="w-3 h-3" />
                                <span>Pengingat Aktif</span>
                              </span>
                            )}

                            {task.isCompleted && task.completedAt && (
                              <span className="text-emerald-500 font-mono">
                                ✓ Selesai {new Date(task.completedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenEditTask(task)}
                          className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-blue-300 hover:bg-[#1E222B] transition-colors cursor-pointer"
                          title="Edit Tugas"
                          aria-label="Edit Tugas"
                        >
                          <Edit3 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteTask(task.id)}
                          className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-[#1E222B] transition-colors cursor-pointer"
                          title="Hapus Tugas"
                          aria-label="Hapus Tugas"
                        >
                          <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-12 text-center bg-[#13151A] border border-[#21252D] rounded-xl text-zinc-500 space-y-2">
                  <CheckSquare className="w-8 h-8 mx-auto opacity-30 text-blue-400" />
                  <p className="text-xs font-medium text-zinc-400">Tidak ada tugas yang sesuai filter.</p>
                  <button
                    onClick={() => {
                      setTaskSearch('');
                      setTaskStatusFilter('all');
                      setTaskCategoryFilter('all');
                      setTaskPriorityFilter('all');
                    }}
                    className="text-xs text-blue-400 hover:underline cursor-pointer"
                  >
                    Reset Filter Pencarian
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* SUBTAB 2: CUSTOM ALARMS & SCHEDULE BELLS                 */}
        {/* ======================================================== */}
        {activeSubTab === 'alarms' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            {/* Quick Action Strip for Alarms */}
            <div className="p-3 bg-[#13151A] border border-[#21252D] rounded-xl flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={handleOpenAddAlarm}
                  className="w-full sm:w-auto min-h-[40px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs active:scale-95"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Tambah Alarm Baru</span>
                </button>

                <button
                  type="button"
                  onClick={handleSyncWithSchedules}
                  className="flex-1 sm:flex-none min-h-[38px] sm:min-h-0 px-3 py-2 rounded-lg bg-[#181B22] hover:bg-[#20242D] border border-[#272B35] text-zinc-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  title="Otomatis buat alarm dari slot waktu jadwal aktif"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Sinkronkan Jadwal</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleTestSound('school_bell')}
                  className="flex-1 sm:flex-none min-h-[38px] sm:min-h-0 px-3 py-2 rounded-lg bg-[#181B22] hover:bg-[#20242D] border border-[#272B35] text-zinc-300 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  title="Putar bunyi bel pengingat klasik"
                >
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Uji Bel Pengingat</span>
                </button>

                {onOpenScheduleView && (
                  <button
                    type="button"
                    onClick={onOpenScheduleView}
                    className="flex-1 sm:flex-none min-h-[38px] sm:min-h-0 px-3 py-2 rounded-lg bg-[#181B22] hover:bg-[#20242D] border border-[#272B35] text-zinc-300 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    title="Buka tampilan penuh Dashboard Jadwal"
                  >
                    <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    <span>Buka Jadwal</span>
                  </button>
                )}

                {notifPermission === 'default' && (
                  <button
                    type="button"
                    onClick={handleRequestNotifications}
                    className="w-full sm:w-auto min-h-[38px] sm:min-h-0 px-3 py-2 rounded-lg bg-blue-950/60 hover:bg-blue-900/60 border border-blue-800/60 text-blue-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    title="Izinkan notifikasi desktop saat alarm berbunyi"
                  >
                    <Bell className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    <span>Aktifkan Notif Desktop</span>
                  </button>
                )}
              </div>

              {/* Search & Category Filter */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:flex-none">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                  <input
                    type="text"
                    value={alarmSearch}
                    onChange={(e) => setAlarmSearch(e.target.value)}
                    placeholder="Cari alarm..."
                    className="w-full sm:w-44 min-h-[40px] sm:min-h-0 bg-[#181B22] border border-[#272B35] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-zinc-300 placeholder-zinc-500 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <select
                  value={alarmCategoryFilter}
                  onChange={(e) => setAlarmCategoryFilter(e.target.value as 'all' | AlarmCategory)}
                  className="w-full sm:w-auto min-h-[40px] sm:min-h-0 bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-1.5 text-xs text-zinc-300 focus:outline-none cursor-pointer"
                >
                  <option value="all">🔔 Semua Jenis Alarm ({alarms.length})</option>
                  <option value="masuk_kelas">📌 Mulai Sesi</option>
                  <option value="istirahat">☕ Waktu Istirahat</option>
                  <option value="ganti_jam">⚡ Transisi Sesi</option>
                  <option value="pulang">🚪 Selesai Sesi</option>
                </select>
              </div>
            </div>

            {/* Alarm Cards Grid */}
            <div className={isSidebarCompact ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"}>
              {filteredAlarms.length > 0 ? (
                filteredAlarms.map((alarm) => {
                  return (
                    <div
                      key={alarm.id}
                      className={`p-4 rounded-xl border transition-all duration-200 space-y-3 ${
                        alarm.isEnabled
                          ? 'bg-[#14161D] border-[#292E3D] hover:border-amber-500/50 shadow-sm'
                          : 'bg-[#111317]/60 border-[#1E222A] opacity-60'
                      }`}
                    >
                      {/* Top Row: Time, Category & Toggle Switch */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`text-2xl font-bold font-mono tracking-wider ${alarm.isEnabled ? 'text-amber-300' : 'text-zinc-500'}`}>
                            {alarm.time}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500">WIB</span>
                        </div>

                        {/* Toggle On/Off Switch */}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleAlarm(alarm.id)}
                            className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                              alarm.isEnabled ? 'bg-amber-500' : 'bg-zinc-700'
                            }`}
                            title={alarm.isEnabled ? 'Klik untuk matikan alarm' : 'Klik untuk nyalakan alarm'}
                          >
                            <span
                              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                                alarm.isEnabled ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      {/* Title & Notes */}
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h4 className="text-sm font-semibold text-neutral-100">
                            {alarm.title}
                          </h4>
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-medium bg-[#1A1D25] text-amber-300 border border-amber-800/40">
                            {alarm.category === 'masuk_kelas' ? 'Masuk' : alarm.category === 'istirahat' ? 'Istirahat' : alarm.category === 'pulang' ? 'Pulang' : 'Waktu'}
                          </span>
                        </div>
                        {alarm.notes && (
                          <p className="text-[11px] text-zinc-400 mt-1 line-clamp-2">
                            {alarm.notes}
                          </p>
                        )}
                      </div>

                      {/* Days Active & Sound Type */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1D212A] text-xs">
                        {/* Day Pills */}
                        <div className="flex items-center gap-1">
                          {DAY_NAMES.map((dName, dayIdx) => {
                            const isDayActive = alarm.days.includes(dayIdx);
                            return (
                              <span
                                key={dayIdx}
                                className={`w-5 h-5 rounded flex items-center justify-center font-mono text-[9px] font-semibold ${
                                  isDayActive
                                    ? alarm.isEnabled
                                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                      : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                                    : 'text-zinc-600'
                                }`}
                                title={`Hari ${dName}`}
                              >
                                {dName[0]}
                              </span>
                            );
                          })}
                        </div>

                        {/* Sound badge & actions */}
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleTestSound(alarm.soundType)}
                            className="min-h-[34px] sm:min-h-0 px-2.5 sm:px-2 py-1 sm:py-0.5 rounded bg-[#181B22] hover:bg-[#222631] text-[11px] sm:text-[10px] text-zinc-300 border border-[#272B35] flex items-center gap-1 transition-colors cursor-pointer"
                            title="Uji bunyi suara alarm ini"
                          >
                            <Volume2 className="w-3.5 h-3.5 sm:w-3 sm:h-3 text-emerald-400" />
                            <span>{alarm.soundType === 'school_bell' ? 'Bel' : alarm.soundType === 'chime' ? 'Chime' : alarm.soundType === 'digital' ? 'Beep' : 'Lembut'}</span>
                          </button>

                          {onTriggerAlarmTest && (
                            <button
                              type="button"
                              onClick={() => onTriggerAlarmTest(alarm)}
                              className="min-h-[34px] min-w-[34px] sm:min-h-0 sm:min-w-0 p-1.5 sm:p-1 flex items-center justify-center rounded text-zinc-400 hover:text-amber-300 hover:bg-[#1C2028] transition-colors cursor-pointer"
                              title="Simulasikan pop-up alarm"
                              aria-label="Simulasikan pop-up alarm"
                            >
                              <Bell className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleOpenEditAlarm(alarm)}
                            className="min-h-[34px] min-w-[34px] sm:min-h-0 sm:min-w-0 p-1.5 sm:p-1 flex items-center justify-center rounded text-zinc-400 hover:text-blue-300 hover:bg-[#1C2028] transition-colors cursor-pointer"
                            title="Edit Alarm"
                            aria-label="Edit Alarm"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteAlarm(alarm.id)}
                            className="min-h-[34px] min-w-[34px] sm:min-h-0 sm:min-w-0 p-1.5 sm:p-1 flex items-center justify-center rounded text-zinc-400 hover:text-rose-400 hover:bg-[#1C2028] transition-colors cursor-pointer"
                            title="Hapus Alarm"
                            aria-label="Hapus Alarm"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="col-span-full py-12 text-center bg-[#13151A] border border-[#21252D] rounded-xl text-zinc-500 space-y-2">
                  <Bell className="w-8 h-8 mx-auto opacity-30 text-amber-400" />
                  <p className="text-xs font-medium text-zinc-400">Belum ada alarm pada filter ini.</p>
                  <button
                    onClick={handleOpenAddAlarm}
                    className="text-xs text-amber-400 hover:underline cursor-pointer"
                  >
                    + Buat Alarm Baru Sekarang
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ======================================================== */}
      {/* MODAL 1: ADD / EDIT TASK MODAL                           */}
      {/* ======================================================== */}
      <Dialog open={showTaskFormModal} onOpenChange={setShowTaskFormModal}>
        <DialogContent
          className="w-[calc(100vw-1.5rem)] max-w-md max-h-[90dvh] overflow-y-auto bg-[#14161D] border-[#272B35] rounded-xl shadow-2xl p-4 sm:p-5 space-y-4 text-neutral-100"
        >
          <DialogHeader className="border-b border-[#21252D] pb-3">
            <DialogTitle id="task-modal-title" className="text-sm font-bold text-neutral-100 flex items-center gap-2">
              <CheckSquare className="w-4 h-4 text-blue-400" />
              <span>{editingTask ? 'Edit Tugas & Pengingat' : 'Tambah Tugas Baru'}</span>
            </DialogTitle>
          </DialogHeader>

            <form onSubmit={handleSaveTaskForm} className="space-y-3 text-xs">
              <div>
                <label className="block text-zinc-400 font-medium mb-1">Nama / Judul Tugas *</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Contoh: Cetak rekap presensi kelas 12 MIPA 1..."
                  className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-3 py-2 text-neutral-100 focus:outline-none focus:border-blue-500"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 font-medium mb-1">Kategori</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as TaskCategory)}
                    className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none"
                  >
                    <option value="rutin">📌 Rutin / Harian</option>
                    <option value="akademik">🎓 Akademik / Pembelajaran</option>
                    <option value="administrasi">📁 Administrasi</option>
                    <option value="umum">📝 Umum / Catatan</option>
                  </select>
                </div>

                <div>
                  <label className="block text-zinc-400 font-medium mb-1">Prioritas</label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                    className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none"
                  >
                    <option value="high">🔴 Tinggi (Mendesak)</option>
                    <option value="medium">🟡 Sedang</option>
                    <option value="low">🟢 Rendah</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 font-medium mb-1">Tanggal Tenggat</label>
                  <input
                    type="date"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block text-zinc-400 font-medium mb-1">Jam Pengingat</label>
                  <input
                    type="time"
                    value={newDueTime}
                    onChange={(e) => setNewDueTime(e.target.value)}
                    className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="chk-has-reminder"
                    checked={newHasReminder}
                    onChange={(e) => setNewHasReminder(e.target.checked)}
                    className="rounded border-[#272B35] text-blue-600 focus:ring-0 cursor-pointer"
                  />
                  <label htmlFor="chk-has-reminder" className="text-zinc-300 cursor-pointer select-none">
                    Aktifkan bunyi chime & pengingat pop-up saat waktu tiba
                  </label>
                </div>

                {newHasReminder && (
                  <div className="flex items-center justify-between gap-2 pl-6">
                    <label className="text-zinc-400 text-[11px]">Ingatkan lebih awal:</label>
                    <select
                      value={newReminderMinutesBefore}
                      onChange={(e) => setNewReminderMinutesBefore(Number(e.target.value))}
                      className="bg-[#181B22] border border-[#272B35] rounded-lg px-2 py-1 text-[11px] text-zinc-200 focus:outline-none cursor-pointer"
                    >
                      <option value={0}>Tepat waktu</option>
                      <option value={5}>5 menit sebelumnya</option>
                      <option value={10}>10 menit sebelumnya</option>
                      <option value={15}>15 menit sebelumnya</option>
                      <option value={30}>30 menit sebelumnya</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#21252D]">
                <button
                  type="button"
                  onClick={() => setShowTaskFormModal(false)}
                  className="px-3 py-1.5 rounded-lg border border-[#2A2E39] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium transition-colors cursor-pointer"
                >
                  {editingTask ? 'Simpan Perubahan' : 'Buat Tugas'}
                </button>
              </div>
            </form>
        </DialogContent>
      </Dialog>

      {/* ======================================================== */}
      {/* MODAL 2: ADD / EDIT ALARM MODAL                          */}
      {/* ======================================================== */}
      <Dialog open={showAlarmFormModal} onOpenChange={setShowAlarmFormModal}>
        <DialogContent
          className="w-[calc(100vw-1.5rem)] max-w-md max-h-[90dvh] overflow-y-auto bg-[#14161D] border-[#272B35] rounded-xl shadow-2xl p-4 sm:p-5 space-y-4 text-neutral-100"
        >
          <DialogHeader className="border-b border-[#21252D] pb-3">
            <DialogTitle id="alarm-form-modal-title" className="text-sm font-bold text-neutral-100 flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-400" />
              <span>{editingAlarm ? 'Edit Alarm Pengingat' : 'Buat Alarm Pengingat Baru'}</span>
            </DialogTitle>
          </DialogHeader>

            <form onSubmit={handleSaveAlarmForm} className="space-y-3 text-xs">
              <div>
                <label className="block text-zinc-400 font-medium mb-1">Judul / Label Alarm *</label>
                <input
                  type="text"
                  value={alarmFormTitle}
                  onChange={(e) => setAlarmFormTitle(e.target.value)}
                  placeholder="Contoh: Pengingat Mulai Sesi 1, Istirahat Siang..."
                  className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-3 py-2 text-neutral-100 focus:outline-none focus:border-amber-500"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 font-medium mb-1">Waktu Alarm (HH:mm) *</label>
                  <input
                    type="time"
                    value={alarmFormTime}
                    onChange={(e) => setAlarmFormTime(e.target.value)}
                    className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-3 py-2 text-amber-300 font-mono font-bold focus:outline-none focus:border-amber-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-zinc-400 font-medium mb-1">Kategori</label>
                  <select
                    value={alarmFormCategory}
                    onChange={(e) => setAlarmFormCategory(e.target.value as AlarmCategory)}
                    className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none cursor-pointer"
                  >
                    <option value="masuk_kelas">📌 Mulai Sesi</option>
                    <option value="istirahat">☕ Waktu Istirahat</option>
                    <option value="ganti_jam">⚡ Transisi Sesi</option>
                    <option value="pulang">🚪 Selesai Sesi</option>
                    <option value="custom">🔔 Alarm Kustom</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-zinc-400 font-medium">Jenis Bunyi Suara</label>
                  <button
                    type="button"
                    onClick={() => handleTestSound(alarmFormSound)}
                    className="text-amber-400 hover:underline flex items-center gap-1 text-[11px] cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3" />
                    <span>Dengarkan Suara</span>
                  </button>
                </div>
                <select
                  value={alarmFormSound}
                  onChange={(e) => setAlarmFormSound(e.target.value as AlarmSoundType)}
                  className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none cursor-pointer"
                >
                  <option value="school_bell">🔔 Bel Klasik (4-Nada Westminster)</option>
                  <option value="chime">🎵 Melodi Chime Riang</option>
                  <option value="digital">⏱️ Digital Alarm Beep (Elektronik)</option>
                  <option value="gentle">🌿 Suara Chime Lembut (Akustik)</option>
                </select>
              </div>

              {/* Day Selector */}
              <div>
                <label className="block text-zinc-400 font-medium mb-1.5">Hari Berulang</label>
                <div className="flex items-center justify-between gap-1">
                  {DAY_NAMES.map((dName, dayIdx) => {
                    const isSelected = alarmFormDays.includes(dayIdx);
                    return (
                      <button
                        key={dayIdx}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            if (alarmFormDays.length > 1) {
                              setAlarmFormDays(alarmFormDays.filter((d) => d !== dayIdx));
                            }
                          } else {
                            setAlarmFormDays([...alarmFormDays, dayIdx].sort());
                          }
                        }}
                        className={`flex-1 min-h-[38px] sm:min-h-0 py-1.5 rounded text-xs font-mono font-bold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                            : 'bg-[#181B22] text-zinc-500 border border-[#272B35]'
                        }`}
                      >
                        {dName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-zinc-400 font-medium mb-1">Catatan Tambahan (Opsional)</label>
                <textarea
                  rows={2}
                  value={alarmFormNotes}
                  onChange={(e) => setAlarmFormNotes(e.target.value)}
                  placeholder="Contoh: Diikuti doa penutup dan absensi kehadiran..."
                  className="w-full bg-[#181B22] border border-[#272B35] rounded-lg px-3 py-1.5 text-zinc-300 focus:outline-none focus:border-amber-500 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#21252D]">
                <button
                  type="button"
                  onClick={() => setShowAlarmFormModal(false)}
                  className="px-3 py-1.5 rounded-lg border border-[#2A2E39] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium transition-colors cursor-pointer shadow-sm"
                >
                  {editingAlarm ? 'Simpan Alarm' : 'Pasang Alarm'}
                </button>
              </div>
            </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export const TaskAlarmDashboard = React.memo(TaskAlarmDashboardComponent);
