/**
 * Shelly Client — Mode Réel Multi-Modèles (Gen 1 + Gen 2/Gen 3)
 *
 * Supporte automatiquement :
 *  - Relais 1 canal   : Shelly 1, Shelly 1 v3, Shelly 1PM, Plus 1, Plus 1PM, Pro 1
 *  - Relais multi-ch. : Shelly 2.5 (O1/O2), Plus 2PM (O1/O2), Pro 2, Pro 4PM (O1..O4)
 *  - Volets / Rideaux : Shelly 2.5 (mode roller), Plus 2PM / Pro 2PM (mode cover)
 *      → Gen 1 : GET /roller/0?go=open|close|stop
 *      → Gen 2 : GET /rpc/Cover.Open|Close|Stop?id=0
 *  - Compteurs        : Shelly EM, Shelly 3EM, Pro 3EM, Pro EM
 */

const axios = require('axios');

function isLocalAddress(id) {
  if (!id || typeof id !== 'string') return false;
  const cleaned = id.trim();
  if (cleaned === 'localhost' || cleaned.startsWith('localhost:')) return true;
  return /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)(:[0-9]{1,5})?$/.test(cleaned);
}

const COVER_CATEGORIES = new Set(['SHUTTER', 'CURTAIN', 'COVER']);

function isCoverCategory(category) {
  return COVER_CATEGORIES.has(String(category || '').toUpperCase());
}

/**
 * Inspecte automatiquement un module Shelly via son IP locale.
 * Détermine : génération (1 ou 2), modèle exact, nombre de canaux, mode (relay / cover / meter).
 */
async function testConnection(ip, channel = 0) {
  const startTime = Date.now();

  // 1. Essayer Shelly Gen 2 / Gen 3 en premier (/rpc/Shelly.GetDeviceInfo + GetConfig)
  try {
    const infoRes = await axios.get(`http://${ip}/rpc/Shelly.GetDeviceInfo`, { timeout: 2500 });
    const info = infoRes.data || {};
    if (info && (info.id || info.model || info.gen)) {
      const latencyMs = Date.now() - startTime;
      let statusData = {};
      try {
        const stRes = await axios.get(`http://${ip}/rpc/Shelly.GetStatus`, { timeout: 2500 });
        statusData = stRes.data || {};
      } catch {}

      const profile = info.profile || null; // ex: "switch" ou "cover" sur Plus 2PM / Pro 2PM
      const switchKeys = Object.keys(statusData).filter((k) => /^switch:\d+$/.test(k));
      const coverKeys = Object.keys(statusData).filter((k) => /^cover:\d+$/.test(k));
      const emKeys = Object.keys(statusData).filter((k) => /^em\d*:\d+$/.test(k));

      let mode = 'relay';
      let channels = Math.max(1, switchKeys.length);

      if (profile === 'cover' || coverKeys.length > 0) {
        mode = 'cover';
        channels = Math.max(1, coverKeys.length);
      } else if (emKeys.length > 0 && switchKeys.length === 0) {
        mode = 'meter';
        channels = 1;
      }

      const appName = info.app || info.model || 'Shelly Gen2/3';
      const label =
        mode === 'cover'
          ? `${appName} (Volet / Rideau)`
          : mode === 'meter'
            ? `${appName} (Compteur)`
            : channels > 1
              ? `${appName} (${channels} sorties)`
              : appName;

      return {
        success: true,
        online: true,
        latencyMs,
        generation: Number(info.gen) || 2,
        model: label,
        mode,
        channels,
        mac: info.mac || null,
        rawStatus: statusData,
      };
    }
  } catch {
    // Repli vers Shelly Gen 1
  }

  // 2. Essayer Shelly Gen 1 (/shelly + /status)
  try {
    const [statusRes, infoRes] = await Promise.all([
      axios.get(`http://${ip}/status`, { timeout: 3000 }),
      axios.get(`http://${ip}/shelly`, { timeout: 2500 }).catch(() => ({ data: {} })),
    ]);
    const latencyMs = Date.now() - startTime;
    const data = statusRes.data || {};
    const shellyInfo = infoRes.data || {};

    const hasRollers = Array.isArray(data.rollers) && data.rollers.length > 0;
    const relaysCount = Array.isArray(data.relays) ? data.relays.length : 0;
    const emetersCount = Array.isArray(data.emeters) ? data.emeters.length : 0;

    let mode = 'relay';
    let channels = Math.max(1, relaysCount);
    if (hasRollers || shellyInfo.mode === 'roller') {
      mode = 'cover';
      channels = 1;
    } else if (emetersCount > 0 && relaysCount === 0) {
      mode = 'meter';
      channels = 1;
    }

    const typeCode = shellyInfo.type || '';
    let model = 'Shelly';
    if (typeCode === 'SHSW-25' || (relaysCount === 2 && data.meters)) {
      model = mode === 'cover' ? 'Shelly 2.5 (Mode Volet / Rideau)' : 'Shelly 2.5 (2 sorties O1/O2)';
    } else if (typeCode === 'SHSW-1') {
      model = 'Shelly 1 v3 (Contact sec 16A)';
    } else if (typeCode === 'SHSW-PM') {
      model = 'Shelly 1PM (Relais + Mesure)';
    } else if (emetersCount >= 3 || typeCode === 'SHEM-3') {
      model = 'Shelly 3EM (Compteur triphasé)';
    } else if (emetersCount >= 1 || typeCode === 'SHEM') {
      model = 'Shelly EM (Compteur monophasé)';
    } else if (relaysCount > 1) {
      model = `Shelly (${relaysCount} relais)`;
    } else if (data.meters) {
      model = 'Shelly 1PM';
    } else {
      model = 'Shelly 1 (Contact sec)';
    }

    return {
      success: true,
      online: true,
      latencyMs,
      generation: 1,
      model,
      mode,
      channels,
      mac: shellyInfo.mac || data.mac || null,
      rawStatus: data,
    };
  } catch (err) {
    return {
      success: false,
      online: false,
      error: `Impossible de contacter ${ip} (${err.message}). Vérifiez que le Shelly est alimenté et sur le même Wi-Fi.`,
    };
  }
}

