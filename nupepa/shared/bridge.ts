/** Message contract: Nupepa Chrome extension ↔ Learn Languages web app. */

import type { NupepaCompilation } from '@/nupepa/shared/compilation';
import type {
  NupepaArticleContent,
  NupepaDocumentToc,
  NupepaFetchAllResult,
  NupepaFetchProgress,
  NupepaPageContent,
  NupepaThisDayResult,
} from '@/nupepa/shared/types';
import { mergeAndSaveNupepaCompilation } from '@/nupepa/shared/compilationStore';
import {
  loadNupepaArticle,
  mergeArticlePreserveEdits,
  saveNupepaArticle,
  saveNupepaDocument,
  saveNupepaPage,
} from '@/nupepa/shared/documentStore';

export const NUPEPA_EXTENSION_SOURCE = 'nupepa-extension' as const;

export type NupepaFetchThisDayResultMessage = {
  source: typeof NUPEPA_EXTENSION_SOURCE;
  type: 'NUPEPA_FETCH_THIS_DAY_RESULT';
  requestId: string;
  ok: boolean;
  error: string | null;
  result: NupepaThisDayResult | null;
};

export type NupepaFetchAllResultMessage = {
  source: typeof NUPEPA_EXTENSION_SOURCE;
  type: 'NUPEPA_FETCH_ALL_RESULT';
  requestId: string;
  ok: boolean;
  error: string | null;
  result: NupepaFetchAllResult | null;
};

export type NupepaProgressMessage = {
  source: typeof NUPEPA_EXTENSION_SOURCE;
  type: 'NUPEPA_PROGRESS';
  progress: NupepaFetchProgress | null;
  compilation?: NupepaCompilation | null;
};

export type NupepaExtensionAvailableMessage = {
  source: typeof NUPEPA_EXTENSION_SOURCE;
  type: 'NUPEPA_EXTENSION_AVAILABLE';
  version: string;
};

export type NupepaPongMessage = {
  source: typeof NUPEPA_EXTENSION_SOURCE;
  type: 'NUPEPA_PONG';
  ok: boolean;
  version: string | null;
};

export type NupepaScrapeYearMonthResultMessage = {
  source: typeof NUPEPA_EXTENSION_SOURCE;
  type: 'NUPEPA_SCRAPE_YEAR_MONTH_RESULT';
  requestId: string;
  ok: boolean;
  error: string | null;
  result: {
    year: number;
    month: number;
    fromCache: boolean;
    compilation: NupepaCompilation;
  } | null;
};

export function isNupepaExtensionMessage(data: unknown): data is {
  source: typeof NUPEPA_EXTENSION_SOURCE;
  type: string;
  [key: string]: unknown;
} {
  if (!data || typeof data !== 'object') return false;
  const m = data as Record<string, unknown>;
  return m.source === NUPEPA_EXTENSION_SOURCE && typeof m.type === 'string';
}

