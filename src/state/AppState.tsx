import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from 'react';

import { deduplicateAppCards, mergeExtensionImport } from '@/src/extension/mergeImport';
import type { ExtensionImportPayload, ExtensionImportResult } from '@/src/extension/protocol';
import { consolidateDuolingoDecks } from '@/src/domain/duolingoDecks';
import { normalizeTagKey } from '@/src/domain/cardTags';
import { makeId } from '@/src/domain/id';
import { sortCardsByLessonProgression } from '@/src/domain/wordTags';
import type {
  AppData,
  Card,
  CardAudio,
  CardImage,
  CardQuestionType,
  CardVideo,
  Deck,
  Grade,
  MatchPair,
  McqOption,
  ReviewLog,
  SourceVideo,
  TeachingEntry,
  TeachingSource,
  TeachingText,
  TeachingWordStudy,
} from '@/src/domain/types';
import { makeNewCardSrs, sm2Next } from '@/src/srs/sm2';
import { loadAppData, saveAppData } from '@/src/storage/persist';

type State = {
  hydrated: boolean;
  data: AppData;
};

type Action =
  | { type: 'HYDRATE'; data: AppData }
  | { type: 'ADD_DECK'; deck: Deck }
  | { type: 'ADD_CARD'; card: Card }
  | { type: 'UPDATE_CARD'; card: Card }
  | { type: 'DELETE_CARD'; cardId: string }
  | { type: 'REVIEW_CARD'; cardId: string; grade: Grade; now: number }
  | { type: 'ADD_SOURCE_VIDEO'; video: SourceVideo }
  | { type: 'UPDATE_SOURCE_VIDEO'; id: string; patch: Partial<Omit<SourceVideo, 'id' | 'createdAt'>> }
  | { type: 'DELETE_SOURCE_VIDEO'; id: string }
  | { type: 'ADD_TEACHING_TEXT'; text: TeachingText }
  | { type: 'UPDATE_TEACHING_TEXT'; text: TeachingText }
  | { type: 'DELETE_TEACHING_TEXT'; textId: string }
  | { type: 'ADD_TEACHING_ENTRY'; entry: TeachingEntry }
  | { type: 'UPDATE_TEACHING_ENTRY'; entry: TeachingEntry }
  | { type: 'DELETE_TEACHING_ENTRY'; entryId: string }
  | { type: 'ADD_TEACHING_WORD_STUDY'; study: TeachingWordStudy }
  | { type: 'UPDATE_TEACHING_WORD_STUDY'; study: TeachingWordStudy }
  | { type: 'DELETE_TEACHING_WORD_STUDY'; studyId: string };

const emptyData: AppData = {
  version: 2,
  decks: [],
  cards: [],
  reviews: [],
  sourceVideos: [],
  teachingTexts: [],
  teachingEntries: [],
  teachingWordStudies: [],
};

function repairWordBankCards(data: AppData): AppData {
  let changed = false;
  const cards = data.cards.map((c) => {
    if ((c.wordBank?.length ?? 0) >= 2 && c.questionType !== 'word_bank') {
      changed = true;
      return { ...c, questionType: 'word_bank' as const };
    }
    return c;
  });
  return changed ? { ...data, cards } : data;
}

function normalizeTeachingWordBreakdown(
  breakdown?: TeachingWordStudy['englishWordBreakdown'],
): TeachingWordStudy['englishWordBreakdown'] | undefined {
  const normalized = (breakdown ?? [])
    .map((row) => {
      const englishWord = row.englishWord?.trim() ?? '';
      const hawaiianWord = row.hawaiianWord?.trim() ? row.hawaiianWord.trim() : undefined;
      if (!englishWord && !hawaiianWord) return null;
      return {
        englishWord,
        hawaiianWord,
      };
    })
    .filter((row): row is NonNullable<TeachingWordStudy['englishWordBreakdown']>[number] => !!row);
  return normalized.length ? normalized : undefined;
}

function normalizeTeachingWordStudy(study: TeachingWordStudy): TeachingWordStudy {
  return {
    ...study,
    verseLabel: study.verseLabel?.trim() ? study.verseLabel.trim() : undefined,
    englishWordBreakdown: normalizeTeachingWordBreakdown(study.englishWordBreakdown),
    derivedHawaiianSentence: study.derivedHawaiianSentence?.trim()
      ? study.derivedHawaiianSentence.trim()
      : undefined,
  };
}

