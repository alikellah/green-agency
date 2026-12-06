import { Platform } from 'react-native';
import { api, DiscoveredShellyDevice } from './api';
import { getApiUrl } from './config';

/**
 * Découverte & Jumelage Shelly Zero-Config (façon application officielle Shelly Smart Control).
 * Aucun utilisateur n'a besoin de connaître ni saisir une adresse IP :
 *  1. Scan automatique sur le Wi-Fi de l'agence (via le backend + scan direct téléphone en parallèle).
 *  2. Jumelage Wi-Fi direct d'un module Shelly neuf (Gen 1 comme Shelly 1 v3 / Shelly 2.5, et Gen 2/3 Plus/Pro)
 *     via son point d'accès intégré, suivi de sa détection automatique par adresse MAC.
 */

const SHELLY_AP_HOST = '192.168.33.1';

export interface ApShellyInfo {
  mac: string;
  generation: number;
  model: string;
  mode: 'relay' | 'cover' | 'meter';
  channels: number;
}

export interface ScannedWifiNetwork {
  ssid: string;
  rssi: number;
  open: boolean;
}

function normalizeMac(mac?: string | null): string {
  if (!mac) return '';
  return mac.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
}

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = 1500): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function formatApModel(info: any): { model: string; generation: number; mode: 'relay' | 'cover' | 'meter'; channels: number } {
  const gen = typeof info.gen === 'number' ? info.gen : 1;
  if (gen >= 2 || info.app || info.model) {
    const app = String(info.app || info.model || 'Shelly Plus');
    const mode = info.profile === 'cover' ? 'cover' : app.toLowerCase().includes('em') ? 'meter' : 'relay';
    const channels = app.includes('4') ? 4 : app.includes('2') && mode === 'relay' ? 2 : 1;
    return { model: app, generation: gen, mode, channels };
  }

  const t = String(info.type || '').toUpperCase();
  const isRoller = info.mode === 'roller';
  if (t === 'SHSW-25') {
    return {
      model: isRoller ? 'Shelly 2.5 (Volet / Rideau)' : 'Shelly 2.5 (2 sorties)',
      generation: 1,
      mode: isRoller ? 'cover' : 'relay',
      channels: isRoller ? 1 : 2,
    };
  }
  if (t === 'SHSW-1') return { model: 'Shelly 1 v3', generation: 1, mode: 'relay', channels: 1 };
  if (t === 'SHSW-PM') return { model: 'Shelly 1PM', generation: 1, mode: 'relay', channels: 1 };
  if (t === 'SHEM-3') return { model: 'Shelly 3EM', generation: 1, mode: 'meter', channels: 1 };
  if (t === 'SHEM') return { model: 'Shelly EM', generation: 1, mode: 'meter', channels: 1 };

  const ch = Number(info.num_outputs) || 1;
  return { model: ch > 1 ? `Shelly (${ch} sorties)` : 'Shelly 1', generation: 1, mode: 'relay', channels: ch };
}

/**
 * Vérifie si le téléphone est actuellement connecté au Wi-Fi direct d'un module Shelly neuf (192.168.33.1).
 */
export async function probeShellyAccessPoint(): Promise<ApShellyInfo | null> {
  if (Platform.OS === 'web') return null;
  try {
    const res = await fetchWithTimeout(`http://${SHELLY_AP_HOST}/shelly`, undefined, 1400);
    if (!res.ok) return null;
    const info = await res.json();
    const mac = normalizeMac(info?.mac);
    if (!mac) return null;
    const parsed = formatApModel(info);
    return { mac, ...parsed };
  } catch {
    return null;
  }
}

/**
 * Demande au module Shelly en mode Point d'Accès la liste des réseaux Wi-Fi environnants (SSID de l'agence).
 * Compatible Gen 1 (`/wifiscan`) et Gen 2/3 (`/rpc` `WiFi.Scan`).
 */