export function requestNupepaThisDay(
  month: number,
  day: number,
  opts?: { yearFrom?: number; yearTo?: number; forceRescrape?: boolean },
): Promise<NupepaThisDayResult> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Nupepa extension bridge is web-only'));
  }

  const requestId = `nupepa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('Timed out waiting for Nupepa extension (load nupepa/extension in Chrome)'));
    }, 45 * 60 * 1000);

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      if (!isNupepaExtensionMessage(event.data)) return;
      if (event.data.type !== 'NUPEPA_FETCH_THIS_DAY_RESULT') return;
      if (event.data.requestId !== requestId) return;
      clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      if (!event.data.ok || !event.data.result) {
        reject(new Error(event.data.error || 'Nupepa fetch failed'));
        return;
      }
      const result = event.data.result;
      void (async () => {
        if (result.compilation) {
          await mergeAndSaveNupepaCompilation(result.compilation as NupepaCompilation);
        }
        resolve(result);
      })().catch((err) => reject(err));
    }

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        source: NUPEPA_EXTENSION_SOURCE,
        type: 'NUPEPA_FETCH_THIS_DAY',
        requestId,
        month,
        day,
        useCachedMonths: true,
        yearFrom: opts?.yearFrom,
        yearTo: opts?.yearTo,
        forceRescrape: opts?.forceRescrape === true,
      },
      '*',
    );
  });
}

export function requestNupepaFetchAll(opts?: {
  forceRescrape?: boolean;
  yearFrom?: number;
  yearTo?: number;
  onProgress?: (
    progress: NupepaFetchProgress,
    compilation?: NupepaCompilation | null,
  ) => void;
}): Promise<NupepaFetchAllResult> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Nupepa extension bridge is web-only'));
  }

  const requestId = `nupepa-all-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => {
        window.removeEventListener('message', onMessage);
        reject(
          new Error('Timed out waiting for Fetch all (leave Chrome open; this can take hours)'),
        );
      },
      12 * 60 * 60 * 1000,
    );

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      if (!isNupepaExtensionMessage(event.data)) return;

      if (event.data.type === 'NUPEPA_PROGRESS' && event.data.progress) {
        opts?.onProgress?.(
          event.data.progress as NupepaFetchProgress,
          (event.data.compilation as NupepaCompilation | null | undefined) ?? null,
        );
        return;
      }

      if (event.data.type !== 'NUPEPA_FETCH_ALL_RESULT') return;
      if (event.data.requestId !== requestId) return;
      clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      if (!event.data.ok || !event.data.result) {
        reject(new Error(event.data.error || 'Nupepa fetch all failed'));
        return;
      }
      const result = event.data.result as NupepaFetchAllResult;
      void (async () => {
        if (result.compilation) {
          await mergeAndSaveNupepaCompilation(result.compilation);
        }
        resolve(result);
      })().catch((err) => reject(err));
    }

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        source: NUPEPA_EXTENSION_SOURCE,
        type: 'NUPEPA_FETCH_ALL',
        requestId,
        forceRescrape: opts?.forceRescrape === true,
        yearFrom: opts?.yearFrom,
        yearTo: opts?.yearTo,
      },
      '*',
    );
  });
}

/** Pull the extension's saved compilation into the app store. */
export async function requestNupepaCompilation(): Promise<NupepaCompilation> {
  const compilation = await awaitExtensionResult<NupepaCompilation>(
    'NUPEPA_GET_COMPILATION',
    'NUPEPA_GET_COMPILATION_RESULT',
    {},
    (data) => (data.compilation as NupepaCompilation) || null,
    30_000,
  );
  return mergeAndSaveNupepaCompilation(compilation);
}

export async function requestNupepaProgress(): Promise<{
  progress: NupepaFetchProgress | null;
  fetchAllRunning: boolean;
}> {
  return awaitExtensionResult(
    'NUPEPA_GET_PROGRESS',
    'NUPEPA_GET_PROGRESS_RESULT',
    {},
    (data) => ({
      progress: (data.progress as NupepaFetchProgress) || null,
      fetchAllRunning: data.fetchAllRunning === true,
    }),
    10_000,
  );
}

/**
 * Live-sync progress + compilation while the extension scrapes
 * (works even if Fetch all was started from the popup).
 */
export function subscribeNupepaLiveUpdates(handlers: {
  onProgress?: (
    progress: NupepaFetchProgress,
    compilation?: NupepaCompilation | null,
  ) => void;
  onAvailable?: (version: string | null) => void;
}): () => void {
  if (typeof window === 'undefined') return () => {};

  function onMessage(event: MessageEvent) {
    if (event.source !== window) return;
    if (!isNupepaExtensionMessage(event.data)) return;
    if (event.data.type === 'NUPEPA_EXTENSION_AVAILABLE') {
      handlers.onAvailable?.((event.data.version as string) || null);
      return;
    }
    if (event.data.type === 'NUPEPA_PROGRESS' && event.data.progress) {
      handlers.onProgress?.(
        event.data.progress as NupepaFetchProgress,
        (event.data.compilation as NupepaCompilation | null | undefined) ?? null,
      );
    }
  }

  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

export function pingNupepaExtension(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);

  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      resolve(false);
    }, 1500);

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      if (!isNupepaExtensionMessage(event.data)) return;
      if (event.data.type === 'NUPEPA_EXTENSION_AVAILABLE' || event.data.type === 'NUPEPA_PONG') {
        clearTimeout(timeout);
        window.removeEventListener('message', onMessage);
        resolve(true);
      }
    }

    window.addEventListener('message', onMessage);
    window.postMessage({ source: NUPEPA_EXTENSION_SOURCE, type: 'NUPEPA_PING' }, '*');
  });
}

