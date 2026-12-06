/**
 * Routes Équipements — Filtrés par Tenant
 * MANAGER / OPERATOR : gèrent les équipements de leur agence
 * AZURE_ADMIN        : accès global multi-agences
 * Base : /api/devices
 */
const express = require('express');
const prisma = require('../lib/prisma');
const { authMiddleware, tenantGuard, requireRole } = require('../middleware/auth');
const shellyClient = require('../integrations/shelly');
const shellyScanner = require('../services/shellyScanner');
const shellyMqtt = require('../services/shellyMqttService');
const shellyArchive = require('../services/shellyArchiveService');
const networkDiscovery = require('../services/networkDiscovery');
const { sanitizeString, sanitizeIPv4, sanitizeInteger } = require('../lib/sanitize');

const router = express.Router();
router.use(authMiddleware, tenantGuard);

const ALLOWED_CATEGORIES = [
  'RELAY',
  'METER',
  'LIGHTING',
  'HVAC',
  'HEATING',
  'SHUTTER',
  'CURTAIN',
  'SENSOR',
  'SECURITY',
];

function extractMac(deviceId) {
  if (!deviceId || typeof deviceId !== 'string') return '';
  return shellyScanner.normalizeMac(deviceId.split(':')[0]);
}

// GET /api/devices/mqtt-config — Renvoie les paramètres du broker MQTT pour l'auto-configuration d'un Shelly neuf (192.168.33.1)
router.get('/mqtt-config', requireRole('AZURE_ADMIN', 'MANAGER'), (req, res) => {
  const localIp = networkDiscovery.getLocalIp();
  const cfg = shellyClient.getMqttProvisionConfig(localIp);
  res.json({
    ...cfg,
    status: shellyMqtt.getMqttStatus(),
  });
});

