import type { TeachingWordStudy } from '@/src/domain/types';

function normalizeTeachingWord(value?: string): string {
  return (value ?? '').trim().toLocaleLowerCase();
}

export function findReusableTeachingWordStudy(
  studies: TeachingWordStudy[],
  opts: {
    sanskritWord?: string;
    transliterationWord?: string;
    excludeId?: string | null;
  },
): TeachingWordStudy | null {
  const sanskritKey = normalizeTeachingWord(opts.sanskritWord);
  const transliterationKey = normalizeTeachingWord(opts.transliterationWord);

  for (let i = studies.length - 1; i >= 0; i -= 1) {
    const study = studies[i];
    if (opts.excludeId && study.id === opts.excludeId) continue;
    if (sanskritKey && normalizeTeachingWord(study.sanskritWord) === sanskritKey) {
      return study;
    }
  }

  for (let i = studies.length - 1; i >= 0; i -= 1) {
    const study = studies[i];
    if (opts.excludeId && study.id === opts.excludeId) continue;
    if (transliterationKey && normalizeTeachingWord(study.transliterationWord) === transliterationKey) {
      return study;
    }
  }

  return null;
}
