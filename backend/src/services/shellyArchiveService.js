/**
 * Service d'Archivage Actif & Anti-Saturation pour la Télémétrie Shelly
 *
 * Objectifs :
 *  1. Maintenir en temps réel l'état complet (31 colonnes) de chaque canal Shelly dans `ShellyChannelState`
 *     (taille fixe O(N), aucune croissance mémoire).
 *  2. Enregistrer l'historique temporel dans `ShellyTelemetryArchive` UNIQUEMENT lors :
 *       - d'un changement d'état (`output`, `inputState`, `dataQualityStatus`, ou commande explicite),
 *       - d'une variation électrique significative (deadband : ≥ 5 W, ≥ 3 V, ≥ 1.5 °C),
 *       - ou d'un point périodique de contrôle toutes les 15 minutes (heartbeat).
 *  3. Exécuter automatiquement une stratégie de rétention multi-niveaux :
 *       - 0 à 7 jours (Hot)    : résolution complète (transitions + points 15 min)
 *       - 7 à 90 jours (Warm)  : agrégation horaire (`rollup_1h`) des mesures périodiques
 *       - > 90 jours (Cold)    : purge automatique + plafond strict (`ARCHIVE_MAX_ROWS = 100000`)
 *         suivi d'une optimisation SQLite (`PRAGMA optimize`) pour ne jamais saturer le disque.
 */

const prisma = require('../lib/prisma');

const HOT_WINDOW_DAYS = Math.max(1, Number(process.env.ARCHIVE_HOT_DAYS) || 7);
const RETENTION_DAYS = Math.max(7, Number(process.env.ARCHIVE_RETENTION_DAYS) || 90);
const MAX_ARCHIVE_ROWS = Math.max(5000, Number(process.env.ARCHIVE_MAX_ROWS) || 100_000);
const MAX_ENERGY_ROWS = Math.max(5000, Number(process.env.ENERGY_MAX_ROWS) || 120_000);

const HEARTBEAT_ARCHIVE_MS = (Number(process.env.ARCHIVE_HEARTBEAT_MINUTES) || 15) * 60_000;
const MIN_DELTA_ARCHIVE_MS = 30_000; // Minimum 30s entre 2 variations analogiques sans changement binaire
const COMPACTION_INTERVAL_MS = 6 * 3600_000; // Maintenance toutes les 6 heures

const POWER_DEADBAND_W = 5.0;
const VOLTAGE_DEADBAND_V = 3.0;
const TEMP_DEADBAND_C = 1.5;

/** Cache mémoire par clé `${deviceId}:${channelNumber}` pour filtrer instantanément les paquets redondants */
const lastArchivedCache = new Map();
/** File de sérialisation par canal pour éviter toute course critique quand `switch:0` et `input:0` arrivent dans la même milliseconde */
const channelWriteQueues = new Map();

let maintenanceTimer = null;
let maintenanceRunning = false;
let lastMaintenanceAt = null;

/**
 * Extrait une adresse MAC propre (12 caractères hexadécimaux majuscules) depuis n'importe quel identifiant Shelly
 * ex: "shellyplus2pm-a8032abe1234", "8c:4f:00:8f:e9:80:0", "shellies/shellyswitch25-E8DB84AA1122"
 */
function normalizeShellyMac(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  // 1. Format MAC séparée par ':' ou '-' (ex: "8c:4f:00:8f:e9:80" ou "8c:4f:00:8f:e9:80:1")
  const sepMac = trimmed.match(/([A-Fa-f0-9]{2}[:-]){5}[A-Fa-f0-9]{2}/);
  if (sepMac) return sepMac[0].replace(/[:-]/g, '').toUpperCase();

  // 2. Retirer un éventuel suffixe de canal ":0", ":1"... (ex: "8C4F008FE980:0" ou "shellyplus2pm-a8032abe1234:1")
  const withoutChannel = trimmed.replace(/:[0-9]{1,2}$/, '');

  // 3. Extraire les 12 caractères hexadécimaux de la MAC Shelly
  const hex12 = withoutChannel.match(/([A-Fa-f0-9]{12})(?![A-Fa-f0-9])/);
  if (hex12) return hex12[1].toUpperCase();

  return withoutChannel.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null;
}

