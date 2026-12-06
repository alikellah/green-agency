'use client';
import { useEffect, useState } from 'react';
import { getDevices, controlDevice, createDevice, testShellyIp, deleteDevice, saveEnergyConfig, Device } from '@/lib/api';
import { Power, Sun, Thermometer, Radio, Cpu, Loader2, Plus, Trash2, X, CheckCircle, AlertCircle, Wifi, Gauge } from 'lucide-react';

const AGENCY_ID = 'agency-pilote-001';
const ICONS: Record<string, any> = { relay: Power, dimmer: Sun, thermostat: Thermometer, sensor: Radio, meter: Gauge };
const LABELS: Record<string, string> = { relay: 'Relais', dimmer: 'Variateur', thermostat: 'Thermostat', sensor: 'Capteur', meter: 'Compteur intelligent' };

function DeviceCard({ device, onToggle, onDelete }: { 
  device: Device; 
  onToggle: (d: Device) => void;
  onDelete: (id: string) => void;
}) {
  const Icon = ICONS[device.type] || (device.category === 'METER' ? Gauge : Cpu);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const isSensor = device.type === 'sensor' || device.type === 'meter' || device.category === 'METER';

  function go() {
    if (isSensor) return;
    onToggle(device);
  }

  async function remove(e: React.MouseEvent) {
    e.stopPropagation();
    if (!confirm(`Supprimer l'équipement "${device.name}" ?`)) return;
    setDeleting(true);
    await onDelete(device.id);
  }

  return (
    <div className={`card relative overflow-hidden transition-all group ${device.isOn ? 'border-[#74DA00]/40' : ''}`}
      style={{ borderRadius: device.isOn ? '0.5rem 1.5rem 0.5rem 1.5rem' : '1.5rem 0.5rem 1.5rem 0.5rem' }}>

      {/* Live bar top */}
      <div className={`absolute top-0 left-0 right-0 h-1 transition-all ${device.isOn ? 'bg-[#74DA00]' : 'bg-transparent'}`} />

      {/* Delete button (visible on hover) */}
      <button 
        onClick={remove} 
        disabled={deleting}
        title="Supprimer cet équipement"
        className="absolute top-3.5 right-3.5 p-2 rounded-full bg-[var(--surface2)] text-[var(--txt-sub)] hover:text-red-500 hover:bg-red-950/30 opacity-0 group-hover:opacity-100 transition-all shadow-sm">
        {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
      </button>

      <div className="flex items-start justify-between mb-4 pt-1">
        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-all ${
          device.isOn ? 'bg-[#74DA00] text-[#080808] shadow-md shadow-[#74DA00]/25 font-bold' : 'bg-[var(--surface2)] text-[var(--txt-sub)]'
        }`}>
          <Icon className="w-5 h-5" strokeWidth={2.5} />
        </div>

        {!isSensor && (
          <button onClick={go}
            className={`relative w-12 h-6 rounded-full transition-all duration-200 mr-8 group-hover:mr-8 ${device.isOn ? 'bg-[#74DA00]' : 'bg-[var(--border)]'} shadow-inner active:scale-95`}>
            <span className={`absolute top-0.5 w-5 h-5 bg-[#080808] rounded-full shadow transition-all duration-200 ${device.isOn ? 'left-6' : 'left-0.5'}`} />
          </button>
        )}
      </div>

      <p className="font-display font-extrabold text-[var(--txt)] text-base leading-tight mb-1">{device.name}</p>
      <p className="text-[var(--txt-sub)] text-xs font-bold mb-1">{device.location}</p>
      <p className="text-[11px] text-[var(--muted)] font-mono font-bold mb-4">IP: {device.shellyId}</p>

      <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
        <span className="text-[10px] font-display font-extrabold text-[var(--badge-txt)] uppercase tracking-wider bg-[var(--surface2)] px-2.5 py-1 rounded-full border border-[var(--border)]">
          {LABELS[device.type] || device.type}
        </span>
        {device.type === 'meter' || device.category === 'METER' ? (
          <p className="text-xs font-display font-black text-[#74DA00] bg-[#080808] px-2.5 py-0.5 rounded-full border border-[#74DA00]/30 shadow-sm">
            {device.wattsCurrent > 0 ? `${Math.round(device.wattsCurrent)} W` : 'ACTIF'}
          </p>
        ) : device.isOn ? (
          <p className="text-xs font-display font-black text-[#74DA00] bg-[#080808] px-2.5 py-0.5 rounded-full border border-[#74DA00]/30 shadow-sm">{device.wattsCurrent > 0 ? `${Math.round(device.wattsCurrent)} W` : 'ALLUMÉ'}</p>
        ) : (
          <p className="text-xs font-display font-bold text-[var(--muted)]">ÉTEINT</p>
        )}
      </div>
    </div>
  );
}

