/**
 * Webhook Receiver — iLOQ
 * Remplace entièrement le polling (setInterval).
 * iLOQ Cloud appelle : POST /api/webhooks/iloq/:token
 * Le token est unique par tenant (stocké dans IloqConfig.webhookToken).
 */
const express = require('express');
const prisma  = require('../lib/prisma');
const { sanitizeString } = require('../lib/sanitize');
const { matchUserForIloqEvent, sendTargetedExpoPush } = require('../lib/iloqUserMatch');

const router = express.Router();

router.post('/iloq/:token', async (req, res) => {
  const rawToken = req.params.token;
  if (!rawToken || typeof rawToken !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(rawToken)) {
    return res.sendStatus(400);
  }

  // 1. Identifier le tenant via le token
  const config = await prisma.iloqConfig.findFirst({
    where: { webhookToken: rawToken }
  });
  if (!config) {
    console.warn('[Webhook iLOQ] Token invalide :', rawToken);
    return res.sendStatus(401);
  }

  // 2. Répondre immédiatement à iLOQ (évite les timeouts)
  res.sendStatus(200);

  // 3. Traitement asynchrone
  const { agencyId } = config;
  const payload = req.body || {};

  try {
    // Normaliser le payload iLOQ (adapter selon la vraie API iLOQ)
    const rawLockId    = payload.LockId    || payload.lockId    || payload.lock_id;
    const rawEventType = payload.EventType || payload.eventType || payload.event_type || 'OPEN';
    const rawUserName  = payload.UserName  || payload.userName  || payload.Person?.FullName || 'Inconnu';
    const rawPersonId  = payload.PersonId  || payload.personId  || payload.Person?.Person_ID || null;
    const authorized   = payload.Authorized !== undefined ? Boolean(payload.Authorized) : true;

    if (!rawLockId || typeof rawLockId !== 'string') {
      console.warn('[Webhook iLOQ] Payload incomplet ou invalide :', payload);
      return;
    }

    const iloqLockId = sanitizeString(rawLockId, { maxLength: 80 }).value;
    const userName = sanitizeString(String(rawUserName), { maxLength: 80 }).value;
    const eventTypeStr = String(rawEventType).trim().toUpperCase();

    const isOpen        = eventTypeStr === 'OPEN' || eventTypeStr === 'OPENED';
    const lockStatus    = isOpen ? 'open' : 'closed';
    const lockEventType = isOpen ? 'opened' : 'closed';

    // 4. Mettre à jour la serrure en DB
    const lock = await prisma.lock.upsert({
      where:  { iloqId: iloqLockId },
      update: { status: lockStatus, lastEventAt: new Date() },
      create: {
        iloqId:   iloqLockId,
        agencyId,
        name:     `Serrure ${iloqLockId}`,
        location: 'Non assigné',
        status:   lockStatus
      }
    });

    // 5. Enregistrer l'événement
    const event = await prisma.lockEvent.create({
      data: {
        lockId:     lock.id,
        userName,
        eventType:  lockEventType,
        occurredAt: new Date(),
        authorized,
        description: `Webhook iLOQ — ${eventTypeStr}`
      }
    });

    // 6. Identifier l'utilisateur précis ayant ouvert la porte pour cibler UNIQUEMENT son téléphone
    const agencyUsers = await prisma.user.findMany({
      where: { agencyId },
      select: { id: true, name: true, email: true, iloqPersonId: true, pushToken: true },
    });
    const matchedUser = matchUserForIloqEvent(agencyUsers, userName, rawPersonId);

    // 7. Émettre via WebSocket
    const io = router._io;
    if (io) {
      io.to(`agency:${agencyId}`).emit('lock:event', {
        lock:  { id: lock.id, name: lock.name, location: lock.location, status: lockStatus },
        event
      });
      io.to(`agency:${agencyId}`).emit('lock:status', {
        id: lock.id, name: lock.name, status: lockStatus
      });
      if (!authorized) {
        io.to(`agency:${agencyId}`).emit('alert', {
          type:    'access_denied',
          message: `Accès non autorisé : ${userName} → ${lock.name}`,
          lockId:  lock.id,
          at:      new Date()
        });
      } else {
        const confirmPayload = {
          lockId:        lock.id,
          lockName:      lock.name,
          userName,
          targetUserId:  matchedUser?.id || null,
          targetEmail:   matchedUser?.email || null,
          detectedEvent: lockEventType,
          timestamp:     new Date().toISOString()
        };

        if (matchedUser) {
          // Ciblage strict : envoyé UNIQUEMENT dans la room personnelle de la personne qui a ouvert la porte !
          io.to(`user:${matchedUser.id}`).emit('lock:confirm_needed', confirmPayload);
          void sendTargetedExpoPush(matchedUser, confirmPayload);
        } else {
          // Aucun profil personnel identifié : diffusé avec targetUserId=null mais filtré côté client par nom
          io.to(`agency:${agencyId}`).emit('lock:confirm_needed', confirmPayload);
        }
      }
    }

    // 7. Déclencher le Rule Engine
    const ruleEngine = router._ruleEngine;
    if (ruleEngine) {
      const eventName = isOpen ? 'lock.opened' : 'lock.closed';
      ruleEngine.emit(eventName, { agencyId, lockId: lock.id });
    }

    console.log(`[Webhook iLOQ] tenant=${agencyId} lock=${lock.name} event=${lockEventType} user=${userName}`);
  } catch (err) {
    console.error('[Webhook iLOQ] Erreur traitement :', err.message);
  }
});

module.exports = router;
