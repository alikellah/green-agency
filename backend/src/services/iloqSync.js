/**
 * Synchronisation AUTOMATIQUE iLOQ
 *
 * Dès le démarrage du backend, ce service ouvre la session iLOQ, charge les serrures
 * et se re-synchronise périodiquement (retry rapide en cas d'échec).
 * Aucun clic « Tester la connexion » n'est nécessaire.
 *
 * Les serrures NON PROGRAMMÉES (jamais initialisées côté iLOQ : SerialNumber = 0,
 * DataVersion = 0) sont écartées : elles ne sont ni affichées ni affectables.
 *
 * ⚠️ Aucun identifiant en dur : tout passe par process.env (voir integrations/iloq.js).
 */
const iloq = require('../integrations/iloq');
const prisma = require('../lib/prisma');
const { matchUserForIloqEvent, sendTargetedExpoPush } = require('../lib/iloqUserMatch');

const REFRESH_MS     = Number(process.env.ILOQ_SYNC_INTERVAL_MS) || 5 * 60 * 1000;
const LOG_POLL_MS    = Number(process.env.ILOQ_LOG_POLL_MS) || 12 * 1000;
const RETRY_MS       = 30 * 1000;

const state = {
  status: 'connecting',     // connecting | connected | error
  connected: false,
  lastAttemptAt: null,
  lastSyncAt: null,
  error: null,
  total: 0,                 // toutes les serrures renvoyées par iLOQ
  programmed: 0,            // serrures programmées (affichées)
  skipped: 0,               // serrures non programmées (masquées)
  locks: [],                // serrures programmées, formatées
};

let unprogrammedIds = new Set();
let seenLogKeys = new Set();
let logPollingInitialized = false;
let timer = null;
let logTimer = null;
let running = null;
let io = null;

/** Une serrure est « programmée » si elle a été initialisée côté iLOQ. */
function isProgrammed(l) {
  return Number(l?.SerialNumber) > 0 && Number(l?.DataVersion) > 0;
}

function format(l) {
  return {
    flockId: String(l.FLock_ID),
    locationCode: l.LocationCode || l.Description || 'Sans nom',
    description: l.Description || '',
    lockingObject: l.LockingObject || '',
    serialNumber: Number(l.SerialNumber) || 0,
    keyChamber: l.KeyChamber || '',
  };
}

async function sync() {
  if (running) return running;
  running = (async () => {
    state.lastAttemptAt = new Date().toISOString();
    try {
      const raw = await iloq.getLocks();
      const programmed = raw.filter(isProgrammed);
      unprogrammedIds = new Set(raw.filter((l) => !isProgrammed(l)).map((l) => String(l.FLock_ID)));

      state.locks = programmed.map(format).sort((a, b) => a.locationCode.localeCompare(b.locationCode, 'fr'));
      state.total = raw.length;
      state.programmed = programmed.length;
      state.skipped = raw.length - programmed.length;
      state.status = 'connected';
      state.connected = true;
      state.error = null;
      state.lastSyncAt = new Date().toISOString();
      console.log(`[iLOQ] ✅ Connecté — ${state.programmed} serrure(s) programmée(s), ${state.skipped} non programmée(s) masquée(s)`);
      if (io) io.emit('iloq:status', publicState());
    } catch (err) {
      state.status = 'error';
      state.connected = false;
      state.error = err?.response?.data?.Message || err?.message || 'Erreur inconnue';
      console.error('[iLOQ] ❌ Connexion impossible :', state.error);
      if (io) io.emit('iloq:status', publicState());
    } finally {
      running = null;
      schedule(state.connected ? REFRESH_MS : RETRY_MS);
    }
    return state;
  })();
  return running;
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => { sync(); }, ms);
  if (timer.unref) timer.unref();
}

/**
 * Surveille en continu les nouveaux passages dans POST /LockLogs de l'API iLOQ.
 * Dès qu'une personne ouvre une serrure programmée d'une agence, on identifie
 * l'utilisateur correspondant et on envoie la notification UNIQUEMENT sur son téléphone.
 */
