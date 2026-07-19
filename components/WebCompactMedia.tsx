import FontAwesome from '@expo/vector-icons/FontAwesome';
import React, { useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';

const COMPACT_VIDEO_MAX_HEIGHT = 168;
const COMPACT_AUDIO_MAX_WIDTH = 320;

function HtmlVideoWithOptionalClip({
  src,
  clipRange,
  style,
  autoPlay,
  onDoubleClick,
}: {
  src: string;
  clipRange?: { startSec: number; endSec: number };
  style?: Record<string, unknown>;
  autoPlay?: boolean;
  onDoubleClick?: () => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !clipRange) return;

    const onMeta = () => {
      el.currentTime = clipRange.startSec;
    };
    const onTime = () => {
      if (el.currentTime >= clipRange.endSec) {
        el.pause();
        el.currentTime = clipRange.startSec;
      }
    };

    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('timeupdate', onTime);
    return () => {
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('timeupdate', onTime);
    };
  }, [src, clipRange?.startSec, clipRange?.endSec]);

  return (
    // @ts-ignore web
    <video
      ref={(el: HTMLVideoElement | null) => {
        ref.current = el;
      }}
      src={src}
      controls
      playsInline
      autoPlay={autoPlay}
      style={style}
      onDoubleClick={onDoubleClick}
    />
  );
}

/**
 * Web-only: small embedded players (full resolution; CSS scales display only).
 * Expand opens a modal with a larger video view.
 */
export function WebCompactVideoPlayer({
  src,
  clipRange,
  testID,
}: {
  src: string;
  /** When set, playback stays within [startSec, endSec] (pauses and resets at segment end). */
  clipRange?: { startSec: number; endSec: number };
  /** Optional hook for tests / deduping nested players */
  testID?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  if (Platform.OS !== 'web') return null;

  const compactStyle = {
    width: '100%',
    maxHeight: COMPACT_VIDEO_MAX_HEIGHT,
    borderRadius: 12,
    backgroundColor: '#111',
    objectFit: 'contain' as const,
    display: 'block' as const,
  };

  return (
    <>
      <RNView style={styles.videoWrap} testID={testID}>
        <HtmlVideoWithOptionalClip
          src={src}
          clipRange={clipRange}
          style={compactStyle}
          onDoubleClick={() => setExpanded(true)}
        />
        {/* Top strip: tap to enlarge; native controls usually sit in the lower band */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Expand video"
          onPress={() => setExpanded(true)}
          style={styles.expandTapBand}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Expand video"
          onPress={() => setExpanded(true)}
          style={({ pressed }) => [
            styles.expandFab,
            { opacity: pressed ? 0.85 : 1 },
          ]}>
          <FontAwesome name="expand" size={14} color="#fff" />
        </Pressable>
      </RNView>

      <Modal
        visible={expanded}
        transparent
        animationType="fade"
        onRequestClose={() => setExpanded(false)}>
        <RNView style={styles.modalRoot}>
          <Pressable style={styles.modalBackdrop} onPress={() => setExpanded(false)} accessibilityRole="button" accessibilityLabel="Close enlarged video" />
          <RNView style={styles.modalInner} pointerEvents="box-none">
            <Pressable style={styles.modalClose} onPress={() => setExpanded(false)} accessibilityRole="button">
              <Text style={styles.modalCloseText}>Done</Text>
            </Pressable>
            <HtmlVideoWithOptionalClip
              src={src}
              clipRange={clipRange}
              autoPlay
              style={
                {
                  width: '100%',
                  maxWidth: 960,
                  maxHeight: '82vh',
                  borderRadius: 12,
                  backgroundColor: '#000',
                  objectFit: 'contain',
                } as Record<string, unknown>
              }
            />
          </RNView>
        </RNView>
      </Modal>
    </>
  );
}

export function WebCompactAudioPlayer({ src, testID }: { src: string; testID?: string }) {
  if (Platform.OS !== 'web') return null;

  return (
    <RNView style={styles.audioWrap} testID={testID}>
      {/* @ts-ignore web */}
      <audio
        src={src}
        controls
        style={{
          width: '100%',
          maxWidth: COMPACT_AUDIO_MAX_WIDTH,
          display: 'block',
        }}
      />
    </RNView>
  );
}

const styles = StyleSheet.create({
  videoWrap: {
    position: 'relative',
    alignSelf: 'stretch',
    marginTop: 8,
  },
  expandTapBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '40%',
    zIndex: 2,
    backgroundColor: 'transparent',
  },
  expandFab: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.88)',
  },
  modalInner: {
    width: '92%',
    maxWidth: 960,
    alignItems: 'center',
    paddingHorizontal: 12,
    zIndex: 1,
  },
  modalClose: {
    alignSelf: 'flex-end',
    marginBottom: 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  modalCloseText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },
  audioWrap: {
    marginTop: 8,
    alignSelf: 'flex-start',
    maxWidth: COMPACT_AUDIO_MAX_WIDTH,
    width: '100%',
  },
});
