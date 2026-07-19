import { normalizeTagKey } from '@/src/domain/cardTags';
import type { Card } from '@/src/domain/types';

import type { StudyMeta } from './studyTags';

export const WORD_TAG_PREFIX = 'word:';
export const LESSON_ORDER_TAG_PREFIX = 'lesson-order:';

/** Normalize a target-language token for stable `word:` tags. */
export function normalizeWordForTag(word: string): string {
  return word
    .trim()
    .normalize('NFC')
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/** Tag key for a vocabulary item in a given language, e.g. `word:es:manzana`. */
export function wordTagKey(language: string | undefined, word: string): string | null {
  const lang = language?.trim().toLowerCase();
  const w = normalizeWordForTag(word);
  if (!lang || !w) return null;
  return `${WORD_TAG_PREFIX}${lang}:${w}`;
}

export function isWordTagKey(key: string): boolean {
  return normalizeTagKey(key).startsWith(WORD_TAG_PREFIX);
}

export function formatWordTagDisplay(key: string): string {
  const k = normalizeTagKey(key);
  if (!k.startsWith(WORD_TAG_PREFIX)) return key;
  const rest = key.slice(WORD_TAG_PREFIX.length);
  const colon = rest.indexOf(':');
  if (colon < 0) return rest;
  const word = rest.slice(colon + 1);
  return word.replace(/-/g, ' ');
}

export function lessonOrderTag(order: number): string {
  return `${LESSON_ORDER_TAG_PREFIX}${Math.max(0, Math.floor(order))}`;
}

export function parseLessonOrderFromTags(tags: string[] | undefined): number | null {
  if (!tags?.length) return null;
  for (const raw of tags) {
    const t = normalizeTagKey(raw);
    if (t.startsWith(LESSON_ORDER_TAG_PREFIX)) {
      const n = parseInt(t.slice(LESSON_ORDER_TAG_PREFIX.length), 10);
      if (!Number.isNaN(n)) return n;
    }
  }
  for (const raw of tags) {
    const t = normalizeTagKey(raw);
    if (t.startsWith('lesson:')) {
      const slug = t.slice('lesson:'.length);
      const m = slug.match(/-(\d+)$/);
      if (m) return parseInt(m[1], 10);
      const n = parseInt(slug, 10);
      if (!Number.isNaN(n)) return n;
    }
  }
  return null;
}

export function lessonLabelFromTags(tags: string[] | undefined): string | null {
  if (!tags?.length) return null;
  for (const raw of tags) {
    if (raw.toLowerCase().startsWith('lesson:')) {
      const slug = raw.slice('lesson:'.length);
      return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }
  return null;
}

/** Split a target-language phrase into challenge word tags (phrase + tokens). */
export function tokenizeChallengeWords(phrase: string): string[] {
  const trimmed = phrase.trim();
  if (!trimmed) return [];

  const parts = trimmed
    .split(/[\s,;·]+/)
    .map((p) => normalizeWordForTag(p))
    .filter((p) => p.length > 0);

  const out: string[] = [];
  const phraseKey = normalizeWordForTag(trimmed);
  if (phraseKey.includes(' ') || parts.length > 1) {
    out.push(phraseKey.replace(/\s+/g, '-'));
  }
  for (const p of parts) {
    if (!out.includes(p)) out.push(p);
  }
  if (!out.length && phraseKey) out.push(phraseKey);
  return out;
}

/**
 * Pick target-language challenge word(s) for tagging.
 * `explicit` comes from Duolingo learningToken / lexeme when available.
 */
export function inferChallengeWords(opts: {
  front: string;
  back: string;
  language?: string;
  activity?: string;
  explicit?: string[];
}): string[] {
  const explicit = (opts.explicit ?? []).map((w) => normalizeWordForTag(w)).filter(Boolean);
  if (explicit.length) return [...new Set(explicit)];

  const activity = (opts.activity ?? '').toLowerCase();
  let target = opts.back;
  if (activity === 'reverse_translate' || activity === 'listen') {
    target = opts.front;
  } else if (
    activity === 'translate' ||
    activity === 'select' ||
    activity === 'definition' ||
    activity === 'assist' ||
    activity === 'mcq_text' ||
    activity === 'mcq_image'
  ) {
    target = opts.back || opts.front;
  } else {
    target = opts.front || opts.back;
  }

  return tokenizeChallengeWords(target);
}

export type StudyMetaWithWords = StudyMeta & {
  words?: string[];
  lessonOrder?: number;
};

/** Build `word:` and `lesson-order:` tags from study metadata and card faces. */
export function wordAndOrderTagsFromStudy(
  study: StudyMetaWithWords,
  front: string,
  back: string,
): string[] {
  const tags: string[] = [];
  const lang = study.language?.trim().toLowerCase();
  if (lang) {
    const words = study.words?.length
      ? study.words
      : inferChallengeWords({
          front,
          back,
          language: lang,
          activity: study.activity,
        });
    for (const w of words) {
      const key = wordTagKey(lang, w);
      if (key) tags.push(key);
    }
  }
  if (study.lessonOrder != null && !Number.isNaN(study.lessonOrder)) {
    tags.push(lessonOrderTag(study.lessonOrder));
  }
  return tags;
}

export function lessonOrderFromCard(tags: string[] | undefined): number {
  return parseLessonOrderFromTags(tags) ?? 9999;
}

export function sortCardsByLessonProgression(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const oa = lessonOrderFromCard(a.tags);
    const ob = lessonOrderFromCard(b.tags);
    if (oa !== ob) return oa - ob;
    const la = lessonLabelFromTags(a.tags) ?? '';
    const lb = lessonLabelFromTags(b.tags) ?? '';
    if (la !== lb) return la.localeCompare(lb, undefined, { sensitivity: 'base' });
    return a.front.localeCompare(b.front, undefined, { sensitivity: 'base' });
  });
}

