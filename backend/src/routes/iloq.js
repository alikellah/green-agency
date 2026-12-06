/**
 * Routes iLOQ REST API v2
 * Base : /api/iloq
 *
 * Sécurité :
 *   - Toutes les routes nécessitent un JWT valide (authMiddleware)
 *   - /locks et /locks/assign : réservés à AZURE_ADMIN
 *   - /logs                   : accessible à MANAGER et OPERATOR (tenant-scoped)
 */

const express = require('express');
const prisma  = require('../lib/prisma');
const { authMiddleware, requireRole, tenantGuard } = require('../middleware/auth');
const iloq    = require('../integrations/iloq');
const iloqSync = require('../services/iloqSync');

const router = express.Router();

// Toutes les routes nécessitent une authentification JWT
router.use(authMiddleware);

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/iloq/locks
// Récupère la liste brute des serrures depuis l'API iLOQ.
// Réservé AZURE_ADMIN. Utilisé dans la page d'administration pour choisir
// quelles serrures affecter à quelle agence.
// ──────────────────────────────────────────────────────────────────────────────
router.get('/locks', requireRole('AZURE_ADMIN'), async (req, res) => {
  try {
    // La connexion est automatique (services/iloqSync) : on lit le cache.
    // ?refresh=1 force une resynchronisation immédiate.
    if (req.query.refresh === '1' || iloqSync.getState().lastSyncAt === null) {
      await iloqSync.sync();
    }
    const st = iloqSync.getState();
    if (!st.connected) {
      return res.status(502).json({
        error: 'Impossible de contacter l\'API iLOQ',
        detail: st.error,
        status: iloqSync.publicState(),
      });
    }

    // Indique l'agence à laquelle chaque serrure est déjà affectée
    const assigned = await prisma.lock.findMany({
      select: { iloqId: true, agency: { select: { id: true, name: true } } },
    });
    const byIloq = new Map(assigned.map((a) => [a.iloqId, a.agency]));

    const locks = st.locks.map((l) => ({
      ...l,
      assignedTo: byIloq.get(l.flockId) || null,
    }));
    res.json({
      count: locks.length,
      skipped: st.skipped,          // serrures non programmées masquées
      status: iloqSync.publicState(),
      locks,
    });
  } catch (err) {
    console.error('[iLOQ] GET /locks :', err.message);
    res.status(502).json({
      error: 'Impossible de contacter l\'API iLOQ',
      detail: err.message,
    });
  }
});

