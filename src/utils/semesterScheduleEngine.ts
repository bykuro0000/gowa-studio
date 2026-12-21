export interface PekanDayMeta {
  dayIndex: number;
  dayName: string;
  label: string;
  isoDate: string;
  slotCount: number;
}

export interface PekanMeta {
  number: number;
  id: string;
  startDate: string;
  endDate: string;
  days: PekanDayMeta[];
}

export interface TeacherMasterRecord {
  no: number;
  name: string;
  phone: string;
  code: string;
  level: string;
  note?: string;
  status: string;
  snbt?: string[];
}

export interface ClassScheduleRow {
  jenjang: string;
  students: number;
  density?: string;
  code: string;
  awalKbm?: string;
  note?: string;
  totalSessions: number;
  realisasi?: Record<string, [number, number]>; // [realizedCount, diffFromTarget]
  cells: Record<string, string>; // key: `${pekanNumber}_${dayIndex}_${slotIndex}` -> raw cell string
}

export interface BranchScheduleData {
  id: string;
  name: string;
  baseTimes: string[][]; // [dayIndex][slotIndex] -> "10:00"
  timeOverrides?: Record<string, string[]>; // `${pekanNumber}_${dayIndex}` -> ["10:00", ...]
  classes: ClassScheduleRow[];
}

export interface SemesterScheduleDataset {
  spreadsheetId: string;
  sheetTitle: string;
  generatedAt: string;
  pekans: PekanMeta[];
  teachers: Record<string, TeacherMasterRecord>;
  branches: BranchScheduleData[];
}

export {
  type AppThemeMode,
  THEME_CHANGE_EVENT,
  getStoredTheme,
  applyThemeToDocument,
  setStoredTheme,
} from './theme';

export interface JenjangMeta {
  code: string;
  label: string;
  shortLabel: string;
  group: 'SD' | 'SMP' | 'SMA' | 'PPLS';
  badgeClass: string;
  lightBadgeClass: string;
}

