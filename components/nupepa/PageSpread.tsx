import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View as RNView,
} from 'react-native';

import { Text } from '@/components/Themed';
import { requestNupepaImage, requestNupepaPage } from '@/nupepa/shared/bridge';
import { loadNupepaPage } from '@/nupepa/shared/documentStore';
import {
  displaySectionLabel,
  loadSectionLabels,
  resolveSectionLabel,
  saveSectionLabel,
  sectionLabelKey,
} from '@/nupepa/shared/sectionLabels';
import { imageServerUrl } from '@/nupepa/shared/urls.js';
import type {
  NupepaArticleRef,
  NupepaPageBlock,
  NupepaPageContent,
  NupepaPageRef,
} from '@/nupepa/shared/types';

type Props = {
  pages: NupepaPageRef[];
  /** Issue TOC articles — used to resolve Untitled page-region labels. */
  articles?: NupepaArticleRef[];
  /** Jump the spread so this page is visible (left or right). */
  focusPageId?: string | null;
  onBlockPress?: (block: NupepaPageBlock, page: NupepaPageContent) => void;
  onActivePagesChange?: (pageIds: string[]) => void;
};

async function resolvePageImage(pageId: string): Promise<NupepaPageContent> {
  try {
    const next = await requestNupepaPage(pageId);
    if (next.imageDataUrl) return next;
    const url = next.imageUrl || imageServerUrl(pageId);
    const dataUrl = await requestNupepaImage(url);
    return { ...next, imageUrl: url, imageDataUrl: dataUrl };
  } catch {
    const cached = await loadNupepaPage(pageId);
    const url = cached?.imageUrl || imageServerUrl(pageId);
    const dataUrl = await requestNupepaImage(url);
    return {
      id: pageId,
      pageNumber: cached?.pageNumber || 0,
      imageUrl: url,
      imageDataUrl: dataUrl,
      imageHtml: cached?.imageHtml || null,
      blocks: cached?.blocks || [],
      scrapedAt: Date.now(),
    };
  }
}

