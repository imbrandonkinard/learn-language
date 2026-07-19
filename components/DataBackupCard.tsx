import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useRef, useState, type ChangeEvent } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { ensureAppDataEmbedsWebMedia } from '@/src/storage/persist';
import { parseBackupJson, serializeBackup } from '@/src/sync/backup';
import { useAppState } from '@/src/state/AppState';

function PrimaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const scheme = useColorScheme() ?? 'light';
  const bg = Colors[scheme].tint;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}>
      <Text style={styles.btnText} lightColor="#fff" darkColor="#fff">
        {label}
      </Text>
    </Pressable>
  );
}

function confirmReplaceAll(onConfirm: () => void) {
  const msg =
    'This will replace decks, cards, reviews, and embedded clips on this device with the backup. Export first if you need to keep what you have.';
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(msg)) onConfirm();
    return;
  }
  Alert.alert('Replace all local data?', msg, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Replace', style: 'destructive', onPress: onConfirm },
  ]);
}

export function DataBackupCard() {
  const scheme = useColorScheme() ?? 'light';
  const { state, restoreFromBackup } = useAppState();
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');
  const webImportRef = useRef<HTMLInputElement | null>(null);

  const exportJson = useCallback(async () => {
    if (!state.hydrated) return null;
    const merged = await ensureAppDataEmbedsWebMedia(state.data);
    return serializeBackup(merged);
  }, [state.data, state.hydrated]);

  const doExportWeb = useCallback(async () => {
    try {
      const json = await exportJson();
      if (!json) return;
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `learn-languages-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setHint('Download started.');
    } catch (e: unknown) {
      setHint(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [exportJson]);

  const doExportNative = useCallback(async () => {
    const json = await exportJson();
    if (!json) return;
    const base = FileSystem.cacheDirectory;
    if (!base) {
      setHint('Cache directory unavailable.');
      return;
    }
    try {
      setBusy(true);
      const path = `${base}learn-languages-backup-${Date.now()}.json`;
      await FileSystem.writeAsStringAsync(path, json, { encoding: 'utf8' });
      const ok = await Sharing.isAvailableAsync();
      if (!ok) {
        setHint('Sharing is not available on this device.');
        return;
      }
      await Sharing.shareAsync(path, {
        mimeType: 'application/json',
        dialogTitle: 'Export Learn Languages backup',
      });
      setHint('Use AirDrop, Files, Mail, etc. to move the backup to your other device.');
    } catch (e: unknown) {
      setHint(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }, [exportJson]);

  const applyParsedBackup = useCallback(
    (raw: string) => {
      try {
        const data = parseBackupJson(raw);
        confirmReplaceAll(() => {
          restoreFromBackup(data);
          setHint(`Imported ${data.decks.length} decks, ${data.cards.length} cards.`);
        });
      } catch (e: unknown) {
        setHint(e instanceof Error ? e.message : String(e));
      }
    },
    [restoreFromBackup],
  );

  const doImportWebFile = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      try {
        const raw = await f.text();
        applyParsedBackup(raw);
      } catch (err: unknown) {
        setHint(err instanceof Error ? err.message : String(err));
      }
    },
    [applyParsedBackup],
  );

  const doImportNative = useCallback(async () => {
    try {
      setBusy(true);
      const res = await DocumentPicker.getDocumentAsync({
        type: 'application/json',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const uri = res.assets[0]?.uri;
      if (!uri) {
        setHint('Could not read file.');
        return;
      }
      const raw = await FileSystem.readAsStringAsync(uri, { encoding: 'utf8' });
      applyParsedBackup(raw);
    } catch (e: unknown) {
      setHint(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [applyParsedBackup]);

  return (
    <RNView style={[styles.card, scheme === 'dark' ? { borderColor: 'rgba(255,255,255,0.12)' } : { borderColor: 'rgba(0,0,0,0.08)' }]}>
      <Text style={styles.sectionTitle}>Sync between devices (local backup)</Text>
      <Text style={styles.muted}>
        Web and the mobile app use separate on-device storage. Export merges pronunciation clips and other media from web IndexedDB
        into the file so mobile imports hear everything. Transfer the JSON (AirDrop, Files, cloud folder, USB), then import on the
        other device—this replaces all local data there.
      </Text>
      <RNView style={{ height: 10 }} />
      <RNView style={styles.row}>
        <RNView style={{ flex: 1 }}>
          <PrimaryButton
            label={busy ? 'Working…' : 'Export backup'}
            onPress={() => {
              setHint('');
              if (Platform.OS === 'web') doExportWeb();
              else void doExportNative();
            }}
            disabled={!state.hydrated || busy}
          />
        </RNView>
        <RNView style={{ flex: 1 }}>
          <PrimaryButton
            label={busy ? 'Working…' : 'Import backup'}
            onPress={() => {
              setHint('');
              if (Platform.OS === 'web') webImportRef.current?.click();
              else void doImportNative();
            }}
            disabled={!state.hydrated || busy}
          />
        </RNView>
      </RNView>
      {Platform.OS === 'web' ? (
        // @ts-ignore web-only
        <input ref={webImportRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={doImportWebFile} />
      ) : null}
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </RNView>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderRadius: 16,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  muted: { opacity: 0.75 },
  hint: { marginTop: 10, fontWeight: '600', opacity: 0.9 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'stretch' },
  btn: { borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  btnText: { fontWeight: '700' },
});
