/**
 * Routes Scénarios — Moteur d'automatisation dynamique
 * Accès : MANAGER + OPERATOR (filtrés par tenant via tenantGuard)
 * Base : /api/scenarios
 */
const express = require('express');
const prisma  = require('../lib/prisma');
const { authMiddleware, tenantGuard } = require('../middleware/auth');
const { sanitizeString, sanitizeInteger } = require('../lib/sanitize');

const router = express.Router();
router.use(authMiddleware, tenantGuard);

// GET /api/scenarios — Liste les scénarios du tenant courant
router.get('/', async (req, res) => {
  try {
    const scenarios = await prisma.scenario.findMany({
      where:   { agencyId: req.agencyId || undefined },
      orderBy: { createdAt: 'desc' },
      include: {
        trigger:    { include: { lock: { select: { id: true, name: true } } } },
        actions:    { include: { device: { select: { id: true, name: true, category: true } } }, orderBy: { order: 'asc' } },
        executions: { orderBy: { triggeredAt: 'desc' }, take: 5 },
        _count:     { select: { executions: true } }
      }
    });
    res.json(scenarios);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/scenarios/:id — Détail d'un scénario
router.get('/:id', async (req, res) => {
  const scenario = await prisma.scenario.findFirst({
    where: { id: req.params.id, agencyId: req.agencyId || undefined },
    include: {
      trigger:    { include: { lock: true } },
      actions:    { include: { device: true }, orderBy: { order: 'asc' } },
      executions: { orderBy: { triggeredAt: 'desc' }, take: 20 }
    }
  });
  if (!scenario) return res.status(404).json({ error: 'Scénario non trouvé' });
  res.json(scenario);
});

// POST /api/scenarios — Créer un scénario complet (trigger + actions)
router.post('/', async (req, res) => {
  const nameCheck = sanitizeString(req.body?.name, { minLength: 1, maxLength: 100, fieldName: 'Nom du scénario' });
  if (!nameCheck.valid) return res.status(400).json({ error: nameCheck.error });

  const descCheck = sanitizeString(req.body?.description || '', { maxLength: 250, fieldName: 'Description' });
  if (!descCheck.valid) return res.status(400).json({ error: descCheck.error });

  const trigger = req.body?.trigger;
  if (!trigger?.type) return res.status(400).json({ error: 'Type de déclencheur requis' });

  const allowedTriggers = ['LOCK_OPENED', 'LOCK_CLOSED', 'SCHEDULE'];
  if (!allowedTriggers.includes(trigger.type)) {
    return res.status(400).json({ error: `Type de déclencheur invalide. Autorisés : ${allowedTriggers.join(', ')}` });
  }

  const rawActions = Array.isArray(req.body?.actions) ? req.body.actions : [];
  const allowedCommands = ['ON', 'OFF', 'TOGGLE'];

  const agencyId = req.agencyId || req.body.agencyId;
  if (!agencyId) return res.status(400).json({ error: 'agencyId manquant' });

  try {
    const scenario = await prisma.scenario.create({
      data: {
        agencyId,
        name:            nameCheck.value,
        description:     descCheck.value,
        isActive:        true,
        createdByUserId: req.user.id,
        trigger: {
          create: {
            type:         trigger.type,
            lockId:       trigger.lockId ? sanitizeString(trigger.lockId, { maxLength: 200 }).value : null,
            scheduleExpr: trigger.scheduleExpr ? sanitizeString(trigger.scheduleExpr, { maxLength: 50 }).value : null,
            deviceId:     trigger.deviceId ? sanitizeString(trigger.deviceId, { maxLength: 100 }).value : null,
          }
        },
        actions: {
          create: rawActions.map((a, idx) => ({
            deviceId: sanitizeString(a.deviceId, { maxLength: 100 }).value || '',
            command:  allowedCommands.includes(a.command) ? a.command : 'ON',
            delayMs:  sanitizeInteger(a.delayMs, 0, 3600000, 0),
            order:    sanitizeInteger(a.order ?? idx, 0, 100, idx),
          }))
        }
      },
      include: {
        trigger: { include: { lock: { select: { id: true, name: true } } } },
        actions: { include: { device: { select: { id: true, name: true } } }, orderBy: { order: 'asc' } }
      }
    });
    res.status(201).json(scenario);
  } catch (err) {
    res.status(500).json({ error: 'Erreur création scénario', details: err.message });
  }
});

// PUT /api/scenarios/:id — Mettre à jour un scénario (trigger + actions remplacés)
router.put('/:id', async (req, res) => {
  const existing = await prisma.scenario.findFirst({
    where: { id: req.params.id, agencyId: req.agencyId || undefined }
  });
  if (!existing) return res.status(404).json({ error: 'Scénario non trouvé' });

  const nameCheck = req.body?.name !== undefined
    ? sanitizeString(req.body.name, { minLength: 1, maxLength: 100, fieldName: 'Nom du scénario' })
    : { valid: true, value: existing.name };
  if (!nameCheck.valid) return res.status(400).json({ error: nameCheck.error });

  const descCheck = req.body?.description !== undefined
    ? sanitizeString(req.body.description || '', { maxLength: 250, fieldName: 'Description' })
    : { valid: true, value: existing.description };
  if (!descCheck.valid) return res.status(400).json({ error: descCheck.error });

  const trigger = req.body?.trigger;
  const rawActions = Array.isArray(req.body?.actions) ? req.body.actions : [];
  const allowedCommands = ['ON', 'OFF', 'TOGGLE'];
  const allowedTriggers = ['LOCK_OPENED', 'LOCK_CLOSED', 'SCHEDULE'];

  if (trigger && !allowedTriggers.includes(trigger.type)) {
    return res.status(400).json({ error: `Type de déclencheur invalide. Autorisés : ${allowedTriggers.join(', ')}` });
  }

  try {
    // Supprimer trigger et actions existants, puis recréer
    await prisma.scenarioTrigger.deleteMany({ where: { scenarioId: existing.id } });
    await prisma.scenarioAction.deleteMany({ where: { scenarioId: existing.id } });

    const updated = await prisma.scenario.update({
      where: { id: existing.id },
      data: {
        name:        nameCheck.value,
        description: descCheck.value,
        isActive:    req.body?.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive,
        trigger: trigger ? {
          create: {
            type:         trigger.type,
            lockId:       trigger.lockId ? sanitizeString(trigger.lockId, { maxLength: 200 }).value : null,
            scheduleExpr: trigger.scheduleExpr ? sanitizeString(trigger.scheduleExpr, { maxLength: 50 }).value : null,
            deviceId:     trigger.deviceId ? sanitizeString(trigger.deviceId, { maxLength: 100 }).value : null,
          }
        } : undefined,
        actions: {
          create: rawActions.map((a, idx) => ({
            deviceId: sanitizeString(a.deviceId, { maxLength: 100 }).value || '',
            command:  allowedCommands.includes(a.command) ? a.command : 'ON',
            delayMs:  sanitizeInteger(a.delayMs, 0, 3600000, 0),
            order:    sanitizeInteger(a.order ?? idx, 0, 100, idx),
          }))
        }
      },
      include: {
        trigger: true,
        actions: { orderBy: { order: 'asc' } }
      }
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/scenarios/:id/toggle — Activer / désactiver
router.patch('/:id/toggle', async (req, res) => {
  const scenario = await prisma.scenario.findFirst({
    where: { id: req.params.id, agencyId: req.agencyId || undefined }
  });
  if (!scenario) return res.status(404).json({ error: 'Scénario non trouvé' });

  const updated = await prisma.scenario.update({
    where: { id: scenario.id },
    data:  { isActive: !scenario.isActive }
  });
  res.json(updated);
});

// DELETE /api/scenarios/:id
router.delete('/:id', async (req, res) => {
  const scenario = await prisma.scenario.findFirst({
    where: { id: req.params.id, agencyId: req.agencyId || undefined }
  });
  if (!scenario) return res.status(404).json({ error: 'Scénario non trouvé' });

  await prisma.scenario.delete({ where: { id: scenario.id } });
  res.json({ success: true });
});

// GET /api/scenarios/:id/executions — Historique des exécutions
router.get('/:id/executions', async (req, res) => {
  const executions = await prisma.scenarioExecution.findMany({
    where:   { scenarioId: req.params.id },
    orderBy: { triggeredAt: 'desc' },
    take:    50
  });
  res.json(executions);
});

module.exports = router;
