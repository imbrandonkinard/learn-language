import type { NupepaIssue } from './types';

export declare const NUPEPA_COMPILATION_VERSION: 1;

export type NupepaCompiledDay = {
  scrapedAt: number;
  issues: NupepaIssue[];
};

export type NupepaCompilation = {
  version: typeof NUPEPA_COMPILATION_VERSION;
  updatedAt: number;
  days: Record<string, NupepaCompiledDay>;
  months: Record<string, { scrapedAt: number }>;
};

export declare function emptyCompilation(): NupepaCompilation;
export declare function dayKey(year: number, month: number, day: number): string;
export declare function monthKey(year: number, month: number): string;
export declare function parseDayKey(
  key: string,
): { year: number; month: number; day: number } | null;
export declare function isCompilation(value: unknown): value is NupepaCompilation;
export declare function normalizeCompilation(value: unknown): NupepaCompilation;
export declare function mergeMonthIntoCompilation(
  compilation: NupepaCompilation,
  year: number,
  month: number,
  days: Record<number, NupepaIssue[]>,
  scrapedAt?: number,
): NupepaCompilation;
export declare function hasCompiledDay(
  compilation: NupepaCompilation,
  year: number,
  month: number,
  day: number,
): boolean;
export declare function getCompiledDayIssues(
  compilation: NupepaCompilation,
  year: number,
  month: number,
  day: number,
): NupepaIssue[];
export declare function issuesForMonthDay(
  compilation: NupepaCompilation,
  month: number,
  day: number,
  opts?: { yearFrom?: number; yearTo?: number },
): NupepaIssue[];
export declare function compiledYearCount(
  compilation: NupepaCompilation,
  month: number,
  day: number,
  opts?: { yearFrom?: number; yearTo?: number },
): number;
export declare function mergeCompilations(
  a: NupepaCompilation,
  b: NupepaCompilation,
): NupepaCompilation;
export declare function hasCompiledMonth(
  compilation: NupepaCompilation,
  year: number,
  month: number,
): boolean;
export declare function dayEntriesForYearMonth(
  compilation: NupepaCompilation,
  year: number,
  month: number,
): { day: number; issues: NupepaIssue[]; compiled: boolean }[];
export declare function dayEntriesForMonthAcrossYears(
  compilation: NupepaCompilation,
  month: number,
): { day: number; issues: NupepaIssue[]; yearCount: number }[];
export declare function compiledMonthCount(compilation: NupepaCompilation): number;
export declare function compiledIssueCount(compilation: NupepaCompilation): number;