function boolOrNull(v) {
  if (typeof v === 'boolean') return v;
  if (v === 1 || v === '1' || v === 'true' || v === 'on' || v === 't') return true;
  if (v === 0 || v === '0' || v === 'false' || v === 'off' || v === 'f') return false;
  return null;
}

/**
 * Construit le JSON compact `last_payload` conforme au format de `shelly_inputs_all_complet.xlsx`.
 */
function buildCompactPayload(m) {
  const payload = {};
  if (m.voltage !== null && m.voltage !== undefined) payload.voltage = m.voltage;
  if (m.energyWh !== null && m.energyWh !== undefined) payload.energy_wh = m.energyWh;
  if (m.currentAmp !== null && m.currentAmp !== undefined) payload.current_amp = m.currentAmp;
  if (m.frequencyHz !== null && m.frequencyHz !== undefined) payload.frequency_hz = m.frequencyHz;
  if (m.powerFactor !== null && m.powerFactor !== undefined) payload.power_factor = m.powerFactor;
  if (m.activePowerW !== null && m.activePowerW !== undefined) payload.active_power_w = m.activePowerW;
  if (m.apparentPowerVa !== null && m.apparentPowerVa !== undefined) payload.apparent_power_va = m.apparentPowerVa;
  if (m.returnedEnergyWh !== null && m.returnedEnergyWh !== undefined) payload.returned_energy_wh = m.returnedEnergyWh;
  if (m.temperatureC !== null && m.temperatureC !== undefined && Object.keys(payload).length === 0) {
    payload.temperature_c = m.temperatureC;
  }
  if (Object.keys(payload).length === 0 && m.output !== null && m.output !== undefined) {
    payload.output = m.output;
    if (m.inputState !== null && m.inputState !== undefined) payload.input_state = m.inputState;
  }
  const str = JSON.stringify(payload);
  return str.length <= 512 ? str : str.slice(0, 512);
}

/**
 * Extrait toutes les métriques d'un canal depuis une réponse brute Shelly (Gen 1 `/status` ou Gen 2/3 `GetStatus`).
 */
