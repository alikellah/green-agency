/**
 * iLOQ REST API v2 — Client officiel
 *
 * Flux de session obligatoire (à chaque appel) :
 *   1. POST /CreateSession          → obtenir un sessionId
 *   2. POST /SetLockGroup           → armer la session avec le LockGroup
 *   3. GET|POST /...                → requêtes métier avec le sessionId en header
 *
 * ⚠️  SÉCURITÉ : Aucune credential n'est écrite en dur dans ce fichier.
 *      Tout passe par les variables d'environnement (process.env).
 *
 * ⚠️  PIÈGE CASSE API iLOQ :
 *      - GET /Locks       → chaque serrure expose : lock.FLock_ID  (majuscules + underscore)
 *      - POST /LockLogs   → chaque log expose     : log.FLock.FlockId (l minuscule, pas d'underscore)
 *      Le filtre doit gérer les DEUX formes.
 */

const axios = require('axios');

// ── Lecture des variables d'environnement ────────────────────────────────────
const BASE_URL       = process.env.ILOQ_BASE_URL;
const CUSTOMER_CODE  = process.env.ILOQ_CUSTOMER_CODE;
const USERNAME       = process.env.ILOQ_USERNAME;
const PASSWORD       = process.env.ILOQ_PASSWORD;
const LOCK_GROUP_ID  = process.env.ILOQ_LOCK_GROUP_ID;

// Vérification au démarrage
function assertEnvVars() {
  const missing = [];
  if (!BASE_URL)      missing.push('ILOQ_BASE_URL');
  if (!CUSTOMER_CODE) missing.push('ILOQ_CUSTOMER_CODE');
  if (!USERNAME)      missing.push('ILOQ_USERNAME');
  if (!PASSWORD)      missing.push('ILOQ_PASSWORD');
  if (!LOCK_GROUP_ID) missing.push('ILOQ_LOCK_GROUP_ID');

  if (missing.length > 0) {
    throw new Error(`[iLOQ] Variables d'environnement manquantes : ${missing.join(', ')}`);
  }
}

// ── Création d'une instance Axios pointant sur l'API iLOQ ────────────────────
function buildAxios(sessionId = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (sessionId) headers['SessionID'] = sessionId;

  return axios.create({
    baseURL: BASE_URL,
    timeout: 15000,
    headers,
  });
}

// ── Étape 1 : Créer une session iLOQ ────────────────────────────────────────
/**
 * Envoie les credentials et obtient un SessionId temporaire.
 * @returns {Promise<string>} sessionId
 */
async function createSession() {
  assertEnvVars();

  const client = buildAxios();
  const res = await client.post('/CreateSession', {
    CustomerCode: CUSTOMER_CODE,
    UserName:     USERNAME,
    Password:     PASSWORD,
  });

  // L'API retourne le token directement en string ou dans un objet
  const sessionId = typeof res.data === 'string' 
    ? res.data 
    : res.data?.SessionID ?? res.data?.SessionId ?? res.data?.sessionId;

  if (!sessionId) {
    throw new Error('[iLOQ] CreateSession : aucun SessionId retourné par l\'API');
  }

  return sessionId;
}

// ── Étape 2 : Armer la session avec le LockGroup ────────────────────────────
/**
 * Active le LockGroup sur la session. Indispensable avant toute requête métier.
 * @param {string} sessionId
 */
async function setLockGroup(sessionId) {
  const client = buildAxios(sessionId);
  await client.post('/SetLockGroup', {
    LockGroup_ID: LOCK_GROUP_ID,
  });
  // Retourne 200 OK — pas de body utile
}

// ── Helper : obtenir une session complète (Create + SetLockGroup) ────────────
/**
 * Crée une session fraîche et l'arme. À appeler avant chaque requête métier.
 * @returns {Promise<string>} sessionId armé
 */
async function openSession() {
  const sessionId = await createSession();
  await setLockGroup(sessionId);
  return sessionId;
}

