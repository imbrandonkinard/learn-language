import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View as RNView } from 'react-native';

import { Text, View } from '@/components/Themed';
import { useAppState } from '@/src/state/AppState';

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function computeStreakDays(reviewedAt: number[]): number {
  if (reviewedAt.length === 0) return 0;
  const days = new Set<number>();
  for (const ts of reviewedAt) days.add(startOfDay(ts));

  const today = startOfDay(Date.now());
  let streak = 0;
  for (let i = 0; ; i++) {
    const day = today - i * 24 * 60 * 60 * 1000;
    if (!days.has(day)) break;
    streak++;
  }
  return streak;
}

export default function StatsScreen() {
  const { state, getDueCards } = useAppState();
  const now = Date.now();

  const stats = useMemo(() => {
    const totalDecks = state.data.decks.length;
    const totalCards = state.data.cards.length;
    const dueNow = getDueCards(now).length;

    const today0 = startOfDay(now);
    const reviewedToday = state.data.reviews.filter((r) => r.reviewedAt >= today0).length;
    const streakDays = computeStreakDays(state.data.reviews.map((r) => r.reviewedAt));

    return { totalDecks, totalCards, dueNow, reviewedToday, streakDays };
  }, [state.data.decks.length, state.data.cards.length, state.data.reviews, getDueCards, now]);

  return (
    <View style={styles.outer}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Stats</Text>

        {!state.hydrated ? (
          <Text style={styles.muted}>Loading…</Text>
        ) : (
          <>
            <RNView style={styles.grid}>
              <RNView style={styles.tile}>
                <Text style={styles.tileLabel}>Decks</Text>
                <Text style={styles.tileValue}>{stats.totalDecks}</Text>
              </RNView>
              <RNView style={styles.tile}>
                <Text style={styles.tileLabel}>Cards</Text>
                <Text style={styles.tileValue}>{stats.totalCards}</Text>
              </RNView>
              <RNView style={styles.tile}>
                <Text style={styles.tileLabel}>Due now</Text>
                <Text style={styles.tileValue}>{stats.dueNow}</Text>
              </RNView>
              <RNView style={styles.tile}>
                <Text style={styles.tileLabel}>Reviewed today</Text>
                <Text style={styles.tileValue}>{stats.reviewedToday}</Text>
              </RNView>
            </RNView>

            <RNView style={styles.card}>
              <Text style={styles.sectionTitle}>Streak</Text>
              <Text style={styles.big}>{stats.streakDays} day{stats.streakDays === 1 ? '' : 's'}</Text>
              <Text style={styles.muted}>Counts consecutive days with at least one review.</Text>
            </RNView>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 32, gap: 12 },
  title: { fontSize: 28, fontWeight: '700' },
  muted: { opacity: 0.7 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  big: { fontSize: 34, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: {
    width: '47%',
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  tileLabel: { opacity: 0.7, fontWeight: '700' },
  tileValue: { fontSize: 26, fontWeight: '800' },
  card: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
});

