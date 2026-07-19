import React, { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { useCloudSync } from '@/src/context/CloudSyncContext';
import { useAppState } from '@/src/state/AppState';

/**
 * On iOS/Android, pull from Supabase when the app opens or returns to foreground
 * if the cloud copy is newer than the last sync on this device.
 */
export function CloudSyncAutoPull() {
  const cloud = useCloudSync();
  const { state } = useAppState();
  const { pullFromCloudIfNewer, configured, authReady, session } = cloud;

  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (!configured || !authReady || !session || !state.hydrated) return;

    const sync = () => {
      void pullFromCloudIfNewer();
    };

    sync();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') sync();
    });
    return () => sub.remove();
  }, [authReady, configured, pullFromCloudIfNewer, session, state.hydrated]);

  return null;
}
