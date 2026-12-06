const express = require('express');
const prisma  = require('../lib/prisma');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// GET /api/agencies
router.get('/', async (req, res) => {
  const agencies = await prisma.agency.findMany({
    include: { _count: { select: { locks: true, devices: true } } }
  });
  res.json(agencies);
});

// GET /api/agencies/:id
router.get('/:id', async (req, res) => {
  const agency = await prisma.agency.findUnique({
    where: { id: req.params.id },
    include: {
      locks: { orderBy: { name: 'asc' } },
      devices: { orderBy: { name: 'asc' } },
      rules: { where: { enabled: true } }
    }
  });
  if (!agency) return res.status(404).json({ error: 'Agence non trouvée' });
  res.json(agency);
});

// POST /api/agencies
router.post('/', async (req, res) => {
  const { name, address, timezone } = req.body;
  const agency = await prisma.agency.create({
    data: { name, address, timezone: timezone || 'Africa/Casablanca' }
  });
  res.status(201).json(agency);
});

module.exports = router;