const UNTAGGED_LESSON_KEY = '__untagged__';

export { UNTAGGED_LESSON_KEY };

export type LessonCardGroup = {
  key: string;
  label: string;
  subtitle?: string;
  order: number;
  cards: Card[];
};

export type UnitWithLevelsGroup = {
  key: string;
  label: string;
  order: number;
  cardCount: number;
  /** True when rolled up from `Unit N · Level M` lesson tags. */
  isUnitRollup: boolean;
  levels: LessonCardGroup[];
};

/** Normalized `lesson:*` tag key from card tags, if any. */
export function lessonTagKeyFromCard(tags: string[] | undefined): string | null {
  if (!tags?.length) return null;
  for (const raw of tags) {
    const t = normalizeTagKey(raw);
    if (t.startsWith('lesson:')) return t;
  }
  return null;
}

/** Group deck cards by `lesson:` tag, sorted by lesson order then label. */
export function groupCardsByLesson(cards: Card[]): LessonCardGroup[] {
  const buckets = new Map<string, Card[]>();
  for (const card of cards) {
    const key = lessonTagKeyFromCard(card.tags) ?? UNTAGGED_LESSON_KEY;
    const list = buckets.get(key) ?? [];
    list.push(card);
    buckets.set(key, list);
  }

  const groups: LessonCardGroup[] = [...buckets.entries()].map(([key, groupCards]) => {
    const sorted = sortCardsByLessonProgression(groupCards);
    const label =
      key === UNTAGGED_LESSON_KEY
        ? 'No lesson'
        : lessonLabelFromTags(sorted[0]?.tags) ?? key.slice('lesson:'.length);
    const order = key === UNTAGGED_LESSON_KEY ? Number.MAX_SAFE_INTEGER : lessonOrderFromCard(sorted[0]?.tags);
    return { key, label, order, cards: sorted };
  });

  groups.sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
  });

  return groups;
}

/** Unit number from labels like `Unit 1 · Level 2`. */
export function unitNumberFromLessonLabel(label: string | undefined): number | null {
  if (!label?.trim()) return null;
  const m = label.trim().match(/^unit\s+(\d+)/i);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isNaN(n) ? null : n;
}

/** Level number from labels like `Unit 1 · Level 2`. */
export function levelNumberFromLessonLabel(label: string | undefined): number | null {
  if (!label?.trim()) return null;
  const m = label.trim().match(/level\s+(\d+)/i);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isNaN(n) ? null : n;
}

function lessonTailAfterUnit(unitLabel: string, lessonLabel: string): string {
  const unitPrefix = unitLabel.trim();
  if (unitPrefix && lessonLabel.toLowerCase().startsWith(unitPrefix.toLowerCase())) {
    const rest = lessonLabel.slice(unitPrefix.length).replace(/^[·\s]+/, '').trim();
    if (rest) return rest;
  }
  return lessonLabel.trim();
}

/** Short level label under a unit header plus optional subtitle detail. */
export function levelDisplayMeta(unitLabel: string, lessonLabel: string): { label: string; subtitle?: string } {
  const tail = lessonTailAfterUnit(unitLabel, lessonLabel);
  const parts = tail.split(/\s*·\s*/).map((p) => p.trim()).filter(Boolean);
  const levelNum = levelNumberFromLessonLabel(lessonLabel);

  if (levelNum != null) {
    const levelLabel = `Level ${levelNum}`;
    const levelIdx = parts.findIndex((p) => /^level\s+\d+/i.test(p));
    const subtitle = (levelIdx >= 0 ? parts.slice(levelIdx + 1) : parts.slice(1)).join(' · ').trim();
    return { label: levelLabel, subtitle: subtitle || undefined };
  }

  if (parts.length >= 2) {
    return { label: parts[0], subtitle: parts.slice(1).join(' · ') || undefined };
  }

  if (parts.length === 1) {
    return { label: parts[0] };
  }

  return { label: lessonLabel };
}

/** Short level label under a unit header, e.g. `Level 2` or lesson title. */
export function levelDisplayLabel(unitLabel: string, lessonLabel: string): string {
  return levelDisplayMeta(unitLabel, lessonLabel).label;
}

function levelGroupOrder(label: string, tags: string[] | undefined): number {
  const levelNum = levelNumberFromLessonLabel(label);
  if (levelNum != null) return levelNum;
  return lessonOrderFromCard(tags);
}

