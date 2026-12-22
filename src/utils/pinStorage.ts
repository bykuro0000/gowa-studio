import { getApiBaseUrl } from './apiConfig';
import { shouldProbeNotesBackend } from './storage';

// PIN Storage & Verification Utility
// Default PIN is 123456 (6-digit numeric PIN)
// Stored locally and in chrome.storage.local strictly as salted iterated SHA-256 digests:
//   sha256$<32-hex-salt>$<64-hex-hash>

declare const chrome: any;

export const STORAGE_PIN_KEY = 'catatan_app_pin_v1';
export const STORAGE_UNLOCKED_KEY = 'catatan_app_unlocked_v1';
const STORAGE_PIN_LOCKOUT_KEY = 'catatan_pin_lockout_v1';
export const DEFAULT_PIN = '123456';
export const PIN_MAX_FAILED_ATTEMPTS = 5;
export const PIN_LOCKOUT_DURATION_MS = 60_000;
export const PIN_HASH_ITERATIONS = 2000;

const PIN_PLAIN_REGEX = /^\d{6}$/;
const PIN_HASH_REGEX = /^sha256\$([0-9a-f]{32})\$([0-9a-f]{64})$/;
const PIN_SALT_HEX_REGEX = /^[0-9a-f]{32}$/;

export interface PinLockoutState {
  locked: boolean;
  remainingMs: number;
  failedAttempts: number;
}

let serverPinUpdateSupported: boolean | null = null;

// FIPS 180-4 SHA-256 round constants
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function utf8ToBytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(++i);
      code = 0x10000 + (((code - 0xd800) << 10) | (next - 0xdc00));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Synchronous, zero-dependency pure-TypeScript SHA-256 (FIPS 180-4).
 */
function sha256Bytes(data: Uint8Array, out?: Uint8Array, schedule?: Uint32Array): Uint8Array {
  const len = data.length;
  const paddedLen = (len + 9 + 63) & ~63;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[len] = 0x80;

  // 64-bit big-endian bit length
  const bitLenHigh = Math.floor(len / 0x20000000);
  const bitLenLow = (len << 3) >>> 0;
  padded[paddedLen - 8] = (bitLenHigh >>> 24) & 0xff;
  padded[paddedLen - 7] = (bitLenHigh >>> 16) & 0xff;
  padded[paddedLen - 6] = (bitLenHigh >>> 8) & 0xff;
  padded[paddedLen - 5] = bitLenHigh & 0xff;
  padded[paddedLen - 4] = (bitLenLow >>> 24) & 0xff;
  padded[paddedLen - 3] = (bitLenLow >>> 16) & 0xff;
  padded[paddedLen - 2] = (bitLenLow >>> 8) & 0xff;
  padded[paddedLen - 1] = bitLenLow & 0xff;

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = schedule ?? new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] =
        ((padded[j] << 24) |
          (padded[j + 1] << 16) |
          (padded[j + 2] << 8) |
          padded[j + 3]) >>>
        0;
    }
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const s0 = (rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3)) >>> 0;
      const s1 = (rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = (rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const digest = out ?? new Uint8Array(32);
  const state = [h0, h1, h2, h3, h4, h5, h6, h7];
  for (let i = 0; i < 8; i++) {
    const word = state[i];
    const j = i * 4;
    digest[j] = (word >>> 24) & 0xff;
    digest[j + 1] = (word >>> 16) & 0xff;
    digest[j + 2] = (word >>> 8) & 0xff;
    digest[j + 3] = word & 0xff;
  }
  return digest;
}

function generateSaltHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  const cryptoObj = typeof globalThis !== 'undefined' ? (globalThis as any).crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    let seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    for (let i = 0; i < byteLength; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      bytes[i] = ((seed >>> 24) ^ Math.floor(Math.random() * 256)) & 0xff;
    }
  }
  return bytesToHex(bytes);
}

/**
 * Checks whether a value is already a valid salted SHA-256 PIN digest.
 */
export function isHashedPin(value: unknown): value is string {
  return typeof value === 'string' && PIN_HASH_REGEX.test(value);
}

/**
 * Derives a salted iterated SHA-256 PIN digest formatted as:
 *   sha256$<32-hex-salt>$<64-hex-hash>
 */
export function hashPin(pin: string, saltHex?: string): string {
  const resolvedSalt =
    typeof saltHex === 'string' && PIN_SALT_HEX_REGEX.test(saltHex)
      ? saltHex
      : generateSaltHex(16);
  const saltBytes = hexToBytes(resolvedSalt);
  const schedule = new Uint32Array(64);
  const initialBytes = utf8ToBytes(`gowa-pin-v1:${resolvedSalt}:${pin}`);
  const digest = sha256Bytes(initialBytes, undefined, schedule);
  const roundInput = new Uint8Array(32 + saltBytes.length);
  roundInput.set(saltBytes, 32);

  for (let i = 1; i < PIN_HASH_ITERATIONS; i++) {
    roundInput.set(digest, 0);
    sha256Bytes(roundInput, digest, schedule);
  }
  return `sha256$${resolvedSalt}$${bytesToHex(digest)}`;
}

