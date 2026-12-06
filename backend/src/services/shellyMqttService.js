/**
 * Service MQTT Universel Shelly (Gen 1 + Gen 2 / Gen 3 / Pro + Volets/Rideaux + Multi-Canaux)
 *
 * Conforme aux structures de topics Shelly & TestMQTT :
 *  1. Shelly Gen 1 (`Shelly 1`, `Shelly 1 v3`, `Shelly 1PM`, `Shelly 2.5`, `EM`, `3EM`) :
 *     - État      : `shellies/<id>/relay/<i>`, `.../power`, `.../energy`, `.../input/<i>`,
 *                   `shellies/<id>/roller/<i>`, `.../voltage`, `.../temperature`, `shellies/<id>/online`, `shellies/announce`
 *     - Commande  : `shellies/<id>/relay/<i>/command` (`on` | `off` | `toggle`)
 *                   `shellies/<id>/roller/<i>/command` (`open` | `close` | `stop`)
 *  2. Shelly Gen 2 / Gen 3 / Pro (`Plus 1`, `Plus 1PM`, `Plus 2PM`, `Pro 2`, `Pro 4PM`, `Pro 3EM`) :
 *     - Compatible à la fois avec le préfixe standardisé `shellies/<mac>` ET le préfixe d'usine `<model>-<mac>`
 *     - État      : `<prefix>/status/<component>` (`switch:N`, `input:N`, `cover:N`, `pm1:N`, `em:0`, `emdata:0`)
 *                   `<prefix>/events/rpc` (`NotifyStatus` / `NotifyFullStatus`), `<prefix>/online`
 *     - Commande  : `<prefix>/rpc` (`Switch.Set`, `Cover.Open`, `Cover.Close`, `Cover.Stop`)
 *
 * Alimente en temps réel :
 *  - Base Prisma (`Device`, `EnergyRecord`)
 *  - Archive Télémétrie 31 colonnes (`shellyArchiveService`)
 *  - WebSocket (`device:updated`, `energy:live`) vers l'agence concernée uniquement (isolation multi-tenant stricte)
 */

const mqtt = require('mqtt');
const crypto = require('crypto');
const shellyArchive = require('./shellyArchiveService');

const REPLY_TOPIC = `green-agency/${crypto.randomBytes(4).toString('hex')}/rpc-reply`;
const PERSIST_ENERGY_MIN_MS = 60_000;
const EMIT_MIN_INTERVAL_MS = 350;
const RPC_TIMEOUT_MS = 4_000;

let client = null;
let ioRef = null;
let prismaRef = null;
let ruleEngineRef = null;
let brokerConnected = false;
let brokerUrlConfigured = null;
let hasLoggedOfflineNotice = false;

/**
 * Index en mémoire :
 *  - macRegistry : MAC normalisée (ex: "8C4F008FE980") → Array<DeviceEntry> (un par canal enregistré)
 *  - idRegistry  : device.id Prisma → DeviceEntry
 *  - livePrefix  : MAC normalisée → { prefix, generation, online, lastSeenAt }
 */
const macRegistry = new Map();
const idRegistry = new Map();
const livePrefix = new Map();
const pendingRpc = new Map();
let rpcSeq = 1;

function publicDevice(d) {
  const { ipAddress, ...safe } = d;
  return safe;
}

function inferGenerationFromModel(model) {
  const m = String(model || '').toLowerCase();
  if (!m) return null;
  if (m.includes('plus') || m.includes('pro') || m.includes('gen3') || m.includes('gen2')) return 2;
  if (m.includes('1 v3') || m.includes('2.5') || m.includes('shsw') || m.includes('shem')) return 1;
  return null;
}

/**
 * Recharge les équipements enregistrés en base ainsi que leurs préfixes MQTT déjà appris.
 */
