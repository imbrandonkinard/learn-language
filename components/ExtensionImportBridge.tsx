import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';
import { useCloudSync } from '@/src/context/CloudSyncContext';
import {
  EXTENSION_MESSAGE_SOURCE,
  isExtensionImportMessage,
  type ExtensionImportPayload,
  type ExtensionImportResult,
} from '@/src/extension/protocol';
import { useAppState } from '@/src/state/AppState';

type Toast = ExtensionImportResult & {
  visible: boolean;
  cloudMessage?: string;
};

/**
 * Web-only bridge: listens for cards sent from the Learn Languages Chrome extension.
 */
export function ExtensionImportBridge() {
  const { state, importFromExtension } = useAppState();
  const cloud = useCloudSync();
  const [toast, setToast] = useState<Toast | null>(null);
  const pendingRef = useRef<ExtensionImportPayload[]>([]);
  const processingRef = useRef(false);

  const runImport = useCallback(
    async (payload: ExtensionImportPayload) => {
      const { result, data } = importFromExtension(payload);

      window.postMessage(
        {
          source: EXTENSION_MESSAGE_SOURCE,
          type: 'LL_IMPORT_RESULT',
          result,
        },
        '*',
      );

      const cloudResult = await cloud.pushToCloudSilent(data);
      setToast({
        ...result,
        visible: true,
        cloudMessage: cloudResult.message,
      });
    },
    [cloud, importFromExtension],
  );

  const drainPending = useCallback(async () => {
    if (!state.hydrated || processingRef.current) return;
    processingRef.current = true;
    try {
      while (pendingRef.current.length > 0) {
        const payload = pendingRef.current.shift()!;
        await runImport(payload);
      }
    } finally {
      processingRef.current = false;
    }
  }, [runImport, state.hydrated]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      if (!isExtensionImportMessage(event.data)) return;

      if (!state.hydrated) {
        pendingRef.current.push(event.data.payload);
        return;
      }
      void runImport(event.data.payload);
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [runImport, state.hydrated]);

  useEffect(() => {
    void drainPending();
  }, [drainPending, state.hydrated]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const onReadyCheck = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as Record<string, unknown> | null;
      if (data?.source !== EXTENSION_MESSAGE_SOURCE || data.type !== 'LL_EXTENSION_READY_CHECK') return;
      window.postMessage(
        { source: EXTENSION_MESSAGE_SOURCE, type: 'LL_APP_READY', hydrated: state.hydrated },
        '*',
      );
    };

    window.addEventListener('message', onReadyCheck);
    return () => window.removeEventListener('message', onReadyCheck);
  }, [state.hydrated]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !state.hydrated) return;
    window.postMessage(
      { source: EXTENSION_MESSAGE_SOURCE, type: 'LL_APP_READY', hydrated: true },
      '*',
    );
  }, [state.hydrated]);

  useEffect(() => {
    if (!toast?.visible) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  if (Platform.OS !== 'web' || !toast?.visible) return null;

  return (
    <RNView style={styles.wrap} pointerEvents="box-none">
      <RNView style={styles.toast}>
        <Text style={styles.title}>Cards imported</Text>
        <Text style={styles.body}>
          Added {toast.added}
          {toast.updated ? ` · ${toast.updated} updated` : ''}
          {toast.rejected ? ` · ${toast.rejected} rejected` : ''}
          {toast.skipped ? ` · ${toast.skipped} skipped` : ''} to “{toast.deckName}”
        </Text>
        {toast.cloudMessage ? (
          <Text style={[styles.body, toast.cloudMessage.includes('Sign in') ? styles.warn : styles.ok]}>
            {toast.cloudMessage}
          </Text>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => setToast(null)} style={styles.dismiss}>
          <Text style={styles.dismissText}>Dismiss</Text>
        </Pressable>
      </RNView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'fixed' as 'absolute',
    bottom: 24,
    right: 24,
    zIndex: 9999,
    maxWidth: 360,
  },
  toast: {
    backgroundColor: 'rgba(20,20,20,0.92)',
    borderRadius: 14,
    padding: 16,
    gap: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  title: { fontWeight: '800', fontSize: 15, color: '#fff' },
  body: { fontSize: 14, color: 'rgba(255,255,255,0.85)' },
  ok: { color: '#9fd4a0' },
  warn: { color: '#ffd080' },
  dismiss: { alignSelf: 'flex-end', marginTop: 4 },
  dismissText: { fontWeight: '700', color: '#7eb8ff', fontSize: 13 },
});
