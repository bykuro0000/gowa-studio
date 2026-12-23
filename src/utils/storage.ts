import { Note } from '../types';
import { getLocalDateString, safeJsonParse, sanitizeAndValidateNote } from './security';
import { getApiBaseUrl, isDesktopTauriRuntime } from './apiConfig';

const STORAGE_KEY = 'chrome_quick_notes_v1';
const MAX_STORED_NOTES = 500;

let serverNotesSyncAvailable: boolean | null = null;

export const INITIAL_NOTES: Note[] = [];

export const isChromeExtension = (): boolean => {
  if (typeof window === 'undefined') return false;
  if (window.location.protocol === 'chrome-extension:') return true;
  return (
    typeof (window as any).chrome !== 'undefined' &&
    !!(window as any).chrome.runtime &&
    !!(window as any).chrome.runtime.id &&
    !window.location.protocol.startsWith('http')
  );
};

/**
 * Returns true when running against a local Express/Vite dev host or Tauri Desktop runtime
 * (skips /api/notes/* probes on static HTTPS hosting and Chrome Extension origins).
 */
export function shouldProbeNotesBackend(): boolean {
  if (typeof window === 'undefined') return false;
  if (isChromeExtension()) return false;
  if (isDesktopTauriRuntime()) return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export function getStoredNotes(): Note[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_NOTES));
      return INITIAL_NOTES;
    }
    const parsed = safeJsonParse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => sanitizeAndValidateNote(item))
        .filter((item): item is Note => item !== null)
        .slice(0, MAX_STORED_NOTES);
    }
    return INITIAL_NOTES;
  } catch (error) {
    console.error('Gagal membaca catatan dari penyimpanan browser:', error);
    return INITIAL_NOTES;
  }
}

export async function fetchChromeExtensionNotes(): Promise<Note[] | null> {
  if (typeof (window as any).chrome !== 'undefined' && (window as any).chrome.storage?.local) {
    return new Promise((resolve) => {
      try {
        (window as any).chrome.storage.local.get([STORAGE_KEY], (res: any) => {
          if (res && Array.isArray(res[STORAGE_KEY])) {
            const sanitized = res[STORAGE_KEY]
              .map((item: unknown) => sanitizeAndValidateNote(item))
              .filter((item: unknown): item is Note => item !== null)
              .slice(0, MAX_STORED_NOTES);
            resolve(sanitized);
          } else {
            resolve(null);
          }
        });
      } catch (e) {
        console.warn('Gagal membaca chrome.storage.local:', e);
        resolve(null);
      }
    });
  }
  return null;
}

export function saveStoredNotes(notes: Note[]): { success: boolean; error?: string } {
  try {
    const safeNotes = notes
      .map((n) => sanitizeAndValidateNote(n))
      .filter((n): n is Note => n !== null)
      .slice(0, MAX_STORED_NOTES);

    const serialized = JSON.stringify(safeNotes);
    localStorage.setItem(STORAGE_KEY, serialized);

    if (typeof (window as any).chrome !== 'undefined' && (window as any).chrome.storage?.local) {
      try {
        (window as any).chrome.storage.local.set({ [STORAGE_KEY]: safeNotes });
      } catch (e) {
        console.warn('Gagal menyimpan ke chrome.storage.local:', e);
      }
    }
    return { success: true };
  } catch (error: any) {
    console.error('Gagal menyimpan catatan:', error);
    if (error && (error.name === 'QuotaExceededError' || error.code === 22)) {
      return {
        success: false,
        error: 'Memori penyimpanan browser penuh! Coba hapus atau ekspor beberapa catatan lama.',
      };
    }
    return { success: false, error: 'Gagal menyimpan catatan ke penyimpanan browser.' };
  }
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadExtensionZip(): Promise<boolean> {
  const apiBase = getApiBaseUrl();
  const isStaticHttpsHost =
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname);

  const candidateUrls = isStaticHttpsHost
    ? ['./gowa-studio-extension.zip', `${apiBase}/api/extension/download`]
    : [`${apiBase}/api/extension/download`, './gowa-studio-extension.zip'];

  for (const targetUrl of candidateUrls) {
    try {
      const resp = await fetch(targetUrl, { signal: AbortSignal.timeout(15000) });
      if (!resp.ok) continue;

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) continue;

      const blob = await resp.blob();
      if (blob.size <= 1000) continue;

      // Verify ZIP magic bytes ("PK") so an SPA HTML rewrite is never saved as .zip
      const header = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      if (header[0] !== 0x50 || header[1] !== 0x4b) continue;

      triggerBlobDownload(blob, 'gowa-studio-chrome-extension.zip');
      return true;
    } catch (e) {
      console.warn(`Gagal unduh zip dari ${targetUrl}:`, e);
    }
  }
  return false;
}

