import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import type { AppData, Card, SourceVideo } from '@/src/domain/types';
import {
  isWebMediaPersistenceAvailable,
  webMediaGet,
  webMediaPrune,
  webMediaPut,
} from '@/src/storage/webMediaStore';

const KEY = 'learn-languages:v1:data';

function useWebMediaLayer(): boolean {
  return Platform.OS === 'web' && isWebMediaPersistenceAvailable();
}

function migrateToV2(parsed: Record<string, unknown>): AppData | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const v = parsed.version;
  if (v === 2) {
    const decks = parsed.decks;
    const cards = parsed.cards;
    const reviews = parsed.reviews;
    const sourceVideos = parsed.sourceVideos;
    const teachingTexts = parsed.teachingTexts;
    const teachingEntries = parsed.teachingEntries;
    const teachingWordStudies = parsed.teachingWordStudies;
    if (!Array.isArray(decks) || !Array.isArray(cards) || !Array.isArray(reviews)) return null;
    return {
      version: 2,
      decks: decks as AppData['decks'],
      cards: cards as AppData['cards'],
      reviews: reviews as AppData['reviews'],
      sourceVideos: Array.isArray(sourceVideos) ? (sourceVideos as AppData['sourceVideos']) : [],
      teachingTexts: Array.isArray(teachingTexts) ? (teachingTexts as AppData['teachingTexts']) : [],
      teachingEntries: Array.isArray(teachingEntries) ? (teachingEntries as AppData['teachingEntries']) : [],
      teachingWordStudies: Array.isArray(teachingWordStudies)
        ? (teachingWordStudies as AppData['teachingWordStudies'])
        : [],
    };
  }
  if (v === 1) {
    const decks = parsed.decks;
    const cards = parsed.cards;
    const reviews = parsed.reviews;
    if (!Array.isArray(decks) || !Array.isArray(cards) || !Array.isArray(reviews)) return null;
    return {
      version: 2,
      decks: decks as AppData['decks'],
      cards: cards as AppData['cards'],
      reviews: reviews as AppData['reviews'],
      sourceVideos: [],
      teachingTexts: [],
      teachingEntries: [],
      teachingWordStudies: [],
    };
  }
  return null;
}

async function writeWebMediaAndCollectKeys(data: AppData): Promise<Set<string>> {
  const keys = new Set<string>();
  for (const v of data.sourceVideos) {
    if (v.dataUrl && v.dataUrl.length > 0) {
      const k = `sv:${v.id}`;
      await webMediaPut(k, v.dataUrl);
      keys.add(k);
    }
  }
  for (const c of data.cards) {
    if (c.video?.dataUrl && c.video.dataUrl.length > 0) {
      const k = `cv:${c.id}`;
      await webMediaPut(k, c.video.dataUrl);
      keys.add(k);
    }
    if (c.audio?.dataUrl && c.audio.dataUrl.length > 0) {
      const k = `ca:${c.id}`;
      await webMediaPut(k, c.audio.dataUrl);
      keys.add(k);
    }
    if (c.image?.dataUrl && c.image.dataUrl.length > 0) {
      const k = `ci:${c.id}`;
      await webMediaPut(k, c.image.dataUrl);
      keys.add(k);
    }
    for (const t of c.pronunciationTakes ?? []) {
      if (t.dataUrl && t.dataUrl.length > 0) {
        const k = `pr:${c.id}:${t.id}`;
        await webMediaPut(k, t.dataUrl);
        keys.add(k);
      }
    }
    if (c.mcqOptions?.length) {
      for (let idx = 0; idx < c.mcqOptions.length; idx++) {
        const opt = c.mcqOptions[idx];
        if (opt.kind === 'image' && opt.image.dataUrl && opt.image.dataUrl.length > 0) {
          const k = `mq:${c.id}:${idx}`;
          await webMediaPut(k, opt.image.dataUrl);
          keys.add(k);
        }
      }
    }
  }
  return keys;
}

