/**
 * Service d'Extraction Excel Shelly par Agence & Intervalle de Temps
 *
 * Respecte strictement la structure de référence `shelly_inputs_all_complet.xlsx` :
 *  - Feuille 1 : `device_channels` avec exactement les 31 colonnes attendues par l'encadrant
 *  - Feuille 2 : `synthese_agence` (bilan par équipement sur l'intervalle choisi + statistiques d'archive)
 */

const prisma = require('../lib/prisma');
const shellyClient = require('../integrations/shelly');
const shellyMqtt = require('./shellyMqttService');
const shellyArchive = require('./shellyArchiveService');
const { buildXlsxWorkbook } = require('../lib/xlsxBuilder');

// Exactement les 31 colonnes dans l'ordre strict de `shelly_inputs_all_complet.xlsx`
const DEVICE_CHANNELS_HEADERS = [
  'id',
  'device_id',
  'channel_number',
  'label',
  'output',
  'input_state',
  'voltage',
  'current_amp',
  'active_power_w',
  'apparent_power_va',
  'frequency_hz',
  'power_factor',
  'energy_wh',
  'returned_energy_wh',
  'temperature_c',
  'last_payload',
  'last_updated_at',
  'created_at',
  'updated_at',
  'last_received_at',
  'data_quality_status',
  'cloud_label',
  'cloud_room_id',
  'cloud_channel_id',
  'channel_role',
  'cloud_metadata_updated_at',
  'sensor_role',
  'sensor_label',
  'normal_input_state',
  'alert_enabled',
  'alert_severity',
];

const CATEGORY_TO_ROLE = {
  LIGHTING: 'lighting',
  HVAC: 'hvac',
  HEATING: 'heating',
  SHUTTER: 'shutter',
  CURTAIN: 'curtain',
  METER: 'meter',
  SENSOR: 'sensor',
  SECURITY: 'security',
  RELAY: 'relay',
};

function fmtBoolTf(val) {
  if (val === true) return 't';
  if (val === false) return 'f';
  return '';
}

function fmtPgTimestamp(dateLike) {
  if (!dateLike) return '';
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  if (Number.isNaN(d.getTime())) return '';
  // Format identique à PostgreSQL/Supabase UTC : "YYYY-MM-DD HH:mm:ss.SSS+00"
  return d.toISOString().replace('T', ' ').replace('Z', '+00');
}

function slugify(str) {
  return String(str || 'agence')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'agence';
}

/**
 * Résout l'intervalle temporel demandé par l'administrateur.
 */
