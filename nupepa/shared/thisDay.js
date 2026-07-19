/** @typedef {import('./types').NupepaIssue} NupepaIssue */
/** @typedef {import('./types').NupepaMonthRef} NupepaMonthRef */
/** @typedef {import('./types').NupepaThisDayResult} NupepaThisDayResult */

import { issuesForDay, parseMonthPageHtml } from './parseMonthPage.js';

/**
 * @param {NupepaMonthRef[]} available
 * @param {number} month 1-12
 * @returns {NupepaMonthRef[]}
 */
export function monthsForMonth(available, month) {
  return available.filter((m) => m.month === month);
}

/**
 * Collect issues for a fixed month/day across many year-month HTML pages.
 *
 * @param {object} args
 * @param {number} args.month
 * @param {number} args.day
 * @param {NupepaMonthRef[]} args.availableMonths
 * @param {(ref: NupepaMonthRef) => Promise<string>} args.fetchMonthHtml
 * @param {(progress: { completed: number, total: number, currentYear?: number }) => void} [args.onProgress]
 * @param {number} [args.concurrency]
 * @returns {Promise<NupepaThisDayResult>}
 */
export async function collectThisDayIssues(args) {
  const { month, day, availableMonths, fetchMonthHtml, onProgress, concurrency = 3 } =
    args;
  const targets = monthsForMonth(availableMonths, month);
  /** @type {NupepaIssue[]} */
  const issues = [];
  /** @type {{ year: number, message: string }[]} */
  const errors = [];

  let completed = 0;
  const total = targets.length;

  /**
   * @param {NupepaMonthRef} ref
   */
  async function runOne(ref) {
    try {
      const html = await fetchMonthHtml(ref);
      if (!html || /Just a moment\.\.\.|cf-mitigated|challenge-platform/i.test(html)) {
        throw new Error('Cloudflare challenge page (open nupepa.org in the browser first)');
      }
      const cells = parseMonthPageHtml(html, ref);
      issues.push(...issuesForDay(cells, day, ref));
    } catch (err) {
      errors.push({
        year: ref.year,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      completed += 1;
      onProgress?.({ completed, total, currentYear: ref.year });
    }
  }

  let next = 0;
  async function worker() {
    while (next < targets.length) {
      const i = next++;
      await runOne(targets[i]);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, targets.length)) }, () =>
    worker(),
  );
  await Promise.all(workers);

  issues.sort((a, b) => a.year - b.year || a.title.localeCompare(b.title));

  return {
    month,
    day,
    yearsScanned: total,
    yearsWithMonth: targets.length,
    issues,
    errors,
  };
}