function cloneAppDataWithStrippedMedia(data: AppData): AppData {
  return {
    ...data,
    sourceVideos: data.sourceVideos.map((v) =>
      v.dataUrl && v.dataUrl.length > 0 ? { ...v, dataUrl: '' } : v,
    ),
    cards: data.cards.map((c) => ({
      ...c,
      video:
        c.video && c.video.dataUrl && c.video.dataUrl.length > 0
          ? { ...c.video, dataUrl: '' }
          : c.video,
      audio:
        c.audio && c.audio.dataUrl && c.audio.dataUrl.length > 0
          ? { ...c.audio, dataUrl: '' }
          : c.audio,
      image:
        c.image && c.image.dataUrl && c.image.dataUrl.length > 0
          ? { ...c.image, dataUrl: '' }
          : c.image,
      pronunciationTakes: (c.pronunciationTakes ?? []).map((t) =>
        t.dataUrl && t.dataUrl.length > 0 ? { ...t, dataUrl: '' } : t,
      ),
      mcqOptions: c.mcqOptions?.map((opt) =>
        opt.kind === 'image' && opt.image.dataUrl && opt.image.dataUrl.length > 0
          ? { ...opt, image: { ...opt.image, dataUrl: '' } }
          : opt,
      ),
    })),
  };
}

async function hydrateWebMedia(data: AppData): Promise<AppData> {
  const sourceVideos = await Promise.all(
    data.sourceVideos.map(async (v) => {
      if (v.dataUrl && v.dataUrl.length > 0) return v;
      const got = await webMediaGet(`sv:${v.id}`);
      return got ? { ...v, dataUrl: got } : v;
    }),
  );

  const cards = await Promise.all(data.cards.map(hydrateCardMedia));

  return { ...data, sourceVideos, cards };
}

async function hydrateCardMedia(c: Card): Promise<Card> {
  let next: Card = { ...c };

  if (next.video) {
    if (!next.video.dataUrl || next.video.dataUrl.length === 0) {
      const got = await webMediaGet(`cv:${c.id}`);
      if (got) next = { ...next, video: { ...next.video, dataUrl: got } };
    }
  }
  if (next.audio) {
    if (!next.audio.dataUrl || next.audio.dataUrl.length === 0) {
      const got = await webMediaGet(`ca:${c.id}`);
      if (got) next = { ...next, audio: { ...next.audio, dataUrl: got } };
    }
  }
  if (next.image) {
    if (!next.image.dataUrl || next.image.dataUrl.length === 0) {
      const got = await webMediaGet(`ci:${c.id}`);
      if (got) next = { ...next, image: { ...next.image, dataUrl: got } };
    }
  }
  if (next.pronunciationTakes?.length) {
    const takes = await Promise.all(
      next.pronunciationTakes.map(async (t) => {
        if (t.dataUrl && t.dataUrl.length > 0) return t;
        const got = await webMediaGet(`pr:${c.id}:${t.id}`);
        return got ? { ...t, dataUrl: got } : t;
      }),
    );
    next = { ...next, pronunciationTakes: takes };
  }
  if (next.mcqOptions?.length) {
    const opts = await Promise.all(
      next.mcqOptions.map(async (opt, idx) => {
        if (opt.kind !== 'image') return opt;
        if (opt.image.dataUrl && opt.image.dataUrl.length > 0) return opt;
        const got = await webMediaGet(`mq:${c.id}:${idx}`);
        return got ? { ...opt, image: { ...opt.image, dataUrl: got } } : opt;
      }),
    );
    next = { ...next, mcqOptions: opts };
  }

  return next;
}

export async function loadAppData(): Promise<AppData | null> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const data = migrateToV2(parsed);
    if (!data) return null;
    if (useWebMediaLayer()) {
      try {
        return await hydrateWebMedia(data);
      } catch (e) {
        console.error('[persist] web media hydrate failed', e);
        return data;
      }
    }
    return data;
  } catch {
    return null;
  }
}

export async function saveAppData(data: AppData): Promise<void> {
  if (useWebMediaLayer()) {
    try {
      const keys = await writeWebMediaAndCollectKeys(data);
      await webMediaPrune(keys);
      const slim = cloneAppDataWithStrippedMedia(data);
      await AsyncStorage.setItem(KEY, JSON.stringify(slim));
      return;
    } catch (e) {
      console.error('[persist] web media save failed; retrying single JSON blob', e);
    }
  }

  await AsyncStorage.setItem(KEY, JSON.stringify(data));
}

function pickRicherDataUrl(a?: string, b?: string): string | undefined {
  const la = a?.length ?? 0;
  const lb = b?.length ?? 0;
  if (lb > la) return b ?? a;
  return a ?? b;
}

