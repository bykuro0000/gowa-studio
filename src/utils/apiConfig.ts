/**
 * Utility for resolving Backend API & WAHA (WhatsApp HTTP API - devlikeapro/waha) configuration.
 * Works seamlessly across:
 * 1. GoWa Studio Native Desktop App (Tauri + local GOWS engine)
 * 2. Local Express Server (http://127.0.0.1:3030)
 * 3. Chrome Extension Side Panel (chrome-extension://...)
 * 4. Optional Web Hosting Deployment (with custom WAHA URL)
 */

export const DEFAULT_WAHA_PORT = 3000;
export const DEFAULT_WAHA_URL = `http://127.0.0.1:${DEFAULT_WAHA_PORT}`;
export const LOCAL_DESKTOP_WAHA_URL = `http://127.0.0.1:${DEFAULT_WAHA_PORT}`;
export const CLOUD_RUN_WAHA_URL: string = (
  (import.meta as any)?.env?.VITE_DEFAULT_WAHA_URL || ''
).trim();

export const DEFAULT_BACKEND_PORT = 3030;
export const DEFAULT_BACKEND_URL = `http://127.0.0.1:${DEFAULT_BACKEND_PORT}`;
export const LOCAL_DESKTOP_BACKEND_URL = `http://127.0.0.1:${DEFAULT_BACKEND_PORT}`;

export const STORAGE_WAHA_CONFIG_KEY = 'catatan_waha_fonnte_config_v2';
// Legacy storage keys migrated seamlessly if present
const LEGACY_STORAGE_WA_GATEWAY_URL_KEY = 'catatan_wa_gateway_custom_url_v1';
const LEGACY_STORAGE_WAHA_SESSION_KEY = 'catatan_waha_session_name_v1';

export interface WahaConfig {
  baseUrl: string;
  apiKey: string;
  session: string;
  useProxy: boolean;
  backendUrl?: string;
  pairToken?: string;
  preferredEngine?: 'GOWS' | 'WEBJS' | 'NOWEB';
}

/**
 * Returns true if running inside a real Chrome Extension context (protocol chrome-extension:)
 */
export function isExtensionOrigin(): boolean {
  return typeof window !== 'undefined' && window.location?.protocol === 'chrome-extension:';
}

/**
 * Returns true when running inside the GoWa Studio Tauri Desktop App window.
 */
export function isDesktopTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

/**
 * Returns true when running on a static HTTPS web deployment
 * or inside the Chrome Extension runtime (without a companion localhost Express server).
 */
export function isOnlineStaticOrExtensionRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (isExtensionOrigin()) return true;
  if (isDesktopTauriRuntime()) return false;
  return (
    window.location?.protocol === 'https:' &&
    !['localhost', '127.0.0.1'].includes(window.location?.hostname || '')
  );
}

/**
 * Resolves the default WAHA Base URL: Local Desktop GOWS by default,
 * or optional VITE_DEFAULT_WAHA_URL when explicitly configured for hosted web builds.
 */
export function getDefaultWahaBaseUrl(): string {
  if (isDesktopTauriRuntime() || !CLOUD_RUN_WAHA_URL) {
    return LOCAL_DESKTOP_WAHA_URL;
  }
  return CLOUD_RUN_WAHA_URL;
}

export const DEFAULT_WAHA_CONFIG: WahaConfig = {
  baseUrl: getDefaultWahaBaseUrl(),
  apiKey: '',
  session: 'default',
  useProxy: false,
  preferredEngine: 'GOWS',
};

/**
 * Resolves the base API URL for backend note/schedule persistence & optional WAHA CORS proxy calls.
 */
export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  if (isExtensionOrigin()) {
    try {
      const raw = localStorage.getItem(STORAGE_WAHA_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.backendUrl === 'string' && parsed.backendUrl.trim()) {
          return parsed.backendUrl.trim().replace(/\/+$/, '');
        }
      }
    } catch {
      // ignore storage read error
    }
    return DEFAULT_BACKEND_URL;
  }
  if (isDesktopTauriRuntime() && !(window.location?.origin || '').includes('127.0.0.1')) {
    return LOCAL_DESKTOP_BACKEND_URL;
  }
  return '';
}

