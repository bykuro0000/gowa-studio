import { Note } from '../types';

/**
 * High-performance search and indexing engine for notes.
 * Provides normalized tokenization, reference-aware cached inverted index,
 * bounded prefix indexing, and AND-based multi-word relevance scoring.
 */

const MAX_PREFIX_LEN = 24;
const MAX_TOKEN_LEN_FOR_PREFIX = 64;

interface IndexedNoteEntry {
  note: Note;
  lowerTitle: string;
  lowerContent: string;
  lowerTag: string;
}

interface CachedIndex {
  notesRef: Note[];
  notesLength: number;
  tokenMap: Map<string, Set<string>>;
  entriesMap: Map<string, IndexedNoteEntry>;
  lastUpdated: number;
}

let cache: CachedIndex | null = null;

function normalizeSearchText(text: string): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function tokenize(text: string): string[] {
  if (!text) return [];
  return normalizeSearchText(text)
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

/**
 * Builds or refreshes the in-memory inverted search index.
 */
export function buildSearchIndex(notes: Note[]): void {
  const tokenMap = new Map<string, Set<string>>();
  const entriesMap = new Map<string, IndexedNoteEntry>();

  for (const note of notes) {
    const lowerTitle = normalizeSearchText(note.title || '');
    const lowerContent = normalizeSearchText(note.content || '');
    const lowerTag = normalizeSearchText(note.tag || '');
    entriesMap.set(note.id, { note, lowerTitle, lowerContent, lowerTag });

    const textPool = `${note.title} ${note.content} ${note.tag}`;
    const tokens = tokenize(textPool);

    for (const token of tokens) {
      if (!tokenMap.has(token)) {
        tokenMap.set(token, new Set());
      }
      tokenMap.get(token)!.add(note.id);

      if (token.length <= MAX_TOKEN_LEN_FOR_PREFIX) {
        const prefixLimit = Math.min(token.length, MAX_PREFIX_LEN);
        for (let i = 2; i < prefixLimit; i++) {
          const prefix = token.slice(0, i);
          if (!tokenMap.has(prefix)) {
            tokenMap.set(prefix, new Set());
          }
          tokenMap.get(prefix)!.add(note.id);
        }
      }
    }
  }

  cache = {
    notesRef: notes,
    notesLength: notes.length,
    tokenMap,
    entriesMap,
    lastUpdated: Date.now(),
  };
}

/**
 * Performs fast search using indexed tokens with AND-matching across query terms
 * and relevance scoring.
 */
export function fastSearchNotes(notes: Note[], query: string): Note[] {
  const trimmed = query.trim();
  if (!trimmed) return notes;

  const queryTokens = Array.from(new Set(tokenize(trimmed)));
  if (queryTokens.length === 0) return notes;

  if (!cache || cache.notesRef !== notes || cache.notesLength !== notes.length) {
    buildSearchIndex(notes);
  }

  const { tokenMap, entriesMap } = cache!;
  const noteScores = new Map<string, number>();
  const noteMatchCounts = new Map<string, number>();

  for (const qToken of queryTokens) {
    const matchedIds = tokenMap.get(qToken);
    if (matchedIds) {
      for (const id of matchedIds) {
        const entry = entriesMap.get(id);
        if (!entry) continue;

        let bonus = 1;
        if (entry.lowerTitle.includes(qToken)) bonus += 3;
        if (entry.lowerTag === qToken) bonus += 2;

        noteScores.set(id, (noteScores.get(id) || 0) + bonus);
        noteMatchCounts.set(id, (noteMatchCounts.get(id) || 0) + 1);
      }
    } else {
      for (const [id, entry] of entriesMap.entries()) {
        if (entry.lowerTitle.includes(qToken) || entry.lowerContent.includes(qToken) || entry.lowerTag.includes(qToken)) {
          noteScores.set(id, (noteScores.get(id) || 0) + 1);
          noteMatchCounts.set(id, (noteMatchCounts.get(id) || 0) + 1);
        }
      }
    }
  }

  const requiredMatches = queryTokens.length;
  const normalizedPhrase = queryTokens.length > 1 ? queryTokens.join(' ') : '';
  const matchedNotes: { note: Note; score: number }[] = [];

  for (const [id, count] of noteMatchCounts.entries()) {
    if (count < requiredMatches) continue;
    const entry = entriesMap.get(id);
    if (!entry) continue;
    let totalScore = noteScores.get(id) || 0;
    if (normalizedPhrase) {
      if (entry.lowerTitle.includes(normalizedPhrase)) totalScore += 5;
      else if (entry.lowerContent.includes(normalizedPhrase)) totalScore += 2;
    }
    matchedNotes.push({ note: entry.note, score: totalScore });
  }

  matchedNotes.sort((a, b) => b.score - a.score);
  return matchedNotes.map((entry) => entry.note);
}
