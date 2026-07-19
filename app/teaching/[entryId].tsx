import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View as RNView } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { Text, View } from '@/components/Themed';
import { findReusableTeachingWordStudy } from '@/src/domain/teachingWordStudy';
import type { TeachingEntry, TeachingSource, TeachingWordStudy } from '@/src/domain/types';
import { useAppState } from '@/src/state/AppState';

type WordStudyDraft = {
  verseLabel: string;
  sanskritWord: string;
  transliterationWord: string;
  englishGloss: string;
  hawaiianEquivalent: string;
  englishWordBreakdown: NonNullable<TeachingWordStudy['englishWordBreakdown']>;
  derivedHawaiianSentence: string;
  exampleSentence: string;
  notes: string;
};

const EMPTY_WORD_DRAFT: WordStudyDraft = {
  verseLabel: '',
  sanskritWord: '',
  transliterationWord: '',
  englishGloss: '',
  hawaiianEquivalent: '',
  englishWordBreakdown: [],
  derivedHawaiianSentence: '',
  exampleSentence: '',
  notes: '',
};

const EMPTY_SOURCE: TeachingSource = {
  label: '',
  details: '',
  url: '',
};

function withEditableSources(entry: TeachingEntry | null): TeachingEntry | null {
  if (!entry) return null;
  return {
    ...entry,
    sources: entry.sources?.length ? entry.sources : [{ ...EMPTY_SOURCE }],
  };
}

