import { Note } from '../types';
import { getAccessToken } from './auth';
import { safeJsonParse, sanitizeAndValidateNote } from './security';

export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
}

const DRIVE_API_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const DRIVE_TIMEOUT_MS = 15000;
const DRIVE_UPLOAD_TIMEOUT_MS = 30000;
const DRIVE_FILE_ID_REGEX = /^[a-zA-Z0-9_-]{10,128}$/;
const DRIVE_TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504]);

export function validateDriveFileId(fileId: string): string {
  const trimmed = String(fileId || '').trim();
  if (!DRIVE_FILE_ID_REGEX.test(trimmed)) {
    throw new Error('ID berkas Google Drive tidak valid.');
  }
  return trimmed;
}

function generateMultipartBoundary(): string {
  const randomToken =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `-------GoWaStudioDrive_${randomToken}`;
}

async function fetchDriveWithRetry(
  url: string,
  init: RequestInit,
  opts: { retryable: boolean; timeoutMs: number; actionLabel: string }
): Promise<Response> {
  const maxAttempts = opts.retryable ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(opts.timeoutMs),
      });

      if (attempt < maxAttempts && DRIVE_TRANSIENT_STATUSES.has(response.status)) {
        await response.text().catch(() => '');
        await new Promise((r) => setTimeout(r, 600 + Math.floor(Math.random() * 250)));
        continue;
      }
      return response;
    } catch (err: any) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new Error(
          `Koneksi ke Google Drive melebihi batas waktu saat ${opts.actionLabel}. Periksa koneksi internet Anda.`
        );
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      throw new Error(
        `Gagal menghubungi Google Drive saat ${opts.actionLabel}: ${err?.message || 'Kesalahan jaringan'}`
      );
    }
  }

  throw new Error(`Gagal ${opts.actionLabel} setelah percobaan ulang.`);
}

async function handleDriveHttpError(response: Response, actionLabel: string): Promise<never> {
  if (response.status === 401 || response.status === 403) {
    throw new Error('Sesi akses Google Drive telah kedaluwarsa. Silakan keluar dan masuk ulang dengan akun Google Anda.');
  }
  const errText = await response.text().catch(() => '');
  console.error(`Drive ${actionLabel} error (${response.status}):`, errText);
  throw new Error(`Gagal ${actionLabel}: ${response.statusText || `HTTP ${response.status}`}`);
}

/**
 * List existing CatatanCepat backup files in user's Google Drive.
 */
export async function listDriveBackups(): Promise<DriveBackupFile[]> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Autentikasi Google diperlukan. Silakan masuk terlebih dahulu.');
  }

  const query = encodeURIComponent("name contains 'CatatanCepat_Backup' and trashed = false");
  const response = await fetchDriveWithRetry(
    `${DRIVE_API_URL}?q=${query}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=20`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    { retryable: true, timeoutMs: DRIVE_TIMEOUT_MS, actionLabel: 'membaca berkas Google Drive' }
  );

  if (!response.ok) {
    await handleDriveHttpError(response, 'membaca berkas Google Drive');
  }

  const data = await response.json();
  return data.files || [];
}

/**
 * Upload notes backup to user's Google Drive as a new JSON file or update existing.
 */
export async function uploadBackupToDrive(
  notes: Note[],
  customFileName?: string
): Promise<DriveBackupFile> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Autentikasi Google diperlukan. Silakan masuk terlebih dahulu.');
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = customFileName || `CatatanCepat_Backup_${timestamp}.json`;
  const fileContent = JSON.stringify(notes, null, 2);

  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    description: `Cadangan ${notes.length} catatan dari Ekstensi Catatan Cepat (${new Date().toLocaleString('id-ID')})`,
  };

  const boundary = generateMultipartBoundary();
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelim = `\r\n--${boundary}--`;

  const multipartRequestBody =
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    delimiter +
    'Content-Type: application/json\r\n\r\n' +
    fileContent +
    closeDelim;

  const response = await fetchDriveWithRetry(
    `${DRIVE_UPLOAD_URL}?uploadType=multipart`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartRequestBody,
    },
    {
      retryable: false,
      timeoutMs: DRIVE_UPLOAD_TIMEOUT_MS,
      actionLabel: 'mengunggah cadangan ke Google Drive',
    }
  );

  if (!response.ok) {
    await handleDriveHttpError(response, 'mengunggah cadangan ke Google Drive');
  }

  const result = await response.json();
  return {
    id: result.id,
    name: result.name,
    modifiedTime: result.modifiedTime || new Date().toISOString(),
  };
}

/**
 * Download a backup file from Google Drive and sanitize its content.
 */
export async function downloadDriveBackup(fileId: string): Promise<Note[]> {
  const safeFileId = validateDriveFileId(fileId);
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Autentikasi Google diperlukan. Silakan masuk terlebih dahulu.');
  }

  const response = await fetchDriveWithRetry(
    `${DRIVE_API_URL}/${encodeURIComponent(safeFileId)}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    {
      retryable: true,
      timeoutMs: DRIVE_UPLOAD_TIMEOUT_MS,
      actionLabel: 'mengunduh berkas cadangan dari Drive',
    }
  );

  if (!response.ok) {
    await handleDriveHttpError(response, 'mengunduh berkas cadangan dari Drive');
  }

  const text = await response.text();
  const parsed = safeJsonParse(text, 15 * 1024 * 1024);

  if (!Array.isArray(parsed)) {
    throw new Error('Format berkas cadangan di Google Drive tidak valid.');
  }

  const notes = parsed
    .slice(0, 500)
    .map((item) => sanitizeAndValidateNote(item))
    .filter((n): n is Note => n !== null);

  if (notes.length === 0) {
    throw new Error('Berkas cadangan tidak memiliki catatan yang valid.');
  }

  return notes;
}

/**
 * Delete a backup file from Google Drive.
 */
export async function deleteDriveBackup(fileId: string): Promise<void> {
  const safeFileId = validateDriveFileId(fileId);
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Autentikasi Google diperlukan.');
  }

  const response = await fetchDriveWithRetry(
    `${DRIVE_API_URL}/${encodeURIComponent(safeFileId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    {
      retryable: false,
      timeoutMs: DRIVE_TIMEOUT_MS,
      actionLabel: 'menghapus berkas di Google Drive',
    }
  );

  if (!response.ok && response.status !== 404) {
    await handleDriveHttpError(response, 'menghapus berkas di Google Drive');
  }
}
