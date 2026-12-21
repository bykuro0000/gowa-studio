import { cleanWhatsAppNumber, getLocalIsoDateStamp } from './apiConfig';

const ID_DATETIME_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'short',
  timeStyle: 'medium',
});

const PHONE_HEADER_REGEX =
  /^(phone|telepon|telp|wa|whatsapp|nomor|no_wa|hp|handphone|no|mobile)$/i;
const NAME_HEADER_REGEX =
  /^(nama|name|siswa|murid|customer|pelanggan|kontak|client)$/i;
const CATEGORY_HEADER_REGEX =
  /^(kategori|category|tag|kelas|group|grup|tipe|type)$/i;

/**
 * Neutralizes CSV formula-injection characters (=, +, -, @, leading tab/CR)
 * and escapes RFC-4180 quotes safely.
 */
export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[\t\r ]*[=+\-@]/.test(str) || /^[\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Triggers safe client-side file download with deferred ObjectURL cleanup.
 */
export function triggerTextFileDownload(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface DynamicBlastContact {
  id: string;
  name: string;
  phone: string;
  cleanPhone: string;
  category?: string;
  variables: Record<string, string>;
  selected: boolean;
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'skipped';
  sentAt?: number;
  error?: string;
  messagePreview?: string;
}

function splitDelimitedRow(row: string, delimiter: string): string[] {
  if (delimiter === '\t') {
    return row.split('\t').map((cell) => {
      const trimmed = cell.trim();
      if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
        return trimmed.slice(1, -1).replace(/""/g, '"').trim();
      }
      return trimmed;
    });
  }

  // RFC-4180 compliant CSV splitter (apostrophes inside names like Ma'ruf remain untouched)
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (char === '"') {
      if (inQuotes && row[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

function isValidTargetCell(cell: string): boolean {
  const trimmed = cell.trim();
  if (trimmed.endsWith('@g.us') || trimmed.endsWith('@lid')) {
    return trimmed.length > 6;
  }
  return cleanWhatsAppNumber(trimmed).length >= 9;
}

/**
 * Parses raw delimited text (TSV from Excel/Sheets copy-paste or CSV from file upload)
 * into structured blast contacts with dynamic variable mapping.
 * Supports both headered tables and headerless pastes.
 */
export function parseDelimitedContacts(rawText: string): {
  contacts: DynamicBlastContact[];
  headers: string[];
  totalRows: number;
} {
  if (!rawText || !rawText.trim()) {
    return { contacts: [], headers: [], totalRows: 0 };
  }

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { contacts: [], headers: [], totalRows: 0 };
  }

  // Detect delimiter: tab (\t), semicolon (;), or comma (,)
  const firstLine = lines[0];
  let delimiter = '\t';
  if (firstLine.includes('\t')) {
    delimiter = '\t';
  } else if (firstLine.includes(';')) {
    delimiter = ';';
  } else if (firstLine.includes(',')) {
    delimiter = ',';
  }

  const firstRowCells = splitDelimitedRow(firstLine, delimiter);
  const firstRowLower = firstRowCells.map((h) => h.toLowerCase().trim());

  const hasExplicitHeader = firstRowLower.some(
    (h) =>
      PHONE_HEADER_REGEX.test(h) ||
      NAME_HEADER_REGEX.test(h) ||
      CATEGORY_HEADER_REGEX.test(h)
  );
  const firstRowHasPhone = firstRowCells.some((cell) => isValidTargetCell(cell));
  const isHeaderless = !hasExplicitHeader && firstRowHasPhone;

  const rawHeaders = isHeaderless
    ? firstRowCells.map((_, idx) => `kolom_${idx + 1}`)
    : firstRowCells;
  const cleanHeaders = rawHeaders.map((h, idx) => h.toLowerCase().trim() || `kolom_${idx + 1}`);

  // Detect which column is Phone, Name, and Category
  let phoneColIdx = isHeaderless
    ? firstRowCells.findIndex((cell) => isValidTargetCell(cell))
    : cleanHeaders.findIndex((h) => PHONE_HEADER_REGEX.test(h));
  let nameColIdx = isHeaderless
    ? -1
    : cleanHeaders.findIndex((h) => NAME_HEADER_REGEX.test(h));
  const categoryColIdx = isHeaderless
    ? -1
    : cleanHeaders.findIndex((h) => CATEGORY_HEADER_REGEX.test(h));

  if (phoneColIdx === -1) {
    phoneColIdx = 1 < cleanHeaders.length ? 1 : 0;
  }
  if (nameColIdx === -1) {
    if (cleanHeaders.length === 1) {
      nameColIdx = -1;
    } else {
      nameColIdx = phoneColIdx === 0 ? 1 : 0;
    }
  }

  const contacts: DynamicBlastContact[] = [];
  const startLineIdx = isHeaderless ? 0 : 1;
  const batchPrefix = Date.now();

  for (let i = startLineIdx; i < lines.length; i++) {
    const row = splitDelimitedRow(lines[i], delimiter);
    if (row.length === 0 || row.every((c) => !c)) continue;

    const rawPhone = (row[phoneColIdx] || '').trim();
    const isJidTarget = rawPhone.endsWith('@g.us') || rawPhone.endsWith('@lid');
    const cleanPhone = isJidTarget ? rawPhone : cleanWhatsAppNumber(rawPhone);

    if (!cleanPhone || (!isJidTarget && cleanPhone.length < 9)) {
      continue;
    }

    const rowDisplayIndex = isHeaderless ? i + 1 : i;
    const rawName = nameColIdx !== -1 ? (row[nameColIdx] || '').trim() : '';
    const name = rawName || `Kontak ${rowDisplayIndex}`;
    const category =
      categoryColIdx !== -1 && row[categoryColIdx]?.trim()
        ? row[categoryColIdx].trim()
        : 'Umum';

    const variables: Record<string, string> = {
      nama: name,
      nomor: cleanPhone,
      telepon: cleanPhone,
      kategori: category,
    };

    rawHeaders.forEach((origHeader, colIdx) => {
      const val = row[colIdx];
      if (val !== undefined && origHeader && !isHeaderless) {
        const cleanKey = origHeader.toLowerCase().trim().replace(/[^a-zA-Z0-9_]/g, '_');
        variables[cleanKey] = val;
      }
    });

    contacts.push({
      id: `cnt-${batchPrefix}-${i}-${Math.random().toString(36).substring(2, 6)}`,
      name,
      phone: rawPhone,
      cleanPhone,
      category,
      variables,
      selected: true,
      status: 'pending',
    });
  }

  return {
    contacts,
    headers: rawHeaders,
    totalRows: contacts.length,
  };
}

/**
 * Exports current blast results to CSV format safely (formula-injection hardened).
 */
export function exportBlastResultsToCSV(contacts: DynamicBlastContact[]): void {
  if (contacts.length === 0) return;

  const headers = ['Nama', 'Nomor WA', 'Kategori', 'Status', 'Waktu Kirim', 'Catatan/Error'];
  const rows = contacts.map((c) => [
    escapeCsvCell(c.name),
    escapeCsvCell(c.cleanPhone),
    escapeCsvCell(c.category || 'Umum'),
    escapeCsvCell(c.status.toUpperCase()),
    escapeCsvCell(c.sentAt ? ID_DATETIME_FORMATTER.format(new Date(c.sentAt)) : ''),
    escapeCsvCell(c.error || ''),
  ]);

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  triggerTextFileDownload(
    `laporan-waha-broadcast-${getLocalIsoDateStamp()}.csv`,
    csvContent,
    'text/csv;charset=utf-8;'
  );
}
