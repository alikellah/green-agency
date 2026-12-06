import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Stockage persistant chiffré (Keychain iOS / Keystore Android).
 * Sur le web (utilisé uniquement pour le développement), repli sur localStorage.
 */
export async function getItem(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    // Le stockage est un confort (session persistante) : son échec ne doit pas bloquer l'app.
  }
}

export async function removeItem(key: string): Promise<void> {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.removeItem(key);
    else await SecureStore.deleteItemAsync(key);
  } catch {
    // idem
  }
}

export const STORAGE_KEYS = {
  token: 'ga_token',
  user: 'ga_user',
  theme: 'ga_theme',
  lang: 'ga_lang',
  adminAgency: 'ga_admin_agency',
  apiUrl: 'ga_api_url',
} as const;
