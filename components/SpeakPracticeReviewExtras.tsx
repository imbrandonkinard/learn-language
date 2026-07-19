import { Text } from '@/components/Themed';
import { cardHasActiveRecordingForDay, localDayKey } from '@/src/domain/pronunciationDay';
import type { Card } from '@/src/domain/types';

/** After grading cards in a review session, how many already have today’s pronunciation clip. */
export function SpeakPracticeSessionHint({ doneIds, cards }: { doneIds: Set<string>; cards: Card[] }) {
  const todayKey = localDayKey(Date.now());
  const finished = [...doneIds];
  if (finished.length === 0) return null;
  const map = new Map(cards.map((c) => [c.id, c]));
  let withClip = 0;
  for (const id of finished) {
    const c = map.get(id);
    if (c && cardHasActiveRecordingForDay(c, todayKey)) withClip++;
  }
  return (
    <Text style={{ opacity: 0.72, fontSize: 13, lineHeight: 18 }}>
      Speak clips saved today — finished cards this session: {withClip} / {finished.length}
    </Text>
  );
}

/** Gentle nudge before grading when today’s clip is still empty (never blocks grading). */
export function SpeakPracticeGradeTip({ card }: { card: Card }) {
  const todayKey = localDayKey(Date.now());
  if (cardHasActiveRecordingForDay(card, todayKey)) return null;
  return (
    <Text style={{ opacity: 0.68, fontSize: 12, lineHeight: 17 }}>
      Optional: save today’s pronunciation before you grade—extra spoken reps on top of spaced repetition.
    </Text>
  );
}
