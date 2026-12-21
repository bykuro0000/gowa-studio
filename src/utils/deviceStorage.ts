import { AutoReplyRule } from '../types';
import { parseSpintax, injectZeroWidthSalt } from './spintaxEngine';
import { cleanWhatsAppNumber } from './apiConfig';
import { safeJsonParse } from './security';

const STORAGE_AUTOREPLY_KEY = 'catatan_waha_autoreply_rules_v2';
const MAX_REGEX_PATTERN_LENGTH = 200;
const MAX_REGEX_INPUT_LENGTH = 2000;

export const DEFAULT_AUTOREPLY_RULES: AutoReplyRule[] = [
  {
    id: 'rule-1',
    title: 'Sapaan Halo / Salam Masuk',
    triggerKeyword: 'halo,hai,assalamualaikum,pagi,siang,sore,malam,permisi',
    matchType: 'contains',
    replyMessage:
      '{Halo|Hai|Salam santun} {{nama}}!\nAda yang bisa kami bantu hari ini? Balas dengan kata kunci *jadwal* atau *info* untuk respon cepat.',
    scope: 'all',
    isActive: true,
    delaySeconds: 2,
    usageCount: 0,
    createdAt: Date.now(),
  },
  {
    id: 'rule-2',
    title: 'Info Jadwal & Sesi',
    triggerKeyword: 'jadwal,kelas,jam berapa,mapel,pengajar',
    matchType: 'contains',
    replyMessage:
      'Informasi Jadwal Aktif ({{jam}} WIB):\nSilakan cek jadwal atau hubungi admin kami untuk detail jam dan ruang belajar terkini.',
    scope: 'all',
    isActive: true,
    delaySeconds: 2,
    usageCount: 0,
    createdAt: Date.now(),
  },
  {
    id: 'rule-3',
    title: 'Balasan Default (Fallback)',
    triggerKeyword: '*',
    matchType: 'fallback',
    replyMessage:
      'Pesan Anda telah kami terima pada {{jam}} WIB. Admin akan segera membalas pesan Anda secepatnya.',
    scope: 'personal',
    isActive: false,
    delaySeconds: 3,
    usageCount: 0,
    createdAt: Date.now(),
  },
];

/**
 * Validates that a user-provided regex pattern is safe against catastrophic backtracking (ReDoS).
 */
export function isSafeRegexPattern(pattern: string): boolean {
  if (!pattern || typeof pattern !== 'string') return false;
  if (pattern.length > MAX_REGEX_PATTERN_LENGTH) return false;

  // Block nested quantifiers inside groups, e.g. (a+)+, (a*)*, ([a-z]+){2,}, (a|aa)+
  if (/\((?:[^()\\]|\\.)*[+*?{](?:[^()\\]|\\.)*\)\s*(?:[+*?]|\{\d+)/.test(pattern)) {
    return false;
  }
  // Block consecutive quantifiers (e.g. a++ or a**) outside escaped sequences
  if (/(^|[^\\])[+*]{2,}/.test(pattern)) {
    return false;
  }
  // Block backreferences which can trigger exponential matching
  if (/\\[1-9]/.test(pattern)) {
    return false;
  }
  // Block overly large {m,n} repetition bounds (> 100)
  const quantMatch = pattern.match(/\{(\d+)(?:,(\d*))?\}/g);
  if (quantMatch) {
    for (const q of quantMatch) {
      const nums = q.match(/\d+/g);
      if (nums && nums.some((n) => Number(n) > 100)) {
        return false;
      }
    }
  }

  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

export function loadAutoReplyRulesFromStorage(): AutoReplyRule[] {
  try {
    const raw = localStorage.getItem(STORAGE_AUTOREPLY_KEY);
    if (raw) {
      const parsed = safeJsonParse<AutoReplyRule[]>(raw, 2 * 1024 * 1024);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
    const legacyRaw = localStorage.getItem('catatan_wa_autoreply_rules_v1');
    if (legacyRaw) {
      const parsedLegacy = safeJsonParse<AutoReplyRule[]>(legacyRaw, 2 * 1024 * 1024);
      if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
        return parsedLegacy;
      }
    }
  } catch (err) {
    console.warn('Gagal membaca autoreply rules dari localStorage:', err);
  }
  return DEFAULT_AUTOREPLY_RULES;
}

export function saveAutoReplyRulesToStorage(rules: AutoReplyRule[]): void {
  try {
    localStorage.setItem(STORAGE_AUTOREPLY_KEY, JSON.stringify(rules));
  } catch (err) {
    console.error('Gagal menyimpan autoreply rules ke localStorage:', err);
  }
}

/**
 * Match incoming text against active auto-reply rules.
 */
export function matchAutoReplyRule(
  incomingText: string,
  isGroup: boolean,
  rules: AutoReplyRule[],
  sessionName?: string
): AutoReplyRule | null {
  if (!incomingText || typeof incomingText !== 'string') return null;

  const textLower = incomingText.trim().toLowerCase();
  const boundedText =
    incomingText.length > MAX_REGEX_INPUT_LENGTH
      ? incomingText.slice(0, MAX_REGEX_INPUT_LENGTH)
      : incomingText;

  const activeRules = rules.filter((r) => {
    if (!r.isActive) return false;
    if (sessionName && r.deviceId && r.deviceId !== 'all' && r.deviceId !== sessionName) {
      return false;
    }
    if (isGroup && r.scope === 'personal') return false;
    if (!isGroup && r.scope === 'group') return false;
    return true;
  });

  for (const rule of activeRules) {
    if (rule.matchType === 'fallback') continue;

    if (rule.matchType === 'regex') {
      if (!isSafeRegexPattern(rule.triggerKeyword)) continue;
      try {
        const rx = new RegExp(rule.triggerKeyword, 'i');
        if (rx.test(boundedText)) return rule;
      } catch {}
      continue;
    }

    const keywords = rule.triggerKeyword
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    if (rule.matchType === 'exact') {
      if (keywords.some((kw) => textLower === kw)) return rule;
    } else if (rule.matchType === 'starts_with') {
      if (keywords.some((kw) => textLower.startsWith(kw))) return rule;
    } else if (rule.matchType === 'contains') {
      if (keywords.some((kw) => textLower.includes(kw))) return rule;
    }
  }

  return activeRules.find((r) => r.matchType === 'fallback') || null;
}

/**
 * Generate parsed auto-reply text resolving Spintax and dynamic variables.
 */
export function evaluateAutoReplyMessage(
  rule: AutoReplyRule,
  senderNumber: string,
  senderName?: string
): string {
  let template = rule.replyMessage || '';

  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const dateStr = now.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const cleanNum = cleanWhatsAppNumber(senderNumber);
  const name = senderName?.trim() || `Kak (${cleanNum.slice(-4)})`;

  template = template
    .replace(/\{\{nama\}\}/gi, name)
    .replace(/\{\{name\}\}/gi, name)
    .replace(/\{\{pengirim\}\}/gi, name)
    .replace(/\{\{nomor\}\}/gi, cleanNum)
    .replace(/\{\{phone\}\}/gi, cleanNum)
    .replace(/\{\{jam\}\}/gi, timeStr)
    .replace(/\{\{waktu\}\}/gi, timeStr)
    .replace(/\{\{tanggal\}\}/gi, dateStr);

  template = parseSpintax(template);
  template = injectZeroWidthSalt(template);

  return template;
}
