import { ScheduleItem, ScheduleCodeDictionary } from '../types';
import { getApiBaseUrl } from './apiConfig';
import { safeJsonParse } from './security';
import { shouldProbeNotesBackend } from './storage';

let serverSchedulesSyncAvailable: boolean | null = null;

export const STORAGE_KEY_SCHEDULES = 'catatan_jadwal_items_v2';
export const STORAGE_KEY_LOCATIONS = 'catatan_jadwal_locations_v2';
export const STORAGE_KEY_TIMESLOTS = 'catatan_jadwal_timeslots_v2';
export const STORAGE_KEY_DICTIONARY = 'catatan_jadwal_dictionary_v2';

// Default list of generic sample location/room codes
export const DEFAULT_LOCATIONS: string[] = [
  'LOC-A01',
  'LOC-A02',
  'LOC-B01',
  'LOC-C01',
];

// Standard time slots covering 08:00 pagi to 21:00 malam (08:00 - 21:00)
export const DEFAULT_TIME_SLOTS: string[] = [
  '08:00 - 09:30',
  '09:30 - 11:00',
  '11:00 - 12:30',
  '13:00 - 14:30',
  '14:30 - 16:00',
  '16:00 - 17:30',
  '17:30 - 19:00',
  '18:00 - 19:30',
  '19:30 - 21:00'
];

export const DEFAULT_CLASSES: string[] = [
  'XII MIPA 1',
  'XII MIPA 2',
  'XII IPS 1',
  'XII IPS 2',
  'XI MIPA 1',
  'XI MIPA 2',
  'XI IPS 1',
  'X MIPA 1',
  'X MIPA 2',
  'SNBT Intensif',
  'Kedinasan A',
  'Kedinasan B'
];

export const DEFAULT_TEACHER_DETAILS: Record<string, { code: string; name: string; phone: string; email?: string; specialization: string; isActive: boolean }> = {};

export const DEFAULT_SUBJECT_DETAILS: Record<string, { code: string; name: string; category: string; color: string; isActive: boolean }> = {
  'MM': { code: 'MM', name: 'Matematika Terapan', category: 'MIPA', color: '#3B82F6', isActive: true },
  'ZD': { code: 'ZD', name: 'Zat & Biologi Hayati', category: 'MIPA', color: '#10B981', isActive: true },
  'EE': { code: 'EE', name: 'Ekonomi & English Bisnis', category: 'Bahasa & Bisnis', color: '#F59E0B', isActive: true },
  'PP': { code: 'PP', name: 'Pancasila & Kewarganegaraan', category: 'Humaniora', color: '#EC4899', isActive: true },
  'GG': { code: 'GG', name: 'Geografi & Lingkungan', category: 'Sosial', color: '#14B8A6', isActive: true },
  'II': { code: 'II', name: 'Informatika & Komputer TIK', category: 'Teknologi', color: '#6366F1', isActive: true },
  'OO': { code: 'OO', name: 'Otomasi Mesin & Industri', category: 'Kejuruan', color: '#8B5CF6', isActive: true },
  'FF': { code: 'FF', name: 'Fisika Terapan & Mekanika', category: 'MIPA', color: '#06B6D4', isActive: true },
  'KK': { code: 'KK', name: 'Kimia Dasar & Analitik', category: 'MIPA', color: '#EF4444', isActive: true },
  'SS': { code: 'SS', name: 'Sejarah & Sosiologi Budaya', category: 'Sosial', color: '#D97706', isActive: true },
  'EK': { code: 'EK', name: 'Ekonomi & Akuntansi Keuangan', category: 'Bisnis', color: '#84CC16', isActive: true },
  'AA': { code: 'AA', name: 'Pendidikan Agama & Karakter', category: 'Agama', color: '#059669', isActive: true }
};

