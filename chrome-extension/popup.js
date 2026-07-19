const $ = (id) => document.getElementById(id);
const STORAGE_QUEUE = LLQueueUI.STORAGE_QUEUE_KEY;
const STORAGE_QUEUE_META = LLQueueUI.STORAGE_QUEUE_META_KEY;
const STORAGE_ARCHIVE = LLQueueUI.STORAGE_ARCHIVE_KEY;
let suppressQueueRenderUntil = 0;
let lastRenderedQueueRevision = '';
let lastRenderedQueueSig = '';
let lastRenderedArchiveRevision = '';
let renderInFlight = null;
let renderScheduleTimer = null;
let queueRenderPending = false;

function scheduleQueueRender() {
  if (Date.now() < suppressQueueRenderUntil) return;
  if (LLQueueUI.userIsSelectingText()) {
    queueRenderPending = true;
    return;
  }
  if (renderScheduleTimer) clearTimeout(renderScheduleTimer);
  renderScheduleTimer = setTimeout(() => {
    renderScheduleTimer = null;
    if (Date.now() < suppressQueueRenderUntil) return;
    if (LLQueueUI.userIsSelectingText()) {
      queueRenderPending = true;
      return;
    }
    void render();
  }, 120);
}

function flushPendingQueueRender() {
  if (!queueRenderPending) return;
  if (Date.now() < suppressQueueRenderUntil) return;
  if (LLQueueUI.userIsSelectingText()) return;
  queueRenderPending = false;
  scheduleQueueRender();
}

function installLocalQueueRenderDeferralHooks() {
  document.addEventListener('mouseup', () => setTimeout(flushPendingQueueRender, 0));
  document.addEventListener('keyup', () => setTimeout(flushPendingQueueRender, 0));
  document.addEventListener('focusout', () => setTimeout(flushPendingQueueRender, 0));
  document.addEventListener('selectionchange', () => {
    if (queueRenderPending) setTimeout(flushPendingQueueRender, 80);
  });
}

let sources = {};
let questionLabels = {
  flashcard: 'Flashcard',
  mcq_text: '4 text',
  mcq_image: '4 pictures',
  match_pairs: 'Match pairs',
  word_bank: 'Word bank',
};

function formatImportStatus(res) {
  const parts = [`Added ${res.added ?? 0}`];
  if (res.updated) parts.push(`${res.updated} updated`);
  if (res.rejected) parts.push(`${res.rejected} not imported`);
  if (res.archived) parts.push(`${res.archived} archived`);
  if (res.queueRemaining) parts.push(`${res.queueRemaining} still in queue`);
  if (res.skipped) parts.push(`${res.skipped} skipped`);
  return `${parts.join(', ')} to ${res.deckName || 'app'}`;
}

function setStatus(text, isError) {
  const el = $('status');
  el.textContent = text || '';
  el.classList.toggle('error', !!isError);
}

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === name);
  });
  document.querySelectorAll('.panel').forEach((p) => {
    const show = p.id === `panel-${name}`;
    p.hidden = !show;
    p.classList.toggle('active', show);
  });
}

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    switchTab(tab.dataset.tab);
    if (tab.dataset.tab === 'archive') void renderArchive();
  });
});

function escapeHtml(s) {
  return LLQueueUI.escapeHtml(s);
}

function studyBadges(item) {
  return LLQueueUI.studyBadges(item);
}

const QUEUE_EMPTY_HTML =
  '<p class="empty">Capture from Duolingo, Wehewehe, a newspaper, or add cards on the <b>Add card</b> tab. Use <b>Open full queue</b> for a persistent view.</p>';
const ARCHIVE_EMPTY_HTML =
  '<p class="empty">No archived cards yet. Cards are archived when you <b>Send to app</b>, including any that fail to import.</p>';

function cacheQueueView(queue, meta) {
  if (typeof window.LL_CACHE_QUEUE_VIEW === 'function') {
    window.LL_CACHE_QUEUE_VIEW(queue, meta);
  }
}

function cacheArchiveView(archive) {
  if (typeof window.LL_CACHE_ARCHIVE_VIEW === 'function') {
    window.LL_CACHE_ARCHIVE_VIEW(archive);
  }
}