async function refreshRegistry() {
  if (!prismaRef) return;
  const [devices, states] = await Promise.all([
    prismaRef.device.findMany({
      select: {
        id: true,
        name: true,
        deviceId: true,
        ipAddress: true,
        agencyId: true,
        channel: true,
        category: true,
        model: true,
        isOn: true,
        powerWatts: true,
        isOnline: true,
        isCritical: true,
      },
    }),
    prismaRef.shellyChannelState
      .findMany({
        where: { mqttPrefix: { not: null } },
        select: { shellyMac: true, mqttPrefix: true, generation: true },
      })
      .catch(() => []),
  ]);

  for (const st of states) {
    if (st.shellyMac && st.mqttPrefix && !livePrefix.has(st.shellyMac)) {
      livePrefix.set(st.shellyMac, {
        prefix: st.mqttPrefix,
        generation: st.generation || 2,
        online: false,
        lastSeenAt: 0,
      });
    }
  }

  const nextMacMap = new Map();
  const nextIdMap = new Map();

  for (const d of devices) {
    const prev = idRegistry.get(d.id);
    const mac = shellyArchive.normalizeShellyMac(d.deviceId);
    const entry = {
      ...d,
      mac,
      lastPersist: prev?.lastPersist ?? 0,
      lastEmit: prev?.lastEmit ?? 0,
    };
    nextIdMap.set(d.id, entry);
    if (mac) {
      if (!nextMacMap.has(mac)) nextMacMap.set(mac, []);
      nextMacMap.get(mac).push(entry);
    }
  }

  macRegistry.clear();
  for (const [k, v] of nextMacMap) macRegistry.set(k, v);

  idRegistry.clear();
  for (const [k, v] of nextIdMap) idRegistry.set(k, v);
}

async function registerDevice() {
  await refreshRegistry();
  if (client?.connected) {
    client.publish('shellies/command', 'update');
  }
}

/**
 * Découpe un topic MQTT Shelly entrant pour identifier :
 *  - `prefix` exact utilisé par le module (ex: `shellies/shellyswitch25-E8DB84AA1122` ou `shellyplus2pm-a8032abe1234`)
 *  - `mac` normalisée (12 hex majuscules)
 *  - `tail` (reste du chemin après le préfixe, ex: `status/switch:0` ou `relay/0/power`)
 */
function parseIncomingTopic(topic) {
  const parts = topic.split('/');
  if (parts.length < 2) return null;

  if (parts[0] === 'shellies') {
    if (parts[1] === 'announce') {
      return { isAnnounce: true, prefix: 'shellies', mac: '', tail: ['announce'] };
    }
    if (parts[1] === 'command') return null;
    const devToken = parts[1];
    const mac = shellyArchive.normalizeShellyMac(devToken);
    return {
      isAnnounce: false,
      prefix: `shellies/${devToken}`,
      mac,
      tail: parts.slice(2),
    };
  }

  // Préfixe direct Gen 2 / Gen 3 / Pro (ex: `shellyplus2pm-a8032abe1234/status/switch:0`)
  const devToken = parts[0];
  const mac = shellyArchive.normalizeShellyMac(devToken);
  return {
    isAnnounce: false,
    prefix: devToken,
    mac,
    tail: parts.slice(1),
  };
}

function rememberLivePrefix(mac, prefix, generation) {
  if (!mac || !prefix) return;
  const prev = livePrefix.get(mac);
  livePrefix.set(mac, {
    prefix,
    generation: generation || prev?.generation || 2,
    online: true,
    lastSeenAt: Date.now(),
  });
}

/**
 * Applique les métriques reçues d'un canal Shelly vers Prisma + Socket.IO + Archive 31 colonnes.
 */
