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
  document.querySelectorAll('.page-tabs .tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === name);
  });
  document.querySelectorAll('.panel').forEach((p) => {
    const show = p.id === `panel-${name}`;
    p.hidden = !show;
    p.classList.toggle('active', show);
  });
}

document.querySelectorAll('.page-tabs .tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    switchTab(tab.dataset.tab);
    if (tab.dataset.tab === 'archive') void renderArchive();
    else void render();
  });
});

const QUEUE_EMPTY_HTML =
  '<p class="empty">No cards yet. On Duolingo, click <b>Save card</b> on a lesson — cards will appear here automatically.</p>';
const ARCHIVE_EMPTY_HTML =
  '<p class="empty">No archived cards yet. Send cards to the app — every card is saved here, including failures.</p>';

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

  LLQueueUI.paintQueueList($('queue'), queue || [], meta, {
    sources,
    questionLabels,
    handlers: buildQueueHandlers(),
    emptyHtml: QUEUE_EMPTY_HTML,
  });
  lastRenderedQueueRevision = revision;
  lastRenderedQueueSig = contentSig;
  $('count').textContent = String(queue?.length || 0);
  updateMetaDisplay(meta);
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
      setStatus('Removed from archive');
      lastRenderedArchiveRevision = '';
      await renderArchive({ force: true });
    },
  };

  LLQueueUI.paintArchiveList($('archive'), archive || [], {
    sources,
    questionLabels,
    handlers,
    emptyHtml: ARCHIVE_EMPTY_HTML,
    limit: options.limit ?? 0,
  });
  lastRenderedArchiveRevision = revision;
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
  updateMetaDisplay(boot.meta || null);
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
      setStatus('Removed from queue');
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

function updateMetaDisplay(meta) {
  const el = $('metaUpdated');
  if (!meta?.updatedAt) {
    el.textContent = '';
    return;
  }
  const when = LLQueueUI.formatCapturedAt(meta.updatedAt);
  el.textContent = when ? ` · Last updated ${when}` : '';
}

async function renderArchive(options = {}) {
  const archive = await LLQueueUI.loadArchiveFromStorage();
  paintArchiveView(archive, { ...options, limit: 0 });
}

async function loadSettings() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'LL_GET_SETTINGS' });
    if (res?.sources) sources = res.sources;
    if (res?.questionLabels) questionLabels = { ...questionLabels, ...res.questionLabels };
    return true;
  } catch {
    return false;
  }
}

$('refresh').addEventListener('click', () => {
  lastRenderedQueueRevision = '';
  void render({ force: true });
});

$('refreshArchive').addEventListener('click', () => {
  lastRenderedArchiveRevision = '';
  void renderArchive({ force: true });
});

$('clear').addEventListener('click', async () => {
  if (!confirm('Clear all saved cards from the queue? This cannot be undone (export a backup first if needed).')) {
    return;
  }
  await chrome.runtime.sendMessage({ type: 'LL_CLEAR_QUEUE' });
  setStatus('Queue cleared');
  lastRenderedQueueRevision = '';
  await render({ force: true });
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

$('export').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'LL_EXPORT_QUEUE' });
  if (!res?.ok) {
    setStatus(res?.error || 'Export failed', true);
    return;
  }
  const blob = new Blob([JSON.stringify(res.queue, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `learn-languages-queue-${stamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
  setStatus(`Exported ${res.queue.length} card(s)`);
});

$('restoreRejected').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'LL_ARCHIVE_RESTORE_REJECTED' });
  if (res?.ok) {
    setStatus(`Restored ${res.restored || 0} failed card(s) to queue`);
    lastRenderedQueueRevision = '';
    lastRenderedArchiveRevision = '';
    await render({ force: true });
    await renderArchive({ force: true });
  }
});

$('exportArchive').addEventListener('click', async () => {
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
  setStatus(`Exported ${res.archive?.length ?? 0} archived card(s)`);
});

$('clearArchive').addEventListener('click', async () => {
  if (!confirm('Clear the entire archive? Export a backup first if you may need these cards later.')) {
    return;
  }
  await chrome.runtime.sendMessage({ type: 'LL_CLEAR_ARCHIVE' });
  setStatus('Archive cleared');
  lastRenderedArchiveRevision = '';
  await renderArchive({ force: true });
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
    await render();
    await renderArchive();
  } catch {
    // Keep the bootstrap-rendered queue visible if the background worker is unavailable.
  }
  void loadSettings().then(async (loaded) => {
    if (!loaded) return;
    lastRenderedQueueRevision = '';
    lastRenderedQueueSig = '';
    lastRenderedArchiveRevision = '';
    try {
      await render({ force: true });
      await renderArchive({ force: true });
    } catch {
      // Ignore follow-up refresh failures and preserve the current view.
    }
  });
  if (location.hash === '#archive') {
    switchTab('archive');
  }
});
