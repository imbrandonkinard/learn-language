import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View as RNView,
} from 'react-native';

import { BrowseByDay } from '@/components/nupepa/BrowseByDay';
import { BrowseByMonth } from '@/components/nupepa/BrowseByMonth';
import { BrowseByYear } from '@/components/nupepa/BrowseByYear';
import { NupepaIssueList } from '@/components/nupepa/IssueList';
import { MONTH_NAMES, openNupepaUrl } from '@/components/nupepa/openUrl';
import { Text, View } from '@/components/Themed';
import {
  CACHED_AVAILABLE_MONTHS,
  availableMonthsForMonth,
} from '@/nupepa/shared/availableMonths';
import {
  pingNupepaExtension,
  requestNupepaCompilation,
  requestNupepaFetchAll,
  requestNupepaProgress,
  requestNupepaThisDay,
  requestNupepaYearMonth,
  subscribeNupepaLiveUpdates,
} from '@/nupepa/shared/bridge';
import {
  compiledIssueCount,
  compiledMonthCount,
  compiledYearCount,
  issuesForMonthDay,
  type NupepaCompilation,
} from '@/nupepa/shared/compilation';
import {
  loadNupepaCompilation,
  mergeAndSaveNupepaCompilation,
  mergeNupepaCompilationInMemory,
  saveNupepaCompilation,
  clearLegacyAsyncCompilation,
} from '@/nupepa/shared/compilationStore';
import { topCalendarUrl } from '@/nupepa/shared/urls.js';
import type {
  NupepaFetchAllResult,
  NupepaFetchProgress,
  NupepaIssue,
  NupepaThisDayResult,
} from '@/nupepa/shared/types';

/** Known example so July 17 always has at least one link before a full scrape. */
const SEED_ISSUES: NupepaIssue[] = [
  {
    title: 'Ka Hoku o ka Pakipika',
    documentId: 'KHP18620717-01',
    href: '/?a=d&d=KHP18620717-01&e=-------en-20--1--txt-txIN%7CtxNU%7CtxTR%7CtxTI---------',
    url: 'https://www.nupepa.org/?a=d&d=KHP18620717-01&e=-------en-20--1--txt-txIN%7CtxNU%7CtxTR%7CtxTI---------',
    year: 1862,
    month: 7,
    day: 17,
  },
];

type BrowseMode = 'today' | 'year' | 'month' | 'day';

const MODES: { id: BrowseMode; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'year', label: 'By year' },
  { id: 'month', label: 'By month' },
  { id: 'day', label: 'By day' },
];

