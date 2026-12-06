'use client';
import { useEffect, useState } from 'react';
import { getAdminTenants, createTenant, Agency } from '@/lib/api';
import {
  Building2, Plus, Search, Download, Database, RefreshCw,
  X, Cpu, Lock, Users, Copy, Check, ChevronDown, Radio
} from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

type ExportPreset = 'latest' | '24h' | '7d' | '30d' | '90d' | 'custom';

interface ArchiveStats {
  totalArchiveRows: number;
  totalStateRows: number;
  maxArchiveRows: number;
  usagePercent: number;
  estimatedSizeKb: number;
  hotWindowDays: number;
  retentionDays: number;
  heartbeatMinutes: number;
  perAgencyCounts: Record<string, number>;
  mqtt?: {
    configured: boolean;
    connected: boolean;
    brokerUrl: string | null;
    onlineDevicesCount: number;
  };
}

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('ga_token');
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) }
  });
  if (!res.ok) { const e = await res.json().catch(() => ({ error: 'Erreur' })); throw new Error(e.error); }
  return res.json();
}

async function archiveTenant(id: string): Promise<void> {
  await apiFetch(`/api/admin/tenants/${id}`, { method: 'DELETE' });
}
async function updateTenant(id: string, data: Partial<Agency>): Promise<Agency> {
  return apiFetch(`/api/admin/tenants/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

function CopyBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button onClick={copy} className="p-1 rounded hover:bg-[var(--surface)] text-[var(--muted)] hover:text-[#74DA00] transition">
      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
    </button>
  );
}

const PRESET_OPTIONS: { key: ExportPreset; label: string; sub: string }[] = [
  { key: 'latest', label: 'État actuel (Direct)', sub: '1 ligne consolidée par canal Shelly (31 colonnes)' },
  { key: '24h',    label: 'Dernières 24 heures',  sub: 'Tous les paquets reçus et commutations sur 24h' },
  { key: '7d',     label: '7 derniers jours',     sub: 'Archive haute résolution (fenêtre Hot)' },
  { key: '30d',    label: '30 derniers jours',    sub: 'Historique mensuel consolidé' },
  { key: '90d',    label: '90 derniers jours',    sub: 'Archive trimestrielle complète' },
  { key: 'custom', label: 'Plage personnalisée',  sub: 'Choisir une date de début et de fin exactes' },
];

export default function AgencesPage() {
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [archiveStats, setArchiveStats] = useState<ArchiveStats | null>(null);
  const [loading,  setLoading]  = useState(true);
  const [search,   setSearch]   = useState('');
  const [filter,   setFilter]   = useState<'all' | 'active' | 'archived'>('all');
  const [showForm, setShowForm] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [compacting, setCompacting] = useState(false);

  // Form state
  const [form, setForm] = useState({ name: '', address: '', networkCidr: '', timezone: 'Africa/Casablanca' });
  const [saving,   setSaving]   = useState(false);
  const [formError, setFormError] = useState('');

  // Modal d'extraction Shelly par agence
  const [exportTarget, setExportTarget] = useState<Agency | null>(null);
  const [exportPreset, setExportPreset] = useState<ExportPreset>('24h');
  const [dateFrom, setDateFrom] = useState(() => new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10));
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [downloading, setDownloading] = useState(false);
  const [exportErr, setExportErr] = useState('');

  useEffect(() => {
    Promise.all([
      getAdminTenants(),
      apiFetch<ArchiveStats>('/api/admin/tenants/archive-stats').catch(() => null),
    ])
      .then(([list, st]) => {
        setAgencies(list);
        if (st) setArchiveStats(st);
      })
      .finally(() => setLoading(false));
  }, []);

  const filtered = agencies.filter(a => {
    const matchSearch = a.name.toLowerCase().includes(search.toLowerCase()) ||
                        a.address.toLowerCase().includes(search.toLowerCase());
    const matchFilter = filter === 'all' ? true : filter === 'active' ? a.isActive : !a.isActive;
    return matchSearch && matchFilter;
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const created = await createTenant({ name: form.name, address: form.address, networkCidr: form.networkCidr || undefined });
      setAgencies(prev => [created as Agency, ...prev]);
      setShowForm(false);
      setForm({ name: '', address: '', networkCidr: '', timezone: 'Africa/Casablanca' });
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(id: string) {
    if (!confirm('Archiver cette agence ? Les utilisateurs ne pourront plus se connecter.')) return;
    await archiveTenant(id);
    setAgencies(prev => prev.map(a => a.id === id ? { ...a, isActive: false } : a));
  }

  async function handleReactivate(id: string) {
    await updateTenant(id, { isActive: true } as any);
    setAgencies(prev => prev.map(a => a.id === id ? { ...a, isActive: true } : a));
  }

  async function handleCompactArchive() {
    setCompacting(true);
    try {
      const res = await apiFetch<{ stats: ArchiveStats; mqtt: ArchiveStats['mqtt'] }>('/api/admin/tenants/archive-compact', { method: 'POST' });
      if (res.stats) setArchiveStats({ ...res.stats, mqtt: res.mqtt });
    } catch {
      // ignore
    } finally {
      setCompacting(false);
    }
  }

  async function handleDownloadExcel() {
    if (!exportTarget || downloading) return;
    setExportErr('');
    setDownloading(true);
    try {
      const ticketRes = await apiFetch<{ ticket: string; path: string }>(
        `/api/admin/tenants/${exportTarget.id}/shelly-export-ticket`,
        {
          method: 'POST',
          body: JSON.stringify({
            preset: exportPreset,
            from: exportPreset === 'custom' ? dateFrom : undefined,
            to: exportPreset === 'custom' ? dateTo : undefined,
          }),
        }
      );
      const a = document.createElement('a');
      a.href = `${API}${ticketRes.path}`;
      a.download = '';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setExportTarget(null);
    } catch (err: any) {
      setExportErr(err.message || 'Échec du téléchargement');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] p-6 lg:p-8 anim-up">

      {/* Header */}
      <div className="flex items-start justify-between mb-6 gap-4 flex-wrap">
        <div>
          <p className="label-sub mb-1">Administration</p>
          <h1 className="font-display font-black text-[var(--txt)] text-3xl lg:text-4xl tracking-tight">
            Gestion des Agences
          </h1>
          <p className="text-[var(--txt-sub)] text-sm font-['Poppins'] mt-1">
            {agencies.filter(a => a.isActive).length} agence(s) active(s) sur {agencies.length}
          </p>
        </div>
        <button onClick={() => setShowForm(p => !p)}
          className="btn-lime flex items-center gap-2 px-5 py-2.5 shrink-0">
          <Plus className="w-4 h-4" />
          Nouvelle agence
        </button>
      </div>

      {/* Bandeau Sauvegarde Active Anti-Saturation & Broker MQTT */}
      {archiveStats && (
        <div className="card mb-6 border border-[#8B5CF6]/30">
          <div className="flex items-center justify-between gap-4 flex-wrap mb-2.5">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-[#8B5CF6]" />
              <span className="font-display font-bold text-sm text-[var(--txt)]">
                Sauvegarde Active Shelly & Anti-Saturation
              </span>
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-['Poppins'] font-bold px-2.5 py-0.5 rounded-full ${
                archiveStats.mqtt?.connected
                  ? 'bg-[#74DA00]/15 text-[#74DA00]'
                  : 'bg-[#8B5CF6]/15 text-[#A78BFA]'
              }`}>
                <Radio className="w-3 h-3" />
                {archiveStats.mqtt?.connected ? 'Broker MQTT connecté' : 'Wi-Fi Local + Prêt MQTT'}
              </span>
            </div>
            <button
              onClick={handleCompactArchive}
              disabled={compacting}
              className="inline-flex items-center gap-1.5 text-xs font-['Poppins'] font-bold px-3 py-1.5 rounded-lg bg-[var(--surface2)] border border-[var(--border)] hover:border-[#8B5CF6]/50 text-[var(--txt)] transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${compacting ? 'animate-spin' : ''}`} />
              Optimiser l'archive
            </button>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--surface2)] overflow-hidden mb-2">
            <div
              className="h-full bg-[#74DA00] transition-all"
              style={{ width: `${Math.max(2, Math.min(100, archiveStats.usagePercent))}%` }}
            />
          </div>
          <p className="text-xs font-['Poppins'] text-[var(--txt-sub)]">
            {archiveStats.totalArchiveRows} / {archiveStats.maxArchiveRows} paquets archivés (~{archiveStats.estimatedSizeKb} Ko) · Fenêtre détaillée {archiveStats.hotWindowDays}j · Agrégation horaire au-delà · Purge auto &gt; {archiveStats.retentionDays}j
          </p>
        </div>
      )}

      {/* Formulaire création */}
      {showForm && (
        <form onSubmit={handleCreate} className="card border-[#74DA00]/40 mb-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="font-display font-bold text-[var(--txt)] text-lg">Provisionner une nouvelle agence</h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-[var(--muted)] hover:text-[var(--txt)]">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">
                Nom de l'agence *
              </label>
              <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                className="field font-['Poppins']" placeholder="Ex: CIH – Agence Hassan II" required />
            </div>
            <div>
              <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">
                Adresse *
              </label>
              <input value={form.address} onChange={e => setForm(p => ({ ...p, address: e.target.value }))}
                className="field font-['Poppins']" placeholder="Bd Mohammed V, Casablanca" required />
            </div>
            <div>
              <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">
                Plage réseau (CIDR)
              </label>
              <input value={form.networkCidr} onChange={e => setForm(p => ({ ...p, networkCidr: e.target.value }))}
                className="field font-mono" placeholder="192.168.10.0/24" />
            </div>
            <div>
              <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">
                Fuseau horaire
              </label>
              <select value={form.timezone} onChange={e => setForm(p => ({ ...p, timezone: e.target.value }))}
                className="field font-['Poppins']">
                <option value="Africa/Casablanca">Africa/Casablanca (Maroc)</option>
                <option value="Africa/Tunis">Africa/Tunis</option>
                <option value="Europe/Paris">Europe/Paris</option>
              </select>
            </div>
          </div>
          {formError && (
            <p className="text-sm font-['Poppins'] text-red-400 bg-red-950/30 border border-red-900/40 px-4 py-2.5 rounded-xl mb-4">
              {formError}
            </p>
          )}
          <div className="flex items-center gap-3">
            <button type="submit" disabled={saving}
              className="btn-lime flex items-center gap-2 px-6 py-2.5 disabled:opacity-50">
              {saving
                ? <div className="w-4 h-4 border-2 border-[#080808] border-t-transparent rounded-full animate-spin" />
                : <Plus className="w-4 h-4" />}
              <span className="font-['Poppins'] font-bold">Créer l'agence</span>
            </button>
            <button type="button" onClick={() => setShowForm(false)}
              className="text-sm font-['Poppins'] font-bold text-[var(--txt-sub)] hover:text-[var(--txt)] transition px-4 py-2.5">
              Annuler
            </button>
          </div>
        </form>
      )}

      {/* Filtres + Recherche */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted)]" />
          <input value={search} onChange={e => setSearch(e.target.value)}
            className="field pl-10 font-['Poppins']" placeholder="Rechercher une agence..." />
        </div>
        <div className="flex items-center gap-2">
          {(['all', 'active', 'archived'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-['Poppins'] font-bold border transition ${
                filter === f
                  ? 'bg-[#74DA00] text-[#080808] border-[#74DA00]'
                  : 'bg-[var(--surface2)] text-[var(--txt-sub)] border-[var(--border)] hover:border-[#74DA00]/40'
              }`}>
              {f === 'all' ? 'Toutes' : f === 'active' ? 'Actives' : 'Archivées'}
            </button>
          ))}
        </div>
      </div>

      {/* Data Table */}
      {loading ? (
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => <div key={i} className="h-16 card animate-pulse" />)}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(agency => {
            const isExp = expanded === agency.id;
            const webhookUrl = agency.iloqConfig?.webhookToken
              ? `${API}/api/webhooks/iloq/${agency.iloqConfig.webhookToken}`
              : null;
            const agencyPackets = archiveStats?.perAgencyCounts?.[agency.id] ?? 0;

            return (
              <div key={agency.id}
                className={`card border-l-4 transition-all ${agency.isActive ? 'border-l-[#74DA00]' : 'border-l-[var(--border)]'}`}>
                {/* Row principale */}
                <div className="flex items-center gap-4 flex-wrap">
                  <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${agency.isActive ? 'bg-[#74DA00] shadow-[0_0_8px_#74DA00]' : 'bg-[var(--muted)]'}`} />

                  <div className="flex-1 min-w-[180px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-display font-bold text-[var(--txt)] text-sm truncate">{agency.name}</p>
                      {!agency.isActive && <span className="pill pill-white text-[10px]">Archivée</span>}
                      <span className="text-[10px] font-['Poppins'] font-bold px-2 py-0.5 rounded-full bg-[#8B5CF6]/15 text-[#A78BFA]">
                        {agencyPackets} paquets Shelly
                      </span>
                    </div>
                    <p className="text-[11px] font-['Poppins'] text-[var(--txt-sub)] mt-0.5 truncate">{agency.address}</p>
                  </div>

                  <div className="hidden md:flex items-center gap-6 shrink-0">
                    {[
                      { icon: Cpu,   val: agency._count?.devices  || 0, label: 'équip.' },
                      { icon: Lock,  val: agency._count?.locks    || 0, label: 'serrures' },
                      { icon: Users, val: agency._count?.users    || 0, label: 'users' },
                    ].map(({ icon: Icon, val, label }) => (
                      <div key={label} className="text-center">
                        <p className="font-display font-bold text-[var(--txt)] text-base">{val}</p>
                        <p className="text-[10px] font-['Poppins'] text-[var(--muted)]">{label}</p>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {/* Bouton Extraction Shelly (.xlsx) directement à côté de chaque agence */}
                    <button
                      onClick={() => { setExportTarget(agency); setExportPreset('24h'); setExportErr(''); }}
                      className="inline-flex items-center gap-1.5 text-xs font-['Poppins'] font-bold bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-3.5 py-1.5 rounded-lg transition shadow-sm"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Extraction Shelly (.xlsx)
                    </button>

                    {agency.isActive ? (
                      <button onClick={() => handleArchive(agency.id)}
                        className="text-xs font-['Poppins'] font-bold text-red-400 hover:text-red-300 border border-red-900/40 hover:bg-red-950/30 px-3 py-1.5 rounded-lg transition">
                        Archiver
                      </button>
                    ) : (
                      <button onClick={() => handleReactivate(agency.id)}
                        className="text-xs font-['Poppins'] font-bold text-[#74DA00] border border-[#74DA00]/30 hover:bg-[#74DA00]/10 px-3 py-1.5 rounded-lg transition">
                        Réactiver
                      </button>
                    )}
                    <button onClick={() => setExpanded(isExp ? null : agency.id)}
                      className={`p-1.5 rounded-lg hover:bg-[var(--surface2)] transition ${isExp ? 'text-[#74DA00]' : 'text-[var(--muted)]'}`}>
                      <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isExp ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Détail expandable */}
                {isExp && (
                  <div className="mt-4 pt-4 border-t border-[var(--border)] grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <p className="text-[10px] font-['Poppins'] font-bold text-[var(--muted)] uppercase tracking-wider mb-1.5">Réseau LAN</p>
                      <p className="text-sm font-mono text-[var(--txt)]">{agency.networkCidr || '—'}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-['Poppins'] font-bold text-[var(--muted)] uppercase tracking-wider mb-1.5">Webhook iLOQ</p>
                      {webhookUrl ? (
                        <div className="flex items-center gap-2">
                          <code className="text-[10px] font-mono text-[var(--txt-sub)] bg-[var(--surface2)] px-2 py-1 rounded truncate max-w-[180px]">
                            {agency.iloqConfig?.webhookToken?.slice(0, 16)}…
                          </code>
                          <CopyBtn text={webhookUrl} />
                        </div>
                      ) : <span className="text-xs font-['Poppins'] text-[var(--muted)]">Non configuré</span>}
                    </div>
                    <div>
                      <p className="text-[10px] font-['Poppins'] font-bold text-[var(--muted)] uppercase tracking-wider mb-1.5">Créée le</p>
                      <p className="text-sm font-['Poppins'] text-[var(--txt-sub)]">
                        {new Date(agency.createdAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div className="card text-center py-16">
              <Building2 className="w-10 h-10 text-[var(--border)] mx-auto mb-4" />
              <p className="font-display font-bold text-[var(--txt)] text-lg mb-1">Aucune agence trouvée</p>
              <p className="text-sm font-['Poppins'] text-[var(--txt-sub)]">
                {search ? `Aucun résultat pour "${search}"` : 'Créez votre première agence'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Modal Extraction Shelly (.xlsx) selon l'intervalle choisi */}
      {exportTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="card max-w-lg w-full border border-[#8B5CF6]/40">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <p className="text-[11px] font-['Poppins'] font-bold uppercase tracking-wider text-[#A78BFA]">
                  Extraction Shelly 31 colonnes
                </p>
                <h3 className="font-display font-bold text-xl text-[var(--txt)]">
                  {exportTarget.name}
                </h3>
              </div>
              <button onClick={() => setExportTarget(null)} className="text-[var(--muted)] hover:text-[var(--txt)]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs font-['Poppins'] text-[var(--txt-sub)] mb-4">
              Télécharge un fichier Excel conforme à <code className="text-[var(--txt)]">shelly_inputs_all_complet.xlsx</code> (feuille <code className="text-[var(--txt)]">device_channels</code> à 31 colonnes + feuille <code className="text-[var(--txt)]">synthese_agence</code>).
            </p>

            <div className="space-y-2 mb-4">
              {PRESET_OPTIONS.map(opt => {
                const active = exportPreset === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setExportPreset(opt.key)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition ${
                      active
                        ? 'border-[#8B5CF6] bg-[#8B5CF6]/15'
                        : 'border-[var(--border)] bg-[var(--surface2)] hover:border-[#8B5CF6]/40'
                    }`}
                  >
                    <p className="font-['Poppins'] font-bold text-xs text-[var(--txt)]">{opt.label}</p>
                    <p className="font-['Poppins'] text-[11px] text-[var(--txt-sub)]">{opt.sub}</p>
                  </button>
                );
              })}
            </div>

            {exportPreset === 'custom' && (
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label className="block text-[11px] font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1">
                    Date de début
                  </label>
                  <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="field font-['Poppins'] text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1">
                    Date de fin
                  </label>
                  <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="field font-['Poppins'] text-xs" />
                </div>
              </div>
            )}

            {exportErr && (
              <p className="text-xs font-['Poppins'] text-red-400 bg-red-950/30 border border-red-900/40 px-3 py-2 rounded-lg mb-3">
                {exportErr}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setExportTarget(null)}
                className="text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] hover:text-[var(--txt)] px-4 py-2.5"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={downloading}
                onClick={handleDownloadExcel}
                className="inline-flex items-center gap-2 text-xs font-['Poppins'] font-bold bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-5 py-2.5 rounded-xl transition disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {downloading ? 'Génération…' : 'Télécharger (.xlsx)'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
