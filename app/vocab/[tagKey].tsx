import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View as RNView } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { CompactAudioPlayer } from '@/components/CompactMedia';
import { Text, View } from '@/components/Themed';
import { formatDayKeyLabel } from '@/src/domain/pronunciationDay';
import { normalizeTagKey } from '@/src/domain/cardTags';
import { formatStudyTagDisplay } from '@/src/domain/studyTags';
import { isWordTagKey, lessonLabelFromTags } from '@/src/domain/wordTags';
import { buildVocabTagSummaries, cardsForTagKey, clipsForTagKey } from '@/src/domain/vocabHistory';
import { useAppState } from '@/src/state/AppState';
import Colors from '@/constants/Colors';

export default function VocabTagDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tagKey: string }>();
  const rawParam = params.tagKey ?? '';
  const tagKey = useMemo(() => normalizeTagKey(decodeURIComponent(rawParam)), [rawParam]);

  const { state, getDueCardsByTag } = useAppState();

  const titleLabel = useMemo(() => {
    const summaries = buildVocabTagSummaries(state.data.cards);
    const hit = summaries.find((s) => s.key === tagKey);
    return formatStudyTagDisplay(tagKey, hit?.display ?? tagKey);
  }, [state.data.cards, tagKey]);

  const dueCount = useMemo(() => {
    if (!state.hydrated) return 0;
    return getDueCardsByTag(tagKey, Date.now()).length;
  }, [getDueCardsByTag, tagKey, state.hydrated, state.data.cards]);

  const clips = useMemo(
    () => clipsForTagKey(tagKey, state.data.cards, state.data.decks),
    [tagKey, state.data.cards, state.data.decks],
  );

  const isWord = isWordTagKey(tagKey);

  const cardSummaries = useMemo(
    () => cardsForTagKey(tagKey, state.data.cards, state.data.decks),
    [tagKey, state.data.cards, state.data.decks],
  );

  return (
    <View style={styles.outer}>
      <Stack.Screen options={{ title: titleLabel || 'Tag' }} />

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        {!state.hydrated ? (
          <Text style={styles.muted}>Loading…</Text>
        ) : cardSummaries.length === 0 ? (
          <RNView style={styles.card}>
            <Text style={styles.section}>Nothing for this tag</Text>
            <Text style={styles.muted}>Cards may have been renamed or deleted.</Text>
          </RNView>
        ) : (
          <>
            {dueCount > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: '/review/tag/[tagKey]',
                    params: { tagKey },
                  })
                }
                style={({ pressed }) => [styles.reviewBtn, { opacity: pressed ? 0.88 : 1 }]}>
                <Text style={styles.reviewBtnText}>Review due ({dueCount})</Text>
              </Pressable>
            ) : null}

            <RNView style={styles.card}>
              <Text style={styles.section}>Cards ({cardSummaries.length})</Text>
              {isWord ? (
                <Text style={styles.sub}>Earliest lessons first — examples of this word across your course.</Text>
              ) : null}
              {cardSummaries.map(({ card, deckName, clipCount }) => {
                const lesson = lessonLabelFromTags(card.tags);
                return (
                <Pressable
                  key={card.id}
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({
                      pathname: '/practice/[cardId]',
                      params: { cardId: card.id },
                    })
                  }
                  style={({ pressed }) => [styles.cardRow, { opacity: pressed ? 0.88 : 1 }]}>
                  <RNView style={{ flex: 1, gap: 4 }}>
                    <Text style={styles.cardFront}>{card.front}</Text>
                    <Text style={styles.muted}>
                      {lesson ? `${lesson} · ` : ''}
                      {deckName}
                    </Text>
                    {card.back ? (
                      <Text style={[styles.muted, { fontSize: 13 }]}>{card.back}</Text>
                    ) : null}
                  </RNView>
                  <Text style={styles.clipBadge}>
                    {clipCount} clip{clipCount === 1 ? '' : 's'}
                  </Text>
                </Pressable>
              );
              })}
            </RNView>

            <Text style={styles.section}>All pronunciation clips ({clips.length})</Text>
            <Text style={styles.sub}>Newest first — every attempt saved on tagged cards.</Text>

            {clips.length === 0 ? (
              <Text style={styles.muted}>No clips yet. Record from practice or review.</Text>
            ) : (
              clips.map((row) => (
                <RNView key={`${row.cardId}-${row.take.id}`} style={styles.clipRow}>
                  <RNView style={{ gap: 6 }}>
                    <Text style={styles.clipMeta}>
                      {formatDayKeyLabel(row.dayKey)} · {row.deckName}
                    </Text>
                    <Text style={styles.clipCard}>{row.cardFront}</Text>
                    <CompactAudioPlayer src={row.take.dataUrl} testID={`vocab-${row.take.id}`} />
                  </RNView>
                </RNView>
              ))
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 14 },
  muted: { opacity: 0.65, fontSize: 14 },
  sub: { opacity: 0.68, fontSize: 13, lineHeight: 18 },
  section: { fontSize: 17, fontWeight: '800' },
  card: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(127,127,127,0.2)',
  },
  cardFront: { fontSize: 15, fontWeight: '700' },
  clipBadge: { fontSize: 12, fontWeight: '800', opacity: 0.55 },
  clipRow: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(127,127,127,0.06)',
    gap: 8,
  },
  clipMeta: { fontSize: 12, fontWeight: '700', opacity: 0.62 },
  clipCard: { fontSize: 14, fontWeight: '600', opacity: 0.88 },
  reviewBtn: {
    backgroundColor: Colors.light.tint,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  reviewBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
