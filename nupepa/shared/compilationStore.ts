/**
 * Persist the Nupepa compilation.
 *
 * Web AsyncStorage (localStorage) is ~5MB — a full archive exceeds that.
 * On web we store the full JSON in IndexedDB and only keep a tiny meta stub
 * in AsyncStorage. Native keeps using AsyncStorage.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import {
  compiledIssueCount,
  compiledMonthCount,
  emptyCompilation,
  mergeCompilations,
  normalizeCompilation,
  type NupepaCompilation,
} from './compilation.js';

const STORAGE_KEY = 'nupepa:v1:compilation';
const META_KEY = 'nupepa:v1:compilation-meta';
const IDB_NAME = 'learn-languages-nupepa';
const IDB_STORE = 'compilations';
const IDB_VERSION = 1;
const IDB_COMPILATION_KEY = 'v1';

type CompilationMeta = {
  updatedAt: number;
  monthsCompiled: number;
  issueCount: number;
  backend: 'idb' | 'async';
};

function canUseIdb(): boolean {
  return Platform.OS === 'web' && typeof indexedDB !== 'undefined';
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onerror = () => reject(req.error ?? new Error('nupepa IndexedDB open failed'));
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
  });
}

async function idbGet(): Promise<NupepaCompilation | null> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    tx.onerror = () => reject(tx.error ?? new Error('nupepa IndexedDB read failed'));
    const req = tx.objectStore(IDB_STORE).get(IDB_COMPILATION_KEY);
    req.onsuccess = () => {
      const value = req.result;
      if (!value) {
        resolve(null);
        return;
      }
      if (typeof value === 'string') {
        try {
          resolve(normalizeCompilation(JSON.parse(value)));
        } catch {
          resolve(null);
        }
        return;
      }
      resolve(normalizeCompilation(value));
    };
    req.onerror = () => reject(req.error ?? new Error('nupepa IndexedDB get failed'));
  });
}

async function idbPut(compilation: NupepaCompilation): Promise<void> {
  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('nupepa IndexedDB write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('nupepa IndexedDB tx aborted'));
    // Store as object (structured clone) — avoids a second giant JSON string copy when possible.
    tx.objectStore(IDB_STORE).put(compilation, IDB_COMPILATION_KEY);
  });
}

async function writeMeta(compilation: NupepaCompilation, backend: 'idb' | 'async'): Promise<void> {
  const meta: CompilationMeta = {
    updatedAt: compilation.updatedAt || Date.now(),
    monthsCompiled: compiledMonthCount(compilation),
    issueCount: compiledIssueCount(compilation),
    backend,
  };
  try {
    await AsyncStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    /* meta is optional */
  }
}

/** Remove the oversized legacy localStorage blob if present. */
export async function clearLegacyAsyncCompilation(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export async function loadNupepaCompilation(): Promise<NupepaCompilation> {
  try {
    if (canUseIdb()) {
      const fromIdb = await idbGet();
      if (fromIdb && (Object.keys(fromIdb.days).length || Object.keys(fromIdb.months).length)) {
        return fromIdb;
      }
      // One-time migrate from legacy AsyncStorage if it still fits / partially exists.
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const migrated = normalizeCompilation(JSON.parse(raw));
          await idbPut(migrated);
          await writeMeta(migrated, 'idb');
          await clearLegacyAsyncCompilation();
          return migrated;
        }
      } catch {
        await clearLegacyAsyncCompilation();
      }
      return emptyCompilation();
    }

    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyCompilation();
    return normalizeCompilation(JSON.parse(raw));
  } catch {
    return emptyCompilation();
  }
}

export async function saveNupepaCompilation(compilation: NupepaCompilation): Promise<void> {
  const normalized = normalizeCompilation(compilation);

  if (canUseIdb()) {
    await idbPut(normalized);
    await writeMeta(normalized, 'idb');
    // Ensure the quota-busting legacy key is gone.
    await clearLegacyAsyncCompilation();
    return;
  }

  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    await writeMeta(normalized, 'async');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/quota/i.test(message) || (err as { name?: string })?.name === 'QuotaExceededError') {
      // Don't crash the UI — compilation remains in memory / extension storage.
      console.warn('[nupepa] compilation too large for AsyncStorage; skipping local persist', message);
      return;
    }
    throw err;
  }
}

export async function mergeAndSaveNupepaCompilation(
  incoming: NupepaCompilation,
): Promise<NupepaCompilation> {
  const existing = await loadNupepaCompilation();
  const merged = mergeCompilations(existing, normalizeCompilation(incoming));
  merged.updatedAt = Date.now();
  await saveNupepaCompilation(merged);
  return merged;
}

/** In-memory merge helper for high-frequency live updates (persist separately). */
export function mergeNupepaCompilationInMemory(
  existing: NupepaCompilation | null | undefined,
  incoming: NupepaCompilation,
): NupepaCompilation {
  const merged = mergeCompilations(
    existing ? normalizeCompilation(existing) : emptyCompilation(),
    normalizeCompilation(incoming),
  );
  merged.updatedAt = Date.now();
  return merged;
}
