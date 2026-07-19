import type { Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';

import {
  completeSupabaseOAuthFromUrl,
  ensureSupabaseAuthorizeUrlHasApiKey,
  getGithubOAuthAuthSessionReturnPrefix,
  getGithubOAuthRedirectUrl,
} from '@/src/cloud/oauthGithub';
import { getLastKnownCloudUpdatedAt, setLastKnownCloudUpdatedAt } from '@/src/cloud/cloudSyncMeta';
import type { AppData } from '@/src/domain/types';
import { ensureAppDataEmbedsWebMedia } from '@/src/storage/persist';
import { parseBackupObject } from '@/src/sync/backup';
import { getSupabase, isCloudConfigured } from '@/src/cloud/supabase';
import { useAppState } from '@/src/state/AppState';

export type CloudSyncSilentResult = {
  ok: boolean;
  message: string;
  synced: boolean;
};

type CloudSyncApi = {
  configured: boolean;
  session: Session | null;
  authReady: boolean;
  busy: boolean;
  hint: string;
  email: string;
  setEmail: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  signIn: () => Promise<void>;
  signUp: () => Promise<void>;
  signInWithGithub: () => Promise<void>;
  signOut: () => Promise<void>;
  pullFromCloud: () => Promise<void>;
  pushToCloud: () => Promise<void>;
  /** Upload without confirmation — used after extension import on web. */
  pushToCloudSilent: (data?: AppData) => Promise<CloudSyncSilentResult>;
  /** Pull when cloud copy is newer than last known sync — used on iOS/Android foreground. */
  pullFromCloudIfNewer: () => Promise<CloudSyncSilentResult>;
};

const Ctx = createContext<CloudSyncApi | null>(null);

function confirmDestructive(title: string, message: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Continue', style: 'destructive', onPress: () => resolve(true) },
    ]);
  });
}

