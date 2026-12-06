/**
 * Middleware Global de Sécurité et Sanitarisation des Requêtes HTTP
 */

const { sanitizeObject } = require('../lib/sanitize');

// Détection de tentative d'injection de pollution de prototype
function containsPrototypePollution(obj, depth = 0) {
  if (depth > 8 || !obj || typeof obj !== 'object') return false;

  for (const key of Object.keys(obj)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (typeof obj[key] === 'object' && containsPrototypePollution(obj[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Middleware qui assainit les entrées (body, query, params) sans planter sur Express 5
 * (Dans Express 5, req.query est un getter en lecture seule : le réassigner provoque un TypeError).
 */
function requestSanitizer(req, res, next) {
  try {
    // 1. Détection de pollution de prototype
    if (
      (req.body && containsPrototypePollution(req.body)) ||
      (req.query && containsPrototypePollution(req.query)) ||
      (req.params && containsPrototypePollution(req.params))
    ) {
      console.warn(`[SECURITY ALERT] Tentative de pollution de prototype détectée depuis IP ${req.ip}`);
      return res.status(400).json({ error: 'Format de requête non autorisé' });
    }

    // 2. Nettoyage sécurisé (mutation sur place pour req.query/req.params compatibles Express 5)
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizeObject(req.body);
    }
    if (req.query && typeof req.query === 'object') {
      const cleanedQuery = sanitizeObject(req.query);
      for (const k of Object.keys(req.query)) {
        if (cleanedQuery && k in cleanedQuery) {
          req.query[k] = cleanedQuery[k];
        }
      }
    }
    if (req.params && typeof req.params === 'object') {
      const cleanedParams = sanitizeObject(req.params);
      for (const k of Object.keys(req.params)) {
        if (cleanedParams && k in cleanedParams) {
          req.params[k] = cleanedParams[k];
        }
      }
    }
  } catch (err) {
    // Ne jamais bloquer une requête légitime si Express 5 verrouille une propriété
  }

  next();
}

/**
 * En-têtes HTTP de sécurité (équivalent léger de Helmet)
 */
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.removeHeader('X-Powered-By'); // Masque Express
  next();
}

module.exports = {
  requestSanitizer,
  securityHeaders,
};
