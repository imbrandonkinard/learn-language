/** @typedef {import('./types').NupepaDayCell} NupepaDayCell */
/** @typedef {import('./types').NupepaIssue} NupepaIssue */

import { absoluteNupepaUrl, decodeHref } from './urls.js';

/**
 * @param {string} href
 * @returns {string | null}
 */
function documentIdFromHref(href) {
  const decoded = decodeHref(href);
  const m = /[?&]d=([^&]+)/.exec(decoded);
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * Decode common HTML entities in titles.
 * @param {string} s
 * @returns {string}
 */
function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

/**
 * Parse a month-level calendar page into day cells with issue links.
 *
 * @param {string} html
 * @param {{ year: number, month: number }} ctx
 * @returns {NupepaDayCell[]}
 */
export function parseMonthPageHtml(html, ctx) {
  if (!html || typeof html !== 'string') return [];

  const cells = [];
  const cellRe =
    /<div class="datebrowserrichardmonthlevelcalendardaycell">([\s\S]*?)<\/div>\s*<\/div>/gi;
  let cellMatch;
  while ((cellMatch = cellRe.exec(html)) !== null) {
    const block = cellMatch[1];
    const dayMatch = /<b class="hiddenwhensmall">(\d{1,2})<\/b>/i.exec(block);
    if (!dayMatch) continue;
    const day = Number(dayMatch[1]);
    const countMatch = /datebrowserrichardmonthdaynumdocs">([^<]+)</i.exec(block);
    const issueCountLabel = countMatch ? decodeEntities(countMatch[1]) : null;

    /** @type {NupepaDayCell['issues']} */
    const issues = [];
    const linkRe =
      /<a[^>]+href="([^"]*[?&](?:amp;)?a=d[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
    let linkMatch;
    while ((linkMatch = linkRe.exec(block)) !== null) {
      const href = decodeHref(linkMatch[1]);
      const documentId = documentIdFromHref(href);
      if (!documentId) continue;
      const title = decodeEntities(linkMatch[2].replace(/<[^>]+>/g, ''));
      issues.push({
        title: title || documentId,
        documentId,
        href,
        url: absoluteNupepaUrl(href),
      });
    }

    cells.push({ day, issueCountLabel, issues });
  }

  // Fallback: if cell wrappers differ, still try to find day+issue pairs via document ids
  if (cells.length === 0) {
    const loose = /hiddenwhensmall">(\d{1,2})<\/b>[\s\S]{0,1200}?href="([^"]*a=d[^"]*)"[^>]*>([^<]+)/gi;
    let looseMatch;
    /** @type {Map<number, NupepaDayCell>} */
    const byDay = new Map();
    while ((looseMatch = loose.exec(html)) !== null) {
      const day = Number(looseMatch[1]);
      const href = decodeHref(looseMatch[2]);
      const documentId = documentIdFromHref(href);
      if (!documentId) continue;
      const title = decodeEntities(looseMatch[3]);
      let cell = byDay.get(day);
      if (!cell) {
        cell = { day, issueCountLabel: null, issues: [] };
        byDay.set(day, cell);
      }
      cell.issues.push({
        title: title || documentId,
        documentId,
        href,
        url: absoluteNupepaUrl(href),
      });
    }
    return [...byDay.values()].sort((a, b) => a.day - b.day);
  }

  void ctx;
  return cells.sort((a, b) => a.day - b.day);
}

/**
 * @param {NupepaDayCell[]} cells
 * @param {number} day
 * @param {{ year: number, month: number }} ctx
 * @returns {NupepaIssue[]}
 */
export function issuesForDay(cells, day, ctx) {
  const cell = cells.find((c) => c.day === day);
  if (!cell) return [];
  return cell.issues.map((issue) => ({
    ...issue,
    year: ctx.year,
    month: ctx.month,
    day,
  }));
}
