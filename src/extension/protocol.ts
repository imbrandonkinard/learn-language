/** Message contract shared by the Chrome extension and the web app. */

import type { CardQuestionType, MatchPair, McqOption } from '@/src/domain/types';
import type { StudyMeta } from '@/src/domain/studyTags';

export const EXTENSION_MESSAGE_SOURCE = 'learn-languages-extension' as const;

/** Where a card was captured — matches extension `sources.js` presets. */
export type ExtensionCardSource =
  | 'duolingo'
  | 'wehewehe'
  | 'newspaper'
  | 'manual';

export type ExtensionImportCard = {
  front: string;
  back: string;
  notes?: string;
  tags?: string[];
  /** Origin preset for tagging and deck grouping. */
  source?: ExtensionCardSource;
  questionType?: CardQuestionType;
  mcqOptions?: McqOption[];
  correctOptionIndex?: number;
  matchPairs?: MatchPair[];
  /** Full pair pool for match-pairs exercises (extension queue). */
  matchPairsDeck?: MatchPair[];
  wordBank?: string[];
  /** Override deck for this card when syncing a mixed queue. */
  deckName?: string;
  /** Language / lesson / activity for targeted study (stored as `lang:`, `lesson:`, `activity:` tags). */
  study?: StudyMeta;
};

export type ExtensionImportPayload = {
  deckName: string;
  deckId?: string;
  language?: { from: string; to: string };
  skill?: string;
  source?: ExtensionCardSource;
  /** Default activity for cards in this batch without per-card study.activity. */
  activity?: string;
  /** Default lesson order for the batch (Duolingo skill index). */
  lessonOrder?: number;
  cards: ExtensionImportCard[];
};

export type ExtensionImportMessage = {
  source: typeof EXTENSION_MESSAGE_SOURCE;
  type: 'LL_IMPORT_CARDS';
  payload: ExtensionImportPayload;
};

export type ExtensionImportCardOutcome = 'added' | 'updated' | 'rejected';

export type ExtensionImportResult = {
  deckId: string;
  deckName: string;
  added: number;
  /** Cards merged into an existing deck entry with the same identity key. */
  updated?: number;
  /** Cards that could not be imported (missing required fields). */
  rejected?: number;
  skipped: number;
  /** One outcome per card in the import payload, in order. */
  outcomes?: ExtensionImportCardOutcome[];
};

export function isExtensionImportMessage(data: unknown): data is ExtensionImportMessage {
  if (!data || typeof data !== 'object') return false;
  const m = data as Record<string, unknown>;
  return (
    m.source === EXTENSION_MESSAGE_SOURCE &&
    m.type === 'LL_IMPORT_CARDS' &&
    typeof m.payload === 'object' &&
    m.payload != null
  );
}
