export type NupepaMonthRef = {
  year: number;
  month: number;
};

export type NupepaIssue = {
  title: string;
  documentId: string;
  href: string;
  url: string;
  year: number;
  month: number;
  day: number;
};

export type NupepaDayCell = {
  day: number;
  issueCountLabel: string | null;
  issues: Omit<NupepaIssue, 'year' | 'month' | 'day'>[];
};

export type NupepaThisDayResult = {
  month: number;
  day: number;
  yearsScanned: number;
  yearsWithMonth: number;
  /** Years already in the saved compilation (no network). */
  yearsFromCache: number;
  /** Years newly scraped this run. */
  yearsNewlyScraped: number;
  issues: NupepaIssue[];
  errors: { year: number; message: string }[];
  /** Full compilation snapshot after this run (for app persistence). */
  compilation?: import('./compilation').NupepaCompilation;
};

export type NupepaFetchProgress = {
  phase: 'calendar' | 'months' | 'done' | 'all';
  completed: number;
  total: number;
  currentYear?: number;
  currentMonth?: number;
  monthsFromCache?: number;
  monthsNewlyScraped?: number;
  /** Running totals from the extension compilation store. */
  monthsCompiled?: number;
  issueCount?: number;
  done?: boolean;
};

export type NupepaFetchAllResult = {
  monthsTotal: number;
  monthsFromCache: number;
  monthsNewlyScraped: number;
  issueCount: number;
  errors: { year: number; month: number; message: string }[];
  compilation: import('./compilation').NupepaCompilation;
};

/** Article / logical section in an issue (from Veridian TOC). */
export type NupepaArticleRef = {
  id: string;
  title: string;
  type: string;
  firstPageId: string | null;
};

export type NupepaPageRef = {
  id: string;
  pageNumber: number;
  imageUrl: string | null;
};

export type NupepaDocumentToc = {
  documentId: string;
  title: string | null;
  date: string | null;
  publication: string | null;
  articles: NupepaArticleRef[];
  pages: NupepaPageRef[];
  scrapedAt: number;
};

export type NupepaPageBlock = {
  id: string;
  title: string;
  sectionId: string | null;
  /** Veridian Location on the page image: X,Y,Width,Height pixels. */
  location?: { x: number; y: number; width: number; height: number } | null;
};

export type NupepaPageContent = {
  id: string;
  pageNumber: number;
  imageUrl: string | null;
  /** In-memory data URL from extension fetch (not persisted). */
  imageDataUrl?: string | null;
  imageHtml: string | null;
  pdfUrl?: string | null;
  blocks: NupepaPageBlock[];
  scrapedAt: number;
};

export type NupepaArticleContent = {
  id: string;
  title: string;
  type: string;
  textHtml: string;
  textPlain: string;
  /**
   * User-corrected OCR for this section/article. When set, the reader shows this
   * instead of scraped `textPlain`, and rescrapes preserve it.
   */
  textEdited?: string | null;
  textEditedAt?: number | null;
  imageUrls: string[];
  /** In-memory data URLs from extension fetch (not persisted). */
  imageDataUrls?: string[];
  viewUrl: string;
  scrapedAt: number;
};
