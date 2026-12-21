import type {
  BranchScheduleData,
  ClassScheduleRow,
  PekanDayMeta,
  PekanMeta,
  SemesterScheduleDataset,
  TeacherMasterRecord,
} from './semesterScheduleEngine';

export const DEFAULT_SPREADSHEET_ID = '';
export const DEFAULT_SCHEDULE_GID = '';
export const DEFAULT_TEACHERS_GID = '';
export const DEFAULT_SPREADSHEET_URL = '';

// Optional custom teacher code fallbacks can be imported from user spreadsheets
export const DEFAULT_TEACHER_FALLBACKS: Record<string, TeacherMasterRecord> = {};

export interface DiscoveredTab {
  name: string;
  gid: string;
  pageUrl?: string;
}

export interface HtmlViewDiscoveryResult {
  workbookTitle?: string;
  tabs: DiscoveredTab[];
}

export interface SelectedTabsResult {
  scheduleTab: DiscoveredTab | null;
  teachersTab: DiscoveredTab | null;
  candidateTeacherProbeTabs: DiscoveredTab[];
}

const INDONESIAN_MONTHS: Record<string, number> = {
  januari: 1,
  jan: 1,
  februari: 2,
  feb: 2,
  pebruari: 2,
  maret: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mei: 5,
  may: 5,
  juni: 6,
  jun: 6,
  juli: 7,
  jul: 7,
  agustus: 8,
  agu: 8,
  ags: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  okt: 10,
  oct: 10,
  november: 11,
  nov: 11,
  nopember: 11,
  desember: 12,
  des: 12,
  dec: 12,
};

const INDONESIAN_MONTH_NAMES = [
  '',
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const INDONESIAN_WEEKDAYS = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function unescapeJsString(raw: string): string {
  if (!raw.includes('\\')) return raw;
  return raw
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\//g, '/')
    .replace(/\\\\/g, '\\');
}

export function isGoogleAuthHtml(text: string, finalUrl?: string): boolean {
  if (finalUrl && /accounts\.google\.com/i.test(finalUrl)) {
    return true;
  }
  const head = text.slice(0, 6000);
  if (!/<html|<head|<!doctype/i.test(head)) return false;
  return /ServiceLogin|accounts\.google\.com\/v3\/signin|Sign in - Google Accounts|Request access|You need access|Minta akses|Perlu akses/i.test(
    text.slice(0, 20000)
  );
}

export function parseHtmlViewTabs(html: string): HtmlViewDiscoveryResult {
  const titleMatch = html.match(/<title>([^<]*)<\/title>/i);
  let workbookTitle: string | undefined;
  if (titleMatch?.[1]) {
    const cleaned = decodeHtmlEntities(titleMatch[1])
      .replace(/\s*-\s*Google\s+(Drive|Sheets|Spreadsheets)\s*$/i, '')
      .trim();
    if (cleaned && !/^Google\s+(Drive|Sheets|Docs|Accounts)/i.test(cleaned)) {
      workbookTitle = cleaned;
    }
  }

  const tabs: DiscoveredTab[] = [];
  const seenGids = new Set<string>();

  const itemRegex =
    /items\.push\(\s*\{\s*name:\s*"((?:\\.|[^"\\])*)"\s*,\s*pageUrl:\s*"((?:\\.|[^"\\])*)"\s*,\s*gid:\s*"((?:\\.|[^"\\])*)"/g;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(html)) !== null) {
    const name = unescapeJsString(match[1]).trim();
    const pageUrl = unescapeJsString(match[2]).trim();
    const gid = unescapeJsString(match[3]).trim();
    if (gid && !seenGids.has(gid)) {
      seenGids.add(gid);
      tabs.push({ name: name || `Sheet ${gid}`, gid, pageUrl });
    }
  }

  // Fallback parser for older/alternate sheet-button DOM list
  if (tabs.length === 0) {
    const btnRegex = /id="sheet-button-(\d+)"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/gi;
    while ((match = btnRegex.exec(html)) !== null) {
      const gid = match[1].trim();
      const name = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, '')).trim();
      if (gid && !seenGids.has(gid)) {
        seenGids.add(gid);
        tabs.push({ name: name || `Sheet ${gid}`, gid });
      }
    }
  }

  return { workbookTitle, tabs };
}

const REJECT_SCHEDULE_TAB_RE = /libur|konpro|silabus|pengajar|tentor|guru|tutor|teacher/i;
const TEACHER_TAB_RE = /data\s*pengajar|pengajar|tentor|guru|tutor|teacher/i;
const SCHEDULE_TAB_RE = /jadwal|schedule|kbm|semester|smt/i;

export function selectScheduleAndTeacherTabs(
  tabs: DiscoveredTab[],
  preferredGid?: string
): SelectedTabsResult {
  if (tabs.length === 0) {
    return { scheduleTab: null, teachersTab: null, candidateTeacherProbeTabs: [] };
  }

  let scheduleTab: DiscoveredTab | null = null;

  if (preferredGid) {
    const preferred = tabs.find((t) => t.gid === preferredGid);
    if (preferred && !TEACHER_TAB_RE.test(preferred.name)) {
      scheduleTab = preferred;
    }
  }

  if (!scheduleTab) {
    scheduleTab =
      tabs.find((t) => !REJECT_SCHEDULE_TAB_RE.test(t.name) && SCHEDULE_TAB_RE.test(t.name)) ||
      tabs.find((t) => !REJECT_SCHEDULE_TAB_RE.test(t.name)) ||
      tabs[0];
  }

  const remainingTabs = tabs.filter((t) => t.gid !== scheduleTab!.gid);
  const teachersTab =
    remainingTabs.find((t) => /data\s*pengajar/i.test(t.name)) ||
    remainingTabs.find((t) => TEACHER_TAB_RE.test(t.name)) ||
    null;

  const candidateTeacherProbeTabs =
    !teachersTab && tabs.length <= 6
      ? remainingTabs.filter((t) => !/libur|silabus/i.test(t.name))
      : [];

  return { scheduleTab, teachersTab, candidateTeacherProbeTabs };
}

