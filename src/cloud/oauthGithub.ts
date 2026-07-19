import type { SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

/**
 * Same scheme as app.json `expo.scheme`. Passing it explicitly avoids unstable `exp://…` URLs in
 * Expo Go / dev where OAuth would redirect to the browser instead of reopening the app.
 */
function oauthRedirectScheme(): string {
  const s = Constants.expoConfig?.scheme;
  if (typeof s === 'string' && s.length > 0) return s;
  if (Array.isArray(s) && typeof s[0] === 'string' && s[0].length > 0) return s[0];
  return 'learnlanguages';
}

/**
 * Dummy hostname for native OAuth redirects. Supabase’s redirect URL validator rejects an empty host
 * (`learnlanguages:///auth/callback`). Using `learnlanguages://auth/callback` is also wrong: parsers treat
 * `auth` as the hostname, so the path is only `/callback`, not `/auth/callback` for Expo Router.
 *
 * `learnlanguages://oauth/auth/callback` parses as host `oauth`, path `/auth/callback` — valid everywhere
 * and stable for `openAuthSessionAsync` matching. Only the path matters for `app/auth/callback`; host is arbitrary.
 */
export const NATIVE_OAUTH_REDIRECT_HOST = 'oauth';

/**
 * OAuth redirect Supabase must send users back to (must match Redirect URLs allowlist exactly).
 *
 * Web: `origin + /auth/callback` avoids unreliable `createURL` shapes on the browser.
 */
export function getGithubOAuthRedirectUrl(): string {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.origin) {
      const origin = window.location.origin.replace(/\/+$/, '');
      return `${origin}/auth/callback`;
    }
    return Linking.createURL('auth/callback');
  }
  return `${oauthRedirectScheme()}://${NATIVE_OAUTH_REDIRECT_HOST}/auth/callback`;
}

/**
 * Second argument to `WebBrowser.openAuthSessionAsync` (NOT sent to Supabase).
 *
 * On Android, Expo implements auth with a polyfill that resolves only when
 * `Linking` delivers a URL where `url.startsWith(thisPrefix)`. Using the full
 * redirect URL is brittle (encoding, trailing slashes, extra query keys). A
 * stable prefix avoids getting stuck in Chrome Custom Tabs after GitHub approves.
 *
 * iOS native ASWebAuthenticationSession only uses `redirectUrl`'s **scheme**; the
 * prefix still parses to the same scheme (`learnlanguages`).
 */
export function getGithubOAuthAuthSessionReturnPrefix(): string {
  if (Platform.OS === 'web') return '';
  return `${oauthRedirectScheme()}://${NATIVE_OAUTH_REDIRECT_HOST}/`;
}

/**
 * `/auth/v1/authorize` is opened via full-page navigation / in-app browser; those requests
 * cannot send the `apikey` header GoTrue uses for fetch calls. Hosted Supabase (Kong) then
 * responds with "No API key found in request" unless `apikey` is present as a query param.
 */
export function ensureSupabaseAuthorizeUrlHasApiKey(url: string, anonKey: string): string {
  const key = anonKey.trim();
  if (!key) return url;
  try {
    const u = new URL(url);
    if (!u.pathname.endsWith('/authorize')) return url;
    if (!u.searchParams.has('apikey')) {
      u.searchParams.set('apikey', key);
    }
    // Kong/GoTrue in-app browser opens cannot send the apikey header; some stacks also expect Bearer.
    if (!u.searchParams.has('Authorization')) {
      u.searchParams.set('Authorization', `Bearer ${key}`);
    }
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * Finish PKCE / implicit OAuth redirect: exchanges `code` or applies fragment tokens.
 */
export async function completeSupabaseOAuthFromUrl(sb: SupabaseClient, url: string): Promise<void> {
  let codeFromSearch: string | null = null;
  try {
    codeFromSearch = new URL(url).searchParams.get('code');
  } catch {
    /* invalid URL string */
  }

  const parsed = Linking.parse(url);

  const codeRaw = codeFromSearch ?? parsed.queryParams?.code;
  const code = Array.isArray(codeRaw) ? codeRaw[0] : codeRaw;
  if (typeof code === 'string' && code.length > 0) {
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return;
  }

  const oauthErr = parsed.queryParams?.error_description ?? parsed.queryParams?.error;
  const oauthErrStr = Array.isArray(oauthErr) ? oauthErr[0] : oauthErr;
  if (typeof oauthErrStr === 'string' && oauthErrStr.length > 0) {
    throw new Error(oauthErrStr);
  }

  const hashIdx = url.indexOf('#');
  if (hashIdx !== -1) {
    const q = new URLSearchParams(url.slice(hashIdx + 1));
    const access_token = q.get('access_token');
    const refresh_token = q.get('refresh_token');
    if (access_token && refresh_token) {
      const { error } = await sb.auth.setSession({ access_token, refresh_token });
      if (error) throw error;
      return;
    }
  }

  throw new Error('OAuth redirect did not include a code or session tokens.');
}
