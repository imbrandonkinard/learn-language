/** Shared queue card rendering for popup and full-page queue viewer. */

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function studyBadges(item) {
  const s = item.study || {};
  const parts = [];
  if (s.language) parts.push(`<span class="badge">lang: ${escapeHtml(s.language)}</span>`);
  if (s.lesson) parts.push(`<span class="badge">${escapeHtml(s.lesson)}</span>`);
  if (s.activity) parts.push(`<span class="badge">${escapeHtml(s.activity)}</span>`);
  return parts.join('');
}

function formatCapturedAt(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return '';
  }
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

function hashMatchSeed(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function shuffleWithSeed(arr, seed) {
  const out = [...arr];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function shuffledMatchSides(pairs, seedKey) {
  const left = pairs.map((p, pairIndex) => ({ pairIndex, text: p.front }));
  const right = pairs.map((p, pairIndex) => ({ pairIndex, text: p.back }));
  return {
    left: shuffleWithSeed(left, hashMatchSeed(`${seedKey}:L`)),
    right: shuffleWithSeed(right, hashMatchSeed(`${seedKey}:R`)),
  };
}

function shuffledMatchSidesFromVocabulary(nativeWords, targetWords, seedKey) {
  const left = nativeWords.map((text) => ({ pairIndex: -1, text }));
  const right = targetWords.map((text) => ({ pairIndex: -1, text }));
  return {
    left: shuffleWithSeed(left, hashMatchSeed(`${seedKey}:L`)),
    right: shuffleWithSeed(right, hashMatchSeed(`${seedKey}:R`)),
  };
}

function matchPairsVocabulary(item) {
  const native = item?.matchPairsNativeWords || [];
  const target = item?.matchPairsTargetWords || [];
  if (native.length >= 2 && target.length >= 2) {
    return {
      native,
      target,
      expected:
        Number(item?.matchPairsExpected) >= 2
          ? Number(item.matchPairsExpected)
          : Math.max(native.length, target.length),
    };
  }
  return null;
}

function matchPairsExpectedTotal(item) {
  if (Number(item?.matchPairsExpected) >= 2) return Number(item.matchPairsExpected);
  const vocab = matchPairsVocabulary(item);
  if (vocab) return vocab.expected;
  const pool = matchPairsPool(item);
  return pool.length >= 2 ? pool.length : 0;
}

function matchPairsPracticeMode(item) {
  if (!item?.pendingCorrectAnswer) return false;
  const vocab = matchPairsVocabulary(item);
  if (!vocab) return false;
  return item.matchPairsAnswersKnown !== true;
}

function matchPairsPool(item) {
  if (!item.pendingCorrectAnswer) {
    if (item.matchPairsDeck?.length >= 2) return item.matchPairsDeck;
    return item.matchPairs || [];
  }
  if (item.matchPairsAnswersKnown === true && item.matchPairsDeck?.length >= 2) {
    return item.matchPairsDeck;
  }
  if (matchPairsPracticeMode(item)) return [];
  if (item.matchPairs?.length) return item.matchPairs;
  if (item.matchPairsDeck?.length >= 2) return item.matchPairsDeck;
  return [];
}

function isMatchPairsInteractive(item) {
  if (item.questionType !== 'match_pairs') return false;
  if (matchPairsPracticeMode(item)) return true;
  if (item.pendingCorrectAnswer) return false;
  return matchPairsPool(item).length >= 2;
}

function matchPairsPreview(item) {
  if (item.questionType !== 'match_pairs') return '';

  const total = matchPairsExpectedTotal(item);
  let confirmed = [];
  if (item.matchPairProgress?.pairs?.length) {
    confirmed = item.matchPairProgress.pairs;
  } else if (item.matchPairs?.length) {
    confirmed = item.matchPairs.map((p, i) => ({
      ...p,
      number: p.number ?? i + 1,
      pairIndex: p.pairIndex ?? i,
    }));
  }

  if (!confirmed.length) {
    if (item.pendingCorrectAnswer && total >= 2 && matchPairsVocabulary(item)) {
      return `<div class="match-pairs-preview"><p class="mcq-label">0 / ${total} pairs saved</p></div>`;
    }
    return '';
  }

  const rows = confirmed
    .map(
      (p) =>
        `<li><span class="match-pair-num">${escapeHtml(String(p.number ?? ''))}</span> ${escapeHtml(p.front)} ↔ ${escapeHtml(p.back)}</li>`,
    )
    .join('');
  const label =
    item.pendingCorrectAnswer && total > confirmed.length
      ? `${confirmed.length} / ${total} pairs saved`
      : `${confirmed.length} matching pair${confirmed.length === 1 ? '' : 's'}`;
  return `<div class="match-pairs-preview">
    <p class="mcq-label">${label}</p>
    <ul class="match-pairs-list">${rows}</ul>
  </div>`;
}

function escapeAttr(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
}

function queueEditableIsActive() {
  try {
    const active = document.activeElement;
    if (!active?.matches) return false;
    if (!active.matches('.fill-in-input, .free-write-input, .fill-in-queue input, .free-write-queue textarea')) {
      return false;
    }
    return Boolean(active.closest?.('.fill-in-queue, .free-write-queue, article.card'));
  } catch {
    return false;
  }
}

function userIsSelectingText() {
  try {
    if (queueEditableIsActive()) return true;
    const sel = window.getSelection?.();
    return !!(sel && !sel.isCollapsed && String(sel).trim().length > 0);
  } catch {
    return false;
  }
}

async function copyTextToClipboard(text) {
  const value = String(text || '');
  if (!value) return false;
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function buildCopyableField(className, text) {
  const value = String(text || '');
  if (!value) return '';
  return `<div class="copyable-field">
    <div class="${className} copyable-text">${escapeHtml(value)}</div>
    <button type="button" class="copy-text-btn" data-copy="${escapeAttr(value)}" title="Copy to clipboard" aria-label="Copy to clipboard">Copy</button>
  </div>`;
}

function formatQueueCardForCopy(item, { sources = {}, questionLabels = {} } = {}) {
  const lines = [];
  const front = String(item?.front || '').trim();
  if (front) lines.push(`Front: ${front}`);

  const back = String(item?.back || '').trim();
  const qt = item?.questionType || 'flashcard';

  if (qt === 'match_pairs') {
    const pairs = item.matchPairs?.length
      ? item.matchPairs
      : item.matchPairProgress?.pairs?.length
        ? item.matchPairProgress.pairs
        : [];
    if (pairs.length) {
      lines.push('Pairs:');
      for (const p of pairs) {
        const left = String(p?.front || '').trim();
        const right = String(p?.back || '').trim();
        if (left && right) lines.push(`  ${left} → ${right}`);
      }
    } else if (back) {
      lines.push(`Back: ${back}`);
    }
  } else if (isMcqSelectable(item)) {
    const opts =
      item.mcqOptions?.length >= 2
        ? item.mcqOptions
        : (item.mcqLabels || []).filter(Boolean).map((t) => ({ kind: 'text', text: String(t) }));
    const correctIdx = inferMcqCorrectIndex(item);
    if (opts.length >= 2) {
      lines.push('Options:');
      opts.forEach((opt, i) => {
        const label = mcqOptionLabel(opt, i);
        const mark = i === correctIdx ? ' ✓' : '';
        lines.push(`  ${i + 1}. ${label}${mark}`);
      });
    }
    if (correctIdx == null && back && back !== '?') {
      lines.push(`Answer: ${back}`);
    }
  } else if (qt === 'word_bank') {
    if (hasPersistedAnswer(item)) lines.push(`Answer: ${back}`);
    if (item.wordBank?.length >= 2) lines.push(`Word bank: ${item.wordBank.join(' | ')}`);
  } else if (qt === 'fill_in') {
    const template = String(item.fillInTemplate || back || '').trim();
    if (template) lines.push(`Template: ${template}`);
    const typed = String(item.fillInTypedWord || '').trim();
    if (typed && item.pendingCorrectAnswer) {
      const preview =
        fillInHelpers().composeFillInAnswer?.(template, typed) || typed;
      lines.push(`Typing: ${preview}`);
    }
    if (hasPersistedAnswer(item)) lines.push(`Answer: ${back}`);
  } else if (qt === 'free_write') {
    if (hasPersistedAnswer(item)) lines.push(`Answer: ${back}`);
  } else if (back && back !== '?') {
    lines.push(`Back: ${back}`);
  }

  const notes = String(item?.notes || '').trim();
  if (notes) lines.push(`Notes: ${notes.replace(/^Duolingo:\s*/i, '')}`);

  const srcLabel = sources[item.source]?.label || item.source || '';
  const qtLabel = questionLabels[item.questionType] || item.questionType || '';
  const deck = item.deckName || item.syncedDeckName || '';
  const meta = [srcLabel, qtLabel, deck].filter(Boolean).join(' · ');
  if (meta) lines.push(`— ${meta}`);

  return lines.join('\n').trim();
}

function attachCopyCardHandler(card, item, { sources = {}, questionLabels = {} } = {}) {
  const btn = card.querySelector('.copy-card-btn');
  if (!btn) return;
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const text = formatQueueCardForCopy(item, { sources, questionLabels });
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    const prev = btn.textContent;
    btn.textContent = ok ? 'Copied!' : 'Failed';
    setTimeout(() => {
      btn.textContent = prev;
    }, 1200);
  });
}

function attachCopyHandlers(root) {
  if (!root) return;
  root.querySelectorAll('.copy-text-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = btn.dataset.copy || '';
      const ok = await copyTextToClipboard(text);
      const prev = btn.textContent;
      btn.textContent = ok ? 'Copied!' : 'Failed';
      setTimeout(() => {
        btn.textContent = prev;
      }, 1200);
    });
  });
}

