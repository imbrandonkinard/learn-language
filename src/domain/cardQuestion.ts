import type { Card, CardQuestionType, McqImageOption, McqOption, McqTextOption } from '@/src/domain/types';

export const MCQ_OPTION_COUNT = 4;
export const MCQ_OPTION_MIN = 2;
export const MCQ_OPTION_MAX = 4;

export function mcqOptionCount(card: Card): number {
  const n = card.mcqOptions?.length ?? 0;
  return n >= MCQ_OPTION_MIN && n <= MCQ_OPTION_MAX ? n : MCQ_OPTION_COUNT;
}

export function cardQuestionType(card: Card): CardQuestionType {
  return card.questionType ?? 'flashcard';
}

export function isMcqCard(card: Card): boolean {
  const t = cardQuestionType(card);
  return t === 'mcq_text' || t === 'mcq_image';
}

export function isMatchPairsCard(card: Card): boolean {
  return cardQuestionType(card) === 'match_pairs' && (card.matchPairs?.length ?? 0) >= 2;
}

export function isWordBankCard(card: Card): boolean {
  const bankLen = card.wordBank?.length ?? 0;
  if (bankLen < 2) return false;
  const t = cardQuestionType(card);
  if (t === 'word_bank') return true;
  // Older imports may have `wordBank` without `questionType`.
  if (!card.questionType && !isMcqCard(card) && !isMatchPairsCard(card)) return true;
  return false;
}

export function wordBankInstruction(notes?: string): string {
  const n = String(notes || '').trim();
  if (!n) return 'Write the translation using the word bank.';
  return n.replace(/^Duolingo:\s*/i, '').trim() || 'Write the translation using the word bank.';
}

export function isInteractiveReviewCard(card: Card): boolean {
  return isMcqCard(card) || isMatchPairsCard(card) || isWordBankCard(card);
}

export function questionTypeLabel(type: CardQuestionType): string {
  switch (type) {
    case 'mcq_text':
      return 'Text choices';
    case 'mcq_image':
      return '4 picture choices';
    case 'match_pairs':
      return 'Match pairs';
    case 'word_bank':
      return 'Word bank';
    default:
      return 'Flashcard';
  }
}

export function emptyMcqTextOptions(): McqTextOption[] {
  return Array.from({ length: MCQ_OPTION_COUNT }, () => ({ kind: 'text' as const, text: '' }));
}

export function emptyMcqImageOptions(): McqImageOption[] {
  return Array.from({ length: MCQ_OPTION_COUNT }, () => ({
    kind: 'image' as const,
    image: { mime: 'image/jpeg', dataUrl: '' },
  }));
}

export function validateMcqDraft(
  questionType: CardQuestionType,
  front: string,
  back: string,
  options: McqOption[],
  correctIndex: number,
): string | null {
  if (questionType === 'flashcard') {
    if (!front.trim() || !back.trim()) return 'Prompt and answer are required.';
    return null;
  }
  if (!front.trim()) return 'Prompt word or phrase is required.';
  if (!back.trim()) return 'Correct answer label is required (used after you pick).';
  if (options.length < MCQ_OPTION_MIN || options.length > MCQ_OPTION_MAX) {
    return `Between ${MCQ_OPTION_MIN} and ${MCQ_OPTION_MAX} options are required.`;
  }
  if (correctIndex < 0 || correctIndex >= options.length) return 'Pick which option is correct.';

  if (questionType === 'mcq_text') {
    const texts = options.map((o) => (o.kind === 'text' ? o.text.trim() : ''));
    if (texts.some((t) => !t)) return 'All text options must be filled in.';
    const correct = texts[correctIndex];
    if (correct !== back.trim()) {
      return 'The correct option text should match the answer field.';
    }
    return null;
  }

  const images = options as McqImageOption[];
  if (images.some((o) => !o.image?.dataUrl)) return 'All pictures must be uploaded.';
  return null;
}

/** Display order for review; shuffles distractors while keeping stable per session key. */
export function mcqDisplayOrder(card: Card, sessionKey: number): number[] {
  const n = mcqOptionCount(card);
  const base = Array.from({ length: n }, (_, i) => i);
  const seed = hashSeed(`${card.id}:${sessionKey}`);
  return shuffleWithSeed(base, seed);
}

function hashSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function shuffleWithSeed<T>(arr: T[], seed: number): T[] {
  const out = [...arr];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function mcqOptionAt(card: Card, displayIndex: number, sessionKey: number): McqOption | null {
  const order = mcqDisplayOrder(card, sessionKey);
  const src = order[displayIndex];
  return card.mcqOptions?.[src] ?? null;
}

export function isCorrectMcqPick(card: Card, displayIndex: number, sessionKey: number): boolean {
  if (card.correctOptionIndex == null) return false;
  const order = mcqDisplayOrder(card, sessionKey);
  return order[displayIndex] === card.correctOptionIndex;
}

export type ShuffledMatchSide = { pairIndex: number; text: string };

/** Independent shuffles for native (front) and target (back) columns. */
export function shuffledMatchSides(
  card: Card,
  sessionKey: number,
): { left: ShuffledMatchSide[]; right: ShuffledMatchSide[] } {
  const pairs = card.matchPairs ?? [];
  const left = pairs.map((p, pairIndex) => ({ pairIndex, text: p.front }));
  const right = pairs.map((p, pairIndex) => ({ pairIndex, text: p.back }));
  return {
    left: shuffleWithSeed(left, hashSeed(`${card.id}:L:${sessionKey}`)),
    right: shuffleWithSeed(right, hashSeed(`${card.id}:R:${sessionKey}`)),
  };
}

export function normalizeWordBankSentence(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Display order for review — preserves Duolingo capture order (no reshuffle). */
export function wordBankDisplayOrder(card: Card, _sessionKey?: number): number[] {
  const n = card.wordBank?.length ?? 0;
  return Array.from({ length: n }, (_, i) => i);
}

export function isCorrectWordBankAnswer(card: Card, pickedIndices: number[]): boolean {
  const bank = card.wordBank ?? [];
  const built = pickedIndices.map((i) => bank[i]).join(' ');
  return normalizeWordBankSentence(built) === normalizeWordBankSentence(card.back);
}
