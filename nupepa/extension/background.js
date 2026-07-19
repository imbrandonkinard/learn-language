import { documentUrl, monthCalendarUrl, topCalendarUrl } from './urls.js';
import {
  compiledIssueCount,
  compiledMonthCount,
  emptyCompilation,
  getCompiledDayIssues,
  hasCompiledDay,
  hasCompiledMonth,
  mergeMonthIntoCompilation,
  normalizeCompilation,
} from './compilation.js';

const VERSION = '0.1.9';
const COMPILATION_STORAGE_KEY = 'nupepaCompilation';

/** @typedef {{ year: number, month: number }} MonthRef */
/** @typedef {{ title: string, documentId: string, href: string, url: string, year: number, month: number, day: number }} Issue */
/** @typedef {import('./compilation.js').NupepaCompilation} NupepaCompilation */

/** @type {MonthRef[]} */
let cachedMonths = [];
let fetchAllRunning = false;

async function loadDefaultMonths() {
  const url = chrome.runtime.getURL('available-months.json');
  const res = await fetch(url);
  const data = await res.json();
  if (Array.isArray(data)) cachedMonths = data;
}

const ready = loadDefaultMonths();

async function loadCompilation() {
  const stored = await chrome.storage.local.get([COMPILATION_STORAGE_KEY]);
  return normalizeCompilation(stored[COMPILATION_STORAGE_KEY]);
}

/**
 * @param {NupepaCompilation} compilation
 */
async function saveCompilation(compilation) {
  await chrome.storage.local.set({ [COMPILATION_STORAGE_KEY]: compilation });
}

/**
 * @param {number} tabId
 * @param {number} timeoutMs
 */
function waitTabComplete(tabId, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();

    function check(id, changeInfo) {
      if (id !== tabId) return;
      if (changeInfo.status === 'complete') {
        cleanup();
        resolve();
      }
    }

    function cleanup() {
      chrome.tabs.onUpdated.removeListener(check);
      clearInterval(timer);
    }

    chrome.tabs.onUpdated.addListener(check);
    const timer = setInterval(() => {
      if (Date.now() - started > timeoutMs) {
        cleanup();
        reject(new Error('Tab load timeout'));
      }
    }, 500);

    chrome.tabs
      .get(tabId)
      .then((tab) => {
        if (tab.status === 'complete') {
          cleanup();
          resolve();
        }
      })
      .catch(() => {});
  });
}

/**
 * @param {number} tabId
 * @param {object} message
 * @param {number} [attempts]
 */
async function sendToTab(tabId, message, attempts = 8) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, message);
      return response;
    } catch (err) {
      lastErr = err;
      await delay(700);
    }
  }
  throw lastErr || new Error('Could not reach nupepa content script');
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * @param {string} url
 * @param {(tabId: number) => Promise<any>} scrape
 */
async function withNupepaTab(url, scrape) {
  const tab = await chrome.tabs.create({ url, active: false });
  if (!tab.id) throw new Error('Failed to open tab');
  const tabId = tab.id;
  try {
    await waitTabComplete(tabId);
    for (let i = 0; i < 20; i++) {
      const status = await sendToTab(tabId, { type: 'NUPEPA_PAGE_STATUS' }).catch(() => null);
      if (status && !status.challenge) break;
      await delay(1000);
    }
    return await scrape(tabId);
  } finally {
    try {
      await chrome.tabs.remove(tabId);
    } catch {
      /* already closed */
    }
  }
}

/**
 * @param {number} month
 * @param {number} day
 * @param {{ useCachedMonths?: boolean, yearFrom?: number, yearTo?: number, forceRescrape?: boolean }} opts
 */
