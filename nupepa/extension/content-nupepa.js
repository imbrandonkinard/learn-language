/**
 * Runs on nupepa.org — scrapes calendar DOM + Veridian XML after Cloudflare has cleared.
 */

function decodeHref(href) {
  return String(href || '').replace(/&amp;/g, '&');
}

function documentIdFromHref(href) {
  const decoded = decodeHref(href);
  const m = /[?&]d=([^&]+)/.exec(decoded);
  return m ? decodeURIComponent(m[1]) : null;
}

function isChallengePage() {
  const t = (document.title || '').toLowerCase();
  return t.includes('just a moment') || !!document.querySelector('#challenge-error-text');
}

function scrapeTopCalendar() {
  const root = document.querySelector('#datebrowserrichardtoplevelcalendar');
  if (!root) return { months: [], error: 'Top calendar not found' };
  /** @type {{ year: number, month: number }[]} */
  const months = [];
  const seen = new Set();
  root.querySelectorAll('a.nav-link[href*="cl=CL2."]').forEach((a) => {
    const href = decodeHref(a.getAttribute('href') || '');
    const m = /cl=CL2\.(\d{4})\.(\d{2})/i.exec(href);
    if (!m) return;
    const key = `${m[1]}-${m[2]}`;
    if (seen.has(key)) return;
    seen.add(key);
    months.push({ year: Number(m[1]), month: Number(m[2]) });
  });
  months.sort((a, b) => a.year - b.year || a.month - b.month);
  return { months };
}

/**
 * Scrape every day cell on the month page (one visit → all dates compiled).
 * @param {{ year: number, month: number }} ctx
 */
function scrapeMonth(ctx) {
  if (isChallengePage()) {
    return { challenge: true, days: {} };
  }

  /** @type {Record<number, object[]>} */
  const days = {};
  const cells = document.querySelectorAll('.datebrowserrichardmonthlevelcalendardaycell');
  cells.forEach((cell) => {
    const dayEl = cell.querySelector('b.hiddenwhensmall');
    if (!dayEl) return;
    const cellDay = Number((dayEl.textContent || '').trim());
    if (!Number.isFinite(cellDay) || cellDay < 1 || cellDay > 31) return;

    /** @type {object[]} */
    const issues = [];
    cell.querySelectorAll('a[href*="a=d"]').forEach((a) => {
      const href = decodeHref(a.getAttribute('href') || '');
      const documentId = documentIdFromHref(href);
      if (!documentId) return;
      const title = (a.textContent || '').trim() || documentId;
      const url = href.startsWith('http')
        ? href
        : `https://www.nupepa.org${href.startsWith('/') ? '' : '/'}${href}`;
      issues.push({
        title,
        documentId,
        href,
        url,
        year: ctx.year,
        month: ctx.month,
        day: cellDay,
      });
    });
    days[cellDay] = issues;
  });

  return { challenge: false, days };
}

/**
 * @param {string} objectId
 */
async function fetchXml(objectId) {
  const url = `/?a=d&d=${encodeURIComponent(objectId)}&f=XML`;
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`XML fetch failed (${res.status}) for ${objectId}`);
  return res.text();
}

/**
 * @param {string} documentId
 */
async function scrapeDocument(documentId) {
  if (isChallengePage()) return { challenge: true, document: null };
  const parse = globalThis.__nupepaDoc;
  if (!parse) return { ok: false, error: 'Document parser missing' };

  try {
    const xml = await fetchXml(documentId);
    if (/just a moment/i.test(xml) || /challenge-error/i.test(xml)) {
      return { challenge: true, document: null };
    }
    if (/<Error[\s>]/i.test(xml)) {
      const domFallback = parse.scrapeDocumentFromDom(documentId);
      if (domFallback.articles.length) return { challenge: false, document: domFallback };
      throw new Error('Document XML error');
    }
    const documentToc = parse.parseDocumentXml(xml, documentId);
    if (!documentToc.articles.length) {
      const domFallback = parse.scrapeDocumentFromDom(documentId);
      if (domFallback.articles.length) {
        documentToc.articles = domFallback.articles;
        documentToc.fromDom = true;
      }
    }
    return { challenge: false, document: documentToc };
  } catch (err) {
    const domFallback = parse.scrapeDocumentFromDom(documentId);
    if (domFallback.articles.length) {
      return { challenge: false, document: domFallback, warning: String(err) };
    }
    throw err;
  }
}

/**
 * @param {string} articleId
 */
