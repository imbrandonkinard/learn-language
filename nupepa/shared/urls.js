/** @typedef {import('./types').NupepaMonthRef} NupepaMonthRef */

export const NUPEPA_ORIGIN = 'https://www.nupepa.org';

/** Shared search/encoding suffix used by nupepa calendar links. */
export const NUPEPA_E =
  '-------en-20--1--txt-txIN%7CtxNU%7CtxTR%7CtxTI---------';

/**
 * @param {string} pathOrHref
 * @returns {string}
 */
export function absoluteNupepaUrl(pathOrHref) {
  if (!pathOrHref) return NUPEPA_ORIGIN;
  if (/^https?:\/\//i.test(pathOrHref)) return pathOrHref;
  const path = pathOrHref.startsWith('/') ? pathOrHref : `/${pathOrHref}`;
  return `${NUPEPA_ORIGIN}${path}`;
}

/**
 * @param {string} href
 * @returns {string}
 */
export function decodeHref(href) {
  return href.replace(/&amp;/g, '&');
}

/**
 * Top-level browse-by-date calendar.
 * @returns {string}
 */
export function topCalendarUrl() {
  return `${NUPEPA_ORIGIN}/?a=cl&cl=CL2&e=${NUPEPA_E}`;
}

/**
 * @param {number} year
 * @param {number} month 1-12
 * @returns {string}
 */
export function monthCalendarUrl(year, month) {
  const mm = String(month).padStart(2, '0');
  return `${NUPEPA_ORIGIN}/?a=cl&cl=CL2.${year}.${mm}&e=${NUPEPA_E}`;
}

/**
 * @param {string} documentId e.g. KHP18620717-01
 * @returns {string}
 */
export function documentUrl(documentId) {
  return `${NUPEPA_ORIGIN}/?a=d&d=${encodeURIComponent(documentId)}&e=${NUPEPA_E}`;
}

/**
 * Veridian XML document payload (TOC: pages + logical sections / articles).
 * @param {string} documentId
 */
export function documentXmlUrl(documentId) {
  return `${NUPEPA_ORIGIN}/?a=d&d=${encodeURIComponent(documentId)}&f=XML`;
}

/**
 * Veridian XML for a page (`DOC.1.N`) or article/section (`DOC.2.N`).
 * @param {string} objectId
 */
export function objectXmlUrl(objectId) {
  return `${NUPEPA_ORIGIN}/?a=d&d=${encodeURIComponent(objectId)}&f=XML`;
}

/**
 * HTML viewer for a page or article section.
 * @param {string} objectId
 */
export function objectViewUrl(objectId) {
  return `${NUPEPA_ORIGIN}/?a=d&d=${encodeURIComponent(objectId)}&e=${NUPEPA_E}`;
}

/**
 * Veridian image-server URL for a page or clip oid.
 * @param {string} objectId e.g. KHP18620717-01.1.1
 * @param {{ width?: number }} [opts]
 */
export function imageServerUrl(objectId, opts = {}) {
  const width = opts.width && opts.width > 0 ? opts.width : 1200;
  return `${NUPEPA_ORIGIN}/?a=is&oid=${encodeURIComponent(objectId)}&width=${width}`;
}

/**
 * @param {string} cl e.g. CL2.1862.07
 * @returns {NupepaMonthRef | null}
 */
export function parseClMonth(cl) {
  const m = /^CL2\.(\d{4})\.(\d{2})$/.exec(cl);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) };
}