export interface CsvParseOptions {
  maxRows?: number;
  stopAtScheduleFooter?: boolean;
}

function shouldEarlyStopScheduleRow(row: string[], state: { sawBranch: boolean; emptyStreak: number }): boolean {
  const c0 = (row[0] || '').trim();
  const c1 = (row[1] || '').trim();
  const c2 = (row[2] || '').trim();
  const c3 = (row[3] || '').trim();
  const c4 = (row[4] || '').trim();

  if (c0 === '.' && (c3 || c2)) {
    state.sawBranch = true;
    state.emptyStreak = 0;
    return false;
  }

  if (state.sawBranch) {
    // Template footer marker right after last branch (e.g. row 246: c0..c3 empty, c4 = "11:00")
    if (!c0 && !c1 && !c2 && !c3 && /^\d{1,2}[:.]\d{2}$/.test(c4)) {
      return true;
    }

    if (!c0 && !c3) {
      let hasAnyContent = false;
      const limit = Math.min(row.length, 1360);
      for (let c = 4; c < limit; c++) {
        if (row[c] && row[c].trim()) {
          hasAnyContent = true;
          break;
        }
      }
      if (!hasAnyContent) {
        state.emptyStreak++;
        if (state.emptyStreak >= 35) return true;
      } else {
        state.emptyStreak = 0;
      }
    } else {
      state.emptyStreak = 0;
    }
  }

  return false;
}

export function parseCsvEarlyStop(csvText: string, options: CsvParseOptions = {}): string[][] {
  const maxRows = options.maxRows ?? 2500;
  const stopAtFooter = options.stopAtScheduleFooter ?? false;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const scanState = { sawBranch: false, emptyStreak: 0 };

  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  const len = text.length;

  for (let i = 0; i < len; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && i + 1 < len && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (stopAtFooter && shouldEarlyStopScheduleRow(row, scanState)) {
        return rows;
      }
      rows.push(row);
      if (rows.length >= maxRows) return rows;
      row = [];
      continue;
    }
    field += ch;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (!(stopAtFooter && shouldEarlyStopScheduleRow(row, scanState))) {
      rows.push(row);
    }
  }

  return rows;
}

export async function parseCsvEarlyStopAsync(
  csvText: string,
  options: CsvParseOptions & { yieldEveryRows?: number } = {}
): Promise<string[][]> {
  const maxRows = options.maxRows ?? 2500;
  const stopAtFooter = options.stopAtScheduleFooter ?? false;
  const yieldEvery = options.yieldEveryRows ?? 80;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const scanState = { sawBranch: false, emptyStreak: 0 };

  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  const len = text.length;

  for (let i = 0; i < len; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && i + 1 < len && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (stopAtFooter && shouldEarlyStopScheduleRow(row, scanState)) {
        return rows;
      }
      rows.push(row);
      if (rows.length >= maxRows) return rows;
      row = [];
      if (rows.length % yieldEvery === 0) {
        await yieldToEventLoop();
      }
      continue;
    }
    field += ch;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (!(stopAtFooter && shouldEarlyStopScheduleRow(row, scanState))) {
      rows.push(row);
    }
  }

  return rows;
}

export function looksLikeTeacherHeader(rows: string[][]): boolean {
  const maxScan = Math.min(rows.length, 4);
  for (let r = 0; r < maxScan; r++) {
    const rowText = (rows[r] || []).map((c) => c.trim().toLowerCase());
    const hasCode = rowText.some((c) => c === 'kode' || c === 'code');
    const hasNameOrPhone = rowText.some(
      (c) => /nama|tentor|pengajar|guru|tutor|teacher|no\.?\s*hp|telepon|whatsapp/.test(c)
    );
    if (hasCode && hasNameOrPhone) return true;
  }
  return false;
}

// Guard bila spreadsheet custom menyimpan kode kelas seperti 126E02 dalam notasi ilmiah (1,26E+04)
export function restoreScientificClassCode(rawCode: string, jenjangHint?: string): string {
  const trimmed = rawCode.trim();
  const match = trimmed.match(/^(\d)[,.](\d+)E\+(\d+)$/i);
  if (!match) return trimmed;

  const hint = (jenjangHint || '').trim().toUpperCase();
  if (hint && hint !== 'E') return trimmed;

  const mantissa = parseFloat(`${match[1]}.${match[2]}`);
  const sciExp = parseInt(match[3], 10);
  if (!Number.isFinite(mantissa) || !Number.isFinite(sciExp)) return trimmed;

  const numValue = Math.round(mantissa * Math.pow(10, sciExp));
  const numStr = String(numValue);
  if (numStr.length >= 4) {
    const branchPrefix = numStr.slice(0, 3);
    const trailingDigits = numStr.length - 3;
    if (trailingDigits >= 1 && trailingDigits <= 99 && /^0+$/.test(numStr.slice(3))) {
      return `${branchPrefix}E${String(trailingDigits).padStart(2, '0')}`;
    }
  }
  return trimmed;
}

function excelSerialToParts(serial: number): { year: number; month: number; day: number; weekday: number } | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 90000) return null;
  // Excel epoch: 1899-12-30 UTC
  const ms = Math.round(serial) * 86400000 + Date.UTC(1899, 11, 30);
  const dt = new Date(ms);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
    weekday: dt.getUTCDay(),
  };
}

function formatExcelDateToIndonesianHeader(serial: number): string {
  const p = excelSerialToParts(serial);
  if (!p) return String(serial);
  return `${INDONESIAN_WEEKDAYS[p.weekday]} ${p.day} ${INDONESIAN_MONTH_NAMES[p.month]} ${p.year}`;
}

function formatExcelDateToDayMonth(serial: number): string {
  const p = excelSerialToParts(serial);
  if (!p) return String(serial);
  return `${p.day}-${p.month}`;
}

function formatExcelFractionToTime(fraction: number): string {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction >= 1) return '';
  const totalMinutes = Math.round(fraction * 1440) % 1440;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

function normalizeTimeCell(raw: string): string {
  const t = raw.trim().replace(/\./g, ':');
  const m = t.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (m) {
    return `${parseInt(m[1], 10)}:${m[2]}`;
  }
  return t;
}

