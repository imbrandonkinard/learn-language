import { normalizeTagKey } from '@/src/domain/cardTags';
import { takeDayKey } from '@/src/domain/pronunciationDay';
import { isWordTagKey, sortCardsByLessonProgression } from '@/src/domain/wordTags';
import type { Card, CardPronunciationTake, Deck } from '@/src/domain/types';

/** One active take per calendar day (matches recorder UI). */
function dedupeActiveByDay(takes: CardPronunciationTake[]): CardPronunciationTake[] {
  const byDay = new Map<string, CardPronunciationTake>();
  for (const t of takes) {
    if (t.deletedAt) continue;
    const k = takeDayKey(t);
    const prev = byDay.get(k);
    if (!prev || t.recordedAt > prev.recordedAt) byDay.set(k, t);
  }
  return [...byDay.values()];
}

export type VocabTagSummary = {
  key: string;
  /** First spelling seen for this key (for display). */
  display: string;
  cardCount: number;
  pronunciationClipCount: number;
};

export function buildVocabTagSummaries(cards: Card[]): VocabTagSummary[] {
  const map = new Map<string, { display: string; cardIds: Set<string>; clips: number }>();

  for (const c of cards) {
    const clipCount = dedupeActiveByDay(c.pronunciationTakes ?? []).length;
    const countedKeysOnCard = new Set<string>();
    for (const raw of c.tags ?? []) {
      const key = normalizeTagKey(raw);
      if (!key) continue;
      let row = map.get(key);
      if (!row) {
        row = { display: raw.trim(), cardIds: new Set(), clips: 0 };
        map.set(key, row);
      }
      row.cardIds.add(c.id);
      if (!countedKeysOnCard.has(key)) {
        countedKeysOnCard.add(key);
        if (clipCount) row.clips += clipCount;
      }
    }
  }

  const list: VocabTagSummary[] = [...map.entries()].map(([key, row]) => ({
    key,
    display: row.display,
    cardCount: row.cardIds.size,
    pronunciationClipCount: row.clips,
  }));

  return list.sort((a, b) => a.display.localeCompare(b.display, undefined, { sensitivity: 'base' }));
}

export type TaggedClipRow = {
  take: CardPronunciationTake;
  cardId: string;
  cardFront: string;
  deckId: string;
  deckName: string;
  recordedAt: number;
  dayKey: string;
};

/** All saved pronunciation clips from cards that carry this tag, newest first. */
export function clipsForTagKey(tagKey: string, cards: Card[], decks: Deck[]): TaggedClipRow[] {
  const tk = normalizeTagKey(tagKey);
  const deckName = new Map(decks.map((d) => [d.id, d.name]));
  const rows: TaggedClipRow[] = [];

  for (const c of cards) {
    const hasTag = (c.tags ?? []).some((t) => normalizeTagKey(t) === tk);
    if (!hasTag) continue;

    const active = dedupeActiveByDay(c.pronunciationTakes ?? []);
    for (const take of active) {
      rows.push({
        take,
        cardId: c.id,
        cardFront: c.front,
        deckId: c.deckId,
        deckName: deckName.get(c.deckId) ?? 'Deck',
        recordedAt: take.recordedAt,
        dayKey: takeDayKey(take),
      });
    }
  }

  return rows.sort((a, b) => b.recordedAt - a.recordedAt);
}

export type TaggedCardSummary = {
  card: Card;
  deckName: string;
  clipCount: number;
};

export function cardsForTagKey(tagKey: string, cards: Card[], decks: Deck[]): TaggedCardSummary[] {
  const tk = normalizeTagKey(tagKey);
  const deckName = new Map(decks.map((d) => [d.id, d.name]));
  const out: TaggedCardSummary[] = [];

  for (const c of cards) {
    const hasTag = (c.tags ?? []).some((t) => normalizeTagKey(t) === tk);
    if (!hasTag) continue;
    const clipCount = dedupeActiveByDay(c.pronunciationTakes ?? []).length;
    out.push({
      card: c,
      deckName: deckName.get(c.deckId) ?? 'Deck',
      clipCount,
    });
  }

  if (isWordTagKey(tk)) {
    const sorted = sortCardsByLessonProgression(out.map((r) => r.card));
    const byId = new Map(out.map((r) => [r.card.id, r]));
    return sorted.map((c) => byId.get(c.id)!);
  }

  return out.sort((a, b) => a.card.front.localeCompare(b.card.front, undefined, { sensitivity: 'base' }));
}