// Code dictionary for teacher & subject codes
export const DEFAULT_DICTIONARY: ScheduleCodeDictionary = {
  teachers: {},
  subjects: {
    'MM': 'Matematika (MM)',
    'ZD': 'Zat & Biologi (ZD)',
    'EE': 'Ekonomi / English (EE)',
    'PP': 'Pancasila & PPKn (PP)',
    'GG': 'Geografi (GG)',
    'II': 'Informatika & TIK (II)',
    'OO': 'Otomasi / Kejuruan (OO)',
    'FF': 'Fisika Terapan (FF)',
    'KK': 'Kimia Dasar (KK)',
    'SS': 'Sejarah & Sosiologi (SS)',
    'EK': 'Ekonomi Akuntansi (EK)',
    'AA': 'Agama & Budi Pekerti (AA)'
  },
  teacherDetails: DEFAULT_TEACHER_DETAILS,
  subjectDetails: DEFAULT_SUBJECT_DETAILS
};

export const parseCode = (raw: string): { teacher: string; subject: string } => {
  if (!raw) return { teacher: '', subject: '' };
  const parts = raw.split(/[-–—/]/).map(s => s.trim());
  if (parts.length >= 2) {
    return { teacher: parts[0], subject: parts[1] };
  }
  return { teacher: raw.trim(), subject: '' };
};

export const getDefaultScheduleItems = (): ScheduleItem[] => [];

export const getSubjectColor = (subjectCode: string): { bg: string; text: string; border: string; badge: string } => {
  const code = (subjectCode || '').toUpperCase().trim();
  switch (code) {
    case 'MM':
      return { bg: 'bg-sky-500/10', text: 'text-sky-300', border: 'border-sky-500/20', badge: 'bg-sky-950/80 text-sky-200 border border-sky-800/40' };
    case 'ZD':
      return { bg: 'bg-slate-500/10', text: 'text-slate-300', border: 'border-slate-500/20', badge: 'bg-slate-900 text-slate-200 border border-slate-700/50' };
    case 'EE':
      return { bg: 'bg-amber-500/10', text: 'text-amber-300', border: 'border-amber-500/20', badge: 'bg-amber-950/80 text-amber-200 border border-amber-800/40' };
    case 'PP':
      return { bg: 'bg-indigo-500/10', text: 'text-indigo-300', border: 'border-indigo-500/20', badge: 'bg-indigo-950/80 text-indigo-200 border border-indigo-800/40' };
    case 'GG':
      return { bg: 'bg-emerald-500/10', text: 'text-emerald-300', border: 'border-emerald-500/20', badge: 'bg-emerald-950/80 text-emerald-200 border border-emerald-800/40' };
    case 'II':
      return { bg: 'bg-blue-500/10', text: 'text-blue-300', border: 'border-blue-500/20', badge: 'bg-blue-950/80 text-blue-200 border border-blue-800/40' };
    case 'OO':
      return { bg: 'bg-rose-500/10', text: 'text-rose-300', border: 'border-rose-500/20', badge: 'bg-rose-950/80 text-rose-200 border border-rose-800/40' };
    case 'FF':
      return { bg: 'bg-violet-500/10', text: 'text-violet-300', border: 'border-violet-500/20', badge: 'bg-violet-950/80 text-violet-200 border border-violet-800/40' };
    case 'KK':
      return { bg: 'bg-teal-500/10', text: 'text-teal-300', border: 'border-teal-500/20', badge: 'bg-teal-950/80 text-teal-200 border border-teal-800/40' };
    case 'SS':
      return { bg: 'bg-zinc-500/10', text: 'text-zinc-300', border: 'border-zinc-500/20', badge: 'bg-zinc-900 text-zinc-200 border border-zinc-700/50' };
    case 'EK':
      return { bg: 'bg-amber-600/10', text: 'text-amber-200', border: 'border-amber-600/20', badge: 'bg-amber-950/80 text-amber-200 border border-amber-800/40' };
    case 'AA':
      return { bg: 'bg-stone-500/10', text: 'text-stone-300', border: 'border-stone-500/20', badge: 'bg-stone-900 text-stone-200 border border-stone-700/50' };
    default:
      return { bg: 'bg-slate-500/10', text: 'text-slate-300', border: 'border-slate-500/20', badge: 'bg-slate-900 text-slate-200 border border-slate-700/50' };
  }
};

