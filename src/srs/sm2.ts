import type { CardSrsState, Grade } from '@/src/domain/types';

type Sm2Result = {
  srs: CardSrsState;
};

const MIN_EASE = 1.3;

function clampEase(ease: number): number {
  return Math.max(MIN_EASE, ease);
}

function addDays(now: number, days: number): number {
  return now + days * 24 * 60 * 60 * 1000;
}

/**
 * SM-2 style scheduling.
 * - grade 0..5 (quality response)
 * - "success" is grade >= 3
 *
 * Based on the SM-2 algorithm described by Wozniak (SuperMemo, 1990).
 */
export function sm2Next(now: number, prev: CardSrsState, grade: Grade): Sm2Result {
  const q = grade;

  let ease = prev.ease;
  // EF':= EF + (0.1 - (5-q)*(0.08 + (5-q)*0.02))
  ease = ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  ease = clampEase(ease);

  const success = q >= 3;
  let reps = prev.reps;
  let intervalDays = prev.intervalDays;
  let lapses = prev.lapses;

  if (!success) {
    // Failed review: reset consecutive reps and schedule soon.
    reps = 0;
    lapses = lapses + 1;
    intervalDays = 0;
    return {
      srs: {
        dueAt: addDays(now, 0), // due now; session can re-queue if desired
        intervalDays,
        ease,
        reps,
        lapses,
      },
    };
  }

  reps = reps + 1;
  if (reps === 1) intervalDays = 1;
  else if (reps === 2) intervalDays = 6;
  else intervalDays = Math.max(1, Math.round(intervalDays * ease));

  return {
    srs: {
      dueAt: addDays(now, intervalDays),
      intervalDays,
      ease,
      reps,
      lapses,
    },
  };
}

export function makeNewCardSrs(now: number): CardSrsState {
  return {
    dueAt: now,
    intervalDays: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
  };
}

