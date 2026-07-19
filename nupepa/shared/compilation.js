/** @typedef {import('./types').NupepaIssue} NupepaIssue */

export const NUPEPA_COMPILATION_VERSION = 1;

/**
 * @typedef {{ scrapedAt: number, issues: NupepaIssue[] }} NupepaCompiledDay
 * @typedef {{
 *   version: number,
 *   updatedAt: number,
 *   days: Record<string, NupepaCompiledDay>,
 *   months: Record<string, { scrapedAt: number }>,
 * }} NupepaCompilation
 */

/** @returns {NupepaCompilation} */
export function emptyCompilation() {
  return {
    version: NUPEPA_COMPILATION_VERSION,
    updatedAt: 0,
    days: {},
    months: {},
  };
}

/**
 * @param {number} year
 * @param {number} month
 * @param {number} day
 */
export function dayKey(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * @param {number} year
 * @param {number} month
 */
export function monthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * @param {string} key
 * @returns {{ year: number, month: number, day: number } | null}
 */
export function parseDayKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/**
 * @param {unknown} value
 * @returns {value is NupepaCompilation}
 */
export function isCompilation(value) {
  if (!value || typeof value !== 'object') return false;
  const v = /** @type {Record<string, unknown>} */ (value);
  return v.version === NUPEPA_COMPILATION_VERSION && typeof v.days === 'object' && v.days != null;
}

/**
 * @param {unknown} value
 * @returns {NupepaCompilation}
 */
export function normalizeCompilation(value) {
  if (!isCompilation(value)) return emptyCompilation();
  return {
    version: NUPEPA_COMPILATION_VERSION,
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
    days: value.days ?? {},
    months: value.months && typeof value.months === 'object' ? value.months : {},
  };
}

/**
 * @param {NupepaCompilation} compilation
 * @param {number} year
 * @param {number} month
 * @param {Record<number, NupepaIssue[]>} days
 * @param {number} [scrapedAt]
 * @returns {NupepaCompilation}
 */
export function mergeMonthIntoCompilation(compilation, year, month, days, scrapedAt = Date.now()) {
  /** @type {NupepaCompilation} */
  const next = {
    ...compilation,
    updatedAt: scrapedAt,
    days: { ...compilation.days },
    months: { ...compilation.months, [monthKey(year, month)]: { scrapedAt } },
  };

  for (const [dayStr, issues] of Object.entries(days)) {
    const day = Number(dayStr);
    if (!Number.isFinite(day) || day < 1 || day > 31) continue;
    next.days[dayKey(year, month, day)] = {
      scrapedAt,
      issues: issues.map((issue) => ({
        ...issue,
        year,
        month,
        day,
      })),
    };
  }

  return next;
}

/**
 * @param {NupepaCompilation} compilation
 * @param {number} year
 * @param {number} month
 * @param {number} day
 */
export function hasCompiledDay(compilation, year, month, day) {
  return dayKey(year, month, day) in compilation.days;
}

/**
 * @param {NupepaCompilation} compilation
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @returns {NupepaIssue[]}
 */
export function getCompiledDayIssues(compilation, year, month, day) {
  return compilation.days[dayKey(year, month, day)]?.issues ?? [];
}

/**
 * @param {NupepaCompilation} compilation
 * @param {number} month
 * @param {number} day
 * @param {{ yearFrom?: number, yearTo?: number }} [opts]
 * @returns {NupepaIssue[]}
 */
export function issuesForMonthDay(compilation, month, day, opts = {}) {
  const yearFrom = opts.yearFrom ?? 0;
  const yearTo = opts.yearTo ?? 9999;
  const suffix = `-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  /** @type {NupepaIssue[]} */
  const issues = [];
  for (const [key, entry] of Object.entries(compilation.days)) {
    if (!key.endsWith(suffix)) continue;
    const parsed = parseDayKey(key);
    if (!parsed) continue;
    if (parsed.year < yearFrom || parsed.year > yearTo) continue;
    issues.push(...entry.issues);
  }
  issues.sort((a, b) => a.year - b.year || a.title.localeCompare(b.title));
  return issues;
}

/**
 * @param {NupepaCompilation} compilation
 * @param {number} month
 * @param {number} day
 * @param {{ yearFrom?: number, yearTo?: number }} [opts]
 */
export function compiledYearCount(compilation, month, day, opts = {}) {
  const yearFrom = opts.yearFrom ?? 0;
  const yearTo = opts.yearTo ?? 9999;
  const suffix = `-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  let n = 0;
  for (const key of Object.keys(compilation.days)) {
    if (!key.endsWith(suffix)) continue;
    const parsed = parseDayKey(key);
    if (!parsed) continue;
    if (parsed.year < yearFrom || parsed.year > yearTo) continue;
    n += 1;
  }
  return n;
}

/**
 * @param {NupepaCompilation} a
 * @param {NupepaCompilation} b
 * @returns {NupepaCompilation}
 */
export function mergeCompilations(a, b) {
  const out = emptyCompilation();
  out.updatedAt = Math.max(a.updatedAt, b.updatedAt);
  for (const src of [a, b]) {
    for (const [key, entry] of Object.entries(src.days)) {
      const prev = out.days[key];
      if (!prev || entry.scrapedAt >= prev.scrapedAt) out.days[key] = entry;
    }
    for (const [key, entry] of Object.entries(src.months)) {
      const prev = out.months[key];
      if (!prev || entry.scrapedAt >= prev.scrapedAt) out.months[key] = entry;
    }
  }
  return out;
}

/**
 * @param {NupepaCompilation} compilation
 * @param {number} year
 * @param {number} month
 */
export function hasCompiledMonth(compilation, year, month) {
  if (monthKey(year, month) in compilation.months) return true;
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;
  return Object.keys(compilation.days).some((key) => key.startsWith(prefix));
}

/**
 * Issues for one calendar month in one year, grouped by day (1–31).
 * @param {NupepaCompilation} compilation
 * @param {number} year
 * @param {number} month
 * @returns {{ day: number, issues: NupepaIssue[], compiled: boolean }[]}
 */
export function dayEntriesForYearMonth(compilation, year, month) {
  /** @type {{ day: number, issues: NupepaIssue[], compiled: boolean }[]} */
  const entries = [];
  for (let day = 1; day <= 31; day++) {
    const key = dayKey(year, month, day);
    const compiled = key in compilation.days;
    if (!compiled) continue;
    entries.push({
      day,
      issues: compilation.days[key].issues,
      compiled: true,
    });
  }
  return entries;
}

/**
 * Across all years: for a calendar month, group issues by day-of-month.
 * @param {NupepaCompilation} compilation
 * @param {number} month
 * @returns {{ day: number, issues: NupepaIssue[], yearCount: number }[]}
 */
export function dayEntriesForMonthAcrossYears(compilation, month) {
  /** @type {Map<number, NupepaIssue[]>} */
  const byDay = new Map();
  /** @type {Map<number, Set<number>>} */
  const yearsByDay = new Map();

  for (const [key, entry] of Object.entries(compilation.days)) {
    const parsed = parseDayKey(key);
    if (!parsed || parsed.month !== month) continue;
    if (!byDay.has(parsed.day)) byDay.set(parsed.day, []);
    if (!yearsByDay.has(parsed.day)) yearsByDay.set(parsed.day, new Set());
    byDay.get(parsed.day).push(...entry.issues);
    yearsByDay.get(parsed.day).add(parsed.year);
  }

  /** @type {{ day: number, issues: NupepaIssue[], yearCount: number }[]} */
  const entries = [];
  for (let day = 1; day <= 31; day++) {
    const issues = byDay.get(day);
    if (!issues) continue;
    issues.sort((a, b) => a.year - b.year || a.title.localeCompare(b.title));
    entries.push({
      day,
      issues,
      yearCount: yearsByDay.get(day)?.size ?? 0,
    });
  }
  return entries;
}

/**
 * Count unique year-months present in the compilation.
 * @param {NupepaCompilation} compilation
 */
export function compiledMonthCount(compilation) {
  const keys = new Set(Object.keys(compilation.months));
  for (const key of Object.keys(compilation.days)) {
    const parsed = parseDayKey(key);
    if (parsed) keys.add(monthKey(parsed.year, parsed.month));
  }
  return keys.size;
}

/**
 * Count total issues stored in the compilation.
 * @param {NupepaCompilation} compilation
 */
export function compiledIssueCount(compilation) {
  let n = 0;
  for (const entry of Object.values(compilation.days)) {
    n += entry.issues?.length ?? 0;
  }
  return n;
}
