/**
 * Routes Admin — Gestion des Utilisateurs
 * Accès exclusif : AZURE_ADMIN uniquement
 * Base : /api/admin/users
 */
const express = require('express');
const prisma  = require('../../lib/prisma');
const bcrypt  = require('bcryptjs');
const { authMiddleware, requireRole } = require('../../middleware/auth');
const { sanitizeEmail, sanitizeString, sanitizePassword } = require('../../lib/sanitize');

const router = express.Router();
router.use(authMiddleware, requireRole('AZURE_ADMIN'));

// GET /api/admin/users — Liste tous les utilisateurs
router.get('/', async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, email: true, name: true, role: true, agencyId: true, iloqPersonId: true,
        createdAt: true,
        agency: { select: { id: true, name: true } }
      }
    });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Erreur lors de la récupération des utilisateurs' });
  }
});

// POST /api/admin/users — Créer un utilisateur et l'assigner à un tenant
router.post('/', async (req, res) => {
  // 1. Sanitarisation email
  const emailCheck = sanitizeEmail(req.body?.email);
  if (!emailCheck.valid) {
    return res.status(400).json({ error: emailCheck.error });
  }

  // 2. Sanitarisation nom
  const nameCheck = sanitizeString(req.body?.name, { minLength: 2, maxLength: 80, fieldName: 'Nom' });
  if (!nameCheck.valid) {
    return res.status(400).json({ error: nameCheck.error });
  }

  // 3. Sanitarisation mot de passe (min 6, max 128 chars)
  const passwordCheck = sanitizePassword(req.body?.password, { minLength: 6, maxLength: 128 });
  if (!passwordCheck.valid) {
    return res.status(400).json({ error: passwordCheck.error });
  }

  const role = req.body?.role || 'MANAGER';
  // Deux interfaces seulement : AZURE_ADMIN (admin Azure) et MANAGER (utilisateur client)
  const allowedRoles = ['MANAGER', 'AZURE_ADMIN'];
  if (!allowedRoles.includes(role)) {
    return res.status(400).json({ error: `Rôle invalide. Options: ${allowedRoles.join(', ')}` });
  }

  const agencyId = req.body?.agencyId ? String(req.body.agencyId).trim() : null;
  if (role !== 'AZURE_ADMIN' && !agencyId) {
    return res.status(400).json({ error: 'agencyId requis pour les rôles non-admin' });
  }

  try {
    const existing = await prisma.user.findUnique({ where: { email: emailCheck.value } });
    if (existing) return res.status(400).json({ error: 'Cette adresse email est déjà utilisée' });

    const passwordHash = await bcrypt.hash(passwordCheck.value, 10);
    const iloqPersonId = req.body?.iloqPersonId ? String(req.body.iloqPersonId).trim() : null;
    const user = await prisma.user.create({
      data: {
        email: emailCheck.value,
        name: nameCheck.value,
        passwordHash,
        role,
        agencyId: role === 'AZURE_ADMIN' ? null : agencyId,
        iloqPersonId: iloqPersonId || null,
      },
      select: { id: true, email: true, name: true, role: true, agencyId: true, iloqPersonId: true, createdAt: true }
    });
    res.status(201).json(user);
  } catch (err) {
    console.error('[ADMIN USER CREATE ERROR]', err.message);
    res.status(500).json({ error: 'Erreur lors de la création de l\'utilisateur' });
  }
});

// PATCH /api/admin/users/:id — Modifier (nom, rôle, agencyId, mot de passe)
router.patch('/:id', async (req, res) => {
  const userId = req.params.id;
  const data = {};

  if (req.body.name !== undefined) {
    const nameCheck = sanitizeString(req.body.name, { minLength: 2, maxLength: 80, fieldName: 'Nom' });
    if (!nameCheck.valid) return res.status(400).json({ error: nameCheck.error });
    data.name = nameCheck.value;
  }

  if (req.body.role !== undefined) {
    if (!['MANAGER', 'AZURE_ADMIN'].includes(req.body.role)) {
      return res.status(400).json({ error: 'Rôle invalide. Options: MANAGER, AZURE_ADMIN' });
    }
    data.role = req.body.role;
  }

  if (req.body.agencyId !== undefined) {
    data.agencyId = req.body.agencyId ? String(req.body.agencyId).trim() : null;
  }

  if (req.body.iloqPersonId !== undefined) {
    data.iloqPersonId = req.body.iloqPersonId ? String(req.body.iloqPersonId).trim() : null;
  }

  if (req.body.password) {
    const passCheck = sanitizePassword(req.body.password, { minLength: 6, maxLength: 128 });
    if (!passCheck.valid) return res.status(400).json({ error: passCheck.error });
    data.passwordHash = await bcrypt.hash(passCheck.value, 10);
  }

  try {
    const user = await prisma.user.update({
      where: { id: userId },
      data,
      select: { id: true, email: true, name: true, role: true, agencyId: true }
    });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Erreur lors de la mise à jour de l\'utilisateur' });
  }
});

// DELETE /api/admin/users/:id — Supprimer un utilisateur
router.delete('/:id', async (req, res) => {
  // Empêcher la suppression du compte de l'admin actuellement connecté
  if (req.params.id === req.user.id) {
    return res.status(400).json({ error: 'Impossible de supprimer votre propre compte' });
  }
  try {
    await prisma.user.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Erreur lors de la suppression' });
  }
});

module.exports = router;
