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
  compiledYearCount,
  issuesForMonthDay,
  type NupepaCompilation,
} from '@/nupepa/shared/compilation';
import type { NupepaThisDayResult } from '@/nupepa/shared/types';

import { NupepaIssueList } from './IssueList';
import { MONTH_NAMES, MONTH_SHORT } from './openUrl';

type Props = {
  compilation: NupepaCompilation | null;
  extensionReady: boolean;
  onFetchDay: (
    month: number,
    day: number,
    opts?: { yearFrom?: number; yearTo?: number; forceRescrape?: boolean },
  ) => Promise<NupepaThisDayResult>;
};

function daysInMonth(month: number): number {
  // Non-leap Feb is fine for browsing; leap-day issues still show if compiled.
  return [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 31;
}

export function BrowseByDay({ compilation, extensionReady, onFetchDay }: Props) {
  const now = useMemo(() => new Date(), []);
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [day, setDay] = useState(now.getDate());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NupepaThisDayResult | null>(null);

  const maxDay = daysInMonth(month);
  const safeDay = Math.min(day, maxDay);

  const issues = useMemo(() => {
    if (result && result.month === month && result.day === safeDay) return result.issues;
    if (!compilation) return [];
    return issuesForMonthDay(compilation, month, safeDay);
  }, [compilation, month, result, safeDay]);

  const yearsCompiled = useMemo(() => {
    if (!compilation) return 0;
    return compiledYearCount(compilation, month, safeDay);
  }, [compilation, month, safeDay]);

  const archiveYears = useMemo(() => yearsForMonth(month), [month]);

  const onFetch = async (opts?: { yearFrom?: number; yearTo?: number; forceRescrape?: boolean }) => {
    setError(null);
    setLoading(true);
    try {
      const next = await onFetchDay(month, safeDay, opts);
      setResult(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <RNView style={styles.block}>
      <Text style={styles.hint}>
        Search a specific month and day across all years (e.g. July 17 → every July 17 in the
        archive).
      </Text>

      <Text style={styles.label}>Month</Text>
      <RNView style={styles.pills}>
        {MONTH_SHORT.map((label, idx) => {
          const m = idx + 1;
          const selected = m === month;
          return (
            <Pressable
              key={m}
              style={[styles.pill, selected && styles.pillSelected]}
              onPress={() => {
                setMonth(m);
                setResult(null);
              }}>
              <Text style={[styles.pillText, selected && styles.pillTextSelected]}>{label}</Text>
            </Pressable>
          );
        })}
      </RNView>

      <Text style={styles.label}>Day</Text>
      <RNView style={styles.pills}>
        {Array.from({ length: maxDay }, (_, i) => i + 1).map((d) => {
          const selected = d === safeDay;
          return (
            <Pressable
              key={d}
              style={[styles.dayPill, selected && styles.pillSelected]}
              onPress={() => {
                setDay(d);
                setResult(null);
              }}>
              <Text style={[styles.pillText, selected && styles.pillTextSelected]}>{d}</Text>
            </Pressable>
          );
        })}
      </RNView>

      <Text style={styles.meta}>
        {MONTH_NAMES[month - 1]} {safeDay} · {archiveYears.length} year(s) on archive ·{' '}
        {yearsCompiled} year(s) compiled · {issues.length} issue(s)
      </Text>

      {Platform.OS === 'web' && extensionReady ? (
        <RNView style={styles.actions}>
          <Pressable
            style={[styles.btn, styles.btnPrimary, loading && styles.btnDisabled]}
            disabled={loading}
            onPress={() => void onFetch({ yearFrom: 1860, yearTo: 1870 })}>
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.btnPrimaryText}>Quick fetch (1860–1870)</Text>
            )}
          </Pressable>
          <Pressable
            style={[styles.btn, loading && styles.btnDisabled]}
            disabled={loading}
            onPress={() => void onFetch()}>
            <Text style={styles.btnText}>Fetch missing years</Text>
          </Pressable>
        </RNView>
      ) : (
        <Text style={styles.hint}>
          On web with the Nupepa extension, you can fetch missing years for this date.
        </Text>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {result && result.month === month && result.day === safeDay ? (
        <Text style={styles.meta}>
          {result.yearsFromCache} from cache · {result.yearsNewlyScraped} newly scraped
          {result.errors.length ? ` · ${result.errors.length} error(s)` : ''}
        </Text>
      ) : null}

      <Text style={styles.sectionTitle}>Issues</Text>
      <NupepaIssueList
        issues={issues}
        emptyLabel={`No issues for ${MONTH_NAMES[month - 1]} ${safeDay} in the compilation yet.`}
      />
    </RNView>
  );
}

const styles = StyleSheet.create({
  block: { gap: 10 },
  hint: { fontSize: 13, opacity: 0.7, lineHeight: 18 },
  label: { fontSize: 14, fontWeight: '700', marginTop: 4 },
  meta: { fontSize: 13, opacity: 0.75 },
  error: { fontSize: 13, color: '#b00020', lineHeight: 18 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginTop: 8 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
  },
  dayPill: {
    minWidth: 36,
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
  },
  pillSelected: { backgroundColor: '#1f4b3a', borderColor: '#1f4b3a' },
  pillText: { fontSize: 13, fontWeight: '600' },
  pillTextSelected: { color: '#fff' },
  actions: { gap: 8 },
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
  btnText: { fontSize: 15, fontWeight: '600' },
  btnPrimaryText: { fontSize: 15, fontWeight: '600', color: '#fff' },
});