/**
 * Récupère l'état (ON/OFF ou Ouvert/Fermé) et la puissance instantanée en Watts + kWh cumulé.
 */
async function getStatus(shellyIdOrIp, channel = 0, options = {}) {
  const isCover = isCoverCategory(options.category);

  if (isLocalAddress(shellyIdOrIp)) {
    // 1a. Gen 1 (/status)
    try {
      const res = await axios.get(`http://${shellyIdOrIp}/status`, { timeout: 3000 });
      const data = res.data;

      if (data && (data.relays || data.rollers || data.emeters || data.meters)) {
        if (Array.isArray(data.rollers) && data.rollers.length > 0) {
          const roller = data.rollers[channel] || data.rollers[0];
          const pos = typeof roller.current_pos === 'number' ? roller.current_pos : null;
          const isOpen = pos !== null ? pos > 10 : roller.state === 'open' || roller.last_direction === 'open';
          const watts = Number(roller.power) || 0;
          return { success: true, isOn: isOpen, watts, coverState: roller.state, position: pos, data };
        }

        const relay = data.relays?.[channel] ?? data.relays?.[0];
        const isOn = relay ? Boolean(relay.ison) : true;

        let watts = 0;
        if (typeof data.total_power === 'number' && !data.relays?.[1]) {
          watts = data.total_power;
        } else if (Array.isArray(data.emeters) && data.emeters.length > 0) {
          watts = data.emeters.reduce((acc, m) => acc + (Number(m.power) || 0), 0);
        } else if (data.meters?.[channel]?.power !== undefined) {
          watts = data.meters[channel].power;
        } else if (data.meters?.[0]?.power !== undefined) {
          watts = data.meters[0].power;
        } else if (relay && typeof relay.power === 'number') {
          watts = relay.power;
        }

        return { success: true, isOn, watts, data };
      }
    } catch {
      // Repli Gen 2 / Gen 3 RPC
    }

    // 1b. Gen 2 / Gen 3 (/rpc/Shelly.GetStatus)
    try {
      const res = await axios.get(`http://${shellyIdOrIp}/rpc/Shelly.GetStatus`, { timeout: 3000 });
      const data = res.data || {};
      const cov = data[`cover:${channel}`] || data['cover:0'];
      const sw = data[`switch:${channel}`] || data['switch:0'];
      const pm = data[`pm1:${channel}`] || data['pm1:0'];
      const em = data['em:0'] || data['em1:0'];

      if (cov && (isCover || !sw)) {
        const pos = typeof cov.current_pos === 'number' ? cov.current_pos : null;
        const isOpen = pos !== null ? pos > 10 : cov.state === 'open' || cov.state === 'opening';
        const watts = typeof cov.apower === 'number' ? cov.apower : 0;
        return { success: true, isOn: isOpen, watts, coverState: cov.state, position: pos, data };
      }

      const isOn = sw ? Boolean(sw.output) : true;
      let watts = 0;
      if (sw && typeof sw.apower === 'number') watts = sw.apower;
      else if (pm && typeof pm.apower === 'number') watts = pm.apower;
      else if (em && typeof em.total_act_power === 'number') watts = em.total_act_power;
      else if (em && typeof em.act_power === 'number') watts = em.act_power;

      return { success: true, isOn, watts, data };
    } catch (err) {
      console.warn(`[Shelly IP ${shellyIdOrIp}] Non joignable : ${err.message}`);
      return { success: false, error: `Module ${shellyIdOrIp} non joignable (${err.message})`, isOn: false, watts: 0 };
    }
  }

  // Shelly Cloud fallback
  if (process.env.SHELLY_AUTH_KEY && process.env.SHELLY_CLOUD_URL) {
    try {
      const res = await axios.post(`${process.env.SHELLY_CLOUD_URL}/device/status`, {
        id: shellyIdOrIp,
        auth_key: process.env.SHELLY_AUTH_KEY,
      }, { timeout: 4000 });
      const data = res.data?.data?.device_status;
      return {
        success: true,
        isOn: Boolean(data?.relays?.[channel]?.ison),
        watts: data?.meters?.[channel]?.power || 0,
        data,
      };
    } catch (err) {
      return { success: false, error: `Erreur Shelly Cloud : ${err.message}`, isOn: false, watts: 0 };
    }
  }

  return { success: false, error: `Aucune liaison réseau pour ${shellyIdOrIp}`, isOn: false, watts: 0 };
}

