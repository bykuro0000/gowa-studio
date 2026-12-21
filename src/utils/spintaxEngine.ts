/**
 * Spintax & Message Variation Utility for WAHA Broadcast
 */

const ID_DATE_FORMATTER = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' });
const INNERMOST_SPINTAX_REGEX = /\{([^{}]*\|[^{}]*)\}/g;

/**
 * Parses nested spintax strings:
 * e.g. "{Halo|Hai|{Selamat {pagi|siang}|Salam}} Kak {{nama}}"
 */
export function parseSpintax(template: string): string {
  if (!template) return '';
  let text = template;

  // Resolve nested spintax from innermost braces containing '|' outward
  for (let pass = 0; pass < 15; pass++) {
    let replaced = false;
    text = text.replace(INNERMOST_SPINTAX_REGEX, (_, match: string) => {
      replaced = true;
      const choices = match.split('|');
      const selected = choices[Math.floor(Math.random() * choices.length)];
      return selected ?? '';
    });
    if (!replaced) break;
  }

  return text;
}

/**
 * Injects invisible zero-width space characters (\u200B, \u200C, \u200D, \uFEFF)
 * at the end of the message so identical template payloads produce distinct hashes.
 */
export function injectZeroWidthSalt(text: string): string {
  if (!text) return '';
  const zeroChars = ['\u200B', '\u200C', '\u200D', '\uFEFF'];
  const saltLength = Math.floor(Math.random() * 5) + 3; // 3 to 7 characters
  let salt = '';
  for (let i = 0; i < saltLength; i++) {
    salt += zeroChars[Math.floor(Math.random() * zeroChars.length)];
  }
  return text + salt;
}

/**
 * Replaces dynamic variables: both {{variable}} and {variable} format.
 * Automatically injects dynamic time-of-day greeting for {{sapaan}} / {sapaan}.
 */
export function renderTemplateVariables(
  template: string,
  variables: Record<string, string | number | undefined | null>
): string {
  if (!template) return '';

  const now = new Date();
  const hour = now.getHours();
  let sapaan = 'malam';
  if (hour >= 4 && hour < 11) sapaan = 'pagi';
  else if (hour >= 11 && hour < 15) sapaan = 'siang';
  else if (hour >= 15 && hour < 18) sapaan = 'sore';

  const mergedVariables: Record<string, string> = {
    sapaan,
    jam: `${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    tanggal: ID_DATE_FORMATTER.format(now),
  };

  // Convert all input variable keys to lowercase for case-insensitive matching
  for (const [key, val] of Object.entries(variables)) {
    if (val !== undefined && val !== null) {
      mergedVariables[key.toLowerCase().trim()] = String(val).trim();
    }
  }

  // 1. Replace {{variable}} format
  let rendered = template.replace(/\{\{([^{}]+)\}\}/g, (fullMatch, varName: string) => {
    const key = varName.toLowerCase().trim();
    if (key in mergedVariables) {
      return mergedVariables[key];
    }
    return fullMatch;
  });

  // 2. Replace {variable} format (only if variable is a known variable key without pipes)
  rendered = rendered.replace(/\{([a-zA-Z0-9_-]+)\}/g, (fullMatch, varName: string) => {
    const key = varName.toLowerCase().trim();
    if (key in mergedVariables) {
      return mergedVariables[key];
    }
    return fullMatch;
  });

  return rendered;
}

/**
 * Complete message pipeline:
 * 1. Resolves dynamic variables
 * 2. Parses Spintax randomized variations
 * 3. Appends optional zero-width uniqueness salt
 */
export function buildProtectedWhatsAppMessage(
  template: string,
  variables: Record<string, string | number | undefined | null>,
  options: { enableSpintax?: boolean; enableZeroWidthSalt?: boolean } = {
    enableSpintax: true,
    enableZeroWidthSalt: true,
  }
): string {
  // 1. Substitute variables
  let msg = renderTemplateVariables(template, variables);

  // 2. Resolve spintax
  if (options.enableSpintax !== false) {
    msg = parseSpintax(msg);
  }

  // 3. Append zero-width uniqueness salt
  if (options.enableZeroWidthSalt !== false) {
    msg = injectZeroWidthSalt(msg);
  }

  return msg;
}

/**
 * Calculates adaptive human-like jitter delay between min and max seconds.
 * Adds a small sub-second variance for natural human dispatch intervals.
 */
export function calculateJitterDelay(minSeconds: number, maxSeconds: number): number {
  const safeMin = Math.max(1, minSeconds);
  const safeMax = Math.max(safeMin, maxSeconds);
  const baseVariance = safeMin + Math.random() * (safeMax - safeMin);
  const microJitter = (Math.random() - 0.5) * 0.8; // +/- 400ms micro-variance
  return Math.max(1000, Math.round((baseVariance + microJitter) * 1000));
}

/**
 * Extracts all unique placeholder variable names from a template:
 * e.g. "{{nama}} telah membayar {{tagihan}} untuk kelas {{kelas}}" -> ["nama", "tagihan", "kelas"]
 */
export function extractVariablesFromTemplate(template: string): string[] {
  if (!template) return [];
  const found = new Set<string>();

  // Scan {{var}}
  const doubleRegex = /\{\{([^{}]+)\}\}/g;
  let match;
  while ((match = doubleRegex.exec(template)) !== null) {
    if (match[1]) found.add(match[1].trim());
  }

  // Scan {var} (excluding spintax containing |)
  const singleRegex = /\{([a-zA-Z0-9_-]+)\}/g;
  while ((match = singleRegex.exec(template)) !== null) {
    if (match[1] && !match[1].includes('|')) found.add(match[1].trim());
  }

  return Array.from(found);
}

/**
 * Generates distinct spintax variations for live preview testing in the UI
 */
export function generateSpintaxSamples(
  template: string,
  sampleVariables: Record<string, string>,
  count: number = 3
): string[] {
  const samples: string[] = [];
  for (let i = 0; i < count; i++) {
    const res = buildProtectedWhatsAppMessage(template, sampleVariables, {
      enableSpintax: true,
      enableZeroWidthSalt: false, // leave salt out for preview readability
    });
    samples.push(res);
  }
  return samples;
}
