import type { AppData, Card, Deck, LanguagePair } from '@/src/domain/types';
import { languageLabel } from '@/src/domain/studyTags';

const DECK_LABEL_TO_LANG: Record<string, string> = {
  hawaiian: 'haw',
  english: 'en',
  spanish: 'es',
  french: 'fr',
  german: 'de',
  italian: 'it',
  portuguese: 'pt',
  japanese: 'ja',
  korean: 'ko',
  chinese: 'zh',
  hindi: 'hi',
  russian: 'ru',
  dutch: 'nl',
};

export function normalizeLangCode(code?: string): string {
  const c = String(code || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');
  if (!c || c === 'unknown') return '';
  const aliases: Record<string, string> = {
    hw: 'haw',
    'en-us': 'en',
    'en-gb': 'en',
    'pt-br': 'pt',
    'zh-cn': 'zh',
    'zh-tw': 'zh',
  };
  return aliases[c] || c;
}

/** `Duolingo`, `Duolingo — Hawaiian`, `Duolingo - EN`, etc. */
export function isDuolingoDeckName(name: string): boolean {
  const n = String(name || '').trim();
  return n === 'Duolingo' || /^Duolingo\s*[—–-]\s*.+$/i.test(n);
}

/** Parse `Duolingo — Hawaiian` → `haw`. */
export function langFromDeckName(deckName: string): string {
  const m = String(deckName || '').match(/^Duolingo\s*[—–-]\s*(.+)$/i);
  if (!m) return '';
  const label = m[1].trim().toLowerCase();
  return DECK_LABEL_TO_LANG[label] || normalizeLangCode(label);
}

export function duolingoCanonicalDeckName(courseLang: string): string {
  const code = normalizeLangCode(courseLang);
  if (!code) return 'Duolingo';
  return `Duolingo — ${languageLabel(code)}`;
}

function isDuolingoCard(card: Card, deck?: Deck): boolean {
  if (card.tags?.includes('duolingo')) return true;
  return Boolean(deck && isDuolingoDeckName(deck.name));
}

function langCountsFromCards(cards: Card[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const card of cards) {
    for (const tag of card.tags ?? []) {
      if (!tag.startsWith('lang:')) continue;
      const code = normalizeLangCode(tag.slice(5));
      if (!code || code === 'unknown' || code === 'en') continue;
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
  }
  return counts;
}

function dominantLang(counts: Map<string, number>): string {
  if (!counts.size) return '';
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/** Dominant course language across Duolingo decks/cards (prefers non-English). */
export function inferDominantDuolingoCourseLang(decks: Deck[], cards: Card[]): string {
  const duolingoDeckIds = new Set(
    decks.filter((d) => isDuolingoDeckName(d.name)).map((d) => d.id),
  );
  const duolingoCards = cards.filter((c) => {
    const deck = decks.find((d) => d.id === c.deckId);
    return isDuolingoCard(c, deck) || duolingoDeckIds.has(c.deckId);
  });

  const fromCards = dominantLang(langCountsFromCards(duolingoCards));
  if (fromCards) return fromCards;

  const fromNames = new Map<string, number>();
  for (const deck of decks) {
    if (!isDuolingoDeckName(deck.name)) continue;
    const lang = langFromDeckName(deck.name);
    if (!lang || lang === 'en') continue;
    fromNames.set(lang, (fromNames.get(lang) ?? 0) + 1);
  }
  return dominantLang(fromNames);
}

export function inferDeckCourseLang(deck: Deck, cards: Card[], dominantLangCode: string): string {
  const deckCards = cards.filter((c) => c.deckId === deck.id);
  const fromName = langFromDeckName(deck.name);
  if (fromName && fromName !== 'en') return fromName;

  const fromDeckLang = normalizeLangCode(deck.language?.to);
  if (fromDeckLang && fromDeckLang !== 'en') return fromDeckLang;

  const fromCards = dominantLang(langCountsFromCards(deckCards));
  if (fromCards && fromCards !== 'en') return fromCards;

  if (isDuolingoDeckName(deck.name) && dominantLangCode) return dominantLangCode;
  if (fromName) return fromName;
  return fromDeckLang;
}

function defaultLanguagePair(courseLang: string): LanguagePair | undefined {
  const to = normalizeLangCode(courseLang);
  if (!to) return undefined;
  return { from: 'en', to };
}

function pickSurvivorDeck(decks: Deck[], cards: Card[], canonicalName: string): Deck {
  const exact = decks.find((d) => d.name.trim() === canonicalName);
  if (exact) return exact;

  let best = decks[0];
  let bestCount = cards.filter((c) => c.deckId === best.id).length;
  for (const deck of decks.slice(1)) {
    const count = cards.filter((c) => c.deckId === deck.id).length;
    if (count > bestCount) {
      best = deck;
      bestCount = count;
    }
  }
  return best;
}

/** Merge split Duolingo decks (e.g. `Duolingo`, `Duolingo — EN`) into one per course language. */
export function consolidateDuolingoDecks(data: AppData): AppData {
  const duolingoDecks = data.decks.filter((d) => isDuolingoDeckName(d.name));
  if (!duolingoDecks.length) return data;

  const dominant = inferDominantDuolingoCourseLang(data.decks, data.cards);
  const nonEnLangs = new Set<string>();
  for (const deck of duolingoDecks) {
    const lang = inferDeckCourseLang(deck, data.cards, dominant);
    if (lang && lang !== 'en') nonEnLangs.add(lang);
  }

  // Single course (e.g. Hawaiian only): merge every Duolingo deck together.
  if (duolingoDecks.length > 1 && nonEnLangs.size <= 1) {
    const courseLang = [...nonEnLangs][0] || dominant || langFromDeckName(duolingoDecks[0].name);
    if (courseLang) {
      const canonical = duolingoCanonicalDeckName(courseLang);
      const survivor = pickSurvivorDeck(duolingoDecks, data.cards, canonical);
      const mergeIds = new Set(duolingoDecks.filter((d) => d.id !== survivor.id).map((d) => d.id));
      if (!mergeIds.size && survivor.name === canonical && survivor.language?.to === courseLang) {
        return data;
      }
      const now = Date.now();
      const decks = data.decks
        .filter((d) => !mergeIds.has(d.id))
        .map((d) =>
          d.id === survivor.id
            ? {
                ...d,
                name: canonical,
                language: d.language ?? defaultLanguagePair(courseLang),
                updatedAt: now,
              }
            : d,
        );
      const cards = data.cards.map((c) =>
        mergeIds.has(c.deckId) ? { ...c, deckId: survivor.id, updatedAt: now } : c,
      );
      return { ...data, decks, cards };
    }
  }

  if (duolingoDecks.length <= 1) {
    const only = duolingoDecks[0];
    if (!only) return data;
    const courseLang = inferDeckCourseLang(only, data.cards, dominant);
    if (!courseLang) return data;
    const canonical = duolingoCanonicalDeckName(courseLang);
    if (only.name === canonical && only.language?.to === courseLang) return data;
    const now = Date.now();
    const decks = data.decks.map((d) =>
      d.id === only.id
        ? {
            ...d,
            name: canonical,
            language: d.language ?? defaultLanguagePair(courseLang),
            updatedAt: now,
          }
        : d,
    );
    return { ...data, decks };
  }

  const groups = new Map<string, Deck[]>();

  for (const deck of duolingoDecks) {
    const lang = inferDeckCourseLang(deck, data.cards, dominant) || dominant;
    if (!lang) continue;
    const list = groups.get(lang) ?? [];
    list.push(deck);
    groups.set(lang, list);
  }

  let nextDecks = [...data.decks];
  let nextCards = [...data.cards];
  const now = Date.now();

  for (const [courseLang, group] of groups) {
    if (group.length <= 1) {
      const deck = group[0];
      const canonical = duolingoCanonicalDeckName(courseLang);
      if (deck.name !== canonical || !deck.language?.to) {
        nextDecks = nextDecks.map((d) =>
          d.id === deck.id
            ? {
                ...d,
                name: canonical,
                language: d.language ?? defaultLanguagePair(courseLang),
                updatedAt: now,
              }
            : d,
        );
      }
      continue;
    }

    const canonical = duolingoCanonicalDeckName(courseLang);
    const survivor = pickSurvivorDeck(group, nextCards, canonical);
    const mergeIds = new Set(group.filter((d) => d.id !== survivor.id).map((d) => d.id));

    nextDecks = nextDecks
      .filter((d) => !mergeIds.has(d.id))
      .map((d) =>
        d.id === survivor.id
          ? {
              ...d,
              name: canonical,
              language: d.language ?? defaultLanguagePair(courseLang),
              updatedAt: now,
            }
          : d,
      );

    nextCards = nextCards.map((c) =>
      mergeIds.has(c.deckId) ? { ...c, deckId: survivor.id, updatedAt: now } : c,
    );
  }

  const changed =
    nextDecks.length !== data.decks.length ||
    nextCards.some((c, i) => c.deckId !== data.cards[i]?.deckId) ||
    nextDecks.some((d, i) => d.name !== data.decks[i]?.name);

  return changed ? { ...data, decks: nextDecks, cards: nextCards } : data;
}

/** Resolve the target deck for a Duolingo extension import batch. */
export function resolveDuolingoImportDeck(
  data: AppData,
  payloadDeckName: string,
  payloadLanguage?: LanguagePair,
): { deck?: Deck; deckName: string; decks: Deck[] } {
  const dominant = inferDominantDuolingoCourseLang(data.decks, data.cards);
  const payloadLang = normalizeLangCode(payloadLanguage?.to);
  const courseLang =
    (payloadLang && payloadLang !== 'en' ? payloadLang : '') || dominant || langFromDeckName(payloadDeckName);
  const deckName = courseLang ? duolingoCanonicalDeckName(courseLang) : payloadDeckName.trim() || 'Duolingo';

  let deck = data.decks.find((d) => d.name.trim() === deckName);
  if (!deck && courseLang) {
    deck = data.decks.find((d) => {
      if (!isDuolingoDeckName(d.name)) return false;
      return inferDeckCourseLang(d, data.cards, dominant) === courseLang;
    });
  }

  if (deck && deck.name !== deckName) {
    const now = Date.now();
    const updated: Deck = {
      ...deck,
      name: deckName,
      language: deck.language ?? payloadLanguage ?? defaultLanguagePair(courseLang),
      updatedAt: now,
    };
    return {
      deck: updated,
      deckName,
      decks: data.decks.map((d) => (d.id === deck!.id ? updated : d)),
    };
  }

  return { deck, deckName, decks: data.decks };
}
