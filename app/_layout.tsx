import 'react-native-url-polyfill/auto';
import 'react-native-gesture-handler';

import { installWebCryptoPolyfill } from '@/src/cloud/webCryptoPolyfill';

installWebCryptoPolyfill();

import FontAwesome from '@expo/vector-icons/FontAwesome';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import 'react-native-reanimated';

import { useColorScheme } from '@/components/useColorScheme';
import { CloudSyncAutoPull } from '@/components/CloudSyncAutoPull';
import { CloudSyncProvider } from '@/src/context/CloudSyncContext';
import { ExtensionImportBridge } from '@/components/ExtensionImportBridge';
import { AppStateProvider } from '@/src/state/AppState';

WebBrowser.maybeCompleteAuthSession();

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  initialRouteName: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    ...FontAwesome.font,
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  return (
    <AppStateProvider>
      <CloudSyncProvider>
        <ExtensionImportBridge />
        {loaded ? <RootLayoutNav /> : null}
      </CloudSyncProvider>
    </AppStateProvider>
  );
}

function RootLayoutNav() {
  const colorScheme = useColorScheme();

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <CloudSyncAutoPull />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
        <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
      </Stack>
      </ThemeProvider>
  );
}