// GET /api/iloq/status — état de la connexion automatique (AZURE_ADMIN)
router.get('/status', requireRole('AZURE_ADMIN'), (req, res) => {
  res.json(iloqSync.publicState());
});

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/iloq/locks/assign
// Affecte une sélection de serrures iLOQ à une agence dans la BDD.
// Réservé AZURE_ADMIN.
//
// Body attendu :
// {
//   "agencyId": "cuid_de_l_agence",
//   "locks": [
//     { "flockId": "FLock_ID_1", "name": "Entrée principale" },
//     { "flockId": "FLock_ID_2", "name": "Salle coffre" }
//   ]
// }
//
// Comportement : upsert — si la serrure existe déjà (même iloqId), on la
// réaffecte à la nouvelle agence. Si elle n'existe pas, on la crée.
// ──────────────────────────────────────────────────────────────────────────────
router.post('/locks/assign', requireRole('AZURE_ADMIN'), async (req, res) => {
  const { agencyId, locks } = req.body;

  if (!agencyId || !Array.isArray(locks) || locks.length === 0) {
    return res.status(400).json({
      error: 'Paramètres invalides. Attendu : { agencyId, locks: [{ flockId, name }] }',
    });
  }

  // Vérifier que l'agence existe
  const agency = await prisma.agency.findUnique({ where: { id: agencyId } });
  if (!agency) {
    return res.status(404).json({ error: `Agence "${agencyId}" introuvable` });
  }

  const results = [];
  const errors  = [];

  for (const lock of locks) {
    const { flockId, name } = lock;

    if (!flockId) {
      errors.push({ flockId, error: 'flockId manquant' });
      continue;
    }
    if (iloqSync.isHidden(flockId)) {
      errors.push({ flockId, error: 'Serrure non programmée — affectation impossible' });
      continue;
    }

    try {
      const upserted = await prisma.lock.upsert({
        where:  { iloqId: String(flockId) },
        update: {
          agencyId,
          name:     name ?? `Serrure ${flockId}`,
          location: name ?? `Serrure ${flockId}`,
        },
        create: {
          iloqId:   String(flockId),
          agencyId,
          name:     name ?? `Serrure ${flockId}`,
          location: name ?? `Serrure ${flockId}`,
          status:   'unknown',
        },
      });
      results.push({ flockId, dbId: upserted.id, action: 'upserted' });
    } catch (err) {
      errors.push({ flockId, error: err.message });
    }
  }

  res.status(200).json({
    success: errors.length === 0,
    assigned: results.length,
    results,
    errors,
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/iloq/logs
// Retourne les logs d'accès iLOQ filtrés pour les serrures de l'agence
// de l'utilisateur connecté. Accessible aux MANAGER et OPERATOR.
//
// Paramètres de requête optionnels :
//   - limit   : nombre max de résultats (défaut 50)
//   - status  : "authorized" | "denied" pour filtrer par statut
// ──────────────────────────────────────────────────────────────────────────────
router.get('/logs', tenantGuard, async (req, res) => {
  const limit     = Math.min(parseInt(req.query.limit) || 50, 200);
  const statusFilter = req.query.status; // "authorized" | "denied" | undefined

  // L'administrateur Azure cible une agence via ?agencyId=… ; un client voit uniquement la sienne.
  const agencyId = req.agencyId || req.query.agencyId;
  if (!agencyId) return res.status(400).json({ error: 'agencyId requis' });

  // 1. Récupérer les serrures affectées à l'agence (hors serrures non programmées)
  const allAgencyLocks = await prisma.lock.findMany({
    where:  { agencyId },
    select: { iloqId: true, name: true, location: true },
  });
  const agencyLocks = allAgencyLocks.filter((l) => !iloqSync.isHidden(l.iloqId));

  if (agencyLocks.length === 0) {
    return res.json({
      count: 0,
      logs: [],
      message: 'Aucune serrure iLOQ affectée à cette agence',
    });
  }

  // Les iloqId stockés en BDD correspondent aux FLock_ID de l'API iLOQ
  const assignedIloqIds = agencyLocks.map((l) => l.iloqId);

  // 2. Appeler l'API iLOQ et récupérer tous les logs
  let allLogs;
  try {
    allLogs = await iloq.getLockLogs();
  } catch (err) {
    console.error('[iLOQ] GET /logs — getLockLogs :', err.message);
    return res.status(502).json({
      error: 'Impossible de contacter l\'API iLOQ',
      detail: err.message,
    });
  }

  // 3. Filtrer localement par les serrures de l'agence + formater
  //    ⚠️ filterAndFormatLogs gère la différence de casse :
  //       BDD stocke FLock_ID  ←→  logs exposent log.FLock.FlockId
  let formattedLogs = iloq.filterAndFormatLogs(allLogs, assignedIloqIds);

  // 4. Filtrer par date : STRICTEMENT les 7 derniers jours (1 semaine au max)
  const maxDays = Math.min(parseInt(req.query.days) || 7, 7);
  const cutoffTime = Date.now() - maxDays * 24 * 60 * 60 * 1000;
  formattedLogs = formattedLogs.filter((l) => {
    if (!l.timestamp) return false;
    const t = new Date(l.timestamp).getTime();
    return !Number.isNaN(t) && t >= cutoffTime;
  });

  // 5. Filtre optionnel par statut
  if (statusFilter === 'authorized') {
    formattedLogs = formattedLogs.filter((l) => l.authorized === true);
  } else if (statusFilter === 'denied') {
    formattedLogs = formattedLogs.filter((l) => l.authorized === false);
  }

  // 6. Limiter le nombre de résultats
  const paginated = formattedLogs.slice(0, limit);

  res.json({
    count:   paginated.length,
    total:   formattedLogs.length,
    agencyId: req.agencyId,
    logs:    paginated,
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// GET /api/iloq/health
// Vérifie que les variables d'env iLOQ sont configurées et que l'API répond.
// Réservé AZURE_ADMIN (outil de diagnostic).
// ──────────────────────────────────────────────────────────────────────────────
router.get('/health', requireRole('AZURE_ADMIN'), async (req, res) => {
  const checks = {
    ILOQ_BASE_URL:       !!process.env.ILOQ_BASE_URL,
    ILOQ_CUSTOMER_CODE:  !!process.env.ILOQ_CUSTOMER_CODE,
    ILOQ_USERNAME:       !!process.env.ILOQ_USERNAME,
    ILOQ_PASSWORD:       !!process.env.ILOQ_PASSWORD,
    ILOQ_LOCK_GROUP_ID:  !!process.env.ILOQ_LOCK_GROUP_ID,
  };

  const allConfigured = Object.values(checks).every(Boolean);

  if (!allConfigured) {
    return res.status(500).json({
      status: 'error',
      message: 'Variables d\'environnement iLOQ manquantes',
      checks,
    });
  }

  // Test de connexion réel
  try {
    await iloq.openSession();
    res.json({ status: 'ok', message: 'Session iLOQ créée avec succès', checks });
  } catch (err) {
    res.status(502).json({
      status: 'error',
      message: 'Impossible de créer une session iLOQ',
      detail: err.message,
      checks,
    });
  }
});

module.exports = router;
