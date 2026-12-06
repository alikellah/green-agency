/**
 * Routes Énergie — filtrées par tenant
 * Base : /api/energy
 *   GET  /summary   → puissance en direct / historique par équipement (graphique)
 *   GET  /billing   → consommation du cycle de facturation + coût par tranches (MAD) + comparaison cycle précédent
 *   GET  /config    → date de facturation + grille de tranches
 *   PUT  /config    → modifie la date de facturation (client) / les tranches (admin)
 */
const express = require('express');
const prisma  = require('../lib/prisma');
const { authMiddleware, tenantGuard } = require('../middleware/auth');
const tariff  = require('../lib/tariff');

const router = express.Router();
router.use(authMiddleware, tenantGuard);

/** Agence ciblée : le client = la sienne ; l'admin = ?agencyId=… obligatoire. */
function targetAgency(req) {
  return req.agencyId || req.query.agencyId || req.body?.agencyId || null;
}

async function loadConfig(agencyId) {
  const row = await prisma.energyTariff.findUnique({ where: { agencyId } });
  const cfg = tariff.resolveConfig(row);

  // Récupérer les compteurs disponibles dans l'agence (category METER)
  const meters = await prisma.device.findMany({
    where: { agencyId, category: 'METER' },
    select: { id: true, name: true, location: true, isOnline: true, powerWatts: true, model: true }
  });

  let mainMeter = null;
  if (cfg.mainMeterDeviceId) {
    mainMeter = await prisma.device.findUnique({
      where: { id: cfg.mainMeterDeviceId },
      select: { id: true, name: true, location: true, isOnline: true, powerWatts: true, model: true }
    });
  }

  return {
    ...cfg,
    mainMeter,
    availableMeters: meters
  };
}

const dayKey = (d) => {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
};

/**
 * Consommation (kWh) de chaque équipement sur [from, to).
 * Somme des deltas POSITIFS du compteur cumulé (robuste aux remises à zéro du compteur Shelly).
 */
async function consumption(devices, from, to) {
  const byDevice = {};
  const byDay = {};
  let total = 0;

  await Promise.all(devices.map(async (dev) => {
    const baseline = await prisma.energyRecord.findFirst({
      where: { deviceId: dev.id, recordedAt: { lt: from } },
      orderBy: { recordedAt: 'desc' },
      select: { kwhTotal: true },
    });
    const records = await prisma.energyRecord.findMany({
      where: { deviceId: dev.id, recordedAt: { gte: from, lt: to } },
      orderBy: { recordedAt: 'asc' },
      select: { kwhTotal: true, recordedAt: true },
    });

    let prev = baseline ? baseline.kwhTotal : (records[0]?.kwhTotal ?? 0);
    let sum = 0;
    for (const r of records) {
      const delta = r.kwhTotal - prev;
      if (delta > 0) {
        sum += delta;
        const k = dayKey(r.recordedAt);
        byDay[k] = (byDay[k] || 0) + delta;
      }
      prev = r.kwhTotal;
    }
    byDevice[dev.id] = sum;
    total += sum;
  }));

  return { kwh: total, byDevice, byDay };
}

const pct = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);

// ── GET /api/energy/config ───────────────────────────────────────────────────
router.get('/config', async (req, res) => {
  const agencyId = targetAgency(req);
  if (!agencyId) return res.status(400).json({ error: 'agencyId requis' });
  res.json(await loadConfig(agencyId));
});

// ── PUT /api/energy/config ───────────────────────────────────────────────────
router.put('/config', async (req, res) => {
  const agencyId = targetAgency(req);
  if (!agencyId) return res.status(400).json({ error: 'agencyId requis' });

  const existingRow = await prisma.energyTariff.findUnique({ where: { agencyId } });
  const currentCfg = tariff.resolveConfig(existingRow);

  const data = {};
  if (req.body.billingDay !== undefined) data.billingDay = tariff.clampBillingDay(req.body.billingDay);

  let newMeteringMode = req.body.meteringMode !== undefined ? req.body.meteringMode : currentCfg.meteringMode;
  let newMainMeterId = req.body.mainMeterDeviceId !== undefined
    ? (typeof req.body.mainMeterDeviceId === 'string' ? req.body.mainMeterDeviceId.trim() : null)
    : currentCfg.mainMeterDeviceId;

  if (newMeteringMode && !['DEVICES_SUM', 'MAIN_METER'].includes(newMeteringMode)) {
    return res.status(400).json({ error: 'Mode de mesure invalide (DEVICES_SUM ou MAIN_METER)' });
  }

  let tranches = currentCfg.tranches;
  // La grille tarifaire (tranches + seuil) est réservée à l'administrateur Azure.
  if (req.body.tranches !== undefined || req.body.selectiveThreshold !== undefined) {
    if (!req.isAdmin) return res.status(403).json({ error: 'Seul l\'administrateur peut modifier la grille tarifaire' });
    if (req.body.tranches !== undefined) {
      const parsedTranches = tariff.normalizeTranches(req.body.tranches);
      if (!parsedTranches) return res.status(400).json({ error: 'Grille de tranches invalide' });
      tranches = parsedTranches;
    }
    if (req.body.selectiveThreshold !== undefined) {
      const th = Number(req.body.selectiveThreshold);
      if (!Number.isFinite(th) || th < 0) return res.status(400).json({ error: 'Seuil invalide' });
      data.selectiveThreshold = th;
    }
  }

  data.tranchesJson = JSON.stringify({
    tranches,
    meteringMode: newMeteringMode,
    mainMeterDeviceId: newMainMeterId,
  });

  await prisma.energyTariff.upsert({
    where: { agencyId },
    update: data,
    create: { agencyId, ...data },
  });
  res.json(await loadConfig(agencyId));
});