export const JENJANG_MAP: Record<string, JenjangMeta> = {
  V: { code: 'V', label: 'Kelas 4 SD', shortLabel: '4 SD', group: 'SD', badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30', lightBadgeClass: 'bg-sky-100 text-sky-800 border-sky-300' },
  H: { code: 'H', label: 'Kelas 5 SD', shortLabel: '5 SD', group: 'SD', badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30', lightBadgeClass: 'bg-cyan-100 text-cyan-800 border-cyan-300' },
  E: { code: 'E', label: 'Kelas 6 SD', shortLabel: '6 SD', group: 'SD', badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30', lightBadgeClass: 'bg-blue-100 text-blue-800 border-blue-300' },
  F: { code: 'F', label: 'Kelas 7 SMP', shortLabel: '7 SMP', group: 'SMP', badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', lightBadgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  G: { code: 'G', label: 'Kelas 8 SMP', shortLabel: '8 SMP', group: 'SMP', badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/30', lightBadgeClass: 'bg-teal-100 text-teal-800 border-teal-300' },
  P: { code: 'P', label: 'Kelas 9 SMP', shortLabel: '9 SMP', group: 'SMP', badgeClass: 'bg-green-500/15 text-green-300 border-green-500/30', lightBadgeClass: 'bg-green-100 text-green-800 border-green-300' },
  J: { code: 'J', label: 'Kelas 10 SMA Gabung', shortLabel: '10 SMA', group: 'SMA', badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30', lightBadgeClass: 'bg-violet-100 text-violet-800 border-violet-300' },
  C: { code: 'C', label: 'Kelas 10 SMA IPS', shortLabel: '10 IPS', group: 'SMA', badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30', lightBadgeClass: 'bg-purple-100 text-purple-800 border-purple-300' },
  L: { code: 'L', label: 'Kelas 11 SMA Gabung', shortLabel: '11 SMA', group: 'SMA', badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30', lightBadgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-300' },
  K: { code: 'K', label: 'Kelas 11 SMA IPS', shortLabel: '11 IPS', group: 'SMA', badgeClass: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30', lightBadgeClass: 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-300' },
  A: { code: 'A', label: 'Kelas 12 SMA IPA', shortLabel: '12 IPA', group: 'PPLS', badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30', lightBadgeClass: 'bg-amber-100 text-amber-900 border-amber-300' },
  S: { code: 'S', label: 'Kelas 12 SMA IPS', shortLabel: '12 IPS', group: 'PPLS', badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/30', lightBadgeClass: 'bg-orange-100 text-orange-900 border-orange-300' },
  Z: { code: 'Z', label: 'Kelas 12 Intensif Gabung', shortLabel: '12 Intensif', group: 'PPLS', badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-500/40', lightBadgeClass: 'bg-amber-100 text-amber-900 border-amber-400' },
  T: { code: 'T', label: 'Kelas 12 Intensif IPS', shortLabel: '12 Int. IPS', group: 'PPLS', badgeClass: 'bg-orange-500/20 text-orange-200 border-orange-500/40', lightBadgeClass: 'bg-orange-100 text-orange-900 border-orange-400' },
  O: { code: 'O', label: 'Alumni / Persiapan PTN', shortLabel: 'Alumni', group: 'PPLS', badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-500/40', lightBadgeClass: 'bg-rose-100 text-rose-900 border-rose-300' },
  Q: { code: 'Q', label: 'Alumni IPS', shortLabel: 'Alumni IPS', group: 'PPLS', badgeClass: 'bg-pink-500/20 text-pink-200 border-pink-500/40', lightBadgeClass: 'bg-pink-100 text-pink-900 border-pink-300' },
};

export interface SubjectMeta {
  code: string;
  name: string;
  shortName: string;
  category: 'MIPA' | 'Bahasa' | 'Sosial' | 'SNBT' | 'Khusus';
  bgClass: string;
  textClass: string;
  borderClass: string;
  lightBgClass: string;
  lightTextClass: string;
  lightBorderClass: string;
  dotColor: string;
}

export const SUBJECT_MASTER_MAP: Record<string, SubjectMeta> = {
  MM: { code: 'MM', name: 'Matematika', shortName: 'Matematika', category: 'MIPA', bgClass: 'bg-blue-500/15', textClass: 'text-blue-300', borderClass: 'border-blue-500/35', lightBgClass: 'bg-blue-50/95', lightTextClass: 'text-blue-800', lightBorderClass: 'border-blue-300', dotColor: '#60A5FA' },
  MQ: { code: 'MQ', name: 'Matematika Kuantitatif (PK/PM)', shortName: 'Mat. Kuantitatif', category: 'SNBT', bgClass: 'bg-sky-500/15', textClass: 'text-sky-300', borderClass: 'border-sky-500/35', lightBgClass: 'bg-sky-50/95', lightTextClass: 'text-sky-800', lightBorderClass: 'border-sky-300', dotColor: '#38BDF8' },
  MP: { code: 'MP', name: 'Matematika Tingkat Lanjut', shortName: 'Mat. Lanjut', category: 'MIPA', bgClass: 'bg-indigo-500/15', textClass: 'text-indigo-300', borderClass: 'border-indigo-500/35', lightBgClass: 'bg-indigo-50/95', lightTextClass: 'text-indigo-800', lightBorderClass: 'border-indigo-300', dotColor: '#818CF8' },
  EE: { code: 'EE', name: 'Bahasa Inggris & Literasi', shortName: 'B. Inggris', category: 'Bahasa', bgClass: 'bg-amber-500/15', textClass: 'text-amber-300', borderClass: 'border-amber-500/35', lightBgClass: 'bg-amber-50/95', lightTextClass: 'text-amber-900', lightBorderClass: 'border-amber-300', dotColor: '#FBBF24' },
  II: { code: 'II', name: 'Bahasa Indonesia & Literasi', shortName: 'B. Indonesia', category: 'Bahasa', bgClass: 'bg-violet-500/15', textClass: 'text-violet-300', borderClass: 'border-violet-500/35', lightBgClass: 'bg-violet-50/95', lightTextClass: 'text-violet-800', lightBorderClass: 'border-violet-300', dotColor: '#A78BFA' },
  PP: { code: 'PP', name: 'Pancasila / PBM-PPU / PU', shortName: 'Pancasila/PU', category: 'SNBT', bgClass: 'bg-fuchsia-500/15', textClass: 'text-fuchsia-300', borderClass: 'border-fuchsia-500/35', lightBgClass: 'bg-fuchsia-50/95', lightTextClass: 'text-fuchsia-800', lightBorderClass: 'border-fuchsia-300', dotColor: '#E879F9' },
  FF: { code: 'FF', name: 'Fisika', shortName: 'Fisika', category: 'MIPA', bgClass: 'bg-cyan-500/15', textClass: 'text-cyan-300', borderClass: 'border-cyan-500/35', lightBgClass: 'bg-cyan-50/95', lightTextClass: 'text-cyan-900', lightBorderClass: 'border-cyan-300', dotColor: '#22D3EE' },
  KK: { code: 'KK', name: 'Kimia', shortName: 'Kimia', category: 'MIPA', bgClass: 'bg-rose-500/15', textClass: 'text-rose-300', borderClass: 'border-rose-500/35', lightBgClass: 'bg-rose-50/95', lightTextClass: 'text-rose-800', lightBorderClass: 'border-rose-300', dotColor: '#FB7185' },
  BB: { code: 'BB', name: 'Biologi', shortName: 'Biologi', category: 'MIPA', bgClass: 'bg-emerald-500/15', textClass: 'text-emerald-300', borderClass: 'border-emerald-500/35', lightBgClass: 'bg-emerald-50/95', lightTextClass: 'text-emerald-800', lightBorderClass: 'border-emerald-300', dotColor: '#34D399' },
  ZC: { code: 'ZC', name: 'Sains / IPA Terpadu C', shortName: 'IPA Sains C', category: 'MIPA', bgClass: 'bg-teal-500/15', textClass: 'text-teal-300', borderClass: 'border-teal-500/35', lightBgClass: 'bg-teal-50/95', lightTextClass: 'text-teal-800', lightBorderClass: 'border-teal-300', dotColor: '#2DD4BF' },
  ZD: { code: 'ZD', name: 'IPAS / Sains Dasar SD', shortName: 'IPAS SD', category: 'MIPA', bgClass: 'bg-emerald-500/15', textClass: 'text-emerald-300', borderClass: 'border-emerald-500/35', lightBgClass: 'bg-emerald-50/95', lightTextClass: 'text-emerald-800', lightBorderClass: 'border-emerald-300', dotColor: '#10B981' },
  ZP: { code: 'ZP', name: 'IPA Terpadu SMP', shortName: 'IPA SMP', category: 'MIPA', bgClass: 'bg-green-500/15', textClass: 'text-green-300', borderClass: 'border-green-500/35', lightBgClass: 'bg-green-50/95', lightTextClass: 'text-green-800', lightBorderClass: 'border-green-300', dotColor: '#4ADE80' },
  AD: { code: 'AD', name: 'Pendidikan Agama & Akhlak', shortName: 'Agama/AD', category: 'Khusus', bgClass: 'bg-lime-500/15', textClass: 'text-lime-300', borderClass: 'border-lime-500/35', lightBgClass: 'bg-lime-50/95', lightTextClass: 'text-lime-900', lightBorderClass: 'border-lime-300', dotColor: '#A3E635' },
  GG: { code: 'GG', name: 'Geografi', shortName: 'Geografi', category: 'Sosial', bgClass: 'bg-teal-500/15', textClass: 'text-teal-300', borderClass: 'border-teal-500/35', lightBgClass: 'bg-teal-50/95', lightTextClass: 'text-teal-800', lightBorderClass: 'border-teal-300', dotColor: '#14B8A6' },
  SS: { code: 'SS', name: 'Sejarah', shortName: 'Sejarah', category: 'Sosial', bgClass: 'bg-orange-500/15', textClass: 'text-orange-300', borderClass: 'border-orange-500/35', lightBgClass: 'bg-orange-50/95', lightTextClass: 'text-orange-900', lightBorderClass: 'border-orange-300', dotColor: '#FB923C' },
  OO: { code: 'OO', name: 'Ekonomi', shortName: 'Ekonomi', category: 'Sosial', bgClass: 'bg-purple-500/15', textClass: 'text-purple-300', borderClass: 'border-purple-500/35', lightBgClass: 'bg-purple-50/95', lightTextClass: 'text-purple-800', lightBorderClass: 'border-purple-300', dotColor: '#C084FC' },
  LL: { code: 'LL', name: 'Sosiologi', shortName: 'Sosiologi', category: 'Sosial', bgClass: 'bg-pink-500/15', textClass: 'text-pink-300', borderClass: 'border-pink-500/35', lightBgClass: 'bg-pink-50/95', lightTextClass: 'text-pink-800', lightBorderClass: 'border-pink-300', dotColor: '#F472B6' },
  JP: { code: 'JP', name: 'Jaga Tes / Ulangan Blok (JP)', shortName: 'Jaga Tes/UB', category: 'Khusus', bgClass: 'bg-amber-500/20', textClass: 'text-amber-200', borderClass: 'border-amber-400/45', lightBgClass: 'bg-amber-100/90', lightTextClass: 'text-amber-900', lightBorderClass: 'border-amber-400', dotColor: '#F59E0B' },
  OT: { code: 'OT', name: 'TryOut / Pendalaman SNBT', shortName: 'TryOut/OT', category: 'SNBT', bgClass: 'bg-red-500/20', textClass: 'text-red-200', borderClass: 'border-red-400/45', lightBgClass: 'bg-red-100/90', lightTextClass: 'text-red-900', lightBorderClass: 'border-red-400', dotColor: '#F87171' },
  WY: { code: 'WY', name: 'Penalaran Umum (WY)', shortName: 'Penalaran WY', category: 'SNBT', bgClass: 'bg-cyan-500/15', textClass: 'text-cyan-300', borderClass: 'border-cyan-500/35', lightBgClass: 'bg-cyan-50/95', lightTextClass: 'text-cyan-900', lightBorderClass: 'border-cyan-300', dotColor: '#06B6D4' },
  WW: { code: 'WW', name: 'Penalaran Matematika (WW)', shortName: 'Penalaran WW', category: 'SNBT', bgClass: 'bg-blue-500/15', textClass: 'text-blue-300', borderClass: 'border-blue-500/35', lightBgClass: 'bg-blue-50/95', lightTextClass: 'text-blue-800', lightBorderClass: 'border-blue-300', dotColor: '#3B82F6' },
  WE: { code: 'WE', name: 'Literasi Bahasa Inggris (WE)', shortName: 'Lit. Inggris', category: 'SNBT', bgClass: 'bg-amber-500/15', textClass: 'text-amber-300', borderClass: 'border-amber-500/35', lightBgClass: 'bg-amber-50/95', lightTextClass: 'text-amber-900', lightBorderClass: 'border-amber-300', dotColor: '#D97706' },
  WM: { code: 'WM', name: 'Penalaran Kuantitatif (WM)', shortName: 'Kuantitatif WM', category: 'SNBT', bgClass: 'bg-indigo-500/15', textClass: 'text-indigo-300', borderClass: 'border-indigo-500/35', lightBgClass: 'bg-indigo-50/95', lightTextClass: 'text-indigo-800', lightBorderClass: 'border-indigo-300', dotColor: '#6366F1' },
  WB: { code: 'WB', name: 'Pemahaman Bacaan & Menulis (WB)', shortName: 'PBM/PPU WB', category: 'SNBT', bgClass: 'bg-violet-500/15', textClass: 'text-violet-300', borderClass: 'border-violet-500/35', lightBgClass: 'bg-violet-50/95', lightTextClass: 'text-violet-800', lightBorderClass: 'border-violet-300', dotColor: '#8B5CF6' },
  IW: { code: 'IW', name: 'Literasi Bahasa Indonesia (IW)', shortName: 'Lit. Indo IW', category: 'SNBT', bgClass: 'bg-purple-500/15', textClass: 'text-purple-300', borderClass: 'border-purple-500/35', lightBgClass: 'bg-purple-50/95', lightTextClass: 'text-purple-800', lightBorderClass: 'border-purple-300', dotColor: '#9333EA' },
};

// Target pertemuan Semester 1 berdasarkan sheet 'Silabus SMT 1'
export const SYLLABUS_SMT1_TARGETS: Record<string, Record<string, number>> = {
  V: { AD: 8, EE: 7, II: 8, MM: 21, PP: 6, ZC: 4, ZD: 10, JP: 8 },
  H: { AD: 9, EE: 7, II: 8, MM: 21, PP: 6, ZC: 4, ZD: 9, JP: 8 },
  E: { AD: 9, EE: 7, II: 8, MM: 21, PP: 6, ZC: 4, ZD: 9, JP: 8 },
  F: { BB: 1, EE: 13, FF: 16, II: 15, KK: 2, MM: 23, PP: 9, ZP: 17, JP: 12 },
  G: { BB: 8, EE: 13, FF: 5, II: 15, KK: 4, MM: 24, PP: 9, ZP: 17, JP: 13 },
  P: { BB: 6, EE: 13, FF: 10, II: 15, KK: 1, MM: 24, PP: 9, ZP: 17, JP: 13 },
  J: { BB: 8, EE: 8, FF: 8, GG: 5, II: 8, KK: 9, LL: 7, MM: 24, OO: 6, PP: 8, SS: 7, JP: 10 },
  L: { BB: 17, EE: 9, FF: 16, GG: 15, II: 9, KK: 16, LL: 15, MP: 12, MQ: 10, OO: 15, PP: 9, SS: 10, JP: 21 },
  Z: { BB: 14, EE: 14, FF: 14, GG: 14, II: 14, IW: 1, KK: 14, LL: 14, MP: 9, MQ: 14, OO: 14, OT: 3, PP: 8, WB: 1, WE: 1, WM: 1, WW: 1, WY: 1, JP: 15 },
  O: { IW: 9, OT: 1, PP: 4, WB: 8, WE: 8, WM: 8, WW: 8, WY: 11 },
};

export interface ParsedScheduleCell {
  raw: string;
  isStandard: boolean;
  isExamBanner: boolean;
  subjectCode: string;
  subjectName: string;
  subjectShort: string;
  teacherCode: string;
  teacherName: string;
  teacherPhone: string;
  teacherLevel: string;
  teacherStatus: string;
  durationMinutes: number;
  startTime: string;
  endTime: string;
  badgeMeta: SubjectMeta;
}

export function computeEndTime(startTime: string, durationMinutes: number): string {
  if (!startTime || !durationMinutes) return '';
  const clean = startTime.trim().replace('.', ':');
  const parts = clean.split(':');
  if (parts.length < 2) return '';
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return '';
  const totalMinutes = h * 60 + m + durationMinutes;
  const endH = Math.floor(totalMinutes / 60) % 24;
  const endM = totalMinutes % 60;
  return `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
}

const DEFAULT_SUBJECT_META: SubjectMeta = {
  code: '??',
  name: 'Mata Pelajaran',
  shortName: 'Mapel',
  category: 'Khusus',
  bgClass: 'bg-zinc-500/15',
  textClass: 'text-zinc-300',
  borderClass: 'border-zinc-500/35',
  lightBgClass: 'bg-slate-100',
  lightTextClass: 'text-slate-800',
  lightBorderClass: 'border-slate-300',
  dotColor: '#A1A1AA',
};

const EXAM_BANNER_META: SubjectMeta = {
  code: 'UB',
  name: 'Ujian Bersama / TryOut / TKA',
  shortName: 'Ujian / TO',
  category: 'Khusus',
  bgClass: 'bg-amber-500/20',
  textClass: 'text-amber-200',
  borderClass: 'border-amber-400/50',
  lightBgClass: 'bg-amber-100',
  lightTextClass: 'text-amber-900',
  lightBorderClass: 'border-amber-400',
  dotColor: '#F59E0B',
};

export function parseScheduleCell(
  rawCell: string,
  startTime: string,
  teachers: Record<string, TeacherMasterRecord>
): ParsedScheduleCell | null {
  const trimmed = (rawCell || '').trim();
  if (!trimmed) return null;

  // Match pattern: "MM - MTN - 45" or "EE - EER - 60" or "OT - MDA - 135"
  const parts = trimmed.split(/\s*[-–—]\s*/);
  if (parts.length >= 2 && /^[A-Za-z]{2,3}$/.test(parts[0]) && /^[A-Za-z]{2,4}$/.test(parts[1])) {
    const subjCode = parts[0].toUpperCase();
    const tchrCode = parts[1].toUpperCase();
    const dur = parts[2] ? parseInt(parts[2], 10) || 60 : 60;
    const subjMeta = SUBJECT_MASTER_MAP[subjCode] || {
      ...DEFAULT_SUBJECT_META,
      code: subjCode,
      name: `Bidang Studi ${subjCode}`,
      shortName: subjCode,
    };
    const tchr = teachers[tchrCode];
    const normStart = startTime ? startTime.trim() : '';
    const endTime = computeEndTime(normStart, dur);

    return {
      raw: trimmed,
      isStandard: true,
      isExamBanner: subjCode === 'JP' || subjCode === 'OT',
      subjectCode: subjCode,
      subjectName: subjMeta.name,
      subjectShort: subjMeta.shortName,
      teacherCode: tchrCode,
      teacherName: tchr ? tchr.name : `Pengajar ${tchrCode}`,
      teacherPhone: tchr?.phone || '',
      teacherLevel: tchr?.level || '',
      teacherStatus: tchr?.status || 'Mitra',
      durationMinutes: dur,
      startTime: normStart,
      endTime,
      badgeMeta: subjMeta,
    };
  }

  // Otherwise it is an Exam Banner / Special Event (e.g., "UB : PKN", "TO : IND-INGG", "Ujian Bersama")
  return {
    raw: trimmed,
    isStandard: false,
    isExamBanner: true,
    subjectCode: trimmed.startsWith('TO') ? 'TO' : trimmed.startsWith('UB') ? 'UB' : 'INFO',
    subjectName: trimmed,
    subjectShort: trimmed,
    teacherCode: '',
    teacherName: '',
    teacherPhone: '',
    teacherLevel: '',
    teacherStatus: '',
    durationMinutes: 0,
    startTime: startTime || '',
    endTime: '',
    badgeMeta: EXAM_BANNER_META,
  };
}

export function getBranchDayTimes(branch: BranchScheduleData, pekanNumber: number, dayIndex: number): string[] {
  const overrideKey = `${pekanNumber}_${dayIndex}`;
  if (branch.timeOverrides && branch.timeOverrides[overrideKey]) {
    return branch.timeOverrides[overrideKey];
  }
  return branch.baseTimes[dayIndex] || [];
}

let cachedDataset: SemesterScheduleDataset | null = null;
let inFlightDatasetPromise: Promise<SemesterScheduleDataset> | null = null;

export async function fetchSemesterScheduleDataset(signal?: AbortSignal): Promise<SemesterScheduleDataset> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  if (cachedDataset) return cachedDataset;

  if (!inFlightDatasetPromise) {
    inFlightDatasetPromise = (async () => {
      const response = await fetch('./data/schedule-template.json');
      if (!response.ok) {
        throw new Error(`Gagal memuat schedule-template.json (${response.status})`);
      }
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        throw new Error('Server mengembalikan HTML, bukan JSON dataset jadwal.');
      }
      const data: SemesterScheduleDataset = await response.json();
      if (!data || !Array.isArray(data.pekans) || !Array.isArray(data.branches)) {
        throw new Error('Format dataset schedule-template.json tidak valid.');
      }
      cachedDataset = data;
      return data;
    })().finally(() => {
      inFlightDatasetPromise = null;
    });
  }

  if (!signal) {
    return inFlightDatasetPromise;
  }

  return new Promise<SemesterScheduleDataset>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    inFlightDatasetPromise!.then(
      (data) => {
        signal.removeEventListener('abort', onAbort);
        resolve(data);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}