let queueRenderCallback = null;
let queueRenderDeferred = false;
let queueRenderHooksInstalled = false;
const STORAGE_QUEUE_KEY = 'll_card_queue';
const STORAGE_QUEUE_META_KEY = 'll_queue_meta';
const STORAGE_ARCHIVE_KEY = 'll_card_archive';

function queueRevision(meta) {
  if (!meta) return '0:0';
  return `${meta.updatedAt || 0}:${meta.count ?? 0}`;
}

function queueCardDomKey(item, index) {
  const qt = item?.questionType || 'flashcard';
  const parts = [
    item?.source || '',
    String(item?.deckName || '').trim().toLowerCase(),
    qt,
    String(item?.front || '').trim().toLowerCase(),
  ];
  if (qt === 'fill_in') {
    parts.push(String(item?.fillInTemplate || '').trim().toLowerCase());
  } else if (qt === 'word_bank' && item?.wordBank?.length) {
    parts.push(
      item.wordBank
        .map((w) => String(w || '').trim().toLowerCase())
        .sort()
        .join('|'),
    );
  } else if ((qt === 'mcq_text' || qt === 'mcq_image') && item?.mcqOptions?.length) {
    parts.push(
      item.mcqOptions
        .map((o) => String(o?.text || o?.label || '').trim().toLowerCase())
        .join('|'),
    );
  } else if (qt === 'match_pairs') {
    parts.push(String(item?.matchPairsExerciseKey || item?.front || '').trim().toLowerCase());
  }
  const base = parts.filter(Boolean).join('::') || `card:${index}`;
  return base;
}

function queueCardDomKeys(queue) {
  const seen = new Map();
  return (queue || []).map((item, index) => {
    const base = queueCardDomKey(item, index);
    const count = seen.get(base) || 0;
    seen.set(base, count + 1);
    return count > 0 ? `${base}::dup${count}` : base;
  });
}

function queueCardRenderSig(item) {
  if (fillInNeedsInput(item)) {
    return JSON.stringify({
      front: item?.front,
      questionType: item?.questionType,
      fillInTemplate: item?.fillInTemplate,
      fillInTypedWord: item?.fillInTypedWord,
      fillInDraftWord: item?.fillInDraftWord,
      pending: item?.pendingCorrectAnswer,
      inApp: item?.inApp,
    });
  }
  if (freeWriteNeedsInput(item)) {
    return JSON.stringify({
      front: item?.front,
      questionType: item?.questionType,
      freeWriteDraft: item?.freeWriteDraft,
      notes: item?.notes,
      pending: item?.pendingCorrectAnswer,
      inApp: item?.inApp,
    });
  }
  return JSON.stringify({
    front: item?.front,
    back: item?.back,
    pending: item?.pendingCorrectAnswer,
    inApp: item?.inApp,
    previouslySynced: item?.previouslySynced,
    notes: item?.notes,
    deckName: item?.deckName,
    syncedDeckName: item?.syncedDeckName,
    syncedAt: item?.syncedAt,
    lastSeenAt: item?.lastSeenAt,
    capturedAt: item?.capturedAt,
    questionType: item?.questionType,
    correctOptionIndex: item?.correctOptionIndex,
    mcqOptions: item?.mcqOptions,
    mcqLabels: item?.mcqLabels,
    mcqImageUrls: item?.mcqImageUrls,
    wordBank: item?.wordBank,
    wordBankProgress: item?.wordBankProgress,
    fillInTemplate: item?.fillInTemplate,
    fillInDraftWord: item?.fillInDraftWord,
    freeWriteDraft: item?.freeWriteDraft,
    matchPairs: item?.matchPairs,
    matchPairProgress: item?.matchPairProgress,
    matchPairsDeck: item?.matchPairsDeck,
    study: item?.study,
    lesson: item?.lesson,
    skill: item?.skill,
    tags: item?.tags,
  });
}

function queueContentSig(queue) {
  const keys = queueCardDomKeys(queue);
  return keys.map((key, i) => `${key}:${queueCardRenderSig(queue[i])}`).join('||');
}

function findScrollParent(el) {
  let node = el;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY)) return node;
    node = node.parentElement;
  }
  return document.scrollingElement || document.documentElement;
}

function queueCardLiveIndex(root, fallback = 0) {
  const card = root?.closest?.('article.card') || root;
  const n = Number(card?.dataset?.cardIndex);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

function archiveRevision(archive) {
  if (!archive?.length) return '0';
  const head = archive[0];
  return `${archive.length}:${head?.id || ''}:${head?.archivedAt || 0}`;
}

function loadQueueFromStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_QUEUE_KEY, STORAGE_QUEUE_META_KEY], (data) => {
      const queue = Array.isArray(data[STORAGE_QUEUE_KEY]) ? data[STORAGE_QUEUE_KEY] : [];
      const meta = data[STORAGE_QUEUE_META_KEY] || { count: queue.length, updatedAt: 0 };
      resolve({ queue, meta });
    });
  });
}

function loadArchiveFromStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_ARCHIVE_KEY, (data) => {
      const archive = Array.isArray(data[STORAGE_ARCHIVE_KEY]) ? data[STORAGE_ARCHIVE_KEY] : [];
      resolve(archive);
    });
  });
}

function renderQueueCards(container, queue, options) {
  if (!container) return false;

  if (!queue?.length) {
    if (!container.querySelector(':scope > article.card') && container.querySelector('.empty')) return false;
    container.replaceChildren();
    return true;
  }

  const scrollParent = findScrollParent(container);
  const scrollTop = scrollParent?.scrollTop ?? 0;

  const domKeys = queueCardDomKeys(queue);
  const existingByKey = new Map();
  for (const child of container.querySelectorAll(':scope > article.card')) {
    const key = child.dataset.cardKey;
    if (key) existingByKey.set(key, child);
  }

  const frag = document.createDocumentFragment();
  const usedKeys = new Set();
  let structureChanged = false;

  for (let index = 0; index < queue.length; index++) {
    const item = queue[index];
    const domKey = domKeys[index];
    const sig = queueCardRenderSig(item);
    usedKeys.add(domKey);

    let el = existingByKey.get(domKey);
    if (el && el.dataset.cardSig === sig) {
      if (el.dataset.cardIndex !== String(index)) {
        el.dataset.cardIndex = String(index);
      }
      frag.appendChild(el);
      continue;
    }

    el = buildQueueCardElement(item, index, {
      sources: options.sources,
      questionLabels: options.questionLabels,
      handlers: options.handlers,
    });
    el.dataset.cardKey = domKey;
    el.dataset.cardSig = sig;
    el.dataset.cardIndex = String(index);
    frag.appendChild(el);
    structureChanged = true;
  }

  for (const [key, el] of existingByKey) {
    if (!usedKeys.has(key)) {
      structureChanged = true;
      break;
    }
  }

  const currentKeys = [...container.querySelectorAll(':scope > article.card')].map((c) => c.dataset.cardKey);
  const orderSame =
    currentKeys.length === domKeys.length && currentKeys.every((key, i) => key === domKeys[i]);
  if (!structureChanged && orderSame) {
    return false;
  }

  container.replaceChildren(frag);
  if (scrollParent) scrollParent.scrollTop = scrollTop;
  return true;
}

function paintQueueList(container, queue, meta, options = {}) {
  const { sources = {}, questionLabels = {}, handlers, emptyHtml = '' } = options;
  if (!container) {
    return {
      revision: queueRevision(meta),
      contentSig: queueContentSig(queue || []),
      painted: false,
    };
  }

  if (!queue?.length) {
    const hasCards = container.querySelector(':scope > article.card');
    if (!hasCards && container.querySelector('.empty')) {
      container.classList.remove('queue-pending');
      container.classList.add('queue-ready');
      return {
        revision: queueRevision(meta),
        contentSig: queueContentSig([]),
        painted: false,
      };
    }
    container.replaceChildren();
    if (emptyHtml) container.innerHTML = emptyHtml;
  } else {
    renderQueueCards(container, queue, { sources, questionLabels, handlers });
  }

  container.classList.remove('queue-pending');
  container.classList.add('queue-ready');
  return {
    revision: queueRevision(meta),
    contentSig: queueContentSig(queue || []),
    painted: true,
  };
}

function paintArchiveList(container, archive, options = {}) {
  const { sources = {}, questionLabels = {}, handlers, emptyHtml = '', limit = 40 } = options;
  if (!container) {
    return { revision: archiveRevision(archive), painted: false };
  }

  container.classList.remove('queue-pending');
  container.classList.add('queue-ready');

  if (!archive?.length) {
    container.replaceChildren();
    if (emptyHtml) container.innerHTML = emptyHtml;
    return { revision: archiveRevision(archive), painted: true };
  }

  const revision = archiveRevision(archive);
  const frag = document.createDocumentFragment();
  const slice = limit > 0 ? archive.slice(0, limit) : archive;
  slice.forEach((entry, index) => {
    frag.appendChild(buildArchiveCardElement(entry, index, { sources, questionLabels, handlers }));
  });
  container.replaceChildren(frag);

  if (limit > 0 && archive.length > limit) {
    const more = document.createElement('p');
    more.className = 'hint';
    more.textContent = `Showing ${limit} of ${archive.length}. Open full archive for the complete list.`;
    container.appendChild(more);
  }

  return { revision, painted: true };
}

function waitForQueueBootstrap(timeoutMs = 120) {
  if (window.__LL_BOOTSTRAP__?.ready) {
    return Promise.resolve(window.__LL_BOOTSTRAP__);
  }
  return new Promise((resolve) => {
    const finish = () => resolve(window.__LL_BOOTSTRAP__?.ready ? window.__LL_BOOTSTRAP__ : null);
    window.addEventListener('ll-bootstrap-ready', finish, { once: true });
    setTimeout(finish, timeoutMs);
  });
}

function setQueueRenderCallback(fn) {
  queueRenderCallback = typeof fn === 'function' ? fn : null;
}

function requestQueueRender() {
  if (userIsSelectingText()) {
    queueRenderDeferred = true;
    return;
  }
  queueRenderDeferred = false;
  queueRenderCallback?.();
}

function flushDeferredQueueRender() {
  if (!queueRenderDeferred || userIsSelectingText()) return;
  queueRenderDeferred = false;
  queueRenderCallback?.();
}

function installQueueRenderHooks() {
  if (queueRenderHooksInstalled || typeof document === 'undefined') return;
  queueRenderHooksInstalled = true;
  document.addEventListener('mouseup', () => setTimeout(flushDeferredQueueRender, 0));
  document.addEventListener('keyup', () => setTimeout(flushDeferredQueueRender, 0));
  document.addEventListener('selectionchange', () => {
    if (queueRenderDeferred) setTimeout(flushDeferredQueueRender, 80);
  });
}

installQueueRenderHooks();

function matchPairTokenKey(side, colIdx) {
  return `${side}:${colIdx}`;
}

function matchPairsPairDeckKey(front, back) {
  if (LL_MATCH_PAIRS_HELPERS?.pairDeckKey) {
    return LL_MATCH_PAIRS_HELPERS.pairDeckKey(front, back);
  }
  return `${String(front || '').trim()}::${String(back || '').trim()}`;
}

function matchPairsLookupKeyForItem(item) {
  if (LL_MATCH_PAIRS_HELPERS?.matchPairsLookupKey) {
    return LL_MATCH_PAIRS_HELPERS.matchPairsLookupKey(item);
  }
  return '';
}

function normalizeMatchPairText(text) {
  if (LL_MATCH_PAIRS_HELPERS?.normalizeMatchToken) {
    return LL_MATCH_PAIRS_HELPERS.normalizeMatchToken(text);
  }
  return String(text || '').trim().toLowerCase();
}