// ── Métier : Récupérer la liste des serrures ────────────────────────────────
/**
 * GET /Locks
 * Retourne le tableau brut des serrures iLOQ.
 * Chaque objet contient au minimum :
 *   - FLock_ID      : identifiant unique de la serrure (clé de référence)
 *   - LocationCode  : nom/emplacement affichable
 *
 * @returns {Promise<Array>} liste des serrures iLOQ
 */
async function getLocks() {
  const sessionId = await openSession();
  const client = buildAxios(sessionId);
  const res = await client.get('/Locks');
  return Array.isArray(res.data) ? res.data : (res.data?.Locks ?? []);
}

// ── Métier : Récupérer tous les logs d'accès ────────────────────────────────
/**
 * POST /LockLogs (body vide {})
 * Retourne le grand tableau brut de tous les événements.
 * Chaque log contient :
 *   - FLock.FlockId    : identifiant de la serrure (⚠️ "FlockId" avec 'l' minuscule)
 *   - GoingDateUtc     : timestamp de l'événement
 *   - ErrCode          : 0 = succès, autre = échec
 *   - Person           : informations sur la personne (optionnel)
 *
 * @returns {Promise<Array>} tableau brut de tous les logs
 */
async function getLockLogs() {
  const sessionId = await openSession();
  const client = buildAxios(sessionId);
  const res = await client.post('/LockLogs', {});
  return Array.isArray(res.data) ? res.data : (res.data?.LockLogs ?? []);
}

// ── Utilitaire : Filtrer et formater les logs pour un client ─────────────────
/**
 * Filtre un tableau de logs bruts pour ne garder que ceux appartenant
 * aux serrures affectées à un client, puis les formate proprement.
 *
 * ⚠️  GESTION DE LA DOUBLE CASSE iLOQ :
 *   - La BDD stocke iloqId qui vient de FLock_ID (GET /Locks)
 *   - Les logs exposent log.FLock.FlockId (POST /LockLogs)
 *   La comparaison est faite en String() pour garantir la sécurité des types.
 *
 * @param {Array}  allLogs         - Tableau brut retourné par POST /LockLogs
 * @param {string[]} assignedIloqIds - Liste des iloqId (= FLock_ID) de l'agence
 * @returns {Array} logs filtrés, formatés, triés par date décroissante
 */
function filterAndFormatLogs(allLogs, assignedIloqIds) {
  // Normaliser les IDs de référence en Set pour une comparaison O(1)
  const assignedSet = new Set(assignedIloqIds.map((id) => String(id)));

  const filtered = allLogs.filter((log) => {
    // ⚠️ Casse API iLOQ : dans LockLogs, l'id est dans log.FLock.FlockId
    const logFlockId = log?.FLock?.FlockId;
    if (!logFlockId) return false;
    return assignedSet.has(String(logFlockId));
  });

  // Formater chaque log
  const formatted = filtered.map((log) => {
    const errCode = log.ErrCode ?? log.errCode ?? -1;
    const isSuccess = errCode === 0;

    // Extraire le nom de la personne (structure variable selon version iLOQ)
    const personName =
      log?.Person?.FullName ??
      log?.Person?.fullName ??
      log?.PersonName ??
      'Inconnu';

    return {
      flockId:    String(log.FLock?.FlockId),
      lockName:   log.FLock?.Description ?? log.FLock?.LocationCode ?? 'Serrure inconnue',
      timestamp:  log.GoingDateUtc ?? log.goingDateUtc ?? null,
      errCode,
      status:     isSuccess ? 'Accès autorisé' : 'Accès refusé',
      authorized: isSuccess,
      person:     personName,
      rawErrCode: errCode, // conservé pour debug si besoin
    };
  });

  // Trier par date décroissante (le plus récent en premier)
  formatted.sort((a, b) => {
    const dateA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
    const dateB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
    return dateB - dateA;
  });

  return formatted;
}

// ── Exports ──────────────────────────────────────────────────────────────────
module.exports = {
  openSession,
  getLocks,
  getLockLogs,
  filterAndFormatLogs,
};