function paintQueueView(queue, meta, options = {}) {
  const revision = LLQueueUI.queueRevision(meta);
  const contentSig = LLQueueUI.queueContentSig(queue || []);
  if (!options.force && revision === lastRenderedQueueRevision && contentSig === lastRenderedQueueSig) {
    $('queue')?.classList.remove('queue-pending');
    $('queue')?.classList.add('queue-ready');
    return false;
  }

  const result = LLQueueUI.paintQueueList($('queue'), queue || [], meta, {
    sources,
    questionLabels,
    handlers: buildQueueHandlers(),
    emptyHtml: QUEUE_EMPTY_HTML,
  });
  lastRenderedQueueRevision = result.revision;
  lastRenderedQueueSig = result.contentSig;
  $('count').textContent = String(queue?.length || 0);
  cacheQueueView(queue || [], meta);
  return true;
}

function paintArchiveView(archive, options = {}) {
  const revision = LLQueueUI.archiveRevision(archive);
  if (!options.force && revision === lastRenderedArchiveRevision) {
    $('archive')?.classList.remove('queue-pending');
    $('archive')?.classList.add('queue-ready');
    return false;
  }

  const handlers = {
    async onRestore(id) {
      const res = await chrome.runtime.sendMessage({ type: 'LL_ARCHIVE_RESTORE', ids: [id] });
      if (res?.ok) {
        setStatus(`Restored ${res.restored || 0} card(s) to queue`);
        lastRenderedQueueRevision = '';
        lastRenderedQueueSig = '';
        lastRenderedArchiveRevision = '';
        await render({ force: true });
        await renderArchive({ force: true });
      }
    },
    async onRemove(id) {
      await chrome.runtime.sendMessage({ type: 'LL_ARCHIVE_REMOVE', ids: [id] });
      lastRenderedArchiveRevision = '';
      await renderArchive({ force: true });
    },
  };

  const result =   LLQueueUI.paintArchiveList($('archive'), archive || [], {
    sources,
    questionLabels,
    handlers,
    emptyHtml: ARCHIVE_EMPTY_HTML,
    limit: options.limit ?? 40,
  });
  lastRenderedArchiveRevision = result.revision;
  $('archiveCount').textContent = String(archive?.length || 0);
  cacheArchiveView(archive || []);
  return true;
}

async function hydrateFromBootstrap() {
  const boot = await LLQueueUI.waitForQueueBootstrap();
  if (!boot) {
    $('queue')?.classList.remove('queue-pending');
    $('queue')?.classList.add('queue-ready');
    $('archive')?.classList.remove('queue-pending');
    $('archive')?.classList.add('queue-ready');
    return false;
  }
  paintQueueView(boot.queue || [], boot.meta || null, { force: true });
  paintArchiveView(boot.archive || [], { force: true });
  return true;
}

async function render(options = {}) {
  if (renderInFlight && !options.force) return renderInFlight;

  const run = async () => {
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'LL_PEEK_QUEUE' });
    } catch {
      setStatus('Extension background unavailable. Reload the extension and try again.', true);
      $('queue')?.classList.remove('queue-pending');
      $('queue')?.classList.add('queue-ready');
      return;
    }
    if (!res?.ok) {
      setStatus(res?.error || 'Failed to load queue', true);
      $('queue')?.classList.remove('queue-pending');
      $('queue')?.classList.add('queue-ready');
      return;
    }
    if (LLQueueUI.userIsSelectingText()) {
      queueRenderPending = true;
      return;
    }
    paintQueueView(res.queue || [], res.meta || null, options);
  };

  renderInFlight = run().finally(() => {
    renderInFlight = null;
  });
  return renderInFlight;
}

