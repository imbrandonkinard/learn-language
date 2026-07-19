import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View as RNView } from 'react-native';
import { useRouter } from 'expo-router';

import { Text, View } from '@/components/Themed';
import { findReusableTeachingWordStudy } from '@/src/domain/teachingWordStudy';
import type { TeachingSource, TeachingWordStudy } from '@/src/domain/types';
import { useAppState } from '@/src/state/AppState';

type VerseDraft = {
  textTitle: string;
  chapterLabel: string;
  notes: string;
};

type WordTableDraft = {
  verseLabel: string;
  sanskritWord: string;
  englishGloss: string;
  hawaiianEquivalent: string;
  englishWordBreakdown: NonNullable<TeachingWordStudy['englishWordBreakdown']>;
  derivedHawaiianSentence: string;
};

type VerseEntryRow = {
  id: string;
  verseLabel: string;
  sanskritText: string;
  transliteration: string;
  translation: string;
  derivedTranslation: string;
};

type SourceDraft = TeachingSource & {
  id: string;
};

const EMPTY_DRAFT: VerseDraft = {
  textTitle: '',
  chapterLabel: '',
  notes: '',
};

const EMPTY_WORD_ROW: WordTableDraft = {
  verseLabel: '',
  sanskritWord: '',
  englishGloss: '',
  hawaiianEquivalent: '',
  englishWordBreakdown: [],
  derivedHawaiianSentence: '',
};

function makeDraftRowId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeEmptyVerseEntryRow(): VerseEntryRow {
  return {
    id: makeDraftRowId('verse'),
    verseLabel: '',
    sanskritText: '',
    transliteration: '',
    translation: '',
    derivedTranslation: '',
  };
}

function makeEmptySourceDraft(): SourceDraft {
  return {
    id: makeDraftRowId('source'),
    label: '',
    details: '',
    url: '',
  };
}

function normalizeSourceDrafts(rows: SourceDraft[]): TeachingSource[] {
  return rows
    .map((row) => ({
      label: row.label.trim(),
      details: row.details?.trim() ? row.details.trim() : undefined,
      url: row.url?.trim() ? row.url.trim() : undefined,
    }))
    .filter((row) => row.label || row.details || row.url)
    .map((row) => ({
      label: row.label || 'Source',
      details: row.details,
      url: row.url,
    }));
}

function formatSourceSummary(source: TeachingSource): string {
  const parts = [source.label.trim(), source.details?.trim(), source.url?.trim()].filter(Boolean);
  return parts.join(' · ');
}

function tokenizeGlossWords(text: string): string[] {
  return text
    .split(/\s+/)
    .map((token) => token.replace(/^[^\p{L}\p{M}\p{N}'-]+|[^\p{L}\p{M}\p{N}'-]+$/gu, ''))
    .filter(Boolean);
}

function flattenEnglishWordBreakdown(
  rows: NonNullable<TeachingWordStudy['englishWordBreakdown']>,
): string[] {
  return rows.flatMap((row) => tokenizeGlossWords(row.englishWord));
}

function syncEnglishWordBreakdown(
  englishGloss: string,
  existing: NonNullable<TeachingWordStudy['englishWordBreakdown']> = [],
): NonNullable<TeachingWordStudy['englishWordBreakdown']> {
  const tokens = tokenizeGlossWords(englishGloss);
  if (tokens.length <= 1) return [];

  const flattenedExisting = flattenEnglishWordBreakdown(existing);
  if (
    existing.length &&
    flattenedExisting.length === tokens.length &&
    flattenedExisting.every(
      (token, index) => token.localeCompare(tokens[index], undefined, { sensitivity: 'base' }) === 0,
    )
  ) {
    return existing.map((row) => ({
      englishWord: row.englishWord.trim(),
      hawaiianWord: row.hawaiianWord ?? '',
    }));
  }

  return tokens.map((token) => ({
    englishWord: token,
    hawaiianWord: '',
  }));
}

function LabeledInput({
  label,
  value,
  onChangeText,
  placeholder,
  multiline,
}: {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  placeholder?: string;
  multiline?: boolean;
}) {
  return (
    <RNView style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="rgba(127,127,127,0.7)"
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={[styles.input, multiline ? styles.inputMultiline : null]}
      />
    </RNView>
  );
}

