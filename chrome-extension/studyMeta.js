/** Study-dimension tags — mirrored in app `src/domain/studyTags.ts`. */

const LANGUAGE_LABELS = {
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

const ACTIVITY_LABELS = {
  translate: 'Translate',
  reverse_translate: 'Reverse translate',
  select: 'Select translation',
  select_meaning: 'Select meaning',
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

function slugLesson(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

function languageLabel(code) {
  const c = String(code || '').trim().toLowerCase();
  return LANGUAGE_LABELS[c] || c.toUpperCase();
}

function activityLabel(activity) {
  const a = String(activity || '').trim().toLowerCase();
  return ACTIVITY_LABELS[a] || String(activity).replace(/_/g, ' ');
}

function studyTagsFromMeta(meta) {
  const tags = [];
  if (meta?.language?.trim()) tags.push(`lang:${meta.language.trim().toLowerCase()}`);
  if (meta?.lesson?.trim()) tags.push(`lesson:${slugLesson(meta.lesson)}`);
  if (meta?.activity?.trim()) tags.push(`activity:${meta.activity.trim().toLowerCase()}`);
  return tags;
}

function normalizeWordForTag(word) {
  return String(word || '')
    .trim()
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

function wordTagKey(language, word) {
  const lang = String(language || '').trim().toLowerCase();
  const w = normalizeWordForTag(word);
  if (!lang || !w) return null;
  return `word:${lang}:${w}`;
}

function tokenizeChallengeWords(phrase) {
  const trimmed = String(phrase || '').trim();
  if (!trimmed) return [];
  const parts = trimmed
    .split(/[\s,;·]+/)
    .map((p) => normalizeWordForTag(p))
    .filter(Boolean);
  const out = [];
  const phraseKey = normalizeWordForTag(trimmed);
  if (phraseKey.includes(' ') || parts.length > 1) out.push(phraseKey.replace(/\s+/g, '-'));
  for (const p of parts) if (!out.includes(p)) out.push(p);
  if (!out.length && phraseKey) out.push(phraseKey);
  return out;
}

function inferChallengeWords(opts) {
  const explicit = (opts.explicit || []).map(normalizeWordForTag).filter(Boolean);
  if (explicit.length) return [...new Set(explicit)];
  const activity = String(opts.activity || '').toLowerCase();
  let target = opts.back;
  if (activity === 'reverse_translate' || activity === 'listen') target = opts.front;
  else if (
    ['translate', 'select', 'definition', 'assist', 'mcq_text', 'mcq_image', 'word_bank'].includes(activity)
  ) {
    target = opts.back || opts.front;
  } else {
    target = opts.front || opts.back;
  }
  return tokenizeChallengeWords(target);
}

function inferLessonOrderFromName(lessonName) {
  if (!lessonName?.trim()) return undefined;
  const sectionMatch = String(lessonName).match(/(?:section|unit|part)\s*(\d+)/i);
  if (sectionMatch) return parseInt(sectionMatch[1], 10);
  const tailNum = String(lessonName).match(/(\d+)\s*$/);
  if (tailNum) return parseInt(tailNum[1], 10);
  return undefined;
}

function lessonMetadataScore(lesson) {
  const s = String(lesson || '').trim();
  if (!s) return 0;
  let score = Math.min(s.length, 80);
  if (/unit\s+\d+/i.test(s)) score += 120;
  if (/lesson\s+\d+/i.test(s)) score += 60;
  if (s.includes('·')) score += 30;
  if (/^duolingo$/i.test(s)) score -= 40;
  return score;
}

function pickRicherLesson(...candidates) {
  let best = '';
  let bestScore = 0;
  for (const candidate of candidates) {
    const s = String(candidate || '').trim();
    if (!s) continue;
    const score = lessonMetadataScore(s);
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best || undefined;
}

function pickNonEmptyString(...candidates) {
  for (const candidate of candidates) {
    const s = String(candidate || '').trim();
    if (s) return s;
  }
  return undefined;
}

function formatSkillPathLessonLabel(skillPath) {
  if (!skillPath || typeof skillPath !== 'object') return '';
  const parts = [];
  if (skillPath.unit != null && !Number.isNaN(Number(skillPath.unit))) {
    const unitTitle = String(skillPath.unitTitle || '').trim();
    parts.push(unitTitle ? `Unit ${skillPath.unit} · ${unitTitle}` : `Unit ${skillPath.unit}`);
  } else if (skillPath.unitTitle?.trim()) {
    parts.push(String(skillPath.unitTitle).trim());
  }
  const levelLabel = String(skillPath.levelLabel || '').trim();
  if (levelLabel) {
    parts.push(levelLabel);
  } else if (skillPath.levelType === 'practice') {
    parts.push('Practice');
  } else if (skillPath.levelType === 'unit_review') {
    parts.push('Unit Review');
  } else if (skillPath.levelIndex != null && !Number.isNaN(Number(skillPath.levelIndex))) {
    parts.push(`Lesson ${skillPath.levelIndex}`);
  }
  return parts.join(' · ');
}

function stripStudyLessonTags(tags) {
  return (tags || []).filter(
    (t) => !String(t).startsWith('lesson:') && !String(t).startsWith('lesson-order:'),
  );
}

function wordAndOrderTagsFromStudy(study, front, back) {
  const tags = [];
  const lang = study?.language?.trim().toLowerCase();
  if (lang) {
    const words = study.words?.length
      ? study.words
      : inferChallengeWords({
          front,
          back,
          language: lang,
          activity: study.activity,
          explicit: study.words,
        });
    for (const w of words) {
      const key = wordTagKey(lang, w);
      if (key) tags.push(key);
    }
  }
  const order = study.lessonOrder ?? inferLessonOrderFromName(study.lesson);
  if (order != null && !Number.isNaN(order)) tags.push(`lesson-order:${Math.max(0, Math.floor(order))}`);
  return tags;
}

function formatStudyTagDisplay(key) {
  if (key.startsWith('lang:')) return languageLabel(key.slice(5));
  if (key.startsWith('lesson:')) {
    const slug = key.slice(7);
    return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (key.startsWith('activity:')) return activityLabel(key.slice(9));
  return key;
}

function mergeStudyMeta(card, meta) {
  const skillPathLesson = formatSkillPathLessonLabel(meta.skillPath);
  const lesson = pickRicherLesson(
    card.study?.lesson,
    card.lesson,
    meta.lesson,
    skillPathLesson,
    meta.skill,
  );
  let language;
  if ((card.source || meta?.source) === 'duolingo' && typeof resolveDuolingoCourseLang === 'function') {
    language = resolveDuolingoCourseLang(card, meta);
  }
  if (!language) {
    const rawLang =
      card.study?.language ||
      meta.learningLanguage ||
      meta.language?.to ||
      card.language?.to ||
      undefined;
    language =
      typeof normalizeLangCode === 'function' ? normalizeLangCode(rawLang) : String(rawLang || '').toLowerCase();
    if (language === 'en') {
      const alt = [meta.learningLanguage, meta.language?.to]
        .map((c) => (typeof normalizeLangCode === 'function' ? normalizeLangCode(c) : String(c || '').toLowerCase()))
        .find((c) => c && c !== 'unknown' && c !== 'en');
      if (alt) language = alt;
    }
  }
  const study = {
    language: language && language !== 'unknown' ? language : undefined,
    lesson,
    activity:
      card.study?.activity ||
      card.activity ||
      meta.activity ||
      meta.sessionType ||
      undefined,
    words: card.study?.words || card.challengeWords || card.words || undefined,
    lessonOrder:
      card.study?.lessonOrder ??
      meta.lessonOrder ??
      meta.unit ??
      inferLessonOrderFromName(lesson),
    unit: card.study?.unit ?? meta.unit ?? meta.skillPath?.unit,
    unitTitle: pickNonEmptyString(card.study?.unitTitle, meta.unitTitle, meta.skillPath?.unitTitle),
    level: card.study?.level ?? meta.level ?? meta.skillPath?.levelIndex,
    levelLabel: pickNonEmptyString(
      card.study?.levelLabel,
      meta.skillPathLevelLabel,
      meta.skillPath?.levelLabel,
    ),
    levelType: pickNonEmptyString(card.study?.levelType, meta.skillPathLevelType, meta.skillPath?.levelType),
  };
  if (study.language === 'unknown') study.language = undefined;
  if (study.language === 'hw') study.language = 'haw';
  return study;
}

function attachStudyToCard(card, meta) {
  const study = mergeStudyMeta(card, meta);
  const studyTags = studyTagsFromMeta(study);
  const wordTags = wordAndOrderTagsFromStudy(study, card.front, card.back);
  const tags = [...(card.tags || [])];
  const srcId = card.source || meta?.source;
  if (srcId && typeof LL_CARD_SOURCES !== 'undefined') {
    const srcTag = LL_CARD_SOURCES[srcId]?.tag;
    if (srcTag && !tags.includes(srcTag)) tags.unshift(srcTag);
  }
  for (const t of [...studyTags, ...wordTags]) {
    if (!tags.includes(t)) tags.push(t);
  }
  return { ...card, study, tags: tags.length ? tags : undefined };
}

function mergeRicherStudyMetadata(existingCard, incomingCard) {
  const lesson = pickRicherLesson(
    existingCard?.study?.lesson,
    existingCard?.lesson,
    incomingCard?.study?.lesson,
    incomingCard?.lesson,
  );
  const skill = pickRicherLesson(existingCard?.skill, incomingCard?.skill, incomingCard?.study?.unitTitle);
  const study = mergeStudyMeta(
    {
      ...existingCard,
      study: {
        ...(existingCard?.study || {}),
        ...(incomingCard?.study || {}),
        lesson: pickRicherLesson(existingCard?.study?.lesson, incomingCard?.study?.lesson, lesson),
      },
      lesson: pickRicherLesson(existingCard?.lesson, incomingCard?.lesson, lesson),
      skill,
    },
    {
      lesson,
      skill,
      lessonOrder: incomingCard?.study?.lessonOrder ?? incomingCard?.lessonOrder,
      unit: incomingCard?.study?.unit ?? incomingCard?.unit,
      unitTitle: incomingCard?.study?.unitTitle ?? incomingCard?.unitTitle,
      level: incomingCard?.study?.level ?? incomingCard?.level,
      skillPathLevelLabel: incomingCard?.study?.levelLabel,
      skillPathLevelType: incomingCard?.study?.levelType,
      activity: incomingCard?.activity ?? incomingCard?.study?.activity,
      sessionType: incomingCard?.activity ?? incomingCard?.study?.activity,
      learningLanguage: incomingCard?.study?.language ?? incomingCard?.language?.to,
      language: incomingCard?.language,
      source: incomingCard?.source ?? existingCard?.source,
    },
  );
  const merged = {
    ...existingCard,
    ...incomingCard,
    lesson: lesson || incomingCard?.lesson || existingCard?.lesson,
    skill: skill || incomingCard?.skill || existingCard?.skill,
    study,
    notes: incomingCard?.notes || existingCard?.notes,
  };
  if (lesson) {
    const notesLesson = String(merged.notes || '')
      .replace(/^Duolingo:\s*/i, '')
      .trim();
    if (lessonMetadataScore(lesson) > lessonMetadataScore(notesLesson)) {
      merged.notes = `Duolingo: ${lesson}`;
    }
  }
  return attachStudyToCard(
    { ...merged, tags: stripStudyLessonTags(merged.tags) },
    {
      lesson: merged.lesson,
      skill: merged.skill,
      lessonOrder: study.lessonOrder,
      unit: study.unit,
      unitTitle: study.unitTitle,
      level: study.level,
      skillPathLevelLabel: study.levelLabel,
      skillPathLevelType: study.levelType,
      activity: study.activity,
      sessionType: study.activity,
      learningLanguage: study.language,
      language: merged.language,
      source: merged.source,
    },
  );
}