function buildMatchPairsQueueHtml(item, index) {
  if (!isMatchPairsInteractive(item)) return '';
  const vocab = matchPairsPracticeMode(item) ? matchPairsVocabulary(item) : null;
  const seedKey = `${item.front || ''}:${item.capturedAt || index}`;
  const total = matchPairsExpectedTotal(item);
  const { left, right } = vocab
    ? shuffledMatchSidesFromVocabulary(vocab.native, vocab.target, seedKey)
    : shuffledMatchSides(matchPairsPool(item), seedKey);
  const renderToken = (side, entry, colIdx) =>
    `<button type="button" class="match-pairs-token" data-side="${side}" data-col-idx="${colIdx}" data-pair-idx="${entry.pairIndex}" data-token-text="${escapeAttr(entry.text)}">
      <span class="match-pairs-token-inner">
        <span class="match-pairs-num" hidden aria-hidden="true"></span>
        <span class="match-pairs-label">${escapeHtml(entry.text)}</span>
      </span>
    </button>`;

  const renderCol = (side, items) => items.map((entry, i) => renderToken(side, entry, i)).join('');
  const lookupKey = matchPairsLookupKeyForItem(item);

  return `<div class="match-pairs-queue" data-index="${index}" data-lookup-key="${escapeAttr(lookupKey)}" data-free-match="${item.pendingCorrectAnswer ? '1' : '0'}">
    <p class="mcq-label">Match pairs — tap English then target; tap a numbered word to undo</p>
    <div class="match-pairs-columns">
      <div class="match-pairs-column">
        <p class="match-pairs-col-label">English</p>
        ${renderCol('left', left)}
      </div>
      <div class="match-pairs-column">
        <p class="match-pairs-col-label">Target</p>
        ${renderCol('right', right)}
      </div>
    </div>
    <div class="match-pairs-saved" hidden>
      <p class="mcq-label match-pairs-saved-label">Saved pairs</p>
      <ul class="match-pairs-list match-pairs-saved-list"></ul>
    </div>
    <p class="match-pairs-progress">${item.matchPairProgress?.pairs?.length ?? 0} / ${total} paired</p>
  </div>`;
}

