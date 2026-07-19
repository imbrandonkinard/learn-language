import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View as RNView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Text, View } from '@/components/Themed';
import { CompactAudioPlayer, CompactVideoPlayer } from '@/components/CompactMedia';
import { InteractiveCardReview } from '@/components/InteractiveCardReview';
import { PronunciationRecorder } from '@/components/PronunciationRecorder';
import { SpeakPracticeGradeTip, SpeakPracticeSessionHint } from '@/components/SpeakPracticeReviewExtras';
import type { Card, Grade } from '@/src/domain/types';
import { isInteractiveReviewCard, isWordBankCard } from '@/src/domain/cardQuestion';
import { normalizeTagKey } from '@/src/domain/cardTags';
import { formatStudyTagDisplay } from '@/src/domain/studyTags';
import { resolveLibraryVideo } from '@/src/media/resolveCardMedia';
import { useAppState } from '@/src/state/AppState';

function PillButton({
  label,
  onPress,
  tone,
}: {
  label: string;
  onPress: () => void;
  tone: 'neutral' | 'bad' | 'good' | 'easy';
}) {
  const scheme = useColorScheme() ?? 'light';
  const base =
    tone === 'bad'
      ? '#d64545'
      : tone === 'good'
        ? '#2f9e44'
        : tone === 'easy'
          ? '#1971c2'
          : Colors[scheme].tint;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.pillBtn, { backgroundColor: base, opacity: pressed ? 0.85 : 1 }]}>
      <Text style={styles.pillBtnText} lightColor="#fff" darkColor="#fff">
        {label}
      </Text>
    </Pressable>
  );
}

function pickNext(queue: Card[], doneIds: Set<string>): Card | null {
  for (const c of queue) {
    if (!doneIds.has(c.id)) return c;
  }
  return null;
}

export default function TagReviewScreen() {
  const params = useLocalSearchParams<{ tagKey: string }>();
  const rawParam = params.tagKey ?? '';
  const tagKey = useMemo(() => normalizeTagKey(decodeURIComponent(rawParam)), [rawParam]);
  const { state, getDueCardsByTag, reviewCard, updateCard } = useAppState();

  const titleLabel = useMemo(
    () => formatStudyTagDisplay(tagKey, tagKey),
    [tagKey],
  );

  const [sessionKey, setSessionKey] = useState<number>(0);
  const [revealed, setRevealed] = useState(false);
  const [doneIds, setDoneIds] = useState<Set<string>>(() => new Set());
  const [mcqGrading, setMcqGrading] = useState(false);

  const now = Date.now();
  const dueQueue = useMemo(
    () => getDueCardsByTag(tagKey, now),
    [getDueCardsByTag, tagKey, now, state.data.cards, sessionKey],
  );
  const next = useMemo(() => pickNext(dueQueue, doneIds), [dueQueue, doneIds]);
  const resolvedNextVideo = useMemo(
    () => (next ? resolveLibraryVideo(next, state.data.sourceVideos) : null),
    [next, state.data.sourceVideos],
  );

  const start = () => {
    setSessionKey((k) => k + 1);
    setDoneIds(new Set());
    setRevealed(false);
    setMcqGrading(false);
  };

  const grade = (g: Grade) => {
    if (!next) return;
    reviewCard(next.id, g);
    setDoneIds((prev) => new Set([...prev, next.id]));
    setRevealed(false);
    setMcqGrading(false);
  };

  const handleMcqAnswered = (correct: boolean) => {
    if (!next || mcqGrading) return;
    setMcqGrading(true);
    setTimeout(() => grade(correct ? 4 : 1), 900);
  };

  useEffect(() => {
    setMcqGrading(false);
  }, [next?.id]);

  const remaining = dueQueue.filter((c) => !doneIds.has(c.id)).length;
  const nextIsInteractive = next ? isInteractiveReviewCard(next) : false;

  return (
    <View style={styles.outer}>
      <Stack.Screen options={{ title: `Review: ${titleLabel}` }} />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        {!state.hydrated ? (
          <Text style={styles.muted}>Loading…</Text>
        ) : dueQueue.length === 0 ? (
          <RNView style={styles.card}>
            <Text style={styles.sectionTitle}>Nothing due for this tag</Text>
            <Text style={styles.muted}>Cards with “{titleLabel}” have no reviews scheduled right now.</Text>
          </RNView>
        ) : !next ? (
          <RNView style={styles.card}>
            <Text style={styles.sectionTitle}>Session complete</Text>
            <Text style={styles.muted}>You reviewed all due cards for “{titleLabel}”.</Text>
            <RNView style={{ height: 12 }} />
            <PillButton label="Start again" onPress={start} tone="neutral" />
          </RNView>
        ) : (
          <RNView style={styles.card}>
            <RNView style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.sectionTitle}>Due now</Text>
              <RNView style={styles.pill}>
                <Text style={styles.pillText}>{remaining} left</Text>
              </RNView>
            </RNView>

            {!isWordBankCard(next) ? <Text style={styles.prompt}>{next.front}</Text> : null}

            {next.audio?.dataUrl ? <CompactAudioPlayer src={next.audio.dataUrl} /> : null}
            {resolvedNextVideo ? (
              <CompactVideoPlayer src={resolvedNextVideo.src} clipRange={resolvedNextVideo.clipRange} />
            ) : null}

            <PronunciationRecorder card={next} updateCard={updateCard} variant="review" />

            {doneIds.size > 0 ? (
              <SpeakPracticeSessionHint doneIds={doneIds} cards={state.data.cards} />
            ) : null}

            {nextIsInteractive ? (
              <InteractiveCardReview
                key={`${next.id}-${sessionKey}`}
                card={next}
                sessionKey={sessionKey}
                onAnswered={handleMcqAnswered}
              />
            ) : revealed ? (
              <>
                <RNView style={styles.answerBox}>
                  <Text style={styles.answer}>{next.back}</Text>
                  {next.notes ? <Text style={styles.muted}>{next.notes}</Text> : null}
                </RNView>
                <SpeakPracticeGradeTip card={next} />
                <RNView style={styles.gradeRow}>
                  <PillButton label="Again" onPress={() => grade(1)} tone="bad" />
                  <PillButton label="Hard" onPress={() => grade(3)} tone="neutral" />
                  <PillButton label="Good" onPress={() => grade(4)} tone="good" />
                  <PillButton label="Easy" onPress={() => grade(5)} tone="easy" />
                </RNView>
              </>
            ) : (
              <PillButton label="Show answer" onPress={() => setRevealed(true)} tone="neutral" />
            )}
          </RNView>
        )}

        {state.hydrated && dueQueue.length > 0 ? (
          <RNView style={{ marginTop: 4 }}>
            <PillButton label="New session" onPress={start} tone="neutral" />
          </RNView>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 32, gap: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  muted: { opacity: 0.7 },
  card: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  prompt: { fontSize: 20, fontWeight: '700' },
  answerBox: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(127,127,127,0.10)',
    gap: 6,
  },
  answer: { fontSize: 18, fontWeight: '600' },
  gradeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(127,127,127,0.18)',
  },
  pillText: { fontWeight: '700' },
  pillBtn: { borderRadius: 999, paddingVertical: 10, paddingHorizontal: 14 },
  pillBtnText: { fontWeight: '800' },
});
