/**
 * Parse Veridian GetDocumentContent / GetLogicalSectionContent / GetPageContent XML.
 * Kept dependency-free (regex) so Node tests and the extension can share it.
 */

import { absoluteNupepaUrl, imageServerUrl, objectViewUrl } from './urls.js';

/**
 * @param {string} xml
 * @param {string} tag
 * @returns {string | null}
 */
function firstTagText(xml, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = re.exec(xml);
  if (!m) return null;
  return decodeXmlEntities(m[1].replace(/<[^>]+>/g, '').trim());
}

/**
 * @param {string} s
 */
function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/**
 * @param {string} html
 */
export function htmlToPlainText(html) {
  return decodeXmlEntities(
    String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<\/div>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  );
}

/**
 * @param {string} html
 * @returns {string[]}
 */
export function extractImageUrls(html) {
  /** @type {string[]} */
  const urls = [];
  const srcRe = /(?:src|data-src)=["']([^"']+)["']/gi;
  let m;
  while ((m = srcRe.exec(html || '')) !== null) {
    const raw = decodeXmlEntities(m[1]);
    if (!raw || raw.startsWith('data:')) continue;
    urls.push(absoluteNupepaUrl(raw));
  }
  const cssRe = /url\(["']?([^"')]+)["']?\)/gi;
  while ((m = cssRe.exec(html || '')) !== null) {
    const raw = decodeXmlEntities(m[1]);
    if (!raw || raw.startsWith('data:')) continue;
    urls.push(absoluteNupepaUrl(raw));
  }
  // Veridian image-server oid references embedded in HTML/JS.
  const oidRe = /[?&]oid=([^&"'<\s]+)/gi;
  while ((m = oidRe.exec(html || '')) !== null) {
    const oid = decodeURIComponent(decodeXmlEntities(m[1]));
    if (!oid) continue;
    urls.push(imageServerUrl(oid));
  }
  return [...new Set(urls)];
}

/**
 * Flatten nested LogicalSectionMetadata blocks into article refs.
 * @param {string} xml
 * @returns {import('./types').NupepaArticleRef[]}
 */
export function parseLogicalSectionsFromDocumentXml(xml) {
  /** @type {import('./types').NupepaArticleRef[]} */
  const articles = [];
  const seen = new Set();
  const re =
    /<LogicalSectionMetadata\b[^>]*>([\s\S]*?)<\/LogicalSectionMetadata>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const block = m[1];
    const id = firstTagText(block, 'LogicalSectionID');
    if (!id || seen.has(id)) continue;
    // Skip grouping nodes without a real leaf id pattern ending in .2.N
    const type = firstTagText(block, 'LogicalSectionType') || 'ARTICLE';
    if (type === 'GROUPING_NODE') continue;
    seen.add(id);
    articles.push({
      id,
      title: firstTagText(block, 'LogicalSectionTitle') || id,
      type,
      firstPageId: firstTagText(block, 'LogicalSectionFirstPageID'),
    });
  }
  return articles;
}

/**
 * @param {string} xml
 * @returns {import('./types').NupepaPageRef[]}
 */
export function parsePagesFromDocumentXml(xml) {
  /** @type {import('./types').NupepaPageRef[]} */
  const pages = [];
  const re = /<PageMetadata\b[^>]*>([\s\S]*?)<\/PageMetadata>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const block = m[1];
    const id = firstTagText(block, 'PageID');
    if (!id) continue;
    const pageNumber =
      Number(firstTagText(block, 'PageNumber') || firstTagText(block, 'PageSequence') || '') ||
      pages.length + 1;
    pages.push({ id, pageNumber, imageUrl: null });
  }
  // Prefer unique by id
  const seen = new Set();
  return pages.filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}

/**
 * @param {string} xml
 * @param {string} documentId
 * @returns {import('./types').NupepaDocumentToc}
 */