let cachedWahaConfig: WahaConfig | null = null;
let cachedWahaConfigRaw: string | null | undefined = undefined;

/**
 * Returns local YYYY-MM-DD date string (avoiding UTC day rollover drift).
 */
export function getLocalIsoDateStamp(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Normalizes a WAHA Base URL: trims whitespace, strips trailing slashes,
 * and removes an accidental trailing `/api` path segment so client requests
 * never double-prefix `/api/api/...`.
 */
export function normalizeWahaBaseUrl(rawUrl: string, fallback = getDefaultWahaBaseUrl()): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed.replace(/\/+$/, '').replace(/\/api$/i, '');
  return cleaned || fallback;
}

/**
 * Loads persisted WAHA configuration from localStorage (with raw-key cache).
 */
export function getWahaConfig(): WahaConfig {
  const fallbackBaseUrl = getDefaultWahaBaseUrl();
  if (typeof window === 'undefined') {
    return { ...DEFAULT_WAHA_CONFIG, baseUrl: fallbackBaseUrl };
  }

  try {
    const raw = localStorage.getItem(STORAGE_WAHA_CONFIG_KEY);
    if (raw !== null && raw === cachedWahaConfigRaw && cachedWahaConfig) {
      return { ...cachedWahaConfig };
    }

    if (raw) {
      const parsed = JSON.parse(raw);
      const resolved: WahaConfig = {
        baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? normalizeWahaBaseUrl(parsed.baseUrl, fallbackBaseUrl)
          : fallbackBaseUrl,
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
        session: typeof parsed.session === 'string' && parsed.session.trim()
          ? parsed.session.trim()
          : 'default',
        useProxy: Boolean(parsed.useProxy),
        ...(typeof parsed.backendUrl === 'string' && parsed.backendUrl.trim()
          ? { backendUrl: parsed.backendUrl.trim() }
          : {}),
        ...(typeof parsed.pairToken === 'string' && parsed.pairToken.trim()
          ? { pairToken: parsed.pairToken.trim() }
          : {}),
        ...(parsed.preferredEngine ? { preferredEngine: parsed.preferredEngine } : {}),
      };
      cachedWahaConfigRaw = raw;
      cachedWahaConfig = resolved;
      return { ...resolved };
    }

    // One-time migration from legacy keys if available
    const legacyUrl = localStorage.getItem(LEGACY_STORAGE_WA_GATEWAY_URL_KEY);
    const legacySession = localStorage.getItem(LEGACY_STORAGE_WAHA_SESSION_KEY);
    const migrated: WahaConfig = {
      baseUrl: legacyUrl && legacyUrl.trim() && legacyUrl.startsWith('http')
        ? normalizeWahaBaseUrl(legacyUrl, fallbackBaseUrl)
        : fallbackBaseUrl,
      apiKey: '',
      session: legacySession && legacySession.trim() ? legacySession.trim() : 'default',
      useProxy: false,
      preferredEngine: 'GOWS',
    };
    cachedWahaConfigRaw = null;
    cachedWahaConfig = migrated;
    return { ...migrated };
  } catch {
    return { ...DEFAULT_WAHA_CONFIG, baseUrl: fallbackBaseUrl };
  }
}

/**
 * Saves WAHA configuration to localStorage and returns the normalized config.
 */