function attachMatchPairsQueueHandlers(wrap, index, item, handlers) {
  if (!wrap || typeof wrap.querySelector !== 'function') return;
  const practiceMode = matchPairsPracticeMode(item);
  const pool = practiceMode ? [] : matchPairsPool(item);
  const total = matchPairsExpectedTotal(item);
  const lookupKey = wrap.dataset.lookupKey || matchPairsLookupKeyForItem(item);
  const freeMatch = wrap.dataset.freeMatch === '1' || item.pendingCorrectAnswer === true;
  const progress = item.matchPairProgress || { pairs: [] };
  const validDeckPairs = practiceMode
    ? null
    : new Set(pool.map((p) => matchPairsPairDeckKey(p.front, p.back)));
  const keepPair = (p) =>
    !validDeckPairs || validDeckPairs.has(matchPairsPairDeckKey(p.front, p.back));
  const userPairs = progress.pairs.filter(keepPair).slice(0, total).map((p) => ({ ...p }));
  const tokenNumbers = new Map();
  const pairedKeys = new Set();
  let nextNumber = userPairs.reduce((max, p) => Math.max(max, Number(p.number) || 0), 0) + 1;
  if (!Number.isFinite(nextNumber) || nextNumber < 1) nextNumber = 1;

  let selected = null;
  let wrongFlash = null;
  let persistChain = Promise.resolve();
  let saveRevision = Number(item.matchPairProgress?.revision) || 0;
  const progressEl = wrap.querySelector('.match-pairs-progress');
  const savedWrap = wrap.querySelector('.match-pairs-saved');
  const savedList = wrap.querySelector('.match-pairs-saved-list');
  const savedLabel = wrap.querySelector('.match-pairs-saved-label');
  const tokens = [...wrap.querySelectorAll('.match-pairs-token')];

  function tokenLabel(btn) {
    return btn.dataset.tokenText || btn.querySelector('.match-pairs-label')?.textContent?.trim() || '';
  }

  function renumberAll() {
    tokenNumbers.clear();
    pairedKeys.clear();
    userPairs.forEach((p, i) => {
      const n = i + 1;
      p.number = n;
      if (p.leftKey) {
        tokenNumbers.set(p.leftKey, n);
        pairedKeys.add(p.leftKey);
      }
      if (p.rightKey) {
        tokenNumbers.set(p.rightKey, n);
        pairedKeys.add(p.rightKey);
      }
    });
    nextNumber = userPairs.length + 1;
  }

  function restoreProgress() {
    tokenNumbers.clear();
    pairedKeys.clear();
    for (const p of userPairs) {
      if (p.leftKey && p.rightKey) {
        tokenNumbers.set(p.leftKey, p.number);
        tokenNumbers.set(p.rightKey, p.number);
        pairedKeys.add(p.leftKey);
        pairedKeys.add(p.rightKey);
        continue;
      }
      tokens.forEach((btn) => {
        const side = btn.dataset.side;
        const colIdx = Number(btn.dataset.colIdx);
        const key = matchPairTokenKey(side, colIdx);
        const text = tokenLabel(btn);
        const matches =
          (side === 'left' && normalizeMatchPairText(text) === normalizeMatchPairText(p.front)) ||
          (side === 'right' && normalizeMatchPairText(text) === normalizeMatchPairText(p.back));
        if (matches && p.number != null) {
          tokenNumbers.set(key, p.number);
          pairedKeys.add(key);
          if (side === 'left') p.leftKey = key;
          if (side === 'right') p.rightKey = key;
        }
      });
    }
  }
  restoreProgress();

  function syncProgressToStorage() {
    saveRevision += 1;
    const confirmedPairs = userPairs.map(({ front, back }) => ({ front, back }));
    const progressPatch = {
      matchPairProgress: {
        revision: saveRevision,
        pairs: userPairs.map((p) => ({
          number: p.number,
          front: p.front,
          back: p.back,
          pairIndex: p.pairIndex,
          leftKey: p.leftKey,
          rightKey: p.rightKey,
        })),
      },
      matchPairs: confirmedPairs,
      back: confirmedPairs.length
        ? confirmedPairs.map(({ front, back }) => `${front} → ${back}`).join(', ')
        : '?',
      pendingCorrectAnswer: userPairs.length < total,
    };
    if (handlers.onMatchPairsMatch) {
      persistChain = persistChain.then(() =>
        handlers.onMatchPairsMatch(
          queueCardLiveIndex(wrap, index),
          progressPatch,
          userPairs.length,
          total,
          lookupKey,
        ),
      );
    }
  }

  function renderSavedPairs() {
    if (!savedWrap || !savedList) return;
    if (!userPairs.length) {
      savedWrap.hidden = true;
      savedList.innerHTML = '';
      return;
    }
    savedWrap.hidden = false;
    if (savedLabel) {
      savedLabel.textContent =
        userPairs.length < total ? `${userPairs.length} / ${total} pairs saved` : 'All pairs saved';
    }
    savedList.innerHTML = userPairs
      .map(
        (p) =>
          `<li><span class="match-pair-num">${escapeHtml(String(p.number ?? ''))}</span> ${escapeHtml(p.front)} ↔ ${escapeHtml(p.back)}</li>`,
      )
      .join('');
  }

  function renderProgress() {
    if (progressEl) {
      progressEl.textContent = `${userPairs.length} / ${total} paired`;
    }
    renderSavedPairs();
    tokens.forEach((btn) => {
      const colIdx = Number(btn.dataset.colIdx);
      const side = btn.dataset.side;
      const key = matchPairTokenKey(side, colIdx);
      const isPaired = pairedKeys.has(key);
      const isSelected = selected?.key === key;
      const isWrong = wrongFlash?.key === key;
      const numEl = btn.querySelector('.match-pairs-num');
      const num = tokenNumbers.get(key);

      btn.disabled = false;
      btn.classList.toggle('matched', isPaired);
      btn.classList.toggle('selected', isSelected);
      btn.classList.toggle('wrong', isWrong);

      if (numEl) {
        if (num != null) {
          numEl.textContent = String(num);
          numEl.hidden = false;
        } else {
          numEl.textContent = '';
          numEl.hidden = true;
        }
      }
    });
  }

  function persistMatch(number, front, back, pairIndex, leftKey, rightKey) {
    const entry = { number, front, back, pairIndex, leftKey, rightKey };
    userPairs.push(entry);
    syncProgressToStorage();

    if (userPairs.length >= total && handlers.onMatchPairsComplete) {
      const finalPairs = userPairs.map(({ front: f, back: b }) => ({ front: f, back: b }));
      persistChain = persistChain.then(() =>
        handlers.onMatchPairsComplete(
          queueCardLiveIndex(wrap, index),
          {
            matchPairProgress: {
              revision: saveRevision,
              pairs: userPairs.map((p) => ({ ...p })),
            },
            matchPairs: finalPairs,
            matchPairsDeck: pool.map((p) => ({ front: p.front, back: p.back })),
            back: finalPairs.map(({ front: f, back: b }) => `${f} → ${b}`).join(', '),
            pendingCorrectAnswer: false,
          },
          lookupKey,
        ),
      );
    }
  }

  function unpairAtKey(key) {
    const num = tokenNumbers.get(key);
    if (num == null) return;
    const idx = userPairs.findIndex((p) => p.number === num);
    if (idx >= 0) userPairs.splice(idx, 1);
    selected = null;
    renumberAll();
    renderProgress();
    syncProgressToStorage();
  }

  function resolveDeckPair(front, back) {
    const key = matchPairsPairDeckKey(front, back);
    const found = pool.find((p) => matchPairsPairDeckKey(p.front, p.back) === key);
    if (!found) return { front, back, pairIndex: -1 };
    return {
      front: found.front,
      back: found.back,
      pairIndex: pool.indexOf(found),
    };
  }

  function assignPair(leftBtn, rightBtn) {
    const number = nextNumber;
    const leftKey = matchPairTokenKey('left', Number(leftBtn.dataset.colIdx));
    const rightKey = matchPairTokenKey('right', Number(rightBtn.dataset.colIdx));

    let front = tokenLabel(leftBtn);
    let back = tokenLabel(rightBtn);
    let pairIndex;
    if (practiceMode) {
      const frontKey = normalizeMatchPairText(front);
      const backKey = normalizeMatchPairText(back);
      if (userPairs.some((p) => normalizeMatchPairText(p.front) === frontKey)) return false;
      if (userPairs.some((p) => normalizeMatchPairText(p.back) === backKey)) return false;
      pairIndex = -1;
    } else if (freeMatch) {
      const resolved = resolveDeckPair(front, back);
      if (resolved.pairIndex < 0) return false;
      const pairKey = matchPairsPairDeckKey(resolved.front, resolved.back);
      if (userPairs.some((p) => matchPairsPairDeckKey(p.front, p.back) === pairKey)) return false;
      front = resolved.front;
      back = resolved.back;
      pairIndex = resolved.pairIndex;
    } else {
      pairIndex = Number(leftBtn.dataset.pairIdx);
    }

    nextNumber += 1;
    tokenNumbers.set(leftKey, number);
    tokenNumbers.set(rightKey, number);
    pairedKeys.add(leftKey);
    pairedKeys.add(rightKey);
    persistMatch(number, front, back, pairIndex, leftKey, rightKey);
    return true;
  }

  function flashWrong(key) {
    wrongFlash = { key };
    renderProgress();
    setTimeout(() => {
      wrongFlash = null;
      renderProgress();
    }, 500);
  }

  tokens.forEach((btn) => {
    let pointerDown = null;
    btn.addEventListener('mousedown', (e) => {
      pointerDown = { x: e.clientX, y: e.clientY };
    });
    btn.addEventListener('click', (e) => {
      if (userIsSelectingText()) return;
      if (
        pointerDown &&
        (Math.abs(e.clientX - pointerDown.x) > 4 || Math.abs(e.clientY - pointerDown.y) > 4)
      ) {
        return;
      }
      const side = btn.dataset.side;
      const colIdx = Number(btn.dataset.colIdx);
      const key = matchPairTokenKey(side, colIdx);

      if (pairedKeys.has(key)) {
        unpairAtKey(key);
        return;
      }

      if (!selected) {
        selected = { side, colIdx, key, btn };
        renderProgress();
        return;
      }

      if (selected.key === key) {
        selected = null;
        renderProgress();
        return;
      }

      if (selected.side === side) {
        selected = { side, colIdx, key, btn };
        renderProgress();
        return;
      }

      const leftBtn = side === 'left' ? btn : selected.btn;
      const rightBtn = side === 'right' ? btn : selected.btn;
      const leftPairIdx = Number(leftBtn.dataset.pairIdx);
      const rightPairIdx = Number(rightBtn.dataset.pairIdx);
      const isCorrect = leftPairIdx === rightPairIdx;
      const attemptKey = selected.key;
      selected = null;

      if (freeMatch || isCorrect) {
        if (!assignPair(leftBtn, rightBtn)) {
          flashWrong(attemptKey);
          return;
        }
        renderProgress();
        return;
      }

      flashWrong(attemptKey);
    });
  });

  renderProgress();
}

function isKnownAnswerBack(back) {
  const t = String(back || '').trim();
  return Boolean(t && t !== '?');
}

function hasPersistedAnswer(item) {
  if (item?.questionType === 'fill_in' && item.pendingCorrectAnswer === true) return false;
  const back = String(item?.back || '').trim();
  if (!isKnownAnswerBack(back)) return false;
  if (item?.questionType === 'fill_in' && /\[___\]|___/.test(back)) return false;
  return true;
}

function wordBankNeedsBuilder(item) {
  if (item.inApp) return false;
  if (item.questionType === 'free_write' || item.questionType === 'fill_in') return false;
  if (hasPersistedAnswer(item)) return false;
  if (!Array.isArray(item.wordBank) || item.wordBank.length < 2) return false;
  return true;
}

function wordBankPreview(item) {
  if (!item.wordBank?.length) return '';
  if (wordBankNeedsBuilder(item)) return '';
  const instruction = String(item.notes || '')
    .replace(/^Duolingo:\s*/i, '')
    .trim();
  const showChips = item.wordBank?.length >= 2 && !item.pendingCorrectAnswer;
  const chips = showChips
    ? `<div class="word-bank-tap-chips word-bank-static">
          ${item.wordBank
            .map((w) => `<span class="word-bank-chip-static">${escapeHtml(w)}</span>`)
            .join('')}
        </div>`
    : '';
  if (!instruction && !chips) return '';
  return `<div class="word-bank-preview">
    ${instruction ? `<p class="mcq-label">${escapeHtml(instruction)}</p>` : ''}
    ${chips ? `<p class="mcq-label">Word bank</p>${chips}` : ''}
  </div>`;
}

