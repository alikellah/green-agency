import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { getItem, removeItem, setItem, STORAGE_KEYS } from './storage';

/**
 * Configuration runtime et découverte automatique (Zero-Config) du backend Green Agency.
 *
 * L'application n'oblige plus jamais l'utilisateur à saisir une URL de tunnel ou une IP manuellement :
 * 1. Détection directe depuis l'hôte Metro / Expo (Constants.expoConfig.hostUri)
 * 2. Vérification de l'URL en cache (si toujours joignable)
 * 3. Scan ultra-rapide du sous-réseau local (sur le port 4000 via `/api/health`) si l'IP du PC a changé par DHCP.
 */
const rawApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();

const UrlChangeListeners = new Set<(newUrl: string) => void>();

export function onApiUrlChanged(cb: (newUrl: string) => void): () => void {
  UrlChangeListeners.add(cb);
  return () => {
    UrlChangeListeners.delete(cb);
  };
}

function notifyUrlChanged(url: string) {
  UrlChangeListeners.forEach((cb) => {
    try {
      cb(url);
    } catch {}
  });
}

/**
 * Détecte l'adresse IP de l'ordinateur hôte sur le réseau local.
 */
export function detectDevHost(): string | null {
  // 1. hostUri fourni par Expo CLI (ex: "192.168.1.16:8081")
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1' && !host.includes('exp.direct') && !host.includes('ngrok')) {
      return host;
    }
  }

  // 2. Débogueur Expo Go (manifest2 ou manifest v1)
  const dbgHost =
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost ||
    (Constants as any).manifest?.debuggerHost;
  if (typeof dbgHost === 'string' && dbgHost.length > 0) {
    const host = dbgHost.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1' && !host.includes('exp.direct') && !host.includes('ngrok')) {
      return host;
    }
  }

  // 3. Linking URI (ex: "exp://192.168.1.16:8081")
  const linkingUri = Constants.linkingUri;
  if (linkingUri) {
    try {
      const match = linkingUri.match(/:\/\/(.[^/:]+)/);
      const host = match?.[1];
      if (host && host !== 'localhost' && host !== '127.0.0.1' && !host.includes('exp.direct') && !host.includes('ngrok')) {
        return host;
      }
    } catch {}
  }

  // 4. Environnement Web
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    return window.location.hostname;
  }

  return null;
}

export function getDefaultApiUrl(): string {
  const cleanEnv = rawApiUrl ? rawApiUrl.replace(/\/+$/, '') : '';

  const isLocalEnv =
    !cleanEnv ||
    cleanEnv.includes('localhost') ||
    cleanEnv.includes('127.0.0.1') ||
    /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(cleanEnv);

  const detectedHost = detectDevHost();

  if (detectedHost) {
    const portMatch = cleanEnv.match(/:(\d+)$/);
    const port = portMatch ? portMatch[1] : '4000';
    return `http://${detectedHost}:${port}`;
  }

  if (cleanEnv && !isLocalEnv) {
    return cleanEnv;
  }

  return cleanEnv || 'http://localhost:4000';
}

let activeApiUrl: string = getDefaultApiUrl();
export let API_URL: string = activeApiUrl;

export function getApiUrl(): string {
  return activeApiUrl;
}

function setActiveUrlInternal(url: string) {
  const clean = url.trim().replace(/\/+$/, '');
  if (clean && clean !== activeApiUrl) {
    activeApiUrl = clean;
    API_URL = clean;
    notifyUrlChanged(clean);
  }
}

/** Permet de surcharger dynamiquement l'URL du backend */
export async function setCustomApiUrl(url: string | null): Promise<void> {
  const clean = url?.trim().replace(/\/+$/, '') || '';
  if (clean) {
    setActiveUrlInternal(clean);
    await setItem(STORAGE_KEYS.apiUrl, clean);
  } else {
    const def = getDefaultApiUrl();
    setActiveUrlInternal(def);
    await removeItem(STORAGE_KEYS.apiUrl);
  }
}

