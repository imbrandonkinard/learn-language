import type { NupepaDayCell, NupepaIssue, NupepaMonthRef, NupepaThisDayResult } from './types';

export type {
  NupepaDayCell,
  NupepaIssue,
  NupepaMonthRef,
  NupepaThisDayResult,
  NupepaFetchProgress,
  NupepaFetchAllResult,
  NupepaArticleRef,
  NupepaPageRef,
  NupepaPageBlock,
  NupepaDocumentToc,
  NupepaArticleContent,
  NupepaPageContent,
} from './types';

export {
  NUPEPA_ORIGIN,
  NUPEPA_E,
  absoluteNupepaUrl,
  decodeHref,
  topCalendarUrl,
  monthCalendarUrl,
  documentUrl,
  parseClMonth,
} from './urls.js';

export { parseTopCalendarHtml } from './parseTopCalendar.js';
export { parseMonthPageHtml, issuesForDay } from './parseMonthPage.js';
export { collectThisDayIssues, monthsForMonth } from './thisDay.js';
export { CACHED_AVAILABLE_MONTHS, availableMonthsForMonth, availableYears, monthsAvailableInYear, isMonthAvailable, yearsForMonth } from './availableMonths';
export {
  NUPEPA_COMPILATION_VERSION,
  emptyCompilation,
  dayKey,
  monthKey,
  hasCompiledDay,
  hasCompiledMonth,
  getCompiledDayIssues,
  issuesForMonthDay,
  compiledYearCount,
  dayEntriesForYearMonth,
  dayEntriesForMonthAcrossYears,
  compiledMonthCount,
  compiledIssueCount,
  mergeMonthIntoCompilation,
  mergeCompilations,
  normalizeCompilation,
} from './compilation.js';
export type { NupepaCompilation, NupepaCompiledDay } from './compilation';
export {
  loadNupepaCompilation,
  saveNupepaCompilation,
  mergeAndSaveNupepaCompilation,
  mergeNupepaCompilationInMemory,
  clearLegacyAsyncCompilation,
} from './compilationStore';
export {
  NUPEPA_EXTENSION_SOURCE,
  requestNupepaThisDay,
  requestNupepaFetchAll,
  requestNupepaYearMonth,
  requestNupepaDocument,
  requestNupepaArticle,
  requestNupepaPage,
  requestNupepaCompilation,
  requestNupepaProgress,
  subscribeNupepaLiveUpdates,
  pingNupepaExtension,
} from './bridge';
export {
  loadNupepaDocument,
  saveNupepaDocument,
  loadNupepaArticle,
  saveNupepaArticle,
  saveNupepaArticleOcr,
  clearNupepaArticleOcrEdit,
  effectiveArticleOcr,
  mergeArticlePreserveEdits,
  loadNupepaPage,
  saveNupepaPage,
} from './documentStore';
export {
  parseDocumentXml,
  parseLogicalSectionXml,
  parsePageXml,
  htmlToPlainText,
} from './parseDocumentXml.js';
export {
  documentXmlUrl,
  objectXmlUrl,
  objectViewUrl,
} from './urls.js';