async function applyChannelTelemetry(mac, channelNumber, metrics, meta = {}) {
  const entries = macRegistry.get(mac);
  if (!entries || entries.length === 0) return;

  // Cibler le(s) équipement(s) correspondant à ce canal (ou tous si métrique globale comme température/tension)
  const targets =
    channelNumber === null || channelNumber === undefined
      ? entries
      : entries.filter((e) => Number(e.channel) === Number(channelNumber));

  if (targets.length === 0) return;
  const now = Date.now();

  for (const dev of targets) {
    const prevIsOn = dev.isOn;
    const dbPatch = { isOnline: true };

    if (typeof metrics.output === 'boolean') {
      dbPatch.isOn = metrics.output;
      dev.isOn = metrics.output;
    }
    if (typeof metrics.activePowerW === 'number') {
      dbPatch.powerWatts = metrics.activePowerW;
      dev.powerWatts = metrics.activePowerW;
    }
    dev.isOnline = true;

    if (now - dev.lastEmit >= EMIT_MIN_INTERVAL_MS || dbPatch.isOn !== undefined) {
      dev.lastEmit = now;
      try {
        const updated = await prismaRef.device.update({
          where: { id: dev.id },
          data: dbPatch,
        });
        ioRef?.to(`agency:${dev.agencyId}`).emit('device:updated', publicDevice(updated));
        if (typeof metrics.activePowerW === 'number' || typeof metrics.energyWh === 'number') {
          ioRef?.to(`agency:${dev.agencyId}`).emit('energy:live', {
            deviceId: dev.id,
            watts: metrics.activePowerW ?? updated.powerWatts,
            kwhTotal: typeof metrics.energyWh === 'number' ? metrics.energyWh / 1000 : undefined,
            at: new Date(now).toISOString(),
          });
        }
      } catch {}
    }

    // Persistance périodique EnergyRecord (pour les graphiques de facturation Énergie)
    if (typeof metrics.activePowerW === 'number' && now - dev.lastPersist >= PERSIST_ENERGY_MIN_MS) {
      dev.lastPersist = now;
      const kwhTotal = typeof metrics.energyWh === 'number' ? metrics.energyWh / 1000 : 0;
      await prismaRef.energyRecord
        .create({
          data: { deviceId: dev.id, watts: metrics.activePowerW, kwhTotal },
        })
        .catch(() => {});
    }

    // Archivage 31 colonnes + anti-saturation
    await shellyArchive.recordTelemetry(dev, metrics, {
      channelNumber: dev.channel,
      shellyMac: mac,
      mqttPrefix: meta.prefix,
      generation: meta.generation,
      source: 'mqtt',
      dataQualityStatus: 'valid',
    });

    // Déclencher le moteur de scénarios si l'état ON/OFF a changé (ex: interrupteur mural physique)
    if (typeof metrics.output === 'boolean' && prevIsOn !== metrics.output && ruleEngineRef?.emit) {
      ruleEngineRef.emit('device.state_changed', {
        agencyId: dev.agencyId,
        deviceId: dev.id,
        isOn: metrics.output,
      });
    }
  }
}

async function markDeviceOnlineState(mac, online, prefix) {
  const prev = livePrefix.get(mac);
  if (prev || prefix) {
    livePrefix.set(mac, {
      prefix: prefix || prev?.prefix,
      generation: prev?.generation || 2,
      online,
      lastSeenAt: Date.now(),
    });
  }

  const entries = macRegistry.get(mac);
  if (!entries || entries.length === 0) return;

  for (const dev of entries) {
    dev.isOnline = online;
    try {
      const updated = await prismaRef.device.update({
        where: { id: dev.id },
        data: online ? { isOnline: true } : { isOnline: false, powerWatts: 0 },
      });
      ioRef?.to(`agency:${dev.agencyId}`).emit('device:updated', publicDevice(updated));

      await shellyArchive.recordTelemetry(
        dev,
        online ? {} : { activePowerW: 0 },
        {
          channelNumber: dev.channel,
          shellyMac: mac,
          mqttPrefix: prefix || prev?.prefix,
          source: 'mqtt',
          dataQualityStatus: online ? 'valid' : 'offline',
        }
      );
    } catch {}
  }
}

/**
 * Extrait les métriques d'un composant Gen 2 / Gen 3 (`switch:0`, `input:0`, `cover:0`, `pm1:0`, `em:0`, `emdata:0`).
 */
