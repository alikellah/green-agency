const jwt = require('jsonwebtoken');

/**
 * authMiddleware — Vérifie le JWT Bearer token.
 * Injecte req.user = { id, email, name, role, agencyId }
 */
function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token manquant' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token invalide ou expiré' });
  }
}

/**
 * tenantGuard — Injecte req.agencyId depuis le JWT.
 * - AZURE_ADMIN : req.agencyId = null (accès global, bypass du filtre)
 * - MANAGER / OPERATOR : req.agencyId = leur tenant, toutes les queries filtrées
 * Doit être utilisé APRÈS authMiddleware.
 */
function tenantGuard(req, res, next) {
  if (req.user.role === 'AZURE_ADMIN') {
    req.agencyId = null; // Pas de filtre — accès total
    req.isAdmin = true;
    return next();
  }
  if (!req.user.agencyId) {
    return res.status(403).json({ error: 'Utilisateur non lié à une agence' });
  }
  req.agencyId = req.user.agencyId;
  req.isAdmin  = false;
  next();
}

/**
 * requireRole(...roles) — Vérifie que l'utilisateur a l'un des rôles autorisés.
 * Ex: requireRole('AZURE_ADMIN') pour les routes d'administration.
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role)) {
      return res.status(403).json({
        error: `Permission insuffisante. Rôle requis : ${roles.join(' ou ')}`
      });
    }
    next();
  };
}

module.exports = { authMiddleware, tenantGuard, requireRole };
