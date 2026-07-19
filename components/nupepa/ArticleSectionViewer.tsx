import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  LayoutChangeEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View as RNView,
} from 'react-native';

import { Text } from '@/components/Themed';
import { openNupepaUrl } from '@/components/nupepa/openUrl';
import { splitOcrForClips, type RegionOcrFocus } from '@/components/nupepa/ocrClipSplit';
import { effectiveArticleOcr } from '@/nupepa/shared/documentStore';
import type { NupepaArticleContent } from '@/nupepa/shared/types';

type Props = {
  article: NupepaArticleContent | null;
  loading?: boolean;
  titleFallback?: string;
  typeFallback?: string;
  /** Viewport height for this section so stacked readers feel page-like. */
  viewportHeight?: number;
  /** Cropped page-region clip from a spread chip (overrides article.imageDataUrls[0]). */
  clipOverrideUri?: string | null;
  /** Which page-region clip is active — highlights matching OCR chunk. */
  regionFocus?: RegionOcrFocus | null;
  onSaveOcr?: (articleId: string, text: string) => Promise<void> | void;
  onRevertOcr?: (articleId: string) => Promise<void> | void;
};

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

type Size = { width: number; height: number };

/** Scale natural image to the viewer width (height may overflow and scroll). */
function fitToWidth(natural: Size, viewer: Size): Size {
  if (natural.width <= 0 || natural.height <= 0 || viewer.width <= 0) {
    return { width: viewer.width || 1, height: viewer.height || 1 };
  }
  const scale = viewer.width / natural.width;
  return {
    width: Math.max(1, Math.round(viewer.width)),
    height: Math.max(1, Math.round(natural.height * scale)),
  };
}