/**
 * Pilote un Volet ou Rideau (Shelly 2.5 mode roller / Plus 2PM mode cover)
 * @param {string} ip
 * @param {'open'|'close'|'stop'} command
 * @param {number} channel
 */
async function controlCover(ip, command, channel = 0) {
  if (!isLocalAddress(ip)) {
    return { success: false, error: `Adresse IP invalide pour le volet/rideau (${ip})` };
  }

  const cmd = ['open', 'close', 'stop'].includes(command) ? command : 'stop';

  // 1. Essayer Gen 1 : GET /roller/0?go=open|close|stop
  try {
    const url = `http://${ip}/roller/${channel}?go=${cmd}`;
    console.log(`[Shelly Cover Gen1] ${url}`);
    await axios.get(url, { timeout: 1600 });
    return { success: true, isOn: cmd === 'open', watts: cmd === 'stop' ? 0 : 120 };
  } catch {
    // 2. Repli Gen 2 / Gen 3 : GET /rpc/Cover.Open|Close|Stop?id=0
    try {
      const method = cmd === 'open' ? 'Cover.Open' : cmd === 'close' ? 'Cover.Close' : 'Cover.Stop';
      const rpcUrl = `http://${ip}/rpc/${method}?id=${channel}`;
      console.log(`[Shelly Cover Gen2] ${rpcUrl}`);
      await axios.get(rpcUrl, { timeout: 1600 });
      return { success: true, isOn: cmd === 'open', watts: cmd === 'stop' ? 0 : 120 };
    } catch (err) {
      return {
        success: false,
        error: `Impossible de commander le volet/rideau (${err.message}).`,
      };
    }
  }
}

/**
 * Envoie l'ordre ON / OFF (ou open / close / stop pour volet/rideau) au Shelly physique
 */
