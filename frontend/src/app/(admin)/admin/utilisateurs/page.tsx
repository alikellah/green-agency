'use client';
import { useEffect, useState } from 'react';
import { getAdminUsers, getAdminTenants, createAdminUser, User, Agency } from '@/lib/api';
import { Users, Plus, Search, Trash2, Building2, ShieldCheck, Eye, EyeOff, RefreshCw, X } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('ga_token');
  const res = await fetch(`${API}${path}`, { ...opts, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) } });
  if (!res.ok) { const e = await res.json().catch(() => ({ error: 'Erreur' })); throw new Error(e.error); }
  return res.json();
}
async function deleteUser(id: string): Promise<void> { await apiFetch(`/api/admin/users/${id}`, { method: 'DELETE' }); }

const ROLE_LABELS: Record<string, { label: string; color: string }> = {
  AZURE_ADMIN: { label: 'Azure Admin', color: 'text-[#74DA00] bg-[#74DA00]/10 border-[#74DA00]/30' },
  MANAGER:     { label: 'Manager',     color: 'text-blue-400 bg-blue-950/40 border-blue-900/40' },
  OPERATOR:    { label: 'Opérateur',   color: 'text-orange-400 bg-orange-950/40 border-orange-900/40' },
};

function generatePassword(length = 12): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export default function UtilisateursPage() {
  const [users,    setUsers]    = useState<User[]>([]);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [search,   setSearch]   = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [showForm, setShowForm] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [saving,   setSaving]   = useState(false);
  const [error,    setError]    = useState('');
  const [form, setForm] = useState({
    email: '', name: '', password: generatePassword(),
    role: 'MANAGER', agencyId: ''
  });

  useEffect(() => {
    Promise.all([getAdminUsers(), getAdminTenants()])
      .then(([u, a]) => { setUsers(u); setAgencies(a.filter((ag: Agency) => ag.isActive)); })
      .finally(() => setLoading(false));
  }, []);

  const filtered = users.filter(u => {
    const matchSearch = u.name.toLowerCase().includes(search.toLowerCase()) ||
                        u.email.toLowerCase().includes(search.toLowerCase());
    const matchRole   = roleFilter === 'all' || u.role === roleFilter;
    return matchSearch && matchRole;
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (form.role !== 'AZURE_ADMIN' && !form.agencyId) {
      setError('Veuillez sélectionner une agence pour ce rôle.');
      return;
    }
    setSaving(true);
    try {
      const created = await createAdminUser({
        email: form.email, name: form.name, password: form.password,
        role: form.role, agencyId: form.agencyId || undefined
      });
      const agency = agencies.find(a => a.id === form.agencyId);
      setUsers(prev => [{ ...created, agency: agency ? { id: agency.id, name: agency.name } : null } as User, ...prev]);
      setShowForm(false);
      setForm({ email: '', name: '', password: generatePassword(), role: 'MANAGER', agencyId: '' });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Supprimer le compte de "${name}" ?`)) return;
    await deleteUser(id);
    setUsers(prev => prev.filter(u => u.id !== id));
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] p-6 lg:p-8 anim-up">
      {/* Header */}
      <div className="flex items-start justify-between mb-8 gap-4 flex-wrap">
        <div>
          <p className="label-sub mb-1">Administration</p>
          <h1 className="font-display font-black text-[var(--txt)] text-3xl lg:text-4xl tracking-tight">
            Gestion des Accès
          </h1>
          <p className="text-[var(--txt-sub)] text-sm font-['Poppins'] mt-1">
            {users.filter(u => u.role !== 'AZURE_ADMIN').length} compte(s) client(s) créé(s)
          </p>
        </div>
        <button onClick={() => setShowForm(p => !p)}
          className="btn-lime flex items-center gap-2 px-5 py-2.5 shrink-0">
          <Plus className="w-4 h-4" /> Créer un accès
        </button>
      </div>

      {/* Formulaire création */}
      {showForm && (
        <form onSubmit={handleCreate} className="card border-[#74DA00]/40 mb-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="font-display font-bold text-[var(--txt)] text-lg">Créer un compte utilisateur</h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-[var(--muted)] hover:text-[var(--txt)]">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Nom complet *</label>
              <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                className="field font-['Poppins']" placeholder="Directeur de l'agence" required />
            </div>
            <div>
              <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Email *</label>
              <input type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))}
                className="field font-['Poppins']" placeholder="directeur@banque.ma" required />
            </div>
            <div>
              <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Rôle *</label>
              <select value={form.role} onChange={e => setForm(p => ({ ...p, role: e.target.value }))}
                className="field font-['Poppins']">
                <option value="MANAGER">Manager (Directeur d'agence)</option>
                <option value="OPERATOR">Opérateur (Agent de sécurité)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">Agence assignée *</label>
              <select value={form.agencyId} onChange={e => setForm(p => ({ ...p, agencyId: e.target.value }))}
                className="field font-['Poppins']" required>
                <option value="">— Sélectionner une agence —</option>
                {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] mb-1.5 uppercase tracking-wider">
                Mot de passe temporaire *
              </label>
              <div className="relative">
                <input type={showPass ? 'text' : 'password'} value={form.password}
                  onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
                  className="field pr-20 font-mono" required />
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  <button type="button" onClick={() => setShowPass(p => !p)}
                    className="p-1.5 text-[var(--muted)] hover:text-[var(--txt)] transition">
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  <button type="button" onClick={() => setForm(p => ({ ...p, password: generatePassword() }))}
                    className="p-1.5 text-[var(--muted)] hover:text-[#74DA00] transition" title="Générer un nouveau mot de passe">
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <p className="text-[11px] font-['Poppins'] text-[var(--muted)] mt-1.5">
                ⚠ Communiquez ce mot de passe de façon sécurisée. Le client devra le changer à la première connexion.
              </p>
            </div>
          </div>

          {error && (
            <p className="text-sm font-['Poppins'] text-red-400 bg-red-950/30 border border-red-900/40 px-4 py-2.5 rounded-xl mb-4">{error}</p>
          )}

          <div className="flex items-center gap-3">
            <button type="submit" disabled={saving}
              className="btn-lime flex items-center gap-2 px-6 py-2.5 disabled:opacity-50">
              {saving ? <div className="w-4 h-4 border-2 border-[#080808] border-t-transparent rounded-full animate-spin" /> : <Plus className="w-4 h-4" />}
              <span className="font-['Poppins'] font-bold">Créer le compte</span>
            </button>
            <button type="button" onClick={() => setShowForm(false)}
              className="text-sm font-['Poppins'] font-bold text-[var(--txt-sub)] hover:text-[var(--txt)] transition px-4 py-2.5">Annuler</button>
          </div>
        </form>
      )}

      {/* Filtres */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted)]" />
          <input value={search} onChange={e => setSearch(e.target.value)}
            className="field pl-10 font-['Poppins']" placeholder="Rechercher un utilisateur..." />
        </div>
        <div className="flex items-center gap-2">
          {[['all', 'Tous'], ['MANAGER', 'Manager'], ['OPERATOR', 'Opérateur'], ['AZURE_ADMIN', 'Admin']].map(([val, lbl]) => (
            <button key={val} onClick={() => setRoleFilter(val)}
              className={`px-3 py-1.5 rounded-lg text-xs font-['Poppins'] font-bold border transition ${
                roleFilter === val ? 'bg-[#74DA00] text-[#080808] border-[#74DA00]' : 'bg-[var(--surface2)] text-[var(--txt-sub)] border-[var(--border)] hover:border-[#74DA00]/40'
              }`}>{lbl}</button>
          ))}
        </div>
      </div>

      {/* User list */}
      {loading ? (
        <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="h-16 card animate-pulse" />)}</div>
      ) : (
        <div className="space-y-2">
          {filtered.map(u => {
            const roleInfo = ROLE_LABELS[u.role] || { label: u.role, color: 'text-[var(--txt-sub)]' };
            return (
              <div key={u.id} className="card flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-center shrink-0">
                  <span className="font-display font-black text-[var(--txt)] text-sm">
                    {u.name?.[0]?.toUpperCase() || '?'}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-display font-bold text-[var(--txt)] text-sm">{u.name}</p>
                    <span className={`text-[10px] font-['Poppins'] font-bold px-2 py-0.5 rounded border ${roleInfo.color}`}>
                      {roleInfo.label}
                    </span>
                  </div>
                  <p className="text-[11px] font-['Poppins'] text-[var(--txt-sub)] mt-0.5">{u.email}</p>
                </div>
                <div className="hidden md:flex items-center gap-2 shrink-0">
                  {u.agency ? (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--surface2)] border border-[var(--border)] rounded-lg">
                      <Building2 className="w-3 h-3 text-[var(--muted)]" />
                      <span className="text-xs font-['Poppins'] text-[var(--txt-sub)] truncate max-w-[160px]">{u.agency.name}</span>
                    </div>
                  ) : (
                    <span className="text-xs font-['Poppins'] text-[var(--muted)]">Global</span>
                  )}
                </div>
                {u.role !== 'AZURE_ADMIN' && (
                  <button onClick={() => handleDelete(u.id, u.name)}
                    className="p-1.5 text-red-500 hover:text-red-400 hover:bg-red-950/30 rounded-lg transition shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="card text-center py-16">
              <Users className="w-10 h-10 text-[var(--border)] mx-auto mb-4" />
              <p className="font-display font-bold text-[var(--txt)] text-lg">Aucun utilisateur</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
