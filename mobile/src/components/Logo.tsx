import React from 'react';
import { Image } from 'react-native';
import { LOGO_RATIO } from '@/assets/logos';
import { useTheme } from '@/lib/theme';

const LOGO_LIGHT = require('../../assets/logo-light.png');
const LOGO_DARK = require('../../assets/logo-dark.png');

/** Logo Green Agency : version adaptée au thème courant (texte sombre en clair, blanc en sombre). */
export function Logo({ height = 56 }: { height?: number }) {
  const { mode } = useTheme();
  return (
    <Image
      source={mode === 'dark' ? LOGO_DARK : LOGO_LIGHT}
      style={{ width: Math.round(height * LOGO_RATIO), height }}
      resizeMode="contain"
      accessibilityLabel="Green Agency"
    />
  );
}
