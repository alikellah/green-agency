/**
 * Routes Serrures — Filtrées par Tenant
 * Base : /api/locks
 */
const express = require('express');
const prisma  = require('../lib/prisma');
const { authMiddleware, tenantGuard, requireRole } = require('../middleware/auth');
const iloqSync = require('../services/iloqSync');
const { sanitizeString, sanitizeInteger } = require('../lib/sanitize');

const router = express.Router();
router.use(authMiddleware, tenantGuard);

// GET /api/locks — Liste les serrures du tenant
router.get('/', async (req, res) => {
  const locks = await prisma.lock.findMany({
    where:   req.agencyId ? { agencyId: req.agencyId } : {},
    orderBy: { name: 'asc' },
    include: {
      events: { orderBy: { occurredAt: 'desc' }, take: 1 }
    }
  });
  // Les serrures non programmées côté iLOQ ne sont jamais affichées
  res.json(locks.filter((l) => !iloqSync.isHidden(l.iloqId)));
});

// GET /api/locks/:id/events — Historique des événements
router.get('/:id/events', async (req, res) => {
  const limit = sanitizeInteger(req.query.limit, 1, 100, 50);
  const offset = sanitizeInteger(req.query.offset, 0, 100000, 0);

  // Vérifier que la serrure appartient au tenant
  const lock = await prisma.lock.findFirst({
    where: { id: req.params.id, ...(req.agencyId ? { agencyId: req.agencyId } : {}) }
  });
  if (!lock) return res.status(404).json({ error: 'Serrure non trouvée' });

  const cutoffTime = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const events = await prisma.lockEvent.findMany({
    where:   { lockId: lock.id, occurredAt: { gte: cutoffTime } },
    orderBy: { occurredAt: 'desc' },
    take:    limit,
    skip:    offset
  });
  res.json(events);
});

// GET /api/locks/:id/status
router.get('/:id/status', async (req, res) => {
  const lock = await prisma.lock.findFirst({
    where: { id: req.params.id, ...(req.agencyId ? { agencyId: req.agencyId } : {}) },
    include: { events: { orderBy: { occurredAt: 'desc' }, take: 1 } }
  });
  if (!lock) return res.status(404).json({ error: 'Serrure non trouvée' });
  res.json({ id: lock.id, status: lock.status, lastEvent: lock.events[0] || null });
});

// POST /api/locks/:id/confirm-status — L'utilisateur confirme s'il s'agit d'une ouverture ou fermeture
router.post('/:id/confirm-status', async (req, res) => {
  const { status } = req.body; // 'open' | 'closed'
  if (status !== 'open' && status !== 'closed') {
    return res.status(400).json({ error: 'Statut invalide. Attendu : "open" ou "closed"' });
  }

  const lock = await prisma.lock.findFirst({
    where: { id: req.params.id, ...(req.agencyId ? { agencyId: req.agencyId } : {}) },
  });
  if (!lock) return res.status(404).json({ error: 'Serrure non trouvée' });

  const eventType = status === 'open' ? 'opened' : 'closed';

  // Mettre à jour la serrure
  const updatedLock = await prisma.lock.update({
    where: { id: lock.id },
    data:  { status, lastEventAt: new Date() }
  });

  // Créer l'événement confirmé
  const event = await prisma.lockEvent.create({
    data: {
      lockId: lock.id,
      userName: req.user?.name || 'Utilisateur',
      eventType,
      occurredAt: new Date(),
      authorized: true,
      description: `Confirmation utilisateur : ${status === 'open' ? 'Ouverture' : 'Fermeture'}`
    }
  });

  // Émettre Socket.IO
  const io = req.app.get('io');
  if (io) {
    io.to(`agency:${lock.agencyId}`).emit('lock:event', {
      lock: { id: updatedLock.id, name: updatedLock.name, location: updatedLock.location, status },
      event
    });
    io.to(`agency:${lock.agencyId}`).emit('lock:status', {
      id: updatedLock.id, name: updatedLock.name, status
    });
  }

  // Déclencher les scénarios d'automatisation
  const ruleEngine = req.app.get('ruleEngine');
  if (ruleEngine) {
    const eventName = status === 'open' ? 'lock.opened' : 'lock.closed';
    ruleEngine.emit(eventName, { agencyId: lock.agencyId, lockId: lock.id });
  }

  res.json({ success: true, lock: updatedLock, event });
});

// POST /api/locks — Ajouter une serrure manuellement (Admin seulement)
router.post('/', requireRole('AZURE_ADMIN'), async (req, res) => {
  const iloqCheck = sanitizeString(req.body?.iloqId, { minLength: 1, maxLength: 80, fieldName: 'iLOQ ID' });
  if (!iloqCheck.valid) return res.status(400).json({ error: iloqCheck.error });

  const nameCheck = sanitizeString(req.body?.name, { minLength: 1, maxLength: 80, fieldName: 'Nom de la serrure' });
  if (!nameCheck.valid) return res.status(400).json({ error: nameCheck.error });

  const locCheck = sanitizeString(req.body?.location || 'Non assigné', { maxLength: 80, fieldName: 'Emplacement' });
  if (!locCheck.valid) return res.status(400).json({ error: locCheck.error });

  const targetAgencyId = req.body?.agencyId || req.agencyId;
  if (!targetAgencyId) return res.status(400).json({ error: 'agencyId requis' });

  try {
    const lock = await prisma.lock.create({
      data: { iloqId: iloqCheck.value, name: nameCheck.value, location: locCheck.value, agencyId: targetAgencyId }
    });
    res.status(201).json(lock);
  } catch (err) {
    if (err.code === 'P2002')
      return res.status(400).json({ error: `iLOQ ID "${iloqCheck.value}" déjà enregistré` });
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/locks/:id — Modifier (nom, localisation)
router.patch('/:id', async (req, res) => {
  const lock = await prisma.lock.findFirst({
    where: { id: req.params.id, ...(req.agencyId ? { agencyId: req.agencyId } : {}) }
  });
  if (!lock) return res.status(404).json({ error: 'Serrure non trouvée' });

  const data = {};
  if (req.body.name !== undefined) {
    const nameCheck = sanitizeString(req.body.name, { minLength: 1, maxLength: 80, fieldName: 'Nom' });
    if (!nameCheck.valid) return res.status(400).json({ error: nameCheck.error });
    data.name = nameCheck.value;
  }
  if (req.body.location !== undefined) {
    const locCheck = sanitizeString(req.body.location, { maxLength: 80, fieldName: 'Emplacement' });
    if (!locCheck.valid) return res.status(400).json({ error: locCheck.error });
    data.location = locCheck.value;
  }

  const updated = await prisma.lock.update({
    where: { id: lock.id },
    data
  });
  res.json(updated);
});

// DELETE /api/locks/:id — Admin seulement
router.delete('/:id', requireRole('AZURE_ADMIN'), async (req, res) => {
  try {
    const lock = await prisma.lock.findUnique({ where: { id: req.params.id } });
    if (!lock) return res.status(404).json({ error: 'Serrure non trouvée' });

    await prisma.scenarioTrigger.deleteMany({ where: { lockId: lock.id } });
    await prisma.lockEvent.deleteMany({ where: { lockId: lock.id } });
    await prisma.lock.delete({ where: { id: lock.id } });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
