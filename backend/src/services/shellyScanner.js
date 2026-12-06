/**
 * Shelly Auto-Discovery & MAC-to-IP Resolver (LAN)
 *
 * Permet de découvrir automatiquement tous les modules Shelly (Gen 1, Gen 2, Gen 3, Pro, Plus)
 * présents sur le Wi-Fi de l'agence SANS jamais demander d'adresse IP à l'utilisateur,
 * exactement comme l'application officielle Shelly Smart Control.
 *
 * Fonctionnement :
 *  1. Lit les sous-réseaux locaux actifs (ex: 192.168.1.x) + la table ARP du système (ultra-rapide).
 *  2. Interroge en parallèle `GET http://<ip>/shelly` (supporté nativement et sans mot de passe
 *     par TOUS les firmwares Shelly Gen 1, Gen 2 et Gen 3 en < 100 ms).
 *  3. Enrichit chaque module trouvé avec son modèle exact, son adresse MAC, son mode (relais / volet / compteur)
 *     et son nombre de sorties (O1, O2, O3, O4).
 *  4. Offre `resolveIpByMac(mac)` pour retrouver automatiquement la nouvelle IP d'un Shelly
 *     si le routeur Wi-Fi (DHCP) change son adresse IP plus tard.
 */

const os = require('os');
const axios = require('axios');
const { exec } = require('child_process');

// Cache mémoire MAC (normalisée sans ':') -> dernière IP connue
const macToIpCache = new Map();

function normalizeMac(mac) {
  if (!mac || typeof mac !== 'string') return '';
  return mac.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
}

/**
 * Retourne les sous-réseaux IPv4 locaux (ex: ["192.168.1"]) en donnant priorité au Wi-Fi.
 */
function getLocalSubnets() {
  const nets = os.networkInterfaces();
  const wifiPrefixes = [];
  const otherPrefixes = [];

  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        const parts = net.address.split('.');
        if (parts.length === 4) {
          const prefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
          if (/wi-?fi|wlan/i.test(name)) {
            if (!wifiPrefixes.includes(prefix)) wifiPrefixes.push(prefix);
          } else if (!/vEthernet|WSL|Hyper-V|VirtualBox|VMware/i.test(name)) {
            if (!otherPrefixes.includes(prefix)) otherPrefixes.push(prefix);
          }
        }
      }
    }
  }

  return [...wifiPrefixes, ...otherPrefixes.filter((p) => !wifiPrefixes.includes(p))];
}

/**
 * Lit les adresses IP déjà présentes dans la table ARP de l'OS (réponse quasi-instantanée).
 */
function getArpIps() {
  return new Promise((resolve) => {
    exec('arp -a', { timeout: 1500 }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      const matches = stdout.match(/\b(?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/g) || [];
      const filtered = [...new Set(matches)].filter((ip) => !ip.endsWith('.255') && !ip.endsWith('.0'));
      resolve(filtered);
    });
  });
}

/**
 * Interroge une IP pour vérifier s'il s'agit d'un module Shelly (Gen 1, Gen 2 ou Gen 3).
 * Tous les Shelly exposent `GET /shelly` sans authentification.
 */
async function probeShellyHost(ip, timeoutMs = 650) {
  try {
    const res = await axios.get(`http://${ip}/shelly`, {
      timeout: timeoutMs,
      validateStatus: (s) => s === 200,
    });
    const info = res.data;
    if (!info || typeof info !== 'object') return null;

    // Validation stricte que c'est bien un équipement Shelly
    const mac = normalizeMac(info.mac);
    const isGen2Plus = typeof info.gen === 'number' && info.gen >= 2;
    const isGen1 = Boolean(info.type && (String(info.type).startsWith('SH') || info.fw));
    if (!mac || (!isGen2Plus && !isGen1 && !info.app && !info.model)) {
      return null;
    }

    macToIpCache.set(mac, ip);

    if (isGen2Plus || info.app || info.model) {
      let statusData = {};
      try {
        const stRes = await axios.get(`http://${ip}/rpc/Shelly.GetStatus`, { timeout: 800 });
        statusData = stRes.data || {};
      } catch {}

      const switchKeys = Object.keys(statusData).filter((k) => /^switch:\d+$/.test(k));
      const coverKeys = Object.keys(statusData).filter((k) => /^cover:\d+$/.test(k));
      const emKeys = Object.keys(statusData).filter((k) => /^em\d*:\d+$/.test(k));

      let mode = 'relay';
      let channels = Math.max(1, switchKeys.length || Number(info.num_outputs) || 1);
      if (info.profile === 'cover' || coverKeys.length > 0) {
        mode = 'cover';
        channels = Math.max(1, coverKeys.length);
      } else if (emKeys.length > 0 && switchKeys.length === 0) {
        mode = 'meter';
        channels = 1;
      }

      const baseModel = info.app || info.model || 'Shelly Plus/Pro';
      const friendlyModel = formatFriendlyModel(baseModel, info.model, mode, channels);

      return {
        mac,
        deviceId: info.id || `shelly-${mac.slice(-6).toLowerCase()}`,
        ipAddress: ip,
        generation: Number(info.gen) || 2,
        model: friendlyModel,
        rawModel: info.model || info.app || 'Shelly',
        name: info.name || null,
        mode,
        channels,
      };
    }

    // Shelly Gen 1 (ex: Shelly 1 v3 SHSW-1, Shelly 2.5 SHSW-25, Shelly EM SHEM, Shelly 3EM SHEM-3)
    let statusData = {};
    try {
      const stRes = await axios.get(`http://${ip}/status`, { timeout: 800 });
      statusData = stRes.data || {};
    } catch {}

    const hasRollers =
      info.mode === 'roller' ||
      (Number(info.num_rollers) > 0 && info.mode === 'roller') ||
      (Array.isArray(statusData.rollers) && statusData.rollers.length > 0);
    const relaysCount = Array.isArray(statusData.relays)
      ? statusData.relays.length
      : Number(info.num_outputs) || 1;
    const emetersCount = Array.isArray(statusData.emeters)
      ? statusData.emeters.length
      : Number(info.num_emeters) || 0;

    let mode = 'relay';
    let channels = Math.max(1, relaysCount);
    if (hasRollers) {
      mode = 'cover';
      channels = 1;
    } else if (emetersCount > 0 && relaysCount === 0) {
      mode = 'meter';
      channels = 1;
    }

    const friendlyModel = formatGen1Model(info.type, mode, channels, emetersCount);

    return {
      mac,
      deviceId: `${String(info.type || 'shelly').toLowerCase()}-${mac.slice(-6).toLowerCase()}`,
      ipAddress: ip,
      generation: 1,
      model: friendlyModel,
      rawModel: info.type || 'Shelly Gen1',
      name: null,
      mode,
      channels,
    };
  } catch {
    return null;
  }
}

