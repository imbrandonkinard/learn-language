import { makeId } from '@/src/domain/id';
import type { AppData, Card, CardQuestionType, Deck, MatchPair, McqOption } from '@/src/domain/types';
import { makeNewCardSrs } from '@/src/srs/sm2';

import type {
  ExtensionCardSource,
  ExtensionImportCard,
  ExtensionImportPayload,
  ExtensionImportResult,
} from './protocol';
import { studyTagsFromMeta, type StudyMeta } from '@/src/domain/studyTags';
import { wordAndOrderTagsFromStudy } from '@/src/domain/wordTags';
import {
  consolidateDuolingoDecks,
  inferDeckCourseLang,
  inferDominantDuolingoCourseLang,
  isDuolingoDeckName,
  langFromDeckName,
  resolveDuolingoImportDeck,
} from '@/src/domain/duolingoDecks';

const SOURCE_TAGS: Record<ExtensionCardSource, string> = {
  duolingo: 'duolingo',
  wehewehe: 'wehewehe',
  newspaper: 'newspaper',
  manual: 'imported',
};

const SOURCE_DESCRIPTIONS: Record<ExtensionCardSource, string> = {
  duolingo: 'Imported from Duolingo via Chrome extension',
  wehewehe: 'Imported from Wehewehe dictionary via Chrome extension',
  newspaper: 'Imported from newspaper clips via Chrome extension',
  manual: 'Imported via Chrome extension',
};