async function fetchThisDay(month, day, opts = {}) {
  await ready;
  let months = cachedMonths;
  if (!opts.useCachedMonths) {
    const live = await withNupepaTab(topCalendarUrl(), async (tabId) =>
      sendToTab(tabId, { type: 'NUPEPA_SCRAPE_TOP_CALENDAR' }),
    );
    if (live?.months?.length) {
      months = live.months;
      cachedMonths = months;
      await chrome.storage.local.set({ nupepaAvailableMonths: months });
    }
  }

  const yearFrom = opts.yearFrom ?? 0;
  const yearTo = opts.yearTo ?? 9999;
  const forceRescrape = opts.forceRescrape === true;
  const targets = months.filter(
    (m) => m.month === month && m.year >= yearFrom && m.year <= yearTo,
  );

  let compilation = await loadCompilation();
  /** @type {Issue[]} */
  const issues = [];
  /** @type {{ year: number, message: string }[]} */
  const errors = [];
  let yearsFromCache = 0;
  let yearsNewlyScraped = 0;
  let scrapeJobs = 0;
  const totalJobs = targets.filter(
    (ref) => forceRescrape || !hasCompiledDay(compilation, ref.year, ref.month, day),
  ).length;

  await broadcastProgress(
    {
      phase: 'months',
      completed: 0,
      total: totalJobs,
      month,
      day,
      yearsFromCache: 0,
      yearsNewlyScraped: 0,
      done: false,
    },
    compilation,
  );

  for (let i = 0; i < targets.length; i++) {
    const ref = targets[i];

    if (!forceRescrape && hasCompiledDay(compilation, ref.year, ref.month, day)) {
      issues.push(...getCompiledDayIssues(compilation, ref.year, ref.month, day));
      yearsFromCache += 1;
      continue;
    }

    scrapeJobs += 1;
    try {
      const scraped = await withNupepaTab(monthCalendarUrl(ref.year, ref.month), async (tabId) =>
        sendToTab(tabId, {
          type: 'NUPEPA_SCRAPE_MONTH',
          year: ref.year,
          month: ref.month,
        }),
      );
      if (scraped?.challenge) {
        errors.push({
          year: ref.year,
          message: 'Cloudflare challenge — open nupepa.org once, then retry',
        });
        continue;
      }

      /** @type {Record<number, Issue[]>} */
      const daysMap = scraped?.days && typeof scraped.days === 'object' ? scraped.days : {};
      // Ensure the requested day exists in the map (even if empty) so we don't re-scrape forever.
      if (!(day in daysMap)) daysMap[day] = [];

      compilation = mergeMonthIntoCompilation(compilation, ref.year, ref.month, daysMap);
      await saveCompilation(compilation);
      yearsNewlyScraped += 1;
      issues.push(...getCompiledDayIssues(compilation, ref.year, ref.month, day));
    } catch (err) {
      errors.push({
        year: ref.year,
        message: err instanceof Error ? err.message : String(err),
      });
    }

    await broadcastProgress(
      {
        phase: 'months',
        completed: scrapeJobs,
        total: Math.max(totalJobs, scrapeJobs),
        currentYear: ref.year,
        currentMonth: ref.month,
        month,
        day,
        yearsFromCache,
        yearsNewlyScraped,
        done: false,
      },
      compilation,
    );
  }

  issues.sort((a, b) => a.year - b.year || a.title.localeCompare(b.title));

  const result = {
    month,
    day,
    yearsScanned: targets.length,
    yearsWithMonth: targets.length,
    yearsFromCache,
    yearsNewlyScraped,
    issues,
    errors,
    compilation,
  };

  await chrome.storage.local.set({ nupepaLastThisDay: result });
  await broadcastProgress(
    {
      phase: 'done',
      completed: scrapeJobs,
      total: Math.max(totalJobs, scrapeJobs),
      month,
      day,
      yearsFromCache,
      yearsNewlyScraped,
      done: true,
    },
    compilation,
  );

  return result;
}

/**
 * @param {object} progress
 * @param {NupepaCompilation} [compilation]
 */
async function broadcastProgress(progress, compilation) {
  /** @type {Record<string, unknown>} */
  const payload = { ...progress };
  if (compilation) {
    payload.monthsCompiled = compiledMonthCount(compilation);
    payload.issueCount = compiledIssueCount(compilation);
  }
  await chrome.storage.local.set({ nupepaFetchProgress: payload });
  const tabs = await chrome.tabs.query({
    url: ['http://localhost:8085/*', 'http://127.0.0.1:8085/*'],
  });
  for (const tab of tabs) {
    if (!tab.id) continue;
    try {
      // Push progress always; include compilation so the app can live-update without polling.
      await chrome.tabs.sendMessage(tab.id, {
        type: 'NUPEPA_PROGRESS',
        progress: payload,
        compilation: compilation || null,
      });
    } catch {
      /* tab may not have bridge yet */
    }
  }
}

/**
 * Scrape every available year-month once into the compilation.
 * @param {{ forceRescrape?: boolean, yearFrom?: number, yearTo?: number }} [opts]
 */