function buildQueueHandlers() {
  return {
    async onRemove(index) {
      await chrome.runtime.sendMessage({ type: 'LL_REMOVE_QUEUE_ITEM', index });
      lastRenderedQueueRevision = '';
      await render({ force: true });
    },
    async onReadd(index) {
      const res = await chrome.runtime.sendMessage({ type: 'LL_READD_QUEUE_ITEM', index });
      if (res?.ok) {
        setStatus(`Queued again for import${res.deckName ? ` (${res.deckName})` : ''}`);
      }
      lastRenderedQueueRevision = '';
      await render({ force: true });
    },
    async onMcqChange(index, correctOptionIndex, labelText) {
      await chrome.runtime.sendMessage({
        type: 'LL_UPDATE_QUEUE_ITEM',
        index,
        patch: { correctOptionIndex, pendingCorrectAnswer: false, back: labelText || undefined },
      });
      setStatus('Correct answer saved');
      lastRenderedQueueRevision = '';
      await render({ force: true });
    },
    async onWordBankProgress(index, patch) {
      suppressQueueRenderUntil = Date.now() + 8000;
      await chrome.runtime.sendMessage({
        type: 'LL_UPDATE_QUEUE_ITEM',
        index,
        patch,
      });
    },
    async onWordBankSave(index, back) {
      suppressQueueRenderUntil = 0;
      await chrome.runtime.sendMessage({
        type: 'LL_UPDATE_QUEUE_ITEM',
        index,
        patch: { back, pendingCorrectAnswer: false, wordBankProgress: undefined },
      });
      setStatus(`Translation saved: ${back}`);
      lastRenderedQueueRevision = '';
      await render({ force: true });
    },
    async onFillInSave(index, back) {
      suppressQueueRenderUntil = 0;
      await chrome.runtime.sendMessage({
        type: 'LL_UPDATE_QUEUE_ITEM',
        index,
        patch: { back, pendingCorrectAnswer: false, fillInDraftWord: undefined },
      });
      setStatus(`Answer saved: ${back}`);
      lastRenderedQueueRevision = '';
      await render({ force: true });
    },
    async onFillInDraft(index, draftWord) {
      suppressQueueRenderUntil = Date.now() + 8000;
      await chrome.runtime.sendMessage({
        type: 'LL_UPDATE_QUEUE_ITEM',
        index,
        patch: {
          fillInDraftWord: String(draftWord || '').trim() || undefined,
          pendingCorrectAnswer: true,
        },
      });
    },
    async onFreeWriteSave(index, back) {
      suppressQueueRenderUntil = 0;
      await chrome.runtime.sendMessage({
        type: 'LL_UPDATE_QUEUE_ITEM',
        index,
        patch: { back, pendingCorrectAnswer: false, freeWriteDraft: undefined },
      });
      setStatus(`Translation saved: ${back}`);
      lastRenderedQueueRevision = '';
      await render({ force: true });
    },
    async onFreeWriteDraft(index, draft) {
      suppressQueueRenderUntil = Date.now() + 8000;
      await chrome.runtime.sendMessage({
        type: 'LL_UPDATE_QUEUE_ITEM',
        index,
        patch: {
          freeWriteDraft: String(draft || '').trim() || undefined,
          pendingCorrectAnswer: true,
        },
      });
    },
    async onMatchPairsMatch(index, patch, matchedCount, total, lookupKey) {
      suppressQueueRenderUntil = Date.now() + 8000;
      await chrome.runtime.sendMessage({
        type: 'LL_UPDATE_QUEUE_ITEM',
        index,
        lookupKey,
        patch,
      });
      if (matchedCount != null && total != null) {
        setStatus(`Paired ${matchedCount} / ${total}`);
      }
    },
    async onMatchPairsComplete(index, patch, lookupKey) {
      suppressQueueRenderUntil = 0;
      await chrome.runtime.sendMessage({
        type: 'LL_UPDATE_QUEUE_ITEM',
        index,
        lookupKey,
        patch: patch || { pendingCorrectAnswer: false },
      });
      setStatus('All pairs matched and saved');
      lastRenderedQueueRevision = '';
      await render({ force: true });
    },
    async onPullAnswer() {
      const tabs = await chrome.tabs.query({ url: ['https://www.duolingo.com/*', 'https://duolingo.com/*'] });
      const tab = tabs.find((t) => t.active) || tabs[0];
      if (!tab?.id) {
        setStatus('Open the Duolingo lesson tab first', true);
        return;
      }
      try {
        const res = await chrome.tabs.sendMessage(tab.id, { type: 'LL_REFRESH_GRADED_ON_PAGE' });
        if (!res?.ok) {
          setStatus(res?.error || 'Could not read Duolingo page', true);
          return;
        }
        if (res.matchPairs) {
          setStatus(`Saved ${res.matchPairs} match pair${res.matchPairs === 1 ? '' : 's'}`);
        } else if (res.graded) {
          setStatus(`Correct answer saved: ${res.back}`);
        } else {
          setStatus('Answer the question on Duolingo first (wait for green/red), then try again', true);
        }
        lastRenderedQueueRevision = '';
        await render({ force: true });
      } catch {
        setStatus('Reload the Duolingo tab and try again', true);
      }
    },
  };
}

