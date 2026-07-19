import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { AVPlaybackStatus } from 'expo-av';
import { Audio, ResizeMode, Video } from 'expo-av';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  View as RNView,
} from 'react-native';

import { Text } from '@/components/Themed';
import { resolveNativePlaybackUri } from '@/src/media/nativeMediaCache';

const COMPACT_VIDEO_HEIGHT = 168;
const COMPACT_AUDIO_MIN_HEIGHT = 52;

function NativePlaybackError({ message }: { message: string }) {
  return (
    <RNView style={styles.errorBox}>
      <Text style={styles.errorText}>{message}</Text>
    </RNView>
  );
}

export function NativeCompactVideoPlayer({
  src,
  clipRange,
  testID,
}: {
  src: string;
  clipRange?: { startSec: number; endSec: number };
  testID?: string;
}) {
  const ref = useRef<Video | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const startMs = clipRange ? Math.max(0, clipRange.startSec * 1000) : undefined;
  const endMs = clipRange ? Math.max(0, clipRange.endSec * 1000) : undefined;

  useEffect(() => {
    let cancelled = false;
    setUri(null);
    setError(null);
    void (async () => {
      try {
        const u = await resolveNativePlaybackUri(src);
        if (!cancelled) setUri(u);
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [src]);

  const onPlaybackStatusUpdate = useCallback(
    (status: AVPlaybackStatus) => {
      if (!status.isLoaded || endMs == null || !ref.current) return;
      if (status.positionMillis >= endMs - 80) {
        void ref.current.pauseAsync().then(() => {
          if (startMs != null) void ref.current?.setPositionAsync(startMs);
        });
      }
    },
    [endMs, startMs],
  );

  const onLoad = useCallback(
    (status: AVPlaybackStatus) => {
      if (!status.isLoaded || startMs == null || !ref.current) return;
      void ref.current.setPositionAsync(startMs);
    },
    [startMs],
  );

  if (Platform.OS === 'web') return null;
  if (error) return <NativePlaybackError message={error} />;
  if (!uri) {
    return (
      <RNView style={styles.videoLoading} testID={testID}>
        <ActivityIndicator />
      </RNView>
    );
  }

  return (
    <RNView style={styles.videoWrap} testID={testID}>
      <Video
        ref={(r) => {
          ref.current = r;
        }}
        source={{ uri }}
        style={styles.video}
        resizeMode={ResizeMode.CONTAIN}
        useNativeControls
        progressUpdateIntervalMillis={120}
        onLoad={onLoad}
        onPlaybackStatusUpdate={onPlaybackStatusUpdate}
      />
    </RNView>
  );
}

export function NativeCompactAudioPlayer({ src, testID }: { src: string; testID?: string }) {
  const soundRef = useRef<Audio.Sound | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loadingTap, setLoadingTap] = useState(false);

  useEffect(() => {
    const prev = soundRef.current;
    soundRef.current = null;
    void prev?.unloadAsync();

    let cancelled = false;
    setUri(null);
    setError(null);
    setPlaying(false);
    void (async () => {
      try {
        const u = await resolveNativePlaybackUri(src);
        if (!cancelled) setUri(u);
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      const s = soundRef.current;
      soundRef.current = null;
      void s?.unloadAsync();
    };
  }, [src]);

  const togglePlay = async () => {
    if (!uri || loadingTap) return;
    setLoadingTap(true);
    try {
      await Audio.setAudioModeAsync({
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
      });

      let sound = soundRef.current;
      if (!sound) {
        const created = await Audio.Sound.createAsync({ uri });
        sound = created.sound;
        soundRef.current = sound;
        sound.setOnPlaybackStatusUpdate((st) => {
          if (st.isLoaded && st.didJustFinish) {
            setPlaying(false);
            void sound?.setPositionAsync(0);
          }
        });
      }

      const status = await sound.getStatusAsync();
      if (!status.isLoaded) {
        await sound.loadAsync({ uri });
      }

      const after = await sound.getStatusAsync();
      if (after.isLoaded && after.isPlaying) {
        await sound.pauseAsync();
        setPlaying(false);
      } else {
        await sound.playAsync();
        setPlaying(true);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
      setPlaying(false);
    } finally {
      setLoadingTap(false);
    }
  };

  if (Platform.OS === 'web') return null;
  if (error) return <NativePlaybackError message={error} />;
  if (!uri) {
    return (
      <RNView style={styles.audioLoading} testID={testID}>
        <ActivityIndicator />
      </RNView>
    );
  }

  return (
    <RNView style={styles.audioRow} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause audio' : 'Play audio'}
        onPress={() => void togglePlay()}
        style={({ pressed }) => [styles.audioBtn, { opacity: pressed ? 0.85 : 1 }]}>
        <FontAwesome name={playing ? 'pause' : 'play'} size={18} color="#fff" />
      </Pressable>
      <Text style={styles.audioHint}>{playing ? 'Playing clip…' : 'Tap to play clip'}</Text>
    </RNView>
  );
}

const styles = StyleSheet.create({
  videoWrap: {
    marginTop: 8,
    alignSelf: 'stretch',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  video: {
    width: '100%',
    height: COMPACT_VIDEO_HEIGHT,
    backgroundColor: '#111',
  },
  videoLoading: {
    marginTop: 8,
    height: COMPACT_VIDEO_HEIGHT,
    borderRadius: 12,
    backgroundColor: '#111',
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: COMPACT_AUDIO_MIN_HEIGHT,
  },
  audioBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#2e78b7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioHint: {
    flex: 1,
    opacity: 0.75,
    fontWeight: '600',
  },
  audioLoading: {
    marginTop: 8,
    minHeight: COMPACT_AUDIO_MIN_HEIGHT,
    justifyContent: 'center',
  },
  errorBox: {
    marginTop: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(214,69,69,0.12)',
  },
  errorText: {
    color: '#d64545',
    fontSize: 13,
    fontWeight: '600',
  },
});