function writePinDigestToLocalStorage(digest: string): void {
  if (!isHashedPin(digest)) return;
  try {
    localStorage.setItem(STORAGE_PIN_KEY, digest);
  } catch {}
}

function writePinDigestToExtensionStorage(digest: string): void {
  if (!isHashedPin(digest)) return;
  if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
    try {
      const maybePromise = chrome.storage.local.set({ [STORAGE_PIN_KEY]: digest });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {}
  }
}

function persistPinDigest(digest: string): void {
  if (!isHashedPin(digest)) return;
  writePinDigestToLocalStorage(digest);
  writePinDigestToExtensionStorage(digest);
}

/**
 * Reads the stored salted PIN digest from localStorage.
 * Transparently migrates any legacy plaintext 6-digit PIN in place to sha256$<salt>$<hash>.
 * Returns null if no custom PIN is configured (meaning DEFAULT_PIN applies).
 */
export function getStoredPinHash(): string | null {
  try {
    const saved = localStorage.getItem(STORAGE_PIN_KEY);
    if (!saved) {
      return null;
    }
    if (isHashedPin(saved)) {
      return saved;
    }
    if (PIN_PLAIN_REGEX.test(saved)) {
      const migrated = hashPin(saved);
      persistPinDigest(migrated);
      return migrated;
    }
  } catch (err) {
    console.warn('Gagal membaca PIN dari localStorage:', err);
  }
  return null;
}

/**
 * Synchronize stored PIN digest from chrome.storage.local if available in extension environment.
 * Transparently migrates legacy plaintext 6-digit PINs found in either store into salted SHA-256 hashes.
 */
export async function syncPinFromExtensionStorage(): Promise<string | null> {
  if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([STORAGE_PIN_KEY], (res: any) => {
          const extPin = res?.[STORAGE_PIN_KEY];
          if (isHashedPin(extPin)) {
            writePinDigestToLocalStorage(extPin);
            resolve(extPin);
            return;
          }
          if (typeof extPin === 'string' && PIN_PLAIN_REGEX.test(extPin)) {
            const migrated = hashPin(extPin);
            persistPinDigest(migrated);
            resolve(migrated);
            return;
          }
          const localDigest = getStoredPinHash();
          if (localDigest) {
            writePinDigestToExtensionStorage(localDigest);
          }
          resolve(localDigest);
        });
      } catch {
        resolve(getStoredPinHash());
      }
    });
  }
  return getStoredPinHash();
}

void syncPinFromExtensionStorage();

/**
 * Save new 6-digit PIN as a salted iterated SHA-256 digest (never persists plaintext).
 */
export function saveStoredPin(newPin: string, oldPin?: string): boolean {
  if (!PIN_PLAIN_REGEX.test(newPin)) {
    return false;
  }
  try {
    const resolvedOldPin =
      typeof oldPin === 'string' && PIN_PLAIN_REGEX.test(oldPin)
        ? oldPin
        : isUsingDefaultPin()
        ? DEFAULT_PIN
        : undefined;

    const digest = hashPin(newPin);
    localStorage.setItem(STORAGE_PIN_KEY, digest);
    writePinDigestToExtensionStorage(digest);
    resetPinLockout();

    if (resolvedOldPin && serverPinUpdateSupported !== false) {
      let canProbe = false;
      try {
        canProbe = shouldProbeNotesBackend();
      } catch {
        canProbe = false;
      }
      if (canProbe) {
        const apiBase = getApiBaseUrl();
        fetch(`${apiBase}/api/auth/pin/update`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oldPin: resolvedOldPin, newPin }),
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
    }
    return true;
  } catch (err) {
    console.warn('Gagal menyimpan PIN:', err);
    return false;
  }
}

/**
 * Constant-time string comparison for short secrets and digests.
 */
export function constantTimePinEqual(a: string, b: string): boolean {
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
 * Verify whether input matches stored PIN digest (or DEFAULT_PIN when unset).
 * Transparently migrates any legacy plaintext PIN in localStorage before verifying.
 */
export function verifyPin(inputPin: string): boolean {
  const candidate = String(inputPin ?? '');
  const storedDigest = getStoredPinHash();
  if (!storedDigest) {
    return constantTimePinEqual(candidate, DEFAULT_PIN);
  }
  const match = PIN_HASH_REGEX.exec(storedDigest);
  if (!match) {
    return false;
  }
  const computedDigest = hashPin(candidate, match[1]);
  return constantTimePinEqual(computedDigest, storedDigest);
}

/**
 * Returns true if the active PIN matches DEFAULT_PIN ('123456').
 */
export function isUsingDefaultPin(): boolean {
  return verifyPin(DEFAULT_PIN);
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
 * Reset PIN back to default (123456), stored as a salted SHA-256 digest.
 */
export function resetPinToDefault(currentPin?: string): void {
  saveStoredPin(DEFAULT_PIN, currentPin);
}
