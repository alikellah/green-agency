/**
 * Routes Admin — Gestion des Tenants (Agences) & Extraction Excel Shelly
 * Accès exclusif : AZURE_ADMIN uniquement
 * Base : /api/admin/tenants
 */
const express = require('express');
const prisma  = require('../../lib/prisma');
const crypto  = require('crypto');
const { authMiddleware, requireRole } = require('../../middleware/auth');
const shellyArchive = require('../../services/shellyArchiveService');
const shellyMqtt = require('../../services/shellyMqttService');
const shellyExport = require('../../services/shellyExportService');

const router = express.Router();

const TICKET_SECRET = `${process.env.JWT_SECRET || 'green-agency-secret'}:shelly-xlsx-ticket`;

function createDownloadTicket(payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TICKET_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyDownloadTicket(ticket, expectedAgencyId) {
  if (!ticket || typeof ticket !== 'string' || !ticket.includes('.')) return null;
  const [data, sig] = ticket.split('.');
  const expectedSig = crypto.createHmac('sha256', TICKET_SECRET).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed || parsed.agencyId !== expectedAgencyId) return null;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

// GET /api/admin/tenants/:id/shelly-export — Téléchargement direct du fichier `.xlsx` (Bearer JWT OU ticket signé 90s pour Mobile)
router.get('/:id/shelly-export', async (req, res, next) => {
  const ticketPayload = req.query?.ticket ? verifyDownloadTicket(String(req.query.ticket), req.params.id) : null;

  if (!ticketPayload) {
    // Authentification classique par en-tête Authorization: Bearer <jwt>
    return authMiddleware(req, res, () =>
      requireRole('AZURE_ADMIN')(req, res, () => handleShellyExport(req, res, next))
    );
  }

  return handleShellyExport(req, res, next, ticketPayload);
});

async function handleShellyExport(req, res, next, ticketOverride = null) {
  try {
    const preset = String(ticketOverride?.preset || req.query?.preset || '24h');
    const from = ticketOverride?.from || (typeof req.query?.from === 'string' ? req.query.from : undefined);
    const to = ticketOverride?.to || (typeof req.query?.to === 'string' ? req.query.to : undefined);

    const result = await shellyExport.generateAgencyShellyExcel(req.params.id, { preset, from, to });

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('Content-Length', String(result.buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    return res.send(result.buffer);
  } catch (err) {
    return next(err);
  }
}

// Toutes les routes suivantes exigent un JWT AZURE_ADMIN
router.use(authMiddleware, requireRole('AZURE_ADMIN'));

// GET /api/admin/tenants/archive-stats — État de la sauvegarde active anti-saturation & du broker MQTT
router.get('/archive-stats', async (req, res) => {
  try {
    const stats = await shellyArchive.getArchiveStats();
    res.json({
      ...stats,
      mqtt: shellyMqtt.getMqttStatus(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/tenants/archive-compact — Déclencher manuellement la compaction / purge anti-saturation
router.post('/archive-compact', async (req, res) => {
  try {
    const run = await shellyArchive.compactAndPruneArchive();
    const stats = await shellyArchive.getArchiveStats();
    res.json({ run, stats, mqtt: shellyMqtt.getMqttStatus() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/tenants/:id/shelly-export-ticket — Génère un ticket signé de 90 secondes pour télécharger l'Excel sur mobile/navigateur
router.post('/:id/shelly-export-ticket', async (req, res) => {
  try {
    const agency = await prisma.agency.findUnique({
      where: { id: req.params.id },
      select: { id: true, name: true },
    });
    if (!agency) return res.status(404).json({ error: 'Agence non trouvée' });

    const preset = typeof req.body?.preset === 'string' ? req.body.preset : '24h';
    const from = typeof req.body?.from === 'string' && req.body.from.trim() ? req.body.from.trim() : undefined;
    const to = typeof req.body?.to === 'string' && req.body.to.trim() ? req.body.to.trim() : undefined;

    const ticket = createDownloadTicket({
      agencyId: agency.id,
      preset,
      from,
      to,
      exp: Date.now() + 90_000, // Valable 90 secondes
    });

    const qs = new URLSearchParams({ ticket });
    res.json({
      ticket,
      path: `/api/admin/tenants/${agency.id}/shelly-export?${qs.toString()}`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/tenants — Liste toutes les agences avec stats
router.get('/', async (req, res) => {
  const agencies = await prisma.agency.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      _count: { select: { users: true, devices: true, locks: true, scenarios: true } },
      iloqConfig: { select: { webhookToken: true, apiUrl: true } },
    }
  });
  res.json(agencies);
});

// GET /api/admin/tenants/:id — Détail d'une agence
router.get('/:id', async (req, res) => {
  const agency = await prisma.agency.findUnique({
    where: { id: req.params.id },
    include: {
      users:     { select: { id: true, email: true, name: true, role: true, createdAt: true } },
      devices:   true,
      locks:     true,
      scenarios: { include: { trigger: true, _count: { select: { actions: true } } } },
      iloqConfig: true,
    }
  });
  if (!agency) return res.status(404).json({ error: 'Agence non trouvée' });
  res.json(agency);
});

// POST /api/admin/tenants — Créer une nouvelle agence
router.post('/', async (req, res) => {
  const { name, address, timezone = 'Africa/Casablanca', networkCidr } = req.body;
  if (!name || !address) return res.status(400).json({ error: 'Nom et adresse requis' });

  const agency = await prisma.agency.create({
    data: { name, address, timezone, networkCidr, isActive: true }
  });

  // Créer automatiquement une IloqConfig avec un token aléatoire
  const webhookToken = crypto.randomBytes(24).toString('hex');
  await prisma.iloqConfig.create({
    data: { agencyId: agency.id, webhookToken }
  });

  // Notifier via WebSocket
  const io = req.app.get('io');
  if (io) io.emit('admin:tenant-created', { id: agency.id, name: agency.name });

  res.status(201).json({ ...agency, webhookToken });
});

// PATCH /api/admin/tenants/:id — Modifier une agence
router.patch('/:id', async (req, res) => {
  const { name, address, timezone, networkCidr, isActive } = req.body;
  const updated = await prisma.agency.update({
    where: { id: req.params.id },
    data:  { name, address, timezone, networkCidr, isActive }
  });
  res.json(updated);
});

// DELETE /api/admin/tenants/:id — Archiver (soft delete = isActive: false)
router.delete('/:id', async (req, res) => {
  await prisma.agency.update({
    where: { id: req.params.id },
    data:  { isActive: false }
  });
  res.json({ success: true, message: 'Agence archivée' });
});

module.exports = router;
