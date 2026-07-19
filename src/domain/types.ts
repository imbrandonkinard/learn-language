export type Id = string;

export type LanguagePair = {
  from: string; // e.g. "en"
  to: string; // e.g. "es"
};

export type Deck = {
  id: Id;
  name: string;
  description?: string;
  language?: LanguagePair;
  createdAt: number; // epoch ms
  updatedAt: number; // epoch ms
};

export type CardSrsState = {
  dueAt: number; // epoch ms
  intervalDays: number; // >= 0
  ease: number; // SM-2 ease factor, typically >= 1.3
  reps: number; // consecutive successful reps (q >= 3)
  lapses: number; // count of failed reviews
};

export type CardAudio = {
  mime: string; // e.g. "audio/wav"
  dataUrl: string; // "data:audio/wav;base64,..."
  startSec?: number;
  endSec?: number;
  sourceName?: string;
};

export type CardImage = {
  mime: string; // e.g. "image/png"
  dataUrl: string; // "data:image/png;base64,..."
};

/** How a card is presented during review (Kipaepae-style MCQ or classic flashcard). */
export type CardQuestionType = 'flashcard' | 'mcq_text' | 'mcq_image' | 'match_pairs' | 'word_bank';

export type MatchPair = {
  /** Native-language word or phrase (left column in review). */
  front: string;
  /** Target-language translation (right column in review). */
  back: string;
};

export type McqTextOption = {
  kind: 'text';
  text: string;
};

export type McqImageOption = {
  kind: 'image';
  image: CardImage;
  /** Optional caption for accessibility / notes. */
  label?: string;
  /** Original Duolingo CDN URL — used to map to bundled overrides. */
  sourceUrl?: string;
  /** Filename stem in `assets/duolingo-challenge-images/` (usually CDN hash). */
  assetKey?: string;
};

export type McqOption = McqTextOption | McqImageOption;

export type CardVideo = {
  mime: string; // e.g. "video/mp4"
  dataUrl: string; // "data:video/mp4;base64,..."
  startSec?: number;
  endSec?: number;
  sourceName?: string;
};

/** User-recorded pronunciation for one local calendar day (persisted with card; syncs with cloud backup). */
export type CardPronunciationTake = {
  id: Id;
  recordedAt: number;
  /** Local calendar day YYYY-MM-DD; legacy clips omit this (inferred from `recordedAt`). */
  dayKey?: string;
  mime: string;
  dataUrl: string;
  /** Soft-remove; restore by clearing (undo). */
  deletedAt?: number;
};

export type TeachingText = {
  id: Id;
  title: string;
  createdAt: number;
  updatedAt: number;
};

export type TeachingSource = {
  label: string;
  details?: string;
  url?: string;
};

export type TeachingEntry = {
  id: Id;
  textId: Id;
  chapterLabel: string;
  verseLabel: string;
  sources?: TeachingSource[];
  sanskritText: string;
  transliteration: string;
  translation: string;
  derivedTranslation?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
};

export type TeachingWordStudy = {
  id: Id;
  entryId: Id;
  verseLabel?: string;
  sanskritWord?: string;
  transliterationWord: string;
  englishGloss: string;
  hawaiianEquivalent: string;
  englishWordBreakdown?: Array<{
    englishWord: string;
    hawaiianWord?: string;
  }>;
  derivedHawaiianSentence?: string;
  exampleSentence: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
};

export type Card = {
  id: Id;
  deckId: Id;
  front: string;
  back: string;
  notes?: string;
  audio?: CardAudio;
  video?: CardVideo;
  image?: CardImage;
  /** At most one active clip per local calendar day; syncs via cloud backup. */
  pronunciationTakes?: CardPronunciationTake[];
  /** Shared labels (e.g. lemma, topic). Same tag on multiple cards groups them in Vocab. */
  tags?: string[];
  /** Review format; omit for classic front/back flashcards. */
  questionType?: CardQuestionType;
  /** Two to four choices when `questionType` is `mcq_text` or `mcq_image`. */
  mcqOptions?: McqOption[];
  /** Index into `mcqOptions` (0–3) for the correct choice. */
  correctOptionIndex?: number;
  /** Word pairs when `questionType` is `match_pairs` (Duolingo-style matching). */
  matchPairs?: MatchPair[];
  /** Tap tokens when `questionType` is `word_bank` (build translation from word bank). */
  wordBank?: string[];
  /** Lineage: persisted library entry this clip/full playback references when embedded bytes are omitted or trimmed */
  sourceVideoId?: Id;
  /** Playback window when studying via library (`sourceVideoId`) without an embedded clip. */
  sourcePlaybackRange?: { startSec: number; endSec: number };
  createdAt: number;
  updatedAt: number;
  suspended?: boolean;
  srs: CardSrsState;
};

/** Timed transcript cue stored with a library video (same shape as Import cue rows). */
export type SourceVideoTranscriptSegment = {
  startSec: number;
  endSec?: number;
  text: string;
  /** Stable editor id (optional on legacy data). */
  cueId?: string;
};

/** Full imported video kept for future clipping / full-video cards (persisted in AppData). */
export type SourceVideo = {
  id: Id;
  name: string;
  mime: string;
  dataUrl: string;
  durationSec?: number;
  createdAt: number;
  /** Parsed timed cues; survives reopening without re-uploading transcript files. */
  transcriptSegments?: SourceVideoTranscriptSegment[];
  /** Editable filled transcript text for the last clip range (optional scratch). */
  transcriptPlain?: string;
  /** Raw pasted/uploaded transcript source (VTT/SRT/HTML) for re-parse without refetch. */
  transcriptRawInput?: string;
  transcriptUpdatedAt?: number;
  /** Import editor clip bounds (seconds); autosaved with transcript when linked to library. */
  editorClipRange?: { startSec: number; endSec: number };
};

export type Grade = 0 | 1 | 2 | 3 | 4 | 5;

export type ReviewLog = {
  id: Id;
  cardId: Id;
  deckId: Id;
  reviewedAt: number;
  grade: Grade;
  nextDueAt: number;
  intervalDays: number;
  ease: number;
};

export type AppData = {
  /** `2` includes imported videos plus teachings/verse-study collections. */
  version: 2;
  decks: Deck[];
  cards: Card[];
  reviews: ReviewLog[];
  sourceVideos: SourceVideo[];
  teachingTexts: TeachingText[];
  teachingEntries: TeachingEntry[];
  teachingWordStudies: TeachingWordStudy[];
};

