import React, { useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import type { Card, CardQuestionType, McqImageOption, McqOption } from '@/src/domain/types';
import {
  emptyMcqImageOptions,
  emptyMcqTextOptions,
  questionTypeLabel,
  validateMcqDraft,
} from '@/src/domain/cardQuestion';
import { pickImageAsCardImage } from '@/src/media/pickImageDataUrl';
import type { AddCardQuestionOpts } from '@/src/state/AppState';

export type McqCardDraft = {
  questionType: CardQuestionType;
  front: string;
  back: string;
  notes: string;
  textOptions: string[];
  imageOptions: McqImageOption[];
  correctIndex: number;
};

export function emptyMcqCardDraft(type: CardQuestionType = 'flashcard'): McqCardDraft {
  return {
    questionType: type,
    front: '',
    back: '',
    notes: '',
    textOptions: emptyMcqTextOptions().map((o) => o.text),
    imageOptions: emptyMcqImageOptions(),
    correctIndex: 0,
  };
}

export function mcqDraftFromCard(card: Card): McqCardDraft {
  const type = card.questionType ?? 'flashcard';
  const textOptions = emptyMcqTextOptions().map((o) => o.text);
  const imageOptions = emptyMcqImageOptions();
  if (type === 'mcq_text' && card.mcqOptions) {
    card.mcqOptions.forEach((opt, i) => {
      if (opt.kind === 'text') textOptions[i] = opt.text;
    });
  }
  if (type === 'mcq_image' && card.mcqOptions) {
    card.mcqOptions.forEach((opt, i) => {
      if (opt.kind === 'image') imageOptions[i] = opt;
    });
  }
  return {
    questionType: type,
    front: card.front,
    back: card.back,
    notes: card.notes ?? '',
    textOptions,
    imageOptions,
    correctIndex: card.correctOptionIndex ?? 0,
  };
}

export function buildQuestionOptsFromDraft(draft: McqCardDraft): AddCardQuestionOpts | undefined {
  if (draft.questionType === 'flashcard') return undefined;
  let mcqOptions: McqOption[];
  if (draft.questionType === 'mcq_text') {
    mcqOptions = draft.textOptions.map((text) => ({ kind: 'text' as const, text: text.trim() }));
  } else {
    mcqOptions = draft.imageOptions.map((o) => ({ ...o }));
  }
  return {
    questionType: draft.questionType,
    mcqOptions,
    correctOptionIndex: draft.correctIndex,
  };
}

function TypeChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const tint = Colors[scheme].tint;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[
        styles.chip,
        active
          ? { backgroundColor: tint, borderColor: tint }
          : { borderColor: 'rgba(127,127,127,0.35)' },
      ]}>
      <Text style={[styles.chipText, active && { color: '#fff' }]} lightColor={active ? '#fff' : undefined}>
        {label}
      </Text>
    </Pressable>
  );
}

