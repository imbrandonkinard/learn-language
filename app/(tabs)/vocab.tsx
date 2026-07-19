import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View as RNView } from 'react-native';
import { useRouter } from 'expo-router';

import { Text, View } from '@/components/Themed';
import { formatStudyTagDisplay, partitionVocabByStudy } from '@/src/domain/studyTags';
import { buildVocabTagSummaries } from '@/src/domain/vocabHistory';
import { useAppState } from '@/src/state/AppState';

function TagRow({
  tagKey,
  display,
  cardCount,
  clipCount,
  onPress,
}: {
  tagKey: string;
  display: string;
  cardCount: number;
  clipCount: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open vocab tag ${display}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.85 : 1 }]}>
      <RNView style={{ flex: 1, gap: 4 }}>
        <Text style={styles.rowTitle}>{display}</Text>
        <Text style={styles.muted}>
          {cardCount} card{cardCount === 1 ? '' : 's'} · {clipCount} saved clip
          {clipCount === 1 ? '' : 's'}
        </Text>
      </RNView>
      <Text style={styles.chev}>›</Text>
    </Pressable>
  );
}

function TagSection({
  title,
  rows,
  onOpen,
}: {
  title: string;
  rows: { key: string; display: string; cardCount: number; pronunciationClipCount: number }[];
  onOpen: (key: string) => void;
}) {
  if (!rows.length) return null;
  return (
    <>
      <Text style={styles.section}>{title}</Text>
      {rows.map((row) => (
        <TagRow
          key={row.key}
          tagKey={row.key}
          display={formatStudyTagDisplay(row.key, row.display)}
          cardCount={row.cardCount}
          clipCount={row.pronunciationClipCount}
          onPress={() => onOpen(row.key)}
        />
      ))}
    </>
  );
}

export default function VocabScreen() {
  const router = useRouter();
  const { state } = useAppState();

  const summaries = useMemo(() => buildVocabTagSummaries(state.data.cards), [state.data.cards]);
  const grouped = useMemo(() => partitionVocabByStudy(summaries), [summaries]);

  const openTag = (key: string) => {
    router.push({
      pathname: '/vocab/[tagKey]',
      params: { tagKey: key },
    });
  };

  return (
    <View style={styles.outer}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        <Text style={styles.title}>Vocab</Text>
        <Text style={styles.sub}>
          Study by language, lesson, activity, or <Text style={styles.bold}>challenge word</Text>. Word pages list
          every card that teaches that vocabulary, ordered from earliest to latest lessons.
        </Text>

        {!state.hydrated ? (
          <Text style={styles.muted}>Loading…</Text>
        ) : summaries.length === 0 ? (
          <RNView style={styles.card}>
            <Text style={styles.section}>No tags yet</Text>
            <Text style={styles.muted}>Add tags when editing a card, or import from the Chrome extension.</Text>
          </RNView>
        ) : (
          <>
            <TagSection title="Languages" rows={grouped.language} onOpen={openTag} />
            <TagSection title="Words" rows={grouped.words} onOpen={openTag} />
            <TagSection title="Lessons" rows={grouped.lesson} onOpen={openTag} />
            <TagSection title="Activities" rows={grouped.activity} onOpen={openTag} />
            {grouped.other.length ? (
              <>
                <Text style={styles.section}>Other tags</Text>
                {grouped.other.map((row) => (
                  <TagRow
                    key={row.key}
                    tagKey={row.key}
                    display={row.display}
                    cardCount={row.cardCount}
                    clipCount={row.pronunciationClipCount}
                    onPress={() => openTag(row.key)}
                  />
                ))}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  title: { fontSize: 28, fontWeight: '700' },
  sub: { opacity: 0.72, fontSize: 14, lineHeight: 20 },
  bold: { fontWeight: '800' },
  muted: { opacity: 0.65, fontSize: 14 },
  section: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  card: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(127,127,127,0.08)',
    gap: 10,
  },
  rowTitle: { fontSize: 17, fontWeight: '800' },
  chev: { fontSize: 22, fontWeight: '300', opacity: 0.45 },
});
