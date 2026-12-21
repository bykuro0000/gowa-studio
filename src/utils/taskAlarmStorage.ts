import { TaskItem, CustomAlarm, ScheduleItem } from '../types';
import { getLocalDateString, safeJsonParse } from './security';
import { getApiBaseUrl } from './apiConfig';
import { shouldProbeNotesBackend } from './storage';

const TASKS_STORAGE_KEY = 'catatan_cepat_tasks_db_v1';
const ALARMS_STORAGE_KEY = 'catatan_cepat_alarms_db_v1';
let serverTasksSyncAvailable: boolean | null = null;

export const INITIAL_TASKS: TaskItem[] = [];

export const INITIAL_ALARMS: CustomAlarm[] = [
  {
    id: 'alarm-1',
    title: 'Pengingat Mulai Sesi Pagi',
    time: '07:00',
    days: [1, 2, 3, 4, 5], // Senin - Jumat
    isEnabled: true,
    category: 'masuk_kelas',
    soundType: 'school_bell',
    volume: 0.8,
    repeatWeekly: true,
    notes: 'Pengingat awal pembukaan sesi dan persiapan harian.',
  },
  {
    id: 'alarm-2',
    title: 'Pengingat Istirahat Pertama',
    time: '09:30',
    days: [1, 2, 3, 4, 5],
    isEnabled: true,
    category: 'istirahat',
    soundType: 'school_bell',
    volume: 0.8,
    repeatWeekly: true,
    notes: 'Waktu jeda istirahat sesi 1 (30 Menit).',
  },
  {
    id: 'alarm-3',
    title: 'Pengingat Mulai Sesi 2',
    time: '10:00',
    days: [1, 2, 3, 4, 5],
    isEnabled: true,
    category: 'masuk_kelas',
    soundType: 'school_bell',
    volume: 0.8,
    repeatWeekly: true,
    notes: 'Mulai sesi aktivitas atau pembelajaran kedua.',
  },
  {
    id: 'alarm-4',
    title: 'Istirahat Siang & Sholat Dzuhur',
    time: '12:00',
    days: [1, 2, 3, 4, 5],
    isEnabled: true,
    category: 'istirahat',
    soundType: 'gentle',
    volume: 0.7,
    repeatWeekly: true,
    notes: 'Waktu istirahat siang dan makan siang tim.',
  },
  {
    id: 'alarm-5',
    title: 'Pengingat Mulai Sesi Siang',
    time: '13:00',
    days: [1, 2, 3, 4, 5],
    isEnabled: true,
    category: 'masuk_kelas',
    soundType: 'school_bell',
    volume: 0.8,
    repeatWeekly: true,
    notes: 'Sesi aktivitas intensif siang hari.',
  },
  {
    id: 'alarm-6',
    title: 'Pengingat Akhir Sesi & Evaluasi',
    time: '15:30',
    days: [1, 2, 3, 4, 5],
    isEnabled: true,
    category: 'pulang',
    soundType: 'school_bell',
    volume: 0.8,
    repeatWeekly: true,
    notes: 'Penutupan sesi harian dan ringkasan catatan.',
  },
];

function isValidTaskItem(item: unknown): item is TaskItem {
  if (!item || typeof item !== 'object') return false;
  const t = item as Record<string, unknown>;
  return typeof t.id === 'string' && t.id.trim().length > 0 && typeof t.title === 'string';
}

function isValidAlarmItem(item: unknown): item is CustomAlarm {
  if (!item || typeof item !== 'object') return false;
  const a = item as Record<string, unknown>;
  return (
    typeof a.id === 'string' &&
    a.id.trim().length > 0 &&
    typeof a.title === 'string' &&
    typeof a.time === 'string'
  );
}

export function getStoredTasks(): TaskItem[] {
  try {
    const raw = localStorage.getItem(TASKS_STORAGE_KEY);
    if (raw === null) {
      saveStoredTasks(INITIAL_TASKS);
      return INITIAL_TASKS;
    }
    const parsed = safeJsonParse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidTaskItem) : INITIAL_TASKS;
  } catch {
    return INITIAL_TASKS;
  }
}

export function saveStoredTasks(tasks: TaskItem[]): boolean {
  try {
    const safeTasks = Array.isArray(tasks) ? tasks.filter(isValidTaskItem) : [];
    localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(safeTasks));
    return true;
  } catch {
    return false;
  }
}