async function pollRecentLogs() {
  if (!state.connected) return;
  try {
    const dbLocks = await prisma.lock.findMany({
      select: { id: true, iloqId: true, name: true, location: true, agencyId: true, status: true },
    });
    const visibleLocks = dbLocks.filter((l) => !unprogrammedIds.has(String(l.iloqId)));
    if (visibleLocks.length === 0) return;

    const lockByIloqId = new Map(visibleLocks.map((l) => [String(l.iloqId), l]));
    const assignedIloqIds = Array.from(lockByIloqId.keys());

    const rawLogs = await iloq.getLockLogs();
    const formatted = iloq.filterAndFormatLogs(rawLogs, assignedIloqIds);

    // Au premier passage au démarrage du serveur, on mémorise les logs existants sans notifier
    if (!logPollingInitialized) {
      for (const l of formatted) {
        seenLogKeys.add(`${l.flockId}|${l.timestamp}|${l.person}`);
      }
      logPollingInitialized = true;
      return;
    }

    const now = Date.now();
    // On ne traite que les événements récents (< 5 minutes) non encore vus
    for (const log of formatted) {
      const key = `${log.flockId}|${log.timestamp}|${log.person}`;
      if (seenLogKeys.has(key)) continue;
      seenLogKeys.add(key);

      const logTime = log.timestamp ? new Date(log.timestamp).getTime() : 0;
      if (!logTime || now - logTime > 5 * 60 * 1000) continue;

      const lock = lockByIloqId.get(String(log.flockId));
      if (!lock) continue;

      const event = await prisma.lockEvent.create({
        data: {
          lockId: lock.id,
          userName: log.person || 'Utilisateur',
          eventType: log.authorized ? 'opened' : 'access_denied',
          occurredAt: new Date(log.timestamp),
          authorized: log.authorized,
          description: `API iLOQ — ${log.status}`,
        },
      });

      if (!io) continue;

      io.to(`agency:${lock.agencyId}`).emit('lock:event', {
        lock: { id: lock.id, name: lock.name, location: lock.location, status: lock.status },
        event,
      });

      if (!log.authorized) {
        io.to(`agency:${lock.agencyId}`).emit('alert', {
          type: 'access_denied',
          message: `Accès refusé : ${log.person} → ${lock.name}`,
          lockId: lock.id,
          at: new Date(),
        });
        continue;
      }

      // Identifier uniquement la personne qui vient d'ouvrir la porte
      const agencyUsers = await prisma.user.findMany({
        where: { agencyId: lock.agencyId },
        select: { id: true, name: true, email: true, iloqPersonId: true, pushToken: true },
      });

      const matchedUser = matchUserForIloqEvent(agencyUsers, log.person);
      const confirmPayload = {
        lockId: lock.id,
        lockName: lock.name,
        userName: log.person,
        targetUserId: matchedUser?.id || null,
        targetEmail: matchedUser?.email || null,
        detectedEvent: 'opened',
        timestamp: log.timestamp || new Date().toISOString(),
      };

      if (matchedUser) {
        io.to(`user:${matchedUser.id}`).emit('lock:confirm_needed', confirmPayload);
        void sendTargetedExpoPush(matchedUser, confirmPayload);
        console.log(`[iLOQ Target] Notification envoyée uniquement à ${matchedUser.name} (${matchedUser.email}) pour ${lock.name}`);
      } else {
        io.to(`agency:${lock.agencyId}`).emit('lock:confirm_needed', confirmPayload);
      }
    }
  } catch (err) {
    // Silencieux en cas de micro-coupure
  }
}

/** Démarre la connexion automatique (appelé une fois au boot du serveur). */
function start(socketIo) {
  io = socketIo || null;
  console.log('[iLOQ] Connexion automatique à l\'API…');
  clearInterval(logTimer);
  logTimer = setInterval(() => { void pollRecentLogs(); }, LOG_POLL_MS);
  if (logTimer.unref) logTimer.unref();
  return sync().then((st) => {
    void pollRecentLogs();
    return st;
  });
}

function publicState() {
  const { locks, ...rest } = state;
  return rest;
}

/** true si la serrure est connue comme NON programmée → à masquer partout. */
function isHidden(iloqId) {
  return unprogrammedIds.has(String(iloqId));
}

function getState() { return state; }

module.exports = { start, sync, getState, publicState, isHidden, isProgrammed };
