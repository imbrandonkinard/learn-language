import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  View as RNView,
} from 'react-native';

import { Text } from '@/components/Themed';
import { yearsForMonth } from '@/nupepa/shared/availableMonths';
import {
  dayEntriesForMonthAcrossYears,
  type NupepaCompilation,
} from '@/nupepa/shared/compilation';

import { NupepaIssueList } from './IssueList';
import { MONTH_NAMES, MONTH_SHORT } from './openUrl';

type Props = {
  compilation: NupepaCompilation | null;
  extensionReady: boolean;
  onCompileMonth: (month: number) => Promise<void>;
};

export function BrowseByMonth({ compilation, extensionReady, onCompileMonth }: Props) {
  const todayMonth = new Date().getMonth() + 1;
  const [month, setMonth] = useState(todayMonth);
  const [expandedDay, setExpandedDay] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const archiveYears = useMemo(() => yearsForMonth(month), [month]);
  const dayEntries = useMemo(
    () => (compilation ? dayEntriesForMonthAcrossYears(compilation, month) : []),
    [compilation, month],
  );

  const onCompile = async () => {
    setError(null);
    setLoading(true);
    try {
      await onCompileMonth(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <RNView style={styles.block}>
      <Text style={styles.hint}>
        Pick a month to see each date’s issues across all years in the saved compilation.
      </Text>

      <RNView style={styles.monthPills}>
        {MONTH_SHORT.map((label, idx) => {
          const m = idx + 1;
          const selected = m === month;
          return (
            <Pressable
              key={m}
              style={[styles.monthPill, selected && styles.monthPillSelected]}
              onPress={() => {
                setMonth(m);
                setExpandedDay(null);
              }}>
              <Text style={[styles.monthPillText, selected && styles.monthPillTextSelected]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </RNView>

      <Text style={styles.meta}>
        {MONTH_NAMES[month - 1]} · {archiveYears.length} year(s) on nupepa.org ·{' '}
        {dayEntries.length} day(s) in compilation
      </Text>

      {Platform.OS === 'web' && extensionReady ? (
        <Pressable
          style={[styles.btn, styles.btnPrimary, loading && styles.btnDisabled]}
          disabled={loading}
          onPress={() => void onCompile()}>
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.btnPrimaryText}>
              Compile missing {MONTH_NAMES[month - 1]} years
            </Text>
          )}
        </Pressable>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {dayEntries.length === 0 ? (
        <Text style={styles.muted}>
          No compiled issues for {MONTH_NAMES[month - 1]} yet. Compile years above, or scrape from
          Browse by year.
        </Text>
      ) : (
        dayEntries.map((entry) => {
          const open = expandedDay === entry.day;
          return (
            <RNView key={entry.day} style={styles.dayBlock}>
              <Pressable
                style={styles.dayHeader}
                onPress={() => setExpandedDay(open ? null : entry.day)}>
                <Text style={styles.dayHeading}>
                  {MONTH_NAMES[month - 1]} {entry.day}
                </Text>
                <Text style={styles.dayMeta}>
                  {entry.issues.length} issue(s) · {entry.yearCount} year(s) {open ? '▾' : '▸'}
                </Text>
              </Pressable>
              {open ? <NupepaIssueList issues={entry.issues} /> : null}
            </RNView>
          );
        })
      )}
    </RNView>
  );
}

const styles = StyleSheet.create({
  block: { gap: 10 },
  hint: { fontSize: 13, opacity: 0.7, lineHeight: 18 },
  meta: { fontSize: 13, opacity: 0.75 },
  muted: { fontSize: 14, opacity: 0.55, lineHeight: 20 },
  error: { fontSize: 13, color: '#b00020', lineHeight: 18 },
  monthPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  monthPill: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
  },
  monthPillSelected: { backgroundColor: '#1f4b3a', borderColor: '#1f4b3a' },
  monthPillText: { fontSize: 13, fontWeight: '600' },
  monthPillTextSelected: { color: '#fff' },
  btn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8884',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  btnPrimary: { backgroundColor: '#1f4b3a', borderColor: '#1f4b3a' },
  btnDisabled: { opacity: 0.7 },
  btnPrimaryText: { fontSize: 15, fontWeight: '600', color: '#fff' },
  dayBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#8884',
    paddingBottom: 6,
  },
  dayHeader: { paddingVertical: 10, gap: 2 },
  dayHeading: { fontSize: 16, fontWeight: '700' },
  dayMeta: { fontSize: 12, opacity: 0.65 },
});