export function getStoredAlarms(): CustomAlarm[] {
  try {
    const raw = localStorage.getItem(ALARMS_STORAGE_KEY);
    if (raw === null) {
      saveStoredAlarms(INITIAL_ALARMS);
      return INITIAL_ALARMS;
    }
    const parsed = safeJsonParse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidAlarmItem) : INITIAL_ALARMS;
  } catch {
    return INITIAL_ALARMS;
  }
}

export function saveStoredAlarms(alarms: CustomAlarm[]): boolean {
  try {
    const safeAlarms = Array.isArray(alarms) ? alarms.filter(isValidAlarmItem) : [];
    localStorage.setItem(ALARMS_STORAGE_KEY, JSON.stringify(safeAlarms));
    return true;
  } catch {
    return false;
  }
}

/**
 * Optional background sync of tasks & alarms to local Express server (/api/tasks/sync).
 */
export async function syncTasksWithServer(
  tasks: TaskItem[],
  alarms?: CustomAlarm[]
): Promise<{ success: boolean; skipped?: boolean; timestamp?: number }> {
  if (!shouldProbeNotesBackend() || serverTasksSyncAvailable === false) {
    return { success: false, skipped: true };
  }
  try {
    const apiBase = getApiBaseUrl();
    const res = await fetch(`${apiBase}/api/tasks/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tasks, alarms }),
      signal: AbortSignal.timeout(8000),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || res.status === 404 || res.status === 405) {
      serverTasksSyncAvailable = false;
      return { success: false, skipped: true };
    }
    if (res.ok && ct.includes('application/json')) {
      serverTasksSyncAvailable = true;
      const data = await res.json();
      return { success: true, timestamp: data.timestamp };
    }
    return { success: false };
  } catch {
    return { success: false };
  }
}

export async function fetchServerTasks(): Promise<{
  exists: boolean;
  tasks?: TaskItem[];
  alarms?: CustomAlarm[];
} | null> {
  if (!shouldProbeNotesBackend() || serverTasksSyncAvailable === false) {
    return null;
  }
  try {
    const apiBase = getApiBaseUrl();
    const res = await fetch(`${apiBase}/api/tasks`, {
      signal: AbortSignal.timeout(8000),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || res.status === 404 || res.status === 405) {
      serverTasksSyncAvailable = false;
      return null;
    }
    if (res.ok && ct.includes('application/json')) {
      serverTasksSyncAvailable = true;
      return await res.json();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Generate alarms automatically from Schedule items / master slots
 */
export function generateAlarmsFromSchedules(schedules: ScheduleItem[], existingAlarms: CustomAlarm[]): CustomAlarm[] {
  const newAlarms: CustomAlarm[] = [...existingAlarms];
  const existingTimes = new Set(existingAlarms.map((a) => a.time));

  schedules.forEach((item) => {
    // Check startTime
    if (item.startTime && item.startTime.match(/^\d{1,2}:\d{2}$/)) {
      const cleanTime = item.startTime.length === 4 ? `0${item.startTime}` : item.startTime;
      if (!existingTimes.has(cleanTime)) {
        existingTimes.add(cleanTime);
        newAlarms.push({
          id: `alarm-gen-start-${cleanTime.replace(':', '')}-${Math.random().toString(36).substring(2, 5)}`,
          title: `Bel Masuk: Sesi ${item.timeSlot} (${item.targetClass || 'Kelas'})`,
          time: cleanTime,
          days: [1, 2, 3, 4, 5],
          isEnabled: true,
          category: 'ganti_jam',
          soundType: 'school_bell',
          volume: 0.8,
          repeatWeekly: true,
          notes: `Otomatis dari jadwal: ${item.teacherName || item.teacherCode} (${item.subjectName || item.subjectCode}) di ${item.locationCode}`,
        });
      }
    }

    // Check endTime
    if (item.endTime && item.endTime.match(/^\d{1,2}:\d{2}$/)) {
      const cleanEnd = item.endTime.length === 4 ? `0${item.endTime}` : item.endTime;
      if (!existingTimes.has(cleanEnd)) {
        existingTimes.add(cleanEnd);
        newAlarms.push({
          id: `alarm-gen-end-${cleanEnd.replace(':', '')}-${Math.random().toString(36).substring(2, 5)}`,
          title: `Bel Selesai: Sesi ${item.timeSlot} (${item.locationCode})`,
          time: cleanEnd,
          days: [1, 2, 3, 4, 5],
          isEnabled: true,
          category: 'istirahat',
          soundType: 'chime',
          volume: 0.8,
          repeatWeekly: true,
          notes: `Selesai sesi mengajar: ${item.teacherName || item.teacherCode}`,
        });
      }
    }
  });

  return newAlarms.sort((a, b) => a.time.localeCompare(b.time));
}
