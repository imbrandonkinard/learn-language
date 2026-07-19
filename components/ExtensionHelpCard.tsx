import React from 'react';
import { Platform, StyleSheet, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';

/** Web-only hint for the Chrome extension. */
export function ExtensionHelpCard() {
  if (Platform.OS !== 'web') return null;

  return (
    <RNView style={styles.card}>
      <Text style={styles.title}>Chrome extension</Text>
      <Text style={styles.body}>
        Load <Text style={styles.mono}>chrome-extension/</Text> as an unpacked extension. Capture from
        Duolingo (auto question types), Wehewehe, newspaper clips, or add cards manually — pick the
        source on the <Text style={styles.bold}>Add card</Text> tab, then <Text style={styles.bold}>Send to app</Text>.
      </Text>
      <Text style={styles.body}>
        Sign in under <Text style={styles.bold}>Cloud sync</Text> on web with the same account as your iPhone.
        After import, cards upload to the cloud automatically; the iOS app pulls updates when you open it.
      </Text>
      <Text style={styles.muted}>See chrome-extension/README.md for setup.</Text>
    </RNView>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(46,120,183,0.10)',
    borderRadius: 16,
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderColor: 'rgba(46,120,183,0.25)',
  },
  title: { fontSize: 15, fontWeight: '800' },
  body: { fontSize: 14, lineHeight: 20 },
  muted: { fontSize: 12, opacity: 0.7 },
  mono: { fontFamily: 'monospace', fontSize: 13 },
  bold: { fontWeight: '800' },
});
