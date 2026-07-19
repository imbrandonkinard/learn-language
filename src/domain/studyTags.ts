import { formatWordTagDisplay, isWordTagKey } from '@/src/domain/wordTags';

const LANGUAGE_LABELS: Record<string, string> = {
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  hi: 'Hindi',
  ru: 'Russian',
  haw: 'Hawaiian',
  hw: 'Hawaiian',
  nl: 'Dutch',
  ar: 'Arabic',
  vi: 'Vietnamese',
};

const ACTIVITY_LABELS: Record<string, string> = {
  translate: 'Translate',
  reverse_translate: 'Reverse translate',
  select: 'Select translation',
  definition: 'Picture choice',
  assist: 'Assist',
  listen: 'Listen',
  speak: 'Speak',
  match: 'Match',
  match_pairs: 'Match pairs',
  fill_in: 'Fill in',
  form: 'Form',
  dialogue: 'Dialogue',
  flashcard: 'Flashcard',
  mcq_text: '4 text choices',
  mcq_image: '4 picture choices',
  lesson: 'Lesson',
  practice: 'Practice',
  story: 'Story',
  review: 'Review',
  dictionary: 'Dictionary',
  clip: 'Clip',
  entry: 'Dictionary entry',
};

export type StudyMeta = {
  /** Learning language code, e.g. `es`. */
  language?: string;
  /** Duolingo skill / unit name, e.g. `Food 1`. */
  lesson?: string;
  /** Challenge or session activity id, e.g. `translate`. */
  activity?: string;
  /** Target-language challenge word(s) for `word:` tags. */
  words?: string[];
  /** Course position — lower = earlier/easier (maps to `lesson-order:` tag). */
  lessonOrder?: number;
};

export function slugLesson(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '-');
}

export function languageLabel(code: string): string {
  const c = code.trim().toLowerCase();
  if (c === 'hw') return LANGUAGE_LABELS.haw;
  return LANGUAGE_LABELS[c] || c.toUpperCase();
}

export function activityLabel(activity: string): string {
  const a = activity.trim().toLowerCase();
  return ACTIVITY_LABELS[a] || activity.replace(/_/g, ' ');
}

/** Build normalized study tags (`lang:`, `lesson:`, `activity:`). */
export function studyTagsFromMeta(meta: StudyMeta): string[] {
  const tags: string[] = [];
  if (meta.language?.trim()) {
    tags.push(`lang:${meta.language.trim().toLowerCase()}`);
  }
  if (meta.lesson?.trim()) {
    tags.push(`lesson:${slugLesson(meta.lesson)}`);
  }
  if (meta.activity?.trim()) {
    tags.push(`activity:${meta.activity.trim().toLowerCase()}`);
  }
  return tags;
}

export function isStudyTagKey(key: string): boolean {
  return (
    key.startsWith('lang:') ||
    key.startsWith('lesson:') ||
    key.startsWith('activity:') ||
    key.startsWith('lesson-order:')
  );
}

export function studyTagCategory(key: string): 'language' | 'lesson' | 'activity' | 'word' | null {
  if (key.startsWith('word:')) return 'word';
  if (key.startsWith('lang:')) return 'language';
  if (key.startsWith('lesson:') || key.startsWith('lesson-order:')) return 'lesson';
  if (key.startsWith('activity:')) return 'activity';
  return null;
}

/** Human label for vocab / review screens. */
export function formatStudyTagDisplay(key: string, fallback?: string): string {
  if (isWordTagKey(key)) return formatWordTagDisplay(key);
  if (key.startsWith('lesson-order:')) return `Order ${key.slice('lesson-order:'.length)}`;
  if (key.startsWith('lang:')) return languageLabel(key.slice(5)) || fallback || key;
  if (key.startsWith('lesson:')) {
    const slug = key.slice(7);
    return fallback || slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (key.startsWith('activity:')) return activityLabel(key.slice(9)) || fallback || key;
  return fallback ?? key;
}

export type StudyTagGroup = {
  title: string;
  keys: string[];
};

export type VocabTagLike = { key: string; display: string; cardCount: number };

export function partitionVocabByStudy<T extends VocabTagLike>(summaries: T[]) {
  const language: T[] = [];
  const words: T[] = [];
  const lesson: T[] = [];
  const activity: T[] = [];
  const other: T[] = [];
  for (const s of summaries) {
    const cat = studyTagCategory(s.key);
    if (cat === 'language') language.push(s);
    else if (cat === 'word') words.push(s);
    else if (cat === 'lesson') lesson.push(s);
    else if (cat === 'activity') activity.push(s);
    else other.push(s);
  }
  const byLabel = (a: T, b: T) =>
    formatStudyTagDisplay(a.key, a.display).localeCompare(
      formatStudyTagDisplay(b.key, b.display),
      undefined,
      { sensitivity: 'base' },
    );
  language.sort(byLabel);
  words.sort(byLabel);
  lesson.sort((a, b) => {
    const oa = parseLessonOrderKey(a.key);
    const ob = parseLessonOrderKey(b.key);
    if (oa != null && ob != null && oa !== ob) return oa - ob;
    return byLabel(a, b);
  });
  activity.sort(byLabel);
  other.sort((a, b) => a.display.localeCompare(b.display, undefined, { sensitivity: 'base' }));
  return { language, words, lesson, activity, other };
}

function parseLessonOrderKey(key: string): number | null {
  if (key.startsWith('lesson-order:')) {
    const n = parseInt(key.slice('lesson-order:'.length), 10);
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

export function groupStudyTagKeys(keys: string[]): StudyTagGroup[] {
  const lang: string[] = [];
  const lesson: string[] = [];
  const activity: string[] = [];
  for (const k of keys) {
    const cat = studyTagCategory(k);
    if (cat === 'language') lang.push(k);
    else if (cat === 'lesson') lesson.push(k);
    else if (cat === 'activity') activity.push(k);
  }
  const groups: StudyTagGroup[] = [];
  if (lang.length) groups.push({ title: 'Languages', keys: lang.sort() });
  if (lesson.length) groups.push({ title: 'Lessons', keys: lesson.sort() });
  if (activity.length) groups.push({ title: 'Activities', keys: activity.sort() });
  return groups;
}
