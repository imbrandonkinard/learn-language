import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';
import type { Card } from '@/src/domain/types';
import { shuffledMatchSides } from '@/src/domain/cardQuestion';

type Props = {
  card: Card;
  sessionKey: number;
  onAnswered: (correct: boolean) => void;
};

type Side = 'left' | 'right';

export function MatchPairsQuestionReview({ card, sessionKey, onAnswered }: Props) {
  const { left, right } = useMemo(() => shuffledMatchSides(card, sessionKey), [card, sessionKey]);
  const total = card.matchPairs?.length ?? 0;

  const [selected, setSelected] = useState<{ side: Side; index: number } | null>(null);
  const [matchedPairIndices, setMatchedPairIndices] = useState<Set<number>>(() => new Set());
  const [wrongAttempts, setWrongAttempts] = useState(0);
  const [wrongFlash, setWrongFlash] = useState<{ left: number; right: number } | null>(null);
  const [finished, setFinished] = useState(false);

  const pick = (side: Side, index: number) => {
    if (finished) return;
    const items = side === 'left' ? left : right;
    const item = items[index];
    if (matchedPairIndices.has(item.pairIndex)) return;

    if (!selected) {
      setSelected({ side, index });
      return;
    }

    if (selected.side === side) {
      setSelected({ side, index });
      return;
    }

    const leftIndex = side === 'left' ? index : selected.index;
    const rightIndex = side === 'right' ? index : selected.index;
    const leftItem = left[leftIndex];
    const rightItem = right[rightIndex];
    const isCorrect = leftItem.pairIndex === rightItem.pairIndex;

    if (isCorrect) {
      const nextMatched = new Set(matchedPairIndices);
      nextMatched.add(leftItem.pairIndex);
      setMatchedPairIndices(nextMatched);
      setSelected(null);
      if (nextMatched.size >= total) {
        setFinished(true);
        onAnswered(wrongAttempts === 0);
      }
      return;
    }

    setWrongAttempts((n) => n + 1);
    setWrongFlash({ left: leftIndex, right: rightIndex });
    setSelected(null);
    setTimeout(() => setWrongFlash(null), 500);
  };

  const renderColumn = (side: Side, items: typeof left) => (
    <RNView style={styles.column}>
      <Text style={styles.colLabel}>{side === 'left' ? 'English' : 'Target'}</Text>
      {items.map((item, index) => {
        const isMatched = matchedPairIndices.has(item.pairIndex);
        const isSelected = selected?.side === side && selected.index === index;
        const isWrong =
          wrongFlash &&
          ((side === 'left' && wrongFlash.left === index) ||
            (side === 'right' && wrongFlash.right === index));

        let borderColor = 'rgba(127,127,127,0.35)';
        if (isMatched) borderColor = '#2f9e44';
        else if (isWrong) borderColor = '#d64545';
        else if (isSelected) borderColor = '#2e78b7';

        return (
          <Pressable
            key={`${side}-${index}`}
            accessibilityRole="button"
            accessibilityLabel={`${side} option: ${item.text}`}
            disabled={isMatched || finished}
            onPress={() => pick(side, index)}
            style={({ pressed }) => [
              styles.token,
              { borderColor, opacity: isMatched ? 0.55 : pressed ? 0.85 : 1 },
            ]}>
            <Text style={styles.tokenText}>{item.text}</Text>
          </Pressable>
        );
      })}
    </RNView>
  );

  return (
    <RNView style={styles.wrap}>
      <Text style={styles.hint}>Tap a word in each column to match the pairs.</Text>
      <RNView style={styles.columns}>
        {renderColumn('left', left)}
        {renderColumn('right', right)}
      </RNView>
      <Text style={styles.progress}>
        {matchedPairIndices.size} / {total} paired
        {wrongAttempts > 0 ? ` · ${wrongAttempts} mistake${wrongAttempts === 1 ? '' : 's'}` : ''}
      </Text>
      {finished ? (
        <RNView style={styles.feedback}>
          <Text style={styles.feedbackText}>
            {wrongAttempts === 0
              ? 'All pairs matched correctly.'
              : `All pairs matched (${wrongAttempts} wrong attempt${wrongAttempts === 1 ? '' : 's'}).`}
          </Text>
        </RNView>
      ) : null}
    </RNView>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  hint: { opacity: 0.75, fontSize: 14, fontWeight: '600' },
  columns: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  column: { flex: 1, gap: 8 },
  colLabel: { fontSize: 12, fontWeight: '800', opacity: 0.6, textTransform: 'uppercase' },
  token: {
    borderWidth: 2,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    backgroundColor: 'rgba(127,127,127,0.08)',
  },
  tokenText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  progress: { fontSize: 13, opacity: 0.7, fontWeight: '600' },
  feedback: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(127,127,127,0.12)',
  },
  feedbackText: { fontWeight: '700', fontSize: 15 },
});
