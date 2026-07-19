import type { Card, SourceVideo } from '@/src/domain/types';

/** Resolved `<video src>` when clips embed MP4 or library-backed playback applies a trim window on full source. */
export function resolveLibraryVideo(
  card: Card,
  sourceVideos: SourceVideo[],
): { src: string; clipRange?: { startSec: number; endSec: number } } | null {
  if (card.video?.dataUrl) {
    return { src: card.video.dataUrl };
  }
  if (!card.sourceVideoId) return null;
  const lib = sourceVideos.find((v) => v.id === card.sourceVideoId);
  if (!lib?.dataUrl) return null;
  const pr = card.sourcePlaybackRange;
  if (
    pr &&
    Number.isFinite(pr.startSec) &&
    Number.isFinite(pr.endSec) &&
    pr.endSec > pr.startSec
  ) {
    return { src: lib.dataUrl, clipRange: { startSec: pr.startSec, endSec: pr.endSec } };
  }
  return { src: lib.dataUrl };
}

export function countClipCardsForSource(cards: Card[], sourceId: string): number {
  return cards.filter((c) => c.sourceVideoId === sourceId).length;
}