function resolveExportInterval({ preset = '24h', from, to } = {}) {
  const now = new Date();

  if (preset === 'latest') {
    return {
      mode: 'latest',
      preset: 'latest',
      fromDate: null,
      toDate: now,
      label: 'etat_actuel',
      humanLabel: 'État actuel (Temps réel)',
    };
  }

  if (preset === 'custom' && (from || to)) {
    let fromDate = from ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(from) ? `${from}T00:00:00.000Z` : from) : new Date(now.getTime() - 7 * 86_400_000);
    let toDate = to ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to}T23:59:59.999Z` : to) : now;
    if (Number.isNaN(fromDate.getTime())) fromDate = new Date(now.getTime() - 7 * 86_400_000);
    if (Number.isNaN(toDate.getTime())) toDate = now;
    if (fromDate > toDate) {
      const tmp = fromDate;
      fromDate = toDate;
      toDate = tmp;
    }
    const fTag = fromDate.toISOString().slice(0, 10);
    const tTag = toDate.toISOString().slice(0, 10);
    return {
      mode: 'range',
      preset: 'custom',
      fromDate,
      toDate,
      label: `${fTag}_au_${tTag}`,
      humanLabel: `Du ${fTag} au ${tTag}`,
    };
  }

  const presetDaysMap = {
    '1h': 1 / 24,
    '24h': 1,
    '7d': 7,
    '30d': 30,
    '90d': 90,
  };
  const days = presetDaysMap[preset] || 1;
  const fromDate = new Date(now.getTime() - days * 86_400_000);

  const labelMap = {
    '1h': 'derniere_1h',
    '24h': 'dernieres_24h',
    '7d': '7_derniers_jours',
    '30d': '30_derniers_jours',
    '90d': '90_derniers_jours',
  };
  const humanMap = {
    '1h': 'Dernière heure',
    '24h': 'Dernières 24 heures',
    '7d': '7 derniers jours',
    '30d': '30 derniers jours',
    '90d': '90 derniers jours',
  };

  return {
    mode: 'range',
    preset: presetDaysMap[preset] ? preset : '24h',
    fromDate,
    toDate: now,
    label: labelMap[preset] || 'dernieres_24h',
    humanLabel: humanMap[preset] || 'Dernières 24 heures',
  };
}

/**
 * Rafraîchit rapidement les équipements de l'agence (via MQTT ou HTTP local) avant un export `latest`
 * ou lorsqu'un équipement n'a pas encore d'entrée dans `ShellyChannelState`.
 */
async function refreshAgencyDevicesQuick(devices) {
  await Promise.allSettled(
    devices.map(async (dev) => {
      // 1. Tenter via MQTT RPC (rapide, marche hors-LAN)
      const mqttRes = await shellyMqtt.requestDeviceStatusMqtt(dev);
      if (mqttRes?.triggered && mqttRes.status) return;

      // 2. Sinon si IP locale joignable, lecture rapide (timeout court)
      if (dev.ipAddress) {
        const st = await shellyClient.getStatus(dev.ipAddress, dev.channel, { category: dev.category });
        if (st.success) {
          const extracted = shellyArchive.extractChannelTelemetryFromRaw(st.data, dev.channel);
          await shellyArchive.recordTelemetry(
            dev,
            { ...extracted, output: Boolean(st.isOn), activePowerW: Number(st.watts) || 0 },
            { channelNumber: dev.channel, source: 'lan_poll', dataQualityStatus: 'valid' }
          );
        }
      }
    })
  );
}

/**
 * Convertit un enregistrement (état courant ou ligne d'archive) en tableau de 31 cellules exactes.
 */
function format31ColumnRow({ rowSeq, numericDeviceId, device, record, agency }) {
  const ch = Number(record?.channelNumber ?? device.channel ?? 0);
  const mac = (
    shellyArchive.normalizeShellyMac(record?.shellyMac || device.deviceId) ||
    `dev${numericDeviceId}`
  ).toLowerCase();

  const cloudChannelId = ch > 0 ? `${mac}_${ch}` : mac;
  const cat = String(device.category || 'RELAY').toUpperCase();
  const channelRole = CATEGORY_TO_ROLE[cat] || 'relay';

  const isDoorOrSensor = cat === 'SECURITY' || cat === 'SENSOR';
  const hasInput = record?.inputState !== null && record?.inputState !== undefined;
  const sensorRole = isDoorOrSensor ? 'magnetic_contact' : hasInput ? 'switch_input' : '';
  const sensorLabel = isDoorOrSensor ? (device.name || '').toUpperCase() : '';
  const normalInputState = isDoorOrSensor ? 'f' : '';

  const alertEnabled = device.isCritical || isDoorOrSensor ? 't' : 'f';
  const alertSeverity = device.isCritical || isDoorOrSensor ? 'critical' : '';

  const quality =
    record?.dataQualityStatus ||
    (device.isOnline ? 'valid' : 'offline');

  const payload =
    record?.lastPayload ||
    (quality === 'valid'
      ? shellyArchive.buildCompactPayload({
          output: record?.output ?? device.isOn,
          activePowerW: record?.activePowerW ?? device.powerWatts,
        })
      : '{}');

  const recordedAt = record?.recordedAt || record?.lastUpdatedAt || device.updatedAt;
  const lastReceivedAt = record?.recordedAt || record?.lastReceivedAt || (device.isOnline ? device.updatedAt : null);
  const createdAt = device.createdAt;
  const updatedAt = record?.updatedAt || record?.recordedAt || device.updatedAt;

  const cloudLabel = ch > 0 ? `${ch + 1}) ${agency.name} - ${device.name}` : `${agency.name} - ${device.name}`;

  return [
    rowSeq,                                                // 1.  id
    numericDeviceId,                                       // 2.  device_id
    ch,                                                    // 3.  channel_number
    device.name || `Canal ${ch}`,                          // 4.  label
    fmtBoolTf(record?.output ?? device.isOn),              // 5.  output
    fmtBoolTf(record?.inputState ?? null),                 // 6.  input_state
    record?.voltage ?? null,                               // 7.  voltage
    record?.currentAmp ?? null,                            // 8.  current_amp
    record?.activePowerW ?? device.powerWatts ?? 0,        // 9.  active_power_w
    record?.apparentPowerVa ?? null,                       // 10. apparent_power_va
    record?.frequencyHz ?? null,                           // 11. frequency_hz
    record?.powerFactor ?? null,                           // 12. power_factor
    record?.energyWh ?? null,                              // 13. energy_wh
    record?.returnedEnergyWh ?? null,                      // 14. returned_energy_wh
    record?.temperatureC ?? null,                          // 15. temperature_c
    payload,                                               // 16. last_payload
    fmtPgTimestamp(recordedAt),                            // 17. last_updated_at
    fmtPgTimestamp(createdAt),                             // 18. created_at
    fmtPgTimestamp(updatedAt),                             // 19. updated_at
    fmtPgTimestamp(lastReceivedAt),                        // 20. last_received_at
    quality,                                               // 21. data_quality_status
    cloudLabel,                                            // 22. cloud_label
    device.location || 'Tableau Électrique',               // 23. cloud_room_id
    cloudChannelId,                                        // 24. cloud_channel_id
    channelRole,                                           // 25. channel_role
    fmtPgTimestamp(updatedAt),                             // 26. cloud_metadata_updated_at
    sensorRole,                                            // 27. sensor_role
    sensorLabel,                                           // 28. sensor_label
    normalInputState,                                      // 29. normal_input_state
    alertEnabled,                                          // 30. alert_enabled
    alertSeverity,                                         // 31. alert_severity
  ];
}

/**
 * Génère le fichier `.xlsx` complet pour une agence et un intervalle de temps donnés.
 */
async function generateAgencyShellyExcel(agencyId, queryOptions = {}) {
  const agency = await prisma.agency.findUnique({
    where: { id: agencyId },
    include: {
      devices: {
        orderBy: [{ createdAt: 'asc' }, { channel: 'asc' }],
      },
    },
  });

  if (!agency) {
    const err = new Error('Agence introuvable');
    err.status = 404;
    throw err;
  }

  const interval = resolveExportInterval(queryOptions);
  const devices = agency.devices || [];

  // Rafraîchir rapidement l'état si mode "latest" ou si aucun état n'existe encore
  const existingStatesCount = await prisma.shellyChannelState.count({ where: { agencyId } });
  if (interval.mode === 'latest' || existingStatesCount === 0) {
    await refreshAgencyDevicesQuick(devices);
  }

  // Numéroter séquentiellement chaque module physique Shelly (regroupé par MAC comme dans le fichier modèle : 1, 2, 3…)
  const macToNumericId = new Map();
  const deviceById = new Map();
  let nextDevSeq = 1;

  for (const dev of devices) {
    deviceById.set(dev.id, dev);
    const macKey = shellyArchive.normalizeShellyMac(dev.deviceId) || `SINGLE_${dev.id}`;
    if (!macToNumericId.has(macKey)) {
      macToNumericId.set(macKey, nextDevSeq++);
    }
  }

  const states = await prisma.shellyChannelState.findMany({
    where: { agencyId },
  });
  const stateByDeviceId = new Map();
  for (const s of states) {
    stateByDeviceId.set(`${s.deviceId}:${s.channelNumber}`, s);
  }

  let archiveRows = [];
  if (interval.mode === 'range' && interval.fromDate && interval.toDate) {
    archiveRows = await prisma.shellyTelemetryArchive.findMany({
      where: {
        agencyId,
        recordedAt: {
          gte: interval.fromDate,
          lte: interval.toDate,
        },
      },
      orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
      take: 25_000, // Sécurité mémoire à l'export
    });
  }

  const channelSheetRows = [];
  let rowSeq = 1;

  if (interval.mode === 'range' && archiveRows.length > 0) {
    const representedDevices = new Set();

    for (const rec of archiveRows) {
      const dev = deviceById.get(rec.deviceId);
      if (!dev) continue;
      representedDevices.add(dev.id);
      const macKey = shellyArchive.normalizeShellyMac(dev.deviceId) || `SINGLE_${dev.id}`;
      const numericDeviceId = macToNumericId.get(macKey) || 1;

      channelSheetRows.push(
        format31ColumnRow({
          rowSeq: rowSeq++,
          numericDeviceId,
          device: dev,
          record: rec,
          agency,
        })
      );
    }

    // Ajouter l'état de référence des équipements de l'agence qui n'ont pas changé pendant la fenêtre
    for (const dev of devices) {
      if (representedDevices.has(dev.id)) continue;
      const st = stateByDeviceId.get(`${dev.id}:${dev.channel}`);
      const macKey = shellyArchive.normalizeShellyMac(dev.deviceId) || `SINGLE_${dev.id}`;
      const numericDeviceId = macToNumericId.get(macKey) || 1;
      channelSheetRows.push(
        format31ColumnRow({
          rowSeq: rowSeq++,
          numericDeviceId,
          device: dev,
          record: st || null,
          agency,
        })
      );
    }
  } else {
    // Mode `latest` (ou aucun événement archivé sur la période → état courant consolidé de chaque canal)
    for (const dev of devices) {
      const st = stateByDeviceId.get(`${dev.id}:${dev.channel}`);
      const macKey = shellyArchive.normalizeShellyMac(dev.deviceId) || `SINGLE_${dev.id}`;
      const numericDeviceId = macToNumericId.get(macKey) || 1;
      channelSheetRows.push(
        format31ColumnRow({
          rowSeq: rowSeq++,
          numericDeviceId,
          device: dev,
          record: st || null,
          agency,
        })
      );
    }
  }

  // ── Feuille 2 : Synthèse analytique par équipement sur la période choisie
  const summaryHeaders = [
    'agence',
    'equipement',
    'emplacement',
    'categorie',
    'modele_shelly',
    'mac_shelly',
    'canal',
    'etat_actuel',
    'en_ligne',
    'nb_paquets_periode',
    'tension_moy_v',
    'puissance_moy_w',
    'puissance_max_w',
    'energie_compteur_wh',
    'temperature_max_c',
    'periode_extraction',
  ];

  const archiveByDevice = new Map();
  for (const r of archiveRows) {
    if (!archiveByDevice.has(r.deviceId)) archiveByDevice.set(r.deviceId, []);
    archiveByDevice.get(r.deviceId).push(r);
  }

  const summaryRows = devices.map((dev) => {
    const st = stateByDeviceId.get(`${dev.id}:${dev.channel}`);
    const list = archiveByDevice.get(dev.id) || [];
    const avgOf = (field, fallback) => {
      const vals = list.map((x) => x[field]).filter((v) => typeof v === 'number');
      if (vals.length === 0) return fallback ?? null;
      return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
    };
    const maxOf = (field, fallback) => {
      const vals = list.map((x) => x[field]).filter((v) => typeof v === 'number');
      if (vals.length === 0) return fallback ?? null;
      return Math.round(Math.max(...vals) * 100) / 100;
    };

    return [
      agency.name,
      dev.name,
      dev.location || 'Tableau Électrique',
      dev.category,
      dev.model || 'Shelly',
      shellyArchive.normalizeShellyMac(dev.deviceId) || '—',
      dev.channel,
      dev.isOn ? 'ON / Ouvert' : 'OFF / Fermé',
      dev.isOnline ? 'Oui' : 'Non',
      list.length,
      avgOf('voltage', st?.voltage),
      avgOf('activePowerW', st?.activePowerW ?? dev.powerWatts),
      maxOf('activePowerW', st?.activePowerW ?? dev.powerWatts),
      maxOf('energyWh', st?.energyWh),
      maxOf('temperatureC', st?.temperatureC),
      interval.humanLabel,
    ];
  });

  const buffer = buildXlsxWorkbook([
    {
      name: 'device_channels',
      headers: DEVICE_CHANNELS_HEADERS,
      rows: channelSheetRows,
    },
    {
      name: 'synthese_agence',
      headers: summaryHeaders,
      rows: summaryRows,
    },
  ]);

  const filename = `shelly_inputs_${slugify(agency.name)}_${interval.label}.xlsx`;

  return {
    buffer,
    filename,
    rowCount: channelSheetRows.length,
    deviceCount: devices.length,
    interval,
  };
}

module.exports = {
  DEVICE_CHANNELS_HEADERS,
  resolveExportInterval,
  generateAgencyShellyExcel,
};