function parseGen2Component(component, payload) {
  if (!payload || typeof payload !== 'object') return null;
  const idxMatch = component.match(/:(\d+)$/);
  const channel = idxMatch ? Number(idxMatch[1]) : 0;
  const m = { generation: 2 };

  if (component.startsWith('switch:')) {
    if (typeof payload.output === 'boolean') m.output = payload.output;
    if (typeof payload.apower === 'number') m.activePowerW = payload.apower;
    if (typeof payload.voltage === 'number') m.voltage = payload.voltage;
    if (typeof payload.current === 'number') m.currentAmp = payload.current;
    if (typeof payload.freq === 'number') m.frequencyHz = payload.freq;
    if (typeof payload.pf === 'number') m.powerFactor = payload.pf;
    if (typeof payload.aenergy?.total === 'number') m.energyWh = payload.aenergy.total;
    if (typeof payload.ret_aenergy?.total === 'number') m.returnedEnergyWh = payload.ret_aenergy.total;
    if (typeof payload.temperature?.tC === 'number') m.temperatureC = payload.temperature.tC;
    return { channel, metrics: m };
  }

  if (component.startsWith('input:')) {
    if (typeof payload.state === 'boolean') m.inputState = payload.state;
    return { channel, metrics: m };
  }

  if (component.startsWith('cover:')) {
    const pos = typeof payload.current_pos === 'number' ? payload.current_pos : null;
    if (pos !== null) m.output = pos > 10;
    else if (typeof payload.state === 'string') {
      if (payload.state === 'open' || payload.state === 'opening') m.output = true;
      else if (payload.state === 'closed' || payload.state === 'closing') m.output = false;
    }
    if (typeof payload.apower === 'number') m.activePowerW = payload.apower;
    if (typeof payload.voltage === 'number') m.voltage = payload.voltage;
    if (typeof payload.current === 'number') m.currentAmp = payload.current;
    if (typeof payload.freq === 'number') m.frequencyHz = payload.freq;
    if (typeof payload.pf === 'number') m.powerFactor = payload.pf;
    if (typeof payload.aenergy?.total === 'number') m.energyWh = payload.aenergy.total;
    if (typeof payload.temperature?.tC === 'number') m.temperatureC = payload.temperature.tC;
    return { channel, metrics: m };
  }

  if (component.startsWith('pm1:') || component.startsWith('em:') || component.startsWith('em1:')) {
    if (typeof payload.apower === 'number') m.activePowerW = payload.apower;
    else if (typeof payload.total_act_power === 'number') m.activePowerW = payload.total_act_power;
    else if (typeof payload.act_power === 'number') m.activePowerW = payload.act_power;
    if (typeof payload.total_aprt_power === 'number') m.apparentPowerVa = payload.total_aprt_power;
    if (typeof payload.voltage === 'number') m.voltage = payload.voltage;
    else if (typeof payload.a_voltage === 'number') m.voltage = payload.a_voltage;
    if (typeof payload.current === 'number') m.currentAmp = payload.current;
    else if (typeof payload.total_current === 'number') m.currentAmp = payload.total_current;
    if (typeof payload.freq === 'number') m.frequencyHz = payload.freq;
    if (typeof payload.pf === 'number') m.powerFactor = payload.pf;
    if (typeof payload.aenergy?.total === 'number') m.energyWh = payload.aenergy.total;
    return { channel: component.startsWith('pm1:') ? channel : 0, metrics: m };
  }

  if (component.startsWith('emdata:') || component.startsWith('em1data:')) {
    if (typeof payload.total_act === 'number') m.energyWh = payload.total_act;
    if (typeof payload.total_act_ret === 'number') m.returnedEnergyWh = payload.total_act_ret;
    return { channel: 0, metrics: m };
  }

  return null;
}

