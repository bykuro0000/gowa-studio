export type NoteCategory = 'umum' | 'ide' | 'tautan' | 'todo' | 'kode';

export interface Note {
  id: string;
  title: string;
  content: string;
  isPinned: boolean;
  tag: NoteCategory;
  createdAt: number;
  updatedAt: number;
  order?: number;
  imageUrl?: string;
}

export type ViewMode = 'popup' | 'sidebar' | 'expanded';
export type FilterTag = 'all' | 'pinned' | NoteCategory;
export type SortMode = 'custom' | 'newest' | 'oldest' | 'alphabetical';
export type DropPosition = 'before' | 'after';

export interface ScheduleItem {
  id: string;
  date: string; // e.g., '2026-09-09'
  dateLabel: string; // e.g., 'Rabu, 09 Sep'
  locationCode: string; // Kode lokasi / ruangan e.g., 'LOC-A01', 'LOC-B01'
  targetClass?: string; // Target grup / kategori sesi e.g., 'Group A', 'Track 1'
  timeSlot: string; // e.g., '13:30 - 15:00'
  durationMinutes?: number; // Lama sesi dalam menit e.g., 90, 120
  startTime: string; // e.g., '13:30'
  endTime: string; // e.g., '15:00'
  rawCode: string; // e.g., 'A01 - S01'
  teacherCode: string; // Kode pengampu e.g., 'A01'
  subjectCode: string; // Kode topik / mata kuliah e.g., 'S01'
  teacherName?: string; // Nama pengampu e.g., 'Alex Pratama'
  employeeNumber?: string; // Nomor induk / ID pegawai opsional
  subjectName?: string; // Nama topik / pelajaran
  notes?: string;
}

export interface TeacherRecord {
  id: string;
  employeeNumber: string; // Nomor induk / ID pegawai
  name: string; // Nama pengampu
  teacherCode: string; // Kode pengampu (e.g. A01)
  subjects: string[]; // Daftar topik/bidang yang diampu
  subjectCodes: string[]; // Kode topik
  primarySubject: string; // Bidang utama
  primarySubjectCode: string; // Kode bidang utama
  assignedLocations?: string[]; // Lokasi tugas (e.g. LOC-A01, LOC-B01)
  defaultDurationMinutes: number; // Lama sesi mengajar standar (menit)
  phone?: string;
  email?: string;
  isActive: boolean;
  notes?: string;
}

export interface TeacherDetail {
  code: string;
  name: string;
  employeeNumber?: string;
  phone?: string;
  email?: string;
  specialization?: string;
  subjects?: string[];
  isActive?: boolean;
}

export interface SubjectDetail {
  code: string;
  name: string;
  category?: string;
  color?: string;
  isActive?: boolean;
}

export interface ScheduleCodeDictionary {
  teachers: Record<string, string>; // e.g. { 'GBZ': 'Ust/Pak Baihaqi (GBZ)', ... }
  subjects: Record<string, string>; // e.g. { 'MM': 'Matematika (MM)', ... }
  teacherDetails?: Record<string, TeacherDetail>;
  subjectDetails?: Record<string, SubjectDetail>;
}

export type ScheduleViewMode = 'location' | 'time' | 'matrix' | 'teacher';
export type AppMainTab = 'notes' | 'schedule' | 'tasks_alarms';

export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskCategory = 'akademik' | 'administrasi' | 'rutin' | 'umum';

export interface TaskItem {
  id: string;
  title: string;
  description?: string;
  isCompleted: boolean;
  priority: TaskPriority;
  category: TaskCategory;
  dueDate?: string; // YYYY-MM-DD
  dueTime?: string; // HH:mm
  hasReminder: boolean;
  reminderMinutesBefore?: number; // 0, 5, 15, 30, 60
  reminded?: boolean;
  createdAt: number;
  completedAt?: number;
  locationCode?: string; // optional association with a room/location code
}

export type AlarmSoundType = 'school_bell' | 'chime' | 'digital' | 'gentle';
export type AlarmCategory = 'masuk_kelas' | 'istirahat' | 'ganti_jam' | 'pulang' | 'custom';

export interface CustomAlarm {
  id: string;
  title: string; // e.g. "Bel Masuk Sesi 1"
  time: string; // "07:00" in 24h HH:mm
  days: number[]; // 0: Sun, 1: Mon, 2: Tue, 3: Wed, 4: Thu, 5: Fri, 6: Sat
  isEnabled: boolean;
  category: AlarmCategory;
  soundType: AlarmSoundType;
  volume?: number; // 0.1 to 1.0
  repeatWeekly: boolean;
  notes?: string;
  lastTriggeredDate?: string; // YYYY-MM-DD to avoid repeated triggers in same minute
  snoozeTargetDate?: string; // YYYY-MM-DD for one-shot snooze alarms
}

// Auto-Reply Chatbot Rules for WAHA Center (Fonnte Mode)
export type AutoReplyMatchType = 'exact' | 'contains' | 'starts_with' | 'regex' | 'fallback';
export type AutoReplyScope = 'all' | 'personal' | 'group';

export interface AutoReplyRule {
  id: string;
  deviceId?: string; // 'all' or specific device ID
  title: string;
  triggerKeyword: string;
  matchType: AutoReplyMatchType;
  replyMessage: string;
  mediaUrl?: string;
  scope: AutoReplyScope;
  isActive: boolean;
  delaySeconds: number;
  usageCount: number;
  createdAt: number;
}