function ensureTeachingCollections(data: AppData): AppData {
  const teachingTexts = Array.isArray(data.teachingTexts) ? data.teachingTexts : [];
  const teachingEntries = Array.isArray(data.teachingEntries)
    ? data.teachingEntries.map((entry) => normalizeTeachingEntry(entry as TeachingEntry))
    : [];
  const teachingWordStudies = Array.isArray(data.teachingWordStudies)
    ? data.teachingWordStudies.map((study) => normalizeTeachingWordStudy(study as TeachingWordStudy))
    : [];
  if (
    teachingTexts === data.teachingTexts &&
    teachingEntries === data.teachingEntries &&
    teachingWordStudies === data.teachingWordStudies
  ) {
    return data;
  }
  return { ...data, teachingTexts, teachingEntries, teachingWordStudies };
}

type LegacyTeachingEntry = TeachingEntry & {
  sourceLabel?: string;
  sourceUrl?: string;
};

function normalizeTeachingSources(
  sources?: TeachingSource[],
  legacyLabel?: string,
  legacyUrl?: string,
): TeachingSource[] | undefined {
  const normalized = (Array.isArray(sources) ? sources : [])
    .map((source) => {
      const label = source.label?.trim() ?? '';
      const details = source.details?.trim() ? source.details.trim() : undefined;
      const url = source.url?.trim() ? source.url.trim() : undefined;
      if (!label && !details && !url) return null;
      return {
        label: label || 'Source',
        details,
        url,
      };
    })
    .filter((source): source is TeachingSource => !!source);
  if (!normalized.length && (legacyLabel?.trim() || legacyUrl?.trim())) {
    return [
      {
        label: legacyLabel?.trim() || 'Source',
        url: legacyUrl?.trim() ? legacyUrl.trim() : undefined,
      },
    ];
  }
  return normalized.length ? normalized : undefined;
}

function normalizeTeachingEntry(entry: TeachingEntry): TeachingEntry {
  const legacyEntry = entry as LegacyTeachingEntry;
  const { sourceLabel: _sourceLabel, sourceUrl: _sourceUrl, ...rest } = legacyEntry;
  return {
    ...rest,
    sources: normalizeTeachingSources(legacyEntry.sources, legacyEntry.sourceLabel, legacyEntry.sourceUrl),
  };
}