export function requestNupepaYearMonth(
  year: number,
  month: number,
  opts?: { forceRescrape?: boolean },
): Promise<{
  year: number;
  month: number;
  fromCache: boolean;
  compilation: NupepaCompilation;
}> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Nupepa extension bridge is web-only'));
  }

  const requestId = `nupepa-ym-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('Timed out waiting for Nupepa extension'));
    }, 5 * 60 * 1000);

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      if (!isNupepaExtensionMessage(event.data)) return;
      if (event.data.type !== 'NUPEPA_SCRAPE_YEAR_MONTH_RESULT') return;
      if (event.data.requestId !== requestId) return;
      clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      if (!event.data.ok || !event.data.result) {
        reject(new Error(event.data.error || 'Nupepa month scrape failed'));
        return;
      }
      const result = event.data.result;
      void (async () => {
        if (result.compilation) {
          await mergeAndSaveNupepaCompilation(result.compilation);
        }
        resolve(result);
      })().catch((err) => reject(err));
    }

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        source: NUPEPA_EXTENSION_SOURCE,
        type: 'NUPEPA_SCRAPE_YEAR_MONTH',
        requestId,
        year,
        month,
        forceRescrape: opts?.forceRescrape === true,
      },
      '*',
    );
  });
}

function awaitExtensionResult<T>(
  requestType: string,
  resultType: string,
  payload: Record<string, unknown>,
  pick: (data: Record<string, unknown>) => T | null,
  timeoutMs = 5 * 60 * 1000,
): Promise<T> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Nupepa extension bridge is web-only'));
  }
  const requestId = `nupepa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('Timed out waiting for Nupepa extension'));
    }, timeoutMs);

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      if (!isNupepaExtensionMessage(event.data)) return;
      if (event.data.type !== resultType) return;
      if (event.data.requestId !== requestId) return;
      clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      if (!event.data.ok) {
        reject(new Error((event.data.error as string) || `${requestType} failed`));
        return;
      }
      const value = pick(event.data as Record<string, unknown>);
      if (value == null) {
        reject(new Error(`${requestType} returned empty result`));
        return;
      }
      resolve(value);
    }

    window.addEventListener('message', onMessage);
    window.postMessage(
      { source: NUPEPA_EXTENSION_SOURCE, type: requestType, requestId, ...payload },
      '*',
    );
  });
}

export async function requestNupepaDocument(documentId: string): Promise<NupepaDocumentToc> {
  const document = await awaitExtensionResult<NupepaDocumentToc>(
    'NUPEPA_SCRAPE_DOCUMENT',
    'NUPEPA_SCRAPE_DOCUMENT_RESULT',
    { documentId },
    (data) => (data.document as NupepaDocumentToc) || null,
  );
  await saveNupepaDocument(document);
  return document;
}

export async function requestNupepaArticle(articleId: string): Promise<NupepaArticleContent> {
  const existing = await loadNupepaArticle(articleId);
  const scraped = await awaitExtensionResult<NupepaArticleContent>(
    'NUPEPA_SCRAPE_ARTICLE',
    'NUPEPA_SCRAPE_ARTICLE_RESULT',
    { articleId },
    (data) => (data.article as NupepaArticleContent) || null,
  );
  const article = mergeArticlePreserveEdits(scraped, existing);
  await saveNupepaArticle(article);
  return article;
}

export async function requestNupepaPage(pageId: string): Promise<NupepaPageContent> {
  const page = await awaitExtensionResult<NupepaPageContent>(
    'NUPEPA_SCRAPE_PAGE',
    'NUPEPA_SCRAPE_PAGE_RESULT',
    { pageId },
    (data) => (data.page as NupepaPageContent) || null,
  );
  await saveNupepaPage(page);
  return page;
}

export async function requestNupepaImage(url: string): Promise<string> {
  return awaitExtensionResult<string>(
    'NUPEPA_FETCH_IMAGE',
    'NUPEPA_FETCH_IMAGE_RESULT',
    { url },
    (data) => (data.dataUrl as string) || null,
    2 * 60 * 1000,
  );
}