export default function DevicesPage() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter,  setFilter]  = useState('all');

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [ip, setIp] = useState('');
  const [location, setLocation] = useState('Bureau');
  const [type, setType] = useState('relay');
  const [setAsMain, setSetAsMain] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok?: boolean; msg?: string; model?: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  async function loadData() {
    try {
      const d = await getDevices(AGENCY_ID);
      setDevices(d);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, []);

  async function handleToggle(d: Device) {
    const nextIsOn = !d.isOn;
    // 1. Instant optimistic local state update (0ms UI latency!)
    setDevices(prev => prev.map(x => x.id === d.id ? { ...x, isOn: nextIsOn } : x));

    try {
      // 2. Perform backend request in background
      const u = await controlDevice(d.id, 'toggle');
      setDevices(prev => prev.map(x => x.id === u.id ? u : x));
    } catch (err: any) {
      // 3. Rollback in case of network error
      console.error('Échec commande équipement:', err);
      setDevices(prev => prev.map(x => x.id === d.id ? d : x));
    }
  }

  async function handleDelete(id: string) {
    await deleteDevice(id);
    setDevices(prev => prev.filter(x => x.id !== id));
  }

  async function turnAllOff() {
    // Instant optimistic turn-off for all active devices
    setDevices(prev => prev.map(x => (x.type !== 'sensor' && x.type !== 'meter' && x.category !== 'METER') ? { ...x, isOn: false, wattsCurrent: 0 } : x));
    for (const d of devices.filter(d => d.isOn && d.type !== 'sensor' && d.type !== 'meter' && d.category !== 'METER')) {
      controlDevice(d.id, 'off').catch(console.error);
    }
  }

  async function handleTestConnection() {
    if (!ip.trim()) {
      setTestResult({ ok: false, msg: 'Veuillez saisir une adresse IP' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testShellyIp(ip.trim());
      if (res.online) {
        setTestResult({ 
          ok: true, 
          msg: `Module détecté en ${res.latencyMs}ms`, 
          model: res.model || 'Shelly Gen 1' 
        });
      } else {
        setTestResult({ ok: false, msg: res.error || 'Module introuvable à cette adresse IP' });
      }
    } catch (err: any) {
      setTestResult({ ok: false, msg: err.message || 'Erreur lors du test de connexion' });
    } finally {
      setTesting(false);
    }
  }

  async function handleSaveDevice(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !ip.trim()) {
      setErrorMsg('Veuillez remplir tous les champs obligatoires');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const created = await createDevice({
        name: name.trim(),
        shellyId: ip.trim(),
        type,
        location: location.trim(),
        agencyId: AGENCY_ID,
        category: type === 'meter' ? 'METER' : undefined,
      });
      if (type === 'meter' && setAsMain && created?.id) {
        await saveEnergyConfig({ meteringMode: 'MAIN_METER', mainMeterDeviceId: created.id }, AGENCY_ID);
      }
      await loadData();
      setModalOpen(false);
      // Reset form
      setName('');
      setIp('');
      setType('relay');
      setSetAsMain(false);
      setTestResult(null);
    } catch (err: any) {
      setErrorMsg(err.message || 'Erreur lors de l\'enregistrement');
    } finally {
      setSaving(false);
    }
  }

  const types    = ['all', ...Array.from(new Set(devices.map(d => d.type)))];
  const filtered = filter === 'all' ? devices : devices.filter(d => d.type === filter);
  const totalW   = devices.filter(d => d.isOn).reduce((s,d) => s + d.wattsCurrent, 0);
  const on       = devices.filter(d => d.isOn).length;

  return (
    <div className="relative min-h-screen bg-[var(--bg)]">
      <div className="relative z-10 p-6 lg:p-8 max-w-7xl mx-auto anim-up">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-8">
          <div>
            <p className="label-sub mb-1">Contrôle & Mesure</p>
            <h1 className="font-display font-black text-[var(--txt)] text-3xl lg:text-4xl tracking-tight">Équipements</h1>
          </div>
          <div className="flex items-center gap-3">
            <button 
              onClick={() => { setModalOpen(true); setTestResult(null); setErrorMsg(''); }}
              className="btn-lime">
              <Plus className="w-4 h-4" /> Ajouter un Shelly
            </button>
            <button onClick={turnAllOff}
              className="btn-outline-lime">
              <Power className="w-3.5 h-3.5" /> Tout éteindre
            </button>
          </div>
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-3 gap-4 mb-8">
          <div className="card-lime" style={{ borderRadius: '1.25rem 0.5rem 1.25rem 0.5rem' }}>
            <p className="text-[#080808]/70 text-xs font-display font-bold uppercase tracking-wider mb-1">Total</p>
            <p className="font-display font-black text-[#080808] text-4xl lg:text-5xl tracking-tight leading-none">{devices.length}</p>
          </div>
          <div className="card">
            <p className="label-sub mb-1">Allumés</p>
            <p className="stat-num text-[#74DA00]">{on}</p>
          </div>
          <div className="card">
            <p className="label-sub mb-1">Consommation</p>
            <p className="stat-num text-[var(--txt)]">{Math.round(totalW)}<span className="text-lg font-bold text-[var(--muted)]"> W</span></p>
          </div>
        </div>

        {/* Type filters — pill buttons */}
        <div className="flex gap-2.5 mb-7 flex-wrap">
          {types.map(t => (
            <button key={t} onClick={() => setFilter(t)}
              className={`px-4 py-1.5 rounded-full text-xs font-display font-bold transition border ${
                filter === t
                  ? 'bg-[#74DA00] text-[#080808] border-[#74DA00] shadow-sm'
                  : 'bg-[var(--surface)] text-[var(--txt-sub)] border-[var(--border)] hover:border-[#74DA00]/40 hover:text-[var(--txt)]'
              }`}>
              {t === 'all' ? 'Tous' : LABELS[t] || t}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-24">
            <div className="w-10 h-10 rounded-full border-3 border-[#74DA00] border-t-transparent animate-spin" />
          </div>
        ) : devices.length === 0 ? (
          <div className="card text-center py-20">
            <Cpu className="w-12 h-12 text-[var(--muted)] mx-auto mb-4 opacity-40" />
            <h3 className="font-display font-bold text-lg text-[var(--txt)] mb-1">Aucun équipement pour le moment</h3>
            <p className="text-xs text-[var(--muted)] max-w-sm mx-auto mb-6">
              Ajoutez vos modules Shelly réels installés dans l'agence en cliquant sur le bouton ci-dessous.
            </p>
            <button 
              onClick={() => { setModalOpen(true); setTestResult(null); setErrorMsg(''); }}
              className="btn-lime">
              <Plus className="w-4 h-4" /> Ajouter votre premier Shelly
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map(d => (
              <DeviceCard key={d.id} device={d} onToggle={handleToggle} onDelete={handleDelete} />
            ))}
          </div>
        )}
      </div>

      {/* ── MODAL : AJOUTER UN SHELLY ─────────────────────────────────────── */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="relative w-full max-w-lg bg-[var(--surface)] border border-[var(--border)] rounded-3xl p-6 sm:p-8 shadow-2xl overflow-hidden">

            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-[var(--border)]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-[#74DA00]/20 flex items-center justify-center text-[#74DA00]">
                  <Wifi className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display font-extrabold text-[var(--txt)] text-lg leading-none">Connecter un Shelly</h3>
                  <p className="text-xs font-bold text-[var(--muted)] mt-1">Liaison d'un relais physique au backend</p>
                </div>
              </div>
              <button 
                onClick={() => setModalOpen(false)}
                className="p-2 text-[var(--muted)] hover:text-[var(--txt)] rounded-full hover:bg-[var(--surface2)] transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Error banner */}
            {errorMsg && (
              <div className="flex items-center gap-2 bg-red-950/40 border border-red-900/50 text-red-400 text-xs font-bold px-4 py-3 rounded-xl mt-4">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSaveDevice} className="space-y-4 mt-5">
              <div>
                <label className="block label-sub mb-1.5">
                  Nom de l'équipement
                </label>
                <input 
                  type="text" 
                  value={name} 
                  onChange={e => setName(e.target.value)}
                  placeholder="ex: Lampe Bureau, Climatisation Hall..."
                  required
                  className="field"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block label-sub mb-1.5">
                    Adresse IP du Shelly
                  </label>
                  <input 
                    type="text" 
                    value={ip} 
                    onChange={e => setIp(e.target.value)}
                    placeholder="ex: 192.168.1.50"
                    required
                    className="field font-mono text-sm"
                  />
                </div>

                <div>
                  <label className="block label-sub mb-1.5">
                    Emplacement
                  </label>
                  <input 
                    type="text" 
                    value={location} 
                    onChange={e => setLocation(e.target.value)}
                    placeholder="ex: Bureau, Hall, Tableau..."
                    className="field"
                  />
                </div>
              </div>

              <div>
                <label className="block label-sub mb-1.5">
                  Type d'équipement
                </label>
                <select 
                  value={type} 
                  onChange={e => setType(e.target.value)}
                  className="field bg-[var(--surface2)] text-[var(--txt)] font-bold">
                  <option value="relay">Relais (ON/OFF standard, Lampe, Prise)</option>
                  <option value="meter">Compteur intelligent Shelly (EM / 3EM / Pro 3EM)</option>
                  <option value="dimmer">Variateur (Éclairage dimmable)</option>
                  <option value="thermostat">Climatiseur / Thermostat</option>
                  <option value="sensor">Capteur seul</option>
                </select>
              </div>

              {type === 'meter' && (
                <div className="p-3.5 rounded-xl border border-[#74DA00]/30 bg-[#74DA00]/10 flex items-start gap-3">
                  <input
                    type="checkbox"
                    id="setAsMain"
                    checked={setAsMain}
                    onChange={e => setSetAsMain(e.target.checked)}
                    className="mt-1 accent-[#74DA00] w-4 h-4 cursor-pointer"
                  />
                  <label htmlFor="setAsMain" className="text-xs text-[var(--txt)] cursor-pointer">
                    <span className="font-bold block">Définir comme compteur principal de l'agence</span>
                    <span className="text-[var(--txt-sub)] block mt-0.5">
                      Utilise la mesure directe de ce compteur pour la consommation totale et la facturation par tranches, sans sommer les relais.
                    </span>
                  </label>
                </div>
              )}

              {/* Test Button & Result Box */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testing || !ip.trim()}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-display font-bold border border-[var(--border)] hover:border-[#74DA00]/50 text-[var(--txt)] bg-[var(--surface2)] transition disabled:opacity-50">
                  {testing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[#74DA00]" />
                      <span>Test de communication en cours...</span>
                    </>
                  ) : (
                    <>
                      <Wifi className="w-4 h-4 text-[#74DA00]" />
                      <span>Tester la communication avec le Shelly</span>
                    </>
                  )}
                </button>

                {testResult && (
                  <div className={`mt-3 p-3.5 rounded-xl border text-xs font-bold flex items-start gap-2.5 ${
                    testResult.ok 
                      ? 'bg-[#74DA00]/15 border-[#74DA00]/40 text-[var(--txt)]' 
                      : 'bg-red-950/30 border-red-900/40 text-red-400'
                  }`}>
                    {testResult.ok ? <CheckCircle className="w-4 h-4 text-[#74DA00] shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
                    <div>
                      <p className="font-bold">{testResult.msg}</p>
                      {testResult.model && <p className="text-[11px] opacity-80 mt-0.5 font-mono">{testResult.model}</p>}
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Actions */}
              <div className="flex items-center justify-end gap-3 pt-5 border-t border-[var(--border)]">
                <button 
                  type="button" 
                  onClick={() => setModalOpen(false)}
                  className="btn-ghost">
                  Annuler
                </button>
                <button 
                  type="submit" 
                  disabled={saving}
                  className="btn-lime">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>Enregistrer l'équipement</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
