/**
 * Enregistreur d'énergie — interroge périodiquement les modules Shelly (mode local direct)
 * et enregistre puissance (W) + énergie cumulée (kWh) dans EnergyRecord.
 * Alimente la page Énergie : consommation par cycle de facturation, coût par tranches, comparaison M-1.
 * Il synchronise aussi l'état (ON/OFF, en ligne) des équipements et le diffuse en temps réel.
 */
const prisma = require('../lib/prisma');
const shelly = require('../integrations/shelly');
const shellyScanner = require('./shellyScanner');
const shellyArchive = require('./shellyArchiveService');
const shellyMqtt = require('./shellyMqttService');

const INTERVAL_MS = Number(process.env.ENERGY_POLL_MS) || 60 * 1000;
let timer = null;
let busy = false;

function publicDevice(d) {
  const { ipAddress, ...safe } = d;
  return safe;
}

async function pollDevice(d, io) {
  let ip = d.ipAddress;
  let st = ip ? await shelly.getStatus(ip, d.channel, { category: d.category }) : { success: false };

  // Auto-guérison DHCP via l'adresse MAC enregistrée
  if (!st.success && d.deviceId) {
    const mac = shellyScanner.normalizeMac(String(d.deviceId).split(':')[0]);
    if (mac) {
      const resolved = await shellyScanner.resolveIpByMac(mac);
      if (resolved && resolved.ipAddress && resolved.ipAddress !== ip) {
        ip = resolved.ipAddress;
        st = await shelly.getStatus(ip, d.channel, { category: d.category });
        if (st.success) {
          await prisma.device.update({ where: { id: d.id }, data: { ipAddress: ip } }).catch(() => {});
        }
      }
    }
  }

  // Si non joignable en LAN (ex: agence distante), tenter une lecture active via MQTT avant de marquer hors ligne
  if (!st.success) {
    const mqttRefresh = await shellyMqtt.requestDeviceStatusMqtt(d);
    if (mqttRefresh?.triggered) return;

    if (d.isOnline) {
      const updated = await prisma.device.update({ where: { id: d.id }, data: { isOnline: false } });
      if (io) io.to(`agency:${d.agencyId}`).emit('device:updated', publicDevice(updated));
    }
    await shellyArchive.recordTelemetry(
      d,
      { activePowerW: 0 },
      { channelNumber: d.channel, source: 'lan_poll', dataQualityStatus: 'offline' }
    );
    return;
  }

  const watts = Number(st.watts) || 0;

  // Énergie cumulée : compteur Shelly Gen 1 (Wmin / emeters Wh) ou Gen 2 (aenergy / emdata Wh), sinon intégration.
  const data = st.data || {};
  const meter = data.meters?.[d.channel] ?? data.meters?.[0];
  const swGen2 = data[`switch:${d.channel}`] ?? data['switch:0'];
  const covGen2 = data[`cover:${d.channel}`] ?? data['cover:0'];
  const emDataGen2 = data['emdata:0'] ?? data['em1data:0'];
  const last = await prisma.energyRecord.findFirst({ where: { deviceId: d.id }, orderBy: { recordedAt: 'desc' } });

  let kwhTotal;
  if (Array.isArray(data.emeters) && data.emeters.length > 0) {
    const totalWh = data.emeters.reduce((sum, em) => sum + (Number(em.total) || 0), 0);
    kwhTotal = totalWh / 1000;
  } else if (emDataGen2 && typeof emDataGen2.total_act === 'number') {
    kwhTotal = emDataGen2.total_act / 1000;
  } else if (swGen2?.aenergy && typeof swGen2.aenergy.total === 'number') {
    kwhTotal = swGen2.aenergy.total / 1000;
  } else if (covGen2?.aenergy && typeof covGen2.aenergy.total === 'number') {
    kwhTotal = covGen2.aenergy.total / 1000;
  } else if (meter && typeof meter.total === 'number') {
    kwhTotal = meter.total / 60000; // Watt-minute → kWh
  } else {
    const dtH = last ? (Date.now() - last.recordedAt.getTime()) / 3600000 : 0;
    kwhTotal = (last?.kwhTotal ?? 0) + (watts * Math.min(dtH, 0.5)) / 1000;
  }

  await prisma.energyRecord.create({ data: { deviceId: d.id, watts, kwhTotal } });

  // Alimenter également l'état 31 colonnes + l'archive anti-saturation
  const extracted = shellyArchive.extractChannelTelemetryFromRaw(data, d.channel);
  await shellyArchive.recordTelemetry(
    d,
    {
      ...extracted,
      output: extracted.output !== undefined ? extracted.output : Boolean(st.isOn),
      activePowerW: extracted.activePowerW !== undefined ? extracted.activePowerW : watts,
      energyWh: extracted.energyWh !== undefined ? extracted.energyWh : Math.round(kwhTotal * 1000 * 100) / 100,
    },
    { channelNumber: d.channel, source: 'lan_poll', dataQualityStatus: 'valid' }
  );

  const changed = d.isOn !== st.isOn || !d.isOnline || Math.round(d.powerWatts) !== Math.round(watts);
  if (changed) {
    const updated = await prisma.device.update({
      where: { id: d.id },
      data: { isOn: st.isOn, isOnline: true, powerWatts: watts },
    });
    if (io) io.to(`agency:${d.agencyId}`).emit('device:updated', publicDevice(updated));
  }
}

async function pollOnce(io) {
  if (busy) return;
  busy = true;
  try {
    const devices = await prisma.device.findMany();
    await Promise.allSettled(devices.map((d) => pollDevice(d, io)));
  } catch (err) {
    console.error('[Energy] Erreur de collecte :', err.message);
  } finally {
    busy = false;
  }
}

function start(io) {
  console.log(`[Energy] Collecte automatique active (toutes les ${Math.round(INTERVAL_MS / 1000)} s)`);
  setTimeout(() => pollOnce(io), 5000);
  timer = setInterval(() => pollOnce(io), INTERVAL_MS);
  if (timer.unref) timer.unref();
}

module.exports = { start, pollOnce };