export async function scanWifiNetworksFromShellyAp(generation: number): Promise<ScannedWifiNetwork[]> {
  try {
    if (generation >= 2) {
      const res = await fetchWithTimeout(
        `http://${SHELLY_AP_HOST}/rpc`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: 1, method: 'WiFi.Scan' }),
        },
        6000,
      );
      const data = await res.json();
      const results: any[] = data?.result?.results || [];
      const seen = new Set<string>();
      const out: ScannedWifiNetwork[] = [];
      for (const n of results) {
        const ssid = typeof n?.ssid === 'string' ? n.ssid.trim() : '';
        if (!ssid || seen.has(ssid)) continue;
        seen.add(ssid);
        out.push({ ssid, rssi: Number(n.rssi) || -70, open: n.auth === 0 });
      }
      return out.sort((a, b) => b.rssi - a.rssi);
    }

    // Gen 1 : /wifiscan (2 appels car le 1er lance le scan radio)
    await fetchWithTimeout(`http://${SHELLY_AP_HOST}/wifiscan`, undefined, 2500).catch(() => {});
    await new Promise((r) => setTimeout(r, 1800));
    const res = await fetchWithTimeout(`http://${SHELLY_AP_HOST}/wifiscan`, undefined, 3000);
    const data = await res.json();
    const results: any[] = data?.wifiscan === 'done' || Array.isArray(data?.results) ? data.results || [] : [];
    const seen = new Set<string>();
    const out: ScannedWifiNetwork[] = [];
    for (const n of results) {
      const ssid = typeof n?.ssid === 'string' ? n.ssid.trim() : '';
      if (!ssid || seen.has(ssid)) continue;
      seen.add(ssid);
      out.push({ ssid, rssi: Number(n.rssi) || -70, open: Number(n.auth) === 0 });
    }
    return out.sort((a, b) => b.rssi - a.rssi);
  } catch {
    return [];
  }
}

export interface ShellyMqttProvisionConfig {
  enabled: boolean;
  server: string | null;
  user?: string | null;
  pass?: string | null;
}

/**
 * Envoie simultanément la configuration MQTT (si active) + les identifiants du Wi-Fi de l'agence
 * au Shelly neuf (Gen 1 `/settings` + `/settings/sta` ET Gen 2/3 `MQTT.SetConfig` + `WiFi.SetConfig`).
 */
export async function provisionShellyToAgencyWifi(
  apDevice: ApShellyInfo,
  ssid: string,
  password: string,
  mqttConfig?: ShellyMqttProvisionConfig | null,
): Promise<void> {
  const cleanSsid = ssid.trim();
  if (!cleanSsid) throw new Error('Veuillez choisir ou saisir le nom du Wi-Fi de l’agence.');

  const cleanMac = normalizeMac(apDevice.mac).toLowerCase();

  if (apDevice.generation >= 2) {
    // 1. Activer MQTT dès la première mise en service avant le reboot Wi-Fi
    if (mqttConfig?.enabled && mqttConfig.server) {
      const mCfg: Record<string, any> = {
        enable: true,
        server: mqttConfig.server,
        rpc_ntf: true,
        status_ntf: true,
      };
      if (cleanMac) mCfg.topic_prefix = `shellies/${cleanMac}`;
      if (mqttConfig.user) mCfg.user = mqttConfig.user;
      if (mqttConfig.pass) mCfg.pass = mqttConfig.pass;

      await fetchWithTimeout(
        `http://${SHELLY_AP_HOST}/rpc`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: 10, method: 'MQTT.SetConfig', params: { config: mCfg } }),
        },
        3500,
      ).catch(() => {});
    }

    // 2. Injecter le Wi-Fi de l'agence
    const res = await fetchWithTimeout(
      `http://${SHELLY_AP_HOST}/rpc`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 1,
          method: 'WiFi.SetConfig',
          params: {
            config: {
              sta: {
                ssid: cleanSsid,
                pass: password,
                enable: true,
                is_open: password.length === 0,
              },
              ap: { enable: false },
            },
          },
        }),
      },
      4500,
    );
    if (!res.ok) throw new Error('Échec de transmission Wi-Fi au module Shelly.');
    // Reboot unique pour appliquer à la fois le Wi-Fi et la connexion MQTT
    await fetchWithTimeout(
      `http://${SHELLY_AP_HOST}/rpc`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 2, method: 'Shelly.Reboot', params: { delay_ms: 400 } }),
      },
      2000,
    ).catch(() => {});
    return;
  }

  // Shelly Gen 1 (Shelly 1 v3, Shelly 2.5, Shelly 1PM, EM, 3EM)
  if (mqttConfig?.enabled && mqttConfig.server) {
    const mParams = new URLSearchParams();
    mParams.set('mqtt_enable', 'true');
    mParams.set('mqtt_server', mqttConfig.server);
    if (cleanMac) mParams.set('mqtt_id', cleanMac);
    if (mqttConfig.user) mParams.set('mqtt_user', mqttConfig.user);
    if (mqttConfig.pass) mParams.set('mqtt_pass', mqttConfig.pass);
    mParams.set('mqtt_update_period', '30');
    await fetchWithTimeout(`http://${SHELLY_AP_HOST}/settings?${mParams.toString()}`, undefined, 3500).catch(() => {});
  }

  const qs = `enabled=1&ssid=${encodeURIComponent(cleanSsid)}${
    password ? `&key=${encodeURIComponent(password)}` : ''
  }`;
  const res = await fetchWithTimeout(`http://${SHELLY_AP_HOST}/settings/sta?${qs}`, undefined, 4500);
  if (!res.ok) {
    throw new Error('Échec de configuration Wi-Fi sur le module Shelly Gen 1.');
  }
}

