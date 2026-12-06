import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, Platform } from 'react-native';
import { DarkTheme, DefaultTheme } from 'expo-router';
import { getItem, setItem, STORAGE_KEYS } from './storage';

export type ThemeMode = 'light' | 'dark';

export interface Palette {
  bg: string;
  surface: string;
  surface2: string;
  border: string;
  txt: string;
  txtSub: string;
  muted: string;
  lime: string;
  onLime: string;
  purple: string;
  onPurple: string;
  purpleBg: string;
  purpleTxt: string;
  successBg: string;
  successTxt: string;
  dangerBg: string;
  dangerTxt: string;
  danger: string;
}

// Identité Green Agency + touches Purple (automatisation / actions avancées) façon SmartLife Pro.
const LIGHT: Palette = {
  bg: '#F7F8FA',
  surface: '#FFFFFF',
  surface2: '#ECEFF4',
  border: '#DFE4EC',
  txt: '#0A0F1D',
  txtSub: '#334155',
  muted: '#64748B',
  lime: '#74DA00',
  onLime: '#080808',
  purple: '#7C3AED',
  onPurple: '#FFFFFF',
  purpleBg: 'rgba(124, 58, 237, 0.12)',
  purpleTxt: '#6D28D9',
  successBg: 'rgba(116, 218, 0, 0.20)',
  successTxt: '#2D6B00',
  dangerBg: 'rgba(220, 38, 38, 0.12)',
  dangerTxt: '#B42318',
  danger: '#DC2626',
};

const DARK: Palette = {
  bg: '#09090B',
  surface: '#16161A',
  surface2: '#232329',
  border: '#2E2E36',
  txt: '#FFFFFF',
  txtSub: '#CBD5E1',
  muted: '#94A3B8',
  lime: '#74DA00',
  onLime: '#080808',
  purple: '#8B5CF6',
  onPurple: '#FFFFFF',
  purpleBg: 'rgba(139, 92, 246, 0.18)',
  purpleTxt: '#C4B5FD',
  successBg: 'rgba(116, 218, 0, 0.16)',
  successTxt: '#74DA00',
  dangerBg: 'rgba(248, 113, 113, 0.16)',
  dangerTxt: '#F87171',
  danger: '#F87171',
};

/** Polices Roboto chargées dans app/_layout.tsx (lisibilité pro, chiffres nets, sans débordement). */
export const fonts = {
  body: 'Roboto_500Medium',
  semibold: 'Roboto_700Bold',
  bold: 'Roboto_700Bold',
  display: 'Roboto_700Bold',
  displayBlack: 'Roboto_900Black',
} as const;

interface ThemeCtx {
  mode: ThemeMode;
  colors: Palette;
  /** true quand le choix enregistré a été lu : évite tout flash clair → sombre au démarrage. */
  ready: boolean;
  setMode: (mode: ThemeMode) => void;
  /** Thème react-navigation synchronisé avec le nôtre (fonds des écrans, onglets, transitions). */
  navTheme: typeof DefaultTheme;
}

function buildNavTheme(mode: ThemeMode, p: Palette): typeof DefaultTheme {
  const base = mode === 'dark' ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: mode === 'dark',
    colors: {
      ...base.colors,
      primary: p.lime,
      background: p.bg,
      card: p.bg,
      text: p.txt,
      border: p.bg,
      notification: p.danger,
    },
  } as typeof DefaultTheme;
}

const Ctx = createContext<ThemeCtx>({
  mode: 'light',
  colors: LIGHT,
  ready: false,
  setMode: () => undefined,
  navTheme: buildNavTheme('light', LIGHT),
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Le mode clair est le mode par défaut ; le sombre n'est activé que par choix explicite.
  const [mode, setModeState] = useState<ThemeMode>('light');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    getItem(STORAGE_KEYS.theme).then((stored) => {
      if (stored === 'dark' || stored === 'light') setModeState(stored);
      setReady(true);
    });
  }, []);

  // Force aussi le schéma natif (barres système, boîtes de dialogue, transitions)
  // pour que le thème de l'app ne dépende jamais du mode sombre du téléphone.
  useEffect(() => {
    try {
      if (Platform.OS !== 'web' && typeof Appearance?.setColorScheme === 'function') {
        Appearance.setColorScheme(mode);
      }
    } catch {
      // Ignoré sur le web ou plateformes non compatibles
    }
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void setItem(STORAGE_KEYS.theme, next);
  }, []);

  const value = useMemo<ThemeCtx>(() => {
    const colors = mode === 'dark' ? DARK : LIGHT;
    return { mode, colors, ready, setMode, navTheme: buildNavTheme(mode, colors) };
  }, [mode, ready, setMode]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);
