import AsyncStorage from '@react-native-async-storage/async-storage';

import type { NupepaArticleRef } from './types';

const LABEL_PREFIX = 'nupepa:v1:sectionLabel:';

function labelKey(sectionKey: string): string {
  return LABEL_PREFIX + sectionKey;
}

/** Stable key for a page block / logical section. */
export function sectionLabelKey(sectionId: string | null | undefined, blockId?: string): string {
  if (sectionId) return sectionId;
  if (blockId) return blockId;
  return '';
}

export async function loadSectionLabel(sectionKey: string): Promise<string | null> {
  if (!sectionKey) return null;
  try {
    return (await AsyncStorage.getItem(labelKey(sectionKey))) || null;
  } catch {
    return null;
  }
}

export async function saveSectionLabel(sectionKey: string, label: string): Promise<void> {
  if (!sectionKey) return;
  const trimmed = label.trim();
  if (!trimmed) {
    await AsyncStorage.removeItem(labelKey(sectionKey));
    return;
  }
  await AsyncStorage.setItem(labelKey(sectionKey), trimmed);
}

export async function loadSectionLabels(keys: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(
    keys.filter(Boolean).map(async (key) => {
      const label = await loadSectionLabel(key);
      if (label) out[key] = label;
    }),
  );
  return out;
}

export function matchArticleForSection(
  articles: NupepaArticleRef[] | undefined,
  sectionId: string | null | undefined,
): NupepaArticleRef | null {
  if (!articles?.length || !sectionId) return null;
  return (
    articles.find((a) => a.id === sectionId) ||
    articles.find((a) => a.id.endsWith(`.${sectionId}`)) ||
    articles.find((a) => sectionId.endsWith(`.${a.id}`) || a.id.includes(sectionId)) ||
    null
  );
}

/** Prefer custom label → TOC article title → XML title (skip empty/Untitled). */
export function resolveSectionLabel(opts: {
  rawTitle?: string | null;
  sectionId?: string | null;
  blockId?: string;
  articles?: NupepaArticleRef[];
  customLabels?: Record<string, string>;
}): string {
  const key = sectionLabelKey(opts.sectionId, opts.blockId);
  const custom = key && opts.customLabels?.[key];
  if (custom?.trim()) return custom.trim();

  const matched = matchArticleForSection(opts.articles, opts.sectionId);
  if (matched?.title?.trim() && !isPlaceholderTitle(matched.title)) {
    return matched.title.trim();
  }

  const raw = (opts.rawTitle || '').trim();
  if (raw && !isPlaceholderTitle(raw)) return raw;

  if (matched?.title?.trim()) return matched.title.trim();
  return '';
}

export function isPlaceholderTitle(title: string | null | undefined): boolean {
  const t = (title || '').trim().toLowerCase();
  return !t || t === 'untitled' || t === 'n/a' || t === 'null';
}

export function displaySectionLabel(resolved: string, fallback = 'Add label…'): string {
  return resolved.trim() || fallback;
}