async function onMessage(topic, buf) {
  const parsed = parseIncomingTopic(topic);
  if (!parsed) return;

  const text = buf.toString().trim();

  try {
    // ── Annonce globale Gen 1 : `shellies/announce`
    if (parsed.isAnnounce) {
      const info = JSON.parse(text);
      const mac = shellyArchive.normalizeShellyMac(info.mac || info.id);
      if (!mac) return;
      const announcePrefix = info.id ? `shellies/${info.id}` : `shellies/${mac.toLowerCase()}`;
      rememberLivePrefix(mac, announcePrefix, 1);

      const entries = macRegistry.get(mac) || [];
      for (const dev of entries) {
        const patch = { isOnline: true };
        if (info.ip && info.ip !== dev.ipAddress) patch.ipAddress = info.ip;
        await prismaRef.device.update({ where: { id: dev.id }, data: patch }).catch(() => {});
      }
      return;
    }

    const { mac, prefix, tail } = parsed;
    if (!mac || tail.length === 0) return;

    // ── Disponibilité LWT (`online`)
    if (tail.length === 1 && tail[0] === 'online') {
      const online = text === 'true' || text === '1';
      await markDeviceOnlineState(mac, online, prefix);
      return;
    }

    // ── Shelly Gen 2 / Gen 3 : `<prefix>/status/<comp>`
    if (tail[0] === 'status' && tail[1]) {
      rememberLivePrefix(mac, prefix, 2);
      if (!macRegistry.has(mac)) return;
      const component = tail.slice(1).join('/');
      if (!text.startsWith('{')) return;
      const compParsed = parseGen2Component(component, JSON.parse(text));
      if (compParsed) {
        await applyChannelTelemetry(mac, compParsed.channel, compParsed.metrics, {
          prefix,
          generation: 2,
        });
      }
      return;
    }

    // ── Shelly Gen 2 / Gen 3 : `<prefix>/events/rpc` (`NotifyStatus` / `NotifyFullStatus`)
    if (tail[0] === 'events' && tail[1] === 'rpc') {
      rememberLivePrefix(mac, prefix, 2);
      if (!macRegistry.has(mac)) return;
      const msg = JSON.parse(text);
      if ((msg.method === 'NotifyStatus' || msg.method === 'NotifyFullStatus') && msg.params) {
        for (const [component, value] of Object.entries(msg.params)) {
          if (component === 'ts' || !value || typeof value !== 'object') continue;
          const compParsed = parseGen2Component(component, value);
          if (compParsed) {
            await applyChannelTelemetry(mac, compParsed.channel, compParsed.metrics, {
              prefix,
              generation: 2,
            });
          }
        }
      }
      return;
    }

    // ── Shelly Gen 1 : `shellies/<id>/relay/<i>...`, `roller/<i>...`, `input/<i>`, `voltage`, `temperature`, `emeter/<i>/...`
    if (prefix.startsWith('shellies/')) {
      if (tail[tail.length - 1] === 'command') return; // Ignorer nos propres ordres sortants
      rememberLivePrefix(mac, prefix, 1);
      if (!macRegistry.has(mac)) return;

      if (tail[0] === 'relay' && tail[1] !== undefined) {
        const ch = Number(tail[1]) || 0;
        const sub = tail[2];
        if (!sub) {
          await applyChannelTelemetry(mac, ch, { output: text === 'on', generation: 1 }, { prefix, generation: 1 });
        } else if (sub === 'power') {
          await applyChannelTelemetry(mac, ch, { activePowerW: Number(text) || 0, generation: 1 }, { prefix, generation: 1 });
        } else if (sub === 'energy') {
          const wh = (Number(text) || 0) / 60; // Wmin → Wh
          await applyChannelTelemetry(mac, ch, { energyWh: wh, generation: 1 }, { prefix, generation: 1 });
        }
        return;
      }

      if (tail[0] === 'input' && tail[1] !== undefined) {
        const ch = Number(tail[1]) || 0;
        const inputState = text === '1' || text === 'true' || text === 'on';
        await applyChannelTelemetry(mac, ch, { inputState, generation: 1 }, { prefix, generation: 1 });
        return;
      }

      if (tail[0] === 'roller' && tail[1] !== undefined) {
        const ch = Number(tail[1]) || 0;
        const sub = tail[2];
        if (!sub) {
          if (text === 'open' || text === 'close') {
            await applyChannelTelemetry(mac, ch, { output: text === 'open', generation: 1 }, { prefix, generation: 1 });
          }
        } else if (sub === 'pos') {
          const pos = Number(text);
          if (Number.isFinite(pos)) {
            await applyChannelTelemetry(mac, ch, { output: pos > 10, generation: 1 }, { prefix, generation: 1 });
          }
        } else if (sub === 'power') {
          await applyChannelTelemetry(mac, ch, { activePowerW: Number(text) || 0, generation: 1 }, { prefix, generation: 1 });
        } else if (sub === 'energy') {
          await applyChannelTelemetry(mac, ch, { energyWh: (Number(text) || 0) / 60, generation: 1 }, { prefix, generation: 1 });
        }
        return;
      }

      if (tail[0] === 'voltage') {
        const v = Number(text);
        if (Number.isFinite(v)) {
          await applyChannelTelemetry(mac, null, { voltage: v, generation: 1 }, { prefix, generation: 1 });
        }
        return;
      }

      if (tail[0] === 'temperature') {
        const tC = Number(text);
        if (Number.isFinite(tC)) {
          await applyChannelTelemetry(mac, null, { temperatureC: tC, generation: 1 }, { prefix, generation: 1 });
        }
        return;
      }

      if (tail[0] === 'emeter' && tail[1] !== undefined && tail[2]) {
        const ch = Number(tail[1]) || 0;
        const metric = tail[2];
        const val = Number(text);
        if (!Number.isFinite(val)) return;
        const map = {
          power: 'activePowerW',
          voltage: 'voltage',
          current: 'currentAmp',
          pf: 'powerFactor',
          total: 'energyWh',
          total_returned: 'returnedEnergyWh',
        };
        if (map[metric]) {
          await applyChannelTelemetry(mac, ch, { [map[metric]]: val, generation: 1 }, { prefix, generation: 1 });
        }
      }
    }
  } catch (err) {
    // Tolérance aux payloads partiels ou non-JSON
  }
}