/** Mirrors extension `normalizeWordBankFront` for consistent dedup keys. */
function normalizeWordBankFront(front: string): string {
  return String(front || '')
    .toLowerCase()
    .replace(/[\u02bb\u2018\u2019`´]/g, "'")
    .replace(/[^\p{L}\p{N}\s']/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchPairsSignature(pairs: MatchPair[]): string {
  return pairs
    .map((p) => `${p.front.trim().toLowerCase()}::${p.back.trim().toLowerCase()}`)
    .sort()
    .join('|');
}

function mcqOptionsSignature(options?: McqOption[]): string {
  if (!options?.length) return '';
  return options
    .map((o) => {
      if (o.kind === 'text') return (o.text || '').trim().toLowerCase();
      return (o.sourceUrl || o.assetKey || o.label || '').trim().toLowerCase();
    })
    .filter(Boolean)
    .join('|');
}

/** Identity key aligned with the Chrome extension queue (`cardKey` / `queueMatchKey`). */
function fillInTemplateKey(card: Pick<Card, 'fillInTemplate' | 'back'>): string {
  const template = String(card.fillInTemplate || card.back || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return template;
}

function fillInImportKey(card: Pick<Card, 'front' | 'back' | 'fillInTemplate'>): string {
  const templateKey = fillInTemplateKey(card);
  if (templateKey && /\[___\]|___/.test(templateKey)) {
    return `fill_in::${templateKey}`;
  }
  return `fill_in::${card.front.trim().toLowerCase()}::${card.back.trim().toLowerCase()}`;
}

function importCardKey(
  front: string,
  back: string,
  questionType?: CardQuestionType,
  matchPairs?: MatchPair[],
  wordBank?: string[],
  mcqOptions?: McqOption[],
  fillInTemplate?: string,
): string {
  const qt = questionType ?? 'flashcard';
  if (qt === 'match_pairs' && matchPairs?.length) {
    return `match_pairs::${matchPairsSignature(matchPairs)}`;
  }
  if (qt === 'word_bank') {
    const frontKey = normalizeWordBankFront(front);
    const bankKey = (wordBank || [])
      .map((w) => String(w || '').trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join('|');
    if (frontKey) return `word_bank::${frontKey}::${bankKey || 'no_bank'}`;
  }
  if (qt === 'fill_in') {
    return fillInImportKey({ front, back, fillInTemplate });
  }
  if (qt === 'free_write') {
    const frontKey = front.trim().toLowerCase();
    if (frontKey) return `free_write::${frontKey}`;
  }
  if ((qt === 'mcq_text' || qt === 'mcq_image') && mcqOptions?.length) {
    const opts = mcqOptionsSignature(mcqOptions);
    if (opts) return `${qt}::${front.trim().toLowerCase()}::${opts}`;
  }
  return `${qt}::${front.trim().toLowerCase()}::${back.trim().toLowerCase()}`;
}

/** Pre-1.6.19 keys — kept so re-sync updates cards imported with older logic. */
function legacyImportCardKey(
  front: string,
  back: string,
  questionType?: CardQuestionType,
  matchPairs?: MatchPair[],
  wordBank?: string[],
): string {
  if (questionType === 'match_pairs' && matchPairs?.length) {
    return `match_pairs::${front.trim().toLowerCase()}::${matchPairsSignature(matchPairs)}`;
  }
  if (questionType === 'word_bank' && wordBank?.length) {
    return `word_bank::${normalizeWordBankFront(front)}::${(wordBank || [])
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join('|')}`;
  }
  return `${(questionType ?? 'flashcard')}::${front.trim().toLowerCase()}::${back.trim().toLowerCase()}`;
}

function registerCardKey(
  map: Map<string, string>,
  card: Card,
  key: string,
) {
  if (!key) return;
  if (!map.has(key)) map.set(key, card.id);
}

function cardKeysFor(card: Pick<Card, 'front' | 'back' | 'questionType' | 'matchPairs' | 'wordBank' | 'mcqOptions' | 'fillInTemplate'>): string[] {
  const qt = card.questionType ?? 'flashcard';
  const primary = importCardKey(
    card.front,
    card.back,
    qt,
    card.matchPairs,
    card.wordBank,
    card.mcqOptions,
    card.fillInTemplate,
  );
  const legacy = legacyImportCardKey(card.front, card.back, qt, card.matchPairs, card.wordBank);
  const keys = new Set<string>();
  if (primary) keys.add(primary);
  if (legacy && legacy !== primary) keys.add(legacy);
  // Upgrade flashcard duplicates created before `word_bank` existed.
  if (qt === 'word_bank' && card.front.trim() && card.back.trim()) {
    keys.add(
      `flashcard::${card.front.trim().toLowerCase()}::${card.back.trim().toLowerCase()}`,
    );
  }
  return [...keys];
}

function resolveImportQuestionType(draft: ExtensionImportCard): CardQuestionType {
  if (draft.questionType && draft.questionType !== 'flashcard') return draft.questionType;
  if ((draft.wordBank?.length ?? 0) >= 2) return 'word_bank';
  return draft.questionType ?? 'flashcard';
}

function findDeckByName(decks: Deck[], name: string): Deck | undefined {
  const target = name.trim().toLowerCase();
  return decks.find((d) => d.name.trim().toLowerCase() === target);
}

function sourceTag(source?: ExtensionCardSource): string {
  return SOURCE_TAGS[source ?? 'manual'];
}

function mergeCardContent(existing: Card, incoming: Card, now: number): Card {
  const wordBank = incoming.wordBank?.length ? incoming.wordBank : existing.wordBank;
  const questionType =
    (wordBank?.length ?? 0) >= 2
      ? 'word_bank'
      : (incoming.questionType ?? existing.questionType);
  return {
    ...existing,
    front: incoming.front,
    back: incoming.back,
    notes: incoming.notes ?? existing.notes,
    tags: incoming.tags?.length ? incoming.tags : existing.tags,
    questionType,
    mcqOptions: incoming.mcqOptions ?? existing.mcqOptions,
    correctOptionIndex: incoming.correctOptionIndex ?? existing.correctOptionIndex,
    matchPairs: incoming.matchPairs ?? existing.matchPairs,
    wordBank,
    fillInTemplate: incoming.fillInTemplate ?? existing.fillInTemplate,
    updatedAt: now,
  };
}

function isKnownAnswerBack(back: string | undefined): boolean {
  const b = String(back || '').trim();
  return Boolean(b && b !== '?' && !/\[___\]|___/.test(b));
}

function mergeCardContentPreferRetention(existing: Card, incoming: Card): Card {
  const now = Math.max(existing.updatedAt, incoming.updatedAt);
  const merged = mergeCardContent(existing, incoming, now);
  const existingComplete = isKnownAnswerBack(existing.back);
  const incomingComplete = isKnownAnswerBack(incoming.back);
  let back = merged.back;
  if (incomingComplete && !existingComplete) back = incoming.back;
  else if (existingComplete) back = existing.back;

  const keepIncomingSrs =
    incoming.srs.repetitions > existing.srs.repetitions ||
    (incoming.srs.repetitions === existing.srs.repetitions &&
      incoming.srs.intervalDays > existing.srs.intervalDays);

  return {
    ...merged,
    id: existing.id,
    deckId: existing.deckId,
    back,
    srs: keepIncomingSrs ? incoming.srs : existing.srs,
    createdAt: Math.min(existing.createdAt, incoming.createdAt),
    suspended: existing.suspended && incoming.suspended,
  };
}

/** Collapse duplicate cards (same exercise identity) — e.g. after deck consolidation or re-import. */
export function deduplicateAppCards(data: AppData): AppData {
  if (!data.cards.length) return data;

  const keyToId = new Map<string, string>();
  const byId = new Map<string, Card>();
  const order: string[] = [];

  for (const card of data.cards) {
    const keys = cardKeysFor(card);
    let existingId: string | undefined;
    for (const key of keys) {
      existingId = keyToId.get(key);
      if (existingId) break;
    }

    if (existingId && byId.has(existingId)) {
      const existing = byId.get(existingId)!;
      const merged = mergeCardContentPreferRetention(existing, card);
      byId.set(existingId, merged);
      for (const key of cardKeysFor(merged)) {
        registerCardKey(keyToId, { ...merged, id: existingId }, key);
      }
      continue;
    }

    if (!byId.has(card.id)) {
      order.push(card.id);
      byId.set(card.id, card);
      for (const key of keys) registerCardKey(keyToId, card, key);
    }
  }

  const cards = order.map((id) => byId.get(id)!).filter(Boolean);
  if (cards.length === data.cards.length && cards.every((c, i) => c.id === data.cards[i]?.id)) {
    return data;
  }
  return { ...data, cards };
}

function buildCard(
  deckId: string,
  draft: ExtensionImportCard,
  now: number,
  payloadSkill?: string,
  payloadStudy?: StudyMeta,
): Card | null {
  if (!draft.front?.trim()) return null;

  const src = draft.source ?? 'manual';
  const study: StudyMeta = {
    language: draft.study?.language ?? payloadStudy?.language,
    lesson: draft.study?.lesson ?? payloadStudy?.lesson ?? payloadSkill,
    activity: draft.study?.activity ?? payloadStudy?.activity,
    words: draft.study?.words,
    lessonOrder: draft.study?.lessonOrder ?? payloadStudy?.lessonOrder,
  };

  const qType = resolveImportQuestionType(draft);
  let mcqOptions: McqOption[] | undefined;
  let correctOptionIndex: number | undefined;
  let matchPairs: MatchPair[] | undefined;
  let wordBank: string[] | undefined;
  let back = draft.back?.trim() ?? '';

  if (qType === 'match_pairs') {
    const rawPairs =
      draft.matchPairsDeck && draft.matchPairsDeck.length >= 2
        ? draft.matchPairsDeck
        : draft.matchPairs;
    matchPairs = (rawPairs ?? [])
      .map((p) => ({ front: p.front.trim(), back: p.back.trim() }))
      .filter((p) => p.front && p.back);
    if (matchPairs.length < 2) return null;
    if (!back) {
      back = matchPairs.map((p) => `${p.front} → ${p.back}`).join(', ');
    }
  } else if (qType === 'word_bank') {
    wordBank = (draft.wordBank ?? []).map((w) => w.trim()).filter(Boolean);
    if (wordBank.length < 2) return null;
    if (!back || back === '?') {
      back = wordBank.join(' ');
    }
  } else if (qType === 'mcq_text' || qType === 'mcq_image') {
    mcqOptions = draft.mcqOptions;
    if (!mcqOptions || mcqOptions.length < 2 || mcqOptions.length > 4) return null;
    correctOptionIndex = draft.correctOptionIndex ?? 0;
    if (correctOptionIndex < 0 || correctOptionIndex >= mcqOptions.length) {
      correctOptionIndex = 0;
    }
    if (!back) {
      const correct = mcqOptions[correctOptionIndex];
      back =
        correct?.kind === 'text'
          ? (correct.text?.trim() ?? '')
          : (correct?.label?.trim() || (correct?.image?.dataUrl ? '(image answer)' : ''));
    }
    if (!back) {
      back =
        mcqOptions[correctOptionIndex]?.kind === 'text'
          ? (mcqOptions[correctOptionIndex] as { text?: string }).text?.trim() || '?'
          : mcqOptions[correctOptionIndex]?.label?.trim() || '?';
    }
  } else if (!back) {
    return null;
  }

  const tagFront = draft.front;
  const tagBack = qType === 'match_pairs' ? matchPairs!.map((p) => p.back).join(' ') : back;

  const tags = new Set<string>([
    sourceTag(src),
    ...studyTagsFromMeta(study),
    ...wordAndOrderTagsFromStudy(study, tagFront, tagBack),
    ...(draft.tags ?? []),
  ]);

  return {
    id: makeId('card'),
    deckId,
    front: draft.front.trim(),
    back,
    notes: draft.notes?.trim() || undefined,
    tags: tags.size ? [...tags] : undefined,
    questionType: qType === 'flashcard' ? undefined : qType,
    mcqOptions,
    correctOptionIndex,
    matchPairs,
    wordBank,
    createdAt: now,
    updatedAt: now,
    srs: makeNewCardSrs(now),
  };
}

export type MergeImportOutcome = {
  data: AppData;
  result: ExtensionImportResult;
};

/** Merge extension cards into app data without replacing existing decks/cards. */
export function mergeExtensionImport(data: AppData, payload: ExtensionImportPayload): MergeImportOutcome {
  const now = Date.now();
  const cardsIn = Array.isArray(payload.cards) ? payload.cards : [];
  const payloadSource = payload.source ?? 'manual';
  let deckName = payload.deckName?.trim() || 'Imported';
  let nextDecks = data.decks;

  let deck: Deck | undefined;
  if (payload.deckId) {
    deck = nextDecks.find((d) => d.id === payload.deckId);
  }

  if (!deck && payloadSource === 'duolingo') {
    const resolved = resolveDuolingoImportDeck(data, deckName, payload.language);
    deckName = resolved.deckName;
    deck = resolved.deck;
    nextDecks = resolved.decks;
  }

  if (!deck) {
    deck = findDeckByName(nextDecks, deckName);
  }

  if (!deck) {
    const language =
      payload.language && payload.language.to && payload.language.to !== 'unknown'
        ? payload.language
        : undefined;
    deck = {
      id: makeId('deck'),
      name: deckName,
      description: SOURCE_DESCRIPTIONS[payloadSource],
      language,
      createdAt: now,
      updatedAt: now,
    };
    nextDecks = [deck, ...nextDecks];
  } else if (payload.language && !deck.language) {
    deck = { ...deck, language: payload.language, updatedAt: now };
    nextDecks = nextDecks.map((d) => (d.id === deck!.id ? deck! : d));
  } else if (payloadSource === 'duolingo' && deck.name !== deckName) {
    deck = {
      ...deck,
      name: deckName,
      language: deck.language ?? payload.language,
      updatedAt: now,
    };
    nextDecks = nextDecks.map((d) => (d.id === deck!.id ? deck! : d));
  }

  const keyToId = new Map<string, string>();
  const dedupDeckIds = new Set<string>([deck!.id]);
  if (payloadSource === 'duolingo') {
    const dominant = inferDominantDuolingoCourseLang(nextDecks, data.cards);
    const courseLang = langFromDeckName(deckName) || dominant;
    if (courseLang) {
      for (const d of nextDecks) {
        if (!isDuolingoDeckName(d.name)) continue;
        if (inferDeckCourseLang(d, data.cards, dominant) === courseLang) dedupDeckIds.add(d.id);
      }
    }
  }
  for (const c of data.cards) {
    if (!dedupDeckIds.has(c.deckId)) continue;
    for (const key of cardKeysFor(c)) {
      registerCardKey(keyToId, c, key);
    }
  }

  const toAdd: Card[] = [];
  const updates = new Map<string, Card>();
  let added = 0;
  let updated = 0;
  let rejected = 0;
  const outcomes: ('added' | 'updated' | 'rejected')[] = [];

  const payloadStudy: StudyMeta = {
    language: payload.language?.to,
    lesson: payload.skill,
    activity: payload.activity,
    lessonOrder: payload.lessonOrder,
  };

  const findExistingCard = (id: string): Card | undefined =>
    updates.get(id) ?? toAdd.find((c) => c.id === id) ?? data.cards.find((c) => c.id === id);

  for (const draft of cardsIn) {
    const card = buildCard(deck.id, draft, now, payload.skill, payloadStudy);
    if (!card) {
      rejected += 1;
      outcomes.push('rejected');
      continue;
    }
    const keys = cardKeysFor(card);
    let existingId: string | undefined;
    for (const key of keys) {
      existingId = keyToId.get(key);
      if (existingId) break;
    }
    if (existingId) {
      const existing = findExistingCard(existingId);
      if (existing) {
        const merged = mergeCardContent(existing, card, now);
        if (updates.has(existingId) || data.cards.some((c) => c.id === existingId)) {
          updates.set(existingId, merged);
        } else {
          const idx = toAdd.findIndex((c) => c.id === existingId);
          if (idx >= 0) toAdd[idx] = merged;
        }
        updated += 1;
        outcomes.push('updated');
      } else {
        toAdd.push(card);
        for (const key of keys) registerCardKey(keyToId, card, key);
        added += 1;
        outcomes.push('added');
      }
      continue;
    }
    for (const key of keys) registerCardKey(keyToId, card, key);
    toAdd.push(card);
    added += 1;
    outcomes.push('added');
  }

  const mergedData: AppData = {
    ...data,
    decks: nextDecks,
    cards: [...toAdd, ...data.cards.map((c) => updates.get(c.id) ?? c)],
  };

  const nextData = deduplicateAppCards(consolidateDuolingoDecks(mergedData));
  const finalDeck =
    nextData.decks.find((d) => d.name === deckName) ??
    nextData.decks.find((d) => d.id === deck!.id) ??
    deck!;

  return {
    data: nextData,
    result: {
      deckId: finalDeck.id,
      deckName: finalDeck.name,
      added,
      updated,
      rejected,
      skipped: 0,
      outcomes,
    },
  };
}
