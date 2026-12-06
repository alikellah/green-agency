const express = require('express');
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const prisma  = require('../lib/prisma');
const { authMiddleware } = require('../middleware/auth');
const { sanitizeEmail, sanitizePassword } = require('../lib/sanitize');
const { loginLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// Hash factice valide pour comparaison en temps constant (Anti-Timing Attack / User Enumeration)
const DUMMY_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

// POST /api/auth/login — Protection Anti-Brute-force + Sanitarisation stricte
router.post('/login', loginLimiter.middleware(), async (req, res) => {
  // 1. Sanitarisation et validation stricte du type et du format de l'email
  const emailCheck = sanitizeEmail(req.body?.email);
  if (!emailCheck.valid) {
    if (req.recordLoginFailure) req.recordLoginFailure();
    return res.status(400).json({ error: emailCheck.error });
  }

  // 2. Sanitarisation du mot de passe (type string obligatoire, max 128 chars anti-DoS)
  const passwordCheck = sanitizePassword(req.body?.password, { minLength: 1, maxLength: 128 });
  if (!passwordCheck.valid) {
    if (req.recordLoginFailure) req.recordLoginFailure();
    return res.status(400).json({ error: 'Identifiants invalides' });
  }

  const email = emailCheck.value;
  const password = passwordCheck.value;

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      include: { agency: { select: { id: true, name: true, isActive: true } } }
    });

    // 3. Atténuation des attaques temporelles (Timing Attack) :
    // Même si l'utilisateur n'existe pas, on exécute bcrypt.compare pour égaliser le temps de réponse
    if (!user) {
      await bcrypt.compare(password, DUMMY_HASH);
      if (req.recordLoginFailure) req.recordLoginFailure();
      return res.status(401).json({ error: 'Identifiants invalides' });
    }

    // 4. Vérifier que l'agence est active (sauf pour AZURE_ADMIN)
    if (user.role !== 'AZURE_ADMIN' && user.agency && !user.agency.isActive) {
      if (req.recordLoginFailure) req.recordLoginFailure();
      return res.status(403).json({ error: 'Cette agence est désactivée. Contactez Azure Group.' });
    }

    // 5. Vérification cryptographique sécurisée du hash
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      if (req.recordLoginFailure) req.recordLoginFailure();
      return res.status(401).json({ error: 'Identifiants invalides' });
    }

    // 6. Succès de l'authentification : réinitialiser le compteur d'échecs
    if (req.recordLoginSuccess) req.recordLoginSuccess();

    // 7. JWT enrichi avec agencyId et role
    const token = jwt.sign(
      {
        id:       user.id,
        email:    user.email,
        name:     user.name,
        role:     user.role,       // 'AZURE_ADMIN' | 'MANAGER'
        agencyId: user.agencyId,   // null pour AZURE_ADMIN
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
    );

    res.json({
      token,
      user: {
        id:           user.id,
        email:        user.email,
        name:         user.name,
        role:         user.role,
        agencyId:     user.agencyId,
        iloqPersonId: user.iloqPersonId || null,
        agency:       user.agency,
      }
    });
  } catch (err) {
    console.error('[AUTH ERROR] Échec lors du login :', err.message);
    res.status(500).json({ error: 'Une erreur de sécurité est survenue' });
  }
});

// GET /api/auth/me — vérifie le token et retourne l'utilisateur courant
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true, email: true, name: true, role: true, agencyId: true, iloqPersonId: true,
        agency: { select: { id: true, name: true } }
      }
    });
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé' });
    res.json({ user });
  } catch (err) {
    res.status(500).json({ error: 'Erreur lors de la récupération du profil' });
  }
});

// POST /api/auth/push-token — lie l'appareil mobile de l'utilisateur pour les notifications Push ciblées
router.post('/push-token', authMiddleware, async (req, res) => {
  try {
    const pushToken = typeof req.body?.pushToken === 'string' ? req.body.pushToken.trim() : null;
    const iloqPersonId = typeof req.body?.iloqPersonId === 'string' ? req.body.iloqPersonId.trim() : undefined;

    // Retirer ce pushToken d'éventuels anciens comptes sur ce même téléphone
    if (pushToken) {
      await prisma.user.updateMany({
        where: { pushToken, id: { not: req.user.id } },
        data: { pushToken: null },
      });
    }

    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: {
        ...(pushToken !== undefined ? { pushToken } : {}),
        ...(iloqPersonId !== undefined ? { iloqPersonId: iloqPersonId || null } : {}),
      },
      select: { id: true, email: true, name: true, role: true, agencyId: true, iloqPersonId: true },
    });

    res.json({ success: true, user: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