function WordBreakdownTable({
  rows,
  verseLabel,
}: {
  rows: Array<{
    id: string;
    verseLabel?: string;
    sanskritWord?: string;
    englishGloss: string;
    hawaiianEquivalent: string;
    englishWordBreakdown?: TeachingWordStudy['englishWordBreakdown'];
    derivedHawaiianSentence?: string;
  }>;
  verseLabel?: string;
}) {
  return (
    <RNView style={styles.tableWrap}>
      <RNView style={[styles.tableRow, styles.tableHeaderRow]}>
        <Text style={[styles.tableCell, styles.tableVerseCell, styles.tableHeaderCell]}>Verse</Text>
        <Text style={[styles.tableCell, styles.tableCellDivider, styles.tableHeaderCell]}>Sanskrit</Text>
        <Text style={[styles.tableCell, styles.tableCellDivider, styles.tableHeaderCell]}>English</Text>
        <Text style={[styles.tableCell, styles.tableCellDivider, styles.tableHeaderCell]}>ʻŌlelo word(s) / phrase</Text>
      </RNView>
      {rows.length ? (
        rows.map((row) => (
          <RNView key={row.id} style={styles.tableBlock}>
            <RNView style={styles.tableRow}>
              <Text style={[styles.tableCell, styles.tableVerseCell]}>{row.verseLabel?.trim() || verseLabel?.trim() || '-'}</Text>
              <Text style={[styles.tableCell, styles.tableCellDivider]}>{row.sanskritWord?.trim() || '-'}</Text>
              <Text style={[styles.tableCell, styles.tableCellDivider]}>{row.englishGloss.trim() || '-'}</Text>
              <Text style={[styles.tableCell, styles.tableCellDivider]}>{row.hawaiianEquivalent.trim() || '-'}</Text>
            </RNView>
            {row.englishWordBreakdown?.length || row.derivedHawaiianSentence?.trim() ? (
              <RNView style={styles.presaveBreakdownWrap}>
                {row.englishWordBreakdown?.length ? (
                  <>
                    <Text style={styles.mutedSmall}>English-to-ʻōlelo breakdown</Text>
                    <RNView style={styles.presaveBreakdownTable}>
                      <RNView style={[styles.presaveBreakdownRow, styles.presaveBreakdownHeaderRow]}>
                        <Text style={[styles.presaveBreakdownCell, styles.presaveBreakdownHeaderCell]}>
                          English word
                        </Text>
                        <Text style={[styles.presaveBreakdownCell, styles.presaveBreakdownHeaderCell]}>
                          ʻŌlelo word(s) / phrase
                        </Text>
                      </RNView>
                      {row.englishWordBreakdown.map((breakdownRow, index) => (
                        <RNView key={`${row.id}_breakdown_${index}`} style={styles.presaveBreakdownRow}>
                          <Text style={styles.presaveBreakdownCell}>{breakdownRow.englishWord}</Text>
                          <Text style={styles.presaveBreakdownCell}>{breakdownRow.hawaiianWord?.trim() || '-'}</Text>
                        </RNView>
                      ))}
                    </RNView>
                  </>
                ) : null}
                {!!row.derivedHawaiianSentence?.trim() ? (
                  <RNView style={styles.presaveDerivedSentenceWrap}>
                    <Text style={styles.mutedSmall}>Derived ʻōlelo sentence</Text>
                    <Text style={styles.wordRowChipText}>{row.derivedHawaiianSentence}</Text>
                  </RNView>
                ) : null}
              </RNView>
            ) : null}
          </RNView>
        ))
      ) : (
        <RNView style={styles.tableRow}>
          <Text style={[styles.tableCell, styles.tableVerseCell, styles.tablePlaceholderCell]}>
            {verseLabel?.trim() || 'Verse'}
          </Text>
          <Text style={[styles.tableCell, styles.tableCellDivider, styles.tablePlaceholderCell]}>Add Sanskrit word</Text>
          <Text style={[styles.tableCell, styles.tableCellDivider, styles.tablePlaceholderCell]}>Add English gloss</Text>
          <Text style={[styles.tableCell, styles.tableCellDivider, styles.tablePlaceholderCell]}>
            Add possible Hawaiian word
          </Text>
        </RNView>
      )}
    </RNView>
  );
}

