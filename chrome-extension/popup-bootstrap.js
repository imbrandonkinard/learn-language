/** Early queue/archive hydration (external script — MV3 disallows inline scripts). */
(function initQueueBootstrap() {
  const QUEUE_CACHE_KEY = 'll_queue_view_v1';
  const ARCHIVE_CACHE_KEY = 'll_archive_view_v1';
  const STORAGE_QUEUE = 'll_card_queue';
  const STORAGE_QUEUE_META = 'll_queue_meta';
  const STORAGE_ARCHIVE = 'll_card_archive';

  const shell = {
    ready: false,
    queue: [],
    meta: null,
    archive: [],
    fromCache: false,
  };
  window.__LL_BOOTSTRAP__ = shell;

  function readCache(key) {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function applyCounts() {
    const countEl = document.getElementById('count');
    const archiveCountEl = document.getElementById('archiveCount');
    if (countEl) countEl.textContent = String(shell.queue.length);
    if (archiveCountEl) archiveCountEl.textContent = String(shell.archive.length);
  }

  function markReady() {
    shell.ready = true;
    applyCounts();
    window.dispatchEvent(new CustomEvent('ll-bootstrap-ready'));
  }

  const queueCache = readCache(QUEUE_CACHE_KEY);
  const archiveCache = readCache(ARCHIVE_CACHE_KEY);
  if (queueCache?.queue) {
    shell.queue = queueCache.queue;
    shell.meta = queueCache.meta || null;
    shell.fromCache = true;
  }
  if (archiveCache?.archive) {
    shell.archive = archiveCache.archive;
  }
  if (shell.queue.length || shell.archive.length) {
    markReady();
  }

  chrome.storage.local.get([STORAGE_QUEUE, STORAGE_QUEUE_META, STORAGE_ARCHIVE], (data) => {
    const queue = Array.isArray(data[STORAGE_QUEUE]) ? data[STORAGE_QUEUE] : [];
    const meta = data[STORAGE_QUEUE_META] || { count: queue.length, updatedAt: 0 };
    const archive = Array.isArray(data[STORAGE_ARCHIVE]) ? data[STORAGE_ARCHIVE] : [];
    const storageRevision = `${meta.updatedAt || 0}:${meta.count ?? queue.length}`;
    const cacheRevision = queueCache?.revision || '';

    shell.queue = queue;
    shell.meta = meta;
    shell.archive = archive;
    shell.fromCache = false;

    if (!shell.ready || storageRevision !== cacheRevision) {
      markReady();
    } else {
      applyCounts();
    }
  });

  window.LL_CACHE_QUEUE_VIEW = function cacheQueueView(queue, meta) {
    try {
      sessionStorage.setItem(
        QUEUE_CACHE_KEY,
        JSON.stringify({
          revision: `${meta?.updatedAt || 0}:${meta?.count ?? queue?.length ?? 0}`,
          queue,
          meta,
        }),
      );
    } catch {
      // ignore quota errors
    }
  };

  window.LL_CACHE_ARCHIVE_VIEW = function cacheArchiveView(archive) {
    try {
      const head = archive?.[0];
      sessionStorage.setItem(
        ARCHIVE_CACHE_KEY,
        JSON.stringify({
          revision: `${archive?.length || 0}:${head?.id || ''}:${head?.archivedAt || 0}`,
          archive,
        }),
      );
    } catch {
      // ignore quota errors
    }
  };
})();
