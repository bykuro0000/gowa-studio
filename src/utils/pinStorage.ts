import { getApiBaseUrl } from './apiConfig';
import { shouldProbeNotesBackend } from './storage';

// PIN Storage & Verification Utility
// Default PIN is 123456 (6-digit numeric PIN)

declare const chrome: any;

export const STORAGE_PIN_KEY = 'catatan_app_pin_v1';
export const STORAGE_UNLOCKED_KEY = 'catatan_app_unlocked_v1';
const STORAGE_PIN_LOCKOUT_KEY = 'catatan_pin_lockout_v1';
export const DEFAULT_PIN = '123456';
export const PIN_MAX_FAILED_ATTEMPTS = 5;
export const PIN_LOCKOUT_DURATION_MS = 60_000;

export interface PinLockoutState {
  locked: boolean;
  remainingMs: number;
  failedAttempts: number;
}

let serverPinUpdateSupported: boolean | null = null;

// Synchronize stored PIN from chrome.storage.local if available in extension environment
export async function syncPinFromExtensionStorage(): Promise<string> {
  if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([STORAGE_PIN_KEY], (res: any) => {
          const extPin = res?.[STORAGE_PIN_KEY];
          if (typeof extPin === 'string' && /^\d{6}$/.test(extPin)) {
            try {
              localStorage.setItem(STORAGE_PIN_KEY, extPin);
            } catch {}
            resolve(extPin);
            return;
          }
          resolve(getStoredPin());
        });
      } catch {
        resolve(getStoredPin());
      }
    });
  }
  return getStoredPin();
}

void syncPinFromExtensionStorage();

/**
 * Get current stored 6-digit PIN. Defaults to '123456'
 */
export function getStoredPin(): string {
  try {
    const saved = localStorage.getItem(STORAGE_PIN_KEY);
    if (saved && /^\d{6}$/.test(saved)) {
      return saved;
    }
  } catch (err) {
    console.warn('Gagal membaca PIN dari localStorage:', err);
  }
  return DEFAULT_PIN;
}

/**
 * Save new 6-digit PIN
 */
export function saveStoredPin(newPin: string, oldPin?: string): boolean {
  if (!/^\d{6}$/.test(newPin)) {
    return false;
  }
  try {
    const prevPin = oldPin ?? getStoredPin();
    localStorage.setItem(STORAGE_PIN_KEY, newPin);
    if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
      chrome.storage.local.set({ [STORAGE_PIN_KEY]: newPin });
    }

    if (shouldProbeNotesBackend() && serverPinUpdateSupported !== false) {
      const apiBase = getApiBaseUrl();
      fetch(`${apiBase}/api/auth/pin/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldPin: prevPin, newPin }),
        signal: AbortSignal.timeout(5000),
      })
        .then((resp) => {
          const ct = (resp.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html') || resp.status === 404 || resp.status === 405) {
            serverPinUpdateSupported = false;
          }
        })
        .catch(() => {});
    }
    return true;
  } catch (err) {
    console.warn('Gagal menyimpan PIN:', err);
    return false;
  }
}

/**
 * Constant-time string comparison for short secrets like PINs.
 */
function constantTimePinEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Reads current session-scoped PIN brute-force lockout state.
 */
export function getPinLockoutState(now = Date.now()): PinLockoutState {
  try {
    const raw = sessionStorage.getItem(STORAGE_PIN_LOCKOUT_KEY);
    if (!raw) return { locked: false, remainingMs: 0, failedAttempts: 0 };
    const parsed = JSON.parse(raw) as { failedAttempts?: number; lockedUntil?: number };
    const failedAttempts = Number(parsed?.failedAttempts) || 0;
    const lockedUntil = Number(parsed?.lockedUntil) || 0;
    if (lockedUntil > now) {
      return { locked: true, remainingMs: lockedUntil - now, failedAttempts };
    }
    if (lockedUntil > 0 && lockedUntil <= now) {
      sessionStorage.removeItem(STORAGE_PIN_LOCKOUT_KEY);
      return { locked: false, remainingMs: 0, failedAttempts: 0 };
    }
    return { locked: false, remainingMs: 0, failedAttempts };
  } catch {
    return { locked: false, remainingMs: 0, failedAttempts: 0 };
  }
}

export function resetPinLockout(): void {
  try {
    sessionStorage.removeItem(STORAGE_PIN_LOCKOUT_KEY);
  } catch {}
}

/**
 * Records a PIN attempt and engages a temporary lockout after consecutive failures.
 */
export function recordPinAttempt(success: boolean, now = Date.now()): PinLockoutState {
  if (success) {
    resetPinLockout();
    return { locked: false, remainingMs: 0, failedAttempts: 0 };
  }
  const current = getPinLockoutState(now);
  if (current.locked) return current;

  const failedAttempts = current.failedAttempts + 1;
  const locked = failedAttempts >= PIN_MAX_FAILED_ATTEMPTS;
  const lockedUntil = locked ? now + PIN_LOCKOUT_DURATION_MS : 0;
  try {
    sessionStorage.setItem(
      STORAGE_PIN_LOCKOUT_KEY,
      JSON.stringify({ failedAttempts, lockedUntil })
    );
  } catch {}
  return {
    locked,
    remainingMs: locked ? PIN_LOCKOUT_DURATION_MS : 0,
    failedAttempts,
  };
}

/**
 * Verify whether input matches stored PIN
 */
export function verifyPin(inputPin: string): boolean {
  const currentPin = getStoredPin();
  return constantTimePinEqual(String(inputPin ?? ''), currentPin);
}

/**
 * Verifies PIN while enforcing session-scoped brute-force lockout protection.
 */
export function verifyPinWithLockout(inputPin: string): {
  valid: boolean;
  lockout: PinLockoutState;
} {
  const preState = getPinLockoutState();
  if (preState.locked) {
    return { valid: false, lockout: preState };
  }
  const valid = verifyPin(inputPin);
  const lockout = recordPinAttempt(valid);
  return { valid, lockout };
}

/**
 * Check if the application is currently unlocked in this session
 */
export function isAppUnlocked(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_UNLOCKED_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Set application unlocked status (session-scoped so lock re-engages on fresh browser sessions)
 */
export function setAppUnlocked(unlocked: boolean): void {
  try {
    // Clean any legacy persistent localStorage unlock flag
    try {
      localStorage.removeItem(STORAGE_UNLOCKED_KEY);
    } catch {}

    if (unlocked) {
      sessionStorage.setItem(STORAGE_UNLOCKED_KEY, 'true');
    } else {
      sessionStorage.removeItem(STORAGE_UNLOCKED_KEY);
      if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
        chrome.storage.local.remove([STORAGE_UNLOCKED_KEY]);
      }
    }
  } catch (err) {
    console.warn('Gagal mengubah status unlocked:', err);
  }
}

/**
 * Reset PIN back to default (123456)
 */
export function resetPinToDefault(): void {
  saveStoredPin(DEFAULT_PIN);
}
