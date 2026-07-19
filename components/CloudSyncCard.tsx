import React, { useMemo } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View as RNView } from 'react-native';

import { Text } from '@/components/Themed';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useCloudSync } from '@/src/context/CloudSyncContext';

function PrimaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const scheme = useColorScheme() ?? 'light';
  const bg = Colors[scheme].tint;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}>
      <Text style={styles.btnText} lightColor="#fff" darkColor="#fff">
        {label}
      </Text>
    </Pressable>
  );
}

function SecondaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const scheme = useColorScheme() ?? 'light';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.secondaryBtn,
        {
          borderColor: scheme === 'dark' ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.15)',
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        },
      ]}>
      <Text style={styles.secondaryBtnText}>{label}</Text>
    </Pressable>
  );
}

export function CloudSyncCard() {
  const scheme = useColorScheme() ?? 'light';
  const cloud = useCloudSync();

  const inputStyle = useMemo(
    () => [
      styles.input,
      scheme === 'dark'
        ? { backgroundColor: 'rgba(0,0,0,0.35)', color: '#fff', borderColor: 'rgba(255,255,255,0.18)' }
        : { backgroundColor: 'rgba(255,255,255,0.9)', color: '#111', borderColor: 'rgba(0,0,0,0.12)' },
    ],
    [scheme],
  );

  if (!cloud.authReady) {
    return (
      <RNView style={[styles.card, scheme === 'dark' ? styles.cardDark : styles.cardLight]}>
        <Text style={styles.sectionTitle}>Cloud sync</Text>
        <Text style={styles.muted}>Preparing…</Text>
      </RNView>
    );
  }

  if (!cloud.configured) {
    return (
      <RNView style={[styles.card, scheme === 'dark' ? styles.cardDark : styles.cardLight]}>
        <Text style={styles.sectionTitle}>Cloud sync (optional)</Text>
        <Text style={styles.muted}>
          Add a Supabase project and set{' '}
          <Text style={styles.mono}>EXPO_PUBLIC_SUPABASE_URL</Text> and{' '}
          <Text style={styles.mono}>EXPO_PUBLIC_SUPABASE_ANON_KEY</Text> in a{' '}
          <Text style={styles.mono}>.env</Text> file at the project root, then restart Expo. Run{' '}
          <Text style={styles.mono}>supabase/schema.sql</Text> in the Supabase SQL editor.
        </Text>
      </RNView>
    );
  }

  const loggedIn = !!cloud.session?.user;

  return (
    <RNView style={[styles.card, scheme === 'dark' ? styles.cardDark : styles.cardLight]}>
      <Text style={styles.sectionTitle}>Cloud sync</Text>
      <Text style={styles.muted}>
        Sign in on web and mobile with the same account. Extension imports on web auto-upload to the cloud;
        iOS and Android pull when the app opens if the cloud is newer. Manual Push/Pull still available below.
        Last-write-wins on push—review on one device per session when possible.
      </Text>

      {!loggedIn ? (
        <>
          <RNView style={{ height: 10 }} />
          <SecondaryButton
            label={cloud.busy ? 'Working…' : 'Continue with GitHub'}
            onPress={() => void cloud.signInWithGithub()}
            disabled={cloud.busy}
          />
          <RNView style={{ height: 6 }} />
          <Text style={[styles.muted, { fontSize: 12, textAlign: 'center' }]}>or email</Text>
          <RNView style={{ height: 6 }} />
          <Text style={styles.label}>Email</Text>
          <TextInput
            value={cloud.email}
            onChangeText={cloud.setEmail}
            placeholder="you@example.com"
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
            style={inputStyle as any}
          />
          <Text style={styles.label}>Password</Text>
          <TextInput
            value={cloud.password}
            onChangeText={cloud.setPassword}
            placeholder="••••••••"
            secureTextEntry={Platform.OS !== 'web'}
            style={inputStyle as any}
          />
          <RNView style={styles.row}>
            <RNView style={{ flex: 1 }}>
              <PrimaryButton label="Sign in" onPress={() => void cloud.signIn()} disabled={cloud.busy || !cloud.email.trim()} />
            </RNView>
            <RNView style={{ flex: 1 }}>
              <SecondaryButton
                label="Sign up"
                onPress={() => void cloud.signUp()}
                disabled={cloud.busy || !cloud.email.trim() || cloud.password.length < 6}
              />
            </RNView>
          </RNView>
          <Text style={[styles.muted, { fontSize: 12 }]}>
            GitHub: enable the GitHub provider in Supabase Auth. Under Redirect URLs add{' '}
            <Text style={styles.mono}>learnlanguages://oauth/auth/callback</Text> for native builds (dummy host{' '}
            <Text style={styles.mono}>oauth</Text> — do not use{' '}
            <Text style={styles.mono}>learnlanguages://auth/callback</Text>, which parses as host “auth”) and your web callback, e.g.{' '}
            <Text style={styles.mono}>http://localhost:8085/auth/callback</Text> (add 127.0.0.1 too if you use it). Expo Go uses unstable{' '}
            <Text style={styles.mono}>exp://…</Text> URLs—use a dev/production build so OAuth returns to the app. GitHub OAuth App
            callback stays{' '}
            <Text style={styles.mono}>https://&lt;project-ref&gt;.supabase.co/auth/v1/callback</Text>. Password sign-in: use at least 6
            characters; you can disable email confirmation for easier testing.
          </Text>
        </>
      ) : (
        <>
          <RNView style={{ height: 10 }} />
          <Text style={styles.muted}>
            Signed in as{' '}
            {cloud.session?.user?.email ??
              (typeof cloud.session?.user?.user_metadata?.user_name === 'string'
                ? cloud.session.user.user_metadata.user_name
                : null) ??
              cloud.session?.user?.id}
          </Text>
          <RNView style={{ height: 10 }} />
          <RNView style={styles.row}>
            <RNView style={{ flex: 1 }}>
              <PrimaryButton label={cloud.busy ? 'Working…' : 'Push to cloud'} onPress={() => void cloud.pushToCloud()} disabled={cloud.busy} />
            </RNView>
            <RNView style={{ flex: 1 }}>
              <SecondaryButton label={cloud.busy ? 'Working…' : 'Pull from cloud'} onPress={() => void cloud.pullFromCloud()} disabled={cloud.busy} />
            </RNView>
          </RNView>
          <RNView style={{ height: 10 }} />
          <SecondaryButton label="Sign out" onPress={() => void cloud.signOut()} disabled={cloud.busy} />
        </>
      )}

      {cloud.hint ? (
        <Text style={[styles.hint, scheme === 'dark' ? { color: '#a8d4ff' } : { color: '#1c5a96' }]}>{cloud.hint}</Text>
      ) : null}
    </RNView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardLight: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderColor: 'rgba(0,0,0,0.08)',
  },
  cardDark: {
    backgroundColor: 'rgba(127,127,127,0.08)',
    borderColor: 'rgba(255,255,255,0.12)',
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 4, opacity: 0.85 },
  muted: { opacity: 0.75 },
  mono: { fontFamily: Platform.select({ web: 'ui-monospace, monospace', default: 'System' }) },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  row: { flexDirection: 'row', gap: 12, alignItems: 'stretch' },
  btn: { borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  btnText: { fontWeight: '700' },
  secondaryBtn: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  secondaryBtnText: { fontWeight: '700', opacity: 0.95 },
  hint: { marginTop: 12, fontWeight: '600' },
});
