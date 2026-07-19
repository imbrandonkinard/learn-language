import type { Card, CardPronunciationTake } from '@/src/domain/types';

/** Local calendar day id YYYY-MM-DD for the device's timezone. */
export function localDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function takeDayKey(t: CardPronunciationTake): string {
  return t.dayKey ?? localDayKey(t.recordedAt);
}

/** Whether the card already has a non-deleted clip saved for this local calendar day. */
export function cardHasActiveRecordingForDay(card: Card, dayKey: string): boolean {
  for (const t of card.pronunciationTakes ?? []) {
    if (t.deletedAt) continue;
    if (takeDayKey(t) === dayKey) return true;
  }
  return false;
}

export function formatDayKeyLabel(dayKey: string): string {
  const parts = dayKey.split('-').map((x) => Number(x));
  const [y, mo, da] = parts;
  if (!y || !mo || !da) return dayKey;
  const d = new Date(y, mo - 1, da);
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
