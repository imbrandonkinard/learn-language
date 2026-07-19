import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { Text, View } from '@/components/Themed';
import { completeSupabaseOAuthFromUrl } from '@/src/cloud/oauthGithub';
import { getSupabase } from '@/src/cloud/supabase';

function looksLikeOAuthRedirect(url: string): boolean {
  return (
    url.includes('code=') || url.includes('access_token=') || url.includes('error=') || url.includes('auth/callback')
  );
}

export default function AuthCallbackScreen() {
  const router = useRouter();
  const [msg, setMsg] = useState('Completing sign-in…');

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setMsg('Cloud not configured.');
      router.replace('/(tabs)/decks');
      return;
    }

    let cancelled = false;
    let sub: ReturnType<typeof Linking.addEventListener> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    function cleanupWaiter() {
      sub?.remove();
      sub = null;
      if (timer) clearTimeout(timer);
      timer = null;
    }

    async function resolveHref(): Promise<string> {
      if (Platform.OS === 'web') {
        return typeof window !== 'undefined' ? window.location.href : '';
      }

      const hookUrl = Linking.getLinkingURL();
      const initial = await Linking.getInitialURL();
      const immediate = [hookUrl, initial].find((u) => u && looksLikeOAuthRedirect(u)) ?? '';
      if (immediate) return immediate;

      return await new Promise<string>((resolve) => {
        sub = Linking.addEventListener('url', ({ url }) => {
          if (looksLikeOAuthRedirect(url)) {
            cleanupWaiter();
            resolve(url);
          }
        });
        timer = setTimeout(() => {
          cleanupWaiter();
          resolve('');
        }, 12000);
      });
    }

    void resolveHref()
      .then((href) => {
        if (cancelled) return;
        if (!href) {
          setMsg('Missing redirect URL.');
          router.replace('/(tabs)/decks');
          return;
        }
        return completeSupabaseOAuthFromUrl(sb, href)
          .then(() => {
            if (cancelled) return;
            setMsg('Signed in.');
            router.replace('/(tabs)/decks');
          })
          .catch((e: unknown) => {
            if (cancelled) return;
            setMsg(e instanceof Error ? e.message : String(e));
            router.replace('/(tabs)/decks');
          });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setMsg(e instanceof Error ? e.message : String(e));
        router.replace('/(tabs)/decks');
      });

    return () => {
      cancelled = true;
      cleanupWaiter();
    };
  }, [router]);

  return (
    <View style={{ flex: 1, padding: 24, justifyContent: 'center', alignItems: 'center' }}>
      <Text style={{ textAlign: 'center' }}>{msg}</Text>
    </View>
  );
}