async function renderArchive(options = {}) {
  const archive = await LLQueueUI.loadArchiveFromStorage();
  paintArchiveView(archive, options);
}

function populateSources() {
  const select = $('source');
  select.innerHTML = '';
  for (const src of Object.values(sources)) {
    const opt = document.createElement('option');
    opt.value = src.id;
    opt.textContent = src.label;
    select.appendChild(opt);
  }
  updateSourceHint();
}

function updateSourceHint() {
  const src = sources[$('source').value];
  $('sourceHint').textContent = src?.description || '';
  if (src?.defaultQuestionType && $('questionType').value === 'flashcard') {
    // Only auto-set when user hasn't changed from flashcard on source switch
  }
}

$('source').addEventListener('change', () => {
  const src = sources[$('source').value];
  if (src?.defaultQuestionType) {
    $('questionType').value = src.defaultQuestionType;
    toggleMcqPanels();
  }
  updateSourceHint();
});

function buildMcqInputs() {
  const textWrap = $('mcqTextOptions');
  const imageWrap = $('mcqImageOptions');
  textWrap.innerHTML = '';
  imageWrap.innerHTML = '';

  for (let i = 0; i < 4; i++) {
    const textRow = document.createElement('div');
    textRow.className = 'mcq-row';
    textRow.innerHTML = `
      <input type="radio" name="mcqCorrect" value="${i}" ${i === 0 ? 'checked' : ''} />
      <input type="text" data-mcq-text="${i}" placeholder="Option ${i + 1}" />
    `;
    textWrap.appendChild(textRow);

    const imgRow = document.createElement('div');
    imgRow.className = 'mcq-row';
    imgRow.innerHTML = `
      <input type="radio" name="mcqImgCorrect" value="${i}" ${i === 0 ? 'checked' : ''} />
      <input type="url" data-mcq-img="${i}" placeholder="Image URL ${i + 1}" />
    `;
    imageWrap.appendChild(imgRow);
  }
}

function toggleMcqPanels() {
  const qt = $('questionType').value;
  $('mcqTextPanel').hidden = qt !== 'mcq_text';
  $('mcqImagePanel').hidden = qt !== 'mcq_image';
}

$('questionType').addEventListener('change', toggleMcqPanels);

async function loadSettings() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'LL_GET_SETTINGS' });
    if (res?.sources) sources = res.sources;
    const srcRes = await chrome.runtime.sendMessage({ type: 'LL_GET_SOURCES' });
    if (srcRes?.questionLabels) questionLabels = { ...questionLabels, ...srcRes.questionLabels };
    if (res?.ok && res.settings?.appUrl) {
      $('appUrl').value = res.settings.appUrl;
    }
    populateSources();
    return true;
  } catch {
    return false;
  }
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function captureFromPage(field) {
  const tab = await getActiveTab();
  if (!tab?.id) {
    setStatus('No active tab', true);
    return null;
  }

  const source = $('source').value;
  try {
    const res = await chrome.tabs.sendMessage(tab.id, {
      type: 'LL_GET_PAGE_CAPTURE',
      source,
      field,
    });
    return res;
  } catch {
    // Content script may not be injected on this tab yet
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['sources.js', 'content-capture.js'],
      });
      return await chrome.tabs.sendMessage(tab.id, {
        type: 'LL_GET_PAGE_CAPTURE',
        source,
        field,
      });
    } catch (err) {
      setStatus('Cannot read this page. Try a normal http(s) tab.', true);
      return null;
    }
  }
}