// ── GET /api/energy/billing ──────────────────────────────────────────────────
router.get('/billing', async (req, res) => {
  try {
    const agencyId = targetAgency(req);
    if (!agencyId) return res.status(400).json({ error: 'agencyId requis' });

    const cfg = await loadConfig(agencyId);
    // Prévisualisation d'une autre date de facturation sans l'enregistrer
    if (req.query.billingDay !== undefined) cfg.billingDay = tariff.clampBillingDay(req.query.billingDay);

    const now = new Date();
    const { start, end, prevStart, prevEnd } = tariff.cycleBounds(cfg.billingDay, now);

    const allDevices = await prisma.device.findMany({
      where: { agencyId },
      select: { id: true, name: true, location: true, category: true, isOnline: true }
    });

    const isMainMeterMode = cfg.meteringMode === 'MAIN_METER' && cfg.mainMeterDeviceId;
    const mainMeter = isMainMeterMode ? allDevices.find(d => d.id === cfg.mainMeterDeviceId) : null;

    // Si le mode compteur principal est actif, le total d'agence provient du compteur
    const targetBillingDevices = mainMeter
      ? [mainMeter]
      : allDevices.filter(d => d.category !== 'METER');

    const elapsedMs = Math.max(1, now.getTime() - start.getTime());
    const prevSameEnd = new Date(Math.min(prevEnd.getTime(), prevStart.getTime() + elapsedMs));

    const [curTotal, prevTotal, prevToDateTotal, curAllDevices] = await Promise.all([
      consumption(targetBillingDevices, start, end),
      consumption(targetBillingDevices, prevStart, prevEnd),
      consumption(targetBillingDevices, prevStart, prevSameEnd),
      consumption(allDevices, start, end),
    ]);

    const curCost = tariff.computeCost(curTotal.kwh, cfg);
    const prevCost = tariff.computeCost(prevTotal.kwh, cfg);
    const prevToDateCost = tariff.computeCost(prevToDateTotal.kwh, cfg);

    // Projection fin de cycle
    const cycleMs = end.getTime() - start.getTime();
    const projectedKwh = curTotal.kwh > 0 ? curTotal.kwh * (cycleMs / elapsedMs) : 0;
    const projectedCost = tariff.computeCost(projectedKwh, cfg);

    // Courbe jour par jour (index 1..N du cycle) : cycle courant vs précédent
    const DAY = 86400000;
    const cycleDays = Math.round(cycleMs / DAY);
    const elapsedDays = Math.min(cycleDays, Math.floor(elapsedMs / DAY) + 1);
    const daily = [];
    for (let i = 0; i < cycleDays; i++) {
      const dCur = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const dPrev = new Date(prevStart.getFullYear(), prevStart.getMonth(), prevStart.getDate() + i);
      daily.push({
        day: i + 1,
        date: dayKey(dCur),
        currentKwh: i < elapsedDays ? Math.round((curTotal.byDay[dayKey(dCur)] || 0) * 1000) / 1000 : null,
        previousKwh: dPrev < prevEnd ? Math.round((prevTotal.byDay[dayKey(dPrev)] || 0) * 1000) / 1000 : null,
      });
    }

    const byDevice = allDevices
      .map((d) => {
        const kwh = curAllDevices.byDevice[d.id] || 0;
        const isMain = d.id === cfg.mainMeterDeviceId;
        return {
          deviceId: d.id,
          name: d.name,
          location: d.location,
          category: d.category,
          isMainMeter: isMain,
          kwh: Math.round(kwh * 1000) / 1000,
          cost: curTotal.kwh > 0 ? tariff.round2(curCost.total * (kwh / curTotal.kwh)) : 0,
          share: curTotal.kwh > 0 ? Math.round((kwh / curTotal.kwh) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => (b.isMainMeter ? 1 : 0) - (a.isMainMeter ? 1 : 0) || b.kwh - a.kwh);

    res.json({
      currency: tariff.CURRENCY,
      config: cfg,
      current:  { from: start, to: end, now, kwh: round3(curTotal.kwh), cost: curCost.total, breakdown: curCost.lines, mode: curCost.mode },
      previous: { from: prevStart, to: prevEnd, kwh: round3(prevTotal.kwh), cost: prevCost.total, breakdown: prevCost.lines },
      previousToDate: { kwh: round3(prevToDateTotal.kwh), cost: prevToDateCost.total },
      comparison: {
        kwhDiff: round3(curTotal.kwh - prevToDateTotal.kwh),
        costDiff: tariff.round2(curCost.total - prevToDateCost.total),
        kwhPct: pct(curTotal.kwh, prevToDateTotal.kwh),
        costPct: pct(curCost.total, prevToDateCost.total),
      },
      forecast: { kwh: round3(projectedKwh), cost: projectedCost.total },
      daily,
      byDevice,
    });
  } catch (err) {
    console.error('[Energy] /billing :', err.message);
    res.status(500).json({ error: 'Calcul de la facturation impossible' });
  }
});

const round3 = (n) => Math.round(n * 1000) / 1000;

// ── GET /api/energy/summary?period=day|week|month ────────────────────────────
router.get('/summary', async (req, res) => {
  const { period = 'day' } = req.query;
  const agencyId = targetAgency(req);

  const periodMap = { day: 24, week: 168, month: 720 };
  const hours = periodMap[period] || 24;
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);

  const devices = await prisma.device.findMany({
    where: agencyId ? { agencyId } : {},
    select: { id: true, name: true },
  });

  const summaries = await Promise.all(devices.map(async (dev) => {
    const records = await prisma.energyRecord.findMany({
      where: { deviceId: dev.id, recordedAt: { gte: since } },
      orderBy: { recordedAt: 'asc' },
    });
    let totalKwh = 0;
    for (let i = 1; i < records.length; i++) {
      const d = records[i].kwhTotal - records[i - 1].kwhTotal;
      if (d > 0) totalKwh += d;
    }
    const avgWatts = records.length > 0 ? records.reduce((s, r) => s + r.watts, 0) / records.length : 0;
    return { deviceId: dev.id, deviceName: dev.name, totalKwh, avgWatts, records };
  }));

  const grandTotalKwh = summaries.reduce((s, d) => s + d.totalKwh, 0);
  res.json({ period, since, grandTotalKwh, devices: summaries });
});

// ── GET /api/energy/history — Historique des cycles de facturation passés ────
router.get('/history', async (req, res) => {
  try {
    const agencyId = targetAgency(req);
    if (!agencyId) return res.status(400).json({ error: 'agencyId requis' });

    const cfg = await loadConfig(agencyId);
    const monthsBack = Math.min(parseInt(req.query.months) || 6, 24);
    const allDevices = await prisma.device.findMany({ where: { agencyId }, select: { id: true, name: true, location: true, category: true } });

    const isMainMeterMode = cfg.meteringMode === 'MAIN_METER' && cfg.mainMeterDeviceId;
    const mainMeter = isMainMeterMode ? allDevices.find(d => d.id === cfg.mainMeterDeviceId) : null;
    const targetBillingDevices = mainMeter ? [mainMeter] : allDevices.filter(d => d.category !== 'METER');

    const history = [];
    const now = new Date();

    for (let i = 0; i < monthsBack; i++) {
      const refDate = new Date(now.getFullYear(), now.getMonth() - i, cfg.billingDay + 1);
      const { start, end } = tariff.cycleBounds(cfg.billingDay, refDate);

      const periodConsumption = await consumption(targetBillingDevices, start, end);
      const costResult = tariff.computeCost(periodConsumption.kwh, cfg);

      const label = start.toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });

      history.push({
        cycleIndex: i,
        monthLabel: label,
        from: start,
        to: end,
        kwh: round3(periodConsumption.kwh),
        cost: costResult.total,
        currency: tariff.CURRENCY,
        mode: costResult.mode,
        breakdown: costResult.lines,
      });
    }

    res.json({
      agencyId,
      billingDay: cfg.billingDay,
      currency: tariff.CURRENCY,
      cycles: history,
    });
  } catch (err) {
    console.error('[Energy] /history :', err.message);
    res.status(500).json({ error: 'Historique de facturation indisponible' });
  }
});

module.exports = router;