async function control(shellyIdOrIp, turnOnOrAction, channel = 0, options = {}) {
  const isCover = isCoverCategory(options.category);

  // Routage dédié aux Volets / Rideaux (O1/O2 avec verrouillage moteur)
  if (isCover || ['open', 'close', 'stop'].includes(String(turnOnOrAction))) {
    const coverCmd =
      turnOnOrAction === 'open' || turnOnOrAction === true
        ? 'open'
        : turnOnOrAction === 'close' || turnOnOrAction === false
          ? 'close'
          : 'stop';
    return controlCover(shellyIdOrIp, coverCmd, channel);
  }

  const turnOn = Boolean(turnOnOrAction);
  const action = turnOn ? 'on' : 'off';

  // 1. IP Locale directe (Shelly Gen 1 ou Gen 2/3 RPC)
  if (isLocalAddress(shellyIdOrIp)) {
    try {
      const url = `http://${shellyIdOrIp}/relay/${channel}?turn=${action}`;
      console.log(`[Shelly Gen1] ${url}`);
      const res = await axios.get(url, { timeout: 1600 });
      const isOn = res.data.ison !== undefined ? Boolean(res.data.ison) : turnOn;
      getStatus(shellyIdOrIp, channel).catch(() => {});
      return { success: true, isOn, watts: isOn ? 60 : 0 };
    } catch {
      try {
        const rpcUrl = `http://${shellyIdOrIp}/rpc/Switch.Set?id=${channel}&on=${turnOn ? 'true' : 'false'}`;
        console.log(`[Shelly Gen2] ${rpcUrl}`);
        await axios.get(rpcUrl, { timeout: 1600 });
        getStatus(shellyIdOrIp, channel).catch(() => {});
        return { success: true, isOn: turnOn, watts: turnOn ? 60 : 0 };
      } catch (err) {
        console.error(`[Shelly Réel] Échec de transmission à ${shellyIdOrIp}: ${err.message}`);
        return {
          success: false,
          error: `Module Shelly hors ligne (${err.message})`,
        };
      }
    }
  }

  // 2. Shelly Cloud
  if (process.env.SHELLY_AUTH_KEY && process.env.SHELLY_CLOUD_URL) {
    try {
      const res = await axios.post(`${process.env.SHELLY_CLOUD_URL}/device/relay/control`, {
        id: shellyIdOrIp,
        auth_key: process.env.SHELLY_AUTH_KEY,
        turn: action,
        channel,
      }, { timeout: 5000 });
      return { success: true, data: res.data };
    } catch (err) {
      return { success: false, error: `Erreur Cloud: ${err.message}` };
    }
  }

  return { success: false, error: `Identifiant ou IP invalide (${shellyIdOrIp})` };
}

async function controlGroup(shellyIds, turnOn) {
  return Promise.all(shellyIds.map((id) => control(id, turnOn)));
}

/**
 * Résout la configuration du broker MQTT à injecter automatiquement dans les relais Shelly.
 * Remplace intelligemment `127.0.0.1` / `localhost` par l'IP LAN réelle du serveur pour que
 * les Shelly sur le Wi-Fi puissent joindre le broker du premier coup sans erreur.
 */
function getMqttProvisionConfig(localIpFallback) {
  const explicitHost = (process.env.MQTT_PUBLIC_HOST || '').trim();
  const rawUrl = (process.env.MQTT_URL || '').trim();

  let server = explicitHost;
  if (!server && rawUrl) {
    try {
      const normalized = rawUrl.includes('://') ? rawUrl : `mqtt://${rawUrl}`;
      const u = new URL(normalized);
      let host = u.hostname;
      const port = u.port || (u.protocol === 'mqtts:' ? '8883' : '1883');
      if ((host === '127.0.0.1' || host === 'localhost') && localIpFallback && localIpFallback !== '127.0.0.1') {
        host = localIpFallback;
      }
      server = `${host}:${port}`;
    } catch {}
  }

  if (!server) {
    return { enabled: false, server: null, user: null, pass: null };
  }

  return {
    enabled: true,
    server,
    user: (process.env.MQTT_USER || '').trim() || null,
    pass: (process.env.MQTT_PASS || '').trim() || null,
  };
}

