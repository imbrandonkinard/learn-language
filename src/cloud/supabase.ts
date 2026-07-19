import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

let client: SupabaseClient | null = null;

const memoryAuthStore = new Map<string, string>();
let warnedAsyncStorageUnavailable = false;

function warnAsyncStorageFallback(): void {
  if (warnedAsyncStorageUnavailable) return;
  warnedAsyncStorageUnavailable = true;
  console.warn(
    '[Supabase auth] AsyncStorage native module is unavailable; using in-memory session only ' +
      '(sign-in works until you quit the app). Reinstall pods / rebuild the dev client, or run from Expo Go for your SDK version.',
  );
}

/** Web: localStorage. Native: AsyncStorage, falling back to memory if the native module is missing. */
function getSupabaseAuthStorage(): {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
} {
  if (Platform.OS === 'web') {
    return {
      getItem: (key) =>
        Promise.resolve(typeof window !== 'undefined' ? window.localStorage.getItem(key) : null),
      setItem: (key, value) => {
        if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
        return Promise.resolve();
      },
      removeItem: (key) => {
        if (typeof window !== 'undefined') window.localStorage.removeItem(key);
        return Promise.resolve();
      },
    };
  }

  return {
    getItem: async (key) => {
      try {
        return await AsyncStorage.getItem(key);
      } catch {
        warnAsyncStorageFallback();
        return memoryAuthStore.get(key) ?? null;
      }
    },
    setItem: async (key, value) => {
      try {
        await AsyncStorage.setItem(key, value);
      } catch {
        warnAsyncStorageFallback();
        memoryAuthStore.set(key, value);
      }
    },
    removeItem: async (key) => {
      try {
        await AsyncStorage.removeItem(key);
      } catch {
        warnAsyncStorageFallback();
        memoryAuthStore.delete(key);
      }
    },
  };
}

/**
 * `createClient` expects the project origin (e.g. https://xxxx.supabase.co).
 * If EXPO_PUBLIC_SUPABASE_URL mistakenly includes `/rest/v1`, Auth URLs become
 * `.../rest/v1/auth/v1/authorize` and PostgREST returns PGRST125.
 */
export function normalizeSupabaseProjectUrl(url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  u = u.replace(/\/rest\/v1$/i, '');
  return u.replace(/\/+$/, '');
}

export function isCloudConfigured(): boolean {
  const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const url = rawUrl ? normalizeSupabaseProjectUrl(rawUrl) : '';
  return !!(url && process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim());
}

export function getSupabase(): SupabaseClient | null {
  const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const url = rawUrl ? normalizeSupabaseProjectUrl(rawUrl) : '';
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return null;
  if (!client) {
    client = createClient(url, key, {
      auth: {
        storage: getSupabaseAuthStorage(),
        autoRefreshToken: true,
        persistSession: true,
        flowType: 'pkce',
        // Web OAuth completes on `app/auth/callback` via `completeSupabaseOAuthFromUrl`.
        // Leaving detectSessionInUrl true races with that handler (duplicate code exchange / hangs).
        detectSessionInUrl: false,
      },
    });
  }
  return client;
}
