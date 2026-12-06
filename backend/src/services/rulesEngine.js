/**
 * Rules Engine Service
 * Evaluates automation rules on every relevant event.
 * Core rule: "Last lock closed after hours → turn off all devices"
 */

const prisma  = require('../lib/prisma');
const shelly  = require('../integrations/shelly');

let io;

async function evaluateRules(agencyId, triggerType, triggerData = {}) {
  const rules = await prisma.rule.findMany({
    where: { agencyId, enabled: true, triggerType }
  });

  for (const rule of rules) {
    const actions = JSON.parse(rule.actions || '[]');
    let success = true;
    const details = [];

    for (const action of actions) {
      try {
        if (action.type === 'device_control') {
          // Find matching devices
          const devices = await prisma.device.findMany({
            where: {
              agencyId,
              ...(action.deviceType ? { type: action.deviceType } : {}),
              ...(action.deviceId   ? { id:   action.deviceId   } : {})
            }
          });

          for (const device of devices) {
            const turnOn = action.action === 'on';
            await shelly.control(device.shellyId, turnOn);
            await prisma.device.update({
              where: { id: device.id },
              data:  { isOn: turnOn, wattsCurrent: turnOn ? device.wattsCurrent : 0 }
            });
            if (io) io.to(`agency:${agencyId}`).emit('device:updated', { ...device, isOn: turnOn });
            details.push(`Device ${device.name}: turned ${action.action}`);
          }
        }
      } catch (err) {
        success = false;
        details.push(`Error: ${err.message}`);
      }
    }

    // Log execution
    await prisma.ruleExecution.create({
      data: {
        ruleId:  rule.id,
        success,
        details: details.join(' | ')
      }
    });

    // Notify via WebSocket
    if (io) {
      io.to(`agency:${agencyId}`).emit('rule:executed', {
        ruleName: rule.name,
        success,
        details: details.join(' | '),
        at: new Date()
      });
    }

    console.log(`[Rules Engine] Rule "${rule.name}" executed — ${success ? 'OK' : 'ERROR'}`);
  }
}

// Called when a lock event arrives
async function onLockEvent(agencyId, lockId, eventType) {
  if (eventType === 'closed') {
    // Check if ALL locks in the agency are now closed
    const openLocks = await prisma.lock.count({
      where: { agencyId, status: 'open' }
    });

    if (openLocks === 0) {
      console.log('[Rules Engine] All locks closed — evaluating last_lock_closed rules');
      await evaluateRules(agencyId, 'last_lock_closed');
    }
  }

  if (eventType === 'opened') {
    const openLocks = await prisma.lock.count({
      where: { agencyId, status: 'open' }
    });
    if (openLocks === 1) {
      // First lock opened
      console.log('[Rules Engine] First lock opened — evaluating first_lock_opened rules');
      await evaluateRules(agencyId, 'first_lock_opened');
    }
  }
}

function startRulesEngine(socketIo) {
  io = socketIo;
  console.log('[Rules Engine] Started — listening for events');
}

module.exports = { startRulesEngine, onLockEvent, evaluateRules };