async function fetchAll(opts = {}) {
  if (fetchAllRunning) {
    throw new Error('Fetch all is already running');
  }
  fetchAllRunning = true;
  try {
    await ready;
    let months = cachedMonths;
    if (!months.length) {
      const live = await withNupepaTab(topCalendarUrl(), async (tabId) =>
        sendToTab(tabId, { type: 'NUPEPA_SCRAPE_TOP_CALENDAR' }),
      );
      if (live?.months?.length) {
        months = live.months;
        cachedMonths = months;
        await chrome.storage.local.set({ nupepaAvailableMonths: months });
      }
    }

    const yearFrom = opts.yearFrom ?? 0;
    const yearTo = opts.yearTo ?? 9999;
    const forceRescrape = opts.forceRescrape === true;
    const targets = months.filter((m) => m.year >= yearFrom && m.year <= yearTo);

    let compilation = await loadCompilation();
    /** @type {{ year: number, month: number, message: string }[]} */
    const errors = [];
    let monthsFromCache = 0;
    let monthsNewlyScraped = 0;
    let scrapeJobs = 0;
    const toScrape = targets.filter(
      (ref) => forceRescrape || !hasCompiledMonth(compilation, ref.year, ref.month),
    );
    const totalJobs = toScrape.length;

    await broadcastProgress(
      {
        phase: 'all',
        completed: 0,
        total: totalJobs,
        monthsFromCache: targets.length - totalJobs,
        monthsNewlyScraped: 0,
        done: false,
      },
      compilation,
    );

    for (const ref of targets) {
      if (!forceRescrape && hasCompiledMonth(compilation, ref.year, ref.month)) {
        monthsFromCache += 1;
        continue;
      }

      scrapeJobs += 1;
      try {
        const scraped = await withNupepaTab(monthCalendarUrl(ref.year, ref.month), async (tabId) =>
          sendToTab(tabId, {
            type: 'NUPEPA_SCRAPE_MONTH',
            year: ref.year,
            month: ref.month,
          }),
        );
        if (scraped?.challenge) {
          errors.push({
            year: ref.year,
            month: ref.month,
            message: 'Cloudflare challenge — open nupepa.org once, then retry',
          });
        } else {
          const daysMap = scraped?.days && typeof scraped.days === 'object' ? scraped.days : {};
          compilation = mergeMonthIntoCompilation(compilation, ref.year, ref.month, daysMap);
          await saveCompilation(compilation);
          monthsNewlyScraped += 1;
        }
      } catch (err) {
        errors.push({
          year: ref.year,
          month: ref.month,
          message: err instanceof Error ? err.message : String(err),
        });
      }

      await broadcastProgress(
        {
          phase: 'all',
          completed: scrapeJobs,
          total: Math.max(totalJobs, scrapeJobs),
          currentYear: ref.year,
          currentMonth: ref.month,
          monthsFromCache,
          monthsNewlyScraped,
          done: false,
        },
        compilation,
      );
    }

    const result = {
      monthsTotal: targets.length,
      monthsFromCache,
      monthsNewlyScraped,
      issueCount: compiledIssueCount(compilation),
      errors,
      compilation,
    };

    await broadcastProgress(
      {
        phase: 'all',
        completed: scrapeJobs,
        total: Math.max(totalJobs, scrapeJobs),
        monthsFromCache,
        monthsNewlyScraped,
        done: true,
      },
      compilation,
    );
    await chrome.storage.local.set({ nupepaLastFetchAll: result });

    return result;
  } finally {
    fetchAllRunning = false;
  }
}

/**
 * Scrape one year-month into the compilation (all days).
 * @param {number} year
 * @param {number} month
 * @param {{ forceRescrape?: boolean }} [opts]
 */
async function scrapeYearMonth(year, month, opts = {}) {
  await ready;
  let compilation = await loadCompilation();
  if (!opts.forceRescrape && hasCompiledMonth(compilation, year, month)) {
    return { year, month, fromCache: true, compilation };
  }

  const scraped = await withNupepaTab(monthCalendarUrl(year, month), async (tabId) =>
    sendToTab(tabId, { type: 'NUPEPA_SCRAPE_MONTH', year, month }),
  );
  if (scraped?.challenge) {
    throw new Error('Cloudflare challenge — open nupepa.org once, then retry');
  }
  const daysMap = scraped?.days && typeof scraped.days === 'object' ? scraped.days : {};
  compilation = mergeMonthIntoCompilation(compilation, year, month, daysMap);
  await saveCompilation(compilation);
  return { year, month, fromCache: false, compilation };
}

/**
 * @param {string} documentId
 */
async function scrapeDocument(documentId) {
  return withNupepaTab(documentUrl(documentId), async (tabId) =>
    sendToTab(tabId, { type: 'NUPEPA_SCRAPE_DOCUMENT', documentId }),
  );
}

/**
 * @param {string} objectId
 * @param {'NUPEPA_SCRAPE_ARTICLE' | 'NUPEPA_SCRAPE_PAGE'} type
 * @param {string} key
 */
async function scrapeObject(objectId, type, key) {
  const viewUrl = `https://www.nupepa.org/?a=d&d=${encodeURIComponent(objectId)}&e=-------en-20--1--txt-txIN%7CtxNU%7CtxTR%7CtxTI---------`;
  return withNupepaTab(viewUrl, async (tabId) => sendToTab(tabId, { type, [key]: objectId }));
}