export const loadSchedulesFromStorage = (): ScheduleItem[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SCHEDULES);
    if (raw === null) return [];
    const parsed = safeJsonParse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load schedules from localStorage', e);
    return [];
  }
};

export const saveSchedulesToStorage = (items: ScheduleItem[]): void => {
  try {
    localStorage.setItem(STORAGE_KEY_SCHEDULES, JSON.stringify(items));
  } catch (e) {
    console.error('Failed to save schedules to localStorage', e);
  }
};

export const loadLocationsFromStorage = (): string[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LOCATIONS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_LOCATIONS, JSON.stringify(DEFAULT_LOCATIONS));
      return DEFAULT_LOCATIONS;
    }
    const parsed = safeJsonParse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_LOCATIONS;
  } catch {
    return DEFAULT_LOCATIONS;
  }
};

export const saveLocationsToStorage = (locations: string[]): void => {
  try {
    localStorage.setItem(STORAGE_KEY_LOCATIONS, JSON.stringify(locations));
  } catch (e) {
    console.error('Failed to save locations to storage', e);
  }
};

export const loadTimeSlotsFromStorage = (): string[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TIMESLOTS);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_TIMESLOTS, JSON.stringify(DEFAULT_TIME_SLOTS));
      return DEFAULT_TIME_SLOTS;
    }
    const parsed = safeJsonParse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_TIME_SLOTS;
  } catch {
    return DEFAULT_TIME_SLOTS;
  }
};

export const saveTimeSlotsToStorage = (slots: string[]): void => {
  try {
    localStorage.setItem(STORAGE_KEY_TIMESLOTS, JSON.stringify(slots));
  } catch (e) {
    console.error('Failed to save timeslots to storage', e);
  }
};

export const loadDictionaryFromStorage = (): ScheduleCodeDictionary => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DICTIONARY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_DICTIONARY, JSON.stringify(DEFAULT_DICTIONARY));
      return DEFAULT_DICTIONARY;
    }
    const parsedRaw = safeJsonParse(raw);
    if (!parsedRaw || typeof parsedRaw !== 'object') return DEFAULT_DICTIONARY;
    const parsed = parsedRaw as Partial<ScheduleCodeDictionary>;
    const teachers = parsed.teachers || DEFAULT_DICTIONARY.teachers;
    const subjects = parsed.subjects || DEFAULT_DICTIONARY.subjects;
    
    // Ensure teacherDetails exist
    const teacherDetails = parsed.teacherDetails || {};
    Object.keys(teachers).forEach(code => {
      if (!teacherDetails[code]) {
        const def = DEFAULT_TEACHER_DETAILS[code];
        teacherDetails[code] = def || {
          code,
          name: teachers[code].replace(/\s*\([A-Z0-9]+\)$/i, '').trim() || teachers[code],
          phone: '081234567890',
          specialization: 'Pengajar Umum',
          isActive: true
        };
      }
    });

    // Ensure subjectDetails exist
    const subjectDetails = parsed.subjectDetails || {};
    Object.keys(subjects).forEach(code => {
      if (!subjectDetails[code]) {
        const def = DEFAULT_SUBJECT_DETAILS[code];
        subjectDetails[code] = def || {
          code,
          name: subjects[code].replace(/\s*\([A-Z0-9]+\)$/i, '').trim() || subjects[code],
          category: 'Umum',
          color: '#3B82F6',
          isActive: true
        };
      }
    });

    return {
      teachers,
      subjects,
      teacherDetails,
      subjectDetails
    };
  } catch {
    return DEFAULT_DICTIONARY;
  }
};

