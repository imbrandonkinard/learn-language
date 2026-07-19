import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View as RNView,
} from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';

import { NupepaArticleSectionStack } from '@/components/nupepa/ArticleSectionStack';
import { cropPageRegionDataUrl } from '@/components/nupepa/cropPageRegion';
import type { RegionOcrFocus } from '@/components/nupepa/ocrClipSplit';
import { openNupepaUrl } from '@/components/nupepa/openUrl';
import { NupepaPageSpread } from '@/components/nupepa/PageSpread';
import { Text, View } from '@/components/Themed';
import { pingNupepaExtension, requestNupepaDocument } from '@/nupepa/shared/bridge';
import { loadNupepaDocument } from '@/nupepa/shared/documentStore';
import { documentUrl } from '@/nupepa/shared/urls.js';
import type {
  NupepaArticleRef,
  NupepaDocumentToc,
  NupepaPageBlock,
  NupepaPageContent,
} from '@/nupepa/shared/types';

type SidePane = 'articles' | 'pages';

export default function NupepaIssueScreen() {
  const params = useLocalSearchParams<{
    documentId: string;
    title?: string;
    year?: string;
    month?: string;
    day?: string;
  }>();
  const documentId = String(params.documentId || '');
  const { width } = useWindowDimensions();
  const wide = width >= 960;

  const [extensionReady, setExtensionReady] = useState(false);
  const [loadingToc, setLoadingToc] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toc, setToc] = useState<NupepaDocumentToc | null>(null);
  const [sidePane, setSidePane] = useState<SidePane>('articles');
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null);
  const [focusPageId, setFocusPageId] = useState<string | null>(null);
  const [regionClipUri, setRegionClipUri] = useState<string | null>(null);
  const [regionFocus, setRegionFocus] = useState<RegionOcrFocus | null>(null);
  const [autoOpened, setAutoOpened] = useState(false);

  const headerTitle = useMemo(
    () => params.title || toc?.title || documentId,
    [documentId, params.title, toc?.title],
  );

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    void pingNupepaExtension().then(setExtensionReady);
  }, []);

  const loadToc = useCallback(
    async (force = false) => {
      if (!documentId) return;
      setError(null);
      setLoadingToc(true);
      try {
        if (!force) {
          const cached = await loadNupepaDocument(documentId);
          if (cached?.articles?.length || cached?.pages?.length) {
            setToc(cached);
            setLoadingToc(false);
            return;
          }
        }
        if (Platform.OS !== 'web') {
          setError('Issue reader scrape needs the web app + Nupepa extension.');
          setLoadingToc(false);
          return;
        }
        const ready = extensionReady || (await pingNupepaExtension());
        setExtensionReady(ready);
        if (!ready) {
          setError('Nupepa extension not detected. Load nupepa/extension and open nupepa.org once.');
          setLoadingToc(false);
          return;
        }
        const next = await requestNupepaDocument(documentId);
        setToc(next);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingToc(false);
      }
    },
    [documentId, extensionReady],
  );

  useEffect(() => {
    void loadToc(false);
  }, [loadToc]);

  // Default: open the front page spread (no section selected yet).
  useEffect(() => {
    if (autoOpened || !toc?.pages?.length) return;
    const first = [...toc.pages].sort(
      (a, b) => (a.pageNumber || 0) - (b.pageNumber || 0) || a.id.localeCompare(b.id),
    )[0];
    if (first) setFocusPageId(first.id);
    setAutoOpened(true);
  }, [toc, autoOpened]);

  const openArticle = useCallback(
    (ref: NupepaArticleRef, clipUri?: string | null, focus?: RegionOcrFocus | null) => {
      setSelectedArticleId(ref.id);
      if (ref.firstPageId) setFocusPageId(ref.firstPageId);
      setRegionClipUri(clipUri ?? null);
      setRegionFocus(focus ?? null);
      setSidePane('articles');
    },
    [],
  );

  const clearArticle = useCallback(() => {
    setSelectedArticleId(null);
    setRegionClipUri(null);
    setRegionFocus(null);
  }, []);

  const onBlockPress = useCallback(
    async (block: NupepaPageBlock, page: NupepaPageContent) => {
      if (!toc) return;
      const match =
        (block.sectionId &&
          toc.articles.find(
            (a) => a.id === block.sectionId || a.id.endsWith(`.${block.sectionId}`),
          )) ||
        (!block.sectionId ? toc.articles.find((a) => a.title === block.title) : null);
      if (!match) {
        setError(
          `No article match for region “${block.title || block.id}” (${block.sectionId || 'no id'}).`,
        );
        return;
      }

      const siblings = (page.blocks || []).filter((b) => {
        if (block.sectionId) {
          return b.sectionId === block.sectionId;
        }
        return (b.title || '') === (block.title || '');
      });
      const index = Math.max(
        0,
        siblings.findIndex((b) => b.id === block.id),
      );
      const total = Math.max(1, siblings.length);
      const focus: RegionOcrFocus = {
        blockId: block.id,
        label:
          total > 1
            ? `${block.title || match.title || 'Region'} · ${index + 1}`
            : block.title || match.title || 'Region',
        index,
        total,
      };

      let clipUri: string | null = null;
      if (page.imageDataUrl && block.location) {
        clipUri = await cropPageRegionDataUrl(
          page.imageDataUrl,
          block.location,
          page.blocks || [],
        );
        if (!clipUri) {
          setError('Could not crop this page region. Try refreshing the issue contents.');
        } else {
          setError(null);
        }
      } else if (page.imageDataUrl && !block.location) {
        setError(
          'Region boxes missing on this page scrape. Reload the Nupepa extension, then tap “Refresh issue contents”.',
        );
      }
      openArticle(match, clipUri, focus);
    },
    [openArticle, toc],
  );

  const tocList = (
    <RNView style={styles.tocCol}>
      <RNView style={styles.paneTabs}>
        {(['articles', 'pages'] as SidePane[]).map((id) => (
          <Pressable
            key={id}
            style={[styles.paneTab, sidePane === id && styles.paneTabSelected]}
            onPress={() => setSidePane(id)}>
            <Text style={[styles.paneTabText, sidePane === id && styles.paneTabTextSelected]}>
              {id === 'articles' ? 'Articles' : 'Pages'}
            </Text>
          </Pressable>
        ))}
      </RNView>

      {loadingToc ? (
        <ActivityIndicator style={{ marginTop: 20 }} />
      ) : sidePane === 'pages' ? (
        (toc?.pages || []).map((p) => (
          <Pressable
            key={p.id}
            style={[styles.tocRow, focusPageId === p.id && styles.tocRowSelected]}
            onPress={() => setFocusPageId(p.id)}>
            <Text style={styles.tocTitle}>Page {p.pageNumber || p.id.split('.').pop()}</Text>
            <Text style={styles.tocMeta}>{p.id}</Text>
          </Pressable>
        ))
      ) : (
        (toc?.articles || []).map((a) => (
          <Pressable
            key={a.id}
            style={[styles.tocRow, selectedArticleId === a.id && styles.tocRowSelected]}
            onPress={() => openArticle(a)}>
            <Text style={styles.tocTitle}>{a.title}</Text>
            <Text style={styles.tocMeta}>
              {a.type}
              {a.firstPageId ? ` · ${a.firstPageId.split('.').pop()}` : ''}
            </Text>
          </Pressable>
        ))
      )}

      {!loadingToc && !(toc?.articles?.length || toc?.pages?.length) ? (
        <Text style={styles.muted}>No articles yet. Load this issue via the extension.</Text>
      ) : null}
    </RNView>
  );

  const reader = (
    <RNView style={styles.readerCol}>
      {toc?.pages?.length ? (
        <NupepaPageSpread
          pages={toc.pages}
          articles={toc.articles}
          focusPageId={focusPageId}
          onBlockPress={onBlockPress}
        />
      ) : loadingToc ? null : (
        <Text style={styles.hint}>
          Load issue contents to open the two-page spread. Select an article or page region to
          read OCR below.
        </Text>
      )}

      {selectedArticleId && toc?.articles?.length ? (
        <RNView style={styles.sectionBelow}>
          <RNView style={styles.sectionBelowHeader}>
            <Text style={styles.sectionBelowLabel}>Section reader</Text>
            <Pressable onPress={clearArticle} hitSlop={8}>
              <Text style={styles.clearLink}>Close</Text>
            </Pressable>
          </RNView>
          <NupepaArticleSectionStack
            articles={toc.articles}
            focusArticleId={selectedArticleId}
            clipOverrideUri={regionClipUri}
            regionFocus={regionFocus}
            onActiveArticleChange={(ref) => openArticle(ref, null, null)}
            onError={setError}
          />
        </RNView>
      ) : toc?.pages?.length ? (
        <Text style={styles.hint}>
          Select an article in the list, or tap a region chip on the spread, to open the fitted
          scan + OCR reader below.
        </Text>
      ) : null}
    </RNView>
  );

  return (
    <View style={styles.outer}>
      <Stack.Screen options={{ title: headerTitle.slice(0, 40) }} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{headerTitle}</Text>
        <Text style={styles.meta}>
          {documentId}
          {params.year ? ` · ${params.year}-${params.month}-${params.day}` : ''}
          {toc?.date ? ` · ${toc.date}` : ''}
          {toc?.pages?.length ? ` · ${toc.pages.length} page(s)` : ''}
          {toc?.articles?.length ? ` · ${toc.articles.length} section(s)` : ''}
        </Text>

        <RNView style={styles.actions}>
          <Pressable style={[styles.btn, styles.btnPrimary]} onPress={() => void loadToc(true)}>
            <Text style={styles.btnPrimaryText}>
              {toc ? 'Refresh issue contents' : 'Load issue contents'}
            </Text>
          </Pressable>
          <Pressable style={styles.btn} onPress={() => openNupepaUrl(documentUrl(documentId))}>
            <Text style={styles.btnText}>Open full viewer on nupepa.org</Text>
          </Pressable>
        </RNView>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {Platform.OS === 'web' ? (
          <Text style={styles.meta}>
            Extension: {extensionReady ? 'connected' : 'not detected'}
          </Text>
        ) : null}

        {wide ? (
          <RNView style={styles.split}>
            {tocList}
            {reader}
          </RNView>
        ) : (
          <>
            {reader}
            {tocList}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 48, gap: 10 },
  title: { fontSize: 22, fontWeight: '700' },
  meta: { fontSize: 13, opacity: 0.7 },
  hint: { fontSize: 13, opacity: 0.7, lineHeight: 18, marginTop: 4 },
  muted: { fontSize: 14, opacity: 0.55, marginTop: 8 },
  error: { fontSize: 13, color: '#b00020', lineHeight: 18 },
  actions: { gap: 8 },
  btn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8884',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  btnPrimary: { backgroundColor: '#1f4b3a', borderColor: '#1f4b3a' },
  btnText: { fontSize: 15, fontWeight: '600' },
  btnPrimaryText: { fontSize: 15, fontWeight: '600', color: '#fff' },
  split: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  tocCol: { flex: 1, minWidth: 220, maxWidth: 340, gap: 4 },
  readerCol: { flex: 2, gap: 16, minWidth: 280 },
  sectionBelow: {
    gap: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#8885',
  },
  sectionBelowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionBelowLabel: { fontSize: 14, fontWeight: '700', color: '#1f4b3a' },
  clearLink: { fontSize: 13, fontWeight: '600', color: '#1f4b3a', opacity: 0.8 },
  paneTabs: { flexDirection: 'row', gap: 6, marginBottom: 6, flexWrap: 'wrap' },
  paneTab: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
  },
  paneTabSelected: { backgroundColor: '#1f4b3a', borderColor: '#1f4b3a' },
  paneTabText: { fontSize: 13, fontWeight: '600' },
  paneTabTextSelected: { color: '#fff' },
  tocRow: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#8884',
  },
  tocRowSelected: { backgroundColor: '#1f4b3a14' },
  tocTitle: { fontSize: 14, fontWeight: '600' },
  tocMeta: { fontSize: 11, opacity: 0.6, marginTop: 2 },
});
