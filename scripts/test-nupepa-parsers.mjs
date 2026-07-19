import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseTopCalendarHtml } from '../nupepa/shared/parseTopCalendar.js';
import { issuesForDay, parseMonthPageHtml } from '../nupepa/shared/parseMonthPage.js';
import {
  dayEntriesForMonthAcrossYears,
  dayEntriesForYearMonth,
  emptyCompilation,
  hasCompiledDay,
  hasCompiledMonth,
  issuesForMonthDay,
  mergeMonthIntoCompilation,
} from '../nupepa/shared/compilation.js';
import {
  FIXTURE_ARTICLE_XML,
  FIXTURE_DOCUMENT_XML,
} from '../nupepa/shared/fixtures/document-xml-snippets.js';
import { parseDocumentXml, parseLogicalSectionXml, parsePageXml } from '../nupepa/shared/parseDocumentXml.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const top = readFileSync(join(root, 'nupepa/shared/fixtures/top-calendar-snippet.html'), 'utf8');
const month = readFileSync(join(root, 'nupepa/shared/fixtures/month-1862-07-snippet.html'), 'utf8');

const months = parseTopCalendarHtml(top);
if (months.length < 2) throw new Error(`expected top calendar months, got ${months.length}`);

const cells = parseMonthPageHtml(month, { year: 1862, month: 7 });
const day17 = issuesForDay(cells, 17, { year: 1862, month: 7 });
if (day17.length !== 1 || day17[0].documentId !== 'KHP18620717-01') {
  throw new Error(`expected Ka Hoku issue on 1862-07-17, got ${JSON.stringify(day17)}`);
}

const empty = issuesForDay(cells, 1, { year: 1862, month: 7 });
if (empty.length !== 0) throw new Error('day 1 should have no issues in fixture');

const toc = parseDocumentXml(FIXTURE_DOCUMENT_XML, 'KHP18620717-01');
if (toc.pages.length !== 2) throw new Error(`expected 2 pages, got ${toc.pages.length}`);
if (!toc.articles.some((a) => a.id === 'KHP18620717-01.2.3')) {
  throw new Error(`expected Hiiaka article in TOC: ${JSON.stringify(toc.articles)}`);
}
const article = parseLogicalSectionXml(FIXTURE_ARTICLE_XML, 'KHP18620717-01.2.3');
if (!article.textPlain.includes('Hiiakaikapoliopele')) {
  throw new Error(`article text missing: ${article.textPlain}`);
}
if (!article.imageUrls.length) throw new Error('expected article clip image url');

const pageParsed = parsePageXml(
  '<Page><PageMetadata><PageID>KHP18620717-01.1.1</PageID><PageNumber>1</PageNumber></PageMetadata></Page>',
  'KHP18620717-01.1.1',
);
if (
  !pageParsed.imageUrl ||
  !pageParsed.imageUrl.includes('a=is') ||
  !pageParsed.imageUrl.includes('KHP18620717-01.1.1')
) {
  throw new Error(`expected image-server fallback URL, got ${pageParsed.imageUrl}`);
}

/** @type {Record<number, import('../nupepa/shared/types').NupepaIssue[]>} */
const daysMap = {};
for (const cell of cells) {
  daysMap[cell.day] = issuesForDay(cells, cell.day, { year: 1862, month: 7 });
}
let compilation = emptyCompilation();
if (hasCompiledDay(compilation, 1862, 7, 17)) {
  throw new Error('empty compilation should not have 1862-07-17');
}
compilation = mergeMonthIntoCompilation(compilation, 1862, 7, daysMap, 1);
if (!hasCompiledDay(compilation, 1862, 7, 17)) {
  throw new Error('after merge, 1862-07-17 should be compiled');
}
if (!hasCompiledDay(compilation, 1862, 7, 1)) {
  throw new Error('empty day 1 should still be marked compiled');
}
const fromComp = issuesForMonthDay(compilation, 7, 17);
if (fromComp.length !== 1 || fromComp[0].documentId !== 'KHP18620717-01') {
  throw new Error(`compilation lookup failed: ${JSON.stringify(fromComp)}`);
}
// Second merge should not require re-scrape semantics: day already present.
if (!hasCompiledDay(compilation, 1862, 7, 17)) {
  throw new Error('compiled day must remain after merge');
}
if (!hasCompiledMonth(compilation, 1862, 7)) {
  throw new Error('July 1862 should count as compiled month');
}
const ym = dayEntriesForYearMonth(compilation, 1862, 7);
if (!ym.some((e) => e.day === 17 && e.issues.length === 1)) {
  throw new Error('year-month day entries missing July 17');
}
const across = dayEntriesForMonthAcrossYears(compilation, 7);
if (!across.some((e) => e.day === 17 && e.issues.length === 1)) {
  throw new Error('across-years July entries missing day 17');
}

console.log('nupepa parsers + compilation ok');