/** Roll up Duolingo unit levels into one key; skill-named lessons stay separate. */
export function unitGroupKeyFromCard(tags: string[] | undefined): string {
  const lessonKey = lessonTagKeyFromCard(tags);
  if (!lessonKey) return UNTAGGED_LESSON_KEY;
  const unitNum = unitNumberFromLessonLabel(lessonLabelFromTags(tags) ?? undefined);
  if (unitNum != null) return `unit:${unitNum}`;
  return lessonKey;
}

function unitGroupLabel(key: string, sampleTags: string[] | undefined): string {
  if (key === UNTAGGED_LESSON_KEY) return 'No lesson';
  if (key.startsWith('unit:')) return `Unit ${key.slice('unit:'.length)}`;
  return lessonLabelFromTags(sampleTags) ?? key.slice('lesson:'.length);
}

function unitGroupOrder(key: string, sampleTags: string[] | undefined): number {
  if (key === UNTAGGED_LESSON_KEY) return Number.MAX_SAFE_INTEGER;
  if (key.startsWith('unit:')) {
    const n = parseInt(key.slice('unit:'.length), 10);
    return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
  }
  return lessonOrderFromCard(sampleTags);
}

/** Group cards by Duolingo unit (levels combined) or skill lesson. */
export function groupCardsByUnit(cards: Card[]): LessonCardGroup[] {
  const buckets = new Map<string, Card[]>();
  for (const card of cards) {
    const key = unitGroupKeyFromCard(card.tags);
    const list = buckets.get(key) ?? [];
    list.push(card);
    buckets.set(key, list);
  }

  const groups: LessonCardGroup[] = [...buckets.entries()].map(([key, groupCards]) => {
    const sorted = sortCardsByLessonProgression(groupCards);
    return {
      key,
      label: unitGroupLabel(key, sorted[0]?.tags),
      order: unitGroupOrder(key, sorted[0]?.tags),
      cards: sorted,
    };
  });

  groups.sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
  });

  return groups;
}

export function deckHasUnitSubdecks(cards: Card[]): boolean {
  return groupCardsByUnit(cards).some((g) => g.key !== UNTAGGED_LESSON_KEY);
}

/** Unit groups with per-level breakdown for Duolingo `Unit N · Level M` lessons. */
export function groupDeckByUnitWithLevels(cards: Card[]): UnitWithLevelsGroup[] {
  return groupCardsByUnit(cards).map((unit) => {
    if (unit.key === UNTAGGED_LESSON_KEY) {
      return {
        key: unit.key,
        label: unit.label,
        order: unit.order,
        cardCount: unit.cards.length,
        isUnitRollup: false,
        levels: [
          {
            key: unit.key,
            label: unit.label,
            order: unit.order,
            cards: unit.cards,
          },
        ],
      };
    }

    if (unit.key.startsWith('unit:')) {
      const rawLevels = groupCardsByLesson(unit.cards).filter((g) => g.key !== UNTAGGED_LESSON_KEY);
      const levels = rawLevels.map((level) => ({
        ...level,
        ...levelDisplayMeta(unit.label, level.label),
        order: levelGroupOrder(level.label, level.cards[0]?.tags),
      }));
      levels.sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
      });
      return {
        key: unit.key,
        label: unit.label,
        order: unit.order,
        cardCount: unit.cards.length,
        isUnitRollup: true,
        levels,
      };
    }

    return {
      key: unit.key,
      label: unit.label,
      order: unit.order,
      cardCount: unit.cards.length,
      isUnitRollup: false,
      levels: [
        {
          key: unit.key,
          label: unit.label,
          order: unit.order,
          cards: unit.cards,
        },
      ],
    };
  });
}

/** Resolve cards + label for a deck sub-group key (`unit:N` or `lesson:*`). */
export function resolveDeckGroupCards(
  cards: Card[],
  groupKey?: string,
): { cards: Card[]; label: string | null } {
  if (!groupKey) return { cards, label: null };
  const byUnit = groupCardsByUnit(cards).find((g) => g.key === groupKey);
  if (byUnit) return { cards: byUnit.cards, label: byUnit.label };
  const byLesson = groupCardsByLesson(cards).find((g) => g.key === groupKey);
  if (byLesson) return { cards: byLesson.cards, label: byLesson.label };
  return { cards, label: null };
}

/** Infer lesson order from skill names like "Food 1", "Basics 2". */
export function inferLessonOrderFromName(lessonName: string | undefined): number | undefined {
  if (!lessonName?.trim()) return undefined;
  const sectionMatch = lessonName.match(/(?:section|unit|part)\s*(\d+)/i);
  if (sectionMatch) return parseInt(sectionMatch[1], 10);
  const tailNum = lessonName.match(/(\d+)\s*$/);
  if (tailNum) return parseInt(tailNum[1], 10);
  return undefined;
}

export function mergeLessonOrder(
  current: number | undefined,
  lessonName: string | undefined,
): number | undefined {
  if (current != null && !Number.isNaN(current)) return current;
  return inferLessonOrderFromName(lessonName);
}
