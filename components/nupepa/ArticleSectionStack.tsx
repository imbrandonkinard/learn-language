import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  View as RNView,
} from 'react-native';

import { NupepaArticleSectionViewer } from '@/components/nupepa/ArticleSectionViewer';
import { Text } from '@/components/Themed';
import { requestNupepaArticle } from '@/nupepa/shared/bridge';
import {
  clearNupepaArticleOcrEdit,
  loadNupepaArticle,
  mergeArticlePreserveEdits,
  saveNupepaArticleOcr,
} from '@/nupepa/shared/documentStore';
import type { NupepaArticleContent, NupepaArticleRef } from '@/nupepa/shared/types';

type Props = {
  articles: NupepaArticleRef[];
  /** Controlled selection from TOC / parent. */
  focusArticleId?: string | null;
  /** Cropped region from a page-spread chip. */
  clipOverrideUri?: string | null;
  /** Active page-region clip for OCR highlighting. */
  regionFocus?: import('@/components/nupepa/ocrClipSplit').RegionOcrFocus | null;
  onActiveArticleChange?: (ref: NupepaArticleRef) => void;
  onError?: (message: string) => void;
};

async function resolveArticle(ref: NupepaArticleRef): Promise<NupepaArticleContent> {
  const cached = await loadNupepaArticle(ref.id);
  if (cached?.textPlain || cached?.textEdited || cached?.imageUrls?.length) {
    if (cached.imageDataUrls?.length) return cached;
    if (Platform.OS === 'web') {
      try {
        const scraped = await requestNupepaArticle(ref.id);
        return mergeArticlePreserveEdits(scraped, cached);
      } catch {
        return cached;
      }
    }
    return cached;
  }
  return requestNupepaArticle(ref.id);
}

export function NupepaArticleSectionStack({
  articles,
  focusArticleId,
  clipOverrideUri,
  regionFocus,
  onActiveArticleChange,
  onError,
}: Props) {
  const [contents, setContents] = useState<Record<string, NupepaArticleContent | null>>({});
  const [loadingIds, setLoadingIds] = useState<Record<string, boolean>>({});
  const cacheRef = useRef<Map<string, NupepaArticleContent>>(new Map());
  const loadingRef = useRef<Set<string>>(new Set());

  const activeIndex = Math.max(
    0,
    focusArticleId ? articles.findIndex((a) => a.id === focusArticleId) : 0,
  );
  const safeIndex = activeIndex < 0 ? 0 : activeIndex;
  const activeRef = articles[safeIndex] || null;

  const ensureLoaded = useCallback(
    async (ref: NupepaArticleRef) => {
      if (cacheRef.current.has(ref.id) || loadingRef.current.has(ref.id)) return;
      loadingRef.current.add(ref.id);
      setLoadingIds((m) => ({ ...m, [ref.id]: true }));
      try {
        const next = await resolveArticle(ref);
        cacheRef.current.set(ref.id, next);
        setContents((m) => ({ ...m, [ref.id]: next }));
      } catch (err) {
        onError?.(err instanceof Error ? err.message : String(err));
        setContents((m) => ({ ...m, [ref.id]: null }));
      } finally {
        loadingRef.current.delete(ref.id);
        setLoadingIds((m) => {
          const copy = { ...m };
          delete copy[ref.id];
          return copy;
        });
      }
    },
    [onError],
  );

  // Load active ± neighbors.
  useEffect(() => {
    if (!articles.length) return;
    const idxs = [safeIndex - 1, safeIndex, safeIndex + 1].filter(
      (i) => i >= 0 && i < articles.length,
    );
    for (const i of idxs) {
      void ensureLoaded(articles[i]);
    }
  }, [safeIndex, articles, ensureLoaded]);

  const goTo = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(articles.length - 1, idx));
      const ref = articles[clamped];
      if (!ref) return;
      void ensureLoaded(ref);
      onActiveArticleChange?.(ref);
    },
    [articles, ensureLoaded, onActiveArticleChange],
  );

  const onSaveOcr = useCallback(
    async (articleId: string, text: string) => {
      const base = cacheRef.current.get(articleId) || contents[articleId] || null;
      const next = await saveNupepaArticleOcr(articleId, text, base);
      // Keep in-memory image data URLs after persist (store strips them).
      const withImages: NupepaArticleContent = {
        ...next,
        imageDataUrls: base?.imageDataUrls || next.imageDataUrls,
      };
      cacheRef.current.set(articleId, withImages);
      setContents((m) => ({ ...m, [articleId]: withImages }));
    },
    [contents],
  );

  const onRevertOcr = useCallback(async (articleId: string) => {
    const base = cacheRef.current.get(articleId) || null;
    const next = await clearNupepaArticleOcrEdit(articleId);
    if (!next) return;
    const withImages: NupepaArticleContent = {
      ...next,
      imageDataUrls: base?.imageDataUrls || next.imageDataUrls,
    };
    cacheRef.current.set(articleId, withImages);
    setContents((m) => ({ ...m, [articleId]: withImages }));
  }, []);

  if (!articles.length) {
    return <Text style={styles.hint}>No article sections in this issue yet.</Text>;
  }

  const article =
    (activeRef && (contents[activeRef.id] || cacheRef.current.get(activeRef.id))) || null;

  return (
    <RNView style={styles.wrap}>
      <RNView style={styles.navRow}>
        <Pressable
          style={[styles.navBtn, safeIndex <= 0 && styles.navBtnDisabled]}
          disabled={safeIndex <= 0}
          onPress={() => goTo(safeIndex - 1)}>
          <Text style={styles.navBtnText}>← Prev section</Text>
        </Pressable>
        <Text style={styles.navMeta}>
          Section {safeIndex + 1} / {articles.length}
        </Text>
        <Pressable
          style={[styles.navBtn, safeIndex >= articles.length - 1 && styles.navBtnDisabled]}
          disabled={safeIndex >= articles.length - 1}
          onPress={() => goTo(safeIndex + 1)}>
          <Text style={styles.navBtnText}>Next section →</Text>
        </Pressable>
      </RNView>

      <Text style={styles.hint}>
        Fitted scan on the left (pan / +/− zoom), OCR on the right — Edit/Save to correct text for
        this section.
      </Text>

      {activeRef ? (
        <NupepaArticleSectionViewer
          key={`${activeRef.id}:${regionFocus?.blockId || 'default'}:${clipOverrideUri ? 'clip' : 'full'}`}
          article={article}
          loading={!!loadingIds[activeRef.id]}
          titleFallback={activeRef.title}
          typeFallback={activeRef.type}
          clipOverrideUri={clipOverrideUri}
          regionFocus={regionFocus}
          onSaveOcr={onSaveOcr}
          onRevertOcr={onRevertOcr}
        />
      ) : null}
    </RNView>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  navBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#1f4b3a66',
    backgroundColor: '#1f4b3a12',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  navBtnDisabled: { opacity: 0.4 },
  navBtnText: { fontSize: 13, fontWeight: '700', color: '#1f4b3a' },
  navMeta: { fontSize: 13, opacity: 0.75, fontWeight: '600' },
  hint: { fontSize: 13, opacity: 0.7, lineHeight: 18 },
});