export function exportNotesToJson(notes: Note[]): void {
  const jsonStr = JSON.stringify(notes, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const dateStr = getLocalDateString();
  triggerBlobDownload(blob, `gowa-studio-notes-${dateStr}.json`);
}

export function exportNotesToTxt(notes: Note[]): void {
  const lines: string[] = [];
  lines.push('=== CADANGAN GOWA STUDIO (LOCAL & CLOUD) ===');
  lines.push(`Tanggal Ekspor: ${new Date().toLocaleString('id-ID')}\n`);

  notes.forEach((n, idx) => {
    lines.push(`[${idx + 1}] ${n.title || 'Tanpa Judul'}`);
    lines.push(`Tag: #${n.tag} | Disematkan: ${n.isPinned ? 'Ya' : 'Tidak'}`);
    lines.push(`Diperbarui: ${new Date(n.updatedAt).toLocaleString('id-ID')}`);
    lines.push('----------------------------------------');
    lines.push(n.content);
    lines.push('\n========================================\n');
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const dateStr = getLocalDateString();
  triggerBlobDownload(blob, `catatan-chrome-${dateStr}.txt`);
}

export function importNotesFromJson(fileContent: string): Note[] | null {
  try {
    if (!fileContent || typeof fileContent !== 'string' || fileContent.length > 15 * 1024 * 1024) {
      console.warn('Ukuran konten file impor melebihi batas aman (15MB).');
      return null;
    }

    const parsed = safeJsonParse(fileContent, 15 * 1024 * 1024);
    if (!Array.isArray(parsed)) return null;

    const validNotes: Note[] = parsed
      .slice(0, MAX_STORED_NOTES)
      .map((item) => sanitizeAndValidateNote(item))
      .filter((item): item is Note => item !== null);

    return validNotes.length > 0 ? validNotes : null;
  } catch (err) {
    console.error('File JSON tidak valid atau berbahaya:', err);
    return null;
  }
}

/**
 * Reorders notes array by moving sourceId to before or after targetId.
 * Sets explicit numerical order values for persistent manual ordering.
 */
export function reorderNotes(
  notes: Note[],
  sourceId: string,
  targetId: string,
  position: 'before' | 'after' = 'before'
): Note[] {
  const sourceIndex = notes.findIndex((n) => n.id === sourceId);
  const targetIndex = notes.findIndex((n) => n.id === targetId);

  if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) {
    return notes;
  }

  const result = [...notes];
  const [movedItem] = result.splice(sourceIndex, 1);

  let newTargetIndex = result.findIndex((n) => n.id === targetId);
  if (position === 'after') {
    newTargetIndex += 1;
  }

  result.splice(newTargetIndex, 0, movedItem);

  return result.map((item, idx) => ({
    ...item,
    order: idx,
  }));
}

/**
 * Calculates current storage memory usage in bytes and percentage against ~5MB quota.
 */
export function getStorageUsageMetrics(notesCountOverride?: number): {
  bytesUsed: number;
  formattedSize: string;
  percentage: number;
  totalNotes: number;
} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || '';
    const bytesUsed = new Blob([raw]).size;
    const maxQuota = 5 * 1024 * 1024;
    const percentage = Math.min(100, Number(((bytesUsed / maxQuota) * 100).toFixed(2)));

    let formattedSize = `${(bytesUsed / 1024).toFixed(1)} KB`;
    if (bytesUsed > 1024 * 1024) {
      formattedSize = `${(bytesUsed / (1024 * 1024)).toFixed(2)} MB`;
    }

    const totalNotes =
      typeof notesCountOverride === 'number' ? notesCountOverride : getStoredNotes().length;

    return {
      bytesUsed,
      formattedSize,
      percentage,
      totalNotes,
    };
  } catch {
    return {
      bytesUsed: 0,
      formattedSize: '0 KB',
      percentage: 0,
      totalNotes: 0,
    };
  }
}

/**
 * Background auto-sync to backend API (/api/notes/sync).
 * Fails gracefully if offline or running in standalone extension / static hosting mode.
 */
export async function syncNotesWithServer(notes: Note[]): Promise<{
  success: boolean;
  message?: string;
  serverTimestamp?: number;
  skipped?: boolean;
}> {
  if (!shouldProbeNotesBackend()) {
    return { success: false, skipped: true };
  }
  if (serverNotesSyncAvailable === false) {
    return { success: false, message: 'Server sync tidak tersedia' };
  }

  try {
    const apiBase = getApiBaseUrl();
    const response = await fetch(`${apiBase}/api/notes/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes }),
      signal: AbortSignal.timeout(8000),
    });

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html') || response.status === 404 || response.status === 405) {
      serverNotesSyncAvailable = false;
      return { success: false, message: 'Server sync tidak tersedia pada mode hosting statis' };
    }

    if (response.ok && contentType.includes('application/json')) {
      serverNotesSyncAvailable = true;
      const data = await response.json();
      return { success: true, serverTimestamp: data.timestamp };
    }
    return { success: false, message: 'Server mengembalikan status non-200' };
  } catch {
    return { success: false, message: 'Server sync tidak tersedia' };
  }
}

export function formatTimeAgo(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'Baru saja';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} mnt lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} hari lalu`;
  return new Date(timestamp).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  });
}