export default function TeachingsScreen() {
  const router = useRouter();
  const { state, addTeachingEntry, addTeachingText, addTeachingWordStudy, getTeachingEntries, getTeachingTexts } =
    useAppState();
  const [draft, setDraft] = useState<VerseDraft>({ ...EMPTY_DRAFT, textTitle: 'Bhagavad Gita' });
  const [sourceRows, setSourceRows] = useState<SourceDraft[]>([makeEmptySourceDraft()]);
  const [wordDraft, setWordDraft] = useState<WordTableDraft>(EMPTY_WORD_ROW);
  const [wordRows, setWordRows] = useState<Array<WordTableDraft & { id: string }>>([]);
  const [verseEntryRows, setVerseEntryRows] = useState<VerseEntryRow[]>([makeEmptyVerseEntryRow()]);
  const [selectedCombineIndex, setSelectedCombineIndex] = useState<number | null>(null);
  const [error, setError] = useState<string>('');
  const [status, setStatus] = useState<string>('');

  const texts = getTeachingTexts();
  const studiesByEntryId = useMemo(() => {
    const map = new Map<string, typeof state.data.teachingWordStudies>();
    for (const study of state.data.teachingWordStudies) {
      const existing = map.get(study.entryId);
      if (existing) existing.push(study);
      else map.set(study.entryId, [study]);
    }
    for (const studies of map.values()) {
      studies.sort((a, b) => a.createdAt - b.createdAt);
    }
    return map;
  }, [state.data.teachingWordStudies]);
  const groupedTexts = useMemo(
    () =>
      texts
        .map((text) => ({ text, entries: getTeachingEntries(text.id) }))
        .filter((group) => group.entries.length > 0),
    [getTeachingEntries, texts],
  );

  const updateDraft = (patch: Partial<VerseDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const importReusableWordStudy = (next: WordTableDraft): WordTableDraft => {
    const reused = findReusableTeachingWordStudy(state.data.teachingWordStudies, {
      sanskritWord: next.sanskritWord,
    });
    if (!reused) return next;
    return {
      verseLabel: next.verseLabel,
      sanskritWord: next.sanskritWord,
      englishGloss: next.englishGloss.trim() ? next.englishGloss : reused.englishGloss,
      hawaiianEquivalent: next.hawaiianEquivalent.trim() ? next.hawaiianEquivalent : reused.hawaiianEquivalent,
      englishWordBreakdown:
        next.englishWordBreakdown.length > 0
          ? next.englishWordBreakdown
          : syncEnglishWordBreakdown(reused.englishGloss, reused.englishWordBreakdown ?? []),
      derivedHawaiianSentence:
        next.derivedHawaiianSentence.trim() ? next.derivedHawaiianSentence : reused.derivedHawaiianSentence ?? '',
    };
  };

  const updateWordDraftEnglishGloss = (englishGloss: string) => {
    setWordDraft((prev) => {
      const englishWordBreakdown = syncEnglishWordBreakdown(englishGloss, prev.englishWordBreakdown);
      return {
        ...prev,
        englishGloss,
        englishWordBreakdown,
        derivedHawaiianSentence: englishWordBreakdown.length ? prev.derivedHawaiianSentence : '',
      };
    });
    setSelectedCombineIndex(null);
  };

  const updateWordDraftBreakdownAt = (index: number, hawaiianWord: string) => {
    setWordDraft((prev) => ({
      ...prev,
      englishWordBreakdown: prev.englishWordBreakdown.map((row, idx) =>
        idx === index ? { ...row, hawaiianWord } : row,
      ),
    }));
  };

  const combineSelectedWordDraftBreakdownWith = (targetIndex: number) => {
    setWordDraft((prev) => {
      if (selectedCombineIndex === null || targetIndex === selectedCombineIndex) return prev;
      if (
        selectedCombineIndex < 0 ||
        selectedCombineIndex >= prev.englishWordBreakdown.length ||
        targetIndex < 0 ||
        targetIndex >= prev.englishWordBreakdown.length
      ) {
        return prev;
      }
      const start = Math.min(selectedCombineIndex, targetIndex);
      const end = Math.max(selectedCombineIndex, targetIndex);
      const mergedRows = prev.englishWordBreakdown.slice(start, end + 1);
      const combined = {
        englishWord: mergedRows.map((row) => row.englishWord.trim()).filter(Boolean).join(' '),
        hawaiianWord: mergedRows.map((row) => row.hawaiianWord?.trim()).filter(Boolean).join(' '),
      };
      return {
        ...prev,
        englishWordBreakdown: [
          ...prev.englishWordBreakdown.slice(0, start),
          combined,
          ...prev.englishWordBreakdown.slice(end + 1),
        ],
      };
    });
    setSelectedCombineIndex(null);
  };

  const splitWordDraftBreakdownAt = (index: number) => {
    setWordDraft((prev) => {
      const row = prev.englishWordBreakdown[index];
      if (!row) return prev;
      const tokens = tokenizeGlossWords(row.englishWord);
      if (tokens.length <= 1) return prev;
      const splitRows = tokens.map((token, tokenIndex) => ({
        englishWord: token,
        hawaiianWord: tokenIndex === 0 ? row.hawaiianWord ?? '' : '',
      }));
      return {
        ...prev,
        englishWordBreakdown: [
          ...prev.englishWordBreakdown.slice(0, index),
          ...splitRows,
          ...prev.englishWordBreakdown.slice(index + 1),
        ],
      };
    });
    setSelectedCombineIndex(null);
  };

  const addWordRow = () => {
    const nextRow = importReusableWordStudy(wordDraft);
    const normalizedVerseLabel = nextRow.verseLabel.trim() || verseEntryRows[0]?.verseLabel.trim() || '';
    if (!nextRow.sanskritWord.trim() && !nextRow.englishGloss.trim() && !nextRow.hawaiianEquivalent.trim()) {
      setError('Add at least one word-table value before inserting a row.');
      return;
    }
    setWordRows((prev) => [
      ...prev,
      {
        id: makeDraftRowId('draft'),
        verseLabel: normalizedVerseLabel,
        sanskritWord: nextRow.sanskritWord.trim(),
        englishGloss: nextRow.englishGloss.trim(),
        hawaiianEquivalent: nextRow.hawaiianEquivalent.trim(),
        englishWordBreakdown: nextRow.englishWordBreakdown,
        derivedHawaiianSentence: nextRow.derivedHawaiianSentence.trim(),
      },
    ]);
    setWordDraft(EMPTY_WORD_ROW);
    setSelectedCombineIndex(null);
    setError('');
  };

  const removeWordRow = (id: string) => {
    setWordRows((prev) => prev.filter((row) => row.id !== id));
  };

  const editWordRow = (id: string) => {
    const row = wordRows.find((item) => item.id === id);
    if (!row) return;
    setWordDraft({
      verseLabel: row.verseLabel ?? '',
      sanskritWord: row.sanskritWord ?? '',
      englishGloss: row.englishGloss,
      hawaiianEquivalent: row.hawaiianEquivalent,
      englishWordBreakdown: row.englishWordBreakdown ?? [],
      derivedHawaiianSentence: row.derivedHawaiianSentence ?? '',
    });
    setWordRows((prev) => prev.filter((item) => item.id !== id));
    setSelectedCombineIndex(null);
    setError('');
  };

  const updateVerseEntryRowAt = (index: number, patch: Partial<VerseEntryRow>) => {
    setVerseEntryRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const addVerseEntryRow = () => {
    setVerseEntryRows((prev) => [...prev, makeEmptyVerseEntryRow()]);
  };

  const removeVerseEntryRow = (index: number) => {
    setVerseEntryRows((prev) => {
      if (prev.length <= 1) return [makeEmptyVerseEntryRow()];
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const updateSourceRowAt = (index: number, patch: Partial<SourceDraft>) => {
    setSourceRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const addSourceRow = () => {
    setSourceRows((prev) => [...prev, makeEmptySourceDraft()]);
  };

  const removeSourceRow = (index: number) => {
    setSourceRows((prev) => {
      if (prev.length <= 1) return [makeEmptySourceDraft()];
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const saveVerse = () => {
    const title = draft.textTitle.trim();
    const normalizedSources = normalizeSourceDrafts(sourceRows);
    const normalizedRows = verseEntryRows
      .map((row) => ({
        verseLabel: row.verseLabel.trim(),
        sanskritText: row.sanskritText.trim(),
        transliteration: row.transliteration.trim(),
        translation: row.translation.trim(),
        derivedTranslation: row.derivedTranslation.trim(),
      }))
      .filter(
        (row) =>
          row.verseLabel || row.sanskritText || row.transliteration || row.translation || row.derivedTranslation,
      );
    if (!title || !draft.chapterLabel.trim() || !normalizedRows.length) {
      setError('Add a text title, chapter, and at least one verse row before saving.');
      return;
    }
    if (normalizedRows.some((row) => !row.verseLabel)) {
      setError('Each populated row needs a verse value.');
      return;
    }
    const textId = addTeachingText(title);
    const entryId = addTeachingEntry({
      textId,
      chapterLabel: draft.chapterLabel,
      verseLabel: normalizedRows[0].verseLabel,
      sources: normalizedSources,
      sanskritText: normalizedRows[0].sanskritText,
      transliteration: normalizedRows[0].transliteration,
      translation: normalizedRows[0].translation,
      derivedTranslation: normalizedRows[0].derivedTranslation,
      notes: draft.notes,
    });
    const pendingDraftRow = importReusableWordStudy({
      verseLabel: wordDraft.verseLabel.trim() || verseEntryRows[0]?.verseLabel.trim() || '',
      sanskritWord: wordDraft.sanskritWord.trim(),
      englishGloss: wordDraft.englishGloss.trim(),
      hawaiianEquivalent: wordDraft.hawaiianEquivalent.trim(),
      englishWordBreakdown: wordDraft.englishWordBreakdown,
      derivedHawaiianSentence: wordDraft.derivedHawaiianSentence,
    });
    const pendingRows =
      normalizedRows.length <= 1
        ? wordDraft.sanskritWord.trim() || wordDraft.englishGloss.trim() || wordDraft.hawaiianEquivalent.trim()
          ? [
              ...wordRows,
              {
                id: makeDraftRowId('draft'),
                verseLabel: pendingDraftRow.verseLabel,
                sanskritWord: pendingDraftRow.sanskritWord,
                englishGloss: pendingDraftRow.englishGloss,
                hawaiianEquivalent: pendingDraftRow.hawaiianEquivalent,
                englishWordBreakdown: pendingDraftRow.englishWordBreakdown,
                derivedHawaiianSentence: pendingDraftRow.derivedHawaiianSentence,
              },
            ]
          : wordRows
        : [];
    for (const row of pendingRows) {
      addTeachingWordStudy({
        entryId,
        verseLabel: row.verseLabel,
        sanskritWord: row.sanskritWord,
        transliterationWord: '',
        englishGloss: row.englishGloss,
        hawaiianEquivalent: row.hawaiianEquivalent,
        englishWordBreakdown: row.englishWordBreakdown,
        derivedHawaiianSentence: row.derivedHawaiianSentence,
        exampleSentence: '',
        notes: '',
      });
    }
    for (const row of normalizedRows.slice(1)) {
      addTeachingEntry({
        textId,
        chapterLabel: draft.chapterLabel,
        verseLabel: row.verseLabel,
        sources: normalizedSources,
        sanskritText: row.sanskritText,
        transliteration: row.transliteration,
        translation: row.translation,
        derivedTranslation: row.derivedTranslation,
        notes: '',
      });
    }
    setError('');
    setStatus(
      normalizedRows.length > 1
        ? `Created ${normalizedRows.length} verse entries: ${normalizedRows.map((row) => row.verseLabel).join(', ')}.`
        : `Created verse ${normalizedRows[0].verseLabel}.`,
    );
    setDraft({
      ...EMPTY_DRAFT,
      textTitle: title,
      chapterLabel: draft.chapterLabel,
    });
    setSourceRows(normalizedSources.length ? normalizedSources.map((source) => ({ id: makeDraftRowId('source'), ...source })) : [makeEmptySourceDraft()]);
    setWordDraft(EMPTY_WORD_ROW);
    setSelectedCombineIndex(null);
    setWordRows([]);
    setVerseEntryRows([makeEmptyVerseEntryRow()]);
    if (normalizedRows.length === 1) {
      router.push({ pathname: '/teaching/[entryId]', params: { entryId } });
    }
  };

  return (
    <View style={styles.outer}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Teachings</Text>
        <Text style={styles.sub}>
          Save Sanskrit verses with transliteration, translation, and your own Hawaiian-focused word study. Each
          verse opens into a detail page where you can build per-word notes and example sentences.
        </Text>

        <RNView style={styles.card}>
          <Text style={styles.section}>New verse</Text>
          {!!texts.length ? (
            <RNView style={styles.chipsRow}>
              {texts.map((text) => {
                const selected = draft.textTitle.trim().toLowerCase() === text.title.trim().toLowerCase();
                return (
                  <Pressable
                    key={text.id}
                    accessibilityRole="button"
                    onPress={() => updateDraft({ textTitle: text.title })}
                    style={({ pressed }) => [
                      styles.chip,
                      selected ? styles.chipSelected : null,
                      { opacity: pressed ? 0.85 : 1 },
                    ]}>
                    <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{text.title}</Text>
                  </Pressable>
                );
              })}
            </RNView>
          ) : null}

          <LabeledInput
            label="Text title"
            value={draft.textTitle}
            onChangeText={(textTitle) => updateDraft({ textTitle })}
            placeholder="Bhagavad Gita"
          />
          <LabeledInput
            label="Chapter"
            value={draft.chapterLabel}
            onChangeText={(chapterLabel) => updateDraft({ chapterLabel })}
            placeholder="2"
          />
          <RNView style={styles.sourcesWrap}>
            <Text style={styles.tableTitle}>Sources</Text>
            <Text style={styles.mutedSmall}>
              Add separate source rows for the YouTube teaching, mantra citation, dictionary or definition references,
              commentary, and any other study source.
            </Text>
            {sourceRows.map((source, index) => (
              <RNView key={source.id} style={styles.sourceCard}>
                <LabeledInput
                  label="Source label"
                  value={source.label}
                  onChangeText={(label) => updateSourceRowAt(index, { label })}
                  placeholder="YouTube teaching, mantra source, definition source"
                />
                <LabeledInput
                  label="Details"
                  value={source.details ?? ''}
                  onChangeText={(details) => updateSourceRowAt(index, { details })}
                  placeholder="Teacher name, book citation, dictionary title, notes"
                />
                <LabeledInput
                  label="URL"
                  value={source.url ?? ''}
                  onChangeText={(url) => updateSourceRowAt(index, { url })}
                  placeholder="https://youtube.com/... (optional)"
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => removeSourceRow(index)}
                  style={({ pressed }) => [styles.sourceRemoveBtn, { opacity: pressed ? 0.8 : 1 }]}>
                  <Text style={styles.sourceRemoveBtnText}>Remove source</Text>
                </Pressable>
              </RNView>
            ))}
            <RNView style={styles.tableButtonRow}>
              <Pressable
                accessibilityRole="button"
                onPress={addSourceRow}
                style={({ pressed }) => [styles.secondaryBtn, styles.inlineBtn, { opacity: pressed ? 0.85 : 1 }]}>
                <Text style={styles.secondaryBtnText}>Add source</Text>
              </Pressable>
            </RNView>
          </RNView>
          <RNView style={styles.verseTableWrap}>
            <Text style={styles.tableTitle}>Verse table</Text>
            <Text style={styles.mutedSmall}>
              Add one verse per row. The first column is an editable verse box, followed by Sanskrit, transliteration,
              given translation, and derived translation.
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <RNView style={styles.verseGrid}>
                <RNView style={[styles.verseGridRow, styles.verseGridHeaderRow]}>
                  <Text style={[styles.verseGridHeaderCell, styles.verseGridVerseCol]}>Verse</Text>
                  <Text style={[styles.verseGridHeaderCell, styles.verseGridBodyCol]}>Sanskrit</Text>
                  <Text style={[styles.verseGridHeaderCell, styles.verseGridBodyCol]}>Transliteration</Text>
                  <Text style={[styles.verseGridHeaderCell, styles.verseGridBodyCol]}>Given translation</Text>
                  <Text style={[styles.verseGridHeaderCell, styles.verseGridBodyCol]}>Derived translation</Text>
                  <Text style={[styles.verseGridHeaderCell, styles.verseGridActionCol]}>Row</Text>
                </RNView>
                {verseEntryRows.map((row, index) => (
                  <RNView key={row.id} style={styles.verseGridRow}>
                    <RNView style={[styles.verseGridCell, styles.verseGridVerseCol]}>
                      <TextInput
                        value={row.verseLabel}
                        onChangeText={(verseLabel) => updateVerseEntryRowAt(index, { verseLabel })}
                        placeholder="47"
                        placeholderTextColor="rgba(127,127,127,0.7)"
                        style={styles.verseGridInput}
                      />
                    </RNView>
                    <RNView style={[styles.verseGridCell, styles.verseGridBodyCol]}>
                      <TextInput
                        value={row.sanskritText}
                        onChangeText={(sanskritText) => updateVerseEntryRowAt(index, { sanskritText })}
                        placeholder="Sanskrit"
                        placeholderTextColor="rgba(127,127,127,0.7)"
                        multiline
                        textAlignVertical="top"
                        style={styles.verseGridInput}
                      />
                    </RNView>
                    <RNView style={[styles.verseGridCell, styles.verseGridBodyCol]}>
                      <TextInput
                        value={row.transliteration}
                        onChangeText={(transliteration) => updateVerseEntryRowAt(index, { transliteration })}
                        placeholder="Transliteration"
                        placeholderTextColor="rgba(127,127,127,0.7)"
                        multiline
                        textAlignVertical="top"
                        style={styles.verseGridInput}
                      />
                    </RNView>
                    <RNView style={[styles.verseGridCell, styles.verseGridBodyCol]}>
                      <TextInput
                        value={row.translation}
                        onChangeText={(translation) => updateVerseEntryRowAt(index, { translation })}
                        placeholder="Given translation"
                        placeholderTextColor="rgba(127,127,127,0.7)"
                        multiline
                        textAlignVertical="top"
                        style={styles.verseGridInput}
                      />
                    </RNView>
                    <RNView style={[styles.verseGridCell, styles.verseGridBodyCol]}>
                      <TextInput
                        value={row.derivedTranslation}
                        onChangeText={(derivedTranslation) => updateVerseEntryRowAt(index, { derivedTranslation })}
                        placeholder="Derived translation"
                        placeholderTextColor="rgba(127,127,127,0.7)"
                        multiline
                        textAlignVertical="top"
                        style={styles.verseGridInput}
                      />
                    </RNView>
                    <RNView style={[styles.verseGridCell, styles.verseGridActionCol]}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => removeVerseEntryRow(index)}
                        style={({ pressed }) => [styles.verseRowButton, { opacity: pressed ? 0.8 : 1 }]}>
                        <Text style={styles.verseRowButtonText}>Remove</Text>
                      </Pressable>
                    </RNView>
                  </RNView>
                ))}
              </RNView>
            </ScrollView>
            <RNView style={styles.tableButtonRow}>
              <Pressable
                accessibilityRole="button"
                onPress={addVerseEntryRow}
                style={({ pressed }) => [styles.secondaryBtn, styles.inlineBtn, { opacity: pressed ? 0.85 : 1 }]}>
                <Text style={styles.secondaryBtnText}>Add verse row</Text>
              </Pressable>
            </RNView>
          </RNView>
          {verseEntryRows.length <= 1 ? (
            <>
              <Text style={styles.tableTitle}>Word-by-word table</Text>
              <Text style={styles.mutedSmall}>
                Use this table after the verse row above to work toward your derived translation.
              </Text>
              <WordBreakdownTable rows={wordRows} verseLabel={verseEntryRows[0]?.verseLabel ?? ''} />
              <RNView style={styles.tableInputRow}>
                <TextInput
                  value={wordDraft.verseLabel}
                  onChangeText={(verseLabel) => setWordDraft((prev) => ({ ...prev, verseLabel }))}
                  placeholder={verseEntryRows[0]?.verseLabel ? `Verse ${verseEntryRows[0].verseLabel}` : 'Verse'}
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[styles.tableInputCell, styles.tableInputCellFirst, styles.tableInputVerseCell]}
                />
                <TextInput
                  value={wordDraft.sanskritWord}
                  onChangeText={(sanskritWord) =>
                    setWordDraft((prev) =>
                      importReusableWordStudy({
                        ...prev,
                        sanskritWord,
                      }),
                    )
                  }
                  placeholder="Sanskrit"
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[styles.tableInputCell, styles.tableInputCellMiddle]}
                />
                <TextInput
                  value={wordDraft.englishGloss}
                  onChangeText={updateWordDraftEnglishGloss}
                  placeholder="English"
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[styles.tableInputCell, styles.tableInputCellMiddle]}
                />
                <TextInput
                  value={wordDraft.hawaiianEquivalent}
                  onChangeText={(hawaiianEquivalent) => setWordDraft((prev) => ({ ...prev, hawaiianEquivalent }))}
                  placeholder="ʻŌlelo Hawaiʻi word(s) or phrase"
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[styles.tableInputCell, styles.tableInputCellMiddle]}
                />
              </RNView>
              {wordDraft.englishWordBreakdown.length ? (
                <RNView style={styles.presaveEditorWrap}>
                  <Text style={styles.tableTitle}>English phrase breakdown</Text>
                  <Text style={styles.mutedSmall}>
                    Multi-word English glosses open a sub-table here. Select any word row, then combine it with any
                    other row to form a phrase before saving.
                  </Text>
                  <RNView style={styles.presaveBreakdownTable}>
                    <RNView style={[styles.presaveBreakdownRow, styles.presaveBreakdownHeaderRow]}>
                      <Text style={[styles.presaveBreakdownCell, styles.presaveBreakdownHeaderCell]}>English word</Text>
                      <Text style={[styles.presaveBreakdownCell, styles.presaveBreakdownHeaderCell]}>
                        ʻŌlelo word(s) / phrase
                      </Text>
                      <Text style={[styles.presaveBreakdownActionCell, styles.presaveBreakdownHeaderCell]}>
                        Grouping
                      </Text>
                    </RNView>
                    {wordDraft.englishWordBreakdown.map((row, index) => (
                      <RNView key={`presave_breakdown_${index}`} style={styles.presaveBreakdownRow}>
                        <Text style={styles.presaveBreakdownCell}>{row.englishWord}</Text>
                        <RNView style={styles.presaveBreakdownInputCell}>
                          <TextInput
                            value={row.hawaiianWord ?? ''}
                            onChangeText={(hawaiianWord) => updateWordDraftBreakdownAt(index, hawaiianWord)}
                            placeholder={`ʻŌlelo word(s) or phrase for ${row.englishWord}`}
                            placeholderTextColor="rgba(127,127,127,0.7)"
                            style={styles.presaveBreakdownInput}
                          />
                        </RNView>
                        <RNView style={styles.presaveBreakdownActionCell}>
                          {selectedCombineIndex === index ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => setSelectedCombineIndex(null)}
                              style={({ pressed }) => [
                                styles.presaveMiniButton,
                                styles.presaveMiniButtonSelected,
                                { opacity: pressed ? 0.8 : 1 },
                              ]}>
                              <Text style={[styles.presaveMiniButtonText, styles.presaveMiniButtonSelectedText]}>
                                Cancel
                              </Text>
                            </Pressable>
                          ) : selectedCombineIndex === null ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => setSelectedCombineIndex(index)}
                              style={({ pressed }) => [
                                styles.presaveMiniButton,
                                { opacity: pressed ? 0.8 : 1 },
                              ]}>
                              <Text style={styles.presaveMiniButtonText}>Select</Text>
                            </Pressable>
                          ) : (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => combineSelectedWordDraftBreakdownWith(index)}
                              style={({ pressed }) => [
                                styles.presaveMiniButton,
                                { opacity: pressed ? 0.8 : 1 },
                              ]}>
                              <Text style={styles.presaveMiniButtonText}>Combine here</Text>
                            </Pressable>
                          )}
                          {tokenizeGlossWords(row.englishWord).length > 1 ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => splitWordDraftBreakdownAt(index)}
                              style={({ pressed }) => [
                                styles.presaveMiniButton,
                                { opacity: pressed ? 0.8 : 1 },
                              ]}>
                              <Text style={styles.presaveMiniButtonText}>Split</Text>
                            </Pressable>
                          ) : null}
                        </RNView>
                      </RNView>
                    ))}
                  </RNView>
                  <LabeledInput
                    label="Derived ʻōlelo sentence"
                    value={wordDraft.derivedHawaiianSentence}
                    onChangeText={(derivedHawaiianSentence) =>
                      setWordDraft((prev) => ({ ...prev, derivedHawaiianSentence }))
                    }
                    placeholder="A fuller ʻōlelo sentence built from the grouped or individual English words..."
                    multiline
                  />
                </RNView>
              ) : null}
              <RNView style={styles.tableButtonRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={addWordRow}
                  style={({ pressed }) => [styles.secondaryBtn, styles.inlineBtn, { opacity: pressed ? 0.85 : 1 }]}>
                  <Text style={styles.secondaryBtnText}>Add row to table</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setWordDraft(EMPTY_WORD_ROW);
                    setSelectedCombineIndex(null);
                    setError('');
                  }}
                  style={({ pressed }) => [styles.secondaryBtn, styles.inlineBtn, { opacity: pressed ? 0.85 : 1 }]}>
                  <Text style={styles.secondaryBtnText}>Clear row</Text>
                </Pressable>
              </RNView>
              {wordRows.length ? (
                <RNView style={styles.wordRowList}>
                  {wordRows.map((row) => (
                    <RNView key={row.id} style={styles.wordRowChip}>
                      <RNView style={styles.wordRowChipBody}>
                        <Text style={styles.wordRowChipText}>
                          {(row.verseLabel || '-').trim()} / {(row.sanskritWord || '-').trim()} /{' '}
                          {(row.englishGloss || '-').trim()} / {(row.hawaiianEquivalent || '-').trim()}
                        </Text>
                        {row.englishWordBreakdown?.length ? (
                          <Text style={styles.wordRowChipMeta}>
                            Breakdown: {row.englishWordBreakdown.map((breakdownRow) => breakdownRow.englishWord).join(' | ')}
                          </Text>
                        ) : null}
                        {!!row.derivedHawaiianSentence?.trim() ? (
                          <Text style={styles.wordRowChipMeta}>Derived: {row.derivedHawaiianSentence}</Text>
                        ) : null}
                      </RNView>
                      <RNView style={styles.wordRowActions}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => editWordRow(row.id)}
                          style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
                          <Text style={styles.wordRowEdit}>Edit</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => removeWordRow(row.id)}
                          style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
                          <Text style={styles.wordRowRemove}>Remove</Text>
                        </Pressable>
                      </RNView>
                    </RNView>
                  ))}
                </RNView>
              ) : null}
            </>
          ) : (
            <Text style={styles.mutedSmall}>
              Use each verse row above for transliteration, given translation, and derived translation. Add word-by-word
              tables per verse after creation.
            </Text>
          )}
          <LabeledInput
            label="Notes"
            value={draft.notes}
            onChangeText={(notes) => updateDraft({ notes })}
            placeholder="Context, commentary, or study prompts"
            multiline
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {status ? <Text style={styles.status}>{status}</Text> : null}
          <Pressable accessibilityRole="button" onPress={saveVerse} style={({ pressed }) => [styles.primaryBtn, { opacity: pressed ? 0.85 : 1 }]}>
            <Text style={styles.primaryBtnText}>Save verse and open study</Text>
          </Pressable>
        </RNView>

        {!state.hydrated ? (
          <Text style={styles.muted}>Loading…</Text>
        ) : groupedTexts.length === 0 ? (
          <RNView style={styles.card}>
            <Text style={styles.section}>No teachings saved yet</Text>
            <Text style={styles.muted}>Create your first verse above to start building a study collection.</Text>
          </RNView>
        ) : (
          groupedTexts.map(({ text, entries }) => (
            <RNView key={text.id} style={styles.card}>
              <Text style={styles.section}>{text.title}</Text>
              <Text style={styles.muted}>
                {entries.length} verse{entries.length === 1 ? '' : 's'}
              </Text>
              {entries.map((entry) => (
                <Pressable
                  key={entry.id}
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/teaching/[entryId]', params: { entryId: entry.id } })}
                  style={({ pressed }) => [styles.entryRow, { opacity: pressed ? 0.88 : 1 }]}>
                  <RNView style={{ flex: 1, gap: 4 }}>
                    <Text style={styles.entryTitle}>
                      Chapter {entry.chapterLabel} · Verse {entry.verseLabel}
                    </Text>
                    {!!entry.sources?.length ? (
                      <RNView style={styles.entrySourcesWrap}>
                        {entry.sources.map((source, index) => (
                          <Text key={`${entry.id}_source_${index}`} style={styles.mutedSmall}>
                            Source {index + 1}: {formatSourceSummary(source)}
                          </Text>
                        ))}
                      </RNView>
                    ) : null}
                    <Text style={styles.entryText}>{entry.transliteration}</Text>
                    {!!entry.translation.trim() ? (
                      <>
                        <Text style={styles.tableTitle}>Given translation</Text>
                        <Text style={styles.muted}>{entry.translation}</Text>
                      </>
                    ) : null}
                    <Text style={styles.tableTitle}>Word-by-word table</Text>
                    <Text style={styles.mutedSmall}>Use this table to work toward your derived translation.</Text>
                    <WordBreakdownTable rows={studiesByEntryId.get(entry.id) ?? []} verseLabel={entry.verseLabel} />
                    {!!entry.derivedTranslation?.trim() ? (
                      <>
                        <Text style={styles.tableTitle}>Derived translation</Text>
                        <Text style={styles.muted}>{entry.derivedTranslation}</Text>
                      </>
                    ) : null}
                    <Text style={styles.mutedSmall}>
                      {entry.sanskritText ? 'Sanskrit saved' : 'No Sanskrit yet'} · Tap to edit verse and mappings
                    </Text>
                  </RNView>
                  <Text style={styles.chev}>›</Text>
                </Pressable>
              ))}
            </RNView>
          ))
        )}

        {!groupedTexts.length && texts.length > 0 ? (
          <RNView style={styles.card}>
            <Text style={styles.section}>Texts with no verses yet</Text>
            {texts
              .filter((text) => !groupedTexts.some((group) => group.text.id === text.id))
              .map((text) => (
                <Text key={text.id} style={styles.muted}>
                  {text.title}
                </Text>
              ))}
          </RNView>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  title: { fontSize: 28, fontWeight: '700' },
  sub: { opacity: 0.72, fontSize: 14, lineHeight: 20 },
  section: { fontSize: 18, fontWeight: '700' },
  muted: { opacity: 0.68, fontSize: 14, lineHeight: 20 },
  mutedSmall: { opacity: 0.58, fontSize: 12, lineHeight: 18 },
  status: { color: '#1d6fd8', fontSize: 14, fontWeight: '600' },
  tableTitle: { fontSize: 13, fontWeight: '700', opacity: 0.78, marginTop: 4 },
  error: { color: '#d64545', fontSize: 14, fontWeight: '600' },
  card: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(127,127,127,0.12)',
  },
  chipSelected: {
    backgroundColor: '#1d6fd8',
  },
  chipText: { fontSize: 13, fontWeight: '600' },
  chipTextSelected: { color: '#fff' },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  verseTableWrap: {
    gap: 8,
  },
  verseGrid: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.18)',
    borderRadius: 12,
    overflow: 'hidden',
    minWidth: 980,
  },
  verseGridHeaderRow: {
    backgroundColor: 'rgba(127,127,127,0.12)',
  },
  verseGridRow: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(127,127,127,0.18)',
  },
  verseGridHeaderCell: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 12,
    fontWeight: '800',
    opacity: 0.78,
  },
  verseGridCell: {
    minWidth: 0,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: 'rgba(127,127,127,0.18)',
  },
  verseGridVerseCol: {
    width: 110,
    justifyContent: 'center',
    borderLeftWidth: 0,
  },
  verseGridBodyCol: {
    width: 220,
  },
  verseGridActionCol: {
    width: 110,
  },
  verseGridInput: {
    minHeight: 92,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111',
    backgroundColor: 'rgba(255,255,255,0.82)',
  },
  verseRowButton: {
    margin: 10,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: 'rgba(214,69,69,0.14)',
  },
  verseRowButtonText: {
    color: '#b42318',
    fontSize: 13,
    fontWeight: '700',
  },
  rowField: { flex: 1 },
  fieldWrap: { gap: 6 },
  fieldLabel: { fontSize: 13, fontWeight: '700', opacity: 0.8 },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.24)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111',
    backgroundColor: 'rgba(255,255,255,0.82)',
  },
  inputMultiline: {
    minHeight: 88,
  },
  primaryBtn: {
    marginTop: 4,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#1d6fd8',
  },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  secondaryBtn: {
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(127,127,127,0.14)',
  },
  secondaryBtnText: { fontSize: 14, fontWeight: '700' },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 10,
  },
  entryTitle: { fontSize: 16, fontWeight: '700' },
  entryText: { fontSize: 14, lineHeight: 20 },
  tableWrap: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.16)',
    borderRadius: 12,
    overflow: 'hidden',
    marginTop: 2,
  },
  tableHeaderRow: {
    backgroundColor: 'rgba(127,127,127,0.12)',
  },
  tableBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(127,127,127,0.16)',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  tableHeaderCell: {
    fontSize: 12,
    fontWeight: '800',
    opacity: 0.78,
  },
  tablePlaceholderCell: {
    opacity: 0.5,
    fontStyle: 'italic',
  },
  tableCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13,
    lineHeight: 18,
  },
  tableVerseCell: {
    flex: 0.55,
  },
  tableCellDivider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: 'rgba(127,127,127,0.22)',
  },
  presaveBreakdownWrap: {
    gap: 8,
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  presaveEditorWrap: {
    gap: 8,
  },
  presaveBreakdownTable: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.16)',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  presaveBreakdownHeaderRow: {
    backgroundColor: 'rgba(127,127,127,0.1)',
  },
  presaveBreakdownRow: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(127,127,127,0.14)',
  },
  presaveBreakdownCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 14,
    lineHeight: 20,
  },
  presaveBreakdownHeaderCell: {
    fontSize: 12,
    fontWeight: '800',
    opacity: 0.78,
  },
  presaveBreakdownInputCell: {
    flex: 1,
    padding: 6,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: 'rgba(127,127,127,0.14)',
  },
  presaveBreakdownInput: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.2)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 14,
    color: '#111',
    backgroundColor: 'rgba(255,255,255,0.82)',
  },
  presaveBreakdownActionCell: {
    width: 124,
    gap: 6,
    padding: 6,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: 'rgba(127,127,127,0.14)',
  },
  presaveMiniButton: {
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(127,127,127,0.14)',
  },
  presaveMiniButtonSelected: {
    backgroundColor: '#1d6fd8',
  },
  presaveMiniButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  presaveMiniButtonSelectedText: {
    color: '#fff',
  },
  presaveDerivedSentenceWrap: {
    gap: 4,
  },
  tableInputRow: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.16)',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.82)',
  },
  tableInputCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111',
  },
  tableInputCellFirst: {},
  tableInputVerseCell: {
    flex: 0.55,
  },
  tableInputCellMiddle: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: 'rgba(127,127,127,0.22)',
  },
  tableButtonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  inlineBtn: {
    minWidth: 130,
  },
  wordRowList: {
    gap: 8,
  },
  wordRowChip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(127,127,127,0.08)',
  },
  wordRowChipBody: {
    flex: 1,
    gap: 4,
  },
  wordRowActions: {
    alignItems: 'flex-end',
    gap: 8,
  },
  wordRowChipText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  wordRowChipMeta: {
    fontSize: 12,
    lineHeight: 17,
    opacity: 0.66,
  },
  wordRowEdit: {
    color: '#1d6fd8',
    fontSize: 13,
    fontWeight: '700',
  },
  wordRowRemove: {
    color: '#b42318',
    fontSize: 13,
    fontWeight: '700',
  },
  chev: { fontSize: 22, fontWeight: '300', opacity: 0.45 },
});