function applyCapture(data) {
  if (!data?.ok) return;
  if (data.front) $('front').value = data.front;
  if (data.back) $('back').value = data.back;
  if (data.notes) $('notes').value = data.notes;
  if (data.source && sources[data.source]) $('source').value = data.source;
  if (data.study?.language) $('studyLanguage').value = data.study.language;
  if (data.study?.lesson) $('studyLesson').value = data.study.lesson;
  if (data.study?.activity) $('studyActivity').value = data.study.activity;
  if (data.study?.words?.length) $('studyWords').value = data.study.words.join(', ');
  setStatus('Filled from page');
}

$('fillPage').addEventListener('click', async () => {
  const data = await captureFromPage();
  applyCapture(data);
});

$('selFront').addEventListener('click', async () => {
  const data = await captureFromPage('front');
  if (data?.front) $('front').value = data.front;
  if (data?.notes && !$('notes').value) $('notes').value = data.notes;
});

$('selBack').addEventListener('click', async () => {
  const data = await captureFromPage('back');
  if (data?.back) $('back').value = data.back;
});

function readMcqFromForm() {
  const qt = $('questionType').value;
  if (qt === 'mcq_text') {
    const texts = [...document.querySelectorAll('[data-mcq-text]')].map((el) => el.value.trim());
    const correct = Number(document.querySelector('input[name="mcqCorrect"]:checked')?.value ?? 0);
    return {
      questionType: 'mcq_text',
      mcqOptions: texts.map((text) => ({ kind: 'text', text })),
      correctOptionIndex: correct,
    };
  }
  if (qt === 'mcq_image') {
    const urls = [...document.querySelectorAll('[data-mcq-img]')].map((el) => el.value.trim());
    const correct = Number(document.querySelector('input[name="mcqImgCorrect"]:checked')?.value ?? 0);
    return {
      questionType: 'mcq_image',
      mcqImageUrls: urls,
      correctOptionIndex: correct,
    };
  }
  return { questionType: 'flashcard' };
}

$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const source = $('source').value;
  const front = $('front').value.trim();
  const back = $('back').value.trim();
  if (!front || !back) {
    setStatus('Front and back are required', true);
    return;
  }

  const mcq = readMcqFromForm();
  if (mcq.questionType === 'mcq_text') {
    const correctText = mcq.mcqOptions[mcq.correctOptionIndex]?.text;
    if (mcq.mcqOptions.some((o) => !o.text) || correctText !== back) {
      setStatus('For 4 text choices: fill all options and make the correct one match Answer.', true);
      return;
    }
  }
  if (mcq.questionType === 'mcq_image' && mcq.mcqImageUrls.some((u) => !u)) {
    setStatus('All four image URLs are required', true);
    return;
  }

  const card = {
    source,
    front,
    back,
    notes: $('notes').value.trim() || undefined,
    deckName: $('deckOverride').value.trim() || undefined,
    study: {
      language: $('studyLanguage').value.trim() || undefined,
      lesson: $('studyLesson').value.trim() || undefined,
      activity: $('studyActivity').value.trim() || mcq.questionType || undefined,
      words: $('studyWords')
        .value.split(',')
        .map((w) => w.trim())
        .filter(Boolean),
    },
    ...mcq,
  };

  const res = await chrome.runtime.sendMessage({ type: 'LL_ADD_TO_QUEUE', card });
  if (!res?.ok) {
    setStatus(res?.error || 'Failed to add', true);
    return;
  }

  setStatus('Added to queue');
  $('front').value = '';
  $('back').value = '';
  $('notes').value = '';
  document.querySelectorAll('[data-mcq-text], [data-mcq-img]').forEach((el) => {
    el.value = '';
  });
  lastRenderedQueueRevision = '';
  await render({ force: true });
  switchTab('queue');
});

