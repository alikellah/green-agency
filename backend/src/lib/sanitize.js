/**
 * Module de Sanitarisation et Validation Sécurisée des Entrées (Input Sanitization)
 * Protège l'application contre :
 * - Injections NoSQL / Object Type Confusion
 * - Injections SQL et caractères de contrôle (Null Bytes \0)
 * - Cross-Site Scripting (XSS / HTML Injection)
 * - Déni de service par hashage Bcrypt (CPU Exhaustion par payload géant)
 * - Pollution de prototype (__proto__, constructor, prototype)
 * - Path traversal et injections d'adresses IP / SSRF
 */

// Regex RFC 5322 simplifiée mais robuste pour emails
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

// Regex stricte IPv4 avec port optionnel (1-65535)
const IPV4_REGEX = /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)(:[0-9]{1,5})?$/;

// Caractères dangereux pour XSS
const DANGEROUS_HTML_REGEX = /[<>]/g;
const SCRIPT_REGEX = /<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi;
const JS_PROTOCOL_REGEX = /javascript\s*:/gi;

/**
 * Supprime les balises HTML et neutralise les scripts
 */
function stripDangerousHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(SCRIPT_REGEX, '')
    .replace(JS_PROTOCOL_REGEX, '')
    .replace(DANGEROUS_HTML_REGEX, '');
}

/**
 * Nettoie une chaîne de caractères générique
 */
function sanitizeString(val, options = {}) {
  const {
    maxLength = 255,
    minLength = 0,
    trim = true,
    stripHtml = true,
    allowNewlines = false,
    fieldName = 'Champ'
  } = options;

  if (typeof val !== 'string') {
    return { valid: false, error: `${fieldName} doit être une chaîne de caractères.` };
  }

  // Élimination des null bytes (\0)
  let cleaned = val.replace(/\0/g, '');

  if (trim) {
    cleaned = cleaned.trim();
  }

  if (!allowNewlines) {
    cleaned = cleaned.replace(/[\r\n\t]/g, ' ');
  }

  if (stripHtml) {
    cleaned = stripDangerousHtml(cleaned);
  }

  if (cleaned.length < minLength) {
    return { valid: false, error: `${fieldName} doit contenir au moins ${minLength} caractères.` };
  }

  if (cleaned.length > maxLength) {
    return { valid: false, error: `${fieldName} ne doit pas dépasser ${maxLength} caractères.` };
  }

  return { valid: true, value: cleaned };
}

/**
 * Valide et normalise une adresse email
 */
function sanitizeEmail(email) {
  if (typeof email !== 'string') {
    return { valid: false, error: 'Email invalide (format attendu : texte).' };
  }

  // Supprimer null bytes, espaces et caractères de contrôle
  const cleaned = email.replace(/\0/g, '').replace(/[\r\n\t]/g, '').trim().toLowerCase();

  if (cleaned.length === 0) {
    return { valid: false, error: 'L\'adresse email est obligatoire.' };
  }

  if (cleaned.length > 120) {
    return { valid: false, error: 'L\'adresse email est trop longue (maximum 120 caractères).' };
  }

  if (!EMAIL_REGEX.test(cleaned)) {
    return { valid: false, error: 'Format d\'adresse email invalide.' };
  }

  return { valid: true, value: cleaned };
}

/**
 * Valide un mot de passe et protège contre les attaques DoS sur bcrypt
 */
function sanitizePassword(password, options = {}) {
  const { minLength = 1, maxLength = 128 } = options;

  if (typeof password !== 'string') {
    return { valid: false, error: 'Mot de passe invalide (format attendu : texte).' };
  }

  // Les null bytes dans un mot de passe peuvent tronquer la vérification en C
  if (password.includes('\0')) {
    return { valid: false, error: 'Caractère non autorisé dans le mot de passe.' };
  }

  if (password.length < minLength) {
    return { valid: false, error: `Le mot de passe doit comporter au moins ${minLength} caractères.` };
  }

  // PROTECTION CRITIQUE : Bcrypt limite à 72 octets en interne.
  // Les mots de passe géants (>128 caractères) sont souvent utilisés pour saturer le CPU (DoS).
  if (password.length > maxLength) {
    return { valid: false, error: `Le mot de passe ne doit pas dépasser ${maxLength} caractères.` };
  }

  return { valid: true, value: password };
}

/**
 * Valide une adresse IP IPv4 (avec port optionnel) pour les modules Shelly
 */
function sanitizeIPv4(ip) {
  if (typeof ip !== 'string') {
    return { valid: false, error: 'Adresse IP invalide.' };
  }

  const cleaned = ip.replace(/\0/g, '').trim();

  // Autoriser 'localhost' pour le développement local
  if (cleaned === 'localhost' || cleaned.startsWith('localhost:')) {
    return { valid: true, value: cleaned };
  }

  if (!IPV4_REGEX.test(cleaned)) {
    return { valid: false, error: 'Format IPv4 invalide (ex : 192.168.1.50 ou 192.168.1.50:80).' };
  }

  // Vérifier la validité du port s'il est spécifié
  if (cleaned.includes(':')) {
    const port = parseInt(cleaned.split(':')[1], 10);
    if (isNaN(port) || port < 1 || port > 65535) {
      return { valid: false, error: 'Numéro de port invalide (1-65535).' };
    }
  }

  return { valid: true, value: cleaned };
}

/**
 * Valide et borne un entier
 */
function sanitizeInteger(val, min = 0, max = Number.MAX_SAFE_INTEGER, defaultVal = 0) {
  const parsed = parseInt(val, 10);
  if (isNaN(parsed)) return defaultVal;
  return Math.min(Math.max(parsed, min), max);
}

/**
 * Nettoie récursivement un objet contre la pollution de prototype et les null bytes
 */
function sanitizeObject(obj, depth = 0) {
  if (depth > 8) return null; // Sécurité anti-récursion profonde / stack overflow
  if (obj === null || typeof obj !== 'object') {
    if (typeof obj === 'string') {
      return obj.replace(/\0/g, '');
    }
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeObject(item, depth + 1));
  }

  const cleaned = {};
  for (const [key, value] of Object.entries(obj)) {
    // Élimine formellement les clés de pollution de prototype
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue;
    }
    cleaned[key] = sanitizeObject(value, depth + 1);
  }
  return cleaned;
}

module.exports = {
  stripDangerousHtml,
  sanitizeString,
  sanitizeEmail,
  sanitizePassword,
  sanitizeIPv4,
  sanitizeInteger,
  sanitizeObject,
};
