import FontAwesome from '@expo/vector-icons/FontAwesome';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  View as RNView,
} from 'react-native';

import { CompactAudioPlayer } from '@/components/CompactMedia';
import { Text } from '@/components/Themed';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { makeId } from '@/src/domain/id';
import { formatDayKeyLabel, localDayKey, takeDayKey } from '@/src/domain/pronunciationDay';
import type { Card, CardPronunciationTake } from '@/src/domain/types';

function mimeFromRecordingUri(uri: string): string {
  const u = uri.toLowerCase();
  if (u.endsWith('.wav')) return 'audio/wav';
  if (u.endsWith('.3gp') || u.endsWith('.3gpp')) return 'audio/3gpp';
  return 'audio/mp4';
}

/** One active take per calendar day (latest wins). */
function dedupeActiveByDay(takes: CardPronunciationTake[]): CardPronunciationTake[] {
  const byDay = new Map<string, CardPronunciationTake>();
  for (const t of takes) {
    const k = takeDayKey(t);
    const prev = byDay.get(k);
    if (!prev || t.recordedAt > prev.recordedAt) byDay.set(k, t);
  }
  return [...byDay.values()].sort((a, b) => takeDayKey(b).localeCompare(takeDayKey(a)));
}

export function PronunciationRecorder({
  card,
  updateCard,
  variant = 'default',
}: {
  card: Card;
  updateCard: (next: Card) => void;
  /** Review queue: messaging ties speak practice to SRS without changing schedules. */
  variant?: 'default' | 'review';
}) {
  const scheme = useColorScheme() ?? 'light';
  const tint = Colors[scheme].tint;
  const recordingRef = useRef<Audio.Recording | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const todayKey = localDayKey(Date.now());
  const rawTakes = card.pronunciationTakes ?? [];

  const activeTakes = useMemo(
    () => dedupeActiveByDay(rawTakes.filter((t) => !t.deletedAt)),
    [rawTakes],
  );

  const removedTakes = useMemo(
    () =>
      [...rawTakes.filter((t) => t.deletedAt)].sort(
        (a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0),
      ),
    [rawTakes],
  );

  const todayActive = activeTakes.find((t) => takeDayKey(t) === todayKey);

  useEffect(() => {
    return () => {
      const r = recordingRef.current;
      recordingRef.current = null;
      void (async () => {
        try {
          if (r) await r.stopAndUnloadAsync();
        } catch {
          /* noop */
        }
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => {});
      })();
    };
  }, []);

  const softDeleteTake = (id: string) => {
    const run = () =>
      updateCard({
        ...card,
        pronunciationTakes: (card.pronunciationTakes ?? []).map((t) =>
          t.id === id ? { ...t, deletedAt: Date.now() } : t,
        ),
        updatedAt: Date.now(),
      });
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm('Remove this recording from the timeline? You can undo.'))
        run();
      return;
    }
    Alert.alert('Remove recording?', 'You can undo this from “Recently removed” below.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: run },
    ]);
  };

  const undoRemoveTake = (id: string) => {
    updateCard({
      ...card,
      pronunciationTakes: (card.pronunciationTakes ?? []).map((t) =>
        t.id === id ? { ...t, deletedAt: undefined } : t,
      ),
      updatedAt: Date.now(),
    });
  };

  const stopAndSave = async () => {
    const rec = recordingRef.current;
    if (!rec || busy) return;
    setBusy(true);
    setError(null);
    try {
      await rec.stopAndUnloadAsync();
      recordingRef.current = null;
      const uri = rec.getURI();
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
      });

      if (!uri) throw new Error('Recording produced no file.');

      const b64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});

      const mime = mimeFromRecordingUri(uri);
      const dataUrl = `data:${mime};base64,${b64}`;
      const slotDay = localDayKey(Date.now());
      const take: CardPronunciationTake = {
        id: makeId('pron'),
        recordedAt: Date.now(),
        dayKey: slotDay,
        mime,
        dataUrl,
      };

      const prev = card.pronunciationTakes ?? [];
      const others = prev.filter((t) => takeDayKey(t) !== slotDay);

      updateCard({
        ...card,
        pronunciationTakes: [...others, take],
        updatedAt: Date.now(),
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRecording(false);
      setBusy(false);
    }
  };

  const startRecording = async () => {
    if (recording || busy || Platform.OS === 'web') return;
    setError(null);
    setBusy(true);
    try {
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        setError('Microphone permission is required to record.');
        setBusy(false);
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
      });

      const rec = new Audio.Recording();
      await rec.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await rec.startAsync();
      recordingRef.current = rec;
      setRecording(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
      recordingRef.current = null;
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const cancelRecording = async () => {
    const rec = recordingRef.current;
    if (!rec) return;
    setBusy(true);
    try {
      await rec.stopAndUnloadAsync();
      const uri = rec.getURI();
      if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    } catch {
      /* noop */
    } finally {
      recordingRef.current = null;
      setRecording(false);
      setBusy(false);
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => {});
    }
  };

  const recordHint = todayActive
    ? 'Re-record replaces today’s clip only. Older days stay locked.'
    : 'Save today’s pronunciation (you can re-record until midnight).';

  return (
    <RNView style={styles.wrap}>
      <Text style={styles.title}>Your pronunciation</Text>
      {variant === 'review' ? (
        <RNView style={styles.reviewBanner}>
          <Text style={styles.reviewBannerTitle}>Regular speaking practice</Text>
          <Text style={styles.reviewBannerBody}>
            Saving a clip does not change when this card is due again. Use reviews as a cue to speak—not as a daily SRS
            requirement.
          </Text>
        </RNView>
      ) : null}
      <Text style={styles.sub}>
        One clip per calendar day on this device. After that day ends, the clip is playback-only—you can remove it and
        undo. Everything syncs with cloud backup like other card media.
      </Text>

      {error ? (
        <RNView style={styles.errBox}>
          <Text style={styles.errText}>{error}</Text>
        </RNView>
      ) : null}

      {Platform.OS === 'web' ? (
        <Text style={styles.webHint}>
          Recording uses the microphone on the mobile app. Saved clips below still play here.
        </Text>
      ) : (
        <RNView style={styles.recordRow}>
          {!recording ? (
            <>
              <Text style={styles.recordHint}>{recordHint}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  todayActive ? 'Re-record pronunciation for today' : 'Record pronunciation for today'
                }
                disabled={busy}
                onPress={() => void startRecording()}
                style={({ pressed }) => [
                  styles.recordBtn,
                  { backgroundColor: tint, opacity: busy ? 0.5 : pressed ? 0.88 : 1 },
                ]}>
                {busy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <FontAwesome name="microphone" size={18} color="#fff" style={{ marginRight: 8 }} />
                    <Text style={styles.recordBtnText}>{todayActive ? 'Re-record today' : 'Record today'}</Text>
                  </>
                )}
              </Pressable>
            </>
          ) : (
            <>
              <RNView style={styles.recDotRow}>
                <RNView style={styles.recDot} />
                <Text style={styles.recLabel}>Recording…</Text>
              </RNView>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Stop and save recording"
                disabled={busy}
                onPress={() => void stopAndSave()}
                style={({ pressed }) => [
                  styles.stopBtn,
                  { opacity: busy ? 0.5 : pressed ? 0.88 : 1 },
                ]}>
                <FontAwesome name="stop-circle" size={18} color="#fff" style={{ marginRight: 8 }} />
                <Text style={styles.recordBtnText}>Stop & save</Text>
              </Pressable>
              <Pressable onPress={() => void cancelRecording()} disabled={busy} style={styles.cancelTxt}>
                <Text style={{ color: tint, fontWeight: '700' }}>Cancel</Text>
              </Pressable>
            </>
          )}
        </RNView>
      )}

      {activeTakes.length === 0 ? (
        <Text style={styles.empty}>No saved clips yet.</Text>
      ) : (
        activeTakes.map((t) => {
          const dk = takeDayKey(t);
          const isToday = dk === todayKey;
          const label = formatDayKeyLabel(dk);
          return (
            <RNView key={t.id} style={styles.takeRow}>
              <RNView style={{ flex: 1, gap: 8 }}>
                <RNView style={styles.takeMetaRow}>
                  <Text style={styles.takeDate}>{label}</Text>
                  {isToday ? (
                    <Text style={styles.badgeToday}>Today · editable until midnight</Text>
                  ) : (
                    <Text style={styles.badgeLocked}>Locked</Text>
                  )}
                </RNView>
                <CompactAudioPlayer src={t.dataUrl} testID={`pron-${t.id}`} />
              </RNView>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove recording from timeline"
                hitSlop={12}
                onPress={() => softDeleteTake(t.id)}
                style={({ pressed }) => [{ opacity: pressed ? 0.55 : 1, padding: 8 }]}>
                <FontAwesome name="trash" size={18} color="#d64545" />
              </Pressable>
            </RNView>
          );
        })
      )}

      {removedTakes.length > 0 ? (
        <RNView style={styles.removedSection}>
          <Text style={styles.removedTitle}>Recently removed</Text>
          {removedTakes.map((t) => (
            <RNView key={t.id} style={styles.removedRow}>
              <Text style={styles.removedLabel}>{formatDayKeyLabel(takeDayKey(t))}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Undo remove recording"
                hitSlop={12}
                onPress={() => undoRemoveTake(t.id)}
                style={({ pressed }) => [styles.undoBtn, { opacity: pressed ? 0.65 : 1 }]}>
                <FontAwesome name="undo" size={16} color={tint} style={{ marginRight: 6 }} />
                <Text style={[styles.undoBtnText, { color: tint }]}>Undo</Text>
              </Pressable>
            </RNView>
          ))}
        </RNView>
      ) : null}
    </RNView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(127,127,127,0.35)',
    gap: 10,
  },
  title: { fontSize: 15, fontWeight: '800' },
  reviewBanner: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(46,158,68,0.10)',
    gap: 6,
  },
  reviewBannerTitle: { fontSize: 13, fontWeight: '800', opacity: 0.9 },
  reviewBannerBody: { fontSize: 12, lineHeight: 17, opacity: 0.78 },
  sub: { opacity: 0.72, fontSize: 13, lineHeight: 18 },
  recordHint: { opacity: 0.68, fontSize: 12, lineHeight: 17 },
  webHint: { opacity: 0.7, fontSize: 13, fontStyle: 'italic' },
  recordRow: { gap: 10 },
  recordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  stopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: '#2f9e44',
  },
  recordBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  recDotRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  recDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#d64545',
  },
  recLabel: { fontWeight: '800', color: '#d64545' },
  cancelTxt: { alignSelf: 'flex-start', paddingVertical: 4 },
  takeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(127,127,127,0.06)',
  },
  takeMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  takeDate: { fontSize: 13, fontWeight: '800', opacity: 0.85 },
  badgeToday: {
    fontSize: 11,
    fontWeight: '700',
    opacity: 0.65,
    backgroundColor: 'rgba(46,158,68,0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  badgeLocked: {
    fontSize: 11,
    fontWeight: '700',
    opacity: 0.55,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  removedSection: {
    marginTop: 6,
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(127,127,127,0.25)',
  },
  removedTitle: { fontSize: 12, fontWeight: '800', opacity: 0.55 },
  removedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(127,127,127,0.05)',
  },
  removedLabel: { fontSize: 13, fontWeight: '600', opacity: 0.65, flex: 1 },
  undoBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 10 },
  undoBtnText: { fontWeight: '800', fontSize: 14 },
  empty: { opacity: 0.55, fontSize: 13 },
  errBox: {
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(214,69,69,0.12)',
  },
  errText: { color: '#d64545', fontWeight: '700', fontSize: 13 },
});