$('saveSettings').addEventListener('click', async () => {
  const appUrl = $('appUrl').value.trim() || 'http://localhost:8085/decks';
  await chrome.runtime.sendMessage({ type: 'LL_SAVE_SETTINGS', settings: { appUrl } });
  setStatus('Saved app URL');
});

$('clear').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'LL_CLEAR_QUEUE' });
  setStatus('Queue cleared');
  lastRenderedQueueRevision = '';
  await render({ force: true });
});

$('openQueue').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('queue.html') });
});

$('openQueueArchive')?.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('queue.html#archive') });
});

$('restoreRejected')?.addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'LL_ARCHIVE_RESTORE_REJECTED' });
  if (res?.ok) {
    setStatus(`Restored ${res.restored || 0} failed card(s) to queue`);
    lastRenderedQueueRevision = '';
    lastRenderedArchiveRevision = '';
    await render({ force: true });
    await renderArchive({ force: true });
  }
});

$('exportArchive')?.addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'LL_EXPORT_ARCHIVE' });
  if (!res?.ok) {
    setStatus('Export failed', true);
    return;
  }
  const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `learn-languages-archive-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  setStatus('Archive exported');
});

$('sync').addEventListener('click', async () => {
  setStatus('Sending…');
  $('sync').disabled = true;
  try {
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'LL_SYNC_TO_APP' });
    } catch {
      setStatus('Cannot reach the extension background. Reload the extension and try again.', true);
      return;
    }
    if (!res?.ok) {
      setStatus(res?.error || 'Sync failed', true);
      if (res?.archived) {
        lastRenderedQueueRevision = '';
        lastRenderedArchiveRevision = '';
        await render({ force: true });
        await renderArchive({ force: true });
      }
    } else {
      setStatus(formatImportStatus(res));
      lastRenderedQueueRevision = '';
      lastRenderedArchiveRevision = '';
      await render({ force: true });
      await renderArchive({ force: true });
    }
  } finally {
    $('sync').disabled = false;
  }
});

$('capture').addEventListener('click', async () => {
  const tabs = await chrome.tabs.query({ url: ['https://www.duolingo.com/*', 'https://duolingo.com/*'] });
  const tab = tabs[0];
  if (!tab?.id) {
    setStatus('Open a Duolingo lesson tab first', true);
    return;
  }
  const res = await chrome.tabs.sendMessage(tab.id, { type: 'LL_CAPTURE_NOW' });
  if (res?.queued) {
    setStatus(`Captured — ${res.queued} in queue`);
  } else if (res?.count) {
    setStatus('Captured but queue unchanged (duplicate or invalid)', true);
  } else {
    setStatus('Nothing found on Duolingo tab', true);
  }
  lastRenderedQueueRevision = '';
  await render({ force: true });
});

LLQueueUI.setQueueRenderCallback(() => {
  scheduleQueueRender();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_QUEUE_META]) {
    scheduleQueueRender();
  }
  if (changes[STORAGE_ARCHIVE]) void renderArchive();
});

document.addEventListener('DOMContentLoaded', async () => {
  installLocalQueueRenderDeferralHooks();
  await hydrateFromBootstrap();
  try {
    buildMcqInputs();
    toggleMcqPanels();
  } catch {
    // Keep the queue usable even if add-card UI setup fails.
  }
  try {
    await render();
    await renderArchive();
  } catch {
    // If the background worker is still waking up, keep the bootstrap-rendered queue visible.
  }

  void loadSettings().then(async (loaded) => {
    if (loaded) {
      lastRenderedQueueRevision = '';
      lastRenderedQueueSig = '';
      lastRenderedArchiveRevision = '';
      try {
        await render({ force: true });
        await renderArchive({ force: true });
      } catch {
        // Keep the existing queue view if the background is still unavailable.
      }
    }

    try {
      const tab = await getActiveTab();
      if (tab?.url) {
        const detected =
          /duolingo\.com/i.test(tab.url) ? 'duolingo' : /wehewehe\.org/i.test(tab.url) ? 'wehewehe' : null;
        if (detected && sources[detected]) {
          $('source').value = detected;
          updateSourceHint();
        }
      }
    } catch {
      // Ignore active tab lookup failures during popup boot.
    }
  });
});