chrome.runtime.onInstalled.addListener(async () => {
  await ready;
  const stored = await chrome.storage.local.get(['nupepaAvailableMonths', COMPILATION_STORAGE_KEY]);
  if (Array.isArray(stored.nupepaAvailableMonths) && stored.nupepaAvailableMonths.length) {
    cachedMonths = stored.nupepaAvailableMonths;
  }
  if (!stored[COMPILATION_STORAGE_KEY]) {
    await saveCompilation(emptyCompilation());
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return;

  if (message.type === 'NUPEPA_PING') {
    sendResponse({ ok: true, version: VERSION });
    return;
  }

  if (message.type === 'NUPEPA_GET_COMPILATION') {
    loadCompilation()
      .then((compilation) => sendResponse({ ok: true, compilation }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message.type === 'NUPEPA_GET_PROGRESS') {
    chrome.storage.local
      .get(['nupepaFetchProgress'])
      .then((stored) =>
        sendResponse({
          ok: true,
          progress: stored.nupepaFetchProgress || null,
          fetchAllRunning,
        }),
      )
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message.type === 'NUPEPA_FETCH_ALL') {
    fetchAll({
      forceRescrape: message.forceRescrape === true,
      yearFrom: message.yearFrom,
      yearTo: message.yearTo,
    })
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message.type === 'NUPEPA_SCRAPE_YEAR_MONTH') {
    const year = Number(message.year);
    const month = Number(message.month);
    if (!year || !month) {
      sendResponse({ ok: false, error: 'year and month required' });
      return;
    }
    scrapeYearMonth(year, month, { forceRescrape: message.forceRescrape === true })
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message.type === 'NUPEPA_SCRAPE_DOCUMENT') {
    const documentId = String(message.documentId || '');
    if (!documentId) {
      sendResponse({ ok: false, error: 'documentId required' });
      return;
    }
    scrapeDocument(documentId)
      .then((result) => {
        if (result?.challenge) {
          sendResponse({
            ok: false,
            error: 'Cloudflare challenge — open nupepa.org once, then retry',
          });
          return;
        }
        if (!result?.document) {
          sendResponse({ ok: false, error: result?.error || 'Document scrape failed' });
          return;
        }
        sendResponse({ ok: true, document: result.document });
      })
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message.type === 'NUPEPA_SCRAPE_ARTICLE') {
    const articleId = String(message.articleId || '');
    if (!articleId) {
      sendResponse({ ok: false, error: 'articleId required' });
      return;
    }
    scrapeObject(articleId, 'NUPEPA_SCRAPE_ARTICLE', 'articleId')
      .then((result) => {
        if (result?.challenge) {
          sendResponse({
            ok: false,
            error: 'Cloudflare challenge — open nupepa.org once, then retry',
          });
          return;
        }
        if (!result?.article) {
          sendResponse({ ok: false, error: result?.error || 'Article scrape failed' });
          return;
        }
        sendResponse({ ok: true, article: result.article });
      })
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message.type === 'NUPEPA_SCRAPE_PAGE') {
    const pageId = String(message.pageId || '');
    if (!pageId) {
      sendResponse({ ok: false, error: 'pageId required' });
      return;
    }
    scrapeObject(pageId, 'NUPEPA_SCRAPE_PAGE', 'pageId')
      .then((result) => {
        if (result?.challenge) {
          sendResponse({
            ok: false,
            error: 'Cloudflare challenge — open nupepa.org once, then retry',
          });
          return;
        }
        if (!result?.page) {
          sendResponse({ ok: false, error: result?.error || 'Page scrape failed' });
          return;
        }
        sendResponse({ ok: true, page: result.page });
      })
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message.type === 'NUPEPA_FETCH_IMAGE') {
    const url = String(message.url || '');
    if (!url) {
      sendResponse({ ok: false, error: 'url required' });
      return;
    }
    // Open a lightweight nupepa tab so the content script can fetch with CF cookies.
    const host = 'https://www.nupepa.org/?a=p&p=home';
    withNupepaTab(host, async (tabId) =>
      sendToTab(tabId, { type: 'NUPEPA_FETCH_IMAGE', url }),
    )
      .then((result) => {
        if (result?.challenge) {
          sendResponse({
            ok: false,
            error: 'Cloudflare challenge — open nupepa.org once, then retry',
          });
          return;
        }
        if (!result?.dataUrl) {
          sendResponse({ ok: false, error: result?.error || 'Image fetch failed' });
          return;
        }
        sendResponse({ ok: true, dataUrl: result.dataUrl });
      })
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message.type === 'NUPEPA_FETCH_THIS_DAY') {
    const month = Number(message.month);
    const day = Number(message.day);
    if (!month || !day) {
      sendResponse({ ok: false, error: 'month and day required' });
      return;
    }
    fetchThisDay(month, day, {
      useCachedMonths: message.useCachedMonths !== false,
      yearFrom: message.yearFrom,
      yearTo: message.yearTo,
      forceRescrape: message.forceRescrape === true,
    })
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }
});