function buildWordBankQueueHtml(item, index) {
  // Some "Write this in English" cards can arrive with a word bank but without `questionType === 'word_bank'`.
  // Still allow the user to build/save the answer from the token bank.
  if (!wordBankNeedsBuilder(item)) return '';
  return `<div class="word-bank-queue" data-index="${index}">
    <p class="mcq-label">Build answer (tap words in order)</p>
    <div class="word-bank-answer-strip">Tap words below…</div>
    <div class="word-bank-tap-chips">
      ${item.wordBank
        .map(
          (w, i) =>
            `<button type="button" class="word-bank-tap" data-bank-idx="${i}">${escapeHtml(w)}</button>`,
        )
        .join('')}
    </div>
    <div class="word-bank-queue-actions">
      <button type="button" class="word-bank-undo secondary">Undo</button>
      <button type="button" class="word-bank-save">Save answer</button>
    </div>
  </div>`;
}

function attachWordBankQueueHandlers(wrap, index, item, handlers) {
  const bank = item.wordBank || [];
  const savedPicked = Array.isArray(item.wordBankProgress?.picked) ? item.wordBankProgress.picked : [];
  const picked = savedPicked
    .map((i) => Number(i))
    .filter((i) => Number.isInteger(i) && i >= 0 && i < bank.length);
  const answerEl = wrap.querySelector('.word-bank-answer-strip');
  const chips = [...wrap.querySelectorAll('.word-bank-tap')];

  function builtAnswer() {
    return picked.map((i) => bank[i]).join(' ').trim();
  }

  function render() {
    const built = builtAnswer();
    if (answerEl) answerEl.textContent = built || 'Tap words below…';
    chips.forEach((chip) => {
      const i = Number(chip.dataset.bankIdx);
      const used = picked.includes(i);
      chip.disabled = used;
      chip.classList.toggle('used', used);
    });
  }

  function persistProgress() {
    if (!handlers?.onWordBankProgress) return;
    handlers.onWordBankProgress(queueCardLiveIndex(wrap, index), {
      wordBankProgress: { picked: [...picked] },
      pendingCorrectAnswer: true,
    });
  }

  chips.forEach((chip) => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const i = Number(chip.dataset.bankIdx);
      if (Number.isNaN(i) || picked.includes(i) || chip.disabled) return;
      picked.push(i);
      render();
      persistProgress();
    });
  });

  wrap.querySelector('.word-bank-undo')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    picked.pop();
    render();
    persistProgress();
  });

  wrap.querySelector('.word-bank-save')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const back = builtAnswer();
    if (!back) return;
    if (!handlers?.onWordBankSave) return;
    handlers.onWordBankSave(queueCardLiveIndex(wrap, index), back);
  });

  render();
}

function fillInHelpers() {
  return globalThis.LL_FILL_IN_HELPERS || {};
}

function fillInNeedsInput(item) {
  if (item.inApp) return false;
  if (item.questionType !== 'fill_in') return false;
  if (hasPersistedAnswer(item)) return false;
  const template = String(item.fillInTemplate || item.back || '').trim();
  return fillInHelpers().fillInNeedsBlank?.(template) === true || item.pendingCorrectAnswer === true;
}

function buildFillInQueueHtml(item, index) {
  if (!fillInNeedsInput(item)) return '';
  const template = String(item.fillInTemplate || item.back || '').trim();
  const split = fillInHelpers().splitFillInTemplate?.(template) || {
    before: '',
    after: template,
    hasBlank: false,
  };
  const draft = String(item.fillInDraftWord || item.fillInTypedWord || '').trim();
  const inlineBlank = split.hasBlank
    ? `<span class="fill-in-inline">
        ${split.before ? `<span class="fill-in-part">${escapeHtml(split.before)}</span>` : ''}
        <input type="text" class="fill-in-input" placeholder="?" value="${escapeHtml(draft)}" aria-label="Missing word" />
        ${split.after ? `<span class="fill-in-part">${escapeHtml(split.after)}</span>` : ''}
      </span>`
    : `<input type="text" class="fill-in-input fill-in-input-standalone" placeholder="Missing word" value="${escapeHtml(draft)}" aria-label="Missing word" />`;
  return `<div class="fill-in-queue" data-index="${index}">
    <p class="mcq-label">Type the missing word</p>
    ${inlineBlank}
    <div class="fill-in-queue-actions">
      <button type="button" class="fill-in-save">Save answer</button>
    </div>
  </div>`;
}

function attachFillInQueueHandlers(wrap, index, item, handlers) {
  const template = String(item.fillInTemplate || item.back || '').trim();
  const input = wrap.querySelector('.fill-in-input');
  if (!input) return;

  let draftTimer = null;
  input.addEventListener('input', () => {
    if (!handlers?.onFillInDraft) return;
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      handlers.onFillInDraft(queueCardLiveIndex(wrap, index), String(input.value || ''));
    }, 200);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      wrap.querySelector('.fill-in-save')?.click();
    }
  });

  wrap.querySelector('.fill-in-save')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const word = String(input.value || '').trim();
    if (!word) return;
    const back = fillInHelpers().composeFillInAnswer?.(template, word) || word;
    if (!handlers?.onFillInSave) return;
    handlers.onFillInSave(queueCardLiveIndex(wrap, index), back);
  });
}

function freeWriteNeedsInput(item) {
  if (item.inApp) return false;
  if (item.questionType !== 'free_write') return false;
  if (hasPersistedAnswer(item)) return false;
  return true;
}

function buildFreeWriteQueueHtml(item, index) {
  if (!freeWriteNeedsInput(item)) return '';
  const draft = String(item.freeWriteDraft || '').trim();
  const placeholder =
    String(item.notes || '')
      .replace(/^Duolingo:\s*/i, '')
      .trim() || 'Type translation';
  return `<div class="free-write-queue" data-index="${index}">
    <p class="mcq-label">${escapeHtml(placeholder)}</p>
    <textarea class="free-write-input" rows="2" placeholder="Type your answer…" aria-label="Translation answer">${escapeHtml(draft)}</textarea>
    <div class="free-write-queue-actions">
      <button type="button" class="free-write-save">Save answer</button>
    </div>
  </div>`;
}

function attachFreeWriteQueueHandlers(wrap, index, item, handlers) {
  const input = wrap.querySelector('.free-write-input');
  if (!input) return;

  let draftTimer = null;
  input.addEventListener('input', () => {
    if (!handlers?.onFreeWriteDraft) return;
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      handlers.onFreeWriteDraft(queueCardLiveIndex(wrap, index), String(input.value || ''));
    }, 200);
  });

  wrap.querySelector('.free-write-save')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const back = String(input.value || '').trim();
    if (!back) return;
    if (!handlers?.onFreeWriteSave) return;
    handlers.onFreeWriteSave(queueCardLiveIndex(wrap, index), back);
  });
}

function mcqOptionLabel(opt, i) {
  if (!opt) return `Option ${i + 1}`;
  if (opt.kind === 'text') return opt.text?.trim() || `Option ${i + 1}`;
  return opt.label?.trim() || `Option ${i + 1}`;
}

function isMcqSelectable(item) {
  return (
    (item.questionType === 'mcq_text' || item.questionType === 'mcq_image') &&
    (item.mcqOptions?.length >= 2 || item.mcqLabels?.length >= 2 || item.mcqImageUrls?.length >= 2)
  );
}