export function McqCardForm({
  draft,
  onChange,
  inputStyle,
}: {
  draft: McqCardDraft;
  onChange: (next: McqCardDraft) => void;
  inputStyle: object;
}) {
  const optionsForValidation = useMemo((): McqOption[] => {
    if (draft.questionType === 'mcq_text') {
      return draft.textOptions.map((text) => ({ kind: 'text' as const, text }));
    }
    if (draft.questionType === 'mcq_image') {
      return draft.imageOptions;
    }
    return [];
  }, [draft]);

  const validationError = validateMcqDraft(
    draft.questionType,
    draft.front,
    draft.back,
    optionsForValidation,
    draft.correctIndex,
  );

  const setType = (questionType: CardQuestionType) => {
    onChange({ ...draft, questionType });
  };

  const pickImage = async (index: number) => {
    const img = await pickImageAsCardImage();
    if (!img) return;
    const imageOptions = [...draft.imageOptions];
    imageOptions[index] = { kind: 'image', image: img };
    onChange({ ...draft, imageOptions });
  };

  return (
    <RNView style={{ gap: 10 }}>
      <Text style={styles.label}>Question type</Text>
      <RNView style={styles.chipRow}>
        <TypeChip
          label="Flashcard"
          active={draft.questionType === 'flashcard'}
          onPress={() => setType('flashcard')}
        />
        <TypeChip
          label="4 text"
          active={draft.questionType === 'mcq_text'}
          onPress={() => setType('mcq_text')}
        />
        <TypeChip
          label="4 pictures"
          active={draft.questionType === 'mcq_image'}
          onPress={() => setType('mcq_image')}
        />
      </RNView>
      <Text style={styles.muted}>{questionTypeLabel(draft.questionType)} — like Kipaepae multiple choice.</Text>

      <TextInput
        value={draft.front}
        onChangeText={(front) => onChange({ ...draft, front })}
        placeholder={
          draft.questionType === 'flashcard'
            ? 'Front (prompt)'
            : 'Word or phrase in target language'
        }
        style={inputStyle as any}
      />
      <TextInput
        value={draft.back}
        onChangeText={(back) => onChange({ ...draft, back })}
        placeholder={
          draft.questionType === 'mcq_image'
            ? 'Correct answer label (e.g. English word)'
            : draft.questionType === 'mcq_text'
              ? 'Correct answer (must match one option below)'
              : 'Back (answer)'
        }
        style={inputStyle as any}
      />
      <TextInput
        value={draft.notes}
        onChangeText={(notes) => onChange({ ...draft, notes })}
        placeholder="Optional notes"
        style={inputStyle as any}
      />

      {draft.questionType === 'mcq_text' ? (
        <RNView style={{ gap: 8 }}>
          <Text style={styles.label}>Four answer choices (native language)</Text>
          {draft.textOptions.map((text, i) => (
            <RNView key={i} style={styles.optionRow}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: draft.correctIndex === i }}
                onPress={() => {
                  const back = text.trim() || draft.back;
                  onChange({ ...draft, correctIndex: i, back });
                }}
                style={[styles.radio, draft.correctIndex === i && styles.radioOn]}
              />
              <TextInput
                value={text}
                onChangeText={(v) => {
                  const textOptions = [...draft.textOptions];
                  textOptions[i] = v;
                  const patch: Partial<McqCardDraft> = { textOptions };
                  if (draft.correctIndex === i) patch.back = v;
                  onChange({ ...draft, ...patch, textOptions });
                }}
                placeholder={`Option ${i + 1}`}
                style={[inputStyle as any, { flex: 1, marginBottom: 0 }]}
              />
            </RNView>
          ))}
        </RNView>
      ) : null}

      {draft.questionType === 'mcq_image' ? (
        <RNView style={{ gap: 8 }}>
          <Text style={styles.label}>Four pictures — tap radio to mark the correct one</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <RNView style={styles.imageRow}>
              {draft.imageOptions.map((opt, i) => (
                <RNView key={i} style={styles.imageSlot}>
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ checked: draft.correctIndex === i }}
                    onPress={() => onChange({ ...draft, correctIndex: i })}
                    style={[styles.radio, draft.correctIndex === i && styles.radioOn, { marginBottom: 6 }]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Upload picture ${i + 1}`}
                    onPress={() => void pickImage(i)}
                    style={styles.imagePick}>
                    {opt.image.dataUrl ? (
                      <Image source={{ uri: opt.image.dataUrl }} style={styles.thumb} resizeMode="cover" />
                    ) : (
                      <Text style={styles.muted}>Tap to add</Text>
                    )}
                  </Pressable>
                  <Text style={styles.slotLabel}>Option {i + 1}</Text>
                </RNView>
              ))}
            </RNView>
          </ScrollView>
        </RNView>
      ) : null}

      {validationError ? <Text style={styles.error}>{validationError}</Text> : null}
    </RNView>
  );
}

export function applyDraftToCard(card: Card, draft: McqCardDraft): Card {
  const question = buildQuestionOptsFromDraft(draft);
  return {
    ...card,
    front: draft.front.trim(),
    back: draft.back.trim(),
    notes: draft.notes.trim() ? draft.notes.trim() : undefined,
    questionType: question?.questionType,
    mcqOptions: question?.mcqOptions,
    correctOptionIndex: question?.correctOptionIndex,
    updatedAt: Date.now(),
  };
}

export function validateDraftForSave(draft: McqCardDraft): string | null {
  const options: McqOption[] =
    draft.questionType === 'mcq_text'
      ? draft.textOptions.map((text) => ({ kind: 'text' as const, text }))
      : draft.questionType === 'mcq_image'
        ? draft.imageOptions
        : [];
  return validateMcqDraft(draft.questionType, draft.front, draft.back, options, draft.correctIndex);
}

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '700', opacity: 0.85 },
  muted: { opacity: 0.7, fontSize: 13 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  chipText: { fontWeight: '800', fontSize: 13 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: 'rgba(127,127,127,0.5)',
  },
  radioOn: { borderColor: '#2f9e44', backgroundColor: '#2f9e44' },
  imageRow: { flexDirection: 'row', gap: 12, paddingVertical: 4 },
  imageSlot: { width: 100, alignItems: 'center' },
  imagePick: {
    width: 96,
    height: 96,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: 'rgba(127,127,127,0.08)',
  },
  thumb: { width: '100%', height: '100%' },
  slotLabel: { fontSize: 11, opacity: 0.65, marginTop: 4 },
  error: { color: '#d64545', fontWeight: '700', fontSize: 13 },
});
