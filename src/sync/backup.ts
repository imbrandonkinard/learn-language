import type { AppData } from '@/src/domain/types';

const MAX_REVIEWS = 5000;

export function serializeBackup(data: AppData): string {
  return JSON.stringify(data, null, 2);
}

/** Validate an already-parsed JSON object (e.g. Supabase jsonb). Throws if unusable. */
export function parseBackupObject(parsed: unknown): AppData {
  if (!parsed || typeof parsed !== 'object') throw new Error('Backup must be an object.');
  const o = parsed as Record<string, unknown>;
  const v = o.version;
  if (v !== 1 && v !== 2) throw new Error(`Unsupported backup version (expected 1 or 2, got ${String(v)}).`);
  if (!Array.isArray(o.decks)) throw new Error('Backup missing decks array.');
  if (!Array.isArray(o.cards)) throw new Error('Backup missing cards array.');
  if (!Array.isArray(o.reviews)) throw new Error('Backup missing reviews array.');

  if (v === 2) {
    const sv = o.sourceVideos;
    return {
      version: 2,
      decks: o.decks as AppData['decks'],
      cards: o.cards as AppData['cards'],
      reviews: (o.reviews as AppData['reviews']).slice(0, MAX_REVIEWS),
      sourceVideos: Array.isArray(sv) ? (sv as AppData['sourceVideos']) : [],
      teachingTexts: Array.isArray(o.teachingTexts) ? (o.teachingTexts as AppData['teachingTexts']) : [],
      teachingEntries: Array.isArray(o.teachingEntries)
        ? (o.teachingEntries as AppData['teachingEntries'])
        : [],
      teachingWordStudies: Array.isArray(o.teachingWordStudies)
        ? (o.teachingWordStudies as AppData['teachingWordStudies'])
        : [],
    };
  }

  return {
    version: 2,
    decks: o.decks as AppData['decks'],
    cards: o.cards as AppData['cards'],
    reviews: (o.reviews as AppData['reviews']).slice(0, MAX_REVIEWS),
    sourceVideos: [],
    teachingTexts: [],
    teachingEntries: [],
    teachingWordStudies: [],
  };
}

/** Validate backup JSON; throws if unusable. */
export function parseBackupJson(raw: string): AppData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Not valid JSON.');
  }
  return parseBackupObject(parsed);
}
