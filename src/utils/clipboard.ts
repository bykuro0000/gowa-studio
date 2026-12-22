import { sanitizeString } from './security';

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      console.warn('Clipboard API write failed, trying fallback...', err);
    }
  }

  let textArea: HTMLTextAreaElement | null = null;
  try {
    textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.setAttribute('readonly', '');
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    textArea.style.top = '-999999px';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    return document.execCommand('copy');
  } catch (err) {
    console.error('Fallback copy failed:', err);
    return false;
  } finally {
    if (textArea && textArea.parentNode) {
      textArea.parentNode.removeChild(textArea);
    }
  }
}

interface ChromePermissionsApi {
  contains?: (query: { permissions: string[] }) => Promise<boolean>;
  request?: (query: { permissions: string[] }) => Promise<boolean>;
}

function getExtensionPermissionsApi(): ChromePermissionsApi | null {
  if (typeof window === 'undefined') return null;
  const chromeGlobal = (
    window as unknown as {
      chrome?: {
        runtime?: { id?: string };
        permissions?: ChromePermissionsApi;
      };
    }
  ).chrome;
  if (!chromeGlobal?.runtime?.id || !chromeGlobal.permissions) return null;
  return chromeGlobal.permissions;
}

async function requestExtensionClipboardRead(extPerms: ChromePermissionsApi | null): Promise<boolean> {
  if (!extPerms?.request) return false;
  try {
    return Boolean(await extPerms.request({ permissions: ['clipboardRead'] }));
  } catch (err) {
    console.warn('Optional clipboardRead permission request failed:', err);
    return false;
  }
}

export async function readTextFromClipboard(): Promise<{ success: boolean; text: string; error?: string }> {
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    return {
      success: false,
      text: '',
      error: 'Fitur baca clipboard otomatis tidak tersedia. Gunakan tombol keyboard Ctrl+V / Cmd+V.',
    };
  }

  const extPerms = getExtensionPermissionsApi();
  let requestedExtPerm = false;
  let extPermDenied = false;

  // In Chrome Extension mode, gracefully request optional clipboardRead permission when not granted yet.
  if (extPerms?.contains) {
    let hasClipboardRead = false;
    try {
      hasClipboardRead = Boolean(await extPerms.contains({ permissions: ['clipboardRead'] }));
    } catch {
      hasClipboardRead = false;
    }

    if (!hasClipboardRead && extPerms.request) {
      requestedExtPerm = true;
      const granted = await requestExtensionClipboardRead(extPerms);
      if (!granted) {
        extPermDenied = true;
      }
    }
  }

  try {
    const raw = await navigator.clipboard.readText();
    const sanitized = sanitizeString(raw, 50000);
    return { success: true, text: sanitized };
  } catch (err) {
    if (extPerms?.request && !requestedExtPerm) {
      requestedExtPerm = true;
      const granted = await requestExtensionClipboardRead(extPerms);
      if (granted) {
        try {
          if (typeof window !== 'undefined' && typeof window.focus === 'function') {
            window.focus();
          }
          const retryRaw = await navigator.clipboard.readText();
          const sanitized = sanitizeString(retryRaw, 50000);
          return { success: true, text: sanitized };
        } catch (retryErr) {
          console.warn('Clipboard readText retry failed after granting permission:', retryErr);
        }
      } else {
        extPermDenied = true;
      }
    } else if (requestedExtPerm && !extPermDenied) {
      try {
        if (typeof window !== 'undefined' && typeof window.focus === 'function') {
          window.focus();
        }
        const retryRaw = await navigator.clipboard.readText();
        const sanitized = sanitizeString(retryRaw, 50000);
        return { success: true, text: sanitized };
      } catch (retryErr) {
        console.warn('Clipboard readText retry failed after permission prompt:', retryErr);
      }
    }

    console.warn('Clipboard readText failed or permission denied:', err);
    return {
      success: false,
      text: '',
      error: extPermDenied
        ? 'Izin membaca clipboard ("clipboardRead") ditolak. Klik tombol tempel lagi untuk mengizinkan atau gunakan pintasan keyboard (Ctrl+V / Cmd+V).'
        : 'Izin membaca clipboard ditolak atau tidak didukung di browser ini. Anda juga dapat menggunakan pintasan keyboard (Ctrl+V / Cmd+V).',
    };
  }
}
