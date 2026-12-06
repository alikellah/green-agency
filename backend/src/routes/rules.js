const express = require('express');
const prisma  = require('../lib/prisma');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// GET /api/rules?agencyId=xxx
router.get('/', async (req, res) => {
  const { agencyId } = req.query;
  const rules = await prisma.rule.findMany({
    where: agencyId ? { agencyId } : {},
    include: {
      executions: { orderBy: { triggeredAt: 'desc' }, take: 5 }
    },
    orderBy: { createdAt: 'desc' }
  });
  res.json(rules);
});

// POST /api/rules
router.post('/', async (req, res) => {
  const { agencyId, name, triggerType, triggerData, actions } = req.body;
  const rule = await prisma.rule.create({
    data: {
      agencyId, name, triggerType,
      triggerData: JSON.stringify(triggerData || {}),
      actions:     JSON.stringify(actions || [])
    }
  });
  res.status(201).json(rule);
});

// PATCH /api/rules/:id/toggle
router.patch('/:id/toggle', async (req, res) => {
  const rule = await prisma.rule.findUnique({ where: { id: req.params.id } });
  if (!rule) return res.status(404).json({ error: 'Règle non trouvée' });
  const updated = await prisma.rule.update({
    where: { id: req.params.id },
    data: { enabled: !rule.enabled }
  });
  res.json(updated);
});

// GET /api/rules/:id/executions
router.get('/:id/executions', async (req, res) => {
  const executions = await prisma.ruleExecution.findMany({
    where: { ruleId: req.params.id },
    orderBy: { triggeredAt: 'desc' },
    take: 50
  });
  res.json(executions);
});

module.exports = router;
