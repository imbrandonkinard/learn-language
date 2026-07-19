/**
 * Bridge: Learn Languages web app ↔ Nupepa extension background.
 * Survives extension reload: stale scripts stop calling chrome.runtime quietly.
 */
const SOURCE = 'nupepa-extension';
const BRIDGE_VERSION = '0.1.9';
const RELOAD_MSG = 'Extension reloaded — refresh this page to reconnect.';

function extensionAlive() {
  try {
    return !!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
  } catch {
    return false;
  }
}

function isContextInvalidated(err) {
  const msg = err?.message || String(err || '');
  return /extension context invalidated/i.test(msg);
}

/**
 * @param {object} message
 * @param {(response: any) => void} [callback]
 */
function safeSendMessage(message, callback) {
  if (!extensionAlive()) {
    callback?.({ ok: false, error: RELOAD_MSG });
    return;
  }
  try {
    chrome.runtime.sendMessage(message, (response) => {
      let errMsg = null;
      try {
        errMsg = chrome.runtime.lastError?.message || null;
      } catch (err) {
        errMsg = isContextInvalidated(err) ? RELOAD_MSG : String(err?.message || err);
      }
      if (errMsg && /extension context invalidated/i.test(errMsg)) {
        callback?.({ ok: false, error: RELOAD_MSG });
        return;
      }
      callback?.(response);
    });
  } catch (err) {
    callback?.({
      ok: false,
      error: isContextInvalidated(err) ? RELOAD_MSG : String(err?.message || err),
    });
  }
}

/**
 * @param {string} resultType
 * @param {object} data
 * @param {object} payload
 */
function reply(resultType, data, payload) {
  window.postMessage(
    {
      source: SOURCE,
      type: resultType,
      requestId: data.requestId,
      ...payload,
    },
    '*',
  );
}

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.source !== SOURCE) return;

  if (data.type === 'NUPEPA_FETCH_THIS_DAY') {
    safeSendMessage(
      {
        type: 'NUPEPA_FETCH_THIS_DAY',
        month: data.month,
        day: data.day,
        useCachedMonths: data.useCachedMonths !== false,
        yearFrom: data.yearFrom,
        yearTo: data.yearTo,
        forceRescrape: data.forceRescrape === true,
      },
      (response) => {
        reply('NUPEPA_FETCH_THIS_DAY_RESULT', data, {
          ok: !!response?.ok,
          error: response?.error || null,
          result: response?.result || null,
          progress: response?.progress || null,
        });
      },
    );
    return;
  }

  if (data.type === 'NUPEPA_FETCH_ALL') {
    safeSendMessage(
      {
        type: 'NUPEPA_FETCH_ALL',
        forceRescrape: data.forceRescrape === true,
        yearFrom: data.yearFrom,
        yearTo: data.yearTo,
      },
      (response) => {
        reply('NUPEPA_FETCH_ALL_RESULT', data, {
          ok: !!response?.ok,
          error: response?.error || null,
          result: response?.result || null,
        });
      },
    );
    return;
  }

  if (data.type === 'NUPEPA_GET_COMPILATION') {
    safeSendMessage({ type: 'NUPEPA_GET_COMPILATION' }, (response) => {
      reply('NUPEPA_GET_COMPILATION_RESULT', data, {
        ok: !!response?.ok,
        error: response?.error || null,
        compilation: response?.compilation || null,
      });
    });
    return;
  }

  if (data.type === 'NUPEPA_SCRAPE_YEAR_MONTH') {
    safeSendMessage(
      {
        type: 'NUPEPA_SCRAPE_YEAR_MONTH',
        year: data.year,
        month: data.month,
        forceRescrape: data.forceRescrape === true,
      },
      (response) => {
        reply('NUPEPA_SCRAPE_YEAR_MONTH_RESULT', data, {
          ok: !!response?.ok,
          error: response?.error || null,
          result: response?.result || null,
        });
      },
    );
    return;
  }

  if (data.type === 'NUPEPA_SCRAPE_DOCUMENT') {
    safeSendMessage(
      { type: 'NUPEPA_SCRAPE_DOCUMENT', documentId: data.documentId },
      (response) => {
        reply('NUPEPA_SCRAPE_DOCUMENT_RESULT', data, {
          ok: !!response?.ok,
          error: response?.error || null,
          document: response?.document || null,
        });
      },
    );
    return;
  }

  if (data.type === 'NUPEPA_SCRAPE_ARTICLE') {
    safeSendMessage(
      { type: 'NUPEPA_SCRAPE_ARTICLE', articleId: data.articleId },
      (response) => {
        reply('NUPEPA_SCRAPE_ARTICLE_RESULT', data, {
          ok: !!response?.ok,
          error: response?.error || null,
          article: response?.article || null,
        });
      },
    );
    return;
  }

  if (data.type === 'NUPEPA_SCRAPE_PAGE') {
    safeSendMessage(
      { type: 'NUPEPA_SCRAPE_PAGE', pageId: data.pageId },
      (response) => {
        reply('NUPEPA_SCRAPE_PAGE_RESULT', data, {
          ok: !!response?.ok,
          error: response?.error || null,
          page: response?.page || null,
        });
      },
    );
    return;
  }

  if (data.type === 'NUPEPA_FETCH_IMAGE') {
    safeSendMessage({ type: 'NUPEPA_FETCH_IMAGE', url: data.url }, (response) => {
      reply('NUPEPA_FETCH_IMAGE_RESULT', data, {
        ok: !!response?.ok,
        error: response?.error || null,
        dataUrl: response?.dataUrl || null,
      });
    });
    return;
  }

  if (data.type === 'NUPEPA_GET_PROGRESS') {
    safeSendMessage({ type: 'NUPEPA_GET_PROGRESS' }, (response) => {
      reply('NUPEPA_GET_PROGRESS_RESULT', data, {
        ok: !!response?.ok,
        error: response?.error || null,
        progress: response?.progress || null,
        fetchAllRunning: response?.fetchAllRunning === true,
      });
    });
    return;
  }

  if (data.type === 'NUPEPA_PING') {
    if (!extensionAlive()) {
      window.postMessage(
        { source: SOURCE, type: 'NUPEPA_PONG', ok: false, version: null, error: RELOAD_MSG },
        '*',
      );
      return;
    }
    safeSendMessage({ type: 'NUPEPA_PING' }, (response) => {
      window.postMessage(
        {
          source: SOURCE,
          type: 'NUPEPA_PONG',
          ok: !!response?.ok,
          version: response?.version || null,
          error: response?.error || null,
        },
        '*',
      );
    });
  }
});

try {
  if (extensionAlive()) {
    chrome.runtime.onMessage.addListener((message) => {
      if (!extensionAlive()) return;
      if (!message || message.type !== 'NUPEPA_PROGRESS') return;
      try {
        window.postMessage(
          {
            source: SOURCE,
            type: 'NUPEPA_PROGRESS',
            progress: message.progress || null,
            compilation: message.compilation || null,
          },
          '*',
        );
      } catch {
        /* page may be unloading */
      }
    });
  }
} catch {
  /* context already invalidated */
}

window.postMessage(
  { source: SOURCE, type: 'NUPEPA_EXTENSION_AVAILABLE', version: BRIDGE_VERSION },
  '*',
);
