import React, { useEffect, useState } from 'react';
import { Stack, ThemeProvider as NavThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Roboto_400Regular, Roboto_500Medium, Roboto_700Bold, Roboto_900Black, useFonts } from '@expo-google-fonts/roboto';
import { AuthProvider, useAuth } from '@/lib/auth';
import { I18nProvider } from '@/lib/i18n';
import { RealtimeProvider } from '@/lib/realtime';
import { ThemeProvider, useTheme } from '@/lib/theme';

// Garde le splash visible tant que polices, thème, langue et session ne sont pas prêts
// (évite tout flash de thème ou de langue au démarrage).
void SplashScreen.preventAutoHideAsync();

function RootNavigator({ langReady }: { langReady: boolean }) {
  const { status, isAdmin } = useAuth();
  const { mode, colors, ready: themeReady, navTheme } = useTheme();

  const ready = status !== 'loading' && themeReady && langReady;

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    // Le thème de navigation suit EXACTEMENT le thème de l'app : plus de fond clair/sombre parasite
    // pendant les transitions entre écrans.
    <NavThemeProvider value={navTheme}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'fade',
        }}
      >
        {/* Routes protégées : deux interfaces seulement, selon le rôle. */}
        <Stack.Protected guard={status === 'signedIn' && !isAdmin}>
          <Stack.Screen name="(client)" />
          <Stack.Screen name="reglages" options={{ animation: 'slide_from_right' }} />
        </Stack.Protected>
        <Stack.Protected guard={status === 'signedIn' && isAdmin}>
          <Stack.Screen name="(admin)" />
          <Stack.Screen name="admin-users" options={{ animation: 'slide_from_right' }} />
        </Stack.Protected>
        <Stack.Protected guard={status === 'signedOut'}>
          <Stack.Screen name="login" />
        </Stack.Protected>
      </Stack>
    </NavThemeProvider>
  );
}

export default function RootLayout() {
  const [langReady, setLangReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    Roboto_400Regular,
    Roboto_500Medium,
    Roboto_700Bold,
    Roboto_900Black,
  });

  // En cas d'échec de chargement des polices, on affiche quand même l'app (polices système).
  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <I18nProvider onReady={() => setLangReady(true)}>
          <AuthProvider>
            <RealtimeProvider>
              <RootNavigator langReady={langReady} />
            </RealtimeProvider>
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