function extractChannelTelemetryFromRaw(rawData, channel = 0) {
  if (!rawData || typeof rawData !== 'object') return {};
  const ch = Number(channel) || 0;
  const out = {};

  // ── Cas Gen 2 / Gen 3 / Pro (`switch:N`, `input:N`, `cover:N`, `pm1:N`, `em:0`, `emdata:0`)
  const sw = rawData[`switch:${ch}`];
  const inp = rawData[`input:${ch}`];
  const cov = rawData[`cover:${ch}`];
  const pm = rawData[`pm1:${ch}`];
  const em = rawData['em:0'] || rawData['em1:0'];
  const emData = rawData['emdata:0'] || rawData['em1data:0'];

  if (sw || inp || cov || pm || em) {
    out.generation = 2;
    if (sw) {
      if (typeof sw.output === 'boolean') out.output = sw.output;
      if (sw.voltage !== undefined) out.voltage = numOrNull(sw.voltage);
      if (sw.current !== undefined) out.currentAmp = numOrNull(sw.current);
      if (sw.apower !== undefined) out.activePowerW = numOrNull(sw.apower);
      if (sw.freq !== undefined) out.frequencyHz = numOrNull(sw.freq);
      if (sw.pf !== undefined) out.powerFactor = numOrNull(sw.pf);
      if (sw.aenergy?.total !== undefined) out.energyWh = numOrNull(sw.aenergy.total);
      if (sw.ret_aenergy?.total !== undefined) out.returnedEnergyWh = numOrNull(sw.ret_aenergy.total);
      if (sw.temperature?.tC !== undefined) out.temperatureC = numOrNull(sw.temperature.tC);
    }
    if (cov && out.output === undefined) {
      const pos = typeof cov.current_pos === 'number' ? cov.current_pos : null;
      out.output = pos !== null ? pos > 10 : cov.state === 'open' || cov.state === 'opening';
      if (cov.voltage !== undefined) out.voltage = numOrNull(cov.voltage);
      if (cov.current !== undefined) out.currentAmp = numOrNull(cov.current);
      if (cov.apower !== undefined) out.activePowerW = numOrNull(cov.apower);
      if (cov.freq !== undefined) out.frequencyHz = numOrNull(cov.freq);
      if (cov.pf !== undefined) out.powerFactor = numOrNull(cov.pf);
      if (cov.aenergy?.total !== undefined) out.energyWh = numOrNull(cov.aenergy.total);
      if (cov.temperature?.tC !== undefined) out.temperatureC = numOrNull(cov.temperature.tC);
    }
    if (pm) {
      if (pm.voltage !== undefined && out.voltage == null) out.voltage = numOrNull(pm.voltage);
      if (pm.current !== undefined && out.currentAmp == null) out.currentAmp = numOrNull(pm.current);
      if (pm.apower !== undefined && out.activePowerW == null) out.activePowerW = numOrNull(pm.apower);
      if (pm.freq !== undefined && out.frequencyHz == null) out.frequencyHz = numOrNull(pm.freq);
      if (pm.aenergy?.total !== undefined && out.energyWh == null) out.energyWh = numOrNull(pm.aenergy.total);
    }
    if (em) {
      if (out.activePowerW == null) out.activePowerW = numOrNull(em.total_act_power ?? em.act_power);
      if (out.apparentPowerVa == null) out.apparentPowerVa = numOrNull(em.total_aprt_power ?? em.aprt_power);
      if (out.voltage == null) out.voltage = numOrNull(em.a_voltage ?? em.voltage);
      if (out.currentAmp == null) out.currentAmp = numOrNull(em.total_current ?? em.current);
      if (out.frequencyHz == null) out.frequencyHz = numOrNull(em.a_freq ?? em.freq);
      if (out.powerFactor == null) out.powerFactor = numOrNull(em.a_pf ?? em.pf);
    }
    if (emData) {
      if (out.energyWh == null && emData.total_act !== undefined) out.energyWh = numOrNull(emData.total_act);
      if (out.returnedEnergyWh == null && emData.total_act_ret !== undefined) {
        out.returnedEnergyWh = numOrNull(emData.total_act_ret);
      }
    }
    if (inp && inp.state !== undefined) {
      out.inputState = boolOrNull(inp.state);
    }
    if (out.apparentPowerVa == null && out.voltage != null && out.currentAmp != null) {
      out.apparentPowerVa = numOrNull(out.voltage * out.currentAmp);
    }
    return out;
  }

  // ── Cas Gen 1 (`relays`, `inputs`, `meters`, `rollers`, `emeters`, `voltage`, `temperature`)
  if (rawData.relays || rawData.rollers || rawData.meters || rawData.emeters) {
    out.generation = 1;
    const relay = rawData.relays?.[ch] ?? rawData.relays?.[0];
    const roller = rawData.rollers?.[ch] ?? rawData.rollers?.[0];
    const input = rawData.inputs?.[ch] ?? rawData.inputs?.[0];
    const meter = rawData.meters?.[ch] ?? rawData.meters?.[0];
    const emeter = rawData.emeters?.[ch] ?? rawData.emeters?.[0];

    if (roller && Array.isArray(rawData.rollers) && rawData.rollers.length > 0) {
      const pos = typeof roller.current_pos === 'number' ? roller.current_pos : null;
      out.output = pos !== null ? pos > 10 : roller.state === 'open' || roller.last_direction === 'open';
      if (roller.power !== undefined) out.activePowerW = numOrNull(roller.power);
    } else if (relay) {
      out.output = boolOrNull(relay.ison);
    }

    if (input && input.input !== undefined) {
      out.inputState = boolOrNull(input.input);
    }
    if (meter) {
      if (meter.power !== undefined) out.activePowerW = numOrNull(meter.power);
      if (meter.total !== undefined) out.energyWh = numOrNull(Number(meter.total) / 60); // Wmin → Wh
    }
    if (emeter) {
      if (emeter.power !== undefined) out.activePowerW = numOrNull(emeter.power);
      if (emeter.voltage !== undefined) out.voltage = numOrNull(emeter.voltage);
      if (emeter.current !== undefined) out.currentAmp = numOrNull(emeter.current);
      if (emeter.pf !== undefined) out.powerFactor = numOrNull(emeter.pf);
      if (emeter.total !== undefined) out.energyWh = numOrNull(emeter.total);
      if (emeter.total_returned !== undefined) out.returnedEnergyWh = numOrNull(emeter.total_returned);
    }
    if (rawData.voltage !== undefined && out.voltage == null) {
      out.voltage = numOrNull(rawData.voltage);
    }
    if (typeof rawData.temperature === 'number') {
      out.temperatureC = numOrNull(rawData.temperature);
    } else if (typeof rawData.tmp?.tC === 'number') {
      out.temperatureC = numOrNull(rawData.tmp.tC);
    }
  }

  return out;
}