// GET /api/devices/discover — Scanne automatiquement le réseau Wi-Fi pour lister tous les modules Shelly
router.get('/discover', requireRole('AZURE_ADMIN', 'MANAGER'), async (req, res) => {
  try {
    const targetAgencyId = req.agencyId || (req.isAdmin ? req.query.agencyId : null);
    const hintSubnet = typeof req.query.subnet === 'string' && /^\d+\.\d+\.\d+$/.test(req.query.subnet)
      ? [req.query.subnet]
      : [];

    const [found, existing] = await Promise.all([
      shellyScanner.scanLocalNetwork(hintSubnet),
      prisma.device.findMany({
        where: targetAgencyId ? { agencyId: targetAgencyId } : {},
        select: { id: true, name: true, deviceId: true, ipAddress: true, channel: true },
      }),
    ]);

    const enriched = found.map((item) => {
      const usedChannels = [];
      for (let ch = 0; ch < (item.channels || 1); ch++) {
        const key = `${item.mac}:${ch}`;
        const match = existing.find(
          (e) => e.deviceId === key || (e.ipAddress === item.ipAddress && e.channel === ch)
        );
        if (match) usedChannels.push({ channel: ch, name: match.name, id: match.id });
      }
      return {
        ...item,
        usedChannels,
        fullyAssigned: usedChannels.length >= (item.channels || 1),
      };
    });

    res.json({ count: enriched.length, devices: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/devices/resolve-mac — Retrouve un Shelly fraîchement connecté au Wi-Fi grâce à son adresse MAC
router.post('/resolve-mac', requireRole('AZURE_ADMIN', 'MANAGER'), async (req, res) => {
  const mac = shellyScanner.normalizeMac(req.body?.mac);
  if (!mac || mac.length < 6) {
    return res.status(400).json({ error: 'Identifiant matériel (MAC) invalide' });
  }
  try {
    const found = await shellyScanner.resolveIpByMac(mac);
    if (!found) {
      return res.json({ found: false });
    }
    res.json({ found: true, device: found });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/devices — Liste les équipements du tenant
router.get('/', async (req, res) => {
  try {
    const targetAgencyId = req.agencyId || (req.isAdmin ? req.query.agencyId : null);
    const devices = await prisma.device.findMany({
      where: targetAgencyId ? { agencyId: targetAgencyId } : {},
      orderBy: { createdAt: 'asc' },
    });

    res.json(devices.map((d) => sanitizeDevice(d, req.isAdmin)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/devices/:id
router.get('/:id', async (req, res) => {
  const device = await prisma.device.findFirst({
    where: { id: req.params.id, ...(req.agencyId ? { agencyId: req.agencyId } : {}) },
  });
  if (!device) return res.status(404).json({ error: 'Équipement non trouvé' });
  res.json(sanitizeDevice(device, req.isAdmin));
});

// POST /api/devices/test-ip — Tester ou inspecter un module Shelly
router.post('/test-ip', requireRole('AZURE_ADMIN', 'MANAGER'), async (req, res) => {
  const ipCheck = sanitizeIPv4(req.body?.ip);
  if (!ipCheck.valid) return res.status(400).json({ error: ipCheck.error });
  const channel = sanitizeInteger(req.body?.channel, 0, 15, 0);

  const result = await shellyClient.testConnection(ipCheck.value, channel);
  res.json(result);
});

// POST /api/devices — Ajouter un équipement Shelly (par MAC découverte ou par IP résolue)
router.post('/', requireRole('AZURE_ADMIN', 'MANAGER'), async (req, res) => {
  const nameCheck = sanitizeString(req.body?.name, {
    minLength: 1,
    maxLength: 80,
    fieldName: "Nom de l'équipement",
  });
  if (!nameCheck.valid) return res.status(400).json({ error: nameCheck.error });

  const locCheck = sanitizeString(req.body?.location || 'Tableau Électrique', {
    maxLength: 80,
    fieldName: 'Emplacement',
  });
  if (!locCheck.valid) return res.status(400).json({ error: locCheck.error });

  const category = ALLOWED_CATEGORIES.includes(req.body?.category) ? req.body.category : 'RELAY';
  const channel = sanitizeInteger(req.body?.channel, 0, 15, 0);
  const isCritical = req.body?.isCritical === true;
  let model = req.body?.model ? sanitizeString(String(req.body.model), { maxLength: 80 }).value : null;

  const targetAgencyId = req.body?.agencyId || req.agencyId;
  if (!targetAgencyId) return res.status(400).json({ error: 'agencyId requis' });

  // Résolution par MAC (zéro IP côté utilisateur) et/ou IP découverte
  const rawMac = shellyScanner.normalizeMac(req.body?.mac || req.body?.deviceId);
  let ipAddress = null;

  if (req.body?.ipAddress) {
    const ipCheck = sanitizeIPv4(String(req.body.ipAddress));
    if (ipCheck.valid) ipAddress = ipCheck.value;
  }

  if (!ipAddress && rawMac) {
    const resolved = await shellyScanner.resolveIpByMac(rawMac);
    if (resolved) {
      ipAddress = resolved.ipAddress;
      if (!model) model = resolved.model;
    }
  }

  if (!ipAddress && !rawMac) {
    return res.status(400).json({
      error: 'Veuillez sélectionner un module Shelly détecté sur le réseau Wi-Fi.',
    });
  }

  const storedDeviceId = rawMac ? `${rawMac}:${channel}` : null;

  try {
    // Empêcher les doublons sur le même canal du même module Shelly
    if (storedDeviceId) {
      const dupMac = await prisma.device.findFirst({
        where: { agencyId: targetAgencyId, deviceId: storedDeviceId },
      });
      if (dupMac) {
        return res.status(400).json({
          error: `La sortie O${channel + 1} de ce module est déjà enregistrée sous « ${dupMac.name} ».`,
        });
      }
    }
    if (ipAddress) {
      const dupIp = await prisma.device.findFirst({
        where: { agencyId: targetAgencyId, ipAddress, channel },
      });
      if (dupIp) {
        return res.status(400).json({
          error: `La sortie O${channel + 1} de ce module est déjà utilisée par « ${dupIp.name} ».`,
        });
      }
    }

    let isOnline = false;
    let initialState = false;
    let detectedMac = rawMac;
    let initialRawStatus = null;

    if (ipAddress) {
      try {
        const inspected = await shellyClient.testConnection(ipAddress, channel);
        if (inspected.online) {
          isOnline = true;
          initialRawStatus = inspected.rawStatus || null;
          if (!model && inspected.model) model = inspected.model;
          if (!detectedMac && inspected.mac) {
            detectedMac = shellyScanner.normalizeMac(inspected.mac);
          }
        }
        const status = await shellyClient.getStatus(ipAddress, channel, { category });
        if (status.success) {
          isOnline = true;
          initialState = Boolean(status.isOn);
          if (status.data) initialRawStatus = status.data;
        }
      } catch {}
    }

    const finalDeviceId = detectedMac ? `${detectedMac}:${channel}` : storedDeviceId;

    const device = await prisma.device.create({
      data: {
        name: nameCheck.value,
        deviceId: finalDeviceId,
        isCritical,
        ipAddress,
        channel,
        category,
        location: locCheck.value,
        model,
        agencyId: targetAgencyId,
        isOn: initialState,
        isOnline,
      },
    });

    // Enregistrer immédiatement dans l'index MQTT + état 31 colonnes + auto-activer MQTT sur le Shelly en tâche de fond
    void shellyMqtt.registerDevice().catch(() => {});
    const extracted = initialRawStatus
      ? shellyArchive.extractChannelTelemetryFromRaw(initialRawStatus, channel)
      : {};
    void shellyArchive.recordTelemetry(
      device,
      { ...extracted, output: initialState },
      {
        channelNumber: channel,
        shellyMac: detectedMac,
        source: 'lan_poll',
        dataQualityStatus: isOnline ? 'valid' : 'offline',
      }
    );
    if (ipAddress) {
      void shellyClient
        .provisionMqttOnShelly(ipAddress, detectedMac, networkDiscovery.getLocalIp())
        .catch(() => {});
    }

    if (category === 'METER' && req.body?.setAsMainMeter) {
      const tariff = require('../lib/tariff');
      const existingRow = await prisma.energyTariff.findUnique({ where: { agencyId: targetAgencyId } });
      const currentCfg = tariff.resolveConfig(existingRow);
      const tranchesJson = JSON.stringify({
        tranches: currentCfg.tranches,
        meteringMode: 'MAIN_METER',
        mainMeterDeviceId: device.id,
      });
      await prisma.energyTariff.upsert({
        where: { agencyId: targetAgencyId },
        update: { tranchesJson },
        create: { agencyId: targetAgencyId, tranchesJson },
      });
    }

    const io = req.app.get('io');
    if (io) io.to(`agency:${targetAgencyId}`).emit('device:created', sanitizeDevice(device, false));

    res.status(201).json(sanitizeDevice(device, req.isAdmin));
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(400).json({ error: 'Ce module Shelly (et cette sortie) est déjà enregistré.' });
    }
    res.status(500).json({ error: "Erreur lors de l'enregistrement", details: err.message });
  }
});

// PATCH /api/devices/:id — Modifier les paramètres d'un équipement (nom, emplacement, catégorie, sortie, critique)
router.patch('/:id', requireRole('AZURE_ADMIN', 'MANAGER'), async (req, res) => {
  try {
    const device = await prisma.device.findFirst({
      where: { id: req.params.id, ...(req.agencyId ? { agencyId: req.agencyId } : {}) },
    });
    if (!device) return res.status(404).json({ error: 'Équipement non trouvé' });

    const data = {};

    if (req.body?.name !== undefined) {
      const nc = sanitizeString(req.body.name, { minLength: 1, maxLength: 80, fieldName: 'Nom' });
      if (!nc.valid) return res.status(400).json({ error: nc.error });
      data.name = nc.value;
    }

    if (req.body?.location !== undefined) {
      const lc = sanitizeString(req.body.location, { minLength: 1, maxLength: 80, fieldName: 'Emplacement' });
      if (!lc.valid) return res.status(400).json({ error: lc.error });
      data.location = lc.value;
    }

    if (req.body?.category !== undefined && ALLOWED_CATEGORIES.includes(req.body.category)) {
      data.category = req.body.category;
    }

    if (req.body?.isCritical !== undefined) {
      data.isCritical = Boolean(req.body.isCritical);
    }

    if (req.body?.channel !== undefined) {
      const newCh = sanitizeInteger(req.body.channel, 0, 15, device.channel);
      data.channel = newCh;
      const mac = extractMac(device.deviceId);
      if (mac) data.deviceId = `${mac}:${newCh}`;
    }

    if (req.isAdmin && req.body?.ipAddress !== undefined) {
      const ipc = sanitizeIPv4(req.body.ipAddress);
      if (ipc.valid) data.ipAddress = ipc.value;
    }

    const updated = await prisma.device.update({ where: { id: device.id }, data });

    const io = req.app.get('io');
    if (io) io.to(`agency:${device.agencyId}`).emit('device:updated', sanitizeDevice(updated, false));

    res.json(sanitizeDevice(updated, req.isAdmin));
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(400).json({ error: 'Cette sortie est déjà attribuée à un autre équipement.' });
    }
    res.status(500).json({ error: err.message });
  }
});

// POST /api/devices/:id/sync — Re-synchronise et retrouve automatiquement le Shelly (MQTT + Wi-Fi local)
router.post('/:id/sync', requireRole('AZURE_ADMIN', 'MANAGER'), async (req, res) => {
  try {
    const device = await prisma.device.findFirst({
      where: { id: req.params.id, ...(req.agencyId ? { agencyId: req.agencyId } : {}) },
    });
    if (!device) return res.status(404).json({ error: 'Équipement non trouvé' });

    let ip = device.ipAddress;
    let model = device.model;
    let mac = extractMac(device.deviceId);

    // 1. Tester l'IP connue en local
    let status = ip ? await shellyClient.getStatus(ip, device.channel, { category: device.category }) : { success: false };

    // 2. Si l'IP ne répond pas mais qu'on connaît son adresse MAC, retrouver sa nouvelle IP DHCP
    if (!status.success && mac) {
      const resolved = await shellyScanner.resolveIpByMac(mac);
      if (resolved) {
        ip = resolved.ipAddress;
        model = resolved.model || model;
        status = await shellyClient.getStatus(ip, device.channel, { category: device.category });
      }
    }

    // 3. Si en ligne en LAN, enrichir modèle/MAC et s'assurer que MQTT est bien activé
    if (status.success && ip) {
      if (!model || !mac) {
        const info = await shellyClient.testConnection(ip, device.channel);
        if (info.online) {
          model = info.model || model;
          if (!mac && info.mac) mac = shellyScanner.normalizeMac(info.mac);
        }
      }
      void shellyClient
        .provisionMqttOnShelly(ip, mac, networkDiscovery.getLocalIp())
        .catch(() => {});
    }

    // 4. Sinon (ex: consultation à distance hors agence), interroger via MQTT RPC
    let onlineViaMqtt = false;
    if (!status.success) {
      const mqttSync = await shellyMqtt.requestDeviceStatusMqtt(device);
      if (mqttSync?.triggered) onlineViaMqtt = true;
    }

    const updated = await prisma.device.update({
      where: { id: device.id },
      data: {
        ipAddress: ip,
        model,
        deviceId: mac ? `${mac}:${device.channel}` : device.deviceId,
        isOnline: Boolean(status.success || onlineViaMqtt),
        ...(status.success
          ? { isOn: Boolean(status.isOn), powerWatts: Number(status.watts) || 0 }
          : {}),
      },
    });

    if (status.success && status.data) {
      const extracted = shellyArchive.extractChannelTelemetryFromRaw(status.data, device.channel);
      void shellyArchive.recordTelemetry(
        updated,
        { ...extracted, output: Boolean(status.isOn), activePowerW: Number(status.watts) || 0 },
        { channelNumber: device.channel, shellyMac: mac, source: 'lan_poll', dataQualityStatus: 'valid' }
      );
    }

    void shellyMqtt.registerDevice().catch(() => {});

    const io = req.app.get('io');
    if (io) io.to(`agency:${device.agencyId}`).emit('device:updated', sanitizeDevice(updated, false));

    res.json(sanitizeDevice(updated, req.isAdmin));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/devices/:id — Supprimer un équipement (Admin et Manager de l'agence)
router.delete('/:id', requireRole('AZURE_ADMIN', 'MANAGER'), async (req, res) => {
  try {
    const device = await prisma.device.findFirst({
      where: { id: req.params.id, ...(req.agencyId ? { agencyId: req.agencyId } : {}) },
    });
    if (!device) return res.status(404).json({ error: 'Équipement non trouvé' });

    await prisma.scenarioAction.deleteMany({ where: { deviceId: device.id } });
    await prisma.energyRecord.deleteMany({ where: { deviceId: device.id } });
    await prisma.shellyChannelState.deleteMany({ where: { deviceId: device.id } });
    await prisma.shellyTelemetryArchive.deleteMany({ where: { deviceId: device.id } });
    await prisma.device.delete({ where: { id: device.id } });
    void shellyMqtt.refreshRegistry().catch(() => {});

    const io = req.app.get('io');
    if (io) io.to(`agency:${device.agencyId}`).emit('device:deleted', { id: device.id });

    res.json({ success: true, message: 'Équipement supprimé' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/devices/:id/control — ON / OFF / TOGGLE / OPEN / CLOSE / STOP (Priorité MQTT hors-LAN + Repli Wi-Fi local)
router.post('/:id/control', async (req, res) => {
  const { action } = req.body;
  if (!['on', 'off', 'toggle', 'open', 'close', 'stop'].includes(action))
    return res.status(400).json({ error: 'Action invalide. Valeurs: on | off | toggle | open | close | stop' });

  const device = await prisma.device.findFirst({
    where: { id: req.params.id, ...(req.agencyId ? { agencyId: req.agencyId } : {}) },
  });
  if (!device) return res.status(404).json({ error: 'Équipement non trouvé' });

  if (device.isCritical && (action === 'off' || action === 'close' || (action === 'toggle' && device.isOn))) {
    return res.status(403).json({ error: 'Cet équipement est critique et ne peut pas être coupé.' });
  }

  const isCover = shellyClient.isCoverCategory(device.category);
  const targetOn =
    action === 'toggle'
      ? !device.isOn
      : action === 'on' || action === 'open'
        ? true
        : action === 'stop'
          ? device.isOn
          : false;

  const cmdArg =
    isCover || ['open', 'close', 'stop'].includes(action)
      ? action === 'on'
        ? 'open'
        : action === 'off'
          ? 'close'
          : action === 'toggle'
            ? targetOn
              ? 'open'
              : 'close'
            : action
      : targetOn;

  let ip = device.ipAddress;
  const mac = extractMac(device.deviceId);
  let newWatts = targetOn ? device.powerWatts || 60 : 0;

  try {
    // 1. Essayer en priorité par MQTT (permet de commander depuis la 4G loin de l'agence instantanément)
    let r = await shellyMqtt.controlDevice(device, cmdArg);

    // 2. Repli automatique sur HTTP Wi-Fi local si le Shelly n'est pas encore sur le broker MQTT
    if (!r.success && ip) {
      r = await shellyClient.control(ip, cmdArg, device.channel, { category: device.category });
      if (r.success) {
        // S'assurer en arrière-plan que MQTT est activé sur ce Shelly pour les prochaines commandes à distance
        void shellyClient
          .provisionMqttOnShelly(ip, mac, networkDiscovery.getLocalIp())
          .catch(() => {});
      }
    }

    // 3. Auto-guérison DHCP : si l'IP locale a changé, retrouver le Shelly via son adresse MAC et réessayer
    if (!r.success && mac) {
      const resolved = await shellyScanner.resolveIpByMac(mac);
      if (resolved && resolved.ipAddress) {
        ip = resolved.ipAddress;
        r = await shellyClient.control(ip, cmdArg, device.channel, { category: device.category });
        if (r.success) {
          void shellyClient
            .provisionMqttOnShelly(ip, mac, networkDiscovery.getLocalIp())
            .catch(() => {});
        }
      }
    }

    if (!r.success) {
      await prisma.device.update({ where: { id: device.id }, data: { isOnline: false } }).catch(() => {});
      return res.status(502).json({
        error: `Module Shelly hors ligne ou non connecté (MQTT / Wi-Fi).`,
      });
    }

    if (r.watts !== undefined) newWatts = r.watts;
  } catch (e) {
    return res.status(e.status || 502).json({ error: e.message });
  }

  const updated = await prisma.device.update({
    where: { id: device.id },
    data: { isOn: targetOn, isOnline: true, ipAddress: ip, powerWatts: newWatts },
  });

  void shellyArchive.recordTelemetry(
    updated,
    { output: targetOn, activePowerW: newWatts },
    { channelNumber: device.channel, shellyMac: mac, source: 'command', dataQualityStatus: 'valid' }
  );

  const io = req.app.get('io');
  if (io) io.to(`agency:${device.agencyId}`).emit('device:updated', sanitizeDevice(updated, false));

  res.json(sanitizeDevice(updated, req.isAdmin));
});

// GET /api/devices/:id/energy
router.get('/:id/energy', async (req, res) => {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const records = await prisma.energyRecord.findMany({
    where: { deviceId: req.params.id, recordedAt: { gte: since } },
    orderBy: { recordedAt: 'asc' },
  });
  res.json(records);
});

// Expose model, channel, deviceId (MAC) et isCritical au client pour l'écran Paramètres de l'équipement,
// tout en masquant l'ipAddress interne aux non-admins.
function sanitizeDevice(device, isAdmin) {
  if (isAdmin) return device;
  const { ipAddress, ...safe } = device;
  return safe;
}

module.exports = router;
