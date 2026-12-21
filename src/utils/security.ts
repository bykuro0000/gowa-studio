import { Note, NoteCategory } from '../types';

const ALLOWED_TAGS: NoteCategory[] = ['umum', 'ide', 'tautan', 'todo', 'kode'];
const MAX_IMAGE_DATA_URL_LENGTH = 2 * 1024 * 1024; // 2MB max per note image
const SAFE_DATA_IMAGE_REGEX = /^data:image\/(webp|jpeg|jpg|png|gif);base64,[A-Za-z0-9+/=\s]+$/i;

/**
 * Validates if a URL is safe to open (strictly http or https).
 * Blocks dangerous schemes like javascript:, data:, vbscript:, file:.
 */
export function isSafeUrl(urlStr: string): boolean {
  if (!urlStr || typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}/i.test(trimmed)) {
      try {
        const parsed = new URL(`https://${trimmed}`);
        return parsed.protocol === 'https:';
      } catch {
        return false;
      }
    }
    return false;
  }
}

/**
 * Normalizes a safe URL string by prepending https:// if missing.
 */
export function normalizeSafeUrl(urlStr: string): string | null {
  if (!urlStr || typeof urlStr !== 'string') return null;
  const trimmed = urlStr.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
    return null;
  } catch {
    if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}/i.test(trimmed)) {
      return `https://${trimmed}`;
    }
    return null;
  }
}

/**
 * Extracts all safe (http/https) URLs found within a string.
 */
export function extractSafeUrls(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  const urlRegex = /(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/gi;
  const matches = text.match(urlRegex) || [];
  return Array.from(new Set(matches.filter(isSafeUrl)));
}

/**
 * Sanitizes input string to prevent control character injection,
 * null byte poisoning, and excessive length (DoS).
 */
export function sanitizeString(input: unknown, maxLength = 50000): string {
  if (typeof input !== 'string') return '';
  // Strip null bytes and dangerous invisible control codes (keep newline \n, tab \t, carriage return \r)
  const cleaned = input.replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F\u007F]/g, '');
  if (cleaned.length > maxLength) {
    return cleaned.slice(0, maxLength);
  }
  return cleaned;
}

/**
 * Prototype pollution safe JSON parser
 */
export function safeJsonParse<T = unknown>(
  jsonString: string,
  maxLengthBytes = 15 * 1024 * 1024
): T | null {
  if (!jsonString || typeof jsonString !== 'string') return null;

  if (jsonString.length > maxLengthBytes) {
    throw new Error('Payload melebihi batas aman maksimal.');
  }

  return JSON.parse(jsonString, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return undefined;
    }
    return value;
  });
}

/**
 * Validates note attachment imageUrl (raster data:image/*;base64 or safe http/https URL).
 * Explicitly blocks SVG data URIs and javascript:/vbscript: URIs.
 */
export function sanitizeNoteImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_DATA_URL_LENGTH) return undefined;

  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed) && isSafeUrl(trimmed)) {
    return trimmed;
  }
  return undefined;
}

/**
 * Validates and sanitizes an untrusted note record (from import or storage).
 */
export function sanitizeAndValidateNote(raw: unknown): Note | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;

  if (
    Object.prototype.hasOwnProperty.call(item, '__proto__') ||
    Object.prototype.hasOwnProperty.call(item, 'constructor')
  ) {
    return null;
  }

  const rawContent = typeof item.content === 'string' ? item.content : '';
  const rawTitle = typeof item.title === 'string' ? item.title : '';
  const imageUrl = sanitizeNoteImageUrl(item.imageUrl);

  if (!rawContent.trim() && !rawTitle.trim() && !imageUrl) {
    return null;
  }

  const content = sanitizeString(rawContent, 50000);
  const title = sanitizeString(rawTitle, 200);

  let id = typeof item.id === 'string' ? item.id.replace(/[^a-zA-Z0-9-_]/g, '').slice(0, 64) : '';
  if (!id) {
    id = `note-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
  }

  const rawTag = typeof item.tag === 'string' ? (item.tag as NoteCategory) : 'umum';
  const tag: NoteCategory = ALLOWED_TAGS.includes(rawTag) ? rawTag : 'umum';
  const isPinned = Boolean(item.isPinned);

  const now = Date.now();
  const minTime = 946684800000; // 2000-01-01
  const maxTime = now + 86400000 * 365; // up to 1 year in future

  let createdAt = Number(item.createdAt);
  if (isNaN(createdAt) || createdAt < minTime || createdAt > maxTime) {
    createdAt = now;
  }

  let updatedAt = Number(item.updatedAt);
  if (isNaN(updatedAt) || updatedAt < minTime || updatedAt > maxTime) {
    updatedAt = createdAt;
  }

  const order = typeof item.order === 'number' && !isNaN(item.order) ? item.order : undefined;

  return {
    id,
    title,
    content,
    isPinned,
    tag,
    createdAt,
    updatedAt,
    ...(order !== undefined ? { order } : {}),
    ...(imageUrl !== undefined ? { imageUrl } : {}),
  };
}

/**
 * Returns YYYY-MM-DD string in the user's local timezone (never skewed by UTC).
 */
export function getLocalDateString(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
