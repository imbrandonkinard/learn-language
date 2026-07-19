/** Shared card-source presets (loaded via importScripts in the service worker). */

const LL_CARD_SOURCES = {
  duolingo: {
    id: 'duolingo',
    label: 'Duolingo',
    deckPrefix: 'Duolingo',
    tag: 'duolingo',
    defaultQuestionType: 'flashcard',
    description: 'Lesson exercises — types mapped automatically',
  },
  wehewehe: {
    id: 'wehewehe',
    label: 'Wehewehe',
    deckPrefix: 'Wehewehe',
    tag: 'wehewehe',
    defaultQuestionType: 'flashcard',
    description: 'Hawaiian dictionary entries',
    urlPatterns: ['wehewehe.org'],
  },
  newspaper: {
    id: 'newspaper',
    label: 'Newspaper clip',
    deckPrefix: 'Newspaper',
    tag: 'newspaper',
    defaultQuestionType: 'flashcard',
    description: 'Articles and headlines — selection + notes',
  },
  manual: {
    id: 'manual',
    label: 'Manual / other',
    deckPrefix: 'Imported',
    tag: 'imported',
    defaultQuestionType: 'flashcard',
    description: 'Anything you type yourself',
  },
};

/** Duolingo challenge type → app question type (Kipaepae-style). */
const DUOLINGO_QUESTION_MAP = {
  translate: 'flashcard',
  reverse_translate: 'flashcard',
  tap_complete: 'word_bank',
  listen: 'flashcard',
  speak: 'flashcard',
  name: 'flashcard',
  fill_in: 'flashcard',
  free_write: 'flashcard',
  form: 'flashcard',
  dialogue: 'flashcard',
  // Multiple choice — target word + native text options
  select: 'mcq_text',
  assist: 'mcq_text',
  choice: 'mcq_text',
  meaning: 'mcq_text',
  // Picture choice exercises
  definition: 'mcq_image',
  single_select: 'mcq_image',
  match: 'match_pairs',
  listen_match: 'match_pairs',
};

const QUESTION_TYPE_LABELS = {
  flashcard: 'Flashcard',
  mcq_text: '4 text choices',
  mcq_image: '4 picture choices',
  match_pairs: 'Match pairs',
  word_bank: 'Word bank',
  fill_in: 'Fill in',
  free_write: 'Type translation',
};

function getSource(id) {
  return LL_CARD_SOURCES[id] || LL_CARD_SOURCES.manual;
}

function deckNameForSource(sourceId, languageCode, customDeck) {
  if (customDeck?.trim()) return customDeck.trim();
  const src = getSource(sourceId);
  if (sourceId === 'duolingo' && languageCode) {
    return `${src.deckPrefix} — ${languageLabel(languageCode)}`;
  }
  if (sourceId === 'wehewehe') {
    return `${src.deckPrefix} — Hawaiian`;
  }
  return src.deckPrefix;
}

function normalizeLangCode(code) {
  const c = String(code || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');
  if (!c || c === 'unknown') return '';
  const aliases = {
    hw: 'haw',
    'en-us': 'en',
    'en-gb': 'en',
    'pt-br': 'pt',
    'zh-cn': 'zh',
    'zh-tw': 'zh',
  };
  return aliases[c] || c;
}

function languageLabel(code) {
  const c = normalizeLangCode(code);
  const map = {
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
    en: 'English',
  };
  return map[c] || (c || 'Unknown').toUpperCase();
}

const DECK_LABEL_TO_LANG = {
  hawaiian: 'haw',
  english: 'en',
  spanish: 'es',
  french: 'fr',
  german: 'de',
  italian: 'it',
  portuguese: 'pt',
  japanese: 'ja',
  korean: 'ko',
  chinese: 'zh',
  hindi: 'hi',
  russian: 'ru',
  dutch: 'nl',
};

/** Parse `Duolingo — Hawaiian` → `haw`. */
function langFromDeckName(deckName) {
  const m = String(deckName || '').match(/^Duolingo\s*[—–-]\s*(.+)$/i);
  if (!m) return '';
  const label = m[1].trim().toLowerCase();
  return DECK_LABEL_TO_LANG[label] || normalizeLangCode(label);
}

/** Course language (what you are learning on Duolingo), not the prompt language of one exercise. */
function resolveDuolingoCourseLang(card, meta) {
  const candidates = [
    meta?.learningLanguage,
    meta?.language?.to,
    card?.study?.language,
    langFromDeckName(card?.deckName || meta?.deckName),
    card?.language?.to,
  ]
    .map(normalizeLangCode)
    .filter((c) => c && c !== 'unknown');

  const fromTags = (card?.tags || meta?.tags || [])
    .filter((t) => String(t).startsWith('lang:'))
    .map((t) => normalizeLangCode(String(t).slice(5)))
    .filter((c) => c && c !== 'unknown');

  const all = [...candidates, ...fromTags];
  const nonEn = all.find((c) => c !== 'en');
  return nonEn || all[0] || '';
}

/** Pick the dominant Duolingo course language across a queue batch. */
function inferDuolingoCourseLanguage(queue) {
  if (!Array.isArray(queue) || !queue.length) return '';
  const counts = new Map();
  for (const item of queue) {
    if (item.source !== 'duolingo') continue;
    const code = resolveDuolingoCourseLang(item, {
      learningLanguage: item.learningLanguage,
      language: item.language,
      deckName: item.deckName,
      tags: item.tags,
    });
    if (!code) continue;
    counts.set(code, (counts.get(code) || 0) + 1);
  }
  if (!counts.size) return '';
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

function duolingoDeckNameForQueue(queue, item) {
  const lang =
    inferDuolingoCourseLanguage(queue) ||
    resolveDuolingoCourseLang(item, {
      learningLanguage: item.learningLanguage,
      language: item.language,
      deckName: item.deckName,
      tags: item.tags,
    });
  return lang ? deckNameForSource('duolingo', lang) : deckNameForSource('duolingo');
}

function duolingoQuestionType(challengeType) {
  return DUOLINGO_QUESTION_MAP[challengeType] || 'flashcard';
}

function detectSourceFromUrl(url) {
  if (!url) return 'manual';
  if (/duolingo\.com/i.test(url)) return 'duolingo';
  if (/wehewehe\.org/i.test(url)) return 'wehewehe';
  return 'manual';
}