function cardHasStoredAnswer(item) {
  if (hasPersistedAnswer(item)) return true;
  if (isMcqSelectable(item) && item.correctOptionIndex != null && item.pendingCorrectAnswer === false) {
    return true;
  }
  if (item.questionType === 'match_pairs' && item.matchPairs?.length >= 2 && item.pendingCorrectAnswer === false) {
    return true;
  }
  return false;
}

function mcqImageThumbHtml(opt) {
  if (opt?.kind !== 'image') return '';
  const src = opt.image?.dataUrl || opt.sourceUrl || '';
  if (!src) return '';
  return `<img class="mcq-queue-thumb" src="${escapeHtml(src)}" alt="" />`;
}

function inferMcqCorrectIndex(item) {
  if (globalThis.LL_MCQ_HELPERS?.inferMcqCorrectIndex) {
    return globalThis.LL_MCQ_HELPERS.inferMcqCorrectIndex(item);
  }
  if (item.pendingCorrectAnswer) return null;
  if (item.correctOptionIndex != null && item.correctOptionIndex >= 0) return item.correctOptionIndex;
  const back = String(item.back || '').trim().toLowerCase();
  if (!back || back === '?') return null;
  const idx = (item.mcqOptions || []).findIndex((o) => {
    const label = (o?.text || o?.label || '').trim().toLowerCase();
    return label && label === back;
  });
  return idx >= 0 ? idx : null;
}

function buildMcqQueueHtml(item, index, { readonly = false } = {}) {
  if (!isMcqSelectable(item)) return '';
  const label = readonly ? 'Answer in your app' : 'Correct answer';
  const readonlyClass = readonly ? ' mcq-queue-readonly' : '';
  const correctIdx = inferMcqCorrectIndex(item);
  const opts =
    item.mcqOptions?.length >= 2
      ? item.mcqOptions
      : item.mcqImageUrls?.length >= 2
        ? item.mcqImageUrls.map((url, i) => ({
            kind: 'image',
            label: item.mcqLabels?.[i] || `Option ${i + 1}`,
            sourceUrl: url,
            image: undefined,
          }))
        : (item.mcqLabels || []).filter(Boolean).map((t) => ({ kind: 'text', text: String(t) }));
  return `<div class="mcq-queue${readonlyClass}" data-index="${index}">
    <p class="mcq-label">${label}</p>
    ${opts
      .map((opt, i) => {
        const optLabel = mcqOptionLabel(opt, i);
        const thumb = opt.kind === 'image' ? mcqImageThumbHtml(opt) : '';
        const checked = correctIdx === i;
        return `
      <label class="mcq-queue-row mcq-queue-row-${opt.kind || 'text'}${checked && readonly ? ' mcq-queue-correct' : ''}">
        <input type="radio" name="queue-mcq-${index}" value="${i}" ${checked ? 'checked' : ''} ${
          readonly ? 'disabled' : ''
        } />
        ${thumb}
        <span>${escapeHtml(optLabel)}</span>
      </label>`;
      })
      .join('')}
  </div>`;
}

function buildQueueCardElement(item, index, { sources = {}, questionLabels = {}, handlers } = {}) {
  const card = document.createElement('article');
  card.className = item.inApp ? 'card card-in-app' : 'card';
  card.dataset.cardIndex = String(index);
  const srcLabel = sources[item.source]?.label || item.source || 'Unknown';
  const qtLabel = questionLabels[item.questionType] || item.questionType || 'Flashcard';
  const studyHtml = studyBadges(item);
  const captured = formatCapturedAt(item.capturedAt);
  const capturedHtml = captured ? `<span class="badge captured-at">Saved ${escapeHtml(captured)}</span>` : '';
  const inAppDeck = item.syncedDeckName || item.deckName || '';
  const inAppHtml = item.inApp
    ? `<span class="badge badge-in-app" title="Already in your app">In app${inAppDeck ? ` · ${escapeHtml(inAppDeck)}` : ''}</span>`
    : '';
  const seenHtml =
    item.inApp && item.lastSeenAt
      ? `<span class="badge captured-at">Seen again ${escapeHtml(formatCapturedAt(item.lastSeenAt))}</span>`
      : '';

  const pending =
    !item.inApp &&
    item.pendingCorrectAnswer &&
    !hasPersistedAnswer(item) &&
    (isMcqSelectable(item) || wordBankNeedsBuilder(item) || fillInNeedsInput(item) || freeWriteNeedsInput(item) || isMatchPairsInteractive(item))
      ? '<p class="pending">Answer on Duolingo and click <b>Pull answer</b>, or complete the exercise below.</p>'
      : '';

  const inAppHasMcq =
    item.inApp && isMcqSelectable(item) && (inferMcqCorrectIndex(item) != null || isKnownAnswerBack(item.back));
  const mcqHtml = item.inApp
    ? inAppHasMcq
      ? buildMcqQueueHtml(item, index, { readonly: true })
      : ''
    : buildMcqQueueHtml(item, index);
  const wordBankHtml = !item.inApp && wordBankNeedsBuilder(item) ? buildWordBankQueueHtml(item, index) : '';
  const fillInHtml = !item.inApp && fillInNeedsInput(item) ? buildFillInQueueHtml(item, index) : '';
  const freeWriteHtml = !item.inApp && freeWriteNeedsInput(item) ? buildFreeWriteQueueHtml(item, index) : '';
  const matchPairsHtml = item.inApp ? '' : buildMatchPairsQueueHtml(item, index);

  const pullMarkup =
    !item.inApp &&
    item.pendingCorrectAnswer &&
    !hasPersistedAnswer(item) &&
    (isMcqSelectable(item) || wordBankNeedsBuilder(item) || fillInNeedsInput(item) || freeWriteNeedsInput(item) || isMatchPairsInteractive(item))
      ? `<button type="button" class="pull-answer" data-index="${index}">Pull answer from Duolingo</button>`
      : '';

  const showBack = (() => {
    const backTrim = String(item.back || '').trim();
    if (item.questionType === 'match_pairs' && item.pendingCorrectAnswer) return false;
    if (isMcqSelectable(item)) return false;
    if (item.questionType === 'word_bank' || item.questionType === 'free_write' || item.questionType === 'fill_in') {
      return hasPersistedAnswer(item);
    }
    if (!backTrim || backTrim === '?') return Boolean(backTrim);
    return true;
  })();
  const backHtml = showBack ? buildCopyableField('card-back', item.back) : '';
  const fillInTypingHtml = (() => {
    if (item.questionType !== 'fill_in' || !item.pendingCorrectAnswer) return '';
    const typed = String(item.fillInTypedWord || '').trim();
    if (!typed) return '';
    const template = String(item.fillInTemplate || item.back || '').trim();
    const preview = fillInHelpers().composeFillInAnswer?.(template, typed) || typed;
    return `<p class="fill-in-typing-preview"><span class="mcq-label">Typing on Duolingo:</span> ${escapeHtml(preview)}</p>`;
  })();

  card.innerHTML = `
    ${buildCopyableField('card-front', item.front)}
    ${backHtml}
    ${fillInTypingHtml}
    ${matchPairsPreview(item)}
    ${wordBankPreview(item)}
    ${mcqHtml}
    ${wordBankHtml}
    ${fillInHtml}
    ${freeWriteHtml}
    ${matchPairsHtml}
    ${pending}
    ${pullMarkup}
    ${item.inApp ? '<p class="in-app-note">Previously sent to your app — reference only until you queue again.</p>' : ''}
    <div class="card-meta">
      ${inAppHtml}
      <span class="badge">${escapeHtml(srcLabel)}</span>
      <span class="badge">${escapeHtml(qtLabel)}</span>
      ${studyHtml}
      ${seenHtml}
      ${capturedHtml}
      <span>${escapeHtml(item.deckName || '')}</span>
    </div>
    <div class="card-actions">
      <button type="button" class="copy-card-btn" title="Copy entire card to clipboard" aria-label="Copy entire card">Copy card</button>
      ${
        item.inApp
          ? `<button type="button" class="readd-card" data-index="${index}">Queue again</button>`
          : ''
      }
      <button type="button" class="remove-card" data-index="${index}">Remove</button>
    </div>
  `;

  attachCopyHandlers(card);
  attachCopyCardHandler(card, item, { sources, questionLabels });
  if (handlers) {
    attachQueueCardHandlers(card, index, item, handlers);
  }

  card.dataset.cardKey = queueCardDomKey(item, index);
  card.dataset.cardSig = queueCardRenderSig(item);
  return card;
}