/**
 * Scanne le Wi-Fi de l'agence pour lister tous les modules Shelly disponibles (Backend + Mobile en renfort).
 */
export async function discoverAllShellyOnWifi(): Promise<DiscoveredShellyDevice[]> {
  // Déduire le sous-réseau éventuel depuis l'URL active du backend
  const apiUrl = getApiUrl();
  const match = apiUrl.match(/^https?:\/\/(\d+\.\d+\.\d+)\.\d+/);
  const subnet = match?.[1];

  const backendRes = await api.discoverShellyDevices(subnet);
  if (backendRes.devices && backendRes.devices.length > 0) {
    return backendRes.devices;
  }

  // Renfort côté téléphone si le backend est distant mais le téléphone est sur le Wi-Fi local
  if (Platform.OS === 'web' || !subnet) {
    return backendRes.devices || [];
  }

  const found: DiscoveredShellyDevice[] = [];
  const batchSize = 42;
  for (let start = 1; start <= 254; start += batchSize) {
    const ips: string[] = [];
    for (let i = start; i < start + batchSize && i <= 254; i++) {
      ips.push(`${subnet}.${i}`);
    }
    const batch = await Promise.all(
      ips.map(async (ip) => {
        try {
          const r = await fetchWithTimeout(`http://${ip}/shelly`, undefined, 600);
          if (!r.ok) return null;
          const info = await r.json();
          const mac = normalizeMac(info?.mac);
          if (!mac) return null;
          const parsed = formatApModel(info);
          return {
            mac,
            deviceId: info.id || `shelly-${mac.slice(-6).toLowerCase()}`,
            ipAddress: ip,
            generation: parsed.generation,
            model: parsed.model,
            mode: parsed.mode,
            channels: parsed.channels,
            usedChannels: [],
            fullyAssigned: false,
          } as DiscoveredShellyDevice;
        } catch {
          return null;
        }
      }),
    );
    for (const d of batch) {
      if (d && !found.some((x) => x.mac === d.mac)) found.push(d);
    }
  }

  return found;
}

/**
 * Attend que le téléphone revienne sur le Wi-Fi de l'agence et retrouve automatiquement le Shelly par son adresse MAC.
 */
export async function waitForShellyOnAgencyWifi(
  mac: string,
  maxAttempts = 8,
): Promise<DiscoveredShellyDevice | null> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await new Promise((r) => setTimeout(r, 2200));
    try {
      const res = await api.resolveShellyByMac(mac);
      if (res.found && res.device) {
        return res.device;
      }
    } catch {
      // Le téléphone est encore en train de basculer du hotspot Shelly vers le Wi-Fi de l'agence
    }
  }
  return null;
}