export function NupepaPageSpread({
  pages,
  articles,
  focusPageId,
  onBlockPress,
  onActivePagesChange,
}: Props) {
  const { width } = useWindowDimensions();
  const pageWidth = Math.min(420, Math.max(220, Math.floor((width - 80) / 2)));
  const pageHeight = Math.round(pageWidth * 1.35);

  const sorted = useMemo(() => {
    return [...pages].sort(
      (a, b) => (a.pageNumber || 0) - (b.pageNumber || 0) || a.id.localeCompare(b.id),
    );
  }, [pages]);

  const [spreadIndex, setSpreadIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<NupepaPageContent | null>(null);
  const [right, setRight] = useState<NupepaPageContent | null>(null);
  const [customLabels, setCustomLabels] = useState<Record<string, string>>({});
  const cacheRef = useRef<Map<string, NupepaPageContent>>(new Map());

  const maxSpread = Math.max(0, Math.ceil(sorted.length / 2) - 1);

  // Keep spread aligned when focusPageId changes (article → its first page).
  useEffect(() => {
    if (!focusPageId || !sorted.length) return;
    const idx = sorted.findIndex((p) => p.id === focusPageId);
    if (idx < 0) return;
    setSpreadIndex(Math.floor(idx / 2));
  }, [focusPageId, sorted]);

  const leftRef = sorted[spreadIndex * 2] || null;
  const rightRef = sorted[spreadIndex * 2 + 1] || null;

  const loadSpread = useCallback(async () => {
    if (!leftRef && !rightRef) {
      setLeft(null);
      setRight(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const loadOne = async (ref: NupepaPageRef | null) => {
        if (!ref) return null;
        const cached = cacheRef.current.get(ref.id);
        if (cached?.imageDataUrl) return cached;
        const resolved = await resolvePageImage(ref.id);
        cacheRef.current.set(ref.id, resolved);
        return resolved;
      };
      const [l, r] = await Promise.all([loadOne(leftRef), loadOne(rightRef)]);
      setLeft(l);
      setRight(r);
      onActivePagesChange?.([l?.id, r?.id].filter(Boolean) as string[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [leftRef, rightRef, onActivePagesChange]);

  useEffect(() => {
    void loadSpread();
  }, [loadSpread]);

  // Prefetch the next spread in the background.
  useEffect(() => {
    const nextLeft = sorted[(spreadIndex + 1) * 2];
    const nextRight = sorted[(spreadIndex + 1) * 2 + 1];
    const targets = [nextLeft, nextRight].filter(Boolean) as NupepaPageRef[];
    if (!targets.length) return;
    let cancelled = false;
    void (async () => {
      for (const ref of targets) {
        if (cancelled || cacheRef.current.get(ref.id)?.imageDataUrl) continue;
        try {
          const resolved = await resolvePageImage(ref.id);
          if (!cancelled) cacheRef.current.set(ref.id, resolved);
        } catch {
          /* prefetch best-effort */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sorted, spreadIndex]);

  // Load any user-saved labels for regions on the current spread.
  useEffect(() => {
    const blocks = [...(left?.blocks || []), ...(right?.blocks || [])];
    const keys = blocks
      .map((b) => sectionLabelKey(b.sectionId, b.id))
      .filter(Boolean);
    if (!keys.length) return;
    let cancelled = false;
    void loadSectionLabels(keys).then((labels) => {
      if (!cancelled) setCustomLabels((prev) => ({ ...prev, ...labels }));
    });
    return () => {
      cancelled = true;
    };
  }, [left?.id, right?.id, left?.blocks, right?.blocks]);

  const labelForBlock = useCallback(
    (b: NupepaPageBlock) =>
      resolveSectionLabel({
        rawTitle: b.title,
        sectionId: b.sectionId,
        blockId: b.id,
        articles,
        customLabels,
      }),
    [articles, customLabels],
  );

  const editBlockLabel = useCallback(
    (b: NupepaPageBlock) => {
      const key = sectionLabelKey(b.sectionId, b.id);
      if (!key) return;
      const current = labelForBlock(b);
      const apply = (next: string) => {
        const trimmed = next.trim();
        void saveSectionLabel(key, trimmed).then(() => {
          setCustomLabels((prev) => {
            const copy = { ...prev };
            if (trimmed) copy[key] = trimmed;
            else delete copy[key];
            return copy;
          });
        });
      };

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const entered = window.prompt('Section label', current || '');
        if (entered != null) apply(entered);
        return;
      }

      if (Platform.OS === 'ios') {
        Alert.prompt(
          'Section label',
          'Name this page region',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Save',
              onPress: (value?: string) => apply(value || ''),
            },
          ],
          'plain-text',
          current || '',
        );
        return;
      }

      Alert.alert('Section label', 'Open this issue on web to add or edit region labels.');
    },
    [labelForBlock],
  );

  /** Number duplicate titles on a page: Masthead · 1, Masthead · 2, … */
  const labeledBlocks = useCallback(
    (page: NupepaPageContent) => {
      const counts = new Map<string, number>();
      const totals = new Map<string, number>();
      for (const b of page.blocks || []) {
        const base = labelForBlock(b) || b.title || 'Region';
        totals.set(base, (totals.get(base) || 0) + 1);
      }
      return (page.blocks || []).map((b) => {
        const base = labelForBlock(b) || b.title || 'Region';
        const total = totals.get(base) || 1;
        const n = (counts.get(base) || 0) + 1;
        counts.set(base, n);
        const shown =
          total > 1 ? `${base || 'Region'} · ${n}` : displaySectionLabel(base);
        return { block: b, shown, needsLabel: !labelForBlock(b) };
      });
    },
    [labelForBlock],
  );

  if (!sorted.length) {
    return <Text style={styles.hint}>No pages in this issue yet.</Text>;
  }

  const renderPage = (page: NupepaPageContent | null, label: string) => {
    if (!page) {
      return (
        <RNView style={[styles.pageSlot, { width: pageWidth, height: pageHeight }]}>
          <Text style={styles.muted}>{label}</Text>
        </RNView>
      );
    }
    const regions = labeledBlocks(page);
    return (
      <RNView style={[styles.pageSlot, { width: pageWidth }]}>
        <Text style={styles.pageLabel}>
          Page {page.pageNumber || label} · {page.id.split('.').pop()}
        </Text>
        {page.imageDataUrl ? (
          <ScrollView
            style={{ maxHeight: pageHeight + 40 }}
            maximumZoomScale={4}
            minimumZoomScale={1}
            centerContent>
            <Image
              source={{ uri: page.imageDataUrl }}
              style={{ width: pageWidth, height: pageHeight, backgroundColor: '#e8e4dc' }}
              resizeMode="contain"
            />
          </ScrollView>
        ) : (
          <RNView style={[styles.pagePlaceholder, { width: pageWidth, height: pageHeight }]}>
            <Text style={styles.muted}>Loading image…</Text>
          </RNView>
        )}
        {regions.length ? (
          <RNView style={styles.blockList}>
            {regions.slice(0, 12).map(({ block: b, shown, needsLabel }) => (
              <Pressable
                key={b.id}
                style={[styles.blockChip, needsLabel && styles.blockChipNeedsLabel]}
                onPress={() => {
                  if (needsLabel) {
                    editBlockLabel(b);
                    return;
                  }
                  onBlockPress?.(b, page);
                }}
                onLongPress={() => editBlockLabel(b)}>
                <Text style={styles.blockChipText} numberOfLines={2}>
                  {shown}
                </Text>
              </Pressable>
            ))}
            {regions.length > 12 ? (
              <Text style={styles.muted}>+{regions.length - 12} more regions</Text>
            ) : null}
          </RNView>
        ) : null}
      </RNView>
    );
  };

  return (
    <RNView style={styles.wrap}>
      <RNView style={styles.navRow}>
        <Pressable
          style={[styles.navBtn, spreadIndex <= 0 && styles.navBtnDisabled]}
          disabled={spreadIndex <= 0 || loading}
          onPress={() => setSpreadIndex((i) => Math.max(0, i - 1))}>
          <Text style={styles.navBtnText}>← Prev</Text>
        </Pressable>
        <Text style={styles.navMeta}>
          Spread {spreadIndex + 1} / {maxSpread + 1}
          {leftRef || rightRef
            ? ` · p.${leftRef?.pageNumber || '?'}${rightRef ? `–${rightRef.pageNumber}` : ''}`
            : ''}
        </Text>
        <Pressable
          style={[styles.navBtn, spreadIndex >= maxSpread && styles.navBtnDisabled]}
          disabled={spreadIndex >= maxSpread || loading}
          onPress={() => setSpreadIndex((i) => Math.min(maxSpread, i + 1))}>
          <Text style={styles.navBtnText}>Next →</Text>
        </Pressable>
      </RNView>

      {loading && !left?.imageDataUrl && !right?.imageDataUrl ? (
        <ActivityIndicator style={{ marginVertical: 24 }} />
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <ScrollView horizontal contentContainerStyle={styles.spreadRow}>
        {renderPage(left, 'Left')}
        {renderPage(right, rightRef ? 'Right' : '—')}
      </ScrollView>

      <Text style={styles.hint}>
        Tap a numbered region (e.g. Masthead · 2) to open that page crop + OCR below. Long-press to
        rename a label.
      </Text>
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
  navBtnText: { fontSize: 14, fontWeight: '700', color: '#1f4b3a' },
  navMeta: { fontSize: 13, opacity: 0.75, fontWeight: '600' },
  spreadRow: { flexDirection: 'row', gap: 12, paddingVertical: 4 },
  pageSlot: { gap: 6 },
  pageLabel: { fontSize: 12, fontWeight: '700', opacity: 0.75 },
  pagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#eee',
    borderRadius: 4,
  },
  blockList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, maxWidth: 420 },
  blockChip: {
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#1f4b3a55',
    backgroundColor: '#1f4b3a10',
    maxWidth: '100%',
  },
  blockChipNeedsLabel: {
    borderStyle: 'dashed',
    borderColor: '#1f4b3a99',
    backgroundColor: '#1f4b3a08',
  },
  blockChipText: { fontSize: 11, fontWeight: '600', color: '#1f4b3a' },
  hint: { fontSize: 13, opacity: 0.7, lineHeight: 18 },
  muted: { fontSize: 13, opacity: 0.55 },
  error: { fontSize: 13, color: '#b00020' },
});