function syncOutcomeLabel(outcome) {
  switch (outcome) {
    case 'added':
      return 'Imported';
    case 'updated':
      return 'Updated in app';
    case 'rejected':
      return 'Not imported';
    default:
      return outcome || 'Archived';
  }
}

function syncOutcomeClass(outcome) {
  switch (outcome) {
    case 'added':
      return 'archive-outcome-added';
    case 'updated':
      return 'archive-outcome-updated';
    case 'rejected':
      return 'archive-outcome-rejected';
    default:
      return 'archive-outcome-unknown';
  }
}

function buildArchiveCardElement(entry, index, { sources = {}, questionLabels = {}, handlers } = {}) {
  const item = entry.card || {};
  const card = document.createElement('article');
  card.className = 'card archive-card';
  card.dataset.archiveId = entry.id || '';
  const srcLabel = sources[item.source]?.label || item.source || 'Unknown';
  const qtLabel = questionLabels[item.questionType] || item.questionType || 'Flashcard';
  const studyHtml = studyBadges(item);
  const archived = formatCapturedAt(entry.archivedAt || entry.syncAt);
  const outcome = entry.syncOutcome || 'rejected';
  const deck = entry.syncDeckName || item.deckName || '';

  const showBack = String(item.back || '').trim() && item.back !== '?';
  const backHtml = showBack ? buildCopyableField('card-back', item.back) : '';

  card.innerHTML = `
    ${buildCopyableField('card-front', item.front)}
    ${backHtml}
    ${matchPairsPreview(item)}
    ${wordBankPreview(item)}
    <div class="card-meta">
      <span class="badge ${syncOutcomeClass(outcome)}">${escapeHtml(syncOutcomeLabel(outcome))}</span>
      <span class="badge">${escapeHtml(srcLabel)}</span>
      <span class="badge">${escapeHtml(qtLabel)}</span>
      ${studyHtml}
      ${archived ? `<span class="badge captured-at">Archived ${escapeHtml(archived)}</span>` : ''}
      <span>${escapeHtml(deck)}</span>
    </div>
    <div class="card-actions">
      <button type="button" class="copy-card-btn" title="Copy entire card to clipboard" aria-label="Copy entire card">Copy card</button>
      <button type="button" class="restore-archive" data-archive-id="${escapeAttr(entry.id)}">Restore to queue</button>
      <button type="button" class="remove-archive" data-archive-id="${escapeAttr(entry.id)}">Remove</button>
    </div>
  `;

  attachCopyHandlers(card);
  attachCopyCardHandler(card, item, { sources, questionLabels });
  if (handlers) {
    card.querySelector('.restore-archive')?.addEventListener('click', () => {
      if (handlers.onRestore) handlers.onRestore(entry.id);
    });
    card.querySelector('.remove-archive')?.addEventListener('click', () => {
      if (handlers.onRemove) handlers.onRemove(entry.id);
    });
  }

  return card;
}

function attachQueueCardHandlers(card, index, item, handlers) {
  const mcqWrap = card.querySelector('.mcq-queue:not(.mcq-queue-readonly)');
  if (mcqWrap && handlers.onMcqChange) {
    mcqWrap.querySelectorAll('input[type="radio"]').forEach((input) => {
      input.addEventListener('change', () => {
        const label = input.closest('label')?.querySelector('span')?.textContent?.trim() || '';
        handlers.onMcqChange(queueCardLiveIndex(card, index), Number(input.value), label);
      });
    });
  }

  const wordBankWrap = card.querySelector('.word-bank-queue');
  if (wordBankWrap) attachWordBankQueueHandlers(wordBankWrap, index, item, handlers);

  const fillInWrap = card.querySelector('.fill-in-queue');
  if (fillInWrap) attachFillInQueueHandlers(fillInWrap, index, item, handlers);

  const freeWriteWrap = card.querySelector('.free-write-queue');
  if (freeWriteWrap) attachFreeWriteQueueHandlers(freeWriteWrap, index, item, handlers);

  const matchPairsWrap = card.querySelector('.match-pairs-queue');
  if (matchPairsWrap && (handlers.onMatchPairsComplete || handlers.onMatchPairsMatch)) {
    attachMatchPairsQueueHandlers(matchPairsWrap, index, item, handlers);
  }

  const pullAnswerEl = card.querySelector('.pull-answer');
  if (pullAnswerEl && handlers.onPullAnswer) {
    pullAnswerEl.addEventListener('click', () => handlers.onPullAnswer(queueCardLiveIndex(card, index)));
  }

  const removeBtn = card.querySelector('.remove-card');
  if (removeBtn && handlers.onRemove) {
    removeBtn.addEventListener('click', () => handlers.onRemove(queueCardLiveIndex(card, index)));
  }

  const readdBtn = card.querySelector('.readd-card');
  if (readdBtn && handlers.onReadd) {
    readdBtn.addEventListener('click', () => handlers.onReadd(queueCardLiveIndex(card, index)));
  }
}

/** @deprecated Use buildQueueCardElement with handlers instead. */
function bindQueueCardElement(card, index, item, handlers) {
  attachQueueCardHandlers(card, index, item, handlers);
}

globalThis.LLQueueUI = {
  escapeHtml,
  studyBadges,
  formatCapturedAt,
  buildQueueCardElement,
  buildArchiveCardElement,
  attachQueueCardHandlers,
  bindQueueCardElement,
  matchPairsPool,
  matchPairsVocabulary,
  syncOutcomeLabel,
  wordBankNeedsBuilder,
  fillInNeedsInput,
  freeWriteNeedsInput,
  userIsSelectingText,
  copyTextToClipboard,
  formatQueueCardForCopy,
  setQueueRenderCallback,
  requestQueueRender,
  queueRevision,
  queueContentSig,
  paintQueueList,
  paintArchiveList,
  waitForQueueBootstrap,
  archiveRevision,
  loadQueueFromStorage,
  loadArchiveFromStorage,
  renderQueueCards,
  STORAGE_QUEUE_KEY,
  STORAGE_QUEUE_META_KEY,
  STORAGE_ARCHIVE_KEY,
};