export function NupepaArticleSectionViewer({
  article,
  loading,
  titleFallback,
  typeFallback,
  viewportHeight = 560,
  clipOverrideUri,
  regionFocus,
  onSaveOcr,
  onRevertOcr,
}: Props) {
  const { width } = useWindowDimensions();
  const wide = width >= 720;
  const [zoom, setZoom] = useState(1);
  const [viewerSize, setViewerSize] = useState<Size>({ width: 0, height: 0 });
  const [naturalSize, setNaturalSize] = useState<Size | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const paneHeight = Math.max(360, Math.min(viewportHeight, Math.round(width * 0.9)));
  const leftPaneWidth = wide
    ? Math.min(420, Math.floor((width - 80) * 0.42))
    : Math.min(width - 48, 420);

  const primaryUri = clipOverrideUri || article?.imageDataUrls?.[0] || null;


  const ocrText = effectiveArticleOcr(article);
  const hasEdit = !!(article?.textEdited != null && article.textEdited !== '');
  const ocrChunks = useMemo(() => {
    if (!regionFocus || regionFocus.total < 2) return null;
    return splitOcrForClips(ocrText, regionFocus.total);
  }, [ocrText, regionFocus]);

  // Reset fit / edit state when the section image or article changes.
  useEffect(() => {
    setZoom(1);
    setNaturalSize(null);
    setEditing(false);
    setDraft(ocrText);
    setSaveError(null);
  }, [primaryUri, article?.id, clipOverrideUri]);

  useEffect(() => {
    if (!editing) setDraft(ocrText);
  }, [ocrText, editing]);

  useEffect(() => {
    if (!primaryUri) return;
    let cancelled = false;
    Image.getSize(
      primaryUri,
      (w, h) => {
        if (!cancelled && w > 0 && h > 0) setNaturalSize({ width: w, height: h });
      },
      () => {
        /* keep null → fall back to viewer box */
      },
    );
    return () => {
      cancelled = true;
    };
  }, [primaryUri]);

  const onViewerLayout = useCallback((e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setViewerSize((prev) =>
      prev.width === Math.round(w) && prev.height === Math.round(h)
        ? prev
        : { width: Math.round(w), height: Math.round(h) },
    );
  }, []);

  const fitted = useMemo(() => {
    const viewer =
      viewerSize.width > 0 && viewerSize.height > 0
        ? viewerSize
        : { width: Math.max(1, leftPaneWidth - 16), height: Math.max(1, paneHeight - 100) };
    if (naturalSize) return fitToWidth(naturalSize, viewer);
    // Until natural size loads, span full viewer width.
    return { width: viewer.width, height: viewer.height };
  }, [viewerSize, naturalSize, leftPaneWidth, paneHeight]);

  const displayW = Math.round(fitted.width * zoom);
  const displayH = Math.round(fitted.height * zoom);

  const zoomIn = useCallback(() => {
    setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + ZOOM_STEP) * 100) / 100));
  }, []);
  const zoomOut = useCallback(() => {
    setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - ZOOM_STEP) * 100) / 100));
  }, []);
  const zoomFit = useCallback(() => setZoom(1), []);

  const beginEdit = useCallback(() => {
    setDraft(ocrText);
    setSaveError(null);
    setEditing(true);
  }, [ocrText]);

  const cancelEdit = useCallback(() => {
    setDraft(ocrText);
    setSaveError(null);
    setEditing(false);
  }, [ocrText]);

  const saveEdit = useCallback(async () => {
    if (!article?.id || !onSaveOcr) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveOcr(article.id, draft);
      setEditing(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [article?.id, draft, onSaveOcr]);

  const revertEdit = useCallback(async () => {
    if (!article?.id || !onRevertOcr) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onRevertOcr(article.id);
      setEditing(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [article?.id, onRevertOcr]);

  const header = useMemo(
    () => ({
      title: article?.title || titleFallback || 'Section',
      type: article?.type || typeFallback || '',
    }),
    [article?.title, article?.type, titleFallback, typeFallback],
  );

  return (
    <RNView style={[styles.shell, { minHeight: paneHeight }]}>
      <RNView style={styles.sectionHeader}>
        <RNView style={{ flex: 1, gap: 2 }}>
          <Text style={styles.sectionTitle} numberOfLines={2}>
            {header.title}
          </Text>
          {header.type ? <Text style={styles.sectionMeta}>{header.type}</Text> : null}
        </RNView>
      </RNView>

      <RNView style={[styles.split, !wide && styles.splitStack]}>
        <RNView
          style={[styles.leftPane, { width: wide ? leftPaneWidth : '100%', height: paneHeight - 56 }]}>
          <RNView style={styles.scanToolbar}>
            <Text style={styles.paneLabel}>Scan / clip</Text>
            <RNView style={styles.zoomRow}>
              <Pressable
                style={[styles.zoomBtn, zoom <= MIN_ZOOM && styles.zoomBtnDisabled]}
                disabled={zoom <= MIN_ZOOM}
                onPress={zoomOut}
                accessibilityLabel="Zoom scan out">
                <Text style={styles.zoomBtnText}>−</Text>
              </Pressable>
              <Pressable style={styles.zoomBtn} onPress={zoomFit} accessibilityLabel="Fit scan to width">
                <Text style={styles.zoomFitText}>{zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}</Text>
              </Pressable>
              <Pressable
                style={[styles.zoomBtn, zoom >= MAX_ZOOM && styles.zoomBtnDisabled]}
                disabled={zoom >= MAX_ZOOM}
                onPress={zoomIn}
                accessibilityLabel="Zoom scan in">
                <Text style={styles.zoomBtnText}>+</Text>
              </Pressable>
            </RNView>
          </RNView>
          {loading && !primaryUri ? (
            <RNView style={styles.centerFill}>
              <ActivityIndicator />
              <Text style={styles.muted}>Loading section image…</Text>
            </RNView>
          ) : primaryUri ? (
            <ScrollView
              style={styles.imageScroll}
              contentContainerStyle={[
                styles.imageScrollContent,
                zoom === 1 && viewerSize.width > 0 ? { minWidth: viewerSize.width } : null,
              ]}
              onLayout={onViewerLayout}
              maximumZoomScale={Platform.OS === 'ios' ? MAX_ZOOM : 1}
              minimumZoomScale={1}
              centerContent={false}
              showsHorizontalScrollIndicator
              showsVerticalScrollIndicator>
              <Image
                source={{ uri: primaryUri }}
                style={{
                  width: displayW,
                  height: displayH,
                  backgroundColor: '#e8e4dc',
                }}
                resizeMode="contain"
                accessibilityLabel={`Fitted scan for ${header.title}`}
              />
            </ScrollView>
          ) : (
            <RNView style={styles.centerFill} onLayout={onViewerLayout}>
              <Text style={styles.muted}>
                {article
                  ? 'No clip image for this section.'
                  : 'Select a section to load its scan.'}
              </Text>
            </RNView>
          )}
          <Text style={styles.paneHint}>Fit = full width · − / + zoom · scroll to pan</Text>
        </RNView>

        <RNView style={[styles.rightPane, { minHeight: wide ? paneHeight - 56 : 280 }]}>
          <RNView style={styles.ocrToolbar}>
            <Text style={styles.paneLabel}>
              OCR text{hasEdit ? ' · edited' : ''}
              {regionFocus && regionFocus.total > 1
                ? ` · clip ${regionFocus.index + 1}/${regionFocus.total}`
                : ''}
            </Text>
            <RNView style={styles.ocrActions}>
              {editing ? (
                <>
                  <Pressable style={styles.ocrBtn} onPress={cancelEdit} disabled={saving}>
                    <Text style={styles.ocrBtnText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.ocrBtn, styles.ocrBtnPrimary]}
                    onPress={() => void saveEdit()}
                    disabled={saving || !onSaveOcr}>
                    <Text style={styles.ocrBtnPrimaryText}>{saving ? 'Saving…' : 'Save'}</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  {hasEdit && onRevertOcr ? (
                    <Pressable
                      style={styles.ocrBtn}
                      onPress={() => void revertEdit()}
                      disabled={saving || !article}>
                      <Text style={styles.ocrBtnText}>Revert</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    style={[styles.ocrBtn, styles.ocrBtnPrimary]}
                    onPress={beginEdit}
                    disabled={!article || loading}>
                    <Text style={styles.ocrBtnPrimaryText}>Edit</Text>
                  </Pressable>
                </>
              )}
            </RNView>
          </RNView>
          {regionFocus ? (
            <Text style={styles.clipBadge} numberOfLines={2}>
              Showing OCR for clip: {regionFocus.label}
            </Text>
          ) : null}
          {loading && !ocrText && !editing ? (
            <RNView style={styles.centerFill}>
              <ActivityIndicator />
            </RNView>
          ) : editing ? (
            <TextInput
              style={styles.ocrInput}
              value={draft}
              onChangeText={setDraft}
              multiline
              textAlignVertical="top"
              autoCorrect={false}
              spellCheck
              placeholder="Correct the OCR for this section…"
              editable={!saving}
            />
          ) : ocrChunks && regionFocus ? (
            <ScrollView style={styles.textScroll} contentContainerStyle={styles.textScrollContent}>
              {ocrChunks.map((chunk, i) => {
                const active = i === regionFocus.index;
                return (
                  <RNView
                    key={`ocr-chunk-${i}`}
                    style={[styles.ocrChunk, active ? styles.ocrChunkActive : styles.ocrChunkDimmed]}>
                    <Text style={[styles.ocrChunkLabel, active && styles.ocrChunkLabelActive]}>
                      Clip {i + 1}
                      {active ? ' · this scan' : ''}
                    </Text>
                    <Text style={[styles.ocrText, !active && styles.ocrTextDimmed]}>
                      {chunk || (active ? 'No OCR mapped to this clip yet.' : '—')}
                    </Text>
                  </RNView>
                );
              })}
              {article?.viewUrl ? (
                <Pressable style={styles.linkBtn} onPress={() => openNupepaUrl(article.viewUrl)}>
                  <Text style={styles.linkBtnText}>Open on nupepa.org</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          ) : (
            <ScrollView style={styles.textScroll} contentContainerStyle={styles.textScrollContent}>
              <Text style={styles.ocrText}>
                {ocrText || 'No OCR text available for this section.'}
              </Text>
              {article?.viewUrl ? (
                <Pressable style={styles.linkBtn} onPress={() => openNupepaUrl(article.viewUrl)}>
                  <Text style={styles.linkBtnText}>Open on nupepa.org</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          )}
          {saveError ? <Text style={styles.saveError}>{saveError}</Text> : null}
          <Text style={styles.paneHint}>
            {regionFocus && regionFocus.total > 1
              ? 'Highlighted block matches the scan clip on the left. Edit still saves the full section OCR.'
              : 'Edits save to this section/article and stay after reload.'}
          </Text>
        </RNView>
      </RNView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  shell: {
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#8885',
    backgroundColor: '#f7f5f0',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 4,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: '#1a2e24' },
  sectionMeta: { fontSize: 12, opacity: 0.65 },
  scanToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  zoomRow: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  zoomBtn: {
    minWidth: 36,
    height: 32,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#1f4b3a66',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  zoomBtnDisabled: { opacity: 0.4 },
  zoomBtnText: { fontSize: 18, fontWeight: '700', color: '#1f4b3a', lineHeight: 20 },
  zoomFitText: { fontSize: 12, fontWeight: '700', color: '#1f4b3a' },
  split: { flexDirection: 'row', gap: 12, alignItems: 'stretch' },
  splitStack: { flexDirection: 'column' },
  leftPane: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
    backgroundColor: '#efebe3',
    overflow: 'hidden',
    padding: 8,
    gap: 6,
  },
  rightPane: {
    flex: 1,
    minWidth: 200,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
    backgroundColor: '#fff',
    padding: 10,
    gap: 6,
  },
  paneLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    opacity: 0.55,
  },
  ocrToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ocrActions: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  ocrBtn: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#1f4b3a66',
    backgroundColor: '#fff',
  },
  ocrBtnPrimary: { backgroundColor: '#1f4b3a', borderColor: '#1f4b3a' },
  ocrBtnText: { fontSize: 12, fontWeight: '700', color: '#1f4b3a' },
  ocrBtnPrimaryText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  paneHint: { fontSize: 11, opacity: 0.5 },
  imageScroll: { flex: 1 },
  imageScrollContent: { alignItems: 'center', justifyContent: 'flex-start' },
  textScroll: { flex: 1 },
  textScrollContent: { paddingBottom: 16 },
  ocrText: {
    fontSize: 16,
    lineHeight: 26,
    color: '#1a1a1a',
    letterSpacing: 0.15,
  },
  ocrTextDimmed: { opacity: 0.45 },
  clipBadge: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1f4b3a',
    backgroundColor: '#1f4b3a14',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  ocrChunk: {
    gap: 4,
    padding: 10,
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8884',
  },
  ocrChunkActive: {
    backgroundColor: '#e8f2ec',
    borderColor: '#1f4b3a88',
  },
  ocrChunkDimmed: {
    backgroundColor: '#f3f3f1',
  },
  ocrChunkLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    opacity: 0.5,
  },
  ocrChunkLabelActive: {
    color: '#1f4b3a',
    opacity: 1,
  },
  ocrInput: {
    flex: 1,
    minHeight: 180,
    fontSize: 16,
    lineHeight: 26,
    color: '#1a1a1a',
    letterSpacing: 0.15,
    padding: 8,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
    backgroundColor: '#fafafa',
  },
  saveError: { fontSize: 12, color: '#b00020' },
  centerFill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 120,
  },
  muted: { fontSize: 13, opacity: 0.55, textAlign: 'center', paddingHorizontal: 12 },
  linkBtn: { marginTop: 16, paddingVertical: 8 },
  linkBtnText: { fontSize: 14, fontWeight: '600', color: '#1f4b3a' },
});