function normalizeAppData(data: AppData): AppData {
  return deduplicateAppCards(consolidateDuolingoDecks(repairWordBankCards(ensureTeachingCollections(data))));
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'HYDRATE':
      return { hydrated: true, data: normalizeAppData(action.data) };
    case 'ADD_DECK':
      return { ...state, data: { ...state.data, decks: [action.deck, ...state.data.decks] } };
    case 'ADD_CARD':
      return { ...state, data: { ...state.data, cards: [action.card, ...state.data.cards] } };
    case 'UPDATE_CARD':
      return {
        ...state,
        data: {
          ...state.data,
          cards: state.data.cards.map((c) => (c.id === action.card.id ? action.card : c)),
        },
      };
    case 'DELETE_CARD':
      return {
        ...state,
        data: {
          ...state.data,
          cards: state.data.cards.filter((c) => c.id !== action.cardId),
          reviews: state.data.reviews.filter((r) => r.cardId !== action.cardId),
        },
      };
    case 'ADD_SOURCE_VIDEO':
      return {
        ...state,
        data: { ...state.data, sourceVideos: [action.video, ...state.data.sourceVideos] },
      };
    case 'UPDATE_SOURCE_VIDEO':
      return {
        ...state,
        data: {
          ...state.data,
          sourceVideos: state.data.sourceVideos.map((v) =>
            v.id === action.id ? { ...v, ...action.patch } : v,
          ),
        },
      };
    case 'DELETE_SOURCE_VIDEO':
      return {
        ...state,
        data: {
          ...state.data,
          sourceVideos: state.data.sourceVideos.filter((v) => v.id !== action.id),
        },
      };
    case 'ADD_TEACHING_TEXT':
      return {
        ...state,
        data: { ...state.data, teachingTexts: [action.text, ...state.data.teachingTexts] },
      };
    case 'UPDATE_TEACHING_TEXT':
      return {
        ...state,
        data: {
          ...state.data,
          teachingTexts: state.data.teachingTexts.map((t) => (t.id === action.text.id ? action.text : t)),
        },
      };
    case 'DELETE_TEACHING_TEXT': {
      const entryIds = new Set(
        state.data.teachingEntries.filter((e) => e.textId === action.textId).map((e) => e.id),
      );
      return {
        ...state,
        data: {
          ...state.data,
          teachingTexts: state.data.teachingTexts.filter((t) => t.id !== action.textId),
          teachingEntries: state.data.teachingEntries.filter((e) => e.textId !== action.textId),
          teachingWordStudies: state.data.teachingWordStudies.filter((s) => !entryIds.has(s.entryId)),
        },
      };
    }
    case 'ADD_TEACHING_ENTRY':
      return {
        ...state,
        data: { ...state.data, teachingEntries: [action.entry, ...state.data.teachingEntries] },
      };
    case 'UPDATE_TEACHING_ENTRY':
      return {
        ...state,
        data: {
          ...state.data,
          teachingEntries: state.data.teachingEntries.map((e) => (e.id === action.entry.id ? action.entry : e)),
        },
      };
    case 'DELETE_TEACHING_ENTRY':
      return {
        ...state,
        data: {
          ...state.data,
          teachingEntries: state.data.teachingEntries.filter((e) => e.id !== action.entryId),
          teachingWordStudies: state.data.teachingWordStudies.filter((s) => s.entryId !== action.entryId),
        },
      };
    case 'ADD_TEACHING_WORD_STUDY':
      return {
        ...state,
        data: { ...state.data, teachingWordStudies: [action.study, ...state.data.teachingWordStudies] },
      };
    case 'UPDATE_TEACHING_WORD_STUDY':
      return {
        ...state,
        data: {
          ...state.data,
          teachingWordStudies: state.data.teachingWordStudies.map((s) =>
            s.id === action.study.id ? action.study : s,
          ),
        },
      };
    case 'DELETE_TEACHING_WORD_STUDY':
      return {
        ...state,
        data: {
          ...state.data,
          teachingWordStudies: state.data.teachingWordStudies.filter((s) => s.id !== action.studyId),
        },
      };
    case 'REVIEW_CARD': {
      const card = state.data.cards.find((c) => c.id === action.cardId);
      if (!card) return state;

      const next = sm2Next(action.now, card.srs, action.grade).srs;
      const updated: Card = { ...card, srs: next, updatedAt: action.now };

      const log: ReviewLog = {
        id: makeId('rev'),
        cardId: updated.id,
        deckId: updated.deckId,
        reviewedAt: action.now,
        grade: action.grade,
        nextDueAt: next.dueAt,
        intervalDays: next.intervalDays,
        ease: next.ease,
      };

      return {
        ...state,
        data: {
          ...state.data,
          cards: state.data.cards.map((c) => (c.id === updated.id ? updated : c)),
          reviews: [log, ...state.data.reviews].slice(0, 5000),
        },
      };
    }
    default:
      return state;
  }
}

export type CardLineageOpts = {
  sourceVideoId?: string;
  sourcePlaybackRange?: { startSec: number; endSec: number };
};

export type AddCardQuestionOpts = {
  questionType?: CardQuestionType;
  mcqOptions?: McqOption[];
  correctOptionIndex?: number;
  matchPairs?: MatchPair[];
};

export type AddTeachingEntryInput = {
  textId: string;
  chapterLabel: string;
  verseLabel: string;
  sources?: TeachingSource[];
  sanskritText: string;
  transliteration: string;
  translation: string;
  derivedTranslation?: string;
  notes?: string;
};

export type AddTeachingWordStudyInput = {
  entryId: string;
  verseLabel?: string;
  sanskritWord?: string;
  transliterationWord: string;
  englishGloss: string;
  hawaiianEquivalent: string;
  englishWordBreakdown?: TeachingWordStudy['englishWordBreakdown'];
  derivedHawaiianSentence?: string;
  exampleSentence: string;
  notes?: string;
};