export default function NupepaScreen() {
  const today = useMemo(() => new Date(), []);
  const month = today.getMonth() + 1;
  const day = today.getDate();
  const monthLabel = MONTH_NAMES[month - 1];

  const yearsWithMonth = useMemo(() => availableMonthsForMonth(month), [month]);

  const [mode, setMode] = useState<BrowseMode>('today');
  const [extensionReady, setExtensionReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetchAllLoading, setFetchAllLoading] = useState(false);
  const [hydrating, setHydrating] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NupepaThisDayResult | null>(null);
  const [fetchAllResult, setFetchAllResult] = useState<NupepaFetchAllResult | null>(null);
  const [fetchProgress, setFetchProgress] = useState<NupepaFetchProgress | null>(null);
  const [compilation, setCompilation] = useState<NupepaCompilation | null>(null);

  const archiveMonthTotal = CACHED_AVAILABLE_MONTHS.length;
  const monthsCompiled = compilation ? compiledMonthCount(compilation) : 0;
  const issuesCompiled = compilation ? compiledIssueCount(compilation) : 0;
  const monthsRemaining = Math.max(0, archiveMonthTotal - monthsCompiled);

  const seedForToday = useMemo(
    () => SEED_ISSUES.filter((i) => i.month === month && i.day === day),
    [month, day],
  );

  const compiledIssues = useMemo(() => {
    if (!compilation) return [];
    return issuesForMonthDay(compilation, month, day);
  }, [compilation, month, day]);

  const compiledYears = useMemo(() => {
    if (!compilation) return 0;
    return compiledYearCount(compilation, month, day);
  }, [compilation, month, day]);

  const displayedIssues = compiledIssues.length
    ? compiledIssues
    : result?.issues?.length
      ? result.issues
      : seedForToday;

  const applyCompilation = useCallback(async (incoming: NupepaCompilation) => {
    // Keep UI snappy during live scrape: merge in memory, debounce disk write.
    let merged = incoming;
    setCompilation((prev) => {
      merged = mergeNupepaCompilationInMemory(prev, incoming);
      return merged;
    });
    setResult(null);
    return merged;
  }, []);

  // Debounced persist of the in-memory compilation (avoids quota thrash + main-thread stalls).
  useEffect(() => {
    if (!compilation || hydrating) return;
    const handle = setTimeout(() => {
      void saveNupepaCompilation(compilation).catch((err) => {
        console.warn('[nupepa] persist compilation failed', err);
      });
    }, 1500);
    return () => clearTimeout(handle);
  }, [compilation, hydrating]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await clearLegacyAsyncCompilation();
      const stored = await loadNupepaCompilation();
      if (!cancelled) {
        setCompilation(stored);
        setHydrating(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;

    void pingNupepaExtension().then(setExtensionReady);

    const unsub = subscribeNupepaLiveUpdates({
      onAvailable: () => setExtensionReady(true),
      onProgress: (progress, incomingCompilation) => {
        setFetchProgress(progress);
        const active = progress.done !== true;
        setFetchAllLoading(active);
        if (incomingCompilation) {
          void applyCompilation(incomingCompilation);
        } else if (active) {
          // Fallback if an older extension build omits compilation in progress.
          void requestNupepaCompilation()
            .then((merged) => {
              setCompilation(merged);
              setResult(null);
            })
            .catch(() => {});
        }
      },
    });

    // Attach to an already-running scrape (e.g. started from the popup).
    void (async () => {
      try {
        const ready = await pingNupepaExtension();
        if (!ready) return;
        setExtensionReady(true);
        const { progress, fetchAllRunning } = await requestNupepaProgress();
        if (progress && (fetchAllRunning || progress.done !== true)) {
          setFetchProgress(progress);
          setFetchAllLoading(true);
        }
        const merged = await requestNupepaCompilation();
        setCompilation(merged);
      } catch {
        /* extension may not expose progress yet */
      }
    })();

    // Poll while a scrape may be running so the UI stays current even if a
    // progress message was missed (tab backgrounded, bridge late, etc.).
    const pollId = window.setInterval(() => {
      void (async () => {
        try {
          const { progress, fetchAllRunning } = await requestNupepaProgress();
          const active = fetchAllRunning || (progress != null && progress.done !== true);
          if (progress) setFetchProgress(progress);
          setFetchAllLoading(active);
          if (!active) return;
          const merged = await requestNupepaCompilation();
          setCompilation(merged);
          setResult(null);
        } catch {
          /* ignore transient bridge errors */
        }
      })();
    }, 4000);

    return () => {
      unsub();
      window.clearInterval(pollId);
    };
  }, [applyCompilation]);

  const onFetchToday = useCallback(
    async (opts?: { yearFrom?: number; yearTo?: number; forceRescrape?: boolean }) => {
      setError(null);
      if (Platform.OS !== 'web') {
        setError(
          'Full multi-year scrape needs the Nupepa Chrome extension. Use browse modes for compiled issues, or open the app on web with the extension.',
        );
        return;
      }
      if (!extensionReady) {
        setError(
          'Load the unpacked extension from nupepa/extension, then refresh this page. Open nupepa.org once so Cloudflare clears.',
        );
        return;
      }
      setLoading(true);
      try {
        const next = await requestNupepaThisDay(month, day, opts);
        setResult(next);
        if (next.compilation) await applyCompilation(next.compilation);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [applyCompilation, day, extensionReady, month],
  );

  const onFetchDay = useCallback(
    async (
      m: number,
      d: number,
      opts?: { yearFrom?: number; yearTo?: number; forceRescrape?: boolean },
    ) => {
      if (Platform.OS !== 'web') {
        throw new Error('Fetching requires the web app with the Nupepa extension.');
      }
      if (!extensionReady) {
        throw new Error('Nupepa extension not detected. Load nupepa/extension and refresh.');
      }
      const next = await requestNupepaThisDay(m, d, opts);
      if (next.compilation) await applyCompilation(next.compilation);
      return next;
    },
    [applyCompilation, extensionReady],
  );

  const onScrapeYearMonth = useCallback(
    async (year: number, monthNum: number) => {
      if (Platform.OS !== 'web') {
        throw new Error('Scraping requires the web app with the Nupepa extension.');
      }
      if (!extensionReady) {
        throw new Error('Nupepa extension not detected.');
      }
      const next = await requestNupepaYearMonth(year, monthNum);
      if (next.compilation) await applyCompilation(next.compilation);
    },
    [applyCompilation, extensionReady],
  );

  const onCompileMonth = useCallback(
    async (monthNum: number) => {
      // Scraping day 1 of the month compiles every day for each missing year-month.
      await onFetchDay(monthNum, 1);
    },
    [onFetchDay],
  );

  const busy = loading || fetchAllLoading;

  const onFetchAll = useCallback(async () => {
    setError(null);
    setFetchAllResult(null);
    if (Platform.OS !== 'web') {
      setError('Fetch all needs the web app with the Nupepa Chrome extension.');
      return;
    }
    if (!extensionReady) {
      setError(
        'Load the unpacked extension from nupepa/extension, then refresh this page. Open nupepa.org once so Cloudflare clears.',
      );
      return;
    }
    setFetchAllLoading(true);
    setFetchProgress({
      phase: 'all',
      completed: 0,
      total: monthsRemaining,
      done: false,
    });
    try {
      const next = await requestNupepaFetchAll({
        onProgress: (progress, incomingCompilation) => {
          setFetchProgress(progress);
          if (incomingCompilation) void applyCompilation(incomingCompilation);
        },
      });
      setFetchAllResult(next);
      if (next.compilation) await applyCompilation(next.compilation);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setFetchAllLoading(false);
    }
  }, [applyCompilation, extensionReady, monthsRemaining]);

  return (
    <View style={styles.outer}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Nupepa</Text>
        <Text style={styles.subtitle}>Hawaiian-language newspapers from nupepa.org</Text>

        <RNView style={styles.metaRow}>
          <Text style={styles.meta}>
            Compilation: {hydrating ? '…' : `${monthsCompiled}/${archiveMonthTotal} months`}
            {!hydrating ? ` · ${issuesCompiled} issue(s)` : ''}
            {compilation?.updatedAt
              ? ` · updated ${new Date(compilation.updatedAt).toLocaleString()}`
              : ''}
          </Text>
          {Platform.OS === 'web' ? (
            <Text style={styles.meta}>
              Extension: {extensionReady ? 'connected' : 'not detected'}
            </Text>
          ) : null}
        </RNView>

        <RNView style={styles.actions}>
          <Pressable
            style={[styles.btn, styles.btnPrimary, busy && styles.btnDisabled]}
            disabled={busy}
            onPress={() => void onFetchAll()}>
            {fetchAllLoading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.btnPrimaryText}>
                {monthsRemaining === 0 ? 'Fetch all (up to date)' : `Fetch all (${monthsRemaining} missing)`}
              </Text>
            )}
          </Pressable>
          <Text style={styles.hint}>
            Scrapes every year/month once into the compilation, then skips them forever. ~{archiveMonthTotal}{' '}
            calendars on archive — leave Chrome open; re-runs only fill gaps.
          </Text>
          {fetchAllLoading && fetchProgress ? (
            <Text style={styles.meta}>
              Progress: {fetchProgress.completed}/{fetchProgress.total}
              {fetchProgress.currentYear != null && fetchProgress.currentMonth != null
                ? ` · ${fetchProgress.currentYear}-${String(fetchProgress.currentMonth).padStart(2, '0')}`
                : ''}
              {fetchProgress.monthsFromCache != null
                ? ` · ${fetchProgress.monthsFromCache} cached`
                : ''}
              {fetchProgress.monthsNewlyScraped != null
                ? ` · ${fetchProgress.monthsNewlyScraped} new`
                : ''}
              {fetchProgress.issueCount != null ? ` · ${fetchProgress.issueCount} issues` : ''}
            </Text>
          ) : null}
          {fetchAllResult ? (
            <Text style={styles.meta}>
              Fetch all done: {fetchAllResult.monthsFromCache} cached ·{' '}
              {fetchAllResult.monthsNewlyScraped} newly scraped · {fetchAllResult.issueCount}{' '}
              issue(s)
              {fetchAllResult.errors.length ? ` · ${fetchAllResult.errors.length} error(s)` : ''}
            </Text>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </RNView>

        <RNView style={styles.modeRow}>
          {MODES.map((m) => {
            const selected = mode === m.id;
            return (
              <Pressable
                key={m.id}
                style={[styles.modeChip, selected && styles.modeChipSelected]}
                onPress={() => setMode(m.id)}>
                <Text style={[styles.modeChipText, selected && styles.modeChipTextSelected]}>
                  {m.label}
                </Text>
              </Pressable>
            );
          })}
        </RNView>

        {mode === 'today' ? (
          <>
            <Text style={styles.sectionTitle}>
              Today — {monthLabel} {day}
            </Text>
            <Text style={styles.hint}>
              {yearsWithMonth.length} year(s) have a {monthLabel} calendar · {compiledYears}{' '}
              compiled for this day
            </Text>

            <RNView style={styles.actions}>
              <Pressable
                style={[styles.btn, styles.btnPrimary, busy && styles.btnDisabled]}
                disabled={busy}
                onPress={() => void onFetchToday({ yearFrom: 1860, yearTo: 1870 })}>
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.btnPrimaryText}>Quick fetch (1860–1870)</Text>
                )}
              </Pressable>
              <Pressable
                style={[styles.btn, busy && styles.btnDisabled]}
                disabled={busy}
                onPress={() => void onFetchToday()}>
                <Text style={styles.btnText}>Fetch missing years for today</Text>
              </Pressable>
              <Pressable style={styles.btn} onPress={() => openNupepaUrl(topCalendarUrl())}>
                <Text style={styles.btnText}>Open browse-by-date (nupepa.org)</Text>
              </Pressable>
            </RNView>

            {loading ? (
              <Text style={styles.hint}>
                Only unscraped year/months open in tabs. Already compiled dates are reused.
              </Text>
            ) : null}
            {result ? (
              <Text style={styles.meta}>
                {result.yearsFromCache} from cache · {result.yearsNewlyScraped} newly scraped ·{' '}
                {result.issues.length} issue(s)
              </Text>
            ) : null}

            <NupepaIssueList issues={displayedIssues} emptyLabel="No issues for today yet." />
          </>
        ) : null}

        {mode === 'year' ? (
          <BrowseByYear
            compilation={compilation}
            extensionReady={extensionReady}
            onScrapeYearMonth={onScrapeYearMonth}
          />
        ) : null}

        {mode === 'month' ? (
          <BrowseByMonth
            compilation={compilation}
            extensionReady={extensionReady}
            onCompileMonth={onCompileMonth}
          />
        ) : null}

        {mode === 'day' ? (
          <BrowseByDay
            compilation={compilation}
            extensionReady={extensionReady}
            onFetchDay={onFetchDay}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 48, gap: 10 },
  title: { fontSize: 28, fontWeight: '700' },
  subtitle: { fontSize: 15, opacity: 0.8, marginBottom: 4 },
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  modeChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8885',
  },
  modeChipSelected: { backgroundColor: '#1f4b3a', borderColor: '#1f4b3a' },
  modeChipText: { fontSize: 14, fontWeight: '600' },
  modeChipTextSelected: { color: '#fff' },
  metaRow: { gap: 4 },
  meta: { fontSize: 13, opacity: 0.75 },
  hint: { fontSize: 13, opacity: 0.7, lineHeight: 18 },
  error: { fontSize: 13, color: '#b00020', lineHeight: 18 },
  actions: { gap: 8, marginVertical: 6 },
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
  sectionTitle: { fontSize: 18, fontWeight: '700', marginTop: 4 },
});
