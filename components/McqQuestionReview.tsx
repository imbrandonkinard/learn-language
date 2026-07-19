import React, { useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';
import { resolveMcqImageDisplayUri } from '@/src/domain/duolingoChallengeImages';
import type { Card } from '@/src/domain/types';
import { isCorrectMcqPick, mcqDisplayOrder } from '@/src/domain/cardQuestion';

type Props = {
  card: Card;
  /** Changes when a new review session starts — shuffles option order. */
  sessionKey: number;
  onAnswered: (correct: boolean) => void;
};

export function McqQuestionReview({ card, sessionKey, onAnswered }: Props) {
  const [pickedDisplayIndex, setPickedDisplayIndex] = useState<number | null>(null);
  const order = useMemo(() => mcqDisplayOrder(card, sessionKey), [card, sessionKey]);

  const pick = (displayIndex: number) => {
    if (pickedDisplayIndex != null) return;
    setPickedDisplayIndex(displayIndex);
    onAnswered(isCorrectMcqPick(card, displayIndex, sessionKey));
  };

  const isImage = card.questionType === 'mcq_image';

  return (
    <RNView style={styles.wrap}>
      <Text style={styles.hint}>
        {isImage ? 'Tap the picture that matches the word.' : 'Tap the correct translation.'}
      </Text>
      <RNView style={isImage ? styles.grid : styles.list}>
        {order.map((srcIndex, displayIndex) => {
          const opt = card.mcqOptions?.[srcIndex];
          if (!opt) return null;

          const isPicked = pickedDisplayIndex === displayIndex;
          const isCorrect = card.correctOptionIndex === srcIndex;
          const showResult = pickedDisplayIndex != null;

          let borderColor = 'rgba(127,127,127,0.35)';
          if (showResult && isCorrect) borderColor = '#2f9e44';
          else if (isPicked && !isCorrect) borderColor = '#d64545';

          if (opt.kind === 'text') {
            return (
              <Pressable
                key={srcIndex}
                accessibilityRole="button"
                accessibilityLabel={`Option ${displayIndex + 1}: ${opt.text}`}
                disabled={pickedDisplayIndex != null}
                onPress={() => pick(displayIndex)}
                style={({ pressed }) => [
                  styles.textOption,
                  { borderColor, opacity: pressed && pickedDisplayIndex == null ? 0.85 : 1 },
                ]}>
                <Text style={styles.textOptionLabel}>{opt.text}</Text>
              </Pressable>
            );
          }

          const uri = resolveMcqImageDisplayUri(opt);
          return (
            <RNView key={srcIndex} style={styles.imageOptionWrap}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={opt.label ?? `Picture option ${displayIndex + 1}`}
                disabled={pickedDisplayIndex != null || !uri}
                onPress={() => pick(displayIndex)}
                style={({ pressed }) => [
                  styles.imageOption,
                  { borderColor, opacity: pressed && pickedDisplayIndex == null ? 0.85 : 1 },
                ]}>
                {uri ? (
                  <Image source={{ uri }} style={styles.image} resizeMode="cover" />
                ) : (
                  <RNView style={styles.imagePlaceholder}>
                    <Text style={styles.muted}>No image</Text>
                  </RNView>
                )}
              </Pressable>
              {opt.label ? <Text style={styles.imageCaption}>{opt.label}</Text> : null}
            </RNView>
          );
        })}
      </RNView>
      {pickedDisplayIndex != null ? (
        <RNView style={styles.feedback}>
          <Text style={styles.feedbackText}>
            {isCorrectMcqPick(card, pickedDisplayIndex, sessionKey)
              ? `Correct — ${card.back}`
              : `Not quite — correct: ${card.back}`}
          </Text>
        </RNView>
      ) : null}
    </RNView>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  hint: { opacity: 0.75, fontSize: 14, fontWeight: '600' },
  list: { gap: 10 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'space-between',
  },
  textOption: {
    borderWidth: 2,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(127,127,127,0.08)',
  },
  textOptionLabel: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  imageOptionWrap: { width: '48%', gap: 4 },
  imageOption: {
    width: '100%',
    aspectRatio: 1,
    borderWidth: 2,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: 'rgba(127,127,127,0.08)',
  },
  image: { width: '100%', height: '100%' },
  imageCaption: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  imagePlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  muted: { opacity: 0.6 },
  feedback: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(127,127,127,0.12)',
  },
  feedbackText: { fontWeight: '700', fontSize: 15 },
});