function normalizeSources(sources?: TeachingSource[]): TeachingSource[] | undefined {
  const normalized = (sources ?? [])
    .map((source) => ({
      label: source.label.trim(),
      details: source.details?.trim() ? source.details.trim() : undefined,
      url: source.url?.trim() ? source.url.trim() : undefined,
    }))
    .filter((source) => source.label || source.details || source.url)
    .map((source) => ({
      label: source.label || 'Source',
      details: source.details,
      url: source.url,
    }));
  return normalized.length ? normalized : undefined;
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

function tokenizeWords(text: string): string[] {
  const tokens = text
    .split(/\s+/)
    .map((token) => token.replace(/^[^\p{L}\p{M}\p{N}'-]+|[^\p{L}\p{M}\p{N}'-]+$/gu, ''))
    .filter(Boolean);
  return Array.from(new Set(tokens));
}

function tokenizeGlossWords(text: string): string[] {
  return text
    .split(/\s+/)
    .map((token) => token.replace(/^[^\p{L}\p{M}\p{N}'-]+|[^\p{L}\p{M}\p{N}'-]+$/gu, ''))
    .filter(Boolean);
}

function syncEnglishWordBreakdown(
  englishGloss: string,
  existing: NonNullable<TeachingWordStudy['englishWordBreakdown']> = [],
): NonNullable<TeachingWordStudy['englishWordBreakdown']> {
  const tokens = tokenizeGlossWords(englishGloss);
  if (tokens.length <= 1) return [];

  const pool = existing.map((row) => ({ ...row }));
  const used = new Set<number>();

  return tokens.map((englishWord) => {
    let matchedIndex = pool.findIndex(
      (row, index) =>
        !used.has(index) &&
        row.englishWord.localeCompare(englishWord, undefined, { sensitivity: 'base' }) === 0,
    );
    if (matchedIndex === -1) {
      matchedIndex = pool.findIndex((_, index) => !used.has(index));
    }
    if (matchedIndex === -1) {
      return { englishWord, hawaiianWord: '' };
    }
    used.add(matchedIndex);
    return {
      englishWord,
      hawaiianWord: pool[matchedIndex].hawaiianWord ?? '',
    };
  });
}

export default function TeachingEntryScreen() {
  const params = useLocalSearchParams<{ entryId: string | string[] }>();
  const router = useRouter();
  const { state, deleteTeachingEntry, addTeachingWordStudy, updateTeachingEntry, updateTeachingWordStudy, deleteTeachingWordStudy, getTeachingWordStudies } =
    useAppState();

  const entryId = Array.isArray(params.entryId) ? params.entryId[0] : params.entryId ?? '';
  const entry = state.data.teachingEntries.find((row) => row.id === entryId) ?? null;
  const text = state.data.teachingTexts.find((row) => row.id === entry?.textId) ?? null;
  const studies = getTeachingWordStudies(entryId);

  const [draft, setDraft] = useState<TeachingEntry | null>(withEditableSources(entry));
  const [wordDraft, setWordDraft] = useState<WordStudyDraft>({
    ...EMPTY_WORD_DRAFT,
    verseLabel: entry?.verseLabel ?? '',
  });
  const [editingWordStudyId, setEditingWordStudyId] = useState<string | null>(null);
  const [entryError, setEntryError] = useState('');
  const [wordError, setWordError] = useState('');

  useEffect(() => {
    setDraft(withEditableSources(entry));
  }, [entry]);

  const transliterationTokens = useMemo(() => tokenizeWords(draft?.transliteration ?? ''), [draft?.transliteration]);
  const sanskritTokens = useMemo(() => tokenizeWords(draft?.sanskritText ?? ''), [draft?.sanskritText]);

  const importReusableStudy = (next: WordStudyDraft): WordStudyDraft => {
    const reused = findReusableTeachingWordStudy(state.data.teachingWordStudies, {
      sanskritWord: next.sanskritWord,
      transliterationWord: next.transliterationWord,
      excludeId: editingWordStudyId,
    });
    if (!reused) return next;
    return {
      verseLabel: next.verseLabel,
      sanskritWord: next.sanskritWord,
      transliterationWord: next.transliterationWord.trim() ? next.transliterationWord : reused.transliterationWord,
      englishGloss: next.englishGloss.trim() ? next.englishGloss : reused.englishGloss,
      hawaiianEquivalent: next.hawaiianEquivalent.trim() ? next.hawaiianEquivalent : reused.hawaiianEquivalent,
      englishWordBreakdown:
        next.englishWordBreakdown.length > 0
          ? next.englishWordBreakdown
          : syncEnglishWordBreakdown(reused.englishGloss, reused.englishWordBreakdown ?? []),
      derivedHawaiianSentence:
        next.derivedHawaiianSentence.trim() ? next.derivedHawaiianSentence : reused.derivedHawaiianSentence ?? '',
      exampleSentence: next.exampleSentence.trim() ? next.exampleSentence : reused.exampleSentence,
      notes: next.notes.trim() ? next.notes : reused.notes ?? '',
    };
  };

  const saveEntry = () => {
    if (!draft) return;
    if (!draft.chapterLabel.trim() || !draft.verseLabel.trim() || !draft.transliteration.trim()) {
      setEntryError('Chapter, verse, and transliteration are required.');
      return;
    }
    setEntryError('');
    updateTeachingEntry({
      ...draft,
      chapterLabel: draft.chapterLabel.trim(),
      verseLabel: draft.verseLabel.trim(),
      sources: normalizeSources(draft.sources),
      sanskritText: draft.sanskritText.trim(),
      transliteration: draft.transliteration.trim(),
      translation: draft.translation.trim(),
      derivedTranslation: draft.derivedTranslation?.trim() ? draft.derivedTranslation.trim() : undefined,
      notes: draft.notes?.trim() ? draft.notes.trim() : undefined,
    });
  };

  const beginEditStudy = (study: TeachingWordStudy) => {
    setEditingWordStudyId(study.id);
    setWordDraft({
      verseLabel: study.verseLabel ?? draft?.verseLabel ?? '',
      sanskritWord: study.sanskritWord ?? '',
      transliterationWord: study.transliterationWord,
      englishGloss: study.englishGloss,
      hawaiianEquivalent: study.hawaiianEquivalent,
      englishWordBreakdown: syncEnglishWordBreakdown(study.englishGloss, study.englishWordBreakdown ?? []),
      derivedHawaiianSentence: study.derivedHawaiianSentence ?? '',
      exampleSentence: study.exampleSentence,
      notes: study.notes ?? '',
    });
    setWordError('');
  };

  const resetStudyDraft = () => {
    setEditingWordStudyId(null);
    setWordDraft({ ...EMPTY_WORD_DRAFT, verseLabel: draft?.verseLabel ?? '' });
    setWordError('');
  };

  const saveStudy = () => {
    if (!entry) return;
    if (!wordDraft.sanskritWord.trim() || !wordDraft.englishGloss.trim()) {
      setWordError('Add at least the Sanskrit word and the English gloss.');
      return;
    }
    const payload = {
      entryId: entry.id,
      verseLabel: wordDraft.verseLabel.trim() || draft?.verseLabel || '',
      sanskritWord: wordDraft.sanskritWord,
      transliterationWord: wordDraft.transliterationWord,
      englishGloss: wordDraft.englishGloss,
      hawaiianEquivalent: wordDraft.hawaiianEquivalent,
      englishWordBreakdown: wordDraft.englishWordBreakdown,
      derivedHawaiianSentence: wordDraft.derivedHawaiianSentence,
      exampleSentence: wordDraft.exampleSentence,
      notes: wordDraft.notes,
    };
    if (editingWordStudyId) {
      const existing = studies.find((study) => study.id === editingWordStudyId);
      if (!existing) return;
      updateTeachingWordStudy({
        ...existing,
        verseLabel: payload.verseLabel.trim() ? payload.verseLabel.trim() : undefined,
        sanskritWord: payload.sanskritWord.trim() ? payload.sanskritWord.trim() : undefined,
        transliterationWord: payload.transliterationWord.trim(),
        englishGloss: payload.englishGloss.trim(),
        hawaiianEquivalent: payload.hawaiianEquivalent.trim(),
        englishWordBreakdown: payload.englishWordBreakdown,
        derivedHawaiianSentence: payload.derivedHawaiianSentence.trim()
          ? payload.derivedHawaiianSentence.trim()
          : undefined,
        exampleSentence: payload.exampleSentence.trim(),
        notes: payload.notes.trim() ? payload.notes.trim() : undefined,
      });
    } else {
      addTeachingWordStudy(payload);
    }
    resetStudyDraft();
  };

  const removeEntry = () => {
    if (!entry) return;
    deleteTeachingEntry(entry.id);
    router.back();
  };

  const updateEnglishGloss = (englishGloss: string) => {
    setWordDraft((prev) => {
      const englishWordBreakdown = syncEnglishWordBreakdown(englishGloss, prev.englishWordBreakdown);
      return {
        ...prev,
        englishGloss,
        englishWordBreakdown,
        derivedHawaiianSentence: englishWordBreakdown.length > 0 ? prev.derivedHawaiianSentence : '',
      };
    });
  };

  const updateEnglishWordBreakdownAt = (index: number, hawaiianWord: string) => {
    setWordDraft((prev) => ({
      ...prev,
      englishWordBreakdown: prev.englishWordBreakdown.map((row, idx) =>
        idx === index ? { ...row, hawaiianWord } : row,
      ),
    }));
  };

  const updateSourceAt = (index: number, patch: Partial<TeachingSource>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const sources = prev.sources?.length ? prev.sources : [{ ...EMPTY_SOURCE }];
      return {
        ...prev,
        sources: sources.map((source, idx) => (idx === index ? { ...source, ...patch } : source)),
      };
    });
  };

  const addSource = () => {
    setDraft((prev) => (prev ? { ...prev, sources: [...(prev.sources ?? []), { ...EMPTY_SOURCE }] } : prev));
  };

  const removeSourceAt = (index: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const sources = prev.sources?.length ? prev.sources : [{ ...EMPTY_SOURCE }];
      return {
        ...prev,
        sources: sources.length <= 1 ? [{ ...EMPTY_SOURCE }] : sources.filter((_, idx) => idx !== index),
      };
    });
  };

  if (!state.hydrated) {
    return (
      <View style={styles.outer}>
        <Text style={styles.muted}>Loading…</Text>
      </View>
    );
  }

  if (!entry || !draft) {
    return (
      <View style={styles.outer}>
        <Stack.Screen options={{ title: 'Teaching' }} />
        <RNView style={styles.card}>
          <Text style={styles.section}>Verse not found</Text>
          <Text style={styles.muted}>This teaching entry may have been deleted.</Text>
        </RNView>
      </View>
    );
  }

  return (
    <View style={styles.outer}>
      <Stack.Screen
        options={{
          title: text ? `${text.title} ${draft.chapterLabel}.${draft.verseLabel}` : 'Teaching',
        }}
      />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <RNView style={styles.card}>
          <Text style={styles.section}>{text?.title ?? 'Teaching text'}</Text>
          <Text style={styles.muted}>
            Chapter {draft.chapterLabel} · Verse {draft.verseLabel}
          </Text>
          {!!normalizeSources(draft.sources)?.length ? (
            <RNView style={styles.sourceSummaryWrap}>
              {normalizeSources(draft.sources)?.map((source, index) => (
                <Text key={`saved_source_${index}`} style={styles.mutedSmall}>
                  Source {index + 1}: {[source.label, source.details, source.url].filter(Boolean).join(' · ')}
                </Text>
              ))}
            </RNView>
          ) : null}
          <LabeledInput
            label="Sanskrit"
            value={draft.sanskritText}
            onChangeText={(sanskritText) => setDraft((prev) => (prev ? { ...prev, sanskritText } : prev))}
            placeholder="कर्मण्येवाधिकारस्ते..."
            multiline
          />
          <LabeledInput
            label="Transliteration"
            value={draft.transliteration}
            onChangeText={(transliteration) => setDraft((prev) => (prev ? { ...prev, transliteration } : prev))}
            placeholder="karmaṇy-evādhikāras te..."
            multiline
          />
          <RNView style={styles.row}>
            <RNView style={styles.rowField}>
              <LabeledInput
                label="Chapter"
                value={draft.chapterLabel}
                onChangeText={(chapterLabel) => setDraft((prev) => (prev ? { ...prev, chapterLabel } : prev))}
                placeholder="2"
              />
            </RNView>
            <RNView style={styles.rowField}>
              <LabeledInput
                label="Verse"
                value={draft.verseLabel}
                onChangeText={(verseLabel) => setDraft((prev) => (prev ? { ...prev, verseLabel } : prev))}
                placeholder="47"
              />
            </RNView>
          </RNView>
          <RNView style={styles.sourcesWrap}>
            <Text style={styles.subsection}>Sources</Text>
            <Text style={styles.mutedSmall}>
              Keep separate source rows for the YouTube teaching, mantra citation, definition references, commentary,
              and any other supporting material.
            </Text>
            {(draft.sources?.length ? draft.sources : [{ ...EMPTY_SOURCE }]).map((source, index) => (
              <RNView key={`source_${index}`} style={styles.sourceCard}>
                <LabeledInput
                  label="Source label"
                  value={source.label}
                  onChangeText={(label) => updateSourceAt(index, { label })}
                  placeholder="YouTube teaching, mantra source, definition source"
                />
                <LabeledInput
                  label="Details"
                  value={source.details ?? ''}
                  onChangeText={(details) => updateSourceAt(index, { details })}
                  placeholder="Teacher, book citation, dictionary title, notes"
                />
                <LabeledInput
                  label="URL"
                  value={source.url ?? ''}
                  onChangeText={(url) => updateSourceAt(index, { url })}
                  placeholder="https://youtube.com/... (optional)"
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => removeSourceAt(index)}
                  style={({ pressed }) => [styles.sourceRemoveBtn, { opacity: pressed ? 0.8 : 1 }]}>
                  <Text style={styles.sourceRemoveBtnText}>Remove source</Text>
                </Pressable>
              </RNView>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={addSource}
              style={({ pressed }) => [styles.secondaryBtn, styles.sourceAddBtn, { opacity: pressed ? 0.85 : 1 }]}>
              <Text style={styles.secondaryBtnText}>Add source</Text>
            </Pressable>
          </RNView>
          <LabeledInput
            label="Given translation"
            value={draft.translation}
            onChangeText={(translation) => setDraft((prev) => (prev ? { ...prev, translation } : prev))}
            placeholder="You have a right to action alone..."
            multiline
          />
          <RNView style={styles.translationBreakdown}>
            <Text style={styles.subsection}>Word-by-word table</Text>
            <RNView style={styles.wordTableWrap}>
              <RNView style={[styles.wordTableRow, styles.wordTableHeaderRow]}>
                <Text style={[styles.wordTableCell, styles.wordTableVerseCell, styles.wordTableHeaderCell]}>Verse</Text>
                <Text style={[styles.wordTableCell, styles.wordTableHeaderCell]}>Sanskrit</Text>
                <Text style={[styles.wordTableCell, styles.wordTableHeaderCell]}>English</Text>
                <Text style={[styles.wordTableCell, styles.wordTableHeaderCell]}>ʻŌlelo word(s) / phrase</Text>
              </RNView>
              {studies.length ? (
                studies.map((study) => (
                  <RNView key={study.id} style={styles.wordTableBlock}>
                    <RNView style={styles.wordTableRow}>
                      <RNView style={[styles.wordTableCell, styles.wordTableVerseCell]}>
                        <Text style={styles.wordTableValue}>{study.verseLabel?.trim() || draft.verseLabel || '-'}</Text>
                      </RNView>
                      <RNView style={styles.wordTableCell}>
                        <Text style={styles.wordTableValue}>{study.sanskritWord || '-'}</Text>
                        {!!study.transliterationWord ? (
                          <Text style={styles.wordTableSubvalue}>{study.transliterationWord}</Text>
                        ) : null}
                      </RNView>
                      <RNView style={styles.wordTableCell}>
                        <Text style={styles.wordTableValue}>{study.englishGloss || '-'}</Text>
                      </RNView>
                      <RNView style={styles.wordTableCell}>
                        <Text style={styles.wordTableValue}>{study.hawaiianEquivalent || '-'}</Text>
                      </RNView>
                    </RNView>
                    {study.englishWordBreakdown?.length || study.derivedHawaiianSentence?.trim() ? (
                      <RNView style={styles.glossBreakdownWrap}>
                        {study.englishWordBreakdown?.length ? (
                          <>
                            <Text style={styles.mutedSmall}>English-to-ʻōlelo breakdown</Text>
                            <RNView style={styles.glossBreakdownTable}>
                              <RNView style={[styles.glossBreakdownRow, styles.glossBreakdownHeaderRow]}>
                                <Text style={[styles.glossBreakdownCell, styles.glossBreakdownHeaderCell]}>
                                  English word
                                </Text>
                                <Text style={[styles.glossBreakdownCell, styles.glossBreakdownHeaderCell]}>
                                  ʻŌlelo word(s) / phrase
                                </Text>
                              </RNView>
                              {study.englishWordBreakdown.map((row, index) => (
                                <RNView key={`${study.id}_breakdown_${index}`} style={styles.glossBreakdownRow}>
                                  <Text style={styles.glossBreakdownCell}>{row.englishWord}</Text>
                                  <Text style={styles.glossBreakdownCell}>{row.hawaiianWord?.trim() || '-'}</Text>
                                </RNView>
                              ))}
                            </RNView>
                          </>
                        ) : null}
                        {!!study.derivedHawaiianSentence?.trim() ? (
                          <RNView style={styles.derivedSentenceWrap}>
                            <Text style={styles.mutedSmall}>Derived ʻōlelo sentence</Text>
                            <Text style={styles.wordTableValue}>{study.derivedHawaiianSentence}</Text>
                          </RNView>
                        ) : null}
                      </RNView>
                    ) : null}
                    {(study.exampleSentence || study.notes) ? (
                      <RNView style={styles.wordTableMeta}>
                        {!!study.exampleSentence ? <Text style={styles.muted}>{study.exampleSentence}</Text> : null}
                        {!!study.notes ? <Text style={styles.mutedSmall}>{study.notes}</Text> : null}
                      </RNView>
                    ) : null}
                    <RNView style={styles.studyActionsRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => beginEditStudy(study)}
                        style={({ pressed }) => [styles.secondaryBtn, styles.compactBtn, { opacity: pressed ? 0.85 : 1 }]}>
                        <Text style={styles.secondaryBtnText}>Edit</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => deleteTeachingWordStudy(study.id)}
                        style={({ pressed }) => [
                          styles.secondaryBtn,
                          styles.deleteBtn,
                          styles.compactBtn,
                          { opacity: pressed ? 0.85 : 1 },
                        ]}>
                        <Text style={[styles.secondaryBtnText, styles.deleteBtnText]}>Delete</Text>
                      </Pressable>
                    </RNView>
                  </RNView>
                ))
              ) : (
                <RNView style={styles.wordTableRow}>
                  <Text style={[styles.wordTableCell, styles.wordTableVerseCell, styles.wordTablePlaceholder]}>
                    {draft.verseLabel || 'Verse'}
                  </Text>
                  <Text style={[styles.wordTableCell, styles.wordTablePlaceholder]}>Add Sanskrit word</Text>
                  <Text style={[styles.wordTableCell, styles.wordTablePlaceholder]}>Add English gloss</Text>
                  <Text style={[styles.wordTableCell, styles.wordTablePlaceholder]}>Add possible Hawaiian word</Text>
                </RNView>
              )}
            </RNView>
            {!studies.length ? (
              <Text style={styles.muted}>
                Use this table below the given translation to work toward your derived translation.
              </Text>
            ) : null}
          </RNView>
          <LabeledInput
            label="Derived translation"
            value={draft.derivedTranslation ?? ''}
            onChangeText={(derivedTranslation) =>
              setDraft((prev) => (prev ? { ...prev, derivedTranslation } : prev))
            }
            placeholder="Your translation derived from the word-by-word table..."
            multiline
          />
          <LabeledInput
            label="Notes"
            value={draft.notes ?? ''}
            onChangeText={(notes) => setDraft((prev) => (prev ? { ...prev, notes } : prev))}
            placeholder="Commentary, links to themes, questions, etc."
            multiline
          />
          {entryError ? <Text style={styles.error}>{entryError}</Text> : null}
          <RNView style={styles.actionRow}>
            <Pressable accessibilityRole="button" onPress={saveEntry} style={({ pressed }) => [styles.primaryBtn, { opacity: pressed ? 0.85 : 1 }]}>
              <Text style={styles.primaryBtnText}>Save verse</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={removeEntry} style={({ pressed }) => [styles.secondaryBtn, styles.deleteBtn, { opacity: pressed ? 0.85 : 1 }]}>
              <Text style={[styles.secondaryBtnText, styles.deleteBtnText]}>Delete verse</Text>
            </Pressable>
          </RNView>
        </RNView>

        <RNView style={styles.card}>
          <Text style={styles.section}>Build word-by-word translation</Text>
          <Text style={styles.muted}>
            Tap a Sanskrit or transliterated word to prefill the form, then map it into English and then into ʻōlelo
            Hawaiʻi.
          </Text>
          {sanskritTokens.length ? (
            <RNView style={styles.prefillBlock}>
              <Text style={styles.prefillLabel}>Sanskrit words</Text>
              <RNView style={styles.chipsRow}>
                {sanskritTokens.map((token) => (
                  <Pressable
                    key={`sa-${token}`}
                    accessibilityRole="button"
                    onPress={() =>
                      setWordDraft((prev) =>
                        importReusableStudy({
                          ...prev,
                          sanskritWord: token,
                        }),
                      )
                    }
                    style={({ pressed }) => [styles.chip, { opacity: pressed ? 0.85 : 1 }]}>
                    <Text style={styles.chipText}>{token}</Text>
                  </Pressable>
                ))}
              </RNView>
            </RNView>
          ) : null}
          {transliterationTokens.length ? (
            <RNView style={styles.prefillBlock}>
              <Text style={styles.prefillLabel}>Transliteration words</Text>
              <RNView style={styles.chipsRow}>
                {transliterationTokens.map((token) => (
                <Pressable
                  key={`tr-${token}`}
                  accessibilityRole="button"
                  onPress={() =>
                    setWordDraft((prev) =>
                      importReusableStudy({
                        ...prev,
                        transliterationWord: token,
                      }),
                    )
                  }
                  style={({ pressed }) => [styles.chip, { opacity: pressed ? 0.85 : 1 }]}>
                  <Text style={styles.chipText}>{token}</Text>
                </Pressable>
                ))}
              </RNView>
            </RNView>
          ) : null}
          <LabeledInput
            label="Verse for this word mapping"
            value={wordDraft.verseLabel}
            onChangeText={(verseLabel) => setWordDraft((prev) => ({ ...prev, verseLabel }))}
            placeholder={draft.verseLabel || '47'}
          />
          <LabeledInput
            label="Sanskrit word"
            value={wordDraft.sanskritWord}
            onChangeText={(sanskritWord) =>
              setWordDraft((prev) =>
                importReusableStudy({
                  ...prev,
                  sanskritWord,
                }),
              )
            }
            placeholder="कर्मणि"
          />
          <LabeledInput
            label="Transliteration word"
            value={wordDraft.transliterationWord}
            onChangeText={(transliterationWord) =>
              setWordDraft((prev) =>
                importReusableStudy({
                  ...prev,
                  transliterationWord,
                }),
              )
            }
            placeholder="karmaṇi"
          />
          <LabeledInput
            label="English gloss"
            value={wordDraft.englishGloss}
            onChangeText={updateEnglishGloss}
            placeholder="action"
          />
          <LabeledInput
            label="ʻŌlelo Hawaiʻi equivalent word(s) / phrase"
            value={wordDraft.hawaiianEquivalent}
            onChangeText={(hawaiianEquivalent) => setWordDraft((prev) => ({ ...prev, hawaiianEquivalent }))}
            placeholder="hana"
          />
          {wordDraft.englishWordBreakdown.length ? (
            <RNView style={styles.glossEditorWrap}>
              <Text style={styles.subsection}>English phrase breakdown</Text>
              <Text style={styles.mutedSmall}>
                This gloss has multiple English words, so translate each word first and then derive a fuller ʻōlelo
                sentence.
              </Text>
              <RNView style={styles.glossBreakdownTable}>
                <RNView style={[styles.glossBreakdownRow, styles.glossBreakdownHeaderRow]}>
                  <Text style={[styles.glossBreakdownCell, styles.glossBreakdownHeaderCell]}>English word</Text>
                  <Text style={[styles.glossBreakdownCell, styles.glossBreakdownHeaderCell]}>
                    ʻŌlelo word(s) / phrase
                  </Text>
                </RNView>
                {wordDraft.englishWordBreakdown.map((row, index) => (
                  <RNView key={`draft_breakdown_${index}`} style={styles.glossBreakdownRow}>
                    <Text style={styles.glossBreakdownCell}>{row.englishWord}</Text>
                    <RNView style={styles.glossBreakdownInputCell}>
                      <TextInput
                        value={row.hawaiianWord ?? ''}
                        onChangeText={(hawaiianWord) => updateEnglishWordBreakdownAt(index, hawaiianWord)}
                        placeholder={`ʻŌlelo word(s) or phrase for ${row.englishWord}`}
                        placeholderTextColor="rgba(127,127,127,0.7)"
                        style={styles.glossBreakdownInput}
                      />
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
                placeholder="A fuller ʻōlelo sentence built from the individual word translations..."
                multiline
              />
            </RNView>
          ) : null}
          <LabeledInput
            label="Example sentence"
            value={wordDraft.exampleSentence}
            onChangeText={(exampleSentence) => setWordDraft((prev) => ({ ...prev, exampleSentence }))}
            placeholder="Ke hana nei au me ka malama."
            multiline
          />
          <LabeledInput
            label="Notes"
            value={wordDraft.notes}
            onChangeText={(notes) => setWordDraft((prev) => ({ ...prev, notes }))}
            placeholder="Grammar, connotations, comparisons, memorization clues"
            multiline
          />
          {wordError ? <Text style={styles.error}>{wordError}</Text> : null}
          <RNView style={styles.actionRow}>
            <Pressable accessibilityRole="button" onPress={saveStudy} style={({ pressed }) => [styles.primaryBtn, { opacity: pressed ? 0.85 : 1 }]}>
              <Text style={styles.primaryBtnText}>
                {editingWordStudyId ? 'Update word mapping' : 'Add word mapping'}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={resetStudyDraft} style={({ pressed }) => [styles.secondaryBtn, { opacity: pressed ? 0.85 : 1 }]}>
              <Text style={styles.secondaryBtnText}>{editingWordStudyId ? 'Cancel edit' : 'Clear'}</Text>
            </Pressable>
          </RNView>
        </RNView>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1, padding: 16 },
  content: { paddingBottom: 32, gap: 12 },
  card: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  section: { fontSize: 18, fontWeight: '700' },
  subsection: { fontSize: 15, fontWeight: '700' },
  muted: { opacity: 0.68, fontSize: 14, lineHeight: 20 },
  mutedSmall: { opacity: 0.58, fontSize: 12, lineHeight: 18 },
  error: { color: '#d64545', fontSize: 14, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  rowField: { flex: 1 },
  fieldWrap: { gap: 6 },
  fieldLabel: { fontSize: 13, fontWeight: '700', opacity: 0.8 },
  sourceSummaryWrap: {
    gap: 4,
  },
  sourcesWrap: {
    gap: 8,
  },
  sourceCard: {
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.45)',
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.14)',
  },
  sourceRemoveBtn: {
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: 'rgba(214,69,69,0.14)',
  },
  sourceRemoveBtnText: {
    color: '#b42318',
    fontSize: 13,
    fontWeight: '700',
  },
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
  translationBreakdown: {
    gap: 10,
  },
  wordTableWrap: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.18)',
    borderRadius: 12,
    overflow: 'hidden',
  },
  wordTableHeaderRow: {
    backgroundColor: 'rgba(127,127,127,0.12)',
  },
  wordTableBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(127,127,127,0.16)',
  },
  wordTableRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  wordTableCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  wordTableVerseCell: {
    flex: 0.55,
  },
  wordTableHeaderCell: {
    fontSize: 12,
    fontWeight: '800',
    opacity: 0.78,
  },
  wordTableValue: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  wordTableSubvalue: {
    fontSize: 12,
    lineHeight: 18,
    opacity: 0.6,
    marginTop: 2,
  },
  wordTableMeta: {
    gap: 4,
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  glossBreakdownWrap: {
    gap: 8,
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  glossEditorWrap: {
    gap: 8,
  },
  glossBreakdownTable: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.16)',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  glossBreakdownHeaderRow: {
    backgroundColor: 'rgba(127,127,127,0.1)',
  },
  glossBreakdownRow: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(127,127,127,0.14)',
  },
  glossBreakdownCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 14,
    lineHeight: 20,
  },
  glossBreakdownHeaderCell: {
    fontSize: 12,
    fontWeight: '800',
    opacity: 0.78,
  },
  glossBreakdownInputCell: {
    flex: 1,
    padding: 6,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: 'rgba(127,127,127,0.14)',
  },
  glossBreakdownInput: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.2)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 14,
    color: '#111',
    backgroundColor: 'rgba(255,255,255,0.82)',
  },
  derivedSentenceWrap: {
    gap: 4,
  },
  wordTablePlaceholder: {
    opacity: 0.5,
    fontStyle: 'italic',
  },
  wordMapRow: {
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(127,127,127,0.08)',
  },
  wordMapColumns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  wordMapCol: {
    flex: 1,
    minWidth: 96,
    gap: 4,
  },
  wordMapLabel: {
    fontSize: 12,
    fontWeight: '700',
    opacity: 0.62,
    textTransform: 'uppercase',
  },
  wordMapValue: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  wordMapSubvalue: {
    fontSize: 12,
    opacity: 0.6,
    lineHeight: 18,
  },
  wordMapNotes: {
    gap: 4,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  primaryBtn: {
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1d6fd8',
    minWidth: 140,
  },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  secondaryBtn: {
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(127,127,127,0.14)',
    minWidth: 120,
  },
  secondaryBtnText: { fontSize: 14, fontWeight: '700' },
  sourceAddBtn: {
    alignSelf: 'flex-start',
  },
  deleteBtn: {
    backgroundColor: 'rgba(214,69,69,0.14)',
  },
  deleteBtnText: {
    color: '#b42318',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  prefillBlock: {
    gap: 8,
  },
  prefillLabel: {
    fontSize: 13,
    fontWeight: '700',
    opacity: 0.76,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(127,127,127,0.12)',
  },
  chipText: { fontSize: 13, fontWeight: '600' },
  studyActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  compactBtn: {
    minWidth: 88,
    paddingVertical: 10,
  },
});
