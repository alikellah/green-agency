'use client';
import { useEffect, useState } from 'react';
import { getAdminTenants, Agency } from '@/lib/api';
import { Cpu, Lock, Plus, Trash2, Search, Wifi, WifiOff, X, CheckCircle2, AlertCircle, ChevronDown } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('ga_token');
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) }
  });
  if (!res.ok) { const e = await res.json().catch(() => ({ error: 'Erreur' })); throw new Error(e.error); }
  return res.json();
}

const CATEGORY_OPTIONS = [
  { value: 'RELAY',    label: 'Relais général' },
  { value: 'LIGHTING', label: 'Éclairage' },
  { value: 'HVAC',     label: 'Climatisation / Thermique' },
  { value: 'SENSOR',   label: 'Capteur' },
  { value: 'SECURITY', label: 'Sécurité' },
];

const CATEGORY_BORDER: Record<string, string> = {
  RELAY:    'border-l-[#74DA00]',
  LIGHTING: 'border-l-yellow-400',
  HVAC:     'border-l-orange-400',
  SENSOR:   'border-l-cyan-400',
  SECURITY: 'border-l-red-400',
};

export default function MaterielPage() {
  const [agencies, setAgencies]   = useState<Agency[]>([]);
  const [selAgency, setSelAgency] = useState('');
  const [devices,   setDevices]   = useState<any[]>([]);
  const [locks,     setLocks]     = useState<any[]>([]);
  const [loading,   setLoading]   = useState(false);

  // Shelly form
  const [showShelly,  setShowShelly]  = useState(false);
  const [shellyForm,  setShellyForm]  = useState({ name: '', ipAddress: '', channel: 0, category: 'RELAY', location: '', model: '' });
  const [testResult,  setTestResult]  = useState<any>(null);
  const [testing,     setTesting]     = useState(false);
  const [savingShelly, setSavingShelly] = useState(false);
  const [shellyError, setShellyError] = useState('');

  // iLOQ form
  const [showIloq,   setShowIloq]   = useState(false);
  const [iloqForm,   setIloqForm]   = useState({ iloqId: '', name: '', location: '' });
  const [savingIloq, setSavingIloq] = useState(false);
  const [iloqError,  setIloqError]  = useState('');

  useEffect(() => {
    getAdminTenants().then(a => {
      const active = a.filter((ag: Agency) => ag.isActive);
      setAgencies(active);
      if (active.length > 0) setSelAgency(active[0].id);
    });
  }, []);

  useEffect(() => {
    if (!selAgency) return;
    setLoading(true);
    Promise.all([
      apiFetch<any[]>(`/api/devices`),
      apiFetch<any[]>(`/api/locks`),
    ]).then(([d, l]) => {
      setDevices(d.filter((x: any) => x.agencyId === selAgency));
      setLocks(l.filter((x: any) => x.agencyId === selAgency));
    }).finally(() => setLoading(false));
  }, [selAgency]);

  // Test IP Shelly
  async function handleTestIp() {
    if (!shellyForm.ipAddress) return;
    setTesting(true);
    setTestResult(null);
    try {
      const r = await apiFetch<any>('/api/devices/test-ip', {
        method: 'POST', body: JSON.stringify({ ip: shellyForm.ipAddress, channel: shellyForm.channel })
      });
      setTestResult(r);
      if (r.model) setShellyForm(p => ({ ...p, model: r.model }));
    } catch (err: any) {
      setTestResult({ success: false, error: err.message });
    } finally {
      setTesting(false);
    }
  }

  // Créer un Shelly
  async function handleCreateShelly(e: React.FormEvent) {
    e.preventDefault();
    setShellyError('');
    setSavingShelly(true);
    try {
      const created = await apiFetch<any>('/api/devices', {
        method: 'POST',
        body: JSON.stringify({ ...shellyForm, agencyId: selAgency })
      });
      setDevices(prev => [...prev, created]);
      setShowShelly(false);
      setShellyForm({ name: '', ipAddress: '', channel: 0, category: 'RELAY', location: '', model: '' });
      setTestResult(null);
    } catch (err: any) {
      setShellyError(err.message);
    } finally {
      setSavingShelly(false);
    }
  }

  // Créer une serrure iLOQ
  async function handleCreateLock(e: React.FormEvent) {
    e.preventDefault();
    setIloqError('');
    setSavingIloq(true);
    try {
      const created = await apiFetch<any>('/api/locks', {
        method: 'POST',
        body: JSON.stringify({ ...iloqForm, agencyId: selAgency })
      });
      setLocks(prev => [...prev, created]);
      setShowIloq(false);
      setIloqForm({ iloqId: '', name: '', location: '' });
    } catch (err: any) {
      setIloqError(err.message);
    } finally {
      setSavingIloq(false);
    }
  }

  // Supprimer un device
  async function handleDeleteDevice(id: string) {
    if (!confirm('Supprimer cet équipement ?')) return;
    await apiFetch(`/api/devices/${id}`, { method: 'DELETE' });
    setDevices(prev => prev.filter(d => d.id !== id));
  }

  // Supprimer une serrure
  async function handleDeleteLock(id: string) {
    if (!confirm('Supprimer cette serrure ?')) return;
    await apiFetch(`/api/locks/${id}`, { method: 'DELETE' });
    setLocks(prev => prev.filter(l => l.id !== id));
  }

  const currentAgency = agencies.find(a => a.id === selAgency);

  return (
    <div className="min-h-screen bg-[var(--bg)] p-6 lg:p-8 anim-up">
      {/* Header */}
      <div className="mb-8">
        <p className="label-sub mb-1">Administration</p>
        <h1 className="font-display font-black text-[var(--txt)] text-3xl lg:text-4xl tracking-tight">
          Configuration Matérielle
        </h1>
        <p className="text-[var(--txt-sub)] text-sm font-['Poppins'] mt-1">
          Liaison des modules Shelly Pro et serrures iLOQ par agence
        </p>
      </div>

      {/* Sélecteur d'agence */}
      <div className="card mb-6">
        <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-2 uppercase tracking-wider">
          Agence cible
        </label>
        <select value={selAgency} onChange={e => setSelAgency(e.target.value)}
          className="field font-['Poppins'] max-w-sm">
          {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {currentAgency?.networkCidr && (
          <p className="text-xs font-mono text-[var(--muted)] mt-2">
            Réseau : <span className="text-[#74DA00]">{currentAgency.networkCidr}</span>
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">

        {/* ── SHELLY PRO ─────────────────────────────────── */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Cpu className="w-5 h-5 text-[#74DA00]" />
              <h2 className="font-display font-bold text-[var(--txt)] text-lg">Modules Shelly Pro</h2>
              <span className="text-xs font-mono font-bold text-[var(--muted)] bg-[var(--surface2)] border border-[var(--border)] px-2 py-0.5 rounded">{devices.length}</span>
            </div>
            <button onClick={() => setShowShelly(p => !p)}
              className="btn-lime flex items-center gap-1.5 px-4 py-2 text-sm">
              <Plus className="w-3.5 h-3.5" /> Ajouter
            </button>
          </div>

          {/* Formulaire Shelly */}
          {showShelly && (
            <form onSubmit={handleCreateShelly} className="card border-[#74DA00]/40 mb-4 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-[var(--txt)] text-sm">Nouveau module Shelly</h3>
                <button type="button" onClick={() => { setShowShelly(false); setTestResult(null); }}
                  className="text-[var(--muted)] hover:text-[var(--txt)]"><X className="w-4 h-4" /></button>
              </div>

              {/* Test IP d'abord */}
              <div>
                <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">
                  Adresse IP LAN *
                </label>
                <div className="flex gap-2">
                  <input value={shellyForm.ipAddress} onChange={e => setShellyForm(p => ({ ...p, ipAddress: e.target.value }))}
                    className="field flex-1 font-mono" placeholder="192.168.10.45" required />
                  <select value={shellyForm.channel} onChange={e => setShellyForm(p => ({ ...p, channel: parseInt(e.target.value) }))}
                    className="field w-20 font-mono text-sm">
                    <option value={0}>CH 0</option>
                    <option value={1}>CH 1</option>
                  </select>
                  <button type="button" onClick={handleTestIp} disabled={testing || !shellyForm.ipAddress}
                    className="px-4 py-2 bg-[var(--surface2)] border border-[var(--border)] hover:border-[#74DA00]/40 rounded-xl text-xs font-['Poppins'] font-bold text-[var(--txt)] transition disabled:opacity-50 shrink-0">
                    {testing ? <div className="w-4 h-4 border-2 border-[#74DA00] border-t-transparent rounded-full animate-spin" /> : 'Tester'}
                  </button>
                </div>

                {/* Résultat test */}
                {testResult && (
                  <div className={`mt-2 px-4 py-2.5 rounded-xl border text-xs font-['Poppins'] flex items-center gap-2 ${
                    testResult.success
                      ? 'bg-[#74DA00]/10 border-[#74DA00]/30 text-[#74DA00]'
                      : 'bg-red-950/30 border-red-900/40 text-red-400'
                  }`}>
                    {testResult.success
                      ? <><CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Connecté · {testResult.model} · {testResult.latencyMs}ms</>
                      : <><AlertCircle className="w-3.5 h-3.5 shrink-0" /> {testResult.error}</>
                    }
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Nom *</label>
                  <input value={shellyForm.name} onChange={e => setShellyForm(p => ({ ...p, name: e.target.value }))}
                    className="field font-['Poppins'] text-sm" placeholder="Éclairage Hall" required />
                </div>
                <div>
                  <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Catégorie *</label>
                  <select value={shellyForm.category} onChange={e => setShellyForm(p => ({ ...p, category: e.target.value }))}
                    className="field font-['Poppins'] text-sm">
                    {CATEGORY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Localisation</label>
                  <input value={shellyForm.location} onChange={e => setShellyForm(p => ({ ...p, location: e.target.value }))}
                    className="field font-['Poppins'] text-sm" placeholder="Hall d'accueil" />
                </div>
                <div>
                  <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Modèle</label>
                  <input value={shellyForm.model} onChange={e => setShellyForm(p => ({ ...p, model: e.target.value }))}
                    className="field font-mono text-sm" placeholder="Shelly Pro 1" />
                </div>
              </div>

              {shellyError && <p className="text-xs font-['Poppins'] text-red-400 bg-red-950/30 border border-red-900/40 px-3 py-2 rounded-lg">{shellyError}</p>}

              <div className="flex gap-3">
                <button type="submit" disabled={savingShelly}
                  className="btn-lime flex items-center gap-2 px-5 py-2 text-sm disabled:opacity-50">
                  {savingShelly ? <div className="w-4 h-4 border-2 border-[#080808] border-t-transparent rounded-full animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span className="font-['Poppins'] font-bold">Enregistrer</span>
                </button>
              </div>
            </form>
          )}

          {/* Liste Shelly */}
          <div className="space-y-2">
            {loading ? [...Array(3)].map((_, i) => <div key={i} className="h-14 card animate-pulse" />) :
              devices.map(d => (
                <div key={d.id} className={`card border-l-4 ${CATEGORY_BORDER[d.category] || 'border-l-[var(--border)]'} flex items-center gap-4`}>
                  <div className="flex-1 min-w-0">
                    <p className="font-display font-bold text-[var(--txt)] text-sm truncate">{d.name}</p>
                    <div className="flex items-center gap-3 mt-0.5">
                      <code className="text-[10px] font-mono text-[var(--txt-sub)]">{d.ipAddress}:{d.channel}</code>
                      <span className="text-[10px] font-['Poppins'] text-[var(--muted)]">{d.location}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {d.isOnline
                      ? <Wifi    className="w-3.5 h-3.5 text-[#74DA00]" />
                      : <WifiOff className="w-3.5 h-3.5 text-[var(--muted)]" />}
                    <span className={`w-2 h-2 rounded-full ${d.isOn ? 'bg-[#74DA00]' : 'bg-[var(--muted)]'}`} />
                    <button onClick={() => handleDeleteDevice(d.id)}
                      className="p-1.5 text-red-500 hover:text-red-400 hover:bg-red-950/30 rounded-lg transition">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            {!loading && devices.length === 0 && (
              <div className="card text-center py-10">
                <Cpu className="w-8 h-8 text-[var(--border)] mx-auto mb-3" />
                <p className="text-sm font-['Poppins'] text-[var(--txt-sub)]">Aucun module configuré</p>
              </div>
            )}
          </div>
        </div>

        {/* ── iLOQ SERRURES ──────────────────────────────── */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-[#74DA00]" />
              <h2 className="font-display font-bold text-[var(--txt)] text-lg">Serrures iLOQ</h2>
              <span className="text-xs font-mono font-bold text-[var(--muted)] bg-[var(--surface2)] border border-[var(--border)] px-2 py-0.5 rounded">{locks.length}</span>
            </div>
            <button onClick={() => setShowIloq(p => !p)}
              className="btn-lime flex items-center gap-1.5 px-4 py-2 text-sm">
              <Plus className="w-3.5 h-3.5" /> Ajouter
            </button>
          </div>

          {/* Formulaire iLOQ */}
          {showIloq && (
            <form onSubmit={handleCreateLock} className="card border-[#74DA00]/40 mb-4 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-[var(--txt)] text-sm">Enregistrer une serrure iLOQ</h3>
                <button type="button" onClick={() => setShowIloq(false)} className="text-[var(--muted)] hover:text-[var(--txt)]"><X className="w-4 h-4" /></button>
              </div>
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">ID iLOQ *</label>
                  <input value={iloqForm.iloqId} onChange={e => setIloqForm(p => ({ ...p, iloqId: e.target.value }))}
                    className="field font-mono text-sm" placeholder="Ex: LOCK-A3F9-001" required />
                  <p className="text-[11px] font-['Poppins'] text-[var(--muted)] mt-1">Identifiant fourni par la console iLOQ S50</p>
                </div>
                <div>
                  <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Nom *</label>
                  <input value={iloqForm.name} onChange={e => setIloqForm(p => ({ ...p, name: e.target.value }))}
                    className="field font-['Poppins'] text-sm" placeholder="Entrée Principale" required />
                </div>
                <div>
                  <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Localisation</label>
                  <input value={iloqForm.location} onChange={e => setIloqForm(p => ({ ...p, location: e.target.value }))}
                    className="field font-['Poppins'] text-sm" placeholder="Façade principale, rez-de-chaussée" />
                </div>
              </div>

              {/* Info Webhook */}
              {currentAgency?.iloqConfig?.webhookToken && (
                <div className="p-3 bg-[#74DA00]/5 border border-[#74DA00]/20 rounded-xl">
                  <p className="text-[11px] font-['Poppins'] font-bold text-[#74DA00] mb-1">URL Webhook iLOQ à configurer</p>
                  <code className="text-[10px] font-mono text-[var(--txt-sub)] break-all">
                    {API}/api/webhooks/iloq/{currentAgency.iloqConfig.webhookToken}
                  </code>
                </div>
              )}

              {iloqError && <p className="text-xs font-['Poppins'] text-red-400 bg-red-950/30 border border-red-900/40 px-3 py-2 rounded-lg">{iloqError}</p>}
              <button type="submit" disabled={savingIloq}
                className="btn-lime flex items-center gap-2 px-5 py-2 text-sm disabled:opacity-50">
                {savingIloq ? <div className="w-4 h-4 border-2 border-[#080808] border-t-transparent rounded-full animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span className="font-['Poppins'] font-bold">Enregistrer</span>
              </button>
            </form>
          )}

          {/* Liste serrures */}
          <div className="space-y-2">
            {loading ? [...Array(3)].map((_, i) => <div key={i} className="h-14 card animate-pulse" />) :
              locks.map(l => (
                <div key={l.id} className="card border-l-4 border-l-cyan-400 flex items-center gap-4">
                  <Lock className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="font-display font-bold text-[var(--txt)] text-sm truncate">{l.name}</p>
                    <div className="flex items-center gap-3 mt-0.5">
                      <code className="text-[10px] font-mono text-[var(--txt-sub)]">{l.iloqId}</code>
                      <span className="text-[10px] font-['Poppins'] text-[var(--muted)]">{l.location}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-['Poppins'] font-bold border ${
                      l.status === 'open' ? 'text-orange-400 bg-orange-950/30 border-orange-900/40' : 'text-[#74DA00] bg-[#74DA00]/10 border-[#74DA00]/30'
                    }`}>{l.status}</span>
                    <button onClick={() => handleDeleteLock(l.id)}
                      className="p-1.5 text-red-500 hover:text-red-400 hover:bg-red-950/30 rounded-lg transition">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            {!loading && locks.length === 0 && (
              <div className="card text-center py-10">
                <Lock className="w-8 h-8 text-[var(--border)] mx-auto mb-3" />
                <p className="text-sm font-['Poppins'] text-[var(--txt-sub)]">Aucune serrure configurée</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