/**
 * Active et configure automatiquement MQTT sur un module Shelly (Gen 1 ou Gen 2/3) via son IP locale.
 * Idempotent : vérifie d'abord si la configuration est déjà active pour éviter tout redémarrage inutile.
 */
async function provisionMqttOnShelly(ip, macHint, localIpFallback) {
  if (!isLocalAddress(ip)) return { success: false, skipped: true };
  const cfg = getMqttProvisionConfig(localIpFallback);
  if (!cfg.enabled || !cfg.server) return { success: false, skipped: true };

  const cleanMac = String(macHint || '')
    .replace(/[^A-Fa-f0-9]/g, '')
    .toLowerCase();
  const stdPrefix = cleanMac ? `shellies/${cleanMac}` : undefined;

  // 1. Essayer Shelly Gen 2 / Gen 3 / Pro (`MQTT.GetConfig` → `MQTT.SetConfig`)
  try {
    const curRes = await axios.get(`http://${ip}/rpc/MQTT.GetConfig`, { timeout: 2200 });
    const cur = curRes.data || {};
    const desiredPrefix = stdPrefix || cur.topic_prefix || undefined;

    if (
      cur.enable === true &&
      cur.server === cfg.server &&
      (!desiredPrefix || cur.topic_prefix === desiredPrefix) &&
      (cfg.user || '') === (cur.user || '')
    ) {
      return {
        success: true,
        alreadyConfigured: true,
        generation: 2,
        topicPrefix: cur.topic_prefix,
      };
    }

    const nextConfig = {
      enable: true,
      server: cfg.server,
      rpc_ntf: true,
      status_ntf: true,
    };
    if (desiredPrefix) nextConfig.topic_prefix = desiredPrefix;
    if (cfg.user) nextConfig.user = cfg.user;
    if (cfg.pass) nextConfig.pass = cfg.pass;

    await axios.post(
      `http://${ip}/rpc`,
      { id: 1, method: 'MQTT.SetConfig', params: { config: nextConfig } },
      { timeout: 3000 }
    );
    await axios
      .post(`http://${ip}/rpc`, { id: 2, method: 'Shelly.Reboot', params: { delay_ms: 500 } }, { timeout: 2000 })
      .catch(() => {});

    console.log(`[Shelly MQTT Auto-Config] Gen2 ${ip} configuré → ${cfg.server} (${desiredPrefix})`);
    return { success: true, rebooted: true, generation: 2, topicPrefix: desiredPrefix };
  } catch {
    // Repli Gen 1
  }

  // 2. Essayer Shelly Gen 1 (`/settings` → `/settings?mqtt_enable=true...` + `/reboot`)
  try {
    const setRes = await axios.get(`http://${ip}/settings`, { timeout: 2500 });
    const curMqtt = setRes.data?.mqtt || {};

    if (
      curMqtt.enable === true &&
      curMqtt.server === cfg.server &&
      (cfg.user || '') === (curMqtt.user || '')
    ) {
      return {
        success: true,
        alreadyConfigured: true,
        generation: 1,
        topicPrefix: curMqtt.id ? `shellies/${curMqtt.id}` : stdPrefix,
      };
    }

    const params = new URLSearchParams();
    params.set('mqtt_enable', 'true');
    params.set('mqtt_server', cfg.server);
    if (cleanMac) params.set('mqtt_id', cleanMac);
    if (cfg.user) params.set('mqtt_user', cfg.user);
    if (cfg.pass) params.set('mqtt_pass', cfg.pass);
    params.set('mqtt_update_period', '30');

    await axios.get(`http://${ip}/settings?${params.toString()}`, { timeout: 3000 });
    await axios.get(`http://${ip}/reboot`, { timeout: 2000 }).catch(() => {});

    console.log(`[Shelly MQTT Auto-Config] Gen1 ${ip} configuré → ${cfg.server} (shellies/${cleanMac || curMqtt.id})`);
    return {
      success: true,
      rebooted: true,
      generation: 1,
      topicPrefix: cleanMac ? `shellies/${cleanMac}` : undefined,
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

module.exports = {
  getStatus,
  control,
  controlCover,
  testConnection,
  controlGroup,
  isCoverCategory,
  getMqttProvisionConfig,
  provisionMqttOnShelly,
};