export function CloudSyncProvider({ children }: { children: React.ReactNode }) {
  const { state, restoreFromBackup } = useAppState();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const pullInFlight = useRef(false);

  const configured = isCloudConfigured();

  useEffect(() => {
    if (!configured) {
      setAuthReady(true);
      return;
    }
    const sb = getSupabase();
    if (!sb) {
      setAuthReady(true);
      return;
    }
    void sb.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setAuthReady(true);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => sub.subscription.unsubscribe();
  }, [configured]);

  // Backup OAuth completion when the in-app browser hands off via deep link (especially Android Custom Tabs +
  // cold start where the auth-session promise may not resolve). Safe to no-op if exchange already ran.
  useEffect(() => {
    if (!configured || Platform.OS === 'web') return;
    const sb = getSupabase();
    if (!sb) return;

    const maybeFinishOAuth = (url: string | null) => {
      if (!url || !url.includes('auth/callback')) return;
      void completeSupabaseOAuthFromUrl(sb, url).catch(() => {
        /* duplicate or stale redirect */
      });
    };

    const subscription = Linking.addEventListener('url', ({ url }) => maybeFinishOAuth(url));
    void Linking.getInitialURL().then(maybeFinishOAuth);
    return () => subscription.remove();
  }, [configured]);

  const uploadPayload = useCallback(
    async (payloadData: AppData): Promise<{ updatedAt: string }> => {
      const sb = getSupabase();
      const userId = session?.user?.id;
      if (!sb || !userId) throw new Error('Not signed in.');
      const now = new Date().toISOString();
      const payload = await ensureAppDataEmbedsWebMedia(payloadData);
      const { error } = await sb.from('user_app_data').upsert(
        {
          user_id: userId,
          payload,
          updated_at: now,
        },
        { onConflict: 'user_id' },
      );
      if (error) throw error;
      await setLastKnownCloudUpdatedAt(now);
      return { updatedAt: now };
    },
    [session?.user?.id],
  );

  const restoreCloudPayload = useCallback(
    async (payload: unknown, updatedAt: string) => {
      const parsed = parseBackupObject(payload);
      restoreFromBackup(parsed);
      await setLastKnownCloudUpdatedAt(updatedAt);
    },
    [restoreFromBackup],
  );

  const signInWithGithub = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setHint('');
    try {
      const redirectTo = getGithubOAuthRedirectUrl();
      const authReturnPrefix = getGithubOAuthAuthSessionReturnPrefix();
      const { data, error } = await sb.auth.signInWithOAuth({
        provider: 'github',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
        },
      });
      if (error) throw error;
      if (!data.url) throw new Error('No OAuth URL returned from Supabase.');

      const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';
      const oauthUrl = ensureSupabaseAuthorizeUrlHasApiKey(data.url, anonKey);

      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.location.assign(oauthUrl);
        return;
      }

      // Android polyfill matches `startsWith(prefix)`; iOS ASWebAuthenticationSession uses scheme only.
      const authSessionReturn =
        Platform.OS === 'android' ? authReturnPrefix || redirectTo : redirectTo;
      const result = await WebBrowser.openAuthSessionAsync(oauthUrl, authSessionReturn);
      if (result.type === 'success' && result.url) {
        await completeSupabaseOAuthFromUrl(sb, result.url);
      }
      try {
        WebBrowser.dismissAuthSession();
      } catch {
        /* dismiss not always available */
      }
      const sessionAfter = await sb.auth.getSession();
      if (sessionAfter.data.session) {
        setHint('Signed in with GitHub.');
      } else if (result.type === 'cancel') {
        setHint('Sign-in cancelled.');
      } else if (result.type !== 'success' || !result.url) {
        setHint(
          'GitHub sign-in did not finish in the browser. Confirm Supabase Redirect URLs include ' + redirectTo + '.',
        );
      } else {
        setHint('GitHub returned to the app but session exchange failed—try again.');
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/redirect|url|oauth/i.test(msg)) {
        setHint(
          `${msg} — In Supabase → Authentication → URL Configuration, add Redirect URL ` +
            `${getGithubOAuthRedirectUrl()} (and enable GitHub under Providers).`,
        );
      } else {
        setHint(msg);
      }
    } finally {
      setBusy(false);
    }
  }, []);

  const signIn = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setHint('');
    try {
      const { error } = await sb.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      setHint('Signed in.');
      setPassword('');
    } catch (e: unknown) {
      setHint(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [email, password]);

  const signUp = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setHint('');
    try {
      const { data, error } = await sb.auth.signUp({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      if (data.session) setHint('Account ready—you are signed in.');
      else setHint('Check your email to confirm your account (if confirmations are enabled in Supabase).');
      setPassword('');
    } catch (e: unknown) {
      setHint(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [email, password]);

  const signOut = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setHint('');
    try {
      const { error } = await sb.auth.signOut();
      if (error) throw error;
      setHint('Signed out.');
    } catch (e: unknown) {
      setHint(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const pullFromCloud = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !session?.user?.id) return;
    const ok = await confirmDestructive(
      'Replace local data?',
      'This device’s decks, cards, reviews, and clips will be replaced by what is stored in the cloud.',
    );
    if (!ok) return;
    setBusy(true);
    setHint('');
    try {
      const { data, error } = await sb
        .from('user_app_data')
        .select('payload, updated_at')
        .eq('user_id', session.user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data?.payload) {
        setHint('Nothing saved to the cloud yet—use Push first from another device.');
        return;
      }
      const updatedAt = data.updated_at ?? new Date().toISOString();
      await restoreCloudPayload(data.payload, updatedAt);
      setHint(`Restored from cloud (${updatedAt.slice(0, 19)}).`);
    } catch (e: unknown) {
      setHint(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [restoreCloudPayload, session?.user?.id]);

  const pushToCloud = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !session?.user?.id || !state.hydrated) return;
    const ok = await confirmDestructive(
      'Overwrite cloud backup?',
      'The cloud copy for this account will be replaced with this device’s current data.',
    );
    if (!ok) return;
    setBusy(true);
    setHint('');
    try {
      const { updatedAt } = await uploadPayload(state.data);
      setHint(`Uploaded to cloud (${updatedAt.slice(0, 19)}).`);
    } catch (e: unknown) {
      setHint(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [session?.user?.id, state.data, state.hydrated, uploadPayload]);

  const pushToCloudSilent = useCallback(
    async (data?: AppData): Promise<CloudSyncSilentResult> => {
      if (!configured) {
        return { ok: false, message: 'Cloud sync is not configured.', synced: false };
      }
      if (!session?.user?.id) {
        return { ok: false, message: 'Sign in under Cloud sync to sync to iPhone.', synced: false };
      }
      if (!state.hydrated) {
        return { ok: false, message: 'App is still loading.', synced: false };
      }
      if (busy) {
        return { ok: false, message: 'Sync already in progress.', synced: false };
      }
      setBusy(true);
      try {
        const { updatedAt } = await uploadPayload(data ?? state.data);
        return {
          ok: true,
          message: `Synced to cloud (${updatedAt.slice(0, 19)}). Open the iOS app to receive updates.`,
          synced: true,
        };
      } catch (e: unknown) {
        return {
          ok: false,
          message: e instanceof Error ? e.message : String(e),
          synced: false,
        };
      } finally {
        setBusy(false);
      }
    },
    [busy, configured, session?.user?.id, state.data, state.hydrated, uploadPayload],
  );

  const pullFromCloudIfNewer = useCallback(async (): Promise<CloudSyncSilentResult> => {
    if (!configured) {
      return { ok: true, message: 'Cloud sync not configured.', synced: false };
    }
    if (!session?.user?.id || !state.hydrated) {
      return { ok: true, message: 'Not signed in or still loading.', synced: false };
    }
    if (pullInFlight.current || busy) {
      return { ok: true, message: 'Sync already in progress.', synced: false };
    }

    const sb = getSupabase();
    if (!sb) {
      return { ok: false, message: 'Supabase unavailable.', synced: false };
    }

    pullInFlight.current = true;
    try {
      const { data, error } = await sb
        .from('user_app_data')
        .select('payload, updated_at')
        .eq('user_id', session.user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data?.payload || !data.updated_at) {
        return { ok: true, message: 'No cloud data yet.', synced: false };
      }

      const lastKnown = await getLastKnownCloudUpdatedAt();
      if (lastKnown && data.updated_at <= lastKnown) {
        return { ok: true, message: 'Already up to date.', synced: false };
      }

      await restoreCloudPayload(data.payload, data.updated_at);
      const message = `Updated from cloud (${data.updated_at.slice(0, 19)}).`;
      setHint(message);
      return {
        ok: true,
        message,
        synced: true,
      };
    } catch (e: unknown) {
      return {
        ok: false,
        message: e instanceof Error ? e.message : String(e),
        synced: false,
      };
    } finally {
      pullInFlight.current = false;
    }
  }, [busy, configured, restoreCloudPayload, session?.user?.id, state.hydrated]);

  const api = useMemo<CloudSyncApi>(
    () => ({
      configured,
      session,
      authReady,
      busy,
      hint,
      email,
      setEmail,
      password,
      setPassword,
      signIn,
      signUp,
      signInWithGithub,
      signOut,
      pullFromCloud,
      pushToCloud,
      pushToCloudSilent,
      pullFromCloudIfNewer,
    }),
    [
      authReady,
      busy,
      configured,
      email,
      hint,
      password,
      pullFromCloud,
      pullFromCloudIfNewer,
      pushToCloud,
      pushToCloudSilent,
      session,
      signIn,
      signInWithGithub,
      signOut,
      signUp,
    ],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useCloudSync(): CloudSyncApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useCloudSync must be used inside CloudSyncProvider');
  return ctx;
}
