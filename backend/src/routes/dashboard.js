const express = require('express');
const prisma  = require('../lib/prisma');
const { authMiddleware, tenantGuard } = require('../middleware/auth');
const iloqSync = require('../services/iloqSync');

const router = express.Router();
router.use(authMiddleware, tenantGuard);

// GET /api/dashboard/:agencyId — full dashboard summary
router.get('/:agencyId', async (req, res) => {
  // Isolation multi-tenant : un MANAGER / OPERATOR ne peut consulter QUE sa propre agence.
  // Seul AZURE_ADMIN (req.agencyId === null) peut cibler une agence arbitraire.
  if (req.agencyId && req.params.agencyId !== req.agencyId) {
    return res.status(403).json({ error: 'Accès refusé à cette agence' });
  }
  const agencyId = req.params.agencyId;

  const [agency, allLocks, devices, recentEvents, recentExecutions] = await Promise.all([
    prisma.agency.findUnique({ where: { id: agencyId } }),

    prisma.lock.findMany({
      where: { agencyId },
      include: { events: { orderBy: { occurredAt: 'desc' }, take: 1 } }
    }),

    prisma.device.findMany({ where: { agencyId } }),

    prisma.lockEvent.findMany({
      where: { lock: { agencyId } },
      orderBy: { occurredAt: 'desc' },
      take: 10,
      include: { lock: { select: { name: true, location: true } } }
    }),

    prisma.scenarioExecution.findMany({
      where: { scenario: { agencyId } },
      orderBy: { triggeredAt: 'desc' },
      take: 5,
      include: { scenario: { select: { name: true } } }
    })
  ]);

  if (!agency) return res.status(404).json({ error: 'Agence non trouvée' });

  // Les serrures non programmées côté iLOQ ne sont pas affichées
  const locks = allLocks.filter((l) => !iloqSync.isHidden(l.iloqId));
  const visibleLockIds = new Set(locks.map((l) => l.id));
  const recentEventsVisible = recentEvents.filter((e) => visibleLockIds.has(e.lockId));

  // Compute stats
  const locksOpen   = locks.filter(l => l.status === 'open').length;
  const locksClosed = locks.filter(l => l.status === 'closed').length;
  const relayDevices = devices.filter(d => d.category !== 'METER');
  const devicesOn   = relayDevices.filter(d => d.isOn).length;

  // Mode de mesure énergétique
  const tariffRow = await prisma.energyTariff.findUnique({ where: { agencyId } });
  const cfg = require('../lib/tariff').resolveConfig(tariffRow);

  let totalWatts = 0;
  if (cfg.meteringMode === 'MAIN_METER' && cfg.mainMeterDeviceId) {
    const mainMeter = devices.find(d => d.id === cfg.mainMeterDeviceId);
    if (mainMeter) {
      totalWatts = mainMeter.powerWatts || 0;
    } else {
      totalWatts = relayDevices.filter(d => d.isOn).reduce((s, d) => s + (d.powerWatts || 0), 0);
    }
  } else {
    totalWatts = relayDevices.filter(d => d.isOn).reduce((s, d) => s + (d.powerWatts || 0), 0);
  }

  const alertsToday = await prisma.lockEvent.count({
    where: {
      lock: { agencyId },
      authorized: false,
      occurredAt: { gte: new Date(new Date().setHours(0,0,0,0)) }
    }
  });

  res.json({
    agency,
    meteringMode: cfg.meteringMode,
    mainMeterDeviceId: cfg.mainMeterDeviceId,
    stats: {
      locksTotal: locks.length,
      locksOpen,
      locksClosed,
      devicesTotal: relayDevices.length,
      devicesOn,
      metersTotal: devices.filter(d => d.category === 'METER').length,
      totalWatts: Math.round(totalWatts),
      alertsToday
    },
    locks,
    devices,
    recentEvents: recentEventsVisible,
    recentExecutions
  });
});

module.exports = router;