export function saveWahaConfig(partial: Partial<WahaConfig>): WahaConfig {
  const current = getWahaConfig();
  const fallbackBaseUrl = getDefaultWahaBaseUrl();
  const nextBackendUrl =
    partial.backendUrl !== undefined ? partial.backendUrl.trim() : current.backendUrl;
  const nextPairToken =
    partial.pairToken !== undefined ? partial.pairToken.trim() : current.pairToken;
  const nextPreferredEngine =
    partial.preferredEngine !== undefined ? partial.preferredEngine : current.preferredEngine;

  const next: WahaConfig = {
    baseUrl: partial.baseUrl !== undefined
      ? normalizeWahaBaseUrl(partial.baseUrl, fallbackBaseUrl)
      : current.baseUrl,
    apiKey: partial.apiKey !== undefined ? partial.apiKey.trim() : current.apiKey,
    session: partial.session !== undefined ? (partial.session.trim() || 'default') : current.session,
    useProxy: partial.useProxy !== undefined ? Boolean(partial.useProxy) : current.useProxy,
    ...(nextBackendUrl ? { backendUrl: nextBackendUrl } : {}),
    ...(nextPairToken ? { pairToken: nextPairToken } : {}),
    ...(nextPreferredEngine ? { preferredEngine: nextPreferredEngine } : {}),
  };

  try {
    const serialized = JSON.stringify(next);
    localStorage.setItem(STORAGE_WAHA_CONFIG_KEY, serialized);
    cachedWahaConfigRaw = serialized;
    cachedWahaConfig = next;
  } catch {
    cachedWahaConfig = next;
  }
  return { ...next };
}

/**
 * Standardizes Indonesian & International WhatsApp telephone numbers:
 * - 081234567890 -> 6281234567890
 * - +62 812-3456-7890 -> 6281234567890
 * - 81234567890 -> 6281234567890
 */
export function cleanWhatsAppNumber(phone: string | number): string {
  if (!phone) return '';
  let str = String(phone).replace(/\D/g, '');
  if (str.startsWith('0')) {
    str = '62' + str.slice(1);
  } else if (str.startsWith('8')) {
    str = '62' + str;
  }
  return str;
}

/**
 * Formats a phone number or JID for WAHA standard chatId:
 * e.g. 6281234567890 -> 6281234567890@c.us
 * Keeps @c.us, @g.us, @lid, @newsletter, and status@broadcast suffixes intact,
 * and converts @s.whatsapp.net -> @c.us.
 */
export function formatWahaChatId(phone: string | number): string {
  const raw = String(phone).trim();
  if (
    raw === 'status@broadcast' ||
    raw.endsWith('@c.us') ||
    raw.endsWith('@g.us') ||
    raw.endsWith('@lid') ||
    raw.endsWith('@newsletter')
  ) {
    return raw;
  }
  if (raw.endsWith('@s.whatsapp.net')) {
    return raw.replace(/@s\.whatsapp\.net$/i, '@c.us');
  }
  const clean = cleanWhatsAppNumber(raw);
  return `${clean}@c.us`;
}

/**
 * Extracts readable phone digits from a WAHA chatId or phone string.
 */
export function extractPhoneFromChatId(chatId: string): string {
  return String(chatId || '').replace(/@(c\.us|g\.us|s\.whatsapp\.net|lid|newsletter|broadcast)$/i, '');
}

/**
 * Resolves a safe target identifier and readable display label from a WAHA contact,
 * preserving @lid / @g.us JIDs when a real phone number is absent.
 */
export function resolveWahaContactTarget(id: string, number?: string): {
  target: string;
  display: string;
} {
  const numDigits = cleanWhatsAppNumber(number || '');
  if (numDigits && numDigits.length >= 6) {
    return { target: numDigits, display: `+${numDigits}` };
  }
  const rawId = String(id || '').trim();
  if (rawId.endsWith('@lid') || rawId.endsWith('@g.us')) {
    return { target: rawId, display: rawId };
  }
  const stripped = extractPhoneFromChatId(rawId);
  const cleaned = cleanWhatsAppNumber(stripped);
  if (cleaned && cleaned.length >= 6) {
    return { target: cleaned, display: `+${cleaned}` };
  }
  return { target: rawId, display: rawId };
}

/**
 * Builds direct wa.me URL for 1-click fallback opening
 */
export function buildWhatsAppDirectUrl(phone: string | number, message: string): string {
  const clean = cleanWhatsAppNumber(phone);
  return `https://wa.me/${clean}?text=${encodeURIComponent(message)}`;
}
