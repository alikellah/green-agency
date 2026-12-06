'use client';
import { useEffect, useState } from 'react';
import {
  getScenarios, toggleScenario, deleteScenario, createScenario,
  getLocks, getDevices,
  Scenario, Lock, Device
} from '@/lib/api';
import {
  CheckCircle, XCircle, ToggleLeft, ToggleRight,
  Plus, Trash2, Zap, ArrowRight, ChevronDown, Clock, Timer
} from 'lucide-react';

const TRIGGER_LABELS: Record<string, { label: string; desc: string }> = {
  LOCK_OPENED:         { label: 'Serrure ouverte',      desc: 'Se déclenche dès qu\'une serrure spécifique est ouverte' },
  LOCK_CLOSED:         { label: 'Serrure fermée',       desc: 'Se déclenche quand une serrure spécifique est fermée' },
  SCHEDULE:            { label: 'Planifié (cron)',       desc: 'Déclenchement selon un horaire automatique' },
  DEVICE_STATE_CHANGE: { label: 'Changement d\'état',   desc: 'Se déclenche quand un équipement change d\'état' },
};

const CATEGORY_COLORS: Record<string, string> = {
  LIGHTING: 'border-l-yellow-400',
  HVAC:     'border-l-orange-400',
  SENSOR:   'border-l-cyan-400',
  RELAY:    'border-l-[#74DA00]',
  SECURITY: 'border-l-red-400',
};

