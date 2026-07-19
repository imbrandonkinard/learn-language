import { Platform } from 'react-native';

import type { McqImageOption } from '@/src/domain/types';

import manifest from '../../assets/duolingo-challenge-images/manifest.json';

type ManifestEntry = {
  sourceUrl: string;
  file: string;
  label?: string;
};

type Manifest = {
  images: Record<string, ManifestEntry>;
};

const DUOLINGO_CDN = 'https://d2pur3iezf4d1j.cloudfront.net/images/';

/** CDN path hash from a Duolingo challenge image URL. */
export function duolingoImageAssetKey(url: string): string {
  const path = String(url || '')
    .replace(/\?.*$/, '')
    .replace(/\/$/, '');
  const parts = path.split('/');
  return parts[parts.length - 1] || '';
}

export function duolingoCdnUrl(assetKey: string): string {
  return `${DUOLINGO_CDN}${assetKey}`;
}

export function manifestEntryForKey(assetKey: string): ManifestEntry | undefined {
  const m = manifest as Manifest;
  return m.images?.[assetKey];
}

export function manifestEntryForUrl(url: string): ManifestEntry | undefined {
  return manifestEntryForKey(duolingoImageAssetKey(url));
}

/** Bundled override path for web (served from /assets via Expo public). */
export function bundledDuolingoImageWebPath(assetKey: string): string | null {
  const entry = manifestEntryForKey(assetKey);
  if (!entry?.file) return null;
  return `/duolingo-challenge-images/${entry.file}`;
}

/**
 * Best URI for displaying an MCQ image: bundled override when present, else embedded data URL.
 */
export function resolveMcqImageDisplayUri(option: McqImageOption): string {
  const key = option.assetKey || (option.sourceUrl ? duolingoImageAssetKey(option.sourceUrl) : '');
  if (key && Platform.OS === 'web') {
    const bundled = bundledDuolingoImageWebPath(key);
    if (bundled) return bundled;
  }
  return option.image?.dataUrl || '';
}