function onReply(buf) {
  try {
    const msg = JSON.parse(buf.toString());
    const p = pendingRpc.get(msg.id);
    if (!p) return;
    pendingRpc.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) {
      p.reject(new Error(msg.error.message || 'Erreur RPC Shelly MQTT'));
    } else {
      p.resolve(msg.result);
    }
  } catch {}
}

function rpcCall(prefix, method, params, timeoutMs = RPC_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    if (!client?.connected) return reject(new Error('Broker MQTT non connecté'));
    const id = rpcSeq++;
    const timer = setTimeout(() => {
      pendingRpc.delete(id);
      reject(new Error(`Délai dépassé sur ${prefix}/rpc (${method})`));
    }, timeoutMs);
    pendingRpc.set(id, { resolve, reject, timer });
    client.publish(
      `${prefix}/rpc`,
      JSON.stringify({ id, src: REPLY_TOPIC, method, params }),
      { qos: 1 }
    );
  });
}

function publishAsync(topic, payload) {
  return new Promise((resolve, reject) => {
    if (!client?.connected) return reject(new Error('Broker MQTT non connecté'));
    client.publish(topic, String(payload), { qos: 1 }, (err) => {
      if (err) reject(err);
      else resolve(true);
    });
  });
}

/**
 * Pilote un équipement Shelly (Relais ON/OFF ou Volet/Rideau OPEN/CLOSE/STOP) via MQTT.
 * Fonctionne depuis n'importe où (4G/5G hors agence) dès que le Shelly est relié au broker.
 */
