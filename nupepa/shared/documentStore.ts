import AsyncStorage from '@react-native-async-storage/async-storage';

import type {
  NupepaArticleContent,
  NupepaDocumentToc,
  NupepaPageContent,
} from './types';

const DOC_PREFIX = 'nupepa:v1:document:';
const ARTICLE_PREFIX = 'nupepa:v1:article:';
const PAGE_PREFIX = 'nupepa:v1:page:';

/** OCR shown in the reader: user edit wins over scraped text. */
export function effectiveArticleOcr(article: NupepaArticleContent | null | undefined): string {
  if (!article) return '';
  if (article.textEdited != null && article.textEdited !== '') return article.textEdited;
  return article.textPlain || '';
}

/** Keep user OCR edits when a fresh scrape overwrites the stored article. */
export function mergeArticlePreserveEdits(
  scraped: NupepaArticleContent,
  existing: NupepaArticleContent | null,
): NupepaArticleContent {
  if (!existing?.textEdited && !existing?.textEditedAt) return scraped;
  return {
    ...scraped,
    textEdited: existing.textEdited ?? null,
    textEditedAt: existing.textEditedAt ?? null,
  };
}

export async function loadNupepaDocument(documentId: string): Promise<NupepaDocumentToc | null> {
  try {
    const raw = await AsyncStorage.getItem(DOC_PREFIX + documentId);
    if (!raw) return null;
    return JSON.parse(raw) as NupepaDocumentToc;
  } catch {
    return null;
  }
}

export async function saveNupepaDocument(doc: NupepaDocumentToc): Promise<void> {
  await AsyncStorage.setItem(DOC_PREFIX + doc.documentId, JSON.stringify(doc));
}

export async function loadNupepaArticle(articleId: string): Promise<NupepaArticleContent | null> {
  try {
    const raw = await AsyncStorage.getItem(ARTICLE_PREFIX + articleId);
    if (!raw) return null;
    return JSON.parse(raw) as NupepaArticleContent;
  } catch {
    return null;
  }
}

export async function saveNupepaArticle(article: NupepaArticleContent): Promise<void> {
  // Don't persist multi-MB data URLs in AsyncStorage.
  const { imageDataUrls: _drop, ...rest } = article;
  await AsyncStorage.setItem(ARTICLE_PREFIX + article.id, JSON.stringify(rest));
}

/** Persist corrected OCR for a section/article (keyed by article id). */
export async function saveNupepaArticleOcr(
  articleId: string,
  textEdited: string,
  base?: NupepaArticleContent | null,
): Promise<NupepaArticleContent> {
  const existing = base || (await loadNupepaArticle(articleId));
  const next: NupepaArticleContent = {
    id: articleId,
    title: existing?.title || articleId,
    type: existing?.type || 'ARTICLE',
    textHtml: existing?.textHtml || '',
    textPlain: existing?.textPlain || '',
    textEdited,
    textEditedAt: Date.now(),
    imageUrls: existing?.imageUrls || [],
    imageDataUrls: existing?.imageDataUrls,
    viewUrl: existing?.viewUrl || '',
    scrapedAt: existing?.scrapedAt || Date.now(),
  };
  await saveNupepaArticle(next);
  return next;
}

export async function clearNupepaArticleOcrEdit(
  articleId: string,
): Promise<NupepaArticleContent | null> {
  const existing = await loadNupepaArticle(articleId);
  if (!existing) return null;
  const next: NupepaArticleContent = {
    ...existing,
    textEdited: null,
    textEditedAt: null,
  };
  await saveNupepaArticle(next);
  return next;
}

export async function loadNupepaPage(pageId: string): Promise<NupepaPageContent | null> {
  try {
    const raw = await AsyncStorage.getItem(PAGE_PREFIX + pageId);
    if (!raw) return null;
    return JSON.parse(raw) as NupepaPageContent;
  } catch {
    return null;
  }
}

export async function saveNupepaPage(page: NupepaPageContent): Promise<void> {
  const { imageDataUrl: _drop, ...rest } = page;
  await AsyncStorage.setItem(PAGE_PREFIX + page.id, JSON.stringify(rest));
}