/** Teste rapidement si une URL répond bien en tant que serveur Green Agency */
export async function probeBackendUrl(baseUrl: string, timeoutMs = 1200): Promise<string | null> {
  const clean = baseUrl.replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${clean}/api/health`, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.status === 'ok') {
      return clean;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let discoveryRunning: Promise<string | null> | null = null;

/**
 * Découverte automatique du backend sur le réseau local (sans tunnel ni saisie manuelle).
 * Teste d'abord les adresses connues (Metro host, .env, cache), puis scanne le sous-réseau Wi-Fi courant en parallèle.
 */
export async function autoDiscoverBackend(): Promise<string | null> {
  if (discoveryRunning) return discoveryRunning;

  discoveryRunning = (async () => {
    try {
      // 1. Tester les candidats prioritaires immédiats
      const priorityCandidates = new Set<string>();
      const def = getDefaultApiUrl();
      if (def) priorityCandidates.add(def);
      if (activeApiUrl) priorityCandidates.add(activeApiUrl);
      if (rawApiUrl) priorityCandidates.add(rawApiUrl.replace(/\/+$/, ''));

      const stored = await getItem(STORAGE_KEYS.apiUrl);
      if (stored?.trim()) priorityCandidates.add(stored.trim().replace(/\/+$/, ''));

      const detectedHost = detectDevHost();
      if (detectedHost) priorityCandidates.add(`http://${detectedHost}:4000`);

      for (const candidate of priorityCandidates) {
        const ok = await probeBackendUrl(candidate, 1500);
        if (ok) {
          setActiveUrlInternal(ok);
          await setItem(STORAGE_KEYS.apiUrl, ok);
          return ok;
        }
      }

      if (Platform.OS === 'web') return null;

      // 2. Déterminer les préfixes de sous-réseaux probables (ex: 192.168.1, 192.168.0, 192.168.11, 10.0.0)
      const subnets = new Set<string>();
      for (const c of priorityCandidates) {
        const m = c.match(/^https?:\/\/(\d+\.\d+\.\d+)\.\d+/);
        if (m?.[1]) subnets.add(m[1]);
      }
      subnets.add('192.168.1');
      subnets.add('192.168.0');
      subnets.add('192.168.11');
      subnets.add('192.168.100');

      // 3. Scanner rapidement par lots les adresses du sous-réseau principal
      for (const prefix of subnets) {
        const ips: string[] = [];
        for (let i = 1; i <= 254; i++) {
          ips.push(`http://${prefix}.${i}:4000`);
        }

        const batchSize = 35;
        for (let i = 0; i < ips.length; i += batchSize) {
          const batch = ips.slice(i, i + batchSize);
          const results = await Promise.all(batch.map((url) => probeBackendUrl(url, 750)));
          const found = results.find((r) => r !== null);
          if (found) {
            setActiveUrlInternal(found);
            await setItem(STORAGE_KEYS.apiUrl, found);
            return found;
          }
        }
      }

      return null;
    } finally {
      discoveryRunning = null;
    }
  })();

  return discoveryRunning;
}

/** Initialise l'URL au démarrage et bascule automatiquement si l'ancienne IP en cache ne répond plus */
export async function initApiUrl(): Promise<string> {
  const defaultUrl = getDefaultApiUrl();

  try {
    const stored = await getItem(STORAGE_KEYS.apiUrl);
    if (stored && stored.trim().length > 0) {
      const cleanStored = stored.trim().replace(/\/+$/, '');
      // Vérifie d'abord si l'IP détectée par Expo répond tout de suite
      if (defaultUrl !== cleanStored) {
        const defOk = await probeBackendUrl(defaultUrl, 1200);
        if (defOk) {
          setActiveUrlInternal(defOk);
          await setItem(STORAGE_KEYS.apiUrl, defOk);
          return defOk;
        }
      }
      const storedOk = await probeBackendUrl(cleanStored, 1200);
      if (storedOk) {
        setActiveUrlInternal(storedOk);
        return storedOk;
      }
    }
  } catch {
    // repli silencieux
  }

  const defOk = await probeBackendUrl(defaultUrl, 1200);
  if (defOk) {
    setActiveUrlInternal(defOk);
    return defOk;
  }

  // Lance la découverte automatique sur le réseau local
  const discovered = await autoDiscoverBackend();
  if (discovered) return discovered;

  setActiveUrlInternal(defaultUrl);
  return defaultUrl;
}

void initApiUrl();

/** Délai maximum d'une requête HTTP avant abandon (ms). */
export const REQUEST_TIMEOUT_MS = 15000;

/** Fuseau horaire d'affichage par défaut (utilisé si l'agence n'en fournit pas). */
export const DEFAULT_TIMEZONE = 'Africa/Casablanca';