async function scrapeArticle(articleId) {
  if (isChallengePage()) return { challenge: true, article: null };
  const parse = globalThis.__nupepaDoc;
  if (!parse) return { ok: false, error: 'Document parser missing' };
  const xml = await fetchXml(articleId);
  if (/just a moment/i.test(xml)) return { challenge: true, article: null };
  const article = parse.parseLogicalSectionXml(xml, articleId);
  /** @type {string[]} */
  const imageDataUrls = [];
  for (const url of article.imageUrls.slice(0, 1)) {
    try {
      imageDataUrls.push(await parse.fetchImageDataUrl(url));
    } catch {
      /* skip failed clip */
    }
  }
  // If XML had no clip URLs, try image-server for the article oid itself.
  if (!imageDataUrls.length) {
    try {
      imageDataUrls.push(await parse.fetchImageDataUrl(parse.imageServerUrl(articleId)));
    } catch {
      /* optional */
    }
  }
  article.imageDataUrls = imageDataUrls;
  return { challenge: false, article };
}

/**
 * @param {string} pageId
 */
async function scrapePage(pageId) {
  if (isChallengePage()) return { challenge: true, page: null };
  const parse = globalThis.__nupepaDoc;
  if (!parse) return { ok: false, error: 'Document parser missing' };
  const xml = await fetchXml(pageId);
  if (/just a moment/i.test(xml)) return { challenge: true, page: null };
  const page = parse.parsePageXml(xml, pageId);
  const imageUrl = page.imageUrl || parse.imageServerUrl(pageId);
  page.imageUrl = imageUrl;
  try {
    page.imageDataUrl = await parse.fetchImageDataUrl(imageUrl);
  } catch (err) {
    // Try bare oid without width.
    try {
      page.imageDataUrl = await parse.fetchImageDataUrl(
        `https://www.nupepa.org/?a=is&oid=${encodeURIComponent(pageId)}`,
      );
    } catch (err2) {
      page.imageError =
        err2 instanceof Error ? err2.message : err instanceof Error ? err.message : String(err2);
    }
  }
  return { challenge: false, page };
}

/**
 * Fetch a remote image via the nupepa session and return a data URL.
 */
async function fetchImage(url) {
  if (isChallengePage()) return { challenge: true, dataUrl: null };
  const parse = globalThis.__nupepaDoc;
  if (!parse) return { ok: false, error: 'Document parser missing' };
  const dataUrl = await parse.fetchImageDataUrl(url);
  return { challenge: false, dataUrl };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  try {
    if (!chrome.runtime?.id) {
      sendResponse?.({ ok: false, error: 'Extension reloaded — refresh this nupepa.org tab.' });
      return;
    }
  } catch {
    return;
  }
  if (!message || typeof message !== 'object') return;

  if (message.type === 'NUPEPA_PAGE_STATUS') {
    sendResponse({
      ok: true,
      challenge: isChallengePage(),
      title: document.title,
      href: location.href,
    });
    return;
  }

  if (message.type === 'NUPEPA_SCRAPE_TOP_CALENDAR') {
    if (isChallengePage()) {
      sendResponse({ ok: false, challenge: true, months: [] });
      return;
    }
    const result = scrapeTopCalendar();
    sendResponse({ ok: !result.error, ...result });
    return;
  }

  if (message.type === 'NUPEPA_SCRAPE_MONTH' || message.type === 'NUPEPA_SCRAPE_DAY') {
    const year = Number(message.year);
    const month = Number(message.month);
    const result = scrapeMonth({ year, month });
    if (message.type === 'NUPEPA_SCRAPE_DAY') {
      const day = Number(message.day);
      sendResponse({
        ok: !result.challenge,
        challenge: result.challenge,
        issues: result.days?.[day] ?? [],
        days: result.days,
      });
      return;
    }
    sendResponse({ ok: !result.challenge, ...result });
    return;
  }

  if (message.type === 'NUPEPA_SCRAPE_DOCUMENT') {
    const documentId = String(message.documentId || '');
    if (!documentId) {
      sendResponse({ ok: false, error: 'documentId required' });
      return;
    }
    scrapeDocument(documentId)
      .then((result) =>
        sendResponse({
          ok: !result.challenge && !!result.document,
          ...result,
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

  if (message.type === 'NUPEPA_SCRAPE_ARTICLE') {
    const articleId = String(message.articleId || '');
    if (!articleId) {
      sendResponse({ ok: false, error: 'articleId required' });
      return;
    }
    scrapeArticle(articleId)
      .then((result) =>
        sendResponse({
          ok: !result.challenge && !!result.article,
          ...result,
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

  if (message.type === 'NUPEPA_SCRAPE_PAGE') {
    const pageId = String(message.pageId || '');
    if (!pageId) {
      sendResponse({ ok: false, error: 'pageId required' });
      return;
    }
    scrapePage(pageId)
      .then((result) =>
        sendResponse({
          ok: !result.challenge && !!result.page,
          ...result,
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

  if (message.type === 'NUPEPA_FETCH_IMAGE') {
    const url = String(message.url || '');
    if (!url) {
      sendResponse({ ok: false, error: 'url required' });
      return;
    }
    fetchImage(url)
      .then((result) =>
        sendResponse({
          ok: !result.challenge && !!result.dataUrl,
          ...result,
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
});
