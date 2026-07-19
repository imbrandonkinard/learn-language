import availableMonthsJson from './fixtures/available-months.json';

import type { NupepaMonthRef } from './types';

/** Snapshot of linked year/months from the nupepa browse-by-date calendar. */
export const CACHED_AVAILABLE_MONTHS: NupepaMonthRef[] = availableMonthsJson as NupepaMonthRef[];

const MONTH_SET = new Set(CACHED_AVAILABLE_MONTHS.map((m) => `${m.year}-${m.month}`));

export function availableMonthsForMonth(month: number): NupepaMonthRef[] {
  return CACHED_AVAILABLE_MONTHS.filter((m) => m.month === month);
}

export function availableYears(): number[] {
  const years = [...new Set(CACHED_AVAILABLE_MONTHS.map((m) => m.year))];
  years.sort((a, b) => a - b);
  return years;
}

export function monthsAvailableInYear(year: number): number[] {
  return CACHED_AVAILABLE_MONTHS.filter((m) => m.year === year)
    .map((m) => m.month)
    .sort((a, b) => a - b);
}

export function isMonthAvailable(year: number, month: number): boolean {
  return MONTH_SET.has(`${year}-${month}`);
}

/** Years that have a given calendar month on nupepa.org. */
export function yearsForMonth(month: number): number[] {
  return availableMonthsForMonth(month).map((m) => m.year);
}
