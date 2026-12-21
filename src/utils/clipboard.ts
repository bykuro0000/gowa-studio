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

export async function readTextFromClipboard(): Promise<{ success: boolean; text: string; error?: string }> {
  if (navigator.clipboard && navigator.clipboard.readText) {
    try {
      const raw = await navigator.clipboard.readText();
      const sanitized = sanitizeString(raw, 50000);
      return { success: true, text: sanitized };
    } catch (err) {
      console.warn('Clipboard readText failed or permission denied:', err);
      return {
        success: false,
        text: '',
        error:
          'Izin membaca clipboard ditolak atau tidak didukung di browser ini. Anda juga dapat menggunakan pintasan keyboard (Ctrl+V / Cmd+V).',
      };
    }
  }
  return {
    success: false,
    text: '',
    error: 'Fitur baca clipboard otomatis tidak tersedia. Gunakan tombol keyboard Ctrl+V / Cmd+V.',
  };
}