async function controlDevice(device, actionOrBool) {
  if (!client?.connected) {
    return { success: false, error: 'Broker MQTT non connecté' };
  }

  const mac = shellyArchive.normalizeShellyMac(device.deviceId);
  if (!mac) {
    return { success: false, error: 'Identifiant MAC Shelly manquant pour MQTT' };
  }

  const channel = Number(device.channel) || 0;
  const isCover =
    ['SHUTTER', 'CURTAIN', 'COVER'].includes(String(device.category || '').toUpperCase()) ||
    ['open', 'close', 'stop'].includes(String(actionOrBool));

  const learned = livePrefix.get(mac);
  const gen = learned?.generation || inferGenerationFromModel(device.model) || 2;
  const candidatePrefixes = [];
  if (learned?.prefix) candidatePrefixes.push(learned.prefix);
  const defaultStd = `shellies/${mac.toLowerCase()}`;
  if (!candidatePrefixes.includes(defaultStd)) candidatePrefixes.push(defaultStd);

  // ── Cas 1 : Shelly Gen 1 (`Shelly 1 v3`, `Shelly 2.5`, `Shelly 1PM`)
  if (gen === 1) {
    // Sur Gen 1 (pas d'ACK RPC), vérifier que le Shelly a été vu sur MQTT ou qu'aucune IP locale n'est disponible
    if (!learned?.prefix) {
      return { success: false, error: 'Module Shelly Gen 1 non détecté sur le broker MQTT' };
    }
    const prefix = learned.prefix;
    try {
      if (isCover) {
        const cmd =
          actionOrBool === true || actionOrBool === 'open' || actionOrBool === 'on'
            ? 'open'
            : actionOrBool === false || actionOrBool === 'close' || actionOrBool === 'off'
              ? 'close'
              : 'stop';
        await publishAsync(`${prefix}/roller/${channel}/command`, cmd);
        return { success: true, via: 'mqtt-gen1', isOn: cmd === 'open', watts: cmd === 'stop' ? 0 : 120 };
      } else {
        const turnOn = Boolean(actionOrBool);
        await publishAsync(`${prefix}/relay/${channel}/command`, turnOn ? 'on' : 'off');
        return { success: true, via: 'mqtt-gen1', isOn: turnOn, watts: turnOn ? (device.powerWatts || 60) : 0 };
      }
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  // ── Cas 2 : Shelly Gen 2 / Gen 3 / Pro (JSON-RPC avec accusé de réception réel du module)
  for (const prefix of candidatePrefixes) {
    try {
      if (isCover) {
        const method =
          actionOrBool === true || actionOrBool === 'open' || actionOrBool === 'on'
            ? 'Cover.Open'
            : actionOrBool === false || actionOrBool === 'close' || actionOrBool === 'off'
              ? 'Cover.Close'
              : 'Cover.Stop';
        await rpcCall(prefix, method, { id: channel });
        rememberLivePrefix(mac, prefix, 2);
        return {
          success: true,
          via: 'mqtt-gen2',
          isOn: method === 'Cover.Open',
          watts: method === 'Cover.Stop' ? 0 : 120,
        };
      } else {
        const turnOn = Boolean(actionOrBool);
        await rpcCall(prefix, 'Switch.Set', { id: channel, on: turnOn });
        rememberLivePrefix(mac, prefix, 2);
        return {
          success: true,
          via: 'mqtt-gen2',
          isOn: turnOn,
          watts: turnOn ? (device.powerWatts || 60) : 0,
        };
      }
    } catch {
      // Essayer le préfixe candidat suivant
    }
  }

  return { success: false, error: 'Module Shelly non joignable via MQTT' };
}

/**
 * Demande activement l'état complet d'un module Gen 2/3 via RPC MQTT (utile pour l'extraction à la demande).
 */
async function requestDeviceStatusMqtt(device) {
  if (!client?.connected) return null;
  const mac = shellyArchive.normalizeShellyMac(device.deviceId);
  if (!mac) return null;

  const learned = livePrefix.get(mac);
  const gen = learned?.generation || inferGenerationFromModel(device.model) || 2;
  if (gen === 1 && learned?.prefix) {
    await publishAsync(`${learned.prefix}/command`, 'update').catch(() => {});
    return { triggered: true, generation: 1 };
  }

  const prefix = learned?.prefix || `shellies/${mac.toLowerCase()}`;
  try {
    const status = await rpcCall(prefix, 'Shelly.GetStatus', {}, 2500);
    if (status && typeof status === 'object') {
      rememberLivePrefix(mac, prefix, 2);
      for (const [comp, val] of Object.entries(status)) {
        if (!val || typeof val !== 'object') continue;
        const parsed = parseGen2Component(comp, val);
        if (parsed) {
          await applyChannelTelemetry(mac, parsed.channel, parsed.metrics, { prefix, generation: 2 });
        }
      }
      return { triggered: true, generation: 2, status };
    }
  } catch {}
  return null;
}

function getMqttStatus() {
  return {
    configured: Boolean(brokerUrlConfigured),
    connected: Boolean(brokerConnected && client?.connected),
    brokerUrl: brokerUrlConfigured
      ? brokerUrlConfigured.replace(/\/\/([^:@]+):([^@]+)@/, '//$1:***@')
      : null,
    onlineDevicesCount: Array.from(livePrefix.values()).filter((x) => x.online).length,
    knownPrefixesCount: livePrefix.size,
  };
}

async function start({ io, prisma, ruleEngine }) {
  ioRef = io;
  prismaRef = prisma;
  ruleEngineRef = ruleEngine || null;

  const rawUrl = (process.env.MQTT_URL || '').trim();
  if (!rawUrl) {
    console.log('[MQTT] MQTT_URL non défini dans .env — mode Wi-Fi local direct actif (prêt pour broker MQTT).');
    return;
  }

  brokerUrlConfigured = rawUrl;
  await refreshRegistry();

  const opts = {
    clientId: `green-agency-srv-${crypto.randomBytes(3).toString('hex')}`,
    clean: true,
    reconnectPeriod: 8_000,
    connectTimeout: 8_000,
    rejectUnauthorized: process.env.MQTT_TLS_REJECT_UNAUTHORIZED === 'true',
  };
  if (process.env.MQTT_USER && process.env.MQTT_USER.trim()) {
    opts.username = process.env.MQTT_USER.trim();
  }
  if (process.env.MQTT_PASS && process.env.MQTT_PASS.trim()) {
    opts.password = process.env.MQTT_PASS.trim();
  }

  client = mqtt.connect(rawUrl, opts);

  client.on('connect', () => {
    brokerConnected = true;
    hasLoggedOfflineNotice = false;
    // Souscription universelle : couvre Gen 1 (`shellies/#`) ET Gen 2/3 (préfixe personnalisé ou d'usine)
    const subs = [
      REPLY_TOPIC,
      'shellies/#',
      '+/status/#',
      '+/events/rpc',
      '+/online',
    ];
    client.subscribe(subs, { qos: 1 }, (err) => {
      if (err) {
        console.warn('[MQTT] Erreur souscription:', err.message);
      } else {
        console.log(`[MQTT] Connecté au broker ${rawUrl} — écoute universelle Gen1/Gen2 active (${idRegistry.size} équipement(s))`);
        // Demander immédiatement l'état complet aux Shelly Gen 1 connectés
        client.publish('shellies/command', 'update');
      }
    });
  });

  client.on('message', (topic, buf) => {
    if (topic === REPLY_TOPIC) onReply(buf);
    else void onMessage(topic, buf);
  });

  client.on('error', (e) => {
    brokerConnected = false;
    if (!hasLoggedOfflineNotice) {
      hasLoggedOfflineNotice = true;
      console.warn(
        `[MQTT] Broker ${rawUrl} indisponible (${e.message || 'connexion refusée'}) — reconnexion auto en arrière-plan, Wi-Fi local actif.`
      );
    }
  });

  client.on('close', () => {
    brokerConnected = false;
  });

  setInterval(() => {
    void refreshRegistry().catch(() => {});
  }, 120_000).unref?.();
}

function stop() {
  brokerConnected = false;
  client?.end(true);
  client = null;
}

module.exports = {
  start,
  stop,
  controlDevice,
  requestDeviceStatusMqtt,
  registerDevice,
  refreshRegistry,
  getMqttStatus,
};