function shouldWriteArchiveRow(prev, next, source, nowMs) {
  if (!prev) return true;
  if (source === 'command') return true;

  // 1. Tout changement binaire ou de disponibilité est immédiatement archivé
  if (next.output !== undefined && next.output !== null && next.output !== prev.output) return true;
  if (next.inputState !== undefined && next.inputState !== null && next.inputState !== prev.inputState) return true;
  if (next.dataQualityStatus && next.dataQualityStatus !== prev.dataQualityStatus) return true;

  const elapsed = nowMs - (prev.archivedAtMs || 0);

  // 2. Heartbeat régulier (ex: toutes les 15 min) pour garantir une courbe continue par période
  if (elapsed >= HEARTBEAT_ARCHIVE_MS) return true;

  // 3. Variation électrique franche au-delà de la bande morte (deadband)
  if (elapsed >= MIN_DELTA_ARCHIVE_MS) {
    if (
      next.activePowerW != null &&
      (prev.activePowerW == null || Math.abs(next.activePowerW - prev.activePowerW) >= POWER_DEADBAND_W)
    ) {
      return true;
    }
    if (
      next.voltage != null &&
      (prev.voltage == null || Math.abs(next.voltage - prev.voltage) >= VOLTAGE_DEADBAND_V)
    ) {
      return true;
    }
    if (
      next.temperatureC != null &&
      (prev.temperatureC == null || Math.abs(next.temperatureC - prev.temperatureC) >= TEMP_DEADBAND_C)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Enregistre un paquet Shelly (issu de MQTT, du polling LAN ou d'une commande) dans :
 *  - `ShellyChannelState` (toujours à jour)
 *  - `ShellyTelemetryArchive` (filtré intelligemment pour éviter toute saturation)
 */
async function recordTelemetry(device, partialMetrics = {}, options = {}) {
  if (!device || !device.id || !device.agencyId) return null;
  const channelNumber = Number.isInteger(options.channelNumber)
    ? options.channelNumber
    : Number(device.channel) || 0;
  const queueKey = `${device.id}:${channelNumber}`;

  const prevChain = channelWriteQueues.get(queueKey) || Promise.resolve();
  const nextChain = prevChain
    .catch(() => {})
    .then(() => _recordTelemetrySequential(device, partialMetrics, options, channelNumber, queueKey));

  channelWriteQueues.set(queueKey, nextChain);
  return nextChain;
}

async function _recordTelemetrySequential(device, partialMetrics, options, channelNumber, cacheKey) {
  const shellyMac =
    normalizeShellyMac(options.shellyMac || device.deviceId) ||
    `DEV_${String(device.id).slice(-8).toUpperCase()}`;
  const source = options.source || 'mqtt';
  const quality = options.dataQualityStatus || (partialMetrics.dataQualityStatus ?? 'valid');
  const now = new Date();
  const nowMs = now.getTime();

  try {
    let prev = lastArchivedCache.get(cacheKey);
    if (!prev) {
      const existing = await prisma.shellyChannelState.findUnique({
        where: { deviceId_channelNumber: { deviceId: device.id, channelNumber } },
      });
      if (existing) {
        prev = {
          output: existing.output,
          inputState: existing.inputState,
          voltage: existing.voltage,
          currentAmp: existing.currentAmp,
          activePowerW: existing.activePowerW,
          apparentPowerVa: existing.apparentPowerVa,
          frequencyHz: existing.frequencyHz,
          powerFactor: existing.powerFactor,
          energyWh: existing.energyWh,
          returnedEnergyWh: existing.returnedEnergyWh,
          temperatureC: existing.temperatureC,
          dataQualityStatus: existing.dataQualityStatus,
          mqttPrefix: existing.mqttPrefix,
          generation: existing.generation,
          archivedAtMs: 0,
        };
      }
    }

    const merged = {
      output: partialMetrics.output !== undefined ? boolOrNull(partialMetrics.output) : (prev?.output ?? Boolean(device.isOn)),
      inputState: partialMetrics.inputState !== undefined ? boolOrNull(partialMetrics.inputState) : (prev?.inputState ?? null),
      voltage: partialMetrics.voltage !== undefined ? numOrNull(partialMetrics.voltage) : (prev?.voltage ?? null),
      currentAmp: partialMetrics.currentAmp !== undefined ? numOrNull(partialMetrics.currentAmp) : (prev?.currentAmp ?? null),
      activePowerW:
        partialMetrics.activePowerW !== undefined
          ? numOrNull(partialMetrics.activePowerW)
          : (prev?.activePowerW ?? numOrNull(device.powerWatts)),
      apparentPowerVa:
        partialMetrics.apparentPowerVa !== undefined ? numOrNull(partialMetrics.apparentPowerVa) : (prev?.apparentPowerVa ?? null),
      frequencyHz: partialMetrics.frequencyHz !== undefined ? numOrNull(partialMetrics.frequencyHz) : (prev?.frequencyHz ?? null),
      powerFactor: partialMetrics.powerFactor !== undefined ? numOrNull(partialMetrics.powerFactor) : (prev?.powerFactor ?? null),
      energyWh: partialMetrics.energyWh !== undefined ? numOrNull(partialMetrics.energyWh) : (prev?.energyWh ?? null),
      returnedEnergyWh:
        partialMetrics.returnedEnergyWh !== undefined
          ? numOrNull(partialMetrics.returnedEnergyWh)
          : (prev?.returnedEnergyWh ?? null),
      temperatureC:
        partialMetrics.temperatureC !== undefined ? numOrNull(partialMetrics.temperatureC) : (prev?.temperatureC ?? null),
      dataQualityStatus: quality,
      mqttPrefix: options.mqttPrefix || prev?.mqttPrefix || null,
      generation: partialMetrics.generation || options.generation || prev?.generation || null,
    };

    if (merged.apparentPowerVa == null && merged.voltage != null && merged.currentAmp != null) {
      merged.apparentPowerVa = numOrNull(merged.voltage * merged.currentAmp);
    }

    const lastPayload = quality === 'valid' ? buildCompactPayload(merged) : '{}';
    const stateData = {
      agencyId: device.agencyId,
      shellyMac,
      label: device.name || `Canal ${channelNumber}`,
      output: merged.output,
      inputState: merged.inputState,
      voltage: merged.voltage,
      currentAmp: merged.currentAmp,
      activePowerW: merged.activePowerW,
      apparentPowerVa: merged.apparentPowerVa,
      frequencyHz: merged.frequencyHz,
      powerFactor: merged.powerFactor,
      energyWh: merged.energyWh,
      returnedEnergyWh: merged.returnedEnergyWh,
      temperatureC: merged.temperatureC,
      lastPayload,
      lastUpdatedAt: now,
      ...(quality === 'valid' ? { lastReceivedAt: now } : {}),
      dataQualityStatus: quality,
      ...(merged.mqttPrefix ? { mqttPrefix: merged.mqttPrefix } : {}),
      ...(merged.generation ? { generation: merged.generation } : {}),
    };

    await prisma.shellyChannelState.upsert({
      where: { deviceId_channelNumber: { deviceId: device.id, channelNumber } },
      update: stateData,
      create: {
        deviceId: device.id,
        channelNumber,
        ...stateData,
      },
    });

    const mustArchive = shouldWriteArchiveRow(prev, merged, source, nowMs);
    if (mustArchive) {
      await prisma.shellyTelemetryArchive.create({
        data: {
          deviceId: device.id,
          agencyId: device.agencyId,
          shellyMac,
          channelNumber,
          output: merged.output,
          inputState: merged.inputState,
          voltage: merged.voltage,
          currentAmp: merged.currentAmp,
          activePowerW: merged.activePowerW,
          apparentPowerVa: merged.apparentPowerVa,
          frequencyHz: merged.frequencyHz,
          powerFactor: merged.powerFactor,
          energyWh: merged.energyWh,
          returnedEnergyWh: merged.returnedEnergyWh,
          temperatureC: merged.temperatureC,
          lastPayload,
          dataQualityStatus: quality,
          source,
          recordedAt: now,
        },
      });
    }

    lastArchivedCache.set(cacheKey, {
      ...merged,
      archivedAtMs: mustArchive ? nowMs : (prev?.archivedAtMs || nowMs),
    });

    return merged;
  } catch (err) {
    console.warn('[ShellyArchive] Erreur enregistrement:', err.message);
    return null;
  }
}

/**
 * Exécute la stratégie active de sauvegarde & anti-saturation :
 *  1. Agrégation horaire (`rollup_1h`) des paquets périodiques vieux de plus de `HOT_WINDOW_DAYS` (7j).
 *  2. Purge des archives dépassant `RETENTION_DAYS` (90j).
 *  3. Plafond strict en nombre de lignes (`MAX_ARCHIVE_ROWS`) pour garantir une taille disque bornée.
 *  4. Optimisation SQLite (`PRAGMA optimize`).
 */
async function compactAndPruneArchive() {
  if (maintenanceRunning) return { skipped: true };
  maintenanceRunning = true;

  let deletedExpired = 0;
  let compactedRemoved = 0;
  let deletedOverflow = 0;
  let deletedEnergy = 0;

  try {
    const now = Date.now();
    const retentionCutoff = new Date(now - RETENTION_DAYS * 86_400_000);
    const hotCutoff = new Date(now - HOT_WINDOW_DAYS * 86_400_000);

    // 1. Purge des données dépassant la période de rétention maximale (ex: > 90 jours)
    const expRes = await prisma.shellyTelemetryArchive.deleteMany({
      where: { recordedAt: { lt: retentionCutoff } },
    });
    deletedExpired = expRes.count;

    const expEnergy = await prisma.energyRecord.deleteMany({
      where: { recordedAt: { lt: retentionCutoff } },
    });
    deletedEnergy += expEnergy.count;

    // 2. Agrégation horaire (Warm tier : entre 7j et 90j) pour compacter les points périodiques
    const warmCandidates = await prisma.shellyTelemetryArchive.findMany({
      where: {
        recordedAt: { gte: retentionCutoff, lt: hotCutoff },
        source: { in: ['mqtt', 'lan_poll'] },
      },
      orderBy: { recordedAt: 'asc' },
      take: 8000,
    });

    if (warmCandidates.length > 1) {
      const buckets = new Map();
      for (const row of warmCandidates) {
        const hourKey = row.recordedAt.toISOString().slice(0, 13); // YYYY-MM-DDTHH
        const key = `${row.deviceId}:${row.channelNumber}:${hourKey}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(row);
      }

      for (const group of buckets.values()) {
        if (group.length <= 1) continue;

        // Conserver les vraies transitions d'état binaire (output / inputState) et compacter le reste en 1 point horaire
        const toCompact = [];
        let prevOut = group[0].output;
        let prevIn = group[0].inputState;
        for (let i = 0; i < group.length; i++) {
          const r = group[i];
          const isTransition = i > 0 && (r.output !== prevOut || r.inputState !== prevIn);
          prevOut = r.output;
          prevIn = r.inputState;
          if (!isTransition) toCompact.push(r);
        }

        if (toCompact.length <= 1) continue;

        const avgField = (field) => {
          const vals = toCompact.map((x) => x[field]).filter((v) => typeof v === 'number');
          if (vals.length === 0) return null;
          return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 1000) / 1000;
        };
        const maxField = (field) => {
          const vals = toCompact.map((x) => x[field]).filter((v) => typeof v === 'number');
          return vals.length > 0 ? Math.max(...vals) : null;
        };

        const keeper = toCompact[toCompact.length - 1];
        const removeIds = toCompact.slice(0, -1).map((x) => x.id);

        const rollupMetrics = {
          voltage: avgField('voltage'),
          currentAmp: avgField('currentAmp'),
          activePowerW: avgField('activePowerW'),
          apparentPowerVa: avgField('apparentPowerVa'),
          frequencyHz: avgField('frequencyHz'),
          powerFactor: avgField('powerFactor'),
          energyWh: maxField('energyWh'),
          returnedEnergyWh: maxField('returnedEnergyWh'),
          temperatureC: avgField('temperatureC'),
        };

        await prisma.$transaction([
          prisma.shellyTelemetryArchive.update({
            where: { id: keeper.id },
            data: {
              ...rollupMetrics,
              lastPayload: buildCompactPayload(rollupMetrics),
              source: 'rollup_1h',
            },
          }),
          prisma.shellyTelemetryArchive.deleteMany({
            where: { id: { in: removeIds } },
          }),
        ]);
        compactedRemoved += removeIds.length;
      }
    }

    // 3. Plafond strict anti-saturation sur ShellyTelemetryArchive
    const totalCount = await prisma.shellyTelemetryArchive.count();
    if (totalCount > MAX_ARCHIVE_ROWS) {
      const targetKeep = Math.floor(MAX_ARCHIVE_ROWS * 0.9);
      const excess = totalCount - targetKeep;
      const oldest = await prisma.shellyTelemetryArchive.findMany({
        select: { id: true },
        orderBy: { recordedAt: 'asc' },
        take: excess,
      });
      if (oldest.length > 0) {
        const res = await prisma.shellyTelemetryArchive.deleteMany({
          where: { id: { in: oldest.map((o) => o.id) } },
        });
        deletedOverflow = res.count;
      }
    }

    // 4. Plafond strict anti-saturation sur EnergyRecord
    const totalEnergy = await prisma.energyRecord.count();
    if (totalEnergy > MAX_ENERGY_ROWS) {
      const excess = totalEnergy - Math.floor(MAX_ENERGY_ROWS * 0.9);
      const oldestE = await prisma.energyRecord.findMany({
        select: { id: true },
        orderBy: { recordedAt: 'asc' },
        take: excess,
      });
      if (oldestE.length > 0) {
        const res = await prisma.energyRecord.deleteMany({
          where: { id: { in: oldestE.map((o) => o.id) } },
        });
        deletedEnergy += res.count;
      }
    }

    // 5. Optimisation SQLite pour libérer effectivement les pages mémoire
    await prisma.$executeRawUnsafe('PRAGMA optimize;').catch(() => {});
    if (deletedExpired + compactedRemoved + deletedOverflow + deletedEnergy >= 1000) {
      await prisma.$executeRawUnsafe('VACUUM;').catch(() => {});
    }

    lastMaintenanceAt = new Date().toISOString();
    const totalFreed = deletedExpired + compactedRemoved + deletedOverflow + deletedEnergy;
    if (totalFreed > 0) {
      console.log(
        `[ShellyArchive] Maintenance active effectuée : ${totalFreed} ligne(s) optimisée(s)/purgée(s).`
      );
    }

    return {
      success: true,
      deletedExpired,
      compactedRemoved,
      deletedOverflow,
      deletedEnergy,
      lastMaintenanceAt,
    };
  } catch (err) {
    console.warn('[ShellyArchive] Erreur maintenance:', err.message);
    return { success: false, error: err.message };
  } finally {
    maintenanceRunning = false;
  }
}

async function getArchiveStats() {
  const [totalArchiveRows, totalStateRows, groupedByAgency, oldest, newest] = await Promise.all([
    prisma.shellyTelemetryArchive.count(),
    prisma.shellyChannelState.count(),
    prisma.shellyTelemetryArchive.groupBy({
      by: ['agencyId'],
      _count: { _all: true },
    }),
    prisma.shellyTelemetryArchive.findFirst({
      orderBy: { recordedAt: 'asc' },
      select: { recordedAt: true },
    }),
    prisma.shellyTelemetryArchive.findFirst({
      orderBy: { recordedAt: 'desc' },
      select: { recordedAt: true },
    }),
  ]);

  const perAgencyCounts = {};
  for (const g of groupedByAgency) {
    perAgencyCounts[g.agencyId] = g._count._all;
  }

  // Estimation moyenne réaliste (~260 octets par ligne indexée dans SQLite)
  const estimatedSizeKb = Math.round(((totalArchiveRows + totalStateRows) * 260) / 1024);
  const usagePercent = Math.min(100, Math.round((totalArchiveRows / MAX_ARCHIVE_ROWS) * 1000) / 10);

  return {
    totalArchiveRows,
    totalStateRows,
    maxArchiveRows: MAX_ARCHIVE_ROWS,
    usagePercent,
    estimatedSizeKb,
    hotWindowDays: HOT_WINDOW_DAYS,
    retentionDays: RETENTION_DAYS,
    heartbeatMinutes: Math.round(HEARTBEAT_ARCHIVE_MS / 60_000),
    oldestRecordAt: oldest?.recordedAt ? oldest.recordedAt.toISOString() : null,
    newestRecordAt: newest?.recordedAt ? newest.recordedAt.toISOString() : null,
    lastMaintenanceAt,
    perAgencyCounts,
  };
}

function startRetentionScheduler() {
  if (maintenanceTimer) return;
  setTimeout(() => {
    void compactAndPruneArchive();
  }, 15_000).unref?.();
  maintenanceTimer = setInterval(() => {
    void compactAndPruneArchive();
  }, COMPACTION_INTERVAL_MS);
  maintenanceTimer.unref?.();
  console.log(
    `[ShellyArchive] Stratégie anti-saturation active (Hot ${HOT_WINDOW_DAYS}j · Rétention ${RETENTION_DAYS}j · Plafond ${MAX_ARCHIVE_ROWS} lignes)`
  );
}

module.exports = {
  normalizeShellyMac,
  buildCompactPayload,
  extractChannelTelemetryFromRaw,
  recordTelemetry,
  compactAndPruneArchive,
  getArchiveStats,
  startRetentionScheduler,
};