type Api = {
  state: State;

  addDeck(name: string, description?: string): void;
  addCard(
    deckId: string,
    front: string,
    back: string,
    notes?: string,
    media?: { audio?: CardAudio; video?: CardVideo; image?: CardImage },
    lineage?: CardLineageOpts,
    question?: AddCardQuestionOpts,
  ): void;
  reviewCard(cardId: string, grade: Grade): void;
  updateCard(card: Card): void;
  deleteCard(cardId: string): void;

  getDecks(): Deck[];
  getCardsByDeck(deckId: string): Card[];
  getDueCards(now: number): Card[];
  getDueCardsByDeck(deckId: string, now: number): Card[];
  getDueCardsByTag(tagKey: string, now: number): Card[];
  getDueCountByDeck(now: number): Record<string, number>;

  /** Replace all local data (e.g. after importing a backup file). Persists immediately. */
  restoreFromBackup(data: AppData): void;

  /** Merge cards from the Chrome extension (web only). Dedupes by front+back per deck. */
  importFromExtension(payload: ExtensionImportPayload): { result: ExtensionImportResult; data: AppData };

  addSourceVideo(payload: Omit<SourceVideo, 'id' | 'createdAt'>): string;
  updateSourceVideo(id: string, patch: Partial<Omit<SourceVideo, 'id' | 'createdAt'>>): void;
  deleteSourceVideo(id: string): void;
  getSourceVideos(): SourceVideo[];

  addTeachingText(title: string): string;
  updateTeachingText(text: TeachingText): void;
  deleteTeachingText(textId: string): void;
  getTeachingTexts(): TeachingText[];

  addTeachingEntry(input: AddTeachingEntryInput): string;
  updateTeachingEntry(entry: TeachingEntry): void;
  deleteTeachingEntry(entryId: string): void;
  getTeachingEntries(textId?: string): TeachingEntry[];

  addTeachingWordStudy(input: AddTeachingWordStudyInput): string;
  updateTeachingWordStudy(study: TeachingWordStudy): void;
  deleteTeachingWordStudy(studyId: string): void;
  getTeachingWordStudies(entryId: string): TeachingWordStudy[];
};

