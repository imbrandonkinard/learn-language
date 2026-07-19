importScripts('extension-runtime.js', 'sources.js', 'studyMeta.js', 'mcq-helpers.js', 'match-pairs-helpers.js', 'fill-in-helpers.js');

const EXTENSION_SOURCE = 'learn-languages-extension';
const LL_DUOLINGO_CAPTURE_BUILD = globalThis.LL_DUOLINGO_CAPTURE_BUILD;
const DUOLINGO_CAPTURE_SCRIPTS = [
  'extension-runtime.js',
  'sources.js',
  'studyMeta.js',
  'mcq-helpers.js',
  'match-pairs-helpers.js',
  'content-duolingo.js',
];
const DEFAULT_APP_URL = 'http://localhost:8085/decks';
const STORAGE_QUEUE = 'll_card_queue';
const STORAGE_QUEUE_META = 'll_queue_meta';
const STORAGE_SYNCED_KEYS = 'll_synced_card_keys';
const STORAGE_SYNCED_RECORDS = 'll_synced_card_records';
const STORAGE_ARCHIVE = 'll_card_archive';
const STORAGE_SETTINGS = 'll_settings';
const LEGACY_QUEUE = 'll_duolingo_queue';
const MAX_SYNCED_KEYS = 12000;
const MAX_ARCHIVE = 2500;

let queueLock = Promise.resolve();

function withQueueLock(task) {
  const run = queueLock.then(() => task());
  queueLock = run.catch(() => {});
  return run;
}

async function readRawQueueFromStorage() {
  await migrateLegacyQueue();
  await backfillSyncedRecordSnapshots();
  const data = await chrome.storage.local.get(STORAGE_QUEUE);
  return Array.isArray(data[STORAGE_QUEUE]) ? data[STORAGE_QUEUE] : [];
}

function repairKnownAnswerFlags(queue) {
  let changed = false;
  const next = queue.map((item) => {
    const back = String(item.back || '').trim();
    const complete =
      item.questionType === 'fill_in'
        ? fillInBackIsComplete(back, item.pendingCorrectAnswer)
        : isKnownAnswerBack(back);
    if (!complete || item.pendingCorrectAnswer === false) return item;
    changed = true;
    return { ...item, pendingCorrectAnswer: false };
  });
  return { queue: next, changed };
}

function repairFillInPartialAnswers(queue) {
  const H = globalThis.LL_FILL_IN_HELPERS;
  if (!H?.blankWordFromComposedAnswer || !H?.composeFillInAnswer) {
    return { queue, changed: false };
  }
  let changed = false;
  const next = queue.map((item) => {
    if (item.questionType !== 'fill_in') return item;
    const template = String(item.fillInTemplate || '').trim();
    if (!template) return item;
    const typed = String(item.fillInTypedWord || '').trim();
    const back = String(item.back || '').trim();
    const blank = H.blankWordFromComposedAnswer(template, back);

    if (typed) {
      if (back !== template || item.pendingCorrectAnswer === false) {
        changed = true;
        return {
          ...item,
          back: template,
          pendingCorrectAnswer: true,
          fillInTypedWord: H.pickLongerFillInWord?.(typed, blank) || typed,
        };
      }
      return item;
    }

    if (item.pendingCorrectAnswer === false && blank && blank.length <= 1) {
      changed = true;
      return {
        ...item,
        back: template,
        pendingCorrectAnswer: true,
      };
    }
    return item;
  });
  return { queue: next, changed };
}

async function repairQueueInPlace(queue) {
  let changed = false;
  const repairedDeck = repairDuolingoDeckNames(queue);
  queue = repairedDeck.queue;
  changed = changed || repairedDeck.changed;
  const repairedWordBank = repairWordBankQueueItems(queue);
  queue = repairedWordBank.queue;
  changed = changed || repairedWordBank.changed;
  const repairedAnswers = repairKnownAnswerFlags(queue);
  queue = repairedAnswers.queue;
  changed = changed || repairedAnswers.changed;
  const repairedFillIn = repairFillInPartialAnswers(queue);
  queue = repairedFillIn.queue;
  changed = changed || repairedFillIn.changed;
  const repairedMatch = repairMatchPairsQueueItems(queue);
  queue = repairedMatch.queue;
  changed = changed || repairedMatch.changed;
  const dedupedMatch = dedupeMatchPairsQueue(queue);
  queue = dedupedMatch.queue;
  changed = changed || dedupedMatch.changed;
  const dedupedFillIn = dedupeFillInQueue(queue);
  queue = dedupedFillIn.queue;
  changed = changed || dedupedFillIn.changed;
  const dedupedWordBank = dedupeWordBankQueue(queue);
  queue = dedupedWordBank.queue;
  changed = changed || dedupedWordBank.changed;
  const dedupedMcq = dedupeMcqQueue(queue);
  queue = dedupedMcq.queue;
  changed = changed || dedupedMcq.changed;
  const dedupedFreeWrite = dedupeFreeWriteQueue(queue);
  queue = dedupedFreeWrite.queue;
  changed = changed || dedupedFreeWrite.changed;
  queue = sortQueueNewestFirst(queue);
  const syncedKeys = await getSyncedKeys();
  const records = await getSyncedRecords();
  const annotated = annotateQueueWithInAppFlags(queue, syncedKeys, records);
  queue = annotated.queue;
  changed = changed || annotated.changed;
  return { queue, changed };
}