export function parseDocumentXml(xml, documentId) {
  return {
    documentId,
    title:
      firstTagText(xml, 'DocumentTitle') ||
      firstTagText(xml, 'PublicationTitle') ||
      null,
    date: firstTagText(xml, 'DocumentDate') || firstTagText(xml, 'Date') || null,
    publication: firstTagText(xml, 'PublicationTitle') || null,
    articles: parseLogicalSectionsFromDocumentXml(xml),
    pages: parsePagesFromDocumentXml(xml),
    scrapedAt: Date.now(),
  };
}

/**
 * @param {string} xml
 * @param {string} articleId
 * @returns {import('./types').NupepaArticleContent}
 */
export function parseLogicalSectionXml(xml, articleId) {
  const textHtml =
    firstTagInnerHtml(xml, 'LogicalSectionTextHTML') ||
    firstTagInnerHtml(xml, 'LogicalSectionText') ||
    '';
  const imagesHtml = firstTagInnerHtml(xml, 'LogicalSectionImagesHTML') || '';
  return {
    id: articleId,
    title: firstTagText(xml, 'LogicalSectionTitle') || articleId,
    type: firstTagText(xml, 'LogicalSectionType') || 'ARTICLE',
    textHtml,
    textPlain: htmlToPlainText(textHtml),
    imageUrls: extractImageUrls(imagesHtml),
    viewUrl: objectViewUrl(articleId),
    scrapedAt: Date.now(),
  };
}

/**
 * @param {string} xml
 * @param {string} tag
 */
function firstTagInnerHtml(xml, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = re.exec(xml);
  if (!m) return null;
  // CDATA
  const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(m[1]);
  if (cdata) return cdata[1].trim();
  return decodeXmlEntities(m[1].trim());
}

/**
 * @param {string | null} raw
 * @returns {{ x: number, y: number, width: number, height: number } | null}
 */
function parseLocation(raw) {
  if (!raw) return null;
  const parts = String(raw)
    .split(',')
    .map((p) => Number(String(p).trim()));
  if (parts.length < 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [x, y, width, height] = parts;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

/**
 * @param {string} xml
 * @param {string} pageId
 * @returns {import('./types').NupepaPageContent}
 */
export function parsePageXml(xml, pageId) {
  const imageHtml = firstTagInnerHtml(xml, 'PageImageHTML') || '';
  const imageUrls = extractImageUrls(imageHtml);
  const pdfUrl = firstTagText(xml, 'PagePdfURL');
  const pageNumber =
    Number(firstTagText(xml, 'PageNumber') || firstTagText(xml, 'PageSequence') || '') || 0;

  /** @type {import('./types').NupepaPageBlock[]} */
  const blocks = [];
  const blockRe =
    /<LogicalSectionBlock\b[^>]*>([\s\S]*?)<\/LogicalSectionBlock>/gi;
  let bm;
  while ((bm = blockRe.exec(xml)) !== null) {
    const block = bm[1];
    const sectionId = firstTagText(block, 'LogicalSectionID');
    const rawTitle =
      firstTagText(block, 'LogicalSectionTitle') ||
      firstTagText(block, 'LogicalSectionType') ||
      '';
    const title = rawTitle && rawTitle.toLowerCase() !== 'untitled' ? rawTitle : '';
    const id = firstTagText(block, 'LogicalSectionBlockID') || `${sectionId || 'block'}-${blocks.length}`;
    const location = parseLocation(
      firstTagText(block, 'LogicalSectionBlockLocation') || firstTagText(block, 'Location'),
    );
    blocks.push({ id, title, sectionId, location });
  }

  // Modern Veridian viewers often omit <img src> (OpenSeadragon tiles). Always
  // fall back to the image-server URL for this page oid.
  const imageUrl = imageUrls[0] || imageServerUrl(pageId);

  return {
    id: pageId,
    pageNumber,
    imageUrl,
    imageHtml: imageHtml || null,
    pdfUrl: pdfUrl ? absoluteNupepaUrl(pdfUrl) : null,
    blocks,
    scrapedAt: Date.now(),
  };
}