export default function ScenariosPage() {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [locks,     setLocks]     = useState<Lock[]>([]);
  const [devices,   setDevices]   = useState<Device[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [busy,      setBusy]      = useState<string | null>(null);
  const [showForm,  setShowForm]  = useState(false);

  // Formulaire de création
  const [newName,    setNewName]    = useState('');
  const [newDesc,    setNewDesc]    = useState('');
  const [trigType,    setTrigType]    = useState('LOCK_OPENED');
  const [trigLockIds, setTrigLockIds] = useState<string[]>([]);
  const [trigCron,    setTrigCron]    = useState('');
  const [actions,     setActions]     = useState<{ deviceId: string; command: string; delayMs: number }[]>([
    { deviceId: '', command: 'ON', delayMs: 0 }
  ]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([getScenarios(), getLocks(), getDevices()])
      .then(([s, l, d]) => {
        setScenarios(s);
        setLocks(l);
        setDevices(d);
        if (l.length > 0) setTrigLockIds([l[0].id]);
        if (d.length > 0) setActions([{ deviceId: d[0].id, command: 'ON', delayMs: 0 }]);
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleToggle(s: Scenario) {
    setBusy(s.id);
    const updated = await toggleScenario(s.id);
    setScenarios(prev => prev.map(x => x.id === updated.id ? { ...x, ...updated } : x));
    setBusy(null);
  }

  async function handleDelete(id: string) {
    if (!confirm('Supprimer ce scénario ?')) return;
    setBusy(id);
    await deleteScenario(id);
    setScenarios(prev => prev.filter(s => s.id !== id));
    setBusy(null);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const validActions = actions.filter(a => a.deviceId);
    if ((trigType === 'LOCK_OPENED' || trigType === 'LOCK_CLOSED') && trigLockIds.length === 0) {
      alert('Veuillez sélectionner au moins une serrure.');
      return;
    }
    if (validActions.length === 0) {
      alert('Veuillez sélectionner au moins un équipement.');
      return;
    }

    setSaving(true);
    try {
      const trigger: any = { type: trigType };
      if (trigType === 'LOCK_OPENED' || trigType === 'LOCK_CLOSED') {
        trigger.lockId = trigLockIds.join(',');
      }
      if (trigType === 'SCHEDULE') trigger.scheduleExpr = trigCron || undefined;

      const created = await createScenario({
        name: newName, description: newDesc,
        trigger,
        actions: validActions.map((a, i) => ({ ...a, order: i }))
      });
      setScenarios(prev => [created, ...prev]);
      setShowForm(false);
      setNewName(''); setNewDesc(''); setTrigType('LOCK_OPENED');
      if (locks.length > 0) setTrigLockIds([locks[0].id]);
      setTrigCron('');
      setActions(devices.length > 0 ? [{ deviceId: devices[0].id, command: 'ON', delayMs: 0 }] : [{ deviceId: '', command: 'ON', delayMs: 0 }]);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  }

  function addAction() {
    setActions(prev => [...prev, { deviceId: '', command: 'ON', delayMs: 0 }]);
  }
  function removeAction(idx: number) {
    setActions(prev => prev.filter((_, i) => i !== idx));
  }
  function updateAction(idx: number, field: string, value: string | number) {
    setActions(prev => prev.map((a, i) => i === idx ? { ...a, [field]: value } : a));
  }

  const active   = scenarios.filter(s => s.isActive).length;
  const totalExec = scenarios.reduce((s, r) => s + (r._count?.executions || r.executions?.length || 0), 0);

  return (
    <div className="relative min-h-screen bg-[var(--bg)]">
      <div className="relative z-10 p-6 lg:p-8 max-w-5xl mx-auto anim-up">

        {/* Header */}
        <div className="flex items-start justify-between mb-8 gap-4 flex-wrap">
          <div>
            <p className="label-sub mb-1">Moteur d'automatisation</p>
            <h1 className="font-display font-black text-[var(--txt)] text-3xl lg:text-4xl tracking-tight">
              Scénarios
            </h1>
          </div>
          <button onClick={() => setShowForm(p => !p)}
            className="btn-lime flex items-center gap-2 px-5 py-2.5 shrink-0">
            <Plus className="w-4 h-4" />
            <span>Nouveau scénario</span>
          </button>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-3 gap-4 mb-8">
          <div className="card-lime" style={{ borderRadius: '1.25rem 0.5rem 1.25rem 0.5rem' }}>
            <p className="text-[#080808]/70 text-xs font-['Poppins'] font-bold uppercase tracking-wider mb-1">Actifs</p>
            <p className="font-display font-black text-[#080808] text-4xl lg:text-5xl tracking-tight">{active}</p>
          </div>
          <div className="card">
            <p className="label-sub mb-1">Désactivés</p>
            <p className="stat-num text-[var(--txt)]">{scenarios.length - active}</p>
          </div>
          <div className="card">
            <p className="label-sub mb-1">Exécutions</p>
            <p className="stat-num text-[var(--txt)]">{totalExec}</p>
          </div>
        </div>

        {/* Formulaire de création */}
        {showForm && (
          <form onSubmit={handleCreate}
            className="card border-[#74DA00]/40 mb-8 space-y-5">
            <h2 className="font-display font-black text-[var(--txt)] text-lg mb-2">Nouveau scénario</h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Nom</label>
                <input value={newName} onChange={e => setNewName(e.target.value)}
                  className="field font-['Poppins']" placeholder="Ex : Ouverture du matin" required />
              </div>
              <div>
                <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Description (optionnel)</label>
                <input value={newDesc} onChange={e => setNewDesc(e.target.value)}
                  className="field font-['Poppins']" placeholder="Description courte" />
              </div>
            </div>

            {/* Déclencheur */}
            <div className="p-4 bg-[var(--surface2)] rounded-xl border border-[var(--border)] space-y-3">
              <p className="text-xs font-['Poppins'] font-bold text-[#74DA00] uppercase tracking-wider flex items-center gap-2">
                <Zap className="w-3.5 h-3.5" /> Déclencheur
              </p>
              <select value={trigType} onChange={e => setTrigType(e.target.value)}
                className="field font-['Poppins']">
                {Object.entries(TRIGGER_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
              <p className="text-xs font-['Poppins'] text-[var(--txt-sub)]">{TRIGGER_LABELS[trigType]?.desc}</p>

              {(trigType === 'LOCK_OPENED' || trigType === 'LOCK_CLOSED') && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] uppercase tracking-wider">
                      Serrures cibles ({trigLockIds.length} sélectionnée{trigLockIds.length > 1 ? 's' : ''})
                    </label>
                    {locks.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (trigLockIds.length === locks.length) {
                            setTrigLockIds(locks.length > 0 ? [locks[0].id] : []);
                          } else {
                            setTrigLockIds(locks.map(l => l.id));
                          }
                        }}
                        className="text-xs font-['Poppins'] font-bold text-[#74DA00] hover:underline"
                      >
                        {trigLockIds.length === locks.length ? 'Désélectionner tout' : 'Tout sélectionner'}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {locks.map(l => {
                      const isSelected = trigLockIds.includes(l.id);
                      return (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => {
                            setTrigLockIds(prev =>
                              prev.includes(l.id)
                                ? (prev.length > 1 ? prev.filter(x => x !== l.id) : prev)
                                : [...prev, l.id]
                            );
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-['Poppins'] font-bold transition flex items-center gap-1.5 border ${
                            isSelected
                              ? 'bg-[#74DA00] text-[#080808] border-[#74DA00]'
                              : 'bg-[var(--surface2)] text-[var(--txt-sub)] border-[var(--border)] hover:border-[var(--txt-sub)]'
                          }`}
                        >
                          {isSelected ? '✓ ' : ''}{l.name} ({l.location})
                        </button>
                      );
                    })}
                  </div>
                  {locks.length === 0 && (
                    <p className="text-xs font-['Poppins'] text-orange-400 mt-1">Aucune serrure enregistrée pour cette agence.</p>
                  )}
                </div>
              )}
              {trigType === 'SCHEDULE' && (
                <div>
                  <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">
                    Expression Cron
                  </label>
                  <input value={trigCron} onChange={e => setTrigCron(e.target.value)}
                    className="field font-mono" placeholder="0 8 * * 1-5  (tous les jours de semaine à 8h)" />
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-['Poppins'] font-bold text-[#74DA00] uppercase tracking-wider flex items-center gap-2">
                  <ArrowRight className="w-3.5 h-3.5" /> Actions ({actions.filter(a => a.deviceId).length})
                </p>
                <div className="flex items-center gap-3">
                  {devices.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const allSelected = devices.every(d => actions.some(a => a.deviceId === d.id));
                        if (allSelected) {
                          setActions(devices.length > 0 ? [{ deviceId: devices[0].id, command: 'ON', delayMs: 0 }] : []);
                        } else {
                          setActions(devices.map(d => ({ deviceId: d.id, command: 'ON', delayMs: 0 })));
                        }
                      }}
                      className="text-xs font-['Poppins'] font-bold text-[#74DA00] hover:underline"
                    >
                      {devices.every(d => actions.some(a => a.deviceId === d.id)) ? 'Désélectionner tout' : 'Tout sélectionner'}
                    </button>
                  )}
                  <button type="button" onClick={addAction}
                    className="text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] hover:text-[#74DA00] flex items-center gap-1 transition">
                    <Plus className="w-3.5 h-3.5" /> Ajouter une action
                  </button>
                </div>
              </div>

              {/* Badges de sélection rapide des équipements */}
              {devices.length > 0 && (
                <div className="flex flex-wrap gap-2 p-3 bg-[var(--surface2)] rounded-xl border border-[var(--border)]">
                  <span className="text-xs font-['Poppins'] text-[var(--txt-sub)] self-center mr-1">Équipements :</span>
                  {devices.map(d => {
                    const isSelected = actions.some(a => a.deviceId === d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            const remaining = actions.filter(a => a.deviceId !== d.id);
                            setActions(remaining.length > 0 ? remaining : [{ deviceId: '', command: 'ON', delayMs: 0 }]);
                          } else {
                            if (actions.length === 1 && !actions[0].deviceId) {
                              setActions([{ deviceId: d.id, command: 'ON', delayMs: 0 }]);
                            } else {
                              setActions(prev => [...prev, { deviceId: d.id, command: prev[0]?.command || 'ON', delayMs: 0 }]);
                            }
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-['Poppins'] font-bold transition flex items-center gap-1.5 border ${
                          isSelected
                            ? 'bg-[#74DA00] text-[#080808] border-[#74DA00]'
                            : 'bg-[var(--bg)] text-[var(--txt-sub)] border-[var(--border)] hover:border-[var(--txt-sub)]'
                        }`}
                      >
                        {isSelected ? '✓ ' : ''}{d.name} ({d.location})
                      </button>
                    );
                  })}
                </div>
              )}

              {actions.map((action, idx) => (
                <div key={idx} className="flex items-center gap-3 p-3 bg-[var(--surface2)] rounded-xl border border-[var(--border)]">
                  <span className="text-xs font-mono font-bold text-[var(--muted)] w-5 shrink-0">{idx + 1}</span>
                  <select value={action.deviceId} onChange={e => updateAction(idx, 'deviceId', e.target.value)}
                    className="field flex-1 font-['Poppins'] text-sm">
                    <option value="">— Équipement —</option>
                    {devices.map(d => (
                      <option key={d.id} value={d.id}>{d.name} ({d.location})</option>
                    ))}
                  </select>
                  <select value={action.command} onChange={e => updateAction(idx, 'command', e.target.value)}
                    className="field w-24 font-display font-bold text-sm">
                    <option value="ON">ON</option>
                    <option value="OFF">OFF</option>
                    <option value="TOGGLE">TOGGLE</option>
                  </select>
                  <div className="flex items-center gap-1.5">
                    <Timer className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                    <input type="number" min="0" step="500"
                      value={action.delayMs}
                      onChange={e => updateAction(idx, 'delayMs', parseInt(e.target.value) || 0)}
                      className="field w-20 text-sm font-mono text-center" placeholder="ms" />
                  </div>
                  {actions.length > 1 && (
                    <button type="button" onClick={() => removeAction(idx)}
                      className="text-red-500 hover:text-red-400 transition shrink-0">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              <p className="text-[11px] font-['Poppins'] text-[var(--muted)]">
                Le délai (ms) est le temps d'attente avant chaque action. Ex: 2000 = 2 secondes.
              </p>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button type="submit" disabled={saving}
                className="btn-lime flex items-center gap-2 px-6 py-2.5 disabled:opacity-50 font-['Poppins']">
                {saving ? <div className="w-4 h-4 border-2 border-[#080808] border-t-transparent rounded-full animate-spin" /> : <Plus className="w-4 h-4" />}
                Créer le scénario
              </button>
              <button type="button" onClick={() => setShowForm(false)}
                className="px-4 py-2.5 text-sm font-['Poppins'] font-bold text-[var(--txt-sub)] hover:text-[var(--txt)] transition">
                Annuler
              </button>
            </div>
          </form>
        )}

        {/* Liste des scénarios */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-10 h-10 rounded-full border-3 border-[#74DA00] border-t-transparent animate-spin" />
          </div>
        ) : (
          <div className="space-y-4">
            {scenarios.map((scenario) => {
              const trigLabel = TRIGGER_LABELS[scenario.trigger?.type || '']?.label || scenario.trigger?.type || '—';
              const execs     = scenario.executions || [];

              return (
                <div key={scenario.id}
                  className={`card border-l-4 ${scenario.isActive ? 'border-l-[#74DA00]' : 'border-l-[var(--border)]'} transition-all`}>
                  <div className="flex items-start gap-4">
                    <div className="flex-1 min-w-0">

                      {/* Titre + status */}
                      <div className="flex items-center gap-3 mb-3 flex-wrap">
                        <h3 className="font-display font-extrabold text-[var(--txt)] text-base">{scenario.name}</h3>
                        {scenario.isActive
                          ? <span className="pill pill-lime">Actif</span>
                          : <span className="pill pill-white">Inactif</span>
                        }
                        {scenario.fireCount > 0 && (
                          <span className="text-[10px] font-['Poppins'] font-bold text-[var(--muted)] bg-[var(--surface2)] px-2 py-0.5 rounded-full border border-[var(--border)]">
                            {scenario.fireCount}× déclenché
                          </span>
                        )}
                      </div>

                      {scenario.description && (
                        <p className="text-xs font-['Poppins'] text-[var(--txt-sub)] mb-3">{scenario.description}</p>
                      )}

                      {/* Flux : Trigger → Actions */}
                      <div className="flex items-center gap-2 mb-3 flex-wrap">
                        <div className="flex items-center gap-1.5 bg-[var(--surface2)] border border-[var(--border)] px-3 py-1.5 rounded-lg">
                          <Zap className="w-3 h-3 text-[#74DA00]" />
                          <span className="text-xs font-['Poppins'] font-bold text-[var(--txt)]">{trigLabel}</span>
                          {(scenario.trigger?.lockId || scenario.trigger?.lock) && (
                            <span className="text-xs font-['Poppins'] text-[var(--muted)]">
                              → {(scenario.trigger.lockId || '')
                                  .split(',')
                                  .map(id => locks.find(l => l.id === id.trim())?.name || (scenario.trigger?.lock?.id === id.trim() ? scenario.trigger?.lock?.name : null) || id.trim())
                                  .filter(Boolean)
                                  .join(', ') || scenario.trigger.lock?.name}
                            </span>
                          )}
                          {scenario.trigger?.scheduleExpr && (
                            <span className="text-xs font-mono text-[var(--muted)]">{scenario.trigger.scheduleExpr}</span>
                          )}
                        </div>

                        {(scenario.actions || []).length > 0 && (
                          <>
                            <ArrowRight className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                            {(scenario.actions || []).map((a, i) => (
                              <span key={i}
                                className="text-xs font-['Poppins'] font-bold text-[#74DA00] bg-[#080808] border border-[#74DA00]/30 px-3 py-1 rounded-full">
                                {a.device?.name || 'Équipement'} → {a.command}
                                {a.delayMs > 0 && <span className="opacity-60 ml-1">(+{a.delayMs}ms)</span>}
                              </span>
                            ))}
                          </>
                        )}
                        {(scenario.actions || []).length === 0 && (
                          <span className="text-xs font-['Poppins'] text-orange-400">Aucune action configurée</span>
                        )}
                      </div>

                      {/* Dernières exécutions */}
                      {execs.length > 0 && (
                        <div className="flex items-center gap-4 pt-3 border-t border-[var(--border)]">
                          <p className="label-sub shrink-0">Derniers déclenchements :</p>
                          {execs.slice(0, 3).map(ex => (
                            <div key={ex.id} className="flex items-center gap-1.5">
                              {ex.success
                                ? <CheckCircle className="w-3.5 h-3.5 text-[#74DA00]" />
                                : <XCircle    className="w-3.5 h-3.5 text-red-400" />}
                              <span className="text-xs font-['Poppins'] font-bold text-[var(--txt-sub)]">
                                {new Date(ex.triggeredAt).toLocaleString('fr-FR', {
                                  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
                                })}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 shrink-0">
                      <button onClick={() => handleDelete(scenario.id)} disabled={busy === scenario.id}
                        className="p-1.5 rounded-lg hover:bg-red-950/30 text-red-500 hover:text-red-400 transition disabled:opacity-50">
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button onClick={() => handleToggle(scenario)} disabled={busy === scenario.id}
                        className="p-1.5 rounded-full hover:bg-[var(--surface2)] transition disabled:opacity-50">
                        {busy === scenario.id
                          ? <div className="w-8 h-8 border-3 border-[#74DA00] border-t-transparent rounded-full animate-spin" />
                          : scenario.isActive
                            ? <ToggleRight className="w-9 h-9 text-[#74DA00]" />
                            : <ToggleLeft  className="w-9 h-9 text-[var(--border)]" />
                        }
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {scenarios.length === 0 && (
              <div className="card text-center py-20">
                <Zap className="w-10 h-10 text-[var(--border)] mx-auto mb-4" />
                <p className="text-[var(--txt)] font-display font-bold text-lg mb-2">Aucun scénario</p>
                <p className="text-[var(--txt-sub)] text-sm font-['Poppins']">
                  Créez votre première automatisation en cliquant sur "Nouveau scénario"
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