function mergePronunciationTakes(
  at?: Card['pronunciationTakes'],
  bt?: Card['pronunciationTakes'],
): Card['pronunciationTakes'] | undefined {
  if (!at?.length && !bt?.length) return undefined;
  const mapB = new Map((bt ?? []).map((t) => [t.id, t]));
  const seen = new Set<string>();
  const out: NonNullable<Card['pronunciationTakes']> = [];

  for (const ta of at ?? []) {
    seen.add(ta.id);
    const tb = mapB.get(ta.id);
    out.push(
      tb
        ? {
            ...tb,
            ...ta,
            dataUrl: pickRicherDataUrl(ta.dataUrl, tb.dataUrl) ?? ta.dataUrl ?? tb.dataUrl ?? '',
          }
        : ta,
    );
  }
  for (const tb of bt ?? []) {
    if (seen.has(tb.id)) continue;
    out.push(tb);
  }
  return out.length ? out : undefined;
}

function mergeCardBlobUrlsPreferNonEmpty(a: Card, b: Card): Card {
  const next: Card = { ...a };

  if (a.video || b.video) {
    next.video = {
      ...(b.video ?? a.video)!,
      ...(a.video ?? b.video)!,
      dataUrl:
        pickRicherDataUrl(a.video?.dataUrl, b.video?.dataUrl) ??
        a.video?.dataUrl ??
        b.video?.dataUrl ??
        '',
    };
  }

  if (a.audio || b.audio) {
    next.audio = {
      ...(b.audio ?? a.audio)!,
      ...(a.audio ?? b.audio)!,
      dataUrl:
        pickRicherDataUrl(a.audio?.dataUrl, b.audio?.dataUrl) ??
        a.audio?.dataUrl ??
        b.audio?.dataUrl ??
        '',
    };
  }

  if (a.image || b.image) {
    next.image = {
      ...(b.image ?? a.image)!,
      ...(a.image ?? b.image)!,
      dataUrl:
        pickRicherDataUrl(a.image?.dataUrl, b.image?.dataUrl) ??
        a.image?.dataUrl ??
        b.image?.dataUrl ??
        '',
    };
  }

  next.pronunciationTakes = mergePronunciationTakes(a.pronunciationTakes, b.pronunciationTakes);

  return next;
}

function mergeSourceVideoBlobUrlsPreferNonEmpty(a: SourceVideo, b: SourceVideo): SourceVideo {
  return {
    ...a,
    ...b,
    dataUrl: pickRicherDataUrl(a.dataUrl, b.dataUrl) ?? a.dataUrl ?? b.dataUrl ?? '',
  };
}

function mergeAppDataBlobUrlsPreferNonEmpty(primary: AppData, secondary: AppData): AppData {
  const secCards = new Map(secondary.cards.map((c) => [c.id, c]));
  const cards = primary.cards.map((c) => {
    const sc = secCards.get(c.id);
    return sc ? mergeCardBlobUrlsPreferNonEmpty(c, sc) : c;
  });

  const secSv = new Map(secondary.sourceVideos.map((v) => [v.id, v]));
  const sourceVideos = primary.sourceVideos.map((v) => {
    const sv = secSv.get(v.id);
    return sv ? mergeSourceVideoBlobUrlsPreferNonEmpty(v, sv) : v;
  });

  return { ...primary, cards, sourceVideos };
}

/**
 * Web only: local JSON omits large data URLs (they live in IndexedDB). Before cloud push or JSON export,
 * re-attach those blobs so mobile pulls / backups include pronunciation clips and other media.
 */
export async function ensureAppDataEmbedsWebMedia(data: AppData): Promise<AppData> {
  if (!(Platform.OS === 'web' && isWebMediaPersistenceAvailable())) {
    return data;
  }

  let clone: AppData;
  try {
    clone = JSON.parse(JSON.stringify(data)) as AppData;
  } catch {
    return data;
  }

  const stripped = cloneAppDataWithStrippedMedia(clone);
  try {
    const hydrated = await hydrateWebMedia(stripped);
    return mergeAppDataBlobUrlsPreferNonEmpty(data, hydrated);
  } catch (e) {
    console.error('[persist] ensureAppDataEmbedsWebMedia hydrate failed', e);
    return data;
  }
}
