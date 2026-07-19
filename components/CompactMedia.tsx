import React from 'react';
import { Platform } from 'react-native';

import { NativeCompactAudioPlayer, NativeCompactVideoPlayer } from '@/components/NativeCompactMedia';
import { WebCompactAudioPlayer, WebCompactVideoPlayer } from '@/components/WebCompactMedia';

/**
 * Cross-platform compact clip players. Web uses `<audio>` / `<video>`; native uses `expo-av`
 * with data URLs cached to files under `resolveNativePlaybackUri`.
 */
export function CompactAudioPlayer(props: { src: string; testID?: string }) {
  if (Platform.OS === 'web') {
    return <WebCompactAudioPlayer {...props} />;
  }
  return <NativeCompactAudioPlayer {...props} />;
}

export function CompactVideoPlayer(props: {
  src: string;
  clipRange?: { startSec: number; endSec: number };
  testID?: string;
}) {
  if (Platform.OS === 'web') {
    return <WebCompactVideoPlayer {...props} />;
  }
  return <NativeCompactVideoPlayer {...props} />;
}
