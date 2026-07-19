import React from 'react';
import { StyleSheet, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';

type Props = {
  words: string[];
};

/** Read-only word bank chips in stored capture order. */
export function WordBankChips({ words }: Props) {
  if (!words.length) return null;
  return (
    <RNView style={styles.bank}>
      {words.map((word, index) => (
        <RNView key={`${index}-${word}`} style={styles.token}>
          <Text style={styles.tokenText}>{word}</Text>
        </RNView>
      ))}
    </RNView>
  );
}

const styles = StyleSheet.create({
  bank: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  token: {
    borderWidth: 1,
    borderColor: 'rgba(127,127,127,0.35)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'rgba(46,120,183,0.08)',
  },
  tokenText: { fontSize: 14 },
});