function formatGen1Model(typeCode, mode, channels, emetersCount) {
  const t = String(typeCode || '').toUpperCase();
  if (t === 'SHSW-25') return mode === 'cover' ? 'Shelly 2.5 (Volet / Rideau)' : 'Shelly 2.5 (2 sorties O1/O2)';
  if (t === 'SHSW-1') return 'Shelly 1 v3';
  if (t === 'SHSW-PM') return 'Shelly 1PM';
  if (t === 'SHSW-L') return 'Shelly 1L';
  if (t === 'SHSW-21') return 'Shelly 2';
  if (t === 'SHPLG-S' || t === 'SHPLG2-1') return 'Shelly Plug';
  if (t === 'SHEM-3' || emetersCount >= 3) return 'Shelly 3EM (Compteur)';
  if (t === 'SHEM' || emetersCount >= 1) return 'Shelly EM (Compteur)';
  if (t === 'SHDM-1' || t === 'SHDM-2') return 'Shelly Dimmer';
  return channels > 1 ? `Shelly (${channels} sorties)` : 'Shelly 1';
}

function formatFriendlyModel(app, modelCode, mode, channels) {
  const a = String(app || '').toLowerCase();
  let base = app || modelCode || 'Shelly';
  if (a.includes('plus2pm')) base = 'Shelly Plus 2PM';
  else if (a.includes('plus1pm')) base = 'Shelly Plus 1PM';
  else if (a.includes('plus1')) base = 'Shelly Plus 1';
  else if (a.includes('pro4pm')) base = 'Shelly Pro 4PM';
  else if (a.includes('pro3em')) base = 'Shelly Pro 3EM';
  else if (a.includes('pro2pm')) base = 'Shelly Pro 2PM';
  else if (a.includes('pro1pm')) base = 'Shelly Pro 1PM';
  else if (a.includes('mini1pm')) base = 'Shelly 1PM Mini';
  else if (a.includes('mini1')) base = 'Shelly 1 Mini';
  else if (a.includes('2pm')) base = 'Shelly 2PM';

  if (mode === 'cover') return `${base} (Volet / Rideau)`;
  if (mode === 'meter') return `${base} (Compteur)`;
  if (channels > 1) return `${base} (${channels} sorties)`;
  return base;
}

/**
 * Scanne l'ensemble du réseau local (ARP + sous-réseaux /24) pour trouver tous les modules Shelly.
 */
async function scanLocalNetwork(extraSubnets = []) {
  const subnets = [...new Set([...getLocalSubnets(), ...extraSubnets.filter(Boolean)])];
  const arpIps = await getArpIps();

  const candidateIps = new Set(arpIps);
  for (const prefix of subnets.slice(0, 2)) {
    for (let i = 1; i <= 254; i++) {
      candidateIps.add(`${prefix}.${i}`);
    }
  }

  const allIps = Array.from(candidateIps);
  const foundByMac = new Map();
  const batchSize = 64;

  for (let i = 0; i < allIps.length; i += batchSize) {
    const batch = allIps.slice(i, i + batchSize);
    const results = await Promise.all(batch.map((ip) => probeShellyHost(ip, 650)));
    for (const item of results) {
      if (item && item.mac && !foundByMac.has(item.mac)) {
        foundByMac.set(item.mac, item);
      }
    }
  }

  return Array.from(foundByMac.values());
}

/**
 * Retrouve automatiquement l'adresse IP actuelle d'un Shelly à partir de son adresse MAC
 * (utile après appairage Wi-Fi AP ou après un changement d'IP DHCP du routeur).
 */
async function resolveIpByMac(mac) {
  const norm = normalizeMac(mac);
  if (!norm) return null;

  // 1. Tester le cache mémoire en premier
  const cachedIp = macToIpCache.get(norm);
  if (cachedIp) {
    const check = await probeShellyHost(cachedIp, 800);
    if (check && check.mac === norm) return check;
  }

  // 2. Tester rapidement les IP de la table ARP (0.4s)
  const arpIps = await getArpIps();
  if (arpIps.length > 0) {
    const arpChecks = await Promise.all(arpIps.map((ip) => probeShellyHost(ip, 650)));
    const match = arpChecks.find((c) => c && c.mac === norm);
    if (match) return match;
  }

  // 3. Balayage complet du sous-réseau Wi-Fi
  const all = await scanLocalNetwork();
  return all.find((c) => c.mac === norm) || null;
}

module.exports = {
  normalizeMac,
  probeShellyHost,
  scanLocalNetwork,
  resolveIpByMac,
  getLocalSubnets,
};
