/**
 * iLOQ Poller Service
 * Polls the iLOQ Bridge API every 30s, updates DB, emits WebSocket events.
 */

const cron    = require('node-cron');
const prisma  = require('../lib/prisma');
const iloq    = require('../integrations/iloq');

let io;

async function syncLocks() {
  try {
    const remoteLocks = await iloq.getLocks();
    const agencies    = await prisma.agency.findMany({ select: { id: true } });
    if (!agencies.length) return;

    const agencyId = agencies[0].id; // for MVP: single agency

    for (const remote of remoteLocks) {
      // Upsert lock in DB
      const lock = await prisma.lock.upsert({
        where:  { iloqId: remote.id },
        update: { status: remote.status, lastEventAt: new Date() },
        create: {
          iloqId:   remote.id,
          agencyId,
          name:     remote.name,
          location: remote.location,
          status:   remote.status
        }
      });

      // Fetch new events from iLOQ API
      const events = await iloq.getRecentEvents(remote.id, 5);
      for (const evt of events) {
        // Avoid duplicate events by checking within last 35 seconds
        const existing = await prisma.lockEvent.findFirst({
          where: {
            lockId:    lock.id,
            occurredAt: { gte: new Date(Date.now() - 35000) },
            userName:   evt.userName,
            eventType:  evt.eventType
          }
        });
        if (existing) continue;

        const saved = await prisma.lockEvent.create({
          data: {
            lockId:     lock.id,
            userName:   evt.userName,
            eventType:  evt.eventType,
            occurredAt: new Date(evt.occurredAt),
            authorized: evt.authorized,
            description: evt.description || null
          }
        });

        // Emit to WebSocket
        if (io) {
          io.to(`agency:${agencyId}`).emit('lock:event', {
            lock:  { id: lock.id, name: lock.name, location: lock.location, status: lock.status },
            event: saved
          });

          // Alert for unauthorized access
          if (!saved.authorized) {
            io.to(`agency:${agencyId}`).emit('alert', {
              type:    'access_denied',
              message: `Accès non autorisé : ${saved.userName} → ${lock.name}`,
              lockId:  lock.id,
              at:      saved.occurredAt
            });
          }
        }
      }

      // Broadcast updated lock status
      if (io) {
        io.to(`agency:${agencyId}`).emit('lock:status', {
          id: lock.id, name: lock.name, status: lock.status
        });
      }
    }

    console.log(`[iLOQ Poller] Synced ${remoteLocks.length} locks at ${new Date().toISOString()}`);
  } catch (err) {
    console.error('[iLOQ Poller] Error:', err.message);
  }
}

function startIloqPoller(socketIo) {
  io = socketIo;
  const intervalMs = parseInt(process.env.ILOQ_POLL_INTERVAL_MS) || 30000;
  const cronExpr   = `*/${Math.round(intervalMs / 1000 / 60)} * * * *`;

  // Initial sync on startup
  syncLocks();

  // Schedule recurring poll (every 30s using setInterval, more precise than cron for <1min)
  setInterval(syncLocks, intervalMs);
  console.log(`[iLOQ Poller] Started — polling every ${intervalMs / 1000}s`);
}

module.exports = { startIloqPoller };