function normalizeDayHeader(rawHeader: string, fallbackDayIndex: number): {
  dayName: string;
  label: string;
  isoDate: string;
} {
  const trimmed = rawHeader.trim();
  const normalizedLabel = trimmed.replace(/Jum['’]at/gi, 'Jumat');
  const fallbackNames = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Ahad'];

  // Match "Senin 13 Juli 2026" or "Jum'at 17 Juli 2026"
  const indoMatch = normalizedLabel.match(/^([A-Za-z]+)\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (indoMatch) {
    const rawDayName = indoMatch[1];
    const dayNum = parseInt(indoMatch[2], 10);
    const monthNum = INDONESIAN_MONTHS[indoMatch[3].toLowerCase()] || 1;
    const yearNum = parseInt(indoMatch[4], 10);
    const dayName = /^jumat$/i.test(rawDayName)
      ? 'Jumat'
      : rawDayName.charAt(0).toUpperCase() + rawDayName.slice(1).toLowerCase();
    const isoDate = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    return { dayName, label: `${dayName} ${dayNum} ${INDONESIAN_MONTH_NAMES[monthNum] || indoMatch[3]} ${yearNum}`, isoDate };
  }

  // Match ISO YYYY-MM-DD
  const isoMatch = normalizedLabel.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayName = INDONESIAN_WEEKDAYS[dt.getUTCDay()] || fallbackNames[fallbackDayIndex % 7];
    return {
      dayName,
      label: `${dayName} ${d} ${INDONESIAN_MONTH_NAMES[m] || m} ${y}`,
      isoDate: normalizedLabel,
    };
  }

  // Match DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = normalizedLabel.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10);
    const y = parseInt(dmyMatch[3], 10);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayName = INDONESIAN_WEEKDAYS[dt.getUTCDay()] || fallbackNames[fallbackDayIndex % 7];
    return {
      dayName,
      label: `${dayName} ${d} ${INDONESIAN_MONTH_NAMES[m] || m} ${y}`,
      isoDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    };
  }

  const firstWord = normalizedLabel.split(/\s+/)[0] || fallbackNames[fallbackDayIndex % 7];
  const dayName = /^jum['’]?at$/i.test(firstWord) ? 'Jumat' : firstWord;
  return {
    dayName,
    label: normalizedLabel || fallbackNames[fallbackDayIndex % 7],
    isoDate: '',
  };
}

interface InternalDayColRange extends PekanDayMeta {
  startCol: number;
}

interface InternalPekanRange extends PekanMeta {
  startCol: number;
  endCol: number;
  internalDays: InternalDayColRange[];
}

export interface ParsedScheduleMatrix {
  pekans: PekanMeta[];
  branches: BranchScheduleData[];
}

export function parseScheduleMatrix(rows: string[][]): ParsedScheduleMatrix {
  if (rows.length < 3) {
    return { pekans: [], branches: [] };
  }

  // 1. Detect PEKAN header row and Day header row dynamically
  let pekanHeaderRowIdx = -1;
  const maxHeaderScan = Math.min(rows.length, 6);
  for (let r = 0; r < maxHeaderScan; r++) {
    const row = rows[r] || [];
    if (row.some((cell) => /^PEKAN\s*\d+/i.test((cell || '').trim()))) {
      pekanHeaderRowIdx = r;
      break;
    }
  }
  if (pekanHeaderRowIdx === -1) {
    return { pekans: [], branches: [] };
  }

  let dayHeaderRowIdx = pekanHeaderRowIdx + 1;
  for (let r = pekanHeaderRowIdx; r < Math.min(rows.length, pekanHeaderRowIdx + 3); r++) {
    const row = rows[r] || [];
    const hasDayOrKelas = row.some((cell) => {
      const t = (cell || '').trim();
      return (
        /^kelas$/i.test(t) ||
        /^(senin|selasa|rabu|kamis|jum['’]?at|sabtu|ahad)\b/i.test(t) ||
        /REALISASI/i.test(t)
      );
    });
    if (hasDayOrKelas && r > pekanHeaderRowIdx) {
      dayHeaderRowIdx = r;
      break;
    }
  }

  const pekanRow = rows[pekanHeaderRowIdx] || [];
  const dayRow = rows[dayHeaderRowIdx] || [];
  const subHeaderRowIdx = dayHeaderRowIdx + 1;
  const subHeaderRow = rows[subHeaderRowIdx] || [];

  const maxCol = Math.max(pekanRow.length, dayRow.length, subHeaderRow.length);

  // 2. Find REALISASI PERTEMUAN & tail metadata columns
  let realisasiStartCol = -1;
  for (let c = 0; c < maxCol; c++) {
    const dVal = (dayRow[c] || '').trim();
    const pVal = (pekanRow[c] || '').trim();
    if (/REALISASI/i.test(dVal) || /REALISASI/i.test(pVal)) {
      realisasiStartCol = c;
      break;
    }
  }

  let awalKbmCol = -1;
  let explicitNoteCol = -1;
  for (let c = Math.max(0, realisasiStartCol); c < maxCol; c++) {
    for (let r = pekanHeaderRowIdx; r <= subHeaderRowIdx; r++) {
      const val = (rows[r]?.[c] || '').trim();
      if (/^awal\s*kbm$/i.test(val)) {
        awalKbmCol = c;
      } else if (/^(catatan|keterangan|note)$/i.test(val)) {
        explicitNoteCol = c;
      }
    }
  }
  if (awalKbmCol >= 0 && explicitNoteCol === -1) {
    explicitNoteCol = awalKbmCol + 1;
  }

  const scheduleLimitCol = realisasiStartCol >= 0 ? realisasiStartCol : maxCol;

  // Map realisasi subject pairs
  const realisasiCols: { code: string; countCol: number; diffCol: number }[] = [];
  if (realisasiStartCol >= 0) {
    const realEnd = awalKbmCol > realisasiStartCol ? awalKbmCol : maxCol;
    for (let c = realisasiStartCol; c < realEnd; c++) {
      const code = (subHeaderRow[c] || '').trim().toUpperCase();
      if (/^[A-Z]{2,3}$/.test(code)) {
        realisasiCols.push({ code, countCol: c, diffCol: c + 1 });
      }
    }
  }

  // 3. Collect all PEKAN columns
  const rawPekans: { number: number; id: string; startCol: number }[] = [];
  for (let c = 0; c < scheduleLimitCol; c++) {
    const val = (pekanRow[c] || '').trim();
    const m = val.match(/^PEKAN\s*(\d+)/i);
    if (m) {
      const num = parseInt(m[1], 10);
      rawPekans.push({ number: num, id: `PEKAN ${num}`, startCol: c });
    }
  }
  if (rawPekans.length === 0) {
    return { pekans: [], branches: [] };
  }
  rawPekans.sort((a, b) => a.startCol - b.startCol);

  // Collect branch header row indices to accurately measure last pekan slot counts
  const branchHeaderRowIndices: number[] = [];
  for (let r = subHeaderRowIdx; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    if ((row[0] || '').trim() === '.' && ((row[3] || '').trim() || (row[2] || '').trim())) {
      branchHeaderRowIndices.push(r);
    }
  }

  // Determine each pekan's days & slotCounts
  const internalPekans: InternalPekanRange[] = [];
  for (let pIdx = 0; pIdx < rawPekans.length; pIdx++) {
    const rp = rawPekans[pIdx];
    let pEndCol = pIdx + 1 < rawPekans.length ? rawPekans[pIdx + 1].startCol : scheduleLimitCol;

    // Exclude separator "Kelas" column before the next pekan
    while (pEndCol > rp.startCol && /^kelas$/i.test((dayRow[pEndCol - 1] || '').trim())) {
      pEndCol--;
    }

    // Collect day starts inside [rp.startCol, pEndCol)
    const dayStarts: { col: number; header: string }[] = [];
    for (let c = rp.startCol; c < pEndCol; c++) {
      const h = (dayRow[c] || '').trim();
      if (!h || /^kelas$/i.test(h)) continue;
      dayStarts.push({ col: c, header: h });
    }

    // For the final pekan, trim trailing empty template columns before REALISASI PERTEMUAN
    if (pIdx === rawPekans.length - 1 && dayStarts.length > 0) {
      const lastDayStart = dayStarts[dayStarts.length - 1].col;
      let highestActiveCol = lastDayStart;
      for (const brRowIdx of branchHeaderRowIndices) {
        const brRow = rows[brRowIdx];
        if (!brRow) continue;
        for (let c = lastDayStart; c < pEndCol; c++) {
          if ((brRow[c] || '').trim()) {
            if (c > highestActiveCol) highestActiveCol = c;
          }
        }
      }
      // Also verify class rows in case a class has a cell beyond branch time headers
      for (let r = subHeaderRowIdx; r < rows.length; r++) {
        const row = rows[r];
        if (!row) continue;
        if (!(row[0] || '').trim() && !(row[3] || '').trim()) continue;
        for (let c = highestActiveCol + 1; c < pEndCol; c++) {
          if ((row[c] || '').trim()) {
            highestActiveCol = c;
          }
        }
      }
      pEndCol = Math.min(pEndCol, highestActiveCol + 1);
    }

    const internalDays: InternalDayColRange[] = dayStarts.map((ds, dIdx) => {
      const nextDayCol = dIdx + 1 < dayStarts.length ? dayStarts[dIdx + 1].col : pEndCol;
      let dayEndCol = nextDayCol;
      while (dayEndCol > ds.col && /^kelas$/i.test((dayRow[dayEndCol - 1] || '').trim())) {
        dayEndCol--;
      }
      const slotCount = Math.max(1, dayEndCol - ds.col);
      const parsedDay = normalizeDayHeader(ds.header, dIdx);
      return {
        dayIndex: dIdx,
        dayName: parsedDay.dayName,
        label: parsedDay.label,
        isoDate: parsedDay.isoDate,
        slotCount,
        startCol: ds.col,
      };
    });

    const startDate = internalDays[0]?.isoDate || '';
    const endDate = internalDays[internalDays.length - 1]?.isoDate || '';

    internalPekans.push({
      number: rp.number,
      id: rp.id,
      startDate,
      endDate,
      days: internalDays.map(({ startCol: _sc, ...rest }) => rest),
      startCol: rp.startCol,
      endCol: pEndCol,
      internalDays,
    });
  }

  // 4. Parse branches and class rows
  const branches: BranchScheduleData[] = [];
  let currentBranch: BranchScheduleData | null = null;

  for (let r = subHeaderRowIdx; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;

    const c0 = (row[0] || '').trim();
    const c1 = (row[1] || '').trim();
    const c2 = (row[2] || '').trim();
    const c3 = (row[3] || '').trim();
    const c4 = (row[4] || '').trim();

    // Branch header row
    if (c0 === '.') {
      const branchName = c3 || c2;
      if (!branchName) continue;
      const branchId = branchName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');

      const baseTimes: string[][] = [];
      const timeOverrides: Record<string, string[]> = {};

      // Extract Pekan 1 (baseTimes) and check overrides across all other pekans
      const firstPekan = internalPekans[0];
      if (firstPekan) {
        for (const day of firstPekan.internalDays) {
          const times: string[] = [];
          for (let s = 0; s < day.slotCount; s++) {
            times.push(normalizeTimeCell(row[day.startCol + s] || ''));
          }
          baseTimes.push(times);
        }
      }

      for (let pIdx = 1; pIdx < internalPekans.length; pIdx++) {
        const pk = internalPekans[pIdx];
        for (const day of pk.internalDays) {
          const times: string[] = [];
          let hasAnyTime = false;
          for (let s = 0; s < day.slotCount; s++) {
            const t = normalizeTimeCell(row[day.startCol + s] || '');
            if (t) hasAnyTime = true;
            times.push(t);
          }
          if (!hasAnyTime) continue;

          const base = baseTimes[day.dayIndex] || [];
          let differs = times.length !== base.length;
          if (!differs) {
            for (let s = 0; s < times.length; s++) {
              if (times[s] !== base[s]) {
                differs = true;
                break;
              }
            }
          }
          if (differs) {
            timeOverrides[`${pk.number}_${day.dayIndex}`] = times;
          }
        }
      }

      currentBranch = {
        id: branchId || `branch_${branches.length + 1}`,
        name: branchName,
        baseTimes,
        ...(Object.keys(timeOverrides).length > 0 ? { timeOverrides } : {}),
        classes: [],
      };
      branches.push(currentBranch);
      continue;
    }

    // Stop if footer time-template row encountered
    if (branches.length > 0 && !c0 && !c1 && !c2 && !c3 && /^\d{1,2}[:.]\d{2}$/.test(c4)) {
      break;
    }

    if (!currentBranch) continue;
    if (!c3) continue;

    // Class row
    const classCode = restoreScientificClassCode(c3, c0);
    let jenjang = c0.toUpperCase();
    if (!jenjang) {
      const inferred = classCode.match(/^\d{2,4}([A-Z])/i)?.[1]?.toUpperCase();
      jenjang = inferred || 'Z';
    }

    const students = parseInt(c1, 10) || 0;
    const density = c2 || undefined;

    const cells: Record<string, string> = {};
    for (const pk of internalPekans) {
      for (const day of pk.internalDays) {
        for (let s = 0; s < day.slotCount; s++) {
          const cellVal = (row[day.startCol + s] || '').trim();
          if (cellVal) {
            cells[`${pk.number}_${day.dayIndex}_${s}`] = cellVal;
          }
        }
      }
    }

    const realisasi: Record<string, [number, number]> = {};
    for (const rc of realisasiCols) {
      const done = parseInt((row[rc.countCol] || '').trim(), 10) || 0;
      const diff = parseInt((row[rc.diffCol] || '').trim(), 10) || 0;
      if (done !== 0 || diff !== 0) {
        realisasi[rc.code] = [done, diff];
      }
    }

    const awalKbmVal = awalKbmCol >= 0 ? (row[awalKbmCol] || '').trim() : '';
    const extraNote = explicitNoteCol >= 0 ? (row[explicitNoteCol] || '').trim() : '';
    const combinedNote =
      awalKbmVal && extraNote
        ? `${awalKbmVal} · ${extraNote}`
        : awalKbmVal || extraNote || undefined;

    const cls: ClassScheduleRow = {
      jenjang,
      students,
      ...(density ? { density } : {}),
      code: classCode,
      ...(awalKbmVal ? { awalKbm: awalKbmVal } : {}),
      ...(combinedNote ? { note: combinedNote } : {}),
      totalSessions: Object.keys(cells).length,
      ...(Object.keys(realisasi).length > 0 ? { realisasi } : {}),
      cells,
    };

    currentBranch.classes.push(cls);
  }

  const pekans: PekanMeta[] = internalPekans.map(({ startCol: _sc, endCol: _ec, internalDays: _id, ...meta }) => meta);
  return { pekans, branches };
}

export function parseTeacherMatrix(
  rows: string[][],
  options: { spreadsheetId?: string } = {}
): Record<string, TeacherMasterRecord> {
  const teachers: Record<string, TeacherMasterRecord> = {};
  if (rows.length === 0) {
    if (DEFAULT_SPREADSHEET_ID && options.spreadsheetId === DEFAULT_SPREADSHEET_ID) {
      return { ...DEFAULT_TEACHER_FALLBACKS };
    }
    return teachers;
  }

  // Locate header row (contains Kode/Code and Nama/Name)
  let headerRowIdx = -1;
  const maxScan = Math.min(rows.length, 5);
  for (let r = 0; r < maxScan; r++) {
    const rowLower = (rows[r] || []).map((c) => c.trim().toLowerCase());
    if (rowLower.some((c) => c === 'kode' || c === 'code') && rowLower.some((c) => /nama|name|tentor|pengajar/.test(c))) {
      headerRowIdx = r;
      break;
    }
  }

  let noCol = 0;
  let nameCol = 1;
  let phoneCol = 2;
  let codeCol = 3;
  let levelCol = 4;
  let noteStartCol = 5;
  let noteEndCol = 10;
  let statusCol = 13;
  let snbtStartCol = 14;
  let dataStartRow = 2;

  const defaultSnbtLabels = ['LBI', 'LEN', 'LMT', 'PBM-PPU', 'PU', 'PKU'];
  let snbtLabels = [...defaultSnbtLabels];

  if (headerRowIdx >= 0) {
    const hRow = rows[headerRowIdx] || [];
    const subRow = rows[headerRowIdx + 1] || [];
    const hasSubHeader = subRow.some((c) => /^(lbi|len|lmt|pbm-ppu|pu|pku|senin|selasa)$/i.test(c.trim()));
    dataStartRow = headerRowIdx + (hasSubHeader ? 2 : 1);

    hRow.forEach((cell, idx) => {
      const low = cell.trim().toLowerCase();
      if (low === 'no' || low === 'no.') noCol = idx;
      else if (/nama/.test(low)) nameCol = idx;
      else if (/hp|telepon|phone|wa/.test(low)) phoneCol = idx;
      else if (low === 'kode' || low === 'code') codeCol = idx;
      else if (/level/.test(low)) levelCol = idx;
      else if (/status/.test(low)) statusCol = idx;
      else if (/catatan|ket|note/.test(low)) {
        noteStartCol = idx;
        noteEndCol = idx;
      } else if (/snbt|bid\s*study/.test(low)) {
        snbtStartCol = idx;
      }
    });

    if (hasSubHeader) {
      const detectedSnbt: string[] = [];
      let foundSnbtStart = -1;
      for (let c = snbtStartCol; c < subRow.length; c++) {
        const lbl = subRow[c]?.trim();
        if (lbl) {
          if (foundSnbtStart === -1) foundSnbtStart = c;
          detectedSnbt.push(lbl);
        } else if (foundSnbtStart !== -1) {
          break;
        }
      }
      if (foundSnbtStart !== -1 && detectedSnbt.length > 0) {
        snbtStartCol = foundSnbtStart;
        snbtLabels = detectedSnbt;
      }
    }
  }

  let seqNo = 1;
  for (let r = dataStartRow; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    const code = (row[codeCol] || '').trim().toUpperCase();
    const name = (row[nameCol] || '').trim();
    if (!code || !name || code === 'KODE') continue;

    const noVal = parseInt((row[noCol] || '').trim(), 10);
    const no = Number.isFinite(noVal) && noVal > 0 ? noVal : seqNo;
    seqNo++;

    const phone = (row[phoneCol] || '').trim();
    const level = (row[levelCol] || '').trim() || 'Umum';
    const status = (row[statusCol] || '').trim() || 'Mitra';

    let noteText = '';
    for (let c = noteStartCol; c <= Math.min(noteEndCol, row.length - 1); c++) {
      const val = (row[c] || '').trim();
      if (val && !/^(true|false)$/i.test(val)) {
        noteText = noteText ? `${noteText}; ${val}` : val;
      }
    }

    const snbt: string[] = [];
    for (let i = 0; i < snbtLabels.length; i++) {
      const v = (row[snbtStartCol + i] || '').trim().toUpperCase();
      if (v === 'TRUE' || v === '1' || v === 'YA' || v === 'YES') {
        snbt.push(snbtLabels[i]);
      }
    }

    teachers[code] = {
      no,
      name,
      phone,
      code,
      level,
      ...(noteText ? { note: noteText } : {}),
      status,
      ...(snbt.length > 0 ? { snbt } : {}),
    };
  }

  if (DEFAULT_SPREADSHEET_ID && options.spreadsheetId === DEFAULT_SPREADSHEET_ID) {
    for (const [code, fallback] of Object.entries(DEFAULT_TEACHER_FALLBACKS)) {
      if (!teachers[code]) {
        teachers[code] = { ...fallback };
      }
    }
  }

  return teachers;
}

export function buildSemesterScheduleDataset(params: {
  spreadsheetId: string;
  sheetTitle: string;
  pekans: PekanMeta[];
  teachers: Record<string, TeacherMasterRecord>;
  branches: BranchScheduleData[];
  generatedAt?: string;
}): SemesterScheduleDataset {
  return {
    spreadsheetId: params.spreadsheetId,
    sheetTitle: params.sheetTitle,
    generatedAt: params.generatedAt || new Date().toISOString(),
    pekans: params.pekans,
    teachers: params.teachers,
    branches: params.branches,
  };
}

// --- XLSX Fallback Helpers (using JSZip with early-stop XML scan) ---

function decodeXmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function colRefToIndex(colRef: string): number {
  let col = 0;
  for (let i = 0; i < colRef.length; i++) {
    const ch = colRef.charCodeAt(i);
    if (ch >= 65 && ch <= 90) {
      col = col * 26 + (ch - 64);
    } else if (ch >= 97 && ch <= 122) {
      col = col * 26 + (ch - 96);
    } else {
      break;
    }
  }
  return col - 1;
}

function parseSharedStringsXml(xml: string | undefined): string[] {
  if (!xml) return [];
  const strings: string[] = [];
  let pos = 0;
  while (true) {
    const siStart = xml.indexOf('<si', pos);
    if (siStart === -1) break;
    const siClose = xml.indexOf('</si>', siStart);
    if (siClose === -1) break;
    const siBody = xml.slice(siStart, siClose);

    // Collect all <t ...>...</t> fragments inside <si>
    let text = '';
    let tPos = 0;
    while (true) {
      const tOpen = siBody.indexOf('<t', tPos);
      if (tOpen === -1) break;
      const gt = siBody.indexOf('>', tOpen);
      if (gt === -1) break;
      if (siBody[gt - 1] === '/') {
        tPos = gt + 1;
        continue;
      }
      const tClose = siBody.indexOf('</t>', gt + 1);
      if (tClose === -1) break;
      text += decodeXmlEntities(siBody.slice(gt + 1, tClose));
      tPos = tClose + 4;
    }

    strings.push(text);
    pos = siClose + 5;
  }
  return strings;
}

const ATTR_REGEX_CACHE = new Map<string, RegExp>();

function extractAttr(tag: string, attrName: string): string {
  let re = ATTR_REGEX_CACHE.get(attrName);
  if (!re) {
    re = new RegExp(`\\b${attrName}="([^"]*)"`);
    ATTR_REGEX_CACHE.set(attrName, re);
  }
  const m = tag.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

function parseWorksheetXmlRows(
  xml: string,
  sharedStrings: string[],
  options: { maxRows: number; stopAtScheduleFooter: boolean }
): string[][] {
  const rows: string[][] = [];
  const scanState = { sawBranch: false, emptyStreak: 0 };
  let awalKbmColIdx = -1;
  let pos = 0;

  while (true) {
    const rowStart = xml.indexOf('<row ', pos);
    if (rowStart === -1) break;
    const rowTagEnd = xml.indexOf('>', rowStart);
    if (rowTagEnd === -1) break;
    if (xml[rowTagEnd - 1] === '/') {
      pos = rowTagEnd + 1;
      continue;
    }
    const rowClose = xml.indexOf('</row>', rowTagEnd + 1);
    if (rowClose === -1) break;

    const rowTag = xml.slice(rowStart, rowTagEnd + 1);
    const rowNum = parseInt(extractAttr(rowTag, 'r'), 10) || rows.length + 1;
    const rowIdx = rowNum - 1;
    while (rows.length < rowIdx) {
      rows.push([]);
    }

    const rowBody = xml.slice(rowTagEnd + 1, rowClose);
    const rowArr: string[] = [];
    let cPos = 0;

    while (true) {
      const cStart = rowBody.indexOf('<c ', cPos);
      if (cStart === -1) break;
      const cTagEnd = rowBody.indexOf('>', cStart);
      if (cTagEnd === -1) break;
      if (rowBody[cTagEnd - 1] === '/') {
        cPos = cTagEnd + 1;
        continue;
      }
      const cClose = rowBody.indexOf('</c>', cTagEnd + 1);
      if (cClose === -1) break;

      const cTag = rowBody.slice(cStart, cTagEnd + 1);
      const cellRef = extractAttr(cTag, 'r');
      const colIdx = colRefToIndex(cellRef);
      const cellType = extractAttr(cTag, 't');
      const cellBody = rowBody.slice(cTagEnd + 1, cClose);

      let valueStr = '';
      if (cellType === 'inlineStr') {
        const tStart = cellBody.indexOf('<t');
        const gt = tStart >= 0 ? cellBody.indexOf('>', tStart) : -1;
        const tEnd = gt >= 0 ? cellBody.indexOf('</t>', gt + 1) : -1;
        if (gt >= 0 && tEnd >= 0) {
          valueStr = decodeXmlEntities(cellBody.slice(gt + 1, tEnd));
        }
      } else {
        const vStart = cellBody.indexOf('<v>');
        const vEnd = vStart >= 0 ? cellBody.indexOf('</v>', vStart + 3) : -1;
        if (vStart >= 0 && vEnd >= 0) {
          const rawV = decodeXmlEntities(cellBody.slice(vStart + 3, vEnd));
          if (cellType === 's') {
            const ssIdx = parseInt(rawV, 10);
            valueStr = sharedStrings[ssIdx] ?? '';
          } else if (cellType === 'b') {
            valueStr = rawV === '1' ? 'TRUE' : 'FALSE';
          } else if (cellType === 'str' || cellType === 'e') {
            valueStr = rawV;
          } else {
            // Numeric cell: convert Excel date serials and time fractions where appropriate
            const num = Number(rawV);
            if (Number.isFinite(num)) {
              if (options.stopAtScheduleFooter) {
                if (rowIdx <= 5 && colIdx >= 4 && num >= 30000 && num <= 70000) {
                  valueStr = formatExcelDateToIndonesianHeader(num);
                } else if (colIdx >= 4 && num > 0 && num < 1 && (rowArr[0] || '').trim() === '.') {
                  valueStr = formatExcelFractionToTime(num);
                } else if (awalKbmColIdx === colIdx && num >= 30000 && num <= 70000) {
                  valueStr = formatExcelDateToDayMonth(num);
                } else {
                  valueStr = Number.isInteger(num) ? String(num) : String(num);
                }
              } else {
                valueStr = Number.isInteger(num) ? String(num) : String(num);
              }
            } else {
              valueStr = rawV;
            }
          }
        }
      }

      if (colIdx >= 0 && valueStr !== '') {
        rowArr[colIdx] = valueStr;
        if (options.stopAtScheduleFooter) {
          if (/^awal\s*kbm$/i.test(valueStr.trim()) && rowIdx <= 5) {
            awalKbmColIdx = colIdx;
          }
        }
      }

      cPos = cClose + 4;
    }

    if (options.stopAtScheduleFooter && shouldEarlyStopScheduleRow(rowArr, scanState)) {
      break;
    }

    rows.push(rowArr);
    if (rows.length >= options.maxRows) break;
    pos = rowClose + 6;
  }

  return rows;
}

export interface ParsedXlsxResult {
  dataset: SemesterScheduleDataset;
  resolvedScheduleTabName: string;
  resolvedTeachersTabName?: string;
}

export async function parseXlsxWorkbookBuffer(
  buffer: ArrayBuffer,
  options: { spreadsheetId: string; preferredGid?: string; fallbackTitle?: string }
): Promise<ParsedXlsxResult> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const wbXml = await zip.file('xl/workbook.xml')?.async('string');
  const relsXml = await zip.file('xl/_rels/workbook.xml.rels')?.async('string');

  if (!wbXml || !relsXml) {
    throw new Error('File XLSX tidak valid (workbook.xml tidak ditemukan).');
  }

  const relTargets = new Map<string, string>();
  const relRegex = /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = relRegex.exec(relsXml)) !== null) {
    const target = m[2].replace(/^\/?xl\//, '').replace(/^\//, '');
    relTargets.set(m[1], `xl/${target}`);
  }

  const sheets: { name: string; gid: string; path: string }[] = [];
  const sheetRegex = /<sheet\b([^>]+)\/>/g;
  while ((m = sheetRegex.exec(wbXml)) !== null) {
    const attrs = m[1];
    const state = extractAttr(attrs, 'state');
    if (state === 'hidden' || state === 'veryHidden') continue;
    const name = extractAttr(attrs, 'name');
    const sheetId = extractAttr(attrs, 'sheetId');
    const rId = extractAttr(attrs, 'r:id');
    const targetPath = relTargets.get(rId);
    if (name && targetPath) {
      sheets.push({ name, gid: sheetId, path: targetPath });
    }
  }

  if (sheets.length === 0) {
    throw new Error('Tidak ada sheet terlihat di workbook XLSX.');
  }

  const { scheduleTab, teachersTab, candidateTeacherProbeTabs } = selectScheduleAndTeacherTabs(
    sheets.map((s) => ({ name: s.name, gid: s.gid })),
    options.preferredGid
  );

  const chosenSchedule =
    sheets.find((s) => s.name === scheduleTab?.name) || sheets[0];

  const ssXml = await zip.file('xl/sharedStrings.xml')?.async('string');
  const sharedStrings = parseSharedStringsXml(ssXml);

  const scheduleXml = await zip.file(chosenSchedule.path)?.async('string');
  if (!scheduleXml) {
    throw new Error(`Worksheet ${chosenSchedule.name} tidak ditemukan dalam arsip XLSX.`);
  }

  const scheduleRows = parseWorksheetXmlRows(scheduleXml, sharedStrings, {
    maxRows: 2000,
    stopAtScheduleFooter: true,
  });

  let chosenTeachers = teachersTab
    ? sheets.find((s) => s.name === teachersTab.name)
    : undefined;
  let teacherRows: string[][] = [];

  if (chosenTeachers) {
    const tXml = await zip.file(chosenTeachers.path)?.async('string');
    if (tXml) {
      teacherRows = parseWorksheetXmlRows(tXml, sharedStrings, {
        maxRows: 500,
        stopAtScheduleFooter: false,
      });
    }
  } else if (candidateTeacherProbeTabs.length > 0) {
    for (const cand of candidateTeacherProbeTabs) {
      const sheetObj = sheets.find((s) => s.name === cand.name);
      if (!sheetObj) continue;
      const candXml = await zip.file(sheetObj.path)?.async('string');
      if (!candXml) continue;
      const probeRows = parseWorksheetXmlRows(candXml, sharedStrings, {
        maxRows: 5,
        stopAtScheduleFooter: false,
      });
      if (looksLikeTeacherHeader(probeRows)) {
        chosenTeachers = sheetObj;
        teacherRows = parseWorksheetXmlRows(candXml, sharedStrings, {
          maxRows: 500,
          stopAtScheduleFooter: false,
        });
        break;
      }
    }
  }

  const { pekans, branches } = parseScheduleMatrix(scheduleRows);
  const teachers = parseTeacherMatrix(teacherRows, { spreadsheetId: options.spreadsheetId });
  const dataset = buildSemesterScheduleDataset({
    spreadsheetId: options.spreadsheetId,
    sheetTitle: chosenSchedule.name || options.fallbackTitle || 'Jadwal Sheet',
    pekans,
    teachers,
    branches,
  });

  return {
    dataset,
    resolvedScheduleTabName: chosenSchedule.name,
    resolvedTeachersTabName: chosenTeachers?.name,
  };
}

// --- Deterministic Canonical 64-bit FNV-1a Fingerprint (excludes generatedAt) ---

function fnv1aStep(h: number, str: string): number {
  let hash = h >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export function computeDatasetFingerprint(dataset: SemesterScheduleDataset): string {
  // Dual independent FNV-1a 32-bit streams with distinct seeds -> 64-bit hex fingerprint
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;

  const feed = (s: string) => {
    h1 = fnv1aStep(h1, s);
    h2 = fnv1aStep(h2 ^ 0x55aa55aa, s);
    h1 = fnv1aStep(h1, '\x1f');
    h2 = fnv1aStep(h2, '\x1e');
  };

  feed(dataset.spreadsheetId || '');
  feed(dataset.sheetTitle || '');

  // Pekans
  feed(`P:${dataset.pekans.length}`);
  for (const p of dataset.pekans) {
    feed(`${p.number}|${p.id}|${p.startDate}|${p.endDate}|${p.days.length}`);
    for (const d of p.days) {
      feed(`${d.dayIndex}|${d.dayName}|${d.label}|${d.isoDate}|${d.slotCount}`);
    }
  }

  // Teachers (sorted by code)
  const teacherCodes = Object.keys(dataset.teachers || {}).sort();
  feed(`T:${teacherCodes.length}`);
  for (const code of teacherCodes) {
    const t = dataset.teachers[code];
    feed(
      `${code}|${t.no}|${t.name}|${t.phone}|${t.level}|${t.status}|${t.note || ''}|${(t.snbt || []).join(',')}`
    );
  }

  // Branches & Classes
  feed(`B:${dataset.branches.length}`);
  for (const b of dataset.branches) {
    feed(`${b.id}|${b.name}`);
    for (const dayTimes of b.baseTimes) {
      feed(dayTimes.join(','));
    }
    const ovKeys = Object.keys(b.timeOverrides || {}).sort();
    for (const k of ovKeys) {
      feed(`OV:${k}=${b.timeOverrides![k].join(',')}`);
    }
    feed(`C:${b.classes.length}`);
    for (const cls of b.classes) {
      feed(
        `${cls.jenjang}|${cls.students}|${cls.density || ''}|${cls.code}|${cls.awalKbm || ''}|${cls.note || ''}|${cls.totalSessions}`
      );
      const realKeys = Object.keys(cls.realisasi || {}).sort();
      for (const rk of realKeys) {
        const pair = cls.realisasi![rk];
        feed(`R:${rk}=${pair[0]},${pair[1]}`);
      }
      const cellKeys = Object.keys(cls.cells || {}).sort();
      for (const ck of cellKeys) {
        feed(`K:${ck}=${cls.cells[ck]}`);
      }
    }
  }

  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export interface CsvBundleInput {
  spreadsheetId: string;
  sheetTitle: string;
  scheduleCsv: string;
  teachersCsv?: string;
}

export interface ParsedBundleResult {
  dataset: SemesterScheduleDataset;
  fingerprint: string;
}

function finalizeCsvBundle(
  scheduleRows: string[][],
  teacherRows: string[][],
  input: CsvBundleInput
): ParsedBundleResult {
  const { pekans, branches } = parseScheduleMatrix(scheduleRows);
  const teachers = parseTeacherMatrix(teacherRows, { spreadsheetId: input.spreadsheetId });
  const dataset = buildSemesterScheduleDataset({
    spreadsheetId: input.spreadsheetId,
    sheetTitle: input.sheetTitle,
    pekans,
    teachers,
    branches,
  });
  const fingerprint = computeDatasetFingerprint(dataset);
  return { dataset, fingerprint };
}

export function parseScheduleCsvBundle(input: CsvBundleInput): ParsedBundleResult {
  const scheduleRows = parseCsvEarlyStop(input.scheduleCsv, {
    maxRows: 2500,
    stopAtScheduleFooter: true,
  });
  const teacherRows = input.teachersCsv
    ? parseCsvEarlyStop(input.teachersCsv, { maxRows: 500, stopAtScheduleFooter: false })
    : [];
  return finalizeCsvBundle(scheduleRows, teacherRows, input);
}

export async function parseScheduleCsvBundleAsync(input: CsvBundleInput): Promise<ParsedBundleResult> {
  const scheduleRows = await parseCsvEarlyStopAsync(input.scheduleCsv, {
    maxRows: 2500,
    stopAtScheduleFooter: true,
    yieldEveryRows: 80,
  });
  const teacherRows = input.teachersCsv
    ? await parseCsvEarlyStopAsync(input.teachersCsv, {
        maxRows: 500,
        stopAtScheduleFooter: false,
        yieldEveryRows: 80,
      })
    : [];
  return finalizeCsvBundle(scheduleRows, teacherRows, input);
}
