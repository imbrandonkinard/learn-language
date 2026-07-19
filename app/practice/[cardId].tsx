import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View as RNView } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { CompactAudioPlayer, CompactVideoPlayer } from '@/components/CompactMedia';
import { CardTagEditor } from '@/components/CardTagEditor';
import { InteractiveCardReview } from '@/components/InteractiveCardReview';
import { PronunciationRecorder } from '@/components/PronunciationRecorder';
import { Text } from '@/components/Themed';
import { normalizeTagsForStorage } from '@/src/domain/cardTags';
import { isInteractiveReviewCard, isWordBankCard } from '@/src/domain/cardQuestion';
import type { Grade } from '@/src/domain/types';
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

export default function PracticeCardScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ cardId: string }>();
  const cardId = params.cardId ?? '';
  const { state, reviewCard, updateCard } = useAppState();

  const [revealed, setRevealed] = useState(false);
  const [mcqGrading, setMcqGrading] = useState(false);
  const [practiceSessionKey] = useState(() => Date.now());

  const card = useMemo(() => state.data.cards.find((c) => c.id === cardId) ?? null, [state.data.cards, cardId]);
  const deck = card ? state.data.decks.find((d) => d.id === card.deckId) : null;
  const resolvedVideo = useMemo(
    () => (card ? resolveLibraryVideo(card, state.data.sourceVideos) : null),
    [card, state.data.sourceVideos],
  );

  const now = Date.now();
  const isDue = card && !card.suspended && card.srs.dueAt <= now;

  const grade = (g: Grade) => {
    if (!card || card.suspended) return;
    reviewCard(card.id, g);
    router.back();
  };

  const handleMcqAnswered = (correct: boolean) => {
    if (!card || card.suspended || mcqGrading) return;
    setMcqGrading(true);
    setTimeout(() => grade(correct ? 4 : 1), 900);
  };

  useEffect(() => {
    setMcqGrading(false);
    setRevealed(false);
  }, [cardId]);

  const cardIsInteractive = card ? isInteractiveReviewCard(card) : false;

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: deck?.name ? `Practice · ${deck.name}` : 'Practice' }} />

      {!state.hydrated ? (
        <Text style={styles.muted}>Loading…</Text>
      ) : !card ? (
        <RNView style={styles.card}>
          <Text style={styles.sectionTitle}>Card not found</Text>
          <Text style={styles.muted}>It may have been deleted.</Text>
          <RNView style={{ height: 12 }} />
          <Pressable onPress={() => router.back()} style={styles.secondaryBtn}>
            <Text style={styles.secondaryBtnText}>Go back</Text>
          </Pressable>
        </RNView>
      ) : card.suspended ? (
        <RNView style={styles.card}>
          <Text style={styles.sectionTitle}>Suspended</Text>
          <Text style={styles.muted}>Unsuspend this card to practice it with spaced repetition.</Text>
          <RNView style={{ height: 12 }} />
          <Pressable
            onPress={() => {
              updateCard({ ...card, suspended: false, updatedAt: Date.now() });
              router.back();
            }}
            style={styles.primaryTouch}>
            <Text style={styles.primaryTouchText}>Unsuspend</Text>
          </Pressable>
          <RNView style={{ height: 10 }} />
          <Pressable onPress={() => router.back()} style={styles.secondaryBtn}>
            <Text style={styles.secondaryBtnText}>Go back</Text>
          </Pressable>
        </RNView>
      ) : (
        <>
          <RNView style={styles.card}>
            <RNView style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.sectionTitle}>Question</Text>
              <RNView style={styles.pill}>
                <Text style={styles.pillText}>{isDue ? 'Due' : 'Future'}</Text>
              </RNView>
            </RNView>
            {!isWordBankCard(card) ? <Text style={styles.prompt}>{card.front}</Text> : null}
            {card.audio?.dataUrl ? <CompactAudioPlayer src={card.audio.dataUrl} /> : null}
            {resolvedVideo ? (
              <CompactVideoPlayer src={resolvedVideo.src} clipRange={resolvedVideo.clipRange} />
            ) : null}

            <CardTagEditor
              tags={card.tags ?? []}
              onChange={(tags) =>
                updateCard({
                  ...card,
                  tags: tags.length ? normalizeTagsForStorage(tags) : undefined,
                  updatedAt: Date.now(),
                })
              }
            />

            <PronunciationRecorder card={card} updateCard={updateCard} />

            {cardIsInteractive ? (
              <InteractiveCardReview
                key={card.id}
                card={card}
                sessionKey={practiceSessionKey}
                onAnswered={handleMcqAnswered}
              />
            ) : !revealed ? (
              <>
                <RNView style={{ height: 14 }} />
                <PillButton label="Show answer" onPress={() => setRevealed(true)} tone="neutral" />
              </>
            ) : (
              <>
                <RNView style={styles.answerBox}>
                  <Text style={styles.answer}>{card.back}</Text>
                  {card.notes ? <Text style={styles.muted}>{card.notes}</Text> : null}
                </RNView>
                <Text style={styles.muted}>Grade your recall (SM‑2): Again / Hard / Good / Easy</Text>
                <RNView style={styles.gradeRow}>
                  <PillButton label="Again" onPress={() => grade(1)} tone="bad" />
                  <PillButton label="Hard" onPress={() => grade(3)} tone="neutral" />
                  <PillButton label="Good" onPress={() => grade(4)} tone="good" />
                  <PillButton label="Easy" onPress={() => grade(5)} tone="easy" />
                </RNView>
              </>
            )}
          </RNView>

          <Pressable onPress={() => router.back()} style={styles.secondaryBtn}>
            <Text style={styles.secondaryBtnText}>Close without grading</Text>
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 32 },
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
  pillBtn: { borderRadius: 999, paddingVertical: 10, paddingHorizontal: 14, alignSelf: 'flex-start' },
  pillBtnText: { fontWeight: '800' },
  secondaryBtn: { alignSelf: 'flex-start', paddingVertical: 10 },
  secondaryBtnText: { fontWeight: '700', color: '#2e78b7' },
  primaryTouch: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.light.tint,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  primaryTouchText: { fontWeight: '800', color: '#fff' },
});