async function writeQueueToStorage(queue) {
  const { queue: safe } = await repairQueueInPlace(Array.isArray(queue) ? queue : []);
  await chrome.storage.local.set({
    [STORAGE_QUEUE]: safe,
    [STORAGE_QUEUE_META]: { count: safe.length, updatedAt: Date.now() },
  });
  updateBadge(safe.length);
  return safe;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'LL_SYNC_TO_APP') {
    syncToApp()
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }

  if (message?.type === 'LL_GET_QUEUE') {
    Promise.all([getQueue(), getQueueMeta()])
      .then(([queue, meta]) => sendResponse({ ok: true, queue, meta }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_PEEK_QUEUE') {
    Promise.all([peekQueue(), getQueueMeta()])
      .then(([queue, meta]) =>
        sendResponse({
          ok: true,
          queue,
          meta: { ...(meta || {}), count: queue.length, updatedAt: meta?.updatedAt || Date.now() },
        }),
      )
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_ENSURE_DUOLINGO_CAPTURE') {
    ensureDuolingoCaptureBuild()
      .then(() => sendResponse({ ok: true, build: LL_DUOLINGO_CAPTURE_BUILD }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_EXPORT_QUEUE') {
    getQueue()
      .then((queue) => sendResponse({ ok: true, queue, exportedAt: Date.now() }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_GET_ARCHIVE') {
    getArchive()
      .then((archive) => sendResponse({ ok: true, archive }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_EXPORT_ARCHIVE') {
    getArchive()
      .then((archive) => sendResponse({ ok: true, archive, exportedAt: Date.now() }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_ARCHIVE_REMOVE') {
    removeArchiveItems(message.ids || [])
      .then((archive) => sendResponse({ ok: true, archive }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_ARCHIVE_RESTORE') {
    restoreArchiveItems(message.ids || [])
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_ARCHIVE_RESTORE_REJECTED') {
    restoreRejectedArchiveToQueue()
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_CLEAR_ARCHIVE') {
    clearArchive()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_CLEAR_QUEUE') {
    setQueue([])
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_REMOVE_QUEUE_ITEM') {
    removeQueueItem(message.index)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_UPDATE_QUEUE_ITEM') {
    updateQueueItem(message.index, message.patch, message.lookupKey)
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_READD_QUEUE_ITEM') {
    readdQueueItem(message.index)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_UPSERT_CARD') {
    upsertCard(message.card, message.meta || {})
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_UPDATE_GRADED_CARD') {
    updateGradedCard(message.card, message.meta || {})
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_UPDATE_MATCH_PAIR_PROGRESS') {
    updateMatchPairProgress(message.card, message.meta || {})
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_ADD_TO_QUEUE') {
    enqueueCards([message.card], message.meta || {}, { upsert: true })
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'LL_SAVE_SETTINGS') {
    chrome.storage.local.set({ [STORAGE_SETTINGS]: message.settings || {} }, () => sendResponse({ ok: true }));
    return true;
  }

  if (message?.type === 'LL_GET_SETTINGS') {
    getSettings().then((settings) => sendResponse({ ok: true, settings, sources: LL_CARD_SOURCES }));
    return true;
  }

  if (message?.type === 'LL_GET_SOURCES') {
    sendResponse({ ok: true, sources: LL_CARD_SOURCES, questionLabels: QUESTION_TYPE_LABELS });
    return true;
  }

  if (message?.type === 'LL_QUEUE_CARD') {
    enqueueCards(message.cards || [], message.meta || {}, {
      upsert: message.upsert === true,
      manualSave: message.manualSave === true,
    })
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((err) => sendResponse({ ok: false, error: String(err), added: 0 }));
    return true;
  }

  if (message?.type === 'LL_RUNTIME_PING') {
    sendResponse({ ok: true, build: LL_DUOLINGO_CAPTURE_BUILD });
    return true;
  }
});

async function getSettings() {
  const data = await chrome.storage.local.get(STORAGE_SETTINGS);
  await migrateLegacyQueue();
  return { appUrl: DEFAULT_APP_URL, ...(data[STORAGE_SETTINGS] || {}) };
}

async function migrateLegacyQueue() {
  const data = await chrome.storage.local.get([STORAGE_QUEUE, LEGACY_QUEUE]);
  let current = Array.isArray(data[STORAGE_QUEUE]) ? data[STORAGE_QUEUE] : [];
  const legacy = data[LEGACY_QUEUE];
  if (Array.isArray(legacy) && legacy.length && !current.length) {
    await chrome.storage.local.remove(LEGACY_QUEUE);
    current = legacy;
  }
  const repairedWordBank = repairWordBankQueueItems(current);
  const repairedMatch = repairMatchPairsQueueItems(repairedWordBank.queue);
  const repairedDuolingo = repairDuolingoDeckNames(repairedMatch.queue);
  if (repairedWordBank.changed || repairedMatch.changed || repairedDuolingo.changed) {
    const safe = sortQueueNewestFirst(repairedDuolingo.queue);
    await chrome.storage.local.set({
      [STORAGE_QUEUE]: safe,
      [STORAGE_QUEUE_META]: { count: safe.length, updatedAt: Date.now() },
    });
    updateBadge(safe.length);
  }
}

function dedupeDoubledWordBank(bank) {
  if (!Array.isArray(bank) || bank.length < 4) return bank;
  const half = bank.length / 2;
  if (!Number.isInteger(half)) return bank;
  const first = bank.slice(0, half);
  const second = bank.slice(half);
  if (first.every((w, i) => w === second[i])) return first;
  return bank;
}

function matchPairOnDeck(pair, deck) {
  const f = normalizeMatchToken(pair.front);
  const b = normalizeMatchToken(pair.back);
  return deck.some(
    (d) => normalizeMatchToken(d.front) === f && normalizeMatchToken(d.back) === b,
  );
}

function filterMatchPairsToDeck(pairs, deck) {
  if (LL_MATCH_PAIRS_HELPERS?.filterPairsToDeckTokens) {
    return LL_MATCH_PAIRS_HELPERS.filterPairsToDeckTokens(pairs, deck);
  }
  if (!deck?.length) return pairs || [];
  return pairs || [];
}

function filterMatchPairsToWordPool(pairs, deck) {
  if (!deck?.length) return pairs || [];
  if (LL_MATCH_PAIRS_HELPERS?.filterPairsToWordPool) {
    const nativeTexts = new Set();
    const targetTexts = new Set();
    for (const d of deck) {
      const f = normalizeMatchToken(d.front);
      const b = normalizeMatchToken(d.back);
      if (f) nativeTexts.add(f);
      if (b) targetTexts.add(b);
    }
    return LL_MATCH_PAIRS_HELPERS.filterPairsToWordPool(pairs, { nativeTexts, targetTexts });
  }
  return filterMatchPairsToDeck(pairs, deck);
}

function filterMatchPairsForSync(pairs, deck) {
  if (!deck?.length) return pairs || [];
  const pooled = filterMatchPairsToWordPool(pairs, deck);
  if (pooled.length) return pooled;
  return pairs || [];
}

function mergeMatchPairProgressLists(existingPairs, incomingPairs, deck) {
  if (LL_MATCH_PAIRS_HELPERS?.mergeMatchPairProgressLists) {
    return LL_MATCH_PAIRS_HELPERS.mergeMatchPairProgressLists(existingPairs, incomingPairs, deck);
  }
  const incoming = incomingPairs || [];
  const existing = existingPairs || [];
  return incoming.length >= existing.length ? incoming : existing;
}

function matchPairsLookupKey(item) {
  if (LL_MATCH_PAIRS_HELPERS?.matchPairsLookupKey) {
    return LL_MATCH_PAIRS_HELPERS.matchPairsLookupKey(item);
  }
  return '';
}

function findQueueIndexByLookupKey(queue, lookupKey) {
  if (!lookupKey) return -1;
  return queue.findIndex((q) => matchPairsLookupKey(q) === lookupKey);
}

function progressPairsSemanticEqual(a, b) {
  const norm = (pairs) =>
    (pairs || []).map((p, i) => ({
      number: i + 1,
      front: normalizeMatchToken(p.front),
      back: normalizeMatchToken(p.back),
    }));
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

function repairMatchPairsQueueItems(queue) {
  let anyChanged = false;
  const next = queue.map((item) => {
    if (item.questionType !== 'match_pairs') return item;
    let itemChanged = false;
    let matchPairs = Array.isArray(item.matchPairs) ? [...item.matchPairs] : item.matchPairs;
    let matchPairsDeck = dedupeMatchPairsDeck(
      Array.isArray(item.matchPairsDeck) ? [...item.matchPairsDeck] : item.matchPairsDeck || [],
    );
    let matchPairProgress = item.matchPairProgress;
    const expected = matchPairsExpectedCount(item);

    if (matchPairs?.length) {
      const fromConfirmed = dedupeMatchPairsDeck(matchPairs);
      if (fromConfirmed.length) matchPairsDeck = fromConfirmed;
    } else if (matchPairProgress?.pairs?.length) {
      const fromProgress = dedupeMatchPairsDeck(matchPairProgress.pairs);
      if (fromProgress.length) matchPairsDeck = fromProgress;
    }

    if (matchPairsDeck?.length >= 2) {
      // keep deduped exercise pool for the interactive UI
    } else if (matchPairs?.length >= 2) {
      matchPairsDeck = dedupeMatchPairsDeck(matchPairs);
      itemChanged = true;
    }

    if (matchPairsDeck?.length >= 2) {
      const deckLen = expected >= 2 ? expected : matchPairsDeck.length;
      if (item.matchPairsAnswersKnown === false) {
        if (!itemChanged) return item;
        anyChanged = true;
        return { ...item, matchPairs, matchPairsDeck, matchPairProgress };
      }
      const filteredPairs = filterMatchPairsForSync(matchPairs, matchPairsDeck).slice(0, deckLen);
      const filteredProgress = filterMatchPairsForSync(
        matchPairProgress?.pairs || [],
        matchPairsDeck,
      ).slice(0, deckLen);

      if (JSON.stringify(filteredPairs) !== JSON.stringify(matchPairs || [])) {
        matchPairs = filteredPairs;
        itemChanged = true;
      }

      const oldProgress = matchPairProgress?.pairs || [];
      if (!progressPairsSemanticEqual(filteredProgress, oldProgress)) {
        matchPairProgress = filteredProgress.length
          ? {
              revision: item.matchPairProgress?.revision,
              pairs: filteredProgress.map((p, i) => ({
                number: i + 1,
                front: p.front,
                back: p.back,
                pairIndex: p.pairIndex ?? i,
                leftKey: oldProgress[i]?.leftKey,
                rightKey: oldProgress[i]?.rightKey,
              })),
            }
          : undefined;
        itemChanged = true;
      }

      const pairedCount = Math.max(filteredProgress.length, filteredPairs.length);
      const pendingCorrectAnswer = pairedCount < deckLen;
      if (item.pendingCorrectAnswer !== pendingCorrectAnswer) {
        itemChanged = true;
      }

      if (!itemChanged) return item;
      anyChanged = true;
      return {
        ...item,
        matchPairs: filteredPairs,
        matchPairsDeck,
        matchPairsExpected: expected >= 2 ? expected : deckLen,
        matchPairProgress,
        pendingCorrectAnswer,
        back: filteredPairs.length
          ? filteredPairs.map((p) => `${p.front} → ${p.back}`).join(', ')
          : pairedCount > 0
            ? filteredProgress.map((p) => `${p.front} → ${p.back}`).join(', ')
            : item.back || '?',
      };
    }

    if (!itemChanged) return item;
    anyChanged = true;
    return { ...item, matchPairs, matchPairsDeck };
  });
  return { queue: next, changed: anyChanged };
}

function repairWordBankQueueItems(queue) {
  let anyChanged = false;
  const next = queue.map((item) => {
    if (item.questionType !== 'word_bank') return item;
    let itemChanged = false;
    let front = String(item.front || '').trim();
    let back = String(item.back || '').trim();
    let wordBank = Array.isArray(item.wordBank) ? [...item.wordBank] : item.wordBank;

    if (back === '?' && front && !/[?.!]$/.test(front)) {
      front = `${front}?`;
      back = '';
      itemChanged = true;
    } else if (back === '?' && item.pendingCorrectAnswer) {
      back = '';
      itemChanged = true;
    }

    if (wordBank?.length) {
      const deduped = dedupeDoubledWordBank(wordBank);
      if (deduped.length !== wordBank.length) {
        wordBank = deduped;
        itemChanged = true;
      }
    }

    if (!itemChanged) return item;
    anyChanged = true;
    return { ...item, front, back, wordBank };
  });
  return { queue: next, changed: anyChanged };
}

function repairDuolingoDeckNames(queue) {
  const courseLang = inferDuolingoCourseLanguage(queue);
  if (!courseLang) return { queue, changed: false };

  const deckName = deckNameForSource('duolingo', courseLang);
  let changed = false;
  const next = queue.map((item) => {
    if (item.source !== 'duolingo') return item;

    const lang = normalizeLangCode(item.language?.to);
    const studyLang = normalizeLangCode(item.study?.language);
    const needsDeck = item.deckName !== deckName;
    const needsLang = lang !== courseLang;
    const needsStudy = studyLang !== courseLang;

    if (!needsDeck && !needsLang && !needsStudy) return item;

    changed = true;
    return {
      ...item,
      deckName,
      language: {
        from: normalizeLangCode(item.language?.from) || 'en',
        to: courseLang,
      },
      study: {
        ...(item.study || {}),
        language: courseLang,
      },
    };
  });

  return { queue: next, changed };
}

function sortQueueNewestFirst(queue) {
  return [...queue].sort((a, b) => (b.capturedAt || 0) - (a.capturedAt || 0));
}

function moveQueueItemToFront(queue, index, patch) {
  const updated = { ...queue[index], ...patch, capturedAt: Date.now() };
  queue.splice(index, 1);
  queue.unshift(updated);
  return updated;
}

function moveQueueItemToFrontOnly(queue, index) {
  const updated = { ...queue[index], capturedAt: Date.now() };
  queue.splice(index, 1);
  queue.unshift(updated);
  return updated;
}

async function getSyncedKeys() {
  const data = await chrome.storage.local.get(STORAGE_SYNCED_KEYS);
  const arr = data[STORAGE_SYNCED_KEYS];
  return new Set(Array.isArray(arr) ? arr : []);
}

async function getSyncedRecords() {
  const data = await chrome.storage.local.get(STORAGE_SYNCED_RECORDS);
  const raw = data[STORAGE_SYNCED_RECORDS];
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

async function getSyncedRecord(key) {
  if (!key) return null;
  const records = await getSyncedRecords();
  return records[key] || null;
}

function isKnownAnswerBack(back) {
  const t = String(back || '').trim();
  return Boolean(t && t !== '?');
}

function syncedCardSnapshot(card) {
  if (!card) return null;
  return {
    front: card.front,
    back: card.back,
    questionType: card.questionType,
    pendingCorrectAnswer: card.pendingCorrectAnswer,
    mcqOptions: card.mcqOptions,
    correctOptionIndex: card.correctOptionIndex,
    matchPairs: card.matchPairs,
    matchPairsDeck: card.matchPairsDeck,
    matchPairProgress: card.matchPairProgress,
    wordBank: card.wordBank,
    notes: card.notes,
  };
}

function mergeCardWithSyncedSnapshot(card, snapshot) {
  if (!snapshot || !card) return card;
  const merged = { ...card };

  if (isKnownAnswerBack(snapshot.back)) {
    merged.back = snapshot.back;
  }
  if (snapshot.pendingCorrectAnswer === false) {
    merged.pendingCorrectAnswer = false;
  }
  if (snapshot.mcqOptions?.length >= 2) {
    merged.mcqOptions = snapshot.mcqOptions;
    if (snapshot.correctOptionIndex != null) {
      merged.correctOptionIndex = snapshot.correctOptionIndex;
      merged.pendingCorrectAnswer = false;
      if (!isKnownAnswerBack(merged.back)) {
        const opt = snapshot.mcqOptions[snapshot.correctOptionIndex];
        const label =
          opt?.kind === 'text' ? opt.text?.trim() : opt?.kind === 'image' ? opt.label?.trim() : '';
        if (label) merged.back = label;
      }
    }
  }
  if (snapshot.matchPairsDeck?.length >= 2) {
    merged.matchPairsDeck = snapshot.matchPairsDeck;
  }
  if (snapshot.matchPairs?.length >= 1) {
    merged.matchPairs = snapshot.matchPairs;
    const total = snapshot.matchPairsDeck?.length || merged.matchPairsDeck?.length || 0;
    if (
      snapshot.pendingCorrectAnswer === false ||
      (total >= 2 && snapshot.matchPairs.length >= total)
    ) {
      merged.pendingCorrectAnswer = false;
    }
    if (!isKnownAnswerBack(merged.back)) {
      merged.back = snapshot.matchPairs.map((p) => `${p.front} → ${p.back}`).join(', ');
    }
  }
  if (snapshot.matchPairProgress?.pairs?.length) {
    merged.matchPairProgress = snapshot.matchPairProgress;
  }
  if (snapshot.wordBank?.length >= 2) {
    merged.wordBank = snapshot.wordBank;
    if (isKnownAnswerBack(snapshot.back)) {
      merged.back = snapshot.back;
      merged.pendingCorrectAnswer = false;
    }
  }
  if (snapshot.notes && !merged.notes) merged.notes = snapshot.notes;

  if (merged.questionType === 'word_bank' && isKnownAnswerBack(merged.back)) {
    merged.pendingCorrectAnswer = false;
  }

  return merged;
}

async function findArchivedCardByKey(key) {
  if (!key) return null;
  const archive = await getArchive();
  for (let i = archive.length - 1; i >= 0; i--) {
    const entry = archive[i];
    if (entry.syncOutcome !== 'added' && entry.syncOutcome !== 'updated') continue;
    const archived = entry?.card;
    if (archived && cardKey(archived) === key) return archived;
  }
  return null;
}

function inferQuestionTypeFromSyncKey(key) {
  const m = String(key || '').match(/::(mcq_text|mcq_image|word_bank|match_pairs|flashcard)::/);
  return m ? m[1] : '';
}

function cardsMatchForSyncLookup(a, b) {
  if (!a || !b) return false;
  const qtA = a.questionType || 'flashcard';
  const qtB = b.questionType || 'flashcard';
  if (qtA !== qtB) return false;
  if (qtA === 'word_bank') {
    return wordBankSameExercise(a, b);
  }
  if (qtA === 'match_pairs') {
    return matchPairsSameExercise(a, b);
  }
  return String(a.front || '').trim().toLowerCase() === String(b.front || '').trim().toLowerCase();
}

function findSyncedRecordForCard(card, records) {
  const allRecords = records || null;
  const exactKey = cardKey(card);
  const recordMap = allRecords || null;

  const lookup = async () => {
    const recs = recordMap || (await getSyncedRecords());
    if (recs[exactKey]) return { key: exactKey, record: recs[exactKey] };

    const qt = card.questionType || 'flashcard';
    const front = String(card.front || '').toLowerCase().trim();
    const wbFront = normalizeWordBankFront(card.front);
    const wbKey = qt === 'word_bank' ? wordBankKey(card) : '';

    for (const [k, record] of Object.entries(recs)) {
      const snap = record?.card;
      if (snap && cardsMatchForSyncLookup(card, snap)) {
        return { key: k, record };
      }

      const keyQt = inferQuestionTypeFromSyncKey(k) || snap?.questionType;
      if (keyQt && keyQt !== qt) continue;

      if (qt === 'match_pairs') {
        const exKey = card.matchPairsExerciseKey;
        if (exKey && (k.includes(exKey) || snap?.matchPairsExerciseKey === exKey)) {
          return { key: k, record };
        }
        continue;
      }

      // Back-compat: older synced keys only included normalized prompt.
      if (
        qt === 'word_bank' &&
        wbFront &&
        (k.includes(`::word_bank::${wbFront}::${wbKey || ''}`) || k.includes(`::word_bank::${wbFront}`))
      ) {
        return { key: k, record };
      }
      if (front && k.includes(`::${qt}::${front}::`)) {
        return { key: k, record };
      }
      if (front && k.endsWith(`::${qt}::${front}`)) {
        return { key: k, record };
      }
    }

    return { key: exactKey, record: recs[exactKey] || null };
  };

  if (recordMap) {
    const recs = recordMap;
    if (recs[exactKey]) return { key: exactKey, record: recs[exactKey] };
    const qt = card.questionType || 'flashcard';
    const front = String(card.front || '').toLowerCase().trim();
    const wbFront = normalizeWordBankFront(card.front);
    const wbKey = qt === 'word_bank' ? wordBankKey(card) : '';
    for (const [k, record] of Object.entries(recs)) {
      const snap = record?.card;
      if (snap && cardsMatchForSyncLookup(card, snap)) return { key: k, record };
      const keyQt = inferQuestionTypeFromSyncKey(k) || snap?.questionType;
      if (keyQt && keyQt !== qt) continue;
      if (qt === 'match_pairs') {
        const exKey = card.matchPairsExerciseKey;
        if (exKey && (k.includes(exKey) || snap?.matchPairsExerciseKey === exKey)) {
          return { key: k, record };
        }
        continue;
      }
      if (
        qt === 'word_bank' &&
        wbFront &&
        (k.includes(`::word_bank::${wbFront}::${wbKey || ''}`) || k.includes(`::word_bank::${wbFront}`))
      ) {
        return { key: k, record };
      }
      if (front && k.includes(`::${qt}::${front}::`)) return { key: k, record };
      if (front && k.endsWith(`::${qt}::${front}`)) return { key: k, record };
    }
    return { key: exactKey, record: recs[exactKey] || null };
  }

  return lookup();
}

async function findArchivedCardForCard(card) {
  const fromKey = await findArchivedCardByKey(cardKey(card));
  if (fromKey) return fromKey;

  const archive = await getArchive();
  for (let i = archive.length - 1; i >= 0; i--) {
    const entry = archive[i];
    if (entry.syncOutcome !== 'added' && entry.syncOutcome !== 'updated') continue;
    const archived = entry?.card;
    if (archived && cardsMatchForSyncLookup(card, archived)) return archived;
  }
  return null;
}

async function cardIsSyncedToApp(card, syncedKeys) {
  const keys = syncedKeys || (await getSyncedKeys());
  const exact = cardKey(card);
  if (keys.has(exact)) return true;
  const { record } = await findSyncedRecordForCard(card);
  return Boolean(record);
}

async function resolveSyncedCardAnswers(card, record) {
  const resolved = record ? { record } : await findSyncedRecordForCard(card);
  let snapshot = resolved.record?.card || null;
  if (!snapshot) {
    const archived = await findArchivedCardForCard(card);
    if (archived) snapshot = syncedCardSnapshot(archived);
  }
  const merged = snapshot ? mergeCardWithSyncedSnapshot(card, snapshot) : { ...card };
  if (snapshot && isKnownAnswerBack(merged.back)) {
    merged.pendingCorrectAnswer = false;
  }
  return merged;
}

function pickKnownAnswerFields(...sources) {
  let out = {};
  for (const src of sources) {
    if (!src) continue;
    if (isKnownAnswerBack(src.back)) {
      out.back = src.back;
      out.pendingCorrectAnswer = false;
    }
    if (src.mcqOptions?.length >= 2) {
      out.mcqOptions = src.mcqOptions;
      out.correctOptionIndex = src.correctOptionIndex;
      if (src.correctOptionIndex != null) out.pendingCorrectAnswer = false;
    }
    if (src.matchPairsDeck?.length >= 2) out.matchPairsDeck = src.matchPairsDeck;
    if (src.matchPairs?.length >= 1) out.matchPairs = src.matchPairs;
    if (src.matchPairProgress?.pairs?.length) out.matchPairProgress = src.matchPairProgress;
    if (src.wordBank?.length >= 2) out.wordBank = src.wordBank;
    if (src.pendingCorrectAnswer === false) out.pendingCorrectAnswer = false;
  }
  return out;
}

function isCardSyncedToApp(card, syncedKeys) {
  return Boolean(card?.inApp) || syncedKeys.has(cardKey(card));
}

async function cardForSyncedRecord(queueCard) {
  const prepared = await prepareCardForSync(queueCard);
  const gradedBack = String(queueCard.back || '').trim();
  if (isKnownAnswerBack(gradedBack)) {
    prepared.back = gradedBack;
    prepared.pendingCorrectAnswer = false;
  } else if (isKnownAnswerBack(prepared.back)) {
    prepared.pendingCorrectAnswer = false;
  }
  return { ...queueCard, ...prepared };
}

async function rememberSyncedCards(cards, deckName) {
  if (!cards.length) return;
  const set = await getSyncedKeys();
  const records = await getSyncedRecords();
  const now = Date.now();
  for (const card of cards) {
    const stored = await cardForSyncedRecord(card);
    const key = cardKey(stored);
    set.add(key);
    records[key] = {
      deckName: deckName || stored.syncedDeckName || stored.deckName || '',
      syncedAt: records[key]?.syncedAt || now,
      card: syncedCardSnapshot(stored),
    };
  }
  const arr = [...set];
  const trimmed = arr.length > MAX_SYNCED_KEYS ? arr.slice(arr.length - MAX_SYNCED_KEYS) : arr;
  const recordKeys = new Set(trimmed);
  const trimmedRecords = {};
  for (const k of recordKeys) {
    if (records[k]) trimmedRecords[k] = records[k];
  }
  await chrome.storage.local.set({
    [STORAGE_SYNCED_KEYS]: trimmed,
    [STORAGE_SYNCED_RECORDS]: trimmedRecords,
  });
}

async function forgetSyncedKey(key) {
  if (!key) return;
  const set = await getSyncedKeys();
  if (!set.has(key)) return;
  set.delete(key);
  const arr = [...set];
  const trimmed = arr.length > MAX_SYNCED_KEYS ? arr.slice(arr.length - MAX_SYNCED_KEYS) : arr;
  const records = await getSyncedRecords();
  delete records[key];
  await chrome.storage.local.set({
    [STORAGE_SYNCED_KEYS]: trimmed,
    [STORAGE_SYNCED_RECORDS]: records,
  });
}

function annotateInAppReference(card, record) {
  return {
    ...card,
    inApp: true,
    previouslySynced: true,
    syncedDeckName: record?.deckName || card.syncedDeckName || card.deckName || '',
    syncedAt: record?.syncedAt || card.syncedAt,
    lastSeenAt: Date.now(),
  };
}

async function queuePreviouslySeenCard(queue, normalized, matchKey) {
  const { record } = await findSyncedRecordForCard(normalized);
  let merged = await resolveSyncedCardAnswers(normalized, record);

  let existingIndex = -1;
  if (normalized.questionType === 'match_pairs') {
    existingIndex = findMatchPairsQueueIndex(queue, normalized);
  } else if (normalized.questionType === 'word_bank') {
    existingIndex = findWordBankQueueIndex(queue, normalized);
  } else if (normalized.questionType === 'mcq_text' || normalized.questionType === 'mcq_image') {
    existingIndex = findMcqQueueIndex(queue, normalized);
  }
  if (existingIndex < 0) {
    existingIndex = queue.findIndex((q) => queueMatchKey(q) === matchKey);
  }

  const existing = existingIndex >= 0 ? queue[existingIndex] : null;
  const answers = pickKnownAnswerFields(normalized, existing, merged, record?.card);
  merged = { ...merged, ...answers };
  if (isKnownAnswerBack(merged.back)) merged.pendingCorrectAnswer = false;

  if (!isQueueCardComplete(merged)) {
    if (existingIndex >= 0) {
      queue.splice(existingIndex, 1);
      return { moved: false, removed: true, skipped: true };
    }
    return { moved: false, skipped: true };
  }

  const ref = annotateInAppReference(merged, record);

  if (existingIndex >= 0) {
    moveQueueItemToFront(queue, existingIndex, ref);
    return { moved: true, skipped: false };
  }

  queue.unshift(ref);
  return { moved: false, skipped: false };
}

function annotateQueueWithInAppFlags(queue, syncedKeys, records) {
  let changed = false;
  const next = [];
  for (const item of queue) {
    const key = cardKey(item);
    const { record } = findSyncedRecordForCard(item, records);
    const isSyncedReference = item.inApp || item.previouslySynced;

    if (!isSyncedReference) {
      next.push(item);
      continue;
    }

    if (!record && !syncedKeys.has(key)) {
      changed = true;
      continue;
    }

    const withAnswers = record?.card ? mergeCardWithSyncedSnapshot(item, record.card) : item;
    if (isKnownAnswerBack(withAnswers.back)) withAnswers.pendingCorrectAnswer = false;
    const annotated = annotateInAppReference(withAnswers, record);

    if (!isQueueCardComplete(annotated)) {
      changed = true;
      next.push({
        ...item,
        inApp: false,
        previouslySynced: false,
        syncedDeckName: undefined,
      });
      continue;
    }

    if (JSON.stringify(item) === JSON.stringify(annotated)) {
      next.push(item);
      continue;
    }

    changed = true;
    next.push(annotated);
  }
  return { queue: next, changed };
}

function normalizeWordBankFront(front) {
  return String(front || '')
    .toLowerCase()
    .replace(/[\u02bb\u2018\u2019`´]/g, "'")
    .replace(/[^\p{L}\p{N}\s']/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function wordBankFrontsMatch(a, b) {
  const na = normalizeWordBankFront(a);
  const nb = normalizeWordBankFront(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const stripEnd = (s) => s.replace(/[?.!]+$/g, '').trim();
  return stripEnd(na) === stripEnd(nb);
}

function wordBankDecksCompatible(a, b) {
  const deckA = (a.deckName || '').trim().toLowerCase();
  const deckB = (b.deckName || '').trim().toLowerCase();
  return !deckA || !deckB || deckA === deckB;
}

function wordBankTokenSet(card) {
  const tokens = new Set();
  for (const w of card.wordBank || []) {
    const t = normalizeMatchToken(w);
    if (t) tokens.add(t);
  }
  return tokens;
}

function wordBankSameExercise(a, b) {
  if (!a || !b) return false;
  if (a.questionType !== 'word_bank' || b.questionType !== 'word_bank') return false;
  if ((a.source || 'duolingo') !== (b.source || 'duolingo')) return false;
  if (!wordBankDecksCompatible(a, b)) return false;
  if (!wordBankFrontsMatch(a.front, b.front)) return false;

  const setA = wordBankTokenSet(a);
  const setB = wordBankTokenSet(b);
  if (setA.size >= 2 && setB.size >= 2) {
    if (setA.size === setB.size) {
      for (const t of setA) if (!setB.has(t)) return false;
      return true;
    }
    const [smaller, larger] = setA.size < setB.size ? [setA, setB] : [setB, setA];
    return smaller.size >= 2 && matchPairsTokenSubset(smaller, larger);
  }
  return true;
}

function findWordBankQueueIndex(queue, normalized) {
  const key = queueMatchKey(normalized);
  let idx = queue.findIndex((q) => queueMatchKey(q) === key);
  if (idx >= 0) return idx;
  return queue.findIndex((q) => wordBankSameExercise(q, normalized));
}

function matchPairsSignature(pairs) {
  return (pairs || [])
    .map(
      (p) =>
        `${String(p.front || '')
          .trim()
          .toLowerCase()}::${String(p.back || '')
          .trim()
          .toLowerCase()}`,
    )
    .sort()
    .join('|');
}

function isQueueCardComplete(card) {
  if (card.pendingCorrectAnswer) return false;
  const qt = card.questionType || 'flashcard';
  if (qt === 'mcq_text' || qt === 'mcq_image') {
    return (
      card.mcqOptions?.length >= 2 &&
      card.correctOptionIndex != null &&
      Boolean(String(card.back || '').trim())
    );
  }
  if (qt === 'match_pairs') {
    const total = card.matchPairsDeck?.length || card.matchPairs?.length || 0;
    const matched = card.matchPairs?.length || 0;
    if (total >= 2) return matched >= total && !card.pendingCorrectAnswer;
    return matched >= 2 && !card.pendingCorrectAnswer;
  }
  if (qt === 'word_bank') {
    return (
      card.wordBank?.length >= 2 &&
      Boolean(String(card.back || '').trim()) &&
      !card.pendingCorrectAnswer
    );
  }
  if (qt === 'fill_in') {
    const back = String(card.back || '').trim();
    return Boolean(back && back !== '?' && !/\[___\]|___/.test(back) && !card.pendingCorrectAnswer);
  }
  if (qt === 'free_write') {
    const back = String(card.back || '').trim();
    return Boolean(back && back !== '?' && !card.pendingCorrectAnswer);
  }
  return Boolean(String(card.front || '').trim() && String(card.back || '').trim());
}

async function backfillSyncedRecordSnapshots() {
  const records = await getSyncedRecords();
  const keys = await getSyncedKeys();
  let changed = false;
  for (const key of keys) {
    const existing = records[key];
    const snap = existing?.card;
    if (snap && isQueueCardComplete(snap)) continue;

    let archived = await findArchivedCardByKey(key);
    if (!archived) {
      const parts = String(key).split('::');
      const qt = parts[2] || '';
      const front = parts[3] || '';
      if (qt && front) {
        archived = await findArchivedCardForCard({
          source: parts[0] || 'duolingo',
          questionType: qt,
          front,
        });
      }
    }
    if (!archived) continue;

    const stored = await cardForSyncedRecord(archived);
    if (!isQueueCardComplete(stored)) continue;

    records[key] = {
      ...(existing || {}),
      deckName: existing?.deckName || archived.deckName || archived.syncedDeckName || '',
      syncedAt: existing?.syncedAt || Date.now(),
      card: syncedCardSnapshot(stored),
    };
    changed = true;
  }
  if (changed) {
    await chrome.storage.local.set({ [STORAGE_SYNCED_RECORDS]: records });
  }
}

async function getQueue() {
  return withQueueLock(async () => {
    let queue = await readRawQueueFromStorage();
    const { queue: repaired, changed } = await repairQueueInPlace(queue);
    if (changed) await writeQueueToStorage(repaired);
    return repaired;
  });
}

async function peekQueue() {
  return withQueueLock(async () => {
    let queue = await readRawQueueFromStorage();
    const { queue: repaired, changed } = await repairQueueInPlace(queue);
    if (changed) await writeQueueToStorage(repaired);
    return repaired;
  });
}

async function getQueueMeta() {
  const data = await chrome.storage.local.get(STORAGE_QUEUE_META);
  return data[STORAGE_QUEUE_META] || null;
}

async function setQueue(queue) {
  return withQueueLock(() => writeQueueToStorage(queue));
}

function updateBadge(count) {
  try {
    chrome.action.setBadgeText({ text: count ? String(count) : '' });
  } catch {
    // ignore
  }
}

function makeArchiveId() {
  return `arch_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

async function getArchive() {
  const data = await chrome.storage.local.get(STORAGE_ARCHIVE);
  return Array.isArray(data[STORAGE_ARCHIVE]) ? data[STORAGE_ARCHIVE] : [];
}

async function saveArchive(archive) {
  const safe = Array.isArray(archive) ? archive : [];
  const trimmed = safe.length > MAX_ARCHIVE ? safe.slice(0, MAX_ARCHIVE) : safe;
  await chrome.storage.local.set({ [STORAGE_ARCHIVE]: trimmed });
  return trimmed;
}

async function appendToArchive(entries) {
  if (!entries?.length) return await getArchive();
  const current = await getArchive();
  const next = [...entries, ...current];
  return saveArchive(next);
}

async function removeArchiveItems(ids) {
  const idSet = new Set((ids || []).map(String));
  if (!idSet.size) return await getArchive();
  const next = (await getArchive()).filter((e) => !idSet.has(String(e.id)));
  return saveArchive(next);
}

async function clearArchive() {
  await chrome.storage.local.set({ [STORAGE_ARCHIVE]: [] });
}

async function restoreArchiveItems(ids) {
  const idSet = new Set((ids || []).map(String));
  if (!idSet.size) {
    return { restored: 0, archive: await getArchive(), queueLength: (await getQueue()).length };
  }

  const archive = await getArchive();
  const toRestore = archive.filter((e) => idSet.has(String(e.id)));
  if (!toRestore.length) {
    return { restored: 0, archive, queueLength: (await getQueue()).length };
  }

  let queue = await getQueue();
  const existingKeys = new Set(queue.map((c) => cardKey(c)));
  let restored = 0;
  for (const entry of [...toRestore].reverse()) {
    const card = entry?.card;
    if (!card?.front) continue;
    const key = cardKey(card);
    if (existingKeys.has(key)) continue;
    queue.unshift({ ...card, capturedAt: Date.now() });
    existingKeys.add(key);
    restored += 1;
  }
  await setQueue(queue);
  const nextArchive = await removeArchiveItems([...idSet]);
  return { restored, archive: nextArchive, queueLength: queue.length };
}

async function restoreRejectedArchiveToQueue() {
  const archive = await getArchive();
  const rejectedIds = archive.filter((e) => e.syncOutcome === 'rejected').map((e) => e.id);
  return restoreArchiveItems(rejectedIds);
}

function makeArchiveEntry(card, syncOutcome, syncDeckName) {
  return {
    id: makeArchiveId(),
    card: { ...card },
    archivedAt: Date.now(),
    syncAt: Date.now(),
    syncOutcome: syncOutcome || 'rejected',
    syncDeckName: syncDeckName || card.deckName || '',
  };
}

async function enqueueCards(cards, meta, options = {}) {
  if (!cards.length) return { added: 0, skipped: 0, rejected: 0, alreadySynced: 0, previouslySeen: 0, moved: 0 };
  return withQueueLock(async () => {
  let queue = await readRawQueueFromStorage();
  const repaired = await repairQueueInPlace(queue);
  queue = repaired.queue;
  const syncedKeys = await getSyncedKeys();
  const batchMatchKeys = new Set();
  let added = 0;
  let skipped = 0;
  let rejected = 0;
  let alreadySynced = 0;
  let previouslySeen = 0;
  let moved = 0;
  let dirty = false;

  let rejectReason = '';
  let deckName = '';
  for (const raw of cards) {
    let normalized;
    try {
      normalized = await normalizeCard(raw, meta);
    } catch (err) {
      rejected += 1;
      rejectReason = String(err?.message || err || 'normalize failed');
      continue;
    }
    if (!normalized) {
      rejected += 1;
      if (!rejectReason) rejectReason = 'invalid card (missing front/back or options)';
      continue;
    }
    const key = cardKey(normalized);
    const matchKey = queueMatchKey(normalized);
    const synced = await cardIsSyncedToApp(normalized, syncedKeys);
    const { record: syncedRecord } = synced ? await findSyncedRecordForCard(normalized) : { record: null };

    if (synced && !options.manualSave) {
      const seen = await queuePreviouslySeenCard(queue, normalized, matchKey);
      if (!seen.skipped) {
        previouslySeen += 1;
        if (seen.moved) moved += 1;
        dirty = true;
      }
      if (syncedRecord?.deckName) deckName = syncedRecord.deckName;
      continue;
    }

    if (options.manualSave && synced) {
      const merged = await resolveSyncedCardAnswers(normalized, syncedRecord);
      if (isQueueCardComplete(merged)) {
        const seen = await queuePreviouslySeenCard(queue, normalized, matchKey);
        if (!seen.skipped) {
          previouslySeen += 1;
          if (seen.moved) moved += 1;
          dirty = true;
        }
        if (syncedRecord?.deckName) deckName = syncedRecord.deckName;
        continue;
      }
    }

    let existingIndex = -1;
    if (normalized.questionType === 'match_pairs') {
      existingIndex = findMatchPairsQueueIndex(queue, normalized);
    } else if (normalized.questionType === 'word_bank') {
      existingIndex = findWordBankQueueIndex(queue, normalized);
    } else if (normalized.questionType === 'fill_in') {
      existingIndex = findFillInQueueIndex(queue, normalized);
    } else if (normalized.questionType === 'free_write') {
      existingIndex = findFreeWriteQueueIndex(queue, normalized);
    } else if (normalized.questionType === 'mcq_text' || normalized.questionType === 'mcq_image') {
      existingIndex = findMcqQueueIndex(queue, normalized);
    }
    if (existingIndex < 0) {
      existingIndex = queue.findIndex((q) => queueMatchKey(q) === matchKey);
    }

    if (existingIndex >= 0 && queue[existingIndex]?.questionType !== normalized.questionType) {
      existingIndex = -1;
    }

    if (existingIndex >= 0) {
      if (options.upsert) {
        const existing = queue[existingIndex];
        let patch = { ...normalized };
        if (normalized.questionType === 'match_pairs') {
          patch.matchPairsNativeWords = patch.matchPairsNativeWords || existing.matchPairsNativeWords;
          patch.matchPairsTargetWords = patch.matchPairsTargetWords || existing.matchPairsTargetWords;
          patch.matchPairsExerciseKey = patch.matchPairsExerciseKey || existing.matchPairsExerciseKey;
          if (!patch.matchPairsExpected && existing.matchPairsExpected) {
            patch.matchPairsExpected = existing.matchPairsExpected;
          }
        }
        patch = mergeKnownAnswerOnUpsert(existing, patch, normalized.questionType);
        if (
          existing.wordBankProgress?.picked?.length &&
          !isKnownAnswerBack(normalized.back) &&
          normalized.pendingCorrectAnswer !== false
        ) {
          patch.wordBankProgress = existing.wordBankProgress;
        }
        if (normalized.questionType === 'fill_in') {
          const existingFront = String(existing.front || '').trim();
          const incomingFront = String(patch.front || '').trim();
          if (incomingFront.length > existingFront.length) patch.front = incomingFront;
          patch.fillInTemplate = patch.fillInTemplate || existing.fillInTemplate;
        }
        if (normalized.questionType === 'free_write') {
          const existingFront = String(existing.front || '').trim();
          const incomingFront = String(patch.front || '').trim();
          if (incomingFront.length > existingFront.length) patch.front = incomingFront;
          delete patch.wordBank;
          delete patch.wordBankProgress;
        }
        const enriched =
          typeof mergeRicherStudyMetadata === 'function'
            ? mergeRicherStudyMetadata(existing, patch)
            : patch;
        moveQueueItemToFront(queue, existingIndex, enriched);
        moved += 1;
        dirty = true;
      } else {
        skipped += 1;
      }
      continue;
    }

    if (batchMatchKeys.has(queueBatchDedupKey(normalized))) {
      skipped += 1;
      continue;
    }

    batchMatchKeys.add(queueBatchDedupKey(normalized));
    queue.unshift(normalized);
    added += 1;
    dirty = true;
  }

  if (dirty) await writeQueueToStorage(queue);

  return {
    added,
    skipped,
    rejected,
    alreadySynced,
    previouslySeen,
    rejectReason,
    queueLength: queue.length,
    moved,
    deckName,
  };
  });
}

async function readdQueueItem(index) {
  const queue = await getQueue();
  if (index < 0 || index >= queue.length) {
    return { ok: false, error: 'Invalid index' };
  }
  const item = queue[index];
  const key = cardKey(item);
  await forgetSyncedKey(key);
  const next = {
    ...item,
    inApp: false,
    previouslySynced: false,
    syncedDeckName: undefined,
    syncedAt: undefined,
    lastSeenAt: undefined,
    capturedAt: Date.now(),
  };
  queue[index] = next;
  await setQueue(queue);
  return { ok: true, index, deckName: item.syncedDeckName || item.deckName };
}

async function removeQueueItem(index) {
  const queue = await getQueue();
  if (index < 0 || index >= queue.length) return;
  queue.splice(index, 1);
  await setQueue(queue);
}

async function updateQueueItem(index, patch, lookupKey) {
  const queue = await getQueue();
  let resolvedIndex = index;
  if (lookupKey) {
    const byKey = findQueueIndexByLookupKey(queue, lookupKey);
    if (byKey >= 0) resolvedIndex = byKey;
  }
  if (resolvedIndex < 0 || resolvedIndex >= queue.length) {
    return { ok: false, error: 'Queue item not found' };
  }
  const existing = queue[resolvedIndex];
  const item = { ...existing, ...patch };
  if (item.mcqOptions?.length && item.correctOptionIndex != null) {
    const opt = item.mcqOptions[item.correctOptionIndex];
    const correctBack = mcqOptionBack(opt);
    if (correctBack) item.back = correctBack;
    item.pendingCorrectAnswer = false;
  }
  if (item.questionType === 'match_pairs') {
    const deck =
      patch.matchPairsDeck?.length >= 2
        ? patch.matchPairsDeck
        : item.matchPairsDeck?.length >= 2
          ? item.matchPairsDeck
          : item.matchPairs?.length >= 2
            ? item.matchPairs
            : [];

    if (patch.matchPairsDeck?.length >= 2) {
      item.matchPairsDeck = dedupeMatchPairsDeck(patch.matchPairsDeck);
    } else if (!item.matchPairsDeck?.length && item.matchPairs?.length >= 2) {
      item.matchPairsDeck = dedupeMatchPairsDeck(item.matchPairs);
    } else if (item.matchPairsDeck?.length) {
      item.matchPairsDeck = dedupeMatchPairsDeck(item.matchPairsDeck);
    }

    if (patch.matchPairsExpected >= 2) {
      item.matchPairsExpected = patch.matchPairsExpected;
    } else if (!item.matchPairsExpected && item.matchPairsDeck?.length >= 2) {
      item.matchPairsExpected = item.matchPairsDeck.length;
    }

    const deckLen = item.matchPairsExpected >= 2 ? item.matchPairsExpected : item.matchPairsDeck?.length || deck.length || 0;
    const isCompleteSave =
      patch.pendingCorrectAnswer === false &&
      (patch.matchPairs?.length >= deckLen ||
        patch.matchPairProgress?.pairs?.length >= deckLen);

    let progressPairs = existing.matchPairProgress?.pairs || [];
    const existingRevision = Number(existing.matchPairProgress?.revision) || 0;
    const incomingRevision = Number(patch.matchPairProgress?.revision) || 0;
    const deckForFilter = deckLen >= 2 ? item.matchPairsDeck : deck;
    const incomingProgress = patch.matchPairProgress?.pairs?.length
      ? filterMatchPairsForSync(patch.matchPairProgress.pairs, deckForFilter)
      : [];
    const acceptIncomingProgress =
      isCompleteSave ||
      !progressPairs.length ||
      incomingRevision > existingRevision ||
      incomingProgress.length > progressPairs.length ||
      (incomingRevision === 0 &&
        incomingProgress.length >= progressPairs.length &&
        !progressPairsSemanticEqual(incomingProgress, progressPairs));

    if (patch.matchPairProgress?.pairs?.length && acceptIncomingProgress) {
      progressPairs = incomingProgress;
      item.matchPairProgress = {
        revision: Math.max(incomingRevision, existingRevision),
        pairs: progressPairs,
      };
    } else if (progressPairs.length) {
      item.matchPairProgress = {
        revision: existingRevision,
        pairs: progressPairs,
      };
    }

    if (patch.matchPairs?.length >= 1) {
      item.matchPairs = filterMatchPairsForSync(
        patch.matchPairs,
        item.matchPairsDeck || patch.matchPairsDeck || deck,
      );
      if (item.matchPairs.length) {
        item.back = item.matchPairs.map((p) => `${p.front} → ${p.back}`).join(', ');
      }
    } else if (progressPairs.length) {
      item.back = progressPairs.map((p) => `${p.front} → ${p.back}`).join(', ');
    }

    const progressRevision = Math.max(incomingRevision, existingRevision);
    if (item.matchPairProgress?.pairs?.length) {
      item.matchPairProgress = {
        revision: progressRevision,
        pairs: item.matchPairProgress.pairs.map((p, i) => ({
          number: Number(p.number) || i + 1,
          front: String(p.front || '').trim(),
          back: String(p.back || '').trim(),
          pairIndex: p.pairIndex ?? i,
          leftKey: p.leftKey,
          rightKey: p.rightKey,
        })),
      };
      progressPairs = item.matchPairProgress.pairs;
    }

    if (deckLen >= 2) {
      const pairedCount = Math.max(item.matchPairs?.length || 0, progressPairs.length);
      if (isCompleteSave || pairedCount >= deckLen) {
        item.pendingCorrectAnswer = false;
        if (progressPairs.length >= deckLen) {
          item.matchPairs = progressPairs.map((p) => ({ front: p.front, back: p.back }));
          item.back = item.matchPairs.map((p) => `${p.front} → ${p.back}`).join(', ');
        }
      } else if (patch.pendingCorrectAnswer != null) {
        item.pendingCorrectAnswer = patch.pendingCorrectAnswer;
      }
    }
  }
  if (item.questionType === 'word_bank' || item.wordBank?.length >= 2) {
    if (patch.back && isKnownAnswerBack(patch.back)) {
      item.wordBankProgress = undefined;
    } else if (patch.wordBankProgress?.picked?.length) {
      item.wordBankProgress = patch.wordBankProgress;
    } else if (existing.wordBankProgress?.picked?.length && !isKnownAnswerBack(item.back)) {
      item.wordBankProgress = existing.wordBankProgress;
    }
  }
  queue[resolvedIndex] = item;
  await setQueue(queue);
  return { ok: true, index: resolvedIndex };
}

function mcqOptionBack(opt) {
  if (!opt) return '';
  if (opt.kind === 'text') return opt.text?.trim() || '';
  if (opt.kind === 'image') return opt.label?.trim() || '';
  return '';
}

async function upsertCard(card, meta) {
  const normalized = await normalizeCard(card, meta);
  if (!normalized) return { ok: false, error: 'Invalid card' };

  const key = cardKey(normalized);
  const syncedKeys = await getSyncedKeys();
  if (await cardIsSyncedToApp(normalized, syncedKeys)) {
    const queue = await getQueue();
    const matchKey = queueMatchKey(normalized);
    await queuePreviouslySeenCard(queue, normalized, matchKey);
    await setQueue(queue);
    const { record } = await findSyncedRecordForCard(normalized);
    return {
      ok: true,
      previouslySeen: true,
      alreadySynced: true,
      deckName: record?.deckName || normalized.deckName,
      queueLength: queue.length,
    };
  }

  const queue = await getQueue();
  const matchIndex = queue.findIndex((q) => queueMatchKey(q) === queueMatchKey(normalized));

  if (matchIndex >= 0) {
    moveQueueItemToFrontOnly(queue, matchIndex);
    await setQueue(queue);
    return { ok: true, updated: true, moved: true, index: 0 };
  }

  queue.unshift(normalized);
  await setQueue(queue);
  return { ok: true, updated: false, index: 0 };
}

async function updateMatchPairProgress(card, meta) {
  const expected =
    Number(card.matchPairsExpected) >= 2 ? Number(card.matchPairsExpected) : 0;

  let pairs = (card.matchPairs || [])
    .map((p) => ({ front: String(p.front || '').trim(), back: String(p.back || '').trim() }))
    .filter((p) => p.front && p.back);

  if (!pairs.length) {
    return { ok: false, error: 'No matched pairs yet' };
  }

  return withQueueLock(async () => {
  const deckLen = expected >= 2 ? expected : pairs.length;
  const isComplete =
    card.pendingCorrectAnswer === false || (expected >= 2 && pairs.length >= expected);

  const lookup = {
    ...card,
    source: card.source || meta.source || 'duolingo',
    questionType: 'match_pairs',
    front: String(card.front || 'Select matching pairs').trim(),
    matchPairs: pairs,
    matchPairsDeck: pairs,
    matchPairsExerciseKey: card.matchPairsExerciseKey || '',
    matchPairsExpected: deckLen,
    back: pairs.map((p) => `${p.front} → ${p.back}`).join(', '),
    pendingCorrectAnswer: !isComplete,
  };

  let progressPairs = (card.matchPairProgress?.pairs || pairs).map((p, i) => ({
    number: Number(p.number) || i + 1,
    front: String(p.front || '').trim(),
    back: String(p.back || '').trim(),
    pairIndex: p.pairIndex ?? i,
    leftKey: p.leftKey,
    rightKey: p.rightKey,
  }));

  let queue = await readRawQueueFromStorage();
  const repaired = await repairQueueInPlace(queue);
  queue = repaired.queue;
  let resolvedIndex = findMatchPairsQueueIndex(queue, lookup);
  if (resolvedIndex < 0) {
    resolvedIndex = queue.findIndex(
      (q) => q.questionType === 'match_pairs' && queueMatchKey(q) === queueMatchKey(lookup),
    );
  }

  let existing = resolvedIndex >= 0 ? queue[resolvedIndex] : null;
  if (existing?.questionType !== 'match_pairs') {
    resolvedIndex = -1;
    existing = null;
  }
  if (existing) {
    pairs = mergeMatchPairProgressLists(existing.matchPairs || [], pairs, null).slice(0, deckLen);
    progressPairs = mergeMatchPairProgressLists(
      existing.matchPairProgress?.pairs || [],
      progressPairs,
      null,
    ).slice(0, deckLen);
    lookup.matchPairs = pairs;
    lookup.matchPairsDeck = pairs;
    lookup.matchPairsExerciseKey = lookup.matchPairsExerciseKey || existing.matchPairsExerciseKey || '';
    lookup.matchPairsExpected = existing.matchPairsExpected >= 2 ? existing.matchPairsExpected : deckLen;
    lookup.matchPairsNativeWords = card.matchPairsNativeWords || existing.matchPairsNativeWords;
    lookup.matchPairsTargetWords = card.matchPairsTargetWords || existing.matchPairsTargetWords;
    lookup.back = pairs.map((p) => `${p.front} → ${p.back}`).join(', ');
    lookup.pendingCorrectAnswer =
      pairs.length >= lookup.matchPairsExpected ? false : lookup.pendingCorrectAnswer;
  }

  if (resolvedIndex < 0) {
    const normalized = await normalizeCard(
      {
        ...lookup,
        matchPairProgress: { pairs: progressPairs },
        pendingCorrectAnswer: lookup.pendingCorrectAnswer,
      },
      meta,
    );
    if (!normalized) return { ok: false, error: 'Invalid match pairs card' };
    queue.unshift(normalized);
    await writeQueueToStorage(queue);
    return {
      ok: true,
      updated: true,
      created: true,
      index: 0,
      paired: pairs.length,
      total: normalized.matchPairsExpected || pairs.length,
      complete: !normalized.pendingCorrectAnswer,
    };
  }

  const existingSig = matchPairsSignature(existing.matchPairs);
  const nextSig = matchPairsSignature(pairs);
  const existingProgressLen = existing.matchPairProgress?.pairs?.length ?? 0;
  const progressGrew = progressPairs.length > existingProgressLen;
  if (
    !progressGrew &&
    existingSig === nextSig &&
    existingProgressLen === progressPairs.length &&
    existing.pendingCorrectAnswer === lookup.pendingCorrectAnswer
  ) {
    return { ok: true, updated: false, skipped: true, index: resolvedIndex, paired: pairs.length };
  }

  const patch = {
    ...existing,
    matchPairs: pairs,
    matchPairsDeck: lookup.pendingCorrectAnswer ? existing.matchPairsDeck || [] : pairs,
    matchPairsExerciseKey: lookup.matchPairsExerciseKey || existing.matchPairsExerciseKey,
    matchPairsExpected: lookup.matchPairsExpected || existing.matchPairsExpected || pairs.length,
    matchPairsNativeWords: card.matchPairsNativeWords || existing.matchPairsNativeWords,
    matchPairsTargetWords: card.matchPairsTargetWords || existing.matchPairsTargetWords,
    matchPairsAnswersKnown: lookup.pendingCorrectAnswer
      ? card.matchPairsAnswersKnown ?? existing.matchPairsAnswersKnown
      : true,
    matchPairProgress: { pairs: progressPairs },
    back: pairs.map((p) => `${p.front} → ${p.back}`).join(', '),
    pendingCorrectAnswer: lookup.pendingCorrectAnswer,
    notes: card.notes || existing.notes,
  };

  queue[resolvedIndex] = patch;
  await writeQueueToStorage(queue);
  return {
    ok: true,
    updated: true,
    index: resolvedIndex,
    paired: pairs.length,
    total: patch.matchPairsExpected || pairs.length,
    complete: !lookup.pendingCorrectAnswer,
  };
  });
}

function findMcqQueueIndex(queue, normalized) {
  const key = queueMatchKey(normalized);
  let idx = queue.findIndex((q) => queueMatchKey(q) === key);
  if (idx >= 0) return idx;
  return queue.findIndex((q) => mcqSameExercise(q, normalized));
}

function fillInTemplateKey(card) {
  if (globalThis.LL_FILL_IN_HELPERS?.fillInTemplateKey) {
    return globalThis.LL_FILL_IN_HELPERS.fillInTemplateKey(card);
  }
  const explicit = String(card?.fillInTemplate || '').trim().toLowerCase();
  if (explicit) return explicit.replace(/\s+/g, ' ');
  const back = String(card?.back || '').trim().toLowerCase();
  if (back && /\[___\]|___/.test(back)) return back.replace(/\s+/g, ' ');
  return '';
}

function fillInFrontMatches(a, b) {
  const left = keyPart(a);
  const right = keyPart(b);
  if (!left || !right) return false;
  return left === right || right.startsWith(left) || left.startsWith(right);
}

function pickLongerFillInWord(a, b) {
  const x = String(a || '').trim();
  const y = String(b || '').trim();
  if (!x) return y;
  if (!y) return x;
  return y.length >= x.length ? y : x;
}

function fillInBackIsComplete(back, pendingCorrectAnswer) {
  if (pendingCorrectAnswer === true) return false;
  const t = String(back || '').trim();
  return isKnownAnswerBack(t) && !/\[___\]|___/.test(t);
}

function mergeKnownAnswerOnUpsert(existing, patch, questionType) {
  const qt = questionType || patch.questionType || existing.questionType;
  if (qt === 'fill_in') {
    const H = globalThis.LL_FILL_IN_HELPERS;
    const existingTyped = String(existing.fillInTypedWord || '').trim();
    const incomingTyped = String(patch.fillInTypedWord || '').trim();
    const longerTyped = pickLongerFillInWord(existingTyped, incomingTyped);
    if (longerTyped) patch.fillInTypedWord = longerTyped;

    const template =
      patch.fillInTemplate ||
      existing.fillInTemplate ||
      (/\[___\]|___/.test(String(existing.back || '')) ? existing.back : '') ||
      (/\[___\]|___/.test(String(patch.back || '')) ? patch.back : '');

    const incomingBack = String(patch.back || '').trim();
    const existingBack = String(existing.back || '').trim();
    const incomingComplete =
      patch.pendingCorrectAnswer === false && fillInBackIsComplete(incomingBack, false);
    const existingComplete =
      existing.pendingCorrectAnswer === false && fillInBackIsComplete(existingBack, false);
    const existingBlank =
      template && H?.blankWordFromComposedAnswer ? H.blankWordFromComposedAnswer(template, existingBack) : '';
    const incomingLooksRicherDraft =
      !incomingComplete && longerTyped && longerTyped.length > String(existingBlank || '').trim().length;

    if (incomingComplete) {
      patch.back = incomingBack;
      patch.pendingCorrectAnswer = false;
      delete patch.fillInTypedWord;
      return patch;
    }
    if (incomingLooksRicherDraft && template) {
      patch.back = template;
      patch.fillInTemplate = template;
      patch.pendingCorrectAnswer = true;
      return patch;
    }
    if (existingComplete) {
      patch.back = existingBack;
      patch.pendingCorrectAnswer = false;
      delete patch.fillInTypedWord;
      return patch;
    }

    if (template) {
      patch.back = template;
      patch.fillInTemplate = template;
    }
    patch.pendingCorrectAnswer = true;
    return patch;
  }

  const incomingBack = String(patch.back || '').trim();
  const existingBack = String(existing.back || '').trim();
  const incomingComplete = isKnownAnswerBack(incomingBack);
  const existingComplete = isKnownAnswerBack(existingBack);

  if (incomingComplete) {
    patch.back = incomingBack;
    patch.pendingCorrectAnswer = false;
    return patch;
  }
  if (existingComplete) {
    patch.back = existingBack;
    patch.pendingCorrectAnswer = false;
  }
  return patch;
}

function findFillInQueueIndex(queue, normalized) {
  const key = queueMatchKey(normalized);
  let idx = queue.findIndex((q) => q.questionType === 'fill_in' && queueMatchKey(q) === key);
  if (idx >= 0) return idx;
  const templateKey = fillInTemplateKey(normalized);
  if (templateKey) {
    idx = queue.findIndex((q) => q.questionType === 'fill_in' && fillInTemplateKey(q) === templateKey);
    if (idx >= 0) return idx;
  }
  return queue.findIndex((q) => {
    if (q.questionType !== 'fill_in') return false;
    if (!fillInFrontMatches(q.front, normalized.front)) return false;
    const pending =
      q.pendingCorrectAnswer === true ||
      /\[___\]|___/.test(String(q.fillInTemplate || q.back || ''));
    return pending;
  });
}

function findFreeWriteQueueIndex(queue, normalized) {
  const key = queueMatchKey(normalized);
  let idx = queue.findIndex((q) => q.questionType === 'free_write' && queueMatchKey(q) === key);
  if (idx >= 0) return idx;
  return queue.findIndex((q) => {
    if (q.questionType !== 'free_write') return false;
    if (!fillInFrontMatches(q.front, normalized.front)) return false;
    return q.pendingCorrectAnswer === true || !isKnownAnswerBack(q.back);
  });
}

function mergeFillInQueueCards(existing, incoming) {
  const existingFront = String(existing.front || '').trim();
  const incomingFront = String(incoming.front || '').trim();
  const front = incomingFront.length > existingFront.length ? incomingFront : existingFront;
  const template =
    incoming.fillInTemplate ||
    existing.fillInTemplate ||
    (/\[___\]|___/.test(String(incoming.back || '')) ? incoming.back : '') ||
    (/\[___\]|___/.test(String(existing.back || '')) ? existing.back : '');
  const fillInTypedWord =
    pickLongerFillInWord(existing.fillInTypedWord, incoming.fillInTypedWord) || undefined;
  const existingComplete =
    existing.pendingCorrectAnswer === false && fillInBackIsComplete(existing.back, false);
  const incomingComplete =
    incoming.pendingCorrectAnswer === false && fillInBackIsComplete(incoming.back, false);
  let back = template;
  let pendingCorrectAnswer = true;
  if (existingComplete) {
    back = existing.back;
    pendingCorrectAnswer = false;
  } else if (incomingComplete) {
    back = incoming.back;
    pendingCorrectAnswer = false;
  }
  const merged = {
    ...existing,
    ...incoming,
    front,
    back,
    fillInTemplate: template,
    fillInTypedWord: pendingCorrectAnswer ? fillInTypedWord : undefined,
    pendingCorrectAnswer,
    capturedAt: Math.max(existing.capturedAt || 0, incoming.capturedAt || 0),
  };
  return typeof mergeRicherStudyMetadata === 'function'
    ? mergeRicherStudyMetadata(existing, merged)
    : merged;
}

function mergeWordBankQueueCards(existing, incoming) {
  const existingComplete =
    !existing.pendingCorrectAnswer && isKnownAnswerBack(existing.back);
  const incomingComplete =
    !incoming.pendingCorrectAnswer && isKnownAnswerBack(incoming.back);
  let back = existing.back || '';
  let pendingCorrectAnswer = true;
  if (incomingComplete) {
    back = incoming.back;
    pendingCorrectAnswer = false;
  } else if (existingComplete) {
    back = existing.back;
    pendingCorrectAnswer = false;
  } else if (String(incoming.back || '').trim()) {
    back = incoming.back;
  }

  const mergedBank = [];
  const seen = new Set();
  for (const w of [...(existing.wordBank || []), ...(incoming.wordBank || [])]) {
    const t = String(w || '').trim();
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    mergedBank.push(t);
  }
  const wordBank =
    mergedBank.length >= 2
      ? mergedBank
      : (existing.wordBank?.length >= 2 ? existing.wordBank : incoming.wordBank);

  const existingFront = String(existing.front || '').trim();
  const incomingFront = String(incoming.front || '').trim();
  const front = incomingFront.length > existingFront.length ? incomingFront : existingFront;

  const preferred = (incoming.capturedAt || 0) >= (existing.capturedAt || 0) ? incoming : existing;
  const other = preferred === incoming ? existing : incoming;
  const merged = {
    ...other,
    ...preferred,
    front,
    back,
    wordBank,
    pendingCorrectAnswer,
    capturedAt: Math.max(existing.capturedAt || 0, incoming.capturedAt || 0),
    wordBankProgress: incoming.wordBankProgress || existing.wordBankProgress,
  };
  return typeof mergeRicherStudyMetadata === 'function'
    ? mergeRicherStudyMetadata(existing, merged)
    : merged;
}

function dedupeWordBankQueue(queue) {
  const next = [];
  let changed = false;
  for (const item of queue) {
    if (item.questionType !== 'word_bank') {
      next.push(item);
      continue;
    }
    const dupIdx = next.findIndex((q) => wordBankSameExercise(q, item));
    if (dupIdx < 0) {
      next.push(item);
      continue;
    }
    changed = true;
    const existing = next[dupIdx];
    const preferred = (item.capturedAt || 0) >= (existing.capturedAt || 0) ? item : existing;
    const other = preferred === item ? existing : item;
    next[dupIdx] = mergeWordBankQueueCards(preferred, other);
  }
  return { queue: next, changed };
}

function mergeMcqQueueCards(existing, incoming) {
  const existingComplete = isQueueCardComplete(existing);
  const incomingComplete = isQueueCardComplete(incoming);
  const preferred = (incoming.capturedAt || 0) >= (existing.capturedAt || 0) ? incoming : existing;
  const other = preferred === incoming ? existing : incoming;
  let patch = {
    ...other,
    ...preferred,
    pendingCorrectAnswer: false,
    correctOptionIndex:
      incomingComplete && incoming.correctOptionIndex != null
        ? incoming.correctOptionIndex
        : existing.correctOptionIndex,
    back:
      incomingComplete && isKnownAnswerBack(incoming.back)
        ? incoming.back
        : existingComplete
          ? existing.back
          : preferred.back || other.back,
  };
  return typeof mergeRicherStudyMetadata === 'function'
    ? mergeRicherStudyMetadata(existing, patch)
    : patch;
}

function dedupeMcqQueue(queue) {
  const next = [];
  let changed = false;
  for (const item of queue) {
    if (item.questionType !== 'mcq_text' && item.questionType !== 'mcq_image') {
      next.push(item);
      continue;
    }
    const dupIdx = next.findIndex((q) => mcqSameExercise(q, item));
    if (dupIdx < 0) {
      next.push(item);
      continue;
    }
    changed = true;
    next[dupIdx] = mergeMcqQueueCards(next[dupIdx], item);
  }
  return { queue: next, changed };
}

function freeWriteSameExercise(a, b) {
  if (!a || !b) return false;
  if (a.questionType !== 'free_write' || b.questionType !== 'free_write') return false;
  if ((a.source || 'duolingo') !== (b.source || 'duolingo')) return false;
  return queueMatchKey(a) === queueMatchKey(b);
}

function mergeFreeWriteQueueCards(existing, incoming) {
  const existingComplete = isKnownAnswerBack(existing.back) && !existing.pendingCorrectAnswer;
  const incomingComplete = isKnownAnswerBack(incoming.back) && !incoming.pendingCorrectAnswer;
  const preferred = (incoming.capturedAt || 0) >= (existing.capturedAt || 0) ? incoming : existing;
  const other = preferred === incoming ? existing : incoming;
  let back = existing.back || '';
  let pendingCorrectAnswer = true;
  if (incomingComplete) {
    back = incoming.back;
    pendingCorrectAnswer = false;
  } else if (existingComplete) {
    back = existing.back;
    pendingCorrectAnswer = false;
  } else if (String(preferred.back || '').trim()) {
    back = preferred.back;
  }
  const front =
    String(incoming.front || '').trim().length > String(existing.front || '').trim().length
      ? incoming.front
      : existing.front;
  const patch = {
    ...other,
    ...preferred,
    front,
    back,
    pendingCorrectAnswer,
    capturedAt: Math.max(existing.capturedAt || 0, incoming.capturedAt || 0),
  };
  delete patch.wordBank;
  delete patch.wordBankProgress;
  return typeof mergeRicherStudyMetadata === 'function'
    ? mergeRicherStudyMetadata(existing, patch)
    : patch;
}

function dedupeFreeWriteQueue(queue) {
  const next = [];
  let changed = false;
  for (const item of queue) {
    if (item.questionType !== 'free_write') {
      next.push(item);
      continue;
    }
    const dupIdx = next.findIndex((q) => freeWriteSameExercise(q, item));
    if (dupIdx < 0) {
      next.push(item);
      continue;
    }
    changed = true;
    next[dupIdx] = mergeFreeWriteQueueCards(next[dupIdx], item);
  }
  return { queue: next, changed };
}

function dedupeFillInQueue(queue) {
  const byTemplate = new Map();
  const others = [];
  let changed = false;
  for (const item of queue) {
    if (item.questionType !== 'fill_in') {
      others.push(item);
      continue;
    }
    const templateKey = fillInTemplateKey(item);
    if (!templateKey) {
      others.push(item);
      continue;
    }
    const prev = byTemplate.get(templateKey);
    if (prev) {
      byTemplate.set(templateKey, mergeFillInQueueCards(prev, item));
      changed = true;
    } else {
      byTemplate.set(templateKey, item);
    }
  }
  if (!changed) return { queue, changed: false };
  return { queue: [...byTemplate.values(), ...others], changed: true };
}

function mcqSameExercise(a, b) {
  if (LL_MCQ_HELPERS?.mcqSameExercise) return LL_MCQ_HELPERS.mcqSameExercise(a, b);
  if (!a || !b) return false;
  if (a.questionType !== b.questionType) return false;
  if (a.questionType !== 'mcq_text' && a.questionType !== 'mcq_image') return false;
  return queueMatchKey(a) === queueMatchKey(b);
}

function gradedAnswersMatch(existing, normalized) {
  return (
    (existing.correctOptionIndex ?? -1) === (normalized.correctOptionIndex ?? -1) &&
    String(existing.back || '').trim() === String(normalized.back || '').trim() &&
    matchPairsSignature(existing.matchPairs) === matchPairsSignature(normalized.matchPairs)
  );
}

function buildGradedQueuePatch(existing, normalized) {
  if (normalized.questionType === 'match_pairs') {
    const existingPairs = existing.matchPairs || [];
    const normalizedPairs = normalized.matchPairs || [];
    const bestPairs = existingPairs.length >= normalizedPairs.length ? existingPairs : normalizedPairs;
    const existingProg = existing.matchPairProgress?.pairs || [];
    const normalizedProg = normalized.matchPairProgress?.pairs || [];
    const bestProg = existingProg.length >= normalizedProg.length ? existingProg : normalizedProg;
    return {
      ...existing,
      ...normalized,
      matchPairs: bestPairs,
      matchPairsDeck: bestPairs,
      matchPairProgress: bestProg.length ? { pairs: bestProg } : existing.matchPairProgress,
      matchPairsExerciseKey: existing.matchPairsExerciseKey || normalized.matchPairsExerciseKey,
      matchPairsExpected: existing.matchPairsExpected >= 2 ? existing.matchPairsExpected : normalized.matchPairsExpected,
      matchPairsNativeWords: existing.matchPairsNativeWords || normalized.matchPairsNativeWords,
      matchPairsTargetWords: existing.matchPairsTargetWords || normalized.matchPairsTargetWords,
      matchPairsAnswersKnown: true,
      back: bestPairs.length
        ? bestPairs.map((p) => `${p.front} → ${p.back}`).join(', ')
        : existing.back || normalized.back,
      pendingCorrectAnswer: false,
      notes: normalized.notes || existing.notes,
    };
  }

  const patch = { ...normalized, pendingCorrectAnswer: false };
  if (existing.notes && !patch.notes) patch.notes = existing.notes;
  if (normalized.questionType === 'word_bank' && isKnownAnswerBack(normalized.back)) {
    patch.back = normalized.back;
    patch.pendingCorrectAnswer = false;
  }
  if (normalized.questionType === 'fill_in') {
    patch.fillInTemplate =
      normalized.fillInTemplate ||
      existing.fillInTemplate ||
      (/\[___\]|___/.test(String(existing.back || '')) ? existing.back : undefined) ||
      patch.fillInTemplate;
    const existingFront = String(existing.front || '').trim();
    const incomingFront = String(normalized.front || '').trim();
    if (incomingFront.length > existingFront.length) patch.front = incomingFront;
    const template = patch.fillInTemplate || existing.fillInTemplate || '';
    const incomingBack = String(normalized.back || '').trim();
    if (
      normalized.pendingCorrectAnswer === false &&
      isKnownAnswerBack(incomingBack) &&
      !/\[___\]|___/.test(incomingBack)
    ) {
      const existingBack = String(existing.back || '').trim();
      if (
        existing.pendingCorrectAnswer === false &&
        fillInBackIsComplete(existingBack, false) &&
        template &&
        globalThis.LL_FILL_IN_HELPERS?.blankWordFromComposedAnswer
      ) {
        const existingWord = globalThis.LL_FILL_IN_HELPERS.blankWordFromComposedAnswer(
          template,
          existingBack,
        );
        const incomingWord = globalThis.LL_FILL_IN_HELPERS.blankWordFromComposedAnswer(
          template,
          incomingBack,
        );
        patch.back = incomingWord.length >= existingWord.length ? incomingBack : existingBack;
      } else {
        patch.back = incomingBack;
      }
      patch.pendingCorrectAnswer = false;
      delete patch.fillInTypedWord;
    }
  }
  if (normalized.questionType === 'free_write') {
    const existingFront = String(existing.front || '').trim();
    const incomingFront = String(normalized.front || '').trim();
    if (incomingFront.length > existingFront.length) patch.front = incomingFront;
    if (isKnownAnswerBack(normalized.back)) {
      patch.back = normalized.back;
      patch.pendingCorrectAnswer = false;
    }
  }
  if (existing.matchPairsDeck?.length >= 2) {
    patch.matchPairsDeck = existing.matchPairsDeck;
  } else if (normalized.matchPairsDeck?.length >= 2) {
    patch.matchPairsDeck = normalized.matchPairsDeck;
  } else if (normalized.matchPairs?.length >= 2) {
    patch.matchPairsDeck = normalized.matchPairs.map((p) => ({ front: p.front, back: p.back }));
  }
  if (normalized.questionType === 'word_bank' && existing.wordBank?.length >= 2) {
    if (!patch.wordBank || patch.wordBank.length < 2) {
      patch.wordBank = existing.wordBank;
    }
  } else if (existing.questionType === 'word_bank' && existing.wordBank?.length >= 2) {
    if (!patch.wordBank || patch.wordBank.length < 2) {
      patch.wordBank = existing.wordBank;
    }
    if (!patch.questionType) patch.questionType = 'word_bank';
  }
  if (normalized.matchPairProgress?.pairs?.length) {
    patch.matchPairProgress = normalized.matchPairProgress;
  } else if (existing.matchPairProgress?.pairs?.length && normalized.questionType === 'match_pairs') {
    patch.matchPairProgress = existing.matchPairProgress;
  }
  if (
    (normalized.questionType === 'mcq_text' || normalized.questionType === 'mcq_image') &&
    existing.mcqOptions?.length >= 2 &&
    (!patch.mcqOptions || patch.mcqOptions.length < 2)
  ) {
    patch.mcqOptions = existing.mcqOptions;
  }
  return typeof mergeRicherStudyMetadata === 'function'
    ? mergeRicherStudyMetadata(existing, patch)
    : patch;
}

async function updateGradedCard(card, meta) {
  if (card?.questionType === 'match_pairs') {
    return updateMatchPairProgress(
      {
        ...card,
        questionType: 'match_pairs',
        pendingCorrectAnswer: card.pendingCorrectAnswer === true ? true : false,
      },
      meta,
    );
  }

  const normalized = await normalizeCard({ ...card, pendingCorrectAnswer: false }, meta);
  if (!normalized) return { ok: false, error: 'Invalid card' };

  return withQueueLock(async () => {
    const key = cardKey(normalized);
    const syncedKeys = await getSyncedKeys();
    let queue = (await repairQueueInPlace(await readRawQueueFromStorage())).queue;
    let dirty = false;
    let resolvedIndex = -1;

    if (normalized.questionType === 'match_pairs') {
      resolvedIndex = findMatchPairsQueueIndex(queue, normalized);
    } else if (normalized.questionType === 'word_bank') {
      resolvedIndex = findWordBankQueueIndex(queue, normalized);
    } else if (normalized.questionType === 'fill_in') {
      resolvedIndex = findFillInQueueIndex(queue, normalized);
    } else if (normalized.questionType === 'free_write') {
      resolvedIndex = findFreeWriteQueueIndex(queue, normalized);
    } else if (normalized.questionType === 'mcq_text' || normalized.questionType === 'mcq_image') {
      resolvedIndex = findMcqQueueIndex(queue, normalized);
    }
    if (resolvedIndex < 0) {
      resolvedIndex = queue.findIndex((q) => queueMatchKey(q) === queueMatchKey(normalized));
    }

    if (resolvedIndex >= 0) {
      const existing = queue[resolvedIndex];
      const incomingAnswerComplete =
        normalized.questionType === 'fill_in'
          ? fillInBackIsComplete(normalized.back, normalized.pendingCorrectAnswer)
          : isKnownAnswerBack(normalized.back);
      const existingMissingAnswer =
        existing.pendingCorrectAnswer ||
        (normalized.questionType === 'fill_in'
          ? !fillInBackIsComplete(existing.back, existing.pendingCorrectAnswer)
          : !isKnownAnswerBack(existing.back));
      const needsQueueUpdate =
        existing.pendingCorrectAnswer ||
        !isQueueCardComplete(existing) ||
        !gradedAnswersMatch(existing, normalized) ||
        (incomingAnswerComplete && existingMissingAnswer);

      if (needsQueueUpdate) {
        if (syncedKeys.has(key)) {
          await forgetSyncedKey(key);
        }

        const patch = buildGradedQueuePatch(existing, normalized);
        moveQueueItemToFront(queue, resolvedIndex, patch);
        dirty = true;
        await writeQueueToStorage(queue);

        if (isQueueCardComplete(patch)) {
          const { record } = await findSyncedRecordForCard(patch);
          if (record || (await cardIsSyncedToApp(patch, syncedKeys))) {
            const stored = await cardForSyncedRecord(patch);
            await rememberSyncedCards([stored], record?.deckName || patch.deckName);
          }
        }

        return { ok: true, updated: true, index: 0 };
      }

      if (isQueueCardComplete(existing) && isQueueCardComplete(normalized)) {
        return { ok: true, updated: false, skipped: true, index: resolvedIndex };
      }
    }

    if (await cardIsSyncedToApp(normalized, syncedKeys)) {
      const matchKey = queueMatchKey(normalized);
      const { record } = await findSyncedRecordForCard(normalized);
      const seen = await queuePreviouslySeenCard(queue, normalized, matchKey);
      if (seen.moved || !seen.skipped) dirty = true;
      if (dirty) await writeQueueToStorage(queue);
      if (isQueueCardComplete(normalized)) {
        const stored = await cardForSyncedRecord(normalized);
        await rememberSyncedCards([stored], record?.deckName || normalized.deckName);
      }
      return {
        ok: true,
        previouslySeen: true,
        alreadySynced: true,
        skipped: seen.skipped,
        deckName: record?.deckName || normalized.deckName,
        index: seen.skipped ? -1 : 0,
      };
    }

    if (resolvedIndex < 0) {
      if (syncedKeys.has(key)) {
        return { ok: true, alreadySynced: true, notFound: true };
      }
      return { ok: true, notFound: true, needsEnqueue: true };
    }

    const existing = queue[resolvedIndex];
    const patch = buildGradedQueuePatch(existing, normalized);
    moveQueueItemToFront(queue, resolvedIndex, patch);
    await writeQueueToStorage(queue);
    return { ok: true, updated: true, index: 0 };
  }).then(async (result) => {
    if (!result?.needsEnqueue) return result;
    const enqueued = await enqueueCards([card], meta, { upsert: true });
    if (enqueued.moved || enqueued.added) {
      return { ok: true, updated: true, index: 0, enqueued: true };
    }
    return { ok: true, notFound: true };
  });
}

async function normalizeCard(card, meta) {
  const front = String(card.front || '').trim();
  let back = String(card.back || '').trim();

  const source = card.source || meta.source || 'manual';
  const src = getSource(source);

  let questionType = card.questionType || meta.questionType || src.defaultQuestionType;
  let mcqOptions = card.mcqOptions;
  let correctOptionIndex = card.correctOptionIndex;
  let matchPairs = card.matchPairs;
  let wordBank = card.wordBank;
  let pendingCorrectAnswer =
    card.pendingCorrectAnswer === true ||
    (card.questionType === 'word_bank' && !String(card.back || '').trim()) ||
    (card.questionType === 'free_write' && !String(card.back || '').trim());

  let matchPairsDeck = card.matchPairsDeck;
  if (questionType === 'match_pairs') {
    if (matchPairsDeck?.length >= 2) {
      matchPairsDeck = matchPairsDeck
        .map((p) => ({
          front: String(p.front || '').trim(),
          back: String(p.back || '').trim(),
        }))
        .filter((p) => p.front && p.back);
    }
    if (!Array.isArray(matchPairs)) matchPairs = [];
    if (matchPairsDeck?.length >= 2) {
      if (card.pendingCorrectAnswer === true) {
        pendingCorrectAnswer = true;
      } else if (card.pendingCorrectAnswer === false) {
        pendingCorrectAnswer = false;
      } else if (matchPairs.length < matchPairsDeck.length) {
        pendingCorrectAnswer = true;
      }
      if (matchPairs.length >= 1) {
        back = matchPairs.map((p) => `${p.front} → ${p.back}`).join(', ');
      } else if (!back || back === 'Select matching pairs') {
        back = '?';
      }
    } else if (matchPairs?.length >= 2) {
      if (!back) {
        back = matchPairs.map((p) => `${p.front} → ${p.back}`).join(', ');
      }
      if (card.pendingCorrectAnswer === true) {
        pendingCorrectAnswer = true;
      } else if (card.pendingCorrectAnswer === false) {
        pendingCorrectAnswer = false;
      }
      if (!matchPairsDeck?.length || matchPairsDeck.length < matchPairs.length) {
        matchPairsDeck = matchPairs.map((p) => ({ front: p.front, back: p.back }));
      }
    }
  }

  if ((!mcqOptions || mcqOptions.length < 2) && card.mcqImageUrls?.length >= 2) {
    mcqOptions = card.mcqImageUrls.map((url, i) => ({
      kind: 'image',
      label: card.mcqLabels?.[i] || `Option ${i + 1}`,
      sourceUrl: url,
      assetKey: duolingoImageAssetKey(url),
    }));
    questionType = 'mcq_image';
  }

  if (questionType === 'mcq_image' && mcqOptions?.length >= 2 && mcqOptions.length <= 4) {
    mcqOptions = mcqOptions.map((opt, i) => ({
      kind: 'image',
      label: String(opt.label || card.mcqLabels?.[i] || `Option ${i + 1}`).trim(),
      sourceUrl: opt.sourceUrl || card.mcqImageUrls?.[i] || '',
      assetKey: opt.assetKey || duolingoImageAssetKey(opt.sourceUrl || card.mcqImageUrls?.[i]),
      ...(opt.image?.dataUrl ? { image: opt.image } : {}),
    }));
    if (pendingCorrectAnswer) {
      if (!back || back === '?') back = '?';
    } else {
      correctOptionIndex = card.correctOptionIndex ?? 0;
      if (correctOptionIndex < 0 || correctOptionIndex >= mcqOptions.length) correctOptionIndex = 0;
      const label = mcqOptions[correctOptionIndex]?.label?.trim();
      if (label) back = label;
      else if (!back) back = mcqOptions[0]?.label?.trim() || '';
    }
  }

  if (questionType === 'word_bank' || (card.questionType === 'word_bank' && wordBank?.length)) {
    questionType = 'word_bank';
    wordBank = (wordBank || []).map((w) => String(w || '').trim()).filter(Boolean);
    if (wordBank.length < 2) return null;
  }

  if (questionType === 'free_write') {
    wordBank = undefined;
  }

  if (questionType === 'mcq_text' && mcqOptions?.length >= 2 && mcqOptions.length <= 4) {
    if (pendingCorrectAnswer) {
      if (!back || back === '?') back = '?';
    } else {
      if (correctOptionIndex == null || correctOptionIndex < 0) correctOptionIndex = 0;
      const correctText = mcqOptions[correctOptionIndex]?.text?.trim();
      if (correctText) back = correctText;
      else if (!back) back = mcqOptions.find((o) => o.text?.trim())?.text?.trim() || '';
    }
  }

  if (!front) return null;
  if (!back) {
    if (pendingCorrectAnswer && mcqOptions?.length >= 2) {
      back =
        mcqOptions[correctOptionIndex ?? 0]?.label?.trim() ||
        mcqOptions[correctOptionIndex ?? 0]?.text?.trim() ||
        '?';
    } else if (pendingCorrectAnswer && questionType === 'match_pairs' && matchPairsDeck?.length >= 2) {
      back = '?';
    } else if (
      pendingCorrectAnswer &&
      questionType === 'match_pairs' &&
      card.matchPairsNativeWords?.length >= 2 &&
      card.matchPairsTargetWords?.length >= 2
    ) {
      back = '?';
    } else if (pendingCorrectAnswer && questionType === 'word_bank' && wordBank?.length >= 2) {
      back = '';
    } else if (pendingCorrectAnswer && questionType === 'free_write') {
      back = '';
    } else {
      return null;
    }
  }

  if (questionType === 'word_bank' && !back && !pendingCorrectAnswer) {
    return null;
  }

  const courseLang =
    source === 'duolingo' ? resolveDuolingoCourseLang(card, meta) : normalizeLangCode(
      meta.learningLanguage || meta.language?.to || card.language?.to,
    );
  const toLang = courseLang || normalizeLangCode(meta.learningLanguage || meta.language?.to || card.language?.to);
  const fromLang = normalizeLangCode(meta.language?.from || card.language?.from) || 'en';
  const language = {
    from: fromLang,
    to: toLang || 'unknown',
  };

  let deckName = card.deckName || meta.deckName;
  if (source === 'duolingo') {
    deckName = toLang ? deckNameForSource(source, toLang, meta.customDeck) : deckNameForSource(source);
  } else if (!deckName) {
    deckName = deckNameForSource(source, toLang || language.to, meta.customDeck);
  }

  const base = {
    front,
    back,
    notes: card.notes ? String(card.notes) : buildNotes(card, meta, source),
    source,
    deckName,
    language,
    skill: meta.skill || card.skill,
    lesson: card.lesson || meta.lesson || meta.skill,
    activity: card.activity || meta.activity || meta.sessionType,
    unit: card.unit ?? meta.unit,
    unitTitle: card.unitTitle ?? meta.unitTitle,
    level: card.level ?? meta.level,
    questionType,
    mcqOptions,
    correctOptionIndex,
    matchPairs,
    matchPairsDeck,
    matchPairsExerciseKey: card.matchPairsExerciseKey,
    matchPairsExpected: card.matchPairsExpected,
    matchPairsNativeWords: card.matchPairsNativeWords,
    matchPairsTargetWords: card.matchPairsTargetWords,
    matchPairsAnswersKnown: card.matchPairsAnswersKnown,
    wordBank,
    fillInTemplate: card.fillInTemplate ? String(card.fillInTemplate).trim() : undefined,
    fillInTypedWord: card.fillInTypedWord ? String(card.fillInTypedWord).trim() : undefined,
    fillInDraftWord: card.fillInDraftWord ? String(card.fillInDraftWord).trim() : undefined,
    pendingCorrectAnswer,
    matchPairProgress: card.matchPairProgress,
    pageUrl: card.pageUrl || meta.pageUrl,
    capturedAt: Date.now(),
  };

  return attachStudyToCard(base, meta);
}

function buildNotes(card, meta, source) {
  if (card.notes) return String(card.notes);
  if (source === 'duolingo' && meta.lesson) return `Duolingo: ${meta.lesson}`;
  if (source === 'newspaper' && (card.pageUrl || meta.pageUrl)) {
    return `Clip: ${card.pageTitle || meta.pageTitle || ''} — ${card.pageUrl || meta.pageUrl}`;
  }
  if (source === 'wehewehe' && (card.pageUrl || meta.pageUrl)) {
    return `Wehewehe: ${card.pageUrl || meta.pageUrl}`;
  }
  return undefined;
}

async function embedMcqImageOptions(options) {
  if (!options?.length) return options;
  const embedded = [];
  for (const opt of options) {
    if (opt.kind !== 'image') return options;
    if (opt.image?.dataUrl) {
      embedded.push(opt);
      continue;
    }
    const url = opt.sourceUrl;
    if (!url) {
      embedded.push(opt);
      continue;
    }
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const dataUrl = await blobToDataUrl(blob);
      embedded.push({
        ...opt,
        image: { mime: blob.type || 'image/jpeg', dataUrl },
        assetKey: opt.assetKey || duolingoImageAssetKey(url),
        sourceUrl: url,
      });
    } catch {
      embedded.push({
        ...opt,
        assetKey: opt.assetKey || duolingoImageAssetKey(url),
        sourceUrl: url,
      });
    }
  }
  return embedded;
}

function duolingoImageAssetKey(url) {
  const path = String(url || '')
    .replace(/\?.*$/, '')
    .replace(/\/$/, '');
  const parts = path.split('/');
  return parts[parts.length - 1] || '';
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function matchPairsPoolPairs(card) {
  if (card.matchPairsDeck?.length >= 2) return card.matchPairsDeck;
  if (card.matchPairs?.length >= 2) return card.matchPairs;
  const natives = card.matchPairsNativeWords || [];
  const targets = card.matchPairsTargetWords || [];
  if (natives.length >= 2 && targets.length >= 2) {
    const len = Math.min(natives.length, targets.length);
    const out = [];
    for (let i = 0; i < len; i++) {
      out.push({ front: natives[i], back: targets[i] });
    }
    return out;
  }
  return card.matchPairs || card.matchPairsDeck || [];
}

function normalizeMatchToken(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[\u02bb\u2018\u2019`´]/g, "'")
    .replace(/\s+/g, ' ');
}

function matchPairsPoolKey(card) {
  if (card?.matchPairsExerciseKey) return card.matchPairsExerciseKey;
  if (LL_MATCH_PAIRS_HELPERS?.matchPairsWordPoolKey) {
    const wordKey = LL_MATCH_PAIRS_HELPERS.matchPairsWordPoolKey(card);
    if (wordKey) return wordKey;
  }
  const pool = matchPairsPoolPairs(card);
  if (!pool?.length) return '';
  const tokens = [];
  for (const p of pool) {
    if (p.front) tokens.push(normalizeMatchToken(p.front));
    if (p.back) tokens.push(normalizeMatchToken(p.back));
  }
  return [...new Set(tokens.filter(Boolean))].sort().join('|');
}

function matchPairsTokenSet(card) {
  const tokens = new Set();
  for (const p of matchPairsPoolPairs(card)) {
    if (p?.front) tokens.add(normalizeMatchToken(p.front));
    if (p?.back) tokens.add(normalizeMatchToken(p.back));
  }
  return tokens;
}

function matchPairsTokenSetsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const t of a) if (!b.has(t)) return false;
  return true;
}

function matchPairsTokenSubset(smaller, larger) {
  if (!smaller.size || smaller.size > larger.size) return false;
  for (const t of smaller) if (!larger.has(t)) return false;
  return true;
}

function matchPairsDecksCompatible(a, b) {
  const deckA = (a.deckName || '').trim().toLowerCase();
  const deckB = (b.deckName || '').trim().toLowerCase();
  return !deckA || !deckB || deckA === deckB;
}

function matchPairsSameExercise(a, b) {
  if (!a || !b) return false;
  if (a.questionType !== 'match_pairs' || b.questionType !== 'match_pairs') return false;
  if ((a.source || 'duolingo') !== (b.source || 'duolingo')) return false;
  if (!matchPairsDecksCompatible(a, b)) return false;

  if (a.matchPairsExerciseKey && b.matchPairsExerciseKey) {
    return a.matchPairsExerciseKey === b.matchPairsExerciseKey;
  }
  if (a.matchPairsExerciseKey || b.matchPairsExerciseKey) {
    return false;
  }

  const keyA = matchPairsPoolKey(a);
  const keyB = matchPairsPoolKey(b);
  if (keyA && keyB && keyA === keyB) return true;

  const setA = matchPairsTokenSet(a);
  const setB = matchPairsTokenSet(b);
  if (!setA.size || !setB.size) return false;
  if (matchPairsTokenSetsEqual(setA, setB)) return true;

  const [smaller, larger] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  return smaller.size >= 4 && matchPairsTokenSubset(smaller, larger);
}

function dedupeMatchPairsDeck(deck) {
  if (LL_MATCH_PAIRS_HELPERS?.dedupeDeckByUniqueWords) {
    return LL_MATCH_PAIRS_HELPERS.dedupeDeckByUniqueWords(deck);
  }
  return deck || [];
}

function matchPairsExpectedCount(item) {
  const expected = Number(item?.matchPairsExpected);
  if (Number.isFinite(expected) && expected >= 2) return expected;
  const deck = dedupeMatchPairsDeck(item?.matchPairsDeck || []);
  if (deck.length >= 2) return deck.length;
  const confirmed = item?.matchPairs?.length || item?.matchPairProgress?.pairs?.length || 0;
  return confirmed >= 2 ? confirmed : 0;
}

function matchPairsDeckFromItem(item) {
  const confirmed = item?.matchPairs?.length
    ? dedupeMatchPairsDeck(item.matchPairs)
    : item?.matchPairProgress?.pairs?.length
      ? dedupeMatchPairsDeck(item.matchPairProgress.pairs)
      : [];
  if (confirmed.length) return confirmed;
  return dedupeMatchPairsDeck(item?.matchPairsDeck || []);
}

function mergeMatchPairsQueueItems(preferred, other) {
  const deck =
    matchPairsDeckFromItem(preferred).length >= matchPairsDeckFromItem(other).length
      ? matchPairsDeckFromItem(preferred)
      : matchPairsDeckFromItem(other);

  const preferredConfirmed = preferred.matchPairs?.length ?? 0;
  const otherConfirmed = other.matchPairs?.length ?? 0;
  const matchPairs = otherConfirmed > preferredConfirmed ? other.matchPairs : preferred.matchPairs;

  const preferredProg = preferred.matchPairProgress?.pairs?.length ?? 0;
  const otherProg = other.matchPairProgress?.pairs?.length ?? 0;
  const matchPairProgress =
    otherProg > preferredProg ? other.matchPairProgress : preferred.matchPairProgress;

  const pendingCorrectAnswer =
    preferred.pendingCorrectAnswer === false || other.pendingCorrectAnswer === false
      ? false
      : preferred.pendingCorrectAnswer !== false;

  const backCandidate = (card) => {
    const t = String(card.back || '').trim();
    return t && t !== '?' ? t : '';
  };
  const back = backCandidate(preferred) || backCandidate(other) || preferred.back || other.back;

  return {
    ...other,
    ...preferred,
    deckName: preferred.deckName || other.deckName,
    matchPairsDeck: deck,
    matchPairsExerciseKey: preferred.matchPairsExerciseKey || other.matchPairsExerciseKey,
    matchPairsNativeWords: preferred.matchPairsNativeWords || other.matchPairsNativeWords,
    matchPairsTargetWords: preferred.matchPairsTargetWords || other.matchPairsTargetWords,
    matchPairsAnswersKnown: preferred.matchPairsAnswersKnown ?? other.matchPairsAnswersKnown,
    matchPairsExpected:
      matchPairsExpectedCount(preferred) || matchPairsExpectedCount(other) || deck.length,
    matchPairs,
    matchPairProgress,
    pendingCorrectAnswer,
    back,
    inApp: preferred.inApp || other.inApp,
    previouslySynced: preferred.previouslySynced || other.previouslySynced,
    capturedAt: Math.max(preferred.capturedAt || 0, other.capturedAt || 0),
  };
}

function dedupeMatchPairsQueue(queue) {
  const next = [];
  let changed = false;
  for (const item of queue) {
    if (item.questionType !== 'match_pairs') {
      next.push(item);
      continue;
    }
    const dupIdx = next.findIndex((q) => matchPairsSameExercise(q, item));
    if (dupIdx < 0) {
      next.push(item);
      continue;
    }
    changed = true;
    const existing = next[dupIdx];
    const preferred = (item.capturedAt || 0) >= (existing.capturedAt || 0) ? item : existing;
    const other = preferred === item ? existing : item;
    next[dupIdx] = mergeMatchPairsQueueItems(preferred, other);
  }
  return { queue: next, changed };
}

function queueBatchDedupKey(card) {
  if (card.questionType === 'match_pairs') {
    const pool = matchPairsPoolKey(card);
    if (pool) return `${card.source || 'duolingo'}::match_pairs::${pool}`;
  }
  if (card.questionType === 'word_bank') {
    const frontKey = normalizeWordBankFront(card.front);
    const wbKey = wordBankKey(card);
    if (frontKey) return `${card.source || 'duolingo'}::word_bank::${frontKey}::${wbKey || 'no_bank'}`;
  }
  return queueMatchKey(card);
}

function matchPairsKey(card) {
  return matchPairsPoolKey(card) || (card.matchPairs || [])
    .map((p) => `${(p.front || '').toLowerCase()}::${(p.back || '').toLowerCase()}`)
    .sort()
    .join('|');
}

function findMatchPairsQueueIndex(queue, normalized) {
  const exKey = normalized.matchPairsExerciseKey;
  if (exKey) {
    const idx = queue.findIndex(
      (q) => q.questionType === 'match_pairs' && q.matchPairsExerciseKey === exKey,
    );
    if (idx >= 0) return idx;
  }
  const key = queueMatchKey(normalized);
  let idx = queue.findIndex((q) => queueMatchKey(q) === key);
  if (idx >= 0) return idx;
  return queue.findIndex((q) => matchPairsSameExercise(q, normalized));
}

function mcqImageKey(card) {
  if (card.mcqOptions?.length) {
    const parts = card.mcqOptions
      .map((o) => (o.sourceUrl || o.assetKey || o.label || o.text || '').toLowerCase())
      .filter(Boolean);
    if (parts.length) return parts.join('|');
  }
  if (card.mcqImageUrls?.length) {
    const urls = card.mcqImageUrls.map((u) => String(u).toLowerCase()).filter(Boolean);
    if (urls.length) return urls.join('|');
  }
  if (card.mcqLabels?.length) {
    const labels = card.mcqLabels.map((l) => String(l).toLowerCase()).filter(Boolean);
    if (labels.length) return labels.join('|');
  }
  return '';
}

function wordBankKey(card) {
  if (!card.wordBank?.length) return '';
  // Order-insensitive key: Duolingo can shuffle token presentation.
  return (card.wordBank || [])
    .map((w) => String(w || '').trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join('|');
}

function keyPart(text) {
  return String(text ?? '').trim().toLowerCase();
}

function fillInTemplateKey(card) {
  if (globalThis.LL_FILL_IN_HELPERS?.fillInTemplateKey) {
    return globalThis.LL_FILL_IN_HELPERS.fillInTemplateKey(card);
  }
  const template = String(card?.fillInTemplate || card?.back || '').trim().toLowerCase();
  return template.replace(/\s+/g, ' ');
}

function fillInMatchKey(card) {
  const deck = keyPart(card.deckName);
  const templateKey = fillInTemplateKey(card);
  if (templateKey && /\[___\]|___/.test(templateKey)) {
    return `${card.source || ''}::${deck}::fill_in::${templateKey}`;
  }
  const frontKey = keyPart(card.front);
  const backKey = keyPart(card.back);
  return `${card.source || ''}::${deck}::fill_in::${frontKey}::${backKey}`;
}

function cardKey(card) {
  const qt = card.questionType || 'flashcard';
  const deck = keyPart(card.deckName);
  if (qt === 'mcq_text' && card.mcqOptions?.length) {
    const opts = card.mcqOptions.map((o) => keyPart(o.text)).join('|');
    return `${card.source || ''}::${deck}::mcq_text::${keyPart(card.front)}::${opts}`;
  }
  if (qt === 'mcq_image') {
    const opts = mcqImageKey(card);
    if (opts) {
      return `${card.source || ''}::${deck}::mcq_image::${keyPart(card.front)}::${opts}`;
    }
    return `${card.source || ''}::${deck}::mcq_image::${keyPart(card.front)}`;
  }
  if (qt === 'match_pairs') {
    const poolKey = matchPairsPoolKey(card);
    if (poolKey) {
      return `${card.source || ''}::${deck}::match_pairs::${poolKey}`;
    }
    const sig = matchPairsKey(card);
    if (sig) {
      return `${card.source || ''}::${deck}::match_pairs::${sig}`;
    }
    return `${card.source || ''}::${deck}::match_pairs::${keyPart(card.front)}`;
  }
  if (qt === 'word_bank') {
    const frontKey = normalizeWordBankFront(card.front);
    const wbKey = wordBankKey(card);
    if (frontKey) {
      // Include both prompt and word bank tokens to avoid mismatching similar prompts.
      return `${card.source || ''}::${deck}::word_bank::${frontKey}::${wbKey || 'no_bank'}`;
    }
  }
  if (qt === 'fill_in') {
    return fillInMatchKey(card);
  }
  if (qt === 'free_write') {
    return `${card.source || ''}::${deck}::free_write::${keyPart(card.front)}`;
  }
  return `${card.source || ''}::${deck}::${qt}::${keyPart(card.front)}::${keyPart(card.back)}`;
}

function queueMatchKey(card) {
  const qt = card.questionType || 'flashcard';
  const deck = keyPart(card.deckName);
  if (qt === 'mcq_text' && card.mcqOptions?.length) {
    const opts = card.mcqOptions.map((o) => keyPart(o.text)).join('|');
    return `${card.source || ''}::${deck}::mcq_text::${keyPart(card.front)}::${opts}`;
  }
  if (qt === 'mcq_image') {
    const opts = mcqImageKey(card);
    if (opts) {
      return `${card.source || ''}::${deck}::mcq_image::${keyPart(card.front)}::${opts}`;
    }
    return `${card.source || ''}::${deck}::mcq_image::${keyPart(card.front)}`;
  }
  if (qt === 'match_pairs') {
    const poolKey = matchPairsPoolKey(card);
    if (poolKey) {
      return `${card.source || ''}::${deck}::match_pairs::${poolKey}`;
    }
    const sig = matchPairsKey(card);
    if (sig) {
      return `${card.source || ''}::${deck}::match_pairs::${sig}`;
    }
    return `${card.source || ''}::${deck}::match_pairs::${keyPart(card.front)}`;
  }
  if (qt === 'word_bank') {
    const frontKey = normalizeWordBankFront(card.front);
    const wbKey = wordBankKey(card);
    if (frontKey) {
      return `${card.source || ''}::word_bank::${frontKey}::${wbKey || 'no_bank'}`;
    }
  }
  if (qt === 'fill_in') {
    return fillInMatchKey(card);
  }
  if (qt === 'free_write') {
    return `${card.source || ''}::${deck}::free_write::${keyPart(card.front)}`;
  }
  return `${card.source || ''}::${deck}::${qt}::${keyPart(card.front)}`;
}

async function prepareCardForSync(card) {
  let ready = { ...card };

  if (ready.questionType === 'match_pairs') {
    const pairs =
      ready.matchPairsDeck?.length >= 2
        ? ready.matchPairsDeck
        : ready.matchPairs?.length >= 2
          ? ready.matchPairs
          : null;
    if (pairs?.length >= 2) {
      ready.matchPairs = pairs.map((p) => ({
        front: String(p.front || '').trim(),
        back: String(p.back || '').trim(),
      })).filter((p) => p.front && p.back);
      if (!String(ready.back || '').trim() && ready.matchPairs.length >= 2) {
        ready.back = ready.matchPairs.map((p) => `${p.front} → ${p.back}`).join(', ');
      }
    }
  }

  if (ready.questionType === 'word_bank' && ready.wordBank?.length >= 2) {
    const back = String(ready.back || '').trim();
    if (!back || back === '?') {
      ready.back = ready.wordBank.map((w) => String(w).trim()).filter(Boolean).join(' ');
    }
  } else if (ready.wordBank?.length >= 2) {
    ready = { ...ready, questionType: 'word_bank' };
    const back = String(ready.back || '').trim();
    if (!back || back === '?') {
      ready.back = ready.wordBank.map((w) => String(w).trim()).filter(Boolean).join(' ');
    }
  }

  if (ready.questionType === 'mcq_image' && ready.mcqOptions?.length) {
    ready = { ...ready, mcqOptions: await embedMcqImageOptions(ready.mcqOptions) };
  }

  return ready;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForContentScript(tabId, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: 'LL_EXTENSION_PING' });
      if (response?.ok) return true;
    } catch {
      try {
        await chrome.scripting.executeScript({ target: { tabId }, files: ['content-app.js'] });
      } catch {
        // Tab may not allow injection yet.
      }
    }
    await sleep(300);
  }
  return false;
}

async function sendImportMessage(tabId, payload) {
  const message = { type: 'LL_EXTENSION_IMPORT', payload };
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      if (attempt > 0) {
        try {
          await chrome.scripting.executeScript({ target: { tabId }, files: ['content-app.js'] });
          await sleep(400);
        } catch {
          // ignore
        }
      }
      const response = await chrome.tabs.sendMessage(tabId, message);
      if (response) return response;
    } catch {
      await sleep(400 + attempt * 300);
    }
  }
  return null;
}

async function syncToApp() {
  const queue = await getQueue();
  const toSync = queue.filter((c) => !c.inApp);
  const inAppCount = queue.length - toSync.length;
  if (!toSync.length) {
    if (inAppCount > 0) {
      return {
        ok: false,
        error: `All ${inAppCount} queued card(s) are already in the app. Tap “Queue again” on a card to re-import.`,
      };
    }
    return { ok: false, error: 'Queue is empty. Capture from Duolingo, a dictionary, or add a card manually.' };
  }

  const settings = await getSettings();
  const appUrl = settings.appUrl || DEFAULT_APP_URL;
  const groups = groupQueue(toSync);

  let tab = await findAppTab();
  if (!tab?.id) {
    tab = await chrome.tabs.create({ url: appUrl, active: true });
    await waitForTabComplete(tab.id);
  } else {
    await chrome.tabs.update(tab.id, { active: true });
    await waitForTabComplete(tab.id);
  }

  const bridgeAlive = await waitForContentScript(tab.id);
  if (!bridgeAlive) {
    return {
      ok: false,
      error: 'Could not reach the Learn Languages tab. Open the app (npm run web) and try again.',
    };
  }

  let totalAdded = 0;
  let totalSkipped = 0;
  let totalUpdated = 0;
  let totalRejected = 0;
  const deckNames = [];
  const syncedCardKeys = new Set();
  const archiveEntries = [];
  const syncedRecordCards = [];

  for (const group of groups) {
    const preparedCards = await Promise.all(group.cards.map((q) => prepareCardForSync(q)));
    const payload = {
      deckName: group.deckName,
      language: group.language,
        skill: group.skill,
        lessonOrder: group.lessonOrder,
        source: group.source,
      cards: preparedCards.map((ready) => ({
            front: ready.front,
            back: ready.back,
            notes: ready.notes,
            tags: ready.tags,
            source: ready.source,
            questionType: ready.questionType,
            mcqOptions: ready.mcqOptions,
            correctOptionIndex: ready.correctOptionIndex,
            matchPairs: ready.matchPairs,
            matchPairsDeck: ready.matchPairsDeck,
            wordBank: ready.wordBank,
            deckName: ready.deckName,
            study: ready.study,
          })),
    };

    const response = await sendImportMessage(tab.id, payload);

    if (!response?.ok) {
      if (archiveEntries.length) {
        await appendToArchive(archiveEntries);
        const remaining = queue.filter((c) => c.inApp || !syncedCardKeys.has(cardKey(c)));
        await setQueue(remaining);
      }
      return {
        ok: false,
        error: response?.error || `Import failed for “${group.deckName}”. Is the web app running?`,
        added: totalAdded,
        updated: totalUpdated,
        rejected: totalRejected,
        skipped: totalSkipped,
        archived: archiveEntries.length,
        queueRemaining: queue.filter((c) => !syncedCardKeys.has(cardKey(c))).length,
      };
    }

    const outcomes = response.result?.outcomes || [];
    group.cards.forEach((card, index) => {
      const outcome = outcomes[index] || 'rejected';
      const prepared = preparedCards[index];
      const imported = outcome === 'added' || outcome === 'updated';
      archiveEntries.push(
        makeArchiveEntry(imported ? { ...card, ...prepared } : card, outcome, response.result?.deckName ?? group.deckName),
      );
      if (imported) {
        syncedCardKeys.add(cardKey(card));
        syncedRecordCards.push({ ...card, ...prepared, pendingCorrectAnswer: false });
      }
    });

    totalAdded += response.result?.added ?? 0;
    totalSkipped += response.result?.skipped ?? 0;
    totalUpdated += response.result?.updated ?? 0;
    totalRejected += response.result?.rejected ?? 0;
    deckNames.push(response.result?.deckName ?? group.deckName);
  }

  await appendToArchive(archiveEntries);

  if (syncedRecordCards.length) {
    await rememberSyncedCards(syncedRecordCards, deckNames.join(', '));
  }

  const remainingQueue = queue.filter((c) => c.inApp || !syncedCardKeys.has(cardKey(c)));
  await setQueue(remainingQueue);

  return {
    ok: true,
    added: totalAdded,
    updated: totalUpdated,
    rejected: totalRejected,
    skipped: totalSkipped,
    archived: archiveEntries.length,
    queueRemaining: remainingQueue.length,
    previouslySeen: inAppCount,
    deckName: deckNames.join(', '),
  };
}

function groupQueue(queue) {
  const groups = new Map();
  const duolingoLang = inferDuolingoCourseLanguage(queue);
  const duolingoDeckName = duolingoLang ? deckNameForSource('duolingo', duolingoLang) : '';

  for (const item of queue) {
    const source = item.source || 'manual';
    let deckName;
    if (source === 'duolingo' && duolingoDeckName) {
      deckName = duolingoDeckName;
    } else {
      deckName = item.deckName || deckNameForSource(source, item.language?.to);
    }
    const key = `${source}::${deckName}`;

    if (!groups.has(key)) {
      groups.set(key, {
        source,
        deckName,
        language:
          source === 'duolingo' && duolingoLang
            ? { from: normalizeLangCode(item.language?.from) || 'en', to: duolingoLang }
            : item.language,
        skill: item.skill,
        lessonOrder: item.study?.lessonOrder,
        cards: [],
      });
    }

    const group = groups.get(key);
    group.cards.push(item);
    if (source === 'duolingo' && duolingoLang) {
      group.language = { from: normalizeLangCode(item.language?.from) || 'en', to: duolingoLang };
    } else if (!group.language && item.language) {
      group.language = item.language;
    }
    if (!group.skill && (item.skill || item.study?.lesson)) {
      group.skill = item.skill || item.study?.lesson;
    }
    if (group.lessonOrder == null && item.study?.lessonOrder != null) {
      group.lessonOrder = item.study.lessonOrder;
    }
  }

  return [...groups.values()];
}

async function findAppTab() {
  const patterns = ['http://localhost:8085/*', 'http://127.0.0.1:8085/*'];
  const tabs = await chrome.tabs.query({ url: patterns });
  return tabs[0];
}

function waitForTabComplete(tabId) {
  return new Promise((resolve) => {
    const listener = (updatedTabId, info) => {
      if (updatedTabId === tabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        setTimeout(resolve, 1000);
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
    setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, 15000);
  });
}

async function injectDuolingoCapture(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: DUOLINGO_CAPTURE_SCRIPTS,
  });
}

async function duolingoTabHasCurrentBuild(tabId) {
  const expected = LL_DUOLINGO_CAPTURE_BUILD;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (build) => globalThis.__llDuolingoCaptureBuild === build,
      args: [expected],
    });
    return Boolean(injection?.result);
  } catch {
    return false;
  }
}

async function ensureDuolingoCaptureBuild() {
  const tabs = await chrome.tabs.query({
    url: ['https://www.duolingo.com/*', 'https://duolingo.com/*'],
  });

  for (const tab of tabs) {
    if (!tab.id) continue;
    if (await duolingoTabHasCurrentBuild(tab.id)) continue;
    try {
      await injectDuolingoCapture(tab.id);
    } catch {
      // Tab may be restricted or not ready for injection.
    }
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'll-duolingo') return;
  port.onMessage.addListener(() => {});
});

async function restoreBadgeFromStorage() {
  const queue = await getQueue();
  updateBadge(queue.length);
}

chrome.runtime.onStartup.addListener(() => {
  void restoreBadgeFromStorage();
  void ensureDuolingoCaptureBuild();
});

chrome.runtime.onInstalled.addListener((details) => {
  void restoreBadgeFromStorage();
  if (details.reason === 'install' || details.reason === 'update') {
    void ensureDuolingoCaptureBuild();
  }
});

void restoreBadgeFromStorage();

globalThis.LL_EXTENSION_SOURCE = EXTENSION_SOURCE;
