/** @typedef {import('./types').NupepaMonthRef} NupepaMonthRef */

import { decodeHref, parseClMonth } from './urls.js';

/**
 * Parse the top-level browse-by-date calendar HTML.
 * Linked months are available; bare `<span class="nav-link">` months are empty.
 *
 * @param {string} html
 * @returns {NupepaMonthRef[]}
 */
export function parseTopCalendarHtml(html) {
  if (!html || typeof html !== 'string') return [];
  /** @type {Map<string, NupepaMonthRef>} */
  const map = new Map();

  const linkRe =
    /href="([^"]*cl=CL2\.(\d{4})\.(\d{2})[^"]*)"/gi;
  let m;
  while ((m = linkRe.exec(html)) !== null) {
    const ref = parseClMonth(`CL2.${m[2]}.${m[3]}`);
    if (!ref) continue;
    map.set(`${ref.year}-${ref.month}`, ref);
    void decodeHref(m[1]);
  }

  return [...map.values()].sort((a, b) => a.year - b.year || a.month - b.month);
}
