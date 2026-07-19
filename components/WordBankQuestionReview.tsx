import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';
import type { Card } from '@/src/domain/types';
import {
  isCorrectWordBankAnswer,
  normalizeWordBankSentence,
  wordBankDisplayOrder,
  wordBankInstruction,
} from '@/src/domain/cardQuestion';

type Props = {
  card: Card;
  sessionKey: number;
  onAnswered: (correct: boolean) => void;
  /** When false, the parent already renders `card.front` above this block. */
  showPrompt?: boolean;
};

export function WordBankQuestionReview({
  card,
  sessionKey,
  onAnswered,
  showPrompt = true,
}: Props) {
  const bank = card.wordBank ?? [];
  const order = useMemo(() => wordBankDisplayOrder(card), [card.wordBank]);
  const [picked, setPicked] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const [correct, setCorrect] = useState(false);

  useEffect(() => {
    setPicked([]);
    setChecked(false);
    setCorrect(false);
  }, [card.id, sessionKey]);

  const available = useMemo(() => {
    const used = new Set(picked);
    return order.filter((index) => !used.has(index));
  }, [order, picked]);

  const built = picked.map((i) => bank[i]).join(' ');

  const pickToken = (bankIndex: number) => {
    if (checked) return;
    setPicked((prev) => [...prev, bankIndex]);
  };

  const removeLast = () => {
    if (checked) return;
    setPicked((prev) => prev.slice(0, -1));
  };

  const check = () => {
    if (checked || !picked.length) return;
    const ok = isCorrectWordBankAnswer(card, picked);
    setCorrect(ok);
    setChecked(true);
    onAnswered(ok);
  };

  const instruction = wordBankInstruction(card.notes);
  const prompt = String(card.front || '').trim();

  if (bank.length < 2) {
    return (
      <RNView style={styles.wrap}>
        <Text style={styles.error}>
          This word-bank card is missing tap tokens. Re-sync from the extension queue.
        </Text>
      </RNView>
    );
  }

  return (
    <RNView style={styles.wrap}>
      {showPrompt && prompt ? <Text style={styles.prompt}>{prompt}</Text> : null}
      <Text style={styles.hint}>{instruction}</Text>
      <RNView style={styles.answerStrip}>
        <Text style={styles.answerText}>{built || 'Tap words below…'}</Text>
      </RNView>
      <RNView style={styles.bank}>
        {available.map((bankIndex) => (
          <Pressable
            key={`bank-${bankIndex}`}
            accessibilityRole="button"
            accessibilityLabel={`Word: ${bank[bankIndex]}`}
            disabled={checked}
            onPress={() => pickToken(bankIndex)}
            style={({ pressed }) => [styles.token, { opacity: pressed && !checked ? 0.85 : 1 }]}>
            <Text style={styles.tokenText}>{bank[bankIndex]}</Text>
          </Pressable>
        ))}
      </RNView>
      <RNView style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={checked || !picked.length}
          onPress={removeLast}
          style={({ pressed }) => [styles.secondaryBtn, { opacity: pressed ? 0.85 : 1 }]}>
          <Text style={styles.secondaryBtnText}>Undo</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={checked || !picked.length}
          onPress={check}
          style={({ pressed }) => [styles.primaryBtn, { opacity: pressed ? 0.85 : 1 }]}>
          <Text style={styles.primaryBtnText}>Check</Text>
        </Pressable>
      </RNView>
      {checked ? (
        <RNView style={styles.feedback}>
          <Text style={styles.feedbackText}>
            {correct ? 'Correct!' : `Not quite. Answer: ${card.back}`}
          </Text>
          {!correct && built ? (
            <Text style={styles.muted}>You wrote: {normalizeWordBankSentence(built)}</Text>
          ) : null}
        </RNView>
      ) : null}
    </RNView>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, marginTop: 8 },
  prompt: { fontSize: 20, fontWeight: '700', lineHeight: 28 },
  hint: { fontSize: 14, opacity: 0.8 },
  error: { fontSize: 14, color: '#d64545' },
  answerStrip: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.35)',
    borderRadius: 10,
    padding: 12,
    justifyContent: 'center',
  },
  answerText: { fontSize: 16, lineHeight: 22 },
  bank: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  token: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.35)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'rgba(46,120,183,0.08)',
  },
  tokenText: { fontSize: 15 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.45)',
  },
  secondaryBtnText: { fontSize: 14 },
  primaryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#2e78b7',
  },
  primaryBtnText: { fontSize: 14, color: '#fff', fontWeight: '600' },
  feedback: { marginTop: 4, gap: 4 },
  feedbackText: { fontSize: 15, fontWeight: '600' },
  muted: { fontSize: 13, opacity: 0.75 },
});
