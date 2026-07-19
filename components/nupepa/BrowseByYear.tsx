import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View as RNView,
} from 'react-native';

import { Text } from '@/components/Themed';
import { availableYears, isMonthAvailable, monthsAvailableInYear } from '@/nupepa/shared/availableMonths';
import {
  dayEntriesForYearMonth,
  hasCompiledMonth,
  type NupepaCompilation,
} from '@/nupepa/shared/compilation';
import { monthCalendarUrl } from '@/nupepa/shared/urls.js';

import { NupepaIssueList } from './IssueList';
import { MONTH_NAMES, MONTH_SHORT, openNupepaUrl } from './openUrl';

type Props = {
  compilation: NupepaCompilation | null;
  extensionReady: boolean;
  onScrapeYearMonth: (year: number, month: number) => Promise<void>;
};

export function BrowseByYear({ compilation, extensionReady, onScrapeYearMonth }: Props) {
  const years = useMemo(() => availableYears(), []);
  const [selected, setSelected] = useState<{ year: number; month: number } | null>(null);
  const [scraping, setScraping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [yearFilter, setYearFilter] = useState('');

  const filteredYears = useMemo(() => {
    const q = yearFilter.trim();
    if (!q) return years;
    return years.filter((y) => String(y).includes(q));
  }, [yearFilter, years]);

  const dayEntries = useMemo(() => {
    if (!selected || !compilation) return [];
    return dayEntriesForYearMonth(compilation, selected.year, selected.month);
  }, [compilation, selected]);

  const compiled = selected && compilation
    ? hasCompiledMonth(compilation, selected.year, selected.month)
    : false;

  const onSelectMonth = (year: number, month: number) => {
    setError(null);
    setSelected({ year, month });
  };

  const onScrape = async () => {
    if (!selected) return;
    setError(null);
    setScraping(true);
    try {
      await onScrapeYearMonth(selected.year, selected.month);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setScraping(false);
    }
  };

  if (selected) {
    return (
      <RNView style={styles.block}>
        <Pressable onPress={() => setSelected(null)} style={styles.backBtn}>
          <Text style={styles.backText}>← All years</Text>
        </Pressable>
        <Text style={styles.heading}>
          {MONTH_NAMES[selected.month - 1]} {selected.year}
        </Text>
        <Text style={styles.hint}>
          {compiled
            ? `${dayEntries.filter((d) => d.issues.length > 0).length} day(s) with issues in compilation`
            : 'Not in compilation yet — scrape once to browse every day offline.'}
        </Text>

        <RNView style={styles.rowActions}>
          {Platform.OS === 'web' && extensionReady ? (
            <Pressable
              style={[styles.btn, styles.btnPrimary, scraping && styles.btnDisabled]}
              disabled={scraping}
              onPress={() => void onScrape()}>
              {scraping ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.btnPrimaryText}>
                  {compiled ? 'Re-scrape this month' : 'Scrape this month'}
                </Text>
              )}
            </Pressable>
          ) : null}
          <Pressable
            style={styles.btn}
            onPress={() => openNupepaUrl(monthCalendarUrl(selected.year, selected.month))}>
            <Text style={styles.btnText}>Open on nupepa.org</Text>
          </Pressable>
        </RNView>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {dayEntries.length === 0 ? (
          <Text style={styles.muted}>No compiled days for this month yet.</Text>
        ) : (
          dayEntries.map((entry) => (
            <RNView key={entry.day} style={styles.dayBlock}>
              <Text style={styles.dayHeading}>
                {MONTH_NAMES[selected.month - 1]} {entry.day}
                {entry.issues.length
                  ? ` · ${entry.issues.length} issue(s)`
                  : ' · no issues'}
              </Text>
              {entry.issues.length > 0 ? <NupepaIssueList issues={entry.issues} /> : null}
            </RNView>
          ))
        )}
      </RNView>
    );
  }

  return (
    <RNView style={styles.block}>
      <Text style={styles.hint}>
        Like nupepa.org browse-by-date: years with linked months. Tap a month to see its days from
        the compilation.
      </Text>
      <TextInput
        style={styles.yearInput}
        value={yearFilter}
        onChangeText={setYearFilter}
        placeholder="Filter years (e.g. 1862)"
        placeholderTextColor="#8888"
        keyboardType="number-pad"
      />
      <RNView style={styles.filterRow}>
        {['1834', '1860', '1900', '1950', '2000'].map((y) => (
          <Pressable key={y} style={styles.filterChip} onPress={() => setYearFilter(y)}>
            <Text style={styles.filterChipText}>{y}</Text>
          </Pressable>
        ))}
        {yearFilter ? (
          <Pressable style={styles.filterChip} onPress={() => setYearFilter('')}>
            <Text style={styles.filterChipText}>Clear</Text>
          </Pressable>
        ) : null}
      </RNView>

      {filteredYears.map((year) => {
        const available = new Set(monthsAvailableInYear(year));
        return (
          <RNView key={year} style={styles.yearRow}>
            <Text style={styles.yearLabel}>{year}</Text>
            <RNView style={styles.monthPills}>
              {MONTH_SHORT.map((label, idx) => {
                const month = idx + 1;
                const ok = available.has(month) || isMonthAvailable(year, month);
                const inComp =
                  compilation != null && hasCompiledMonth(compilation, year, month);
                if (!ok) {
                  return (
                    <RNView key={month} style={[styles.monthPill, styles.monthPillMuted]}>
                      <Text style={styles.monthPillMutedText}>{label}</Text>
                    </RNView>
                  );
                }
                return (
                  <Pressable
                    key={month}
                    style={[styles.monthPill, inComp && styles.monthPillCompiled]}
                    onPress={() => onSelectMonth(year, month)}>
                    <Text style={styles.monthPillText}>{label}</Text>
                  </Pressable>
                );
              })}
            </RNView>
          </RNView>
        );
      })}
    </RNView>
  );
}

const styles = StyleSheet.create({
  block: { gap: 10 },
  heading: { fontSize: 20, fontWeight: '700' },
  hint: { fontSize: 13, opacity: 0.7, lineHeight: 18 },
  muted: { fontSize: 14, opacity: 0.55 },
  error: { fontSize: 13, color: '#b00020', lineHeight: 18 },
  backBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
  backText: { fontSize: 14, fontWeight: '600', color: '#1f4b3a' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  yearInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  filterChip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
  },
  filterChipText: { fontSize: 12, fontWeight: '600' },
  yearRow: { gap: 6, marginTop: 8 },
  yearLabel: { fontSize: 18, fontWeight: '700' },
  monthPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  monthPill: {
    paddingVertical: 6,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#1f4b3a66',
    backgroundColor: '#1f4b3a12',
  },
  monthPillCompiled: { backgroundColor: '#1f4b3a28', borderColor: '#1f4b3a' },
  monthPillMuted: { backgroundColor: 'transparent', borderColor: '#8883' },
  monthPillText: { fontSize: 12, fontWeight: '600', color: '#1f4b3a' },
  monthPillMutedText: { fontSize: 12, opacity: 0.4 },
  rowActions: { gap: 8 },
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
  dayBlock: { marginTop: 8, gap: 2 },
  dayHeading: { fontSize: 15, fontWeight: '700' },
});