const Ctx = createContext<Api | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, { hydrated: false, data: emptyData });

  const updateSourceVideo = useCallback((id: string, patch: Partial<Omit<SourceVideo, 'id' | 'createdAt'>>) => {
    dispatch({ type: 'UPDATE_SOURCE_VIDEO', id, patch });
  }, []);

  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePersist = useCallback((next: AppData) => {
    if (persistTimer.current) clearTimeout(persistTimer.current);
    persistTimer.current = setTimeout(() => {
      saveAppData(next).catch((e) => console.error('[persist] save failed', e));
    }, 250);
  }, []);

  useEffect(() => {
    loadAppData()
      .then((loaded) => {
        if (loaded) dispatch({ type: 'HYDRATE', data: loaded });
        else dispatch({ type: 'HYDRATE', data: emptyData });
      })
      .catch(() => dispatch({ type: 'HYDRATE', data: emptyData }));
  }, []);

  // Persist on any data change (after hydration).
  const prevDataJson = useRef<string | null>(null);
  useEffect(() => {
    if (!state.hydrated) return;
    const json = JSON.stringify(state.data);
    if (prevDataJson.current === json) return;
    prevDataJson.current = json;
    schedulePersist(state.data);
  }, [state.data, state.hydrated, schedulePersist]);

  const api = useMemo<Api>(() => {
    return {
      state,
      addDeck(name, description) {
        const now = Date.now();
        const deck: Deck = { id: makeId('deck'), name: name.trim(), description, createdAt: now, updatedAt: now };
        dispatch({ type: 'ADD_DECK', deck });
      },
      addCard(deckId, front, back, notes, media, lineage, question) {
        const now = Date.now();
        const qType = question?.questionType ?? 'flashcard';
        const card: Card = {
          id: makeId('card'),
          deckId,
          front: front.trim(),
          back: back.trim(),
          notes: notes?.trim() ? notes.trim() : undefined,
          audio: media?.audio,
          video: media?.video,
          image: media?.image,
          sourceVideoId: lineage?.sourceVideoId,
          sourcePlaybackRange: lineage?.sourcePlaybackRange,
          questionType: qType === 'flashcard' ? undefined : qType,
          mcqOptions:
            qType === 'mcq_text' || qType === 'mcq_image' ? question?.mcqOptions : undefined,
          correctOptionIndex:
            qType === 'mcq_text' || qType === 'mcq_image' ? question?.correctOptionIndex : undefined,
          matchPairs: qType === 'match_pairs' ? question?.matchPairs : undefined,
          createdAt: now,
          updatedAt: now,
          srs: makeNewCardSrs(now),
        };
        dispatch({ type: 'ADD_CARD', card });
      },
      reviewCard(cardId, grade) {
        dispatch({ type: 'REVIEW_CARD', cardId, grade, now: Date.now() });
      },
      updateCard(card) {
        dispatch({ type: 'UPDATE_CARD', card });
      },
      deleteCard(cardId) {
        dispatch({ type: 'DELETE_CARD', cardId });
      },
      getDecks() {
        return state.data.decks.slice().sort((a, b) => b.updatedAt - a.updatedAt);
      },
      getCardsByDeck(deckId) {
        return state.data.cards.filter((c) => c.deckId === deckId);
      },
      getDueCards(now) {
        return state.data.cards
          .filter((c) => !c.suspended && c.srs.dueAt <= now)
          .sort((a, b) => a.srs.dueAt - b.srs.dueAt);
      },
      getDueCardsByDeck(deckId, now) {
        return state.data.cards
          .filter((c) => c.deckId === deckId)
          .filter((c) => !c.suspended && c.srs.dueAt <= now)
          .sort((a, b) => a.srs.dueAt - b.srs.dueAt);
      },
      getDueCardsByTag(tagKey, now) {
        const tk = normalizeTagKey(tagKey);
        const queue = state.data.cards
          .filter((c) => !c.suspended && c.srs.dueAt <= now)
          .filter((c) => (c.tags ?? []).some((t) => normalizeTagKey(t) === tk));
        if (tk.startsWith('word:')) {
          return sortCardsByLessonProgression(queue);
        }
        return queue.sort((a, b) => a.srs.dueAt - b.srs.dueAt);
      },
      getDueCountByDeck(now) {
        const map: Record<string, number> = {};
        for (const c of state.data.cards) {
          if (c.suspended) continue;
          if (c.srs.dueAt > now) continue;
          map[c.deckId] = (map[c.deckId] ?? 0) + 1;
        }
        return map;
      },
      restoreFromBackup(data: AppData) {
        const normalized: AppData = {
          ...data,
          version: 2,
          sourceVideos: Array.isArray(data.sourceVideos) ? data.sourceVideos : [],
          teachingTexts: Array.isArray(data.teachingTexts) ? data.teachingTexts : [],
          teachingEntries: Array.isArray(data.teachingEntries) ? data.teachingEntries : [],
          teachingWordStudies: Array.isArray(data.teachingWordStudies) ? data.teachingWordStudies : [],
        };
        const json = JSON.stringify(normalized);
        prevDataJson.current = json;
        if (persistTimer.current) clearTimeout(persistTimer.current);
        dispatch({ type: 'HYDRATE', data: normalized });
        void saveAppData(normalized);
      },
      importFromExtension(payload) {
        const { data: next, result } = mergeExtensionImport(state.data, payload);
        const json = JSON.stringify(next);
        prevDataJson.current = json;
        if (persistTimer.current) clearTimeout(persistTimer.current);
        dispatch({ type: 'HYDRATE', data: next });
        void saveAppData(next);
        return { result, data: next };
      },
      addSourceVideo(payload) {
        const now = Date.now();
        const id = makeId('srcvid');
        const video: SourceVideo = {
          id,
          name: payload.name.trim() || 'Video',
          mime: payload.mime,
          dataUrl: payload.dataUrl,
          durationSec: payload.durationSec,
          createdAt: now,
          transcriptSegments: payload.transcriptSegments,
          transcriptPlain: payload.transcriptPlain,
          transcriptRawInput: payload.transcriptRawInput,
          transcriptUpdatedAt: payload.transcriptUpdatedAt ?? (payload.transcriptSegments?.length ? now : undefined),
          editorClipRange: payload.editorClipRange,
        };
        dispatch({ type: 'ADD_SOURCE_VIDEO', video });
        return id;
      },
      updateSourceVideo,
      deleteSourceVideo(id) {
        dispatch({ type: 'DELETE_SOURCE_VIDEO', id });
      },
      getSourceVideos() {
        return state.data.sourceVideos.slice().sort((a, b) => b.createdAt - a.createdAt);
      },
      addTeachingText(title) {
        const trimmed = title.trim();
        const existing = state.data.teachingTexts.find(
          (t) => t.title.trim().toLowerCase() === trimmed.toLowerCase(),
        );
        if (existing) return existing.id;
        const now = Date.now();
        const text: TeachingText = {
          id: makeId('text'),
          title: trimmed,
          createdAt: now,
          updatedAt: now,
        };
        dispatch({ type: 'ADD_TEACHING_TEXT', text });
        return text.id;
      },
      updateTeachingText(text) {
        dispatch({ type: 'UPDATE_TEACHING_TEXT', text: { ...text, updatedAt: Date.now() } });
      },
      deleteTeachingText(textId) {
        dispatch({ type: 'DELETE_TEACHING_TEXT', textId });
      },
      getTeachingTexts() {
        return state.data.teachingTexts
          .slice()
          .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
      },
      addTeachingEntry(input) {
        const now = Date.now();
        const entry: TeachingEntry = {
          id: makeId('verse'),
          textId: input.textId,
          chapterLabel: input.chapterLabel.trim(),
          verseLabel: input.verseLabel.trim(),
          sources: normalizeTeachingSources(input.sources),
          sanskritText: input.sanskritText.trim(),
          transliteration: input.transliteration.trim(),
          translation: input.translation.trim(),
          derivedTranslation: input.derivedTranslation?.trim() ? input.derivedTranslation.trim() : undefined,
          notes: input.notes?.trim() ? input.notes.trim() : undefined,
          createdAt: now,
          updatedAt: now,
        };
        dispatch({ type: 'ADD_TEACHING_ENTRY', entry });
        return entry.id;
      },
      updateTeachingEntry(entry) {
        dispatch({ type: 'UPDATE_TEACHING_ENTRY', entry: normalizeTeachingEntry({ ...entry, updatedAt: Date.now() }) });
      },
      deleteTeachingEntry(entryId) {
        dispatch({ type: 'DELETE_TEACHING_ENTRY', entryId });
      },
      getTeachingEntries(textId) {
        const rows = textId
          ? state.data.teachingEntries.filter((e) => e.textId === textId)
          : state.data.teachingEntries;
        return rows
          .slice()
          .sort((a, b) => {
            const chapterCmp = a.chapterLabel.localeCompare(b.chapterLabel, undefined, {
              sensitivity: 'base',
              numeric: true,
            });
            if (chapterCmp !== 0) return chapterCmp;
            const verseCmp = a.verseLabel.localeCompare(b.verseLabel, undefined, {
              sensitivity: 'base',
              numeric: true,
            });
            if (verseCmp !== 0) return verseCmp;
            return a.createdAt - b.createdAt;
          });
      },
      addTeachingWordStudy(input) {
        const now = Date.now();
        const study: TeachingWordStudy = normalizeTeachingWordStudy({
          id: makeId('wordstudy'),
          entryId: input.entryId,
          verseLabel: input.verseLabel,
          sanskritWord: input.sanskritWord?.trim() ? input.sanskritWord.trim() : undefined,
          transliterationWord: input.transliterationWord.trim(),
          englishGloss: input.englishGloss.trim(),
          hawaiianEquivalent: input.hawaiianEquivalent.trim(),
          englishWordBreakdown: input.englishWordBreakdown,
          derivedHawaiianSentence: input.derivedHawaiianSentence,
          exampleSentence: input.exampleSentence.trim(),
          notes: input.notes?.trim() ? input.notes.trim() : undefined,
          createdAt: now,
          updatedAt: now,
        });
        dispatch({ type: 'ADD_TEACHING_WORD_STUDY', study });
        return study.id;
      },
      updateTeachingWordStudy(study) {
        dispatch({
          type: 'UPDATE_TEACHING_WORD_STUDY',
          study: normalizeTeachingWordStudy({ ...study, updatedAt: Date.now() }),
        });
      },
      deleteTeachingWordStudy(studyId) {
        dispatch({ type: 'DELETE_TEACHING_WORD_STUDY', studyId });
      },
      getTeachingWordStudies(entryId) {
        return state.data.teachingWordStudies
          .filter((s) => s.entryId === entryId)
          .slice()
          .sort((a, b) => a.createdAt - b.createdAt);
      },
    };
  }, [state, updateSourceVideo]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useAppState(): Api {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAppState must be used inside AppStateProvider');
  return ctx;
}