export const saveDictionaryToStorage = (dict: ScheduleCodeDictionary): void => {
  try {
    localStorage.setItem(STORAGE_KEY_DICTIONARY, JSON.stringify(dict));
  } catch (e) {
    console.error('Failed to save dictionary to storage', e);
  }
};

export const formatScheduleWhatsApp = (
  dateLabel: string,
  items: ScheduleItem[],
  dict: ScheduleCodeDictionary
): string => {
  if (items.length === 0) {
    return `📅 *JADWAL BELAJAR* (${dateLabel})\n\nBelum ada jadwal pembelajaran yang terdaftar pada tanggal ini.`;
  }

  let text = `📅 *JADWAL PEMBELAJARAN*\n`;
  text += `🗓️ *Hari/Tanggal:* ${dateLabel}\n`;
  text += `──────────────\n\n`;

  // Group by location
  const byLocation: Record<string, ScheduleItem[]> = {};
  items.forEach(item => {
    if (!byLocation[item.locationCode]) byLocation[item.locationCode] = [];
    byLocation[item.locationCode].push(item);
  });

  const locations = Object.keys(byLocation).sort();
  locations.forEach(loc => {
    text += `📍 *Kelas/Ruang ${loc}:*\n`;
    byLocation[loc].forEach(sc => {
      const teacherFull = dict.teachers[sc.teacherCode] || sc.teacherCode;
      const subjectFull = dict.subjects[sc.subjectCode] || sc.subjectCode;
      text += `  ⏰ ${sc.timeSlot} ➔ *${sc.rawCode}*\n`;
      text += `     (${teacherFull} | ${subjectFull})\n`;
    });
    text += `\n`;
  });

  text += `──────────────\n`;
  text += `_Dibuat otomatis via Dashboard Jadwal Ekstensi Chrome_`;
  return text;
};

/**
 * Background auto-sync of schedule state to backend server (/api/schedules/sync).
 * Skipped automatically on static HTTPS hosting and Chrome Extension runtimes.
 */
export async function syncSchedulesWithServer(
  schedules: ScheduleItem[],
  locations?: string[],
  dictionary?: ScheduleCodeDictionary
): Promise<{ success: boolean; message?: string; timestamp?: number; skipped?: boolean }> {
  if (!shouldProbeNotesBackend()) {
    return { success: false, skipped: true };
  }
  if (serverSchedulesSyncAvailable === false) {
    return { success: false, message: 'Server jadwal tidak tersedia', skipped: true };
  }

  try {
    const apiBase = getApiBaseUrl();
    const res = await fetch(`${apiBase}/api/schedules/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schedules, locations, dictionary }),
      signal: AbortSignal.timeout(8000),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html') || res.status === 404 || res.status === 405) {
      serverSchedulesSyncAvailable = false;
      return { success: false, message: 'Server jadwal tidak tersedia pada mode hosting statis' };
    }
    if (res.ok && contentType.includes('application/json')) {
      serverSchedulesSyncAvailable = true;
      const data = await res.json();
      return { success: true, timestamp: data.timestamp };
    }
    return { success: false, message: 'Server mengembalikan status non-200' };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Server jadwal tidak tersedia' };
  }
}

/**
 * Fetch persisted schedule state from backend server (/api/schedules).
 */
export async function fetchServerSchedules(): Promise<{
  exists: boolean;
  schedules?: ScheduleItem[];
  locations?: string[];
  dictionary?: ScheduleCodeDictionary;
} | null> {
  if (!shouldProbeNotesBackend() || serverSchedulesSyncAvailable === false) {
    return null;
  }

  try {
    const apiBase = getApiBaseUrl();
    const res = await fetch(`${apiBase}/api/schedules`, {
      signal: AbortSignal.timeout(8000),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html') || res.status === 404 || res.status === 405) {
      serverSchedulesSyncAvailable = false;
      return null;
    }
    if (res.ok && contentType.includes('application/json')) {
      serverSchedulesSyncAvailable = true;
      return await res.json();
    }
    return null;
  } catch {
    return null;
  }
}

