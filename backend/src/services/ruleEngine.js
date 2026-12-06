/**
 * Rule Engine v2 — Moteur de Scénarios Dynamiques
 * Basé sur EventEmitter : écoute les événements du système et exécute
 * les ScenarioAction associés aux ScenarioTrigger correspondants.
 */
const EventEmitter = require('events');
const prisma = require('../lib/prisma');
const shelly = require('../integrations/shelly');
const shellyMqtt = require('./shellyMqttService');

class RuleEngine extends EventEmitter {
  constructor() {
    super();
    this._io = null;

    // Écoute des événements de serrure et de changement d'état d'équipement (via MQTT ou local)
    this.on('lock.opened', (data) => this._evaluate('LOCK_OPENED', data));
    this.on('lock.closed', (data) => this._evaluate('LOCK_CLOSED', data));
    this.on('device.state_changed', (data) => this._evaluate('DEVICE_STATE_CHANGE', data));

    console.log('[Rule Engine] Démarré — en attente d\'événements');
  }

  setIo(io) { this._io = io; }

  /**
   * Évalue les scénarios correspondant à un événement donné.
   * @param {string} triggerType — 'LOCK_OPENED' | 'LOCK_CLOSED' | 'SCHEDULE'
   * @param {{ agencyId: string, lockId?: string }} data
   */
  async _evaluate(triggerType, { agencyId, lockId, deviceId }) {
    try {
      const candidates = await prisma.scenario.findMany({
        where: {
          agencyId,
          isActive: true,
          trigger: {
            type: triggerType,
          }
        },
        include: {
          trigger: true,
          actions: {
            include: { device: true },
            orderBy: { order: 'asc' }
          }
        }
      });

      // Filtrer les scénarios dont le déclencheur cible ce lockId ou ce deviceId
      const scenarios = candidates.filter((s) => {
        const trig = s.trigger;
        if (!trig) return false;
        if (triggerType === 'DEVICE_STATE_CHANGE') {
          return !trig.deviceId || trig.deviceId === deviceId;
        }
        if (!trig.lockId) return true; // Cible toutes les serrures si non spécifié
        // Support mono-serrure et multi-serrures (IDs séparés par virgule)
        const ids = trig.lockId.split(',').map((id) => id.trim());
        return ids.includes(lockId);
      });

      if (scenarios.length === 0) return;
      console.log(`[Rule Engine] ${scenarios.length} scénario(s) à exécuter pour ${triggerType} — agence ${agencyId}`);

      for (const scenario of scenarios) {
        await this._executeScenario(scenario, agencyId);
      }
    } catch (err) {
      console.error('[Rule Engine] Erreur évaluation :', err.message);
    }
  }

  /**
   * Exécute toutes les actions d'un scénario dans l'ordre.
   */
  async _executeScenario(scenario, agencyId) {
    const details = [];
    let success = true;

    for (const action of scenario.actions) {
      try {
        if (action.delayMs > 0) {
          await new Promise(r => setTimeout(r, action.delayMs));
        }

        const turnOn = action.command === 'ON'
          ? true
          : action.command === 'OFF'
            ? false
            : !action.device.isOn; // TOGGLE

        if (action.device.isCritical && !turnOn) {
          details.push(`${action.device.name} ignoré (critique)`);
          continue;
        }

        const mqttRes = await shellyMqtt.controlDevice(action.device, turnOn);
        if (!mqttRes.success && action.device.ipAddress) {
          await shelly.control(action.device.ipAddress, turnOn, action.device.channel, { category: action.device.category });
        }

        await prisma.device.update({
          where: { id: action.device.id },
          data:  { isOn: turnOn, powerWatts: turnOn ? (action.device.powerWatts || 60) : 0 }
        });

        // Notifier le dashboard
        if (this._io) {
          this._io.to(`agency:${agencyId}`).emit('device:updated', {
            ...action.device, isOn: turnOn
          });
        }

        details.push(`${action.device.name} → ${action.command}`);
        console.log(`[Rule Engine] Action: ${action.device.name} → ${action.command}`);
      } catch (err) {
        success = false;
        details.push(`ERREUR ${action.device.name}: ${err.message}`);
        console.error(`[Rule Engine] Erreur action:`, err.message);
      }
    }

    // Mettre à jour le scénario
    await prisma.scenario.update({
      where: { id: scenario.id },
      data:  { lastFiredAt: new Date(), fireCount: { increment: 1 } }
    });

    // Enregistrer l'exécution
    await prisma.scenarioExecution.create({
      data: {
        scenarioId: scenario.id,
        success,
        details: details.join(' | ')
      }
    });

    // Notifier le dashboard
    if (this._io) {
      this._io.to(`agency:${agencyId}`).emit('scenario:fired', {
        scenarioId:   scenario.id,
        scenarioName: scenario.name,
        success,
        details: details.join(' | '),
        at: new Date()
      });
    }

    console.log(`[Rule Engine] Scénario "${scenario.name}" exécuté — ${success ? 'OK' : 'ERREUR'}`);
  }
}

// Singleton partagé dans toute l'application
const ruleEngine = new RuleEngine();
module.exports = ruleEngine;
