/**
 * Classic (non-module) Veridian XML helpers for the content script.
 * Keep in sync with nupepa/shared/parseDocumentXml.js
 */
(function (global) {
  const ORIGIN = 'https://www.nupepa.org';

  function absoluteUrl(pathOrHref) {
    if (!pathOrHref) return ORIGIN;
    if (/^https?:\/\//i.test(pathOrHref)) return pathOrHref;
    const path = pathOrHref.startsWith('/') ? pathOrHref : `/${pathOrHref}`;
    return `${ORIGIN}${path}`;
  }

  function imageServerUrl(objectId, width = 1200) {
    return `${ORIGIN}/?a=is&oid=${encodeURIComponent(objectId)}&width=${width}`;
  }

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

  function firstTagText(xml, tag) {
    const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
    const m = re.exec(xml);
    if (!m) return null;
    return decodeXmlEntities(m[1].replace(/<[^>]+>/g, '').trim());
  }

  function firstTagInnerHtml(xml, tag) {
    const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
    const m = re.exec(xml);
    if (!m) return null;
    const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(m[1]);
    if (cdata) return cdata[1].trim();
    return decodeXmlEntities(m[1].trim());
  }

  function htmlToPlainText(html) {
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

  function extractImageUrls(html) {
    const urls = [];
    const srcRe = /(?:src|data-src)=["']([^"']+)["']/gi;
    let m;
    while ((m = srcRe.exec(html || '')) !== null) {
      const raw = decodeXmlEntities(m[1]);
      if (!raw || raw.startsWith('data:')) continue;
      urls.push(absoluteUrl(raw));
    }
    const cssRe = /url\(["']?([^"')]+)["']?\)/gi;
    while ((m = cssRe.exec(html || '')) !== null) {
      const raw = decodeXmlEntities(m[1]);
      if (!raw || raw.startsWith('data:')) continue;
      urls.push(absoluteUrl(raw));
    }
    const oidRe = /[?&]oid=([^&"'<\s]+)/gi;
    while ((m = oidRe.exec(html || '')) !== null) {
      const oid = decodeURIComponent(decodeXmlEntities(m[1]));
      if (!oid) continue;
      urls.push(imageServerUrl(oid));
    }
    return [...new Set(urls)];
  }

  function parseLogicalSectionsFromDocumentXml(xml) {
    const articles = [];
    const seen = new Set();
    const re = /<LogicalSectionMetadata\b[^>]*>([\s\S]*?)<\/LogicalSectionMetadata>/gi;
    let m;
    while ((m = re.exec(xml)) !== null) {
      const block = m[1];
      const id = firstTagText(block, 'LogicalSectionID');
      if (!id || seen.has(id)) continue;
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

  function parsePagesFromDocumentXml(xml) {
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
    const seen = new Set();
    return pages.filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }

  function parseDocumentXml(xml, documentId) {
    return {
      documentId,
      title: firstTagText(xml, 'DocumentTitle') || firstTagText(xml, 'PublicationTitle') || null,
      date: firstTagText(xml, 'DocumentDate') || firstTagText(xml, 'Date') || null,
      publication: firstTagText(xml, 'PublicationTitle') || null,
      articles: parseLogicalSectionsFromDocumentXml(xml),
      pages: parsePagesFromDocumentXml(xml),
      scrapedAt: Date.now(),
    };
  }

  function parseLogicalSectionXml(xml, articleId) {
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
      viewUrl: `${ORIGIN}/?a=d&d=${encodeURIComponent(articleId)}&e=-------en-20--1--txt-txIN%7CtxNU%7CtxTR%7CtxTI---------`,
      scrapedAt: Date.now(),
    };
  }

  function parsePageXml(xml, pageId) {
    const imageHtml = firstTagInnerHtml(xml, 'PageImageHTML') || '';
    const imageUrls = extractImageUrls(imageHtml);
    const pdfUrl = firstTagText(xml, 'PagePdfURL');
    const pageNumber =
      Number(firstTagText(xml, 'PageNumber') || firstTagText(xml, 'PageSequence') || '') || 0;
    const blocks = [];
    const blockRe = /<LogicalSectionBlock\b[^>]*>([\s\S]*?)<\/LogicalSectionBlock>/gi;
    let bm;
    while ((bm = blockRe.exec(xml)) !== null) {
      const block = bm[1];
      const sectionId = firstTagText(block, 'LogicalSectionID');
      const rawTitle =
        firstTagText(block, 'LogicalSectionTitle') ||
        firstTagText(block, 'LogicalSectionType') ||
        '';
      const title = rawTitle && rawTitle.toLowerCase() !== 'untitled' ? rawTitle : '';
      const id =
        firstTagText(block, 'LogicalSectionBlockID') || `${sectionId || 'block'}-${blocks.length}`;
      const locRaw =
        firstTagText(block, 'LogicalSectionBlockLocation') || firstTagText(block, 'Location');
      let location = null;
      if (locRaw) {
        const parts = String(locRaw)
          .split(',')
          .map((p) => Number(String(p).trim()));
        if (parts.length >= 4 && parts.every((n) => Number.isFinite(n)) && parts[2] > 0 && parts[3] > 0) {
          location = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
        }
      }
      blocks.push({ id, title, sectionId, location });
    }
    return {
      id: pageId,
      pageNumber,
      imageUrl: imageUrls[0] || imageServerUrl(pageId),
      imageHtml: imageHtml || null,
      pdfUrl: pdfUrl ? absoluteUrl(pdfUrl) : null,
      blocks,
      scrapedAt: Date.now(),
    };
  }

  function scrapeDocumentFromDom(documentId) {
    const articles = [];
    const seen = new Set();
    document.querySelectorAll('.pageblock[data-section-id], .pageblock[title]').forEach((el) => {
      const title = (el.getAttribute('title') || '').trim();
      const sectionId = el.getAttribute('data-section-id');
      if (!title || title === 'Untitled' || title === 'Masthead') return;
      const id = sectionId
        ? `${documentId}.${sectionId.startsWith('2.') ? sectionId : `2.${sectionId}`}`
        : null;
      const key = id || title;
      if (seen.has(key)) return;
      seen.add(key);
      articles.push({
        id: id || `${documentId}::${title}`,
        title,
        type: 'ARTICLE',
        firstPageId: null,
      });
    });
    return {
      documentId,
      title: document.title || null,
      date: null,
      publication: null,
      articles,
      pages: [],
      scrapedAt: Date.now(),
      fromDom: true,
    };
  }

  /**
   * Fetch an image with the browser session (Cloudflare cookies) as a data URL.
   * @param {string} url
   */
  async function fetchImageDataUrl(url) {
    const candidates = [url];
    // Retry without width if the sized request fails.
    if (/[?&]width=/.test(url)) {
      candidates.push(url.replace(/([?&])width=\d+/g, '$1width=800').replace(/&&/g, '&'));
      candidates.push(url.replace(/[?&]width=\d+/g, '').replace(/\?&/, '?').replace(/&&/g, '&'));
    }
    let lastErr = null;
    for (const candidate of candidates) {
      try {
        const res = await fetch(candidate, { credentials: 'include', redirect: 'follow' });
        if (!res.ok) {
          lastErr = new Error(`Image fetch ${res.status} for ${candidate}`);
          continue;
        }
        const blob = await res.blob();
        const type = blob.type || '';
        if (type.includes('text/html') || type.includes('text/plain')) {
          lastErr = new Error('Image fetch returned HTML (likely Cloudflare)');
          continue;
        }
        if (blob.size < 100) {
          lastErr = new Error('Image fetch returned empty body');
          continue;
        }
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('FileReader failed'));
          reader.readAsDataURL(blob);
        });
        if (!dataUrl.startsWith('data:image') && !dataUrl.startsWith('data:application/pdf')) {
          // Some servers omit mime; still usable if data: present.
          if (!dataUrl.startsWith('data:')) {
            lastErr = new Error('Unexpected data URL type');
            continue;
          }
        }
        return dataUrl;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
      }
    }
    throw lastErr || new Error('Image fetch failed');
  }

  global.__nupepaDoc = {
    absoluteUrl,
    imageServerUrl,
    parseDocumentXml,
    parseLogicalSectionXml,
    parsePageXml,
    scrapeDocumentFromDom,
    htmlToPlainText,
    fetchImageDataUrl,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
