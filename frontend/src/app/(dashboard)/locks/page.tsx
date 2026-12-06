'use client';
import { useEffect, useState, useCallback } from 'react';
import { getLocks, getLockEvents, Lock, LockEvent } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Lock as LockIcon, AlertTriangle, CheckCircle, Search, RefreshCw, Loader2, Clock } from 'lucide-react';

// Type pour les logs iLOQ formatés
interface IloqLog {
  flockId:    string;
  lockName:   string;
  timestamp:  string | null;
  status:     string;
  authorized: boolean;
  person:     string;
  rawErrCode: number;
}

// URL du backend
const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

const AGENCY_ID = 'agency-pilote-001';

export default function LocksPage() {
  const { token } = useAuth();
  const [locks,    setLocks]    = useState<Lock[]>([]);
  const [selected, setSelected] = useState<Lock | null>(null);
  const [events,   setEvents]   = useState<LockEvent[]>([]);
  const [search,   setSearch]   = useState('');
  const [loading,  setLoading]  = useState(true);
  const [evLoad,   setEvLoad]   = useState(false);

  // ── État logs iLOQ en direct ───────────────────────────────────────────────
  const [iloqLogs,      setIloqLogs]      = useState<IloqLog[]>([]);
  const [iloqLoading,   setIloqLoading]   = useState(false);
  const [iloqError,     setIloqError]     = useState('');
  const [iloqLastFetch, setIloqLastFetch] = useState<Date | null>(null);
  const [statusFilter,  setStatusFilter]  = useState<'all' | 'authorized' | 'denied'>('all');

  // ── Chargement des serrures locales (BDD) ─────────────────────────────────
  useEffect(() => {
    getLocks(AGENCY_ID).then(l => { setLocks(l); setLoading(false); });
  }, []);

  // ── Chargement des logs iLOQ ───────────────────────────────────────────────
  const fetchIloqLogs = useCallback(async () => {
    if (!token) return;
    setIloqLoading(true);
    setIloqError('');
    try {
      const url = statusFilter !== 'all'
        ? `/api/iloq/logs?status=${statusFilter}&limit=50`
        : `/api/iloq/logs?limit=50`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? data.error ?? 'Erreur API iLOQ');
      setIloqLogs(data.logs ?? []);
      setIloqLastFetch(new Date());
    } catch (err: any) {
      setIloqError(err.message);
    } finally {
      setIloqLoading(false);
    }
  }, [token, statusFilter]);

  useEffect(() => {
    if (token) fetchIloqLogs();
  }, [fetchIloqLogs]);

  async function pick(lock: Lock) {
    setSelected(lock); setEvLoad(true);
    const evs = await getLockEvents(lock.id, 100);
    setEvents(evs); setEvLoad(false);
  }

  const filtered = locks.filter(l =>
    l.name.toLowerCase().includes(search.toLowerCase()) ||
    l.location.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="relative min-h-screen bg-[var(--bg)]">
      <div className="relative z-10 p-6 lg:p-8 max-w-7xl mx-auto anim-up">
        <div className="mb-8">
          <p className="label-sub mb-1">Sécurité & Accès</p>
          <h1 className="font-display font-black text-[var(--txt)] text-3xl lg:text-4xl tracking-tight">Serrures iLOQ S50</h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Lock list */}
          <div className="lg:col-span-2 space-y-3">
            <div className="relative mb-4">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted)]" />
              <input value={search} onChange={e => setSearch(e.target.value)}
                placeholder="Rechercher une serrure..." className="field pl-10 rounded-2xl" />
            </div>

            {loading
              ? <div className="card text-center py-12 text-[var(--txt-sub)] font-bold text-sm">Chargement des serrures...</div>
              : filtered.map(lock => (
                <button key={lock.id} onClick={() => pick(lock)}
                  className={`w-full text-left card transition-all ${
                    selected?.id === lock.id ? 'border-[#74DA00] bg-[var(--surface2)] shadow-md' : ''}`}
                  style={{ borderRadius: '1.25rem 0.5rem 1.25rem 0.5rem' }}>
                  <div className="flex items-center gap-3.5">
                    <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                      lock.status === 'closed' ? 'bg-[#74DA00] text-[#080808] shadow-sm' : 'bg-red-500 text-white shadow-sm'}`}>
                      <LockIcon className="w-5 h-5" strokeWidth={2.5} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-extrabold text-[var(--txt)] truncate font-display">{lock.name}</p>
                      <p className="text-xs font-bold text-[var(--txt-sub)] truncate">{lock.location}</p>
                    </div>
                    <span className={`pill ${lock.status === 'closed' ? 'pill-lime' : 'pill-red'}`}>
                      {lock.status === 'closed' ? 'Fermé' : 'Ouvert'}
                    </span>
                  </div>
                </button>
              ))
            }
          </div>

          {/* Audit trail */}
          <div className="lg:col-span-3 card" style={{ borderRadius: '0.5rem 1.5rem 0.5rem 1.5rem' }}>
            {!selected ? (
              <div className="flex flex-col items-center justify-center h-80 text-[var(--muted)]">
                <div className="w-16 h-16 rounded-full bg-[var(--surface2)] flex items-center justify-center mb-4 shadow-sm">
                  <LockIcon className="w-7 h-7 text-[var(--txt-sub)]" />
                </div>
                <p className="text-sm font-bold text-[var(--txt)]">Sélectionnez une serrure</p>
                <p className="text-xs font-semibold text-[var(--muted)] mt-1">Pour consulter l'historique complet des accès</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between pb-5 mb-5 border-b border-[var(--border)]">
                  <div>
                    <h2 className="font-display font-extrabold text-[var(--txt)] text-lg">{selected.name}</h2>
                    <p className="text-xs font-bold text-[var(--txt-sub)] mt-0.5">{selected.location}</p>
                  </div>
                  <span className={`pill ${selected.status === 'closed' ? 'pill-lime' : 'pill-red'}`}>
                    {selected.status === 'closed' ? 'Fermé' : 'Ouvert'}
                  </span>
                </div>

                {evLoad ? (
                  <div className="flex items-center justify-center py-16">
                    <div className="w-8 h-8 rounded-full border-3 border-[#74DA00] border-t-transparent animate-spin" />
                  </div>
                ) : events.length === 0 ? (
                  <p className="text-[var(--txt-sub)] text-sm font-bold text-center py-16">Aucun événement enregistré</p>
                ) : (
                  <div className="overflow-y-auto max-h-[520px] space-y-2">
                    {events.map(ev => {
                      const denied = !ev.authorized;
                      return (
                        <div key={ev.id}
                          className={`flex items-center gap-3.5 p-3.5 rounded-2xl transition ${denied ? 'bg-red-950/25 border border-red-900/40' : 'bg-[var(--surface2)] hover:bg-[var(--surface2)]/80'}`}>
                          <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                            denied ? 'bg-red-950/60' : ev.eventType === 'opened' ? 'bg-[#74DA00]/15' : 'bg-[var(--surface)]'}`}>
                            {denied
                              ? <AlertTriangle className="w-4 h-4 text-red-400" />
                              : ev.eventType === 'opened'
                                ? <LockIcon      className="w-4 h-4 text-[#74DA00]" />
                                : <CheckCircle   className="w-4 h-4 text-[var(--txt-sub)]" />
                            }
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-extrabold text-[var(--txt)] font-display">{ev.userName}</p>
                            {ev.description && <p className="text-xs font-bold text-red-400">{ev.description}</p>}
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className={`pill ${denied ? 'pill-red' : ev.eventType === 'opened' ? 'pill-lime' : 'pill-white'}`}>
                              {denied ? 'Refusé' : ev.eventType === 'opened' ? 'Ouverture' : 'Fermeture'}
                            </span>
                            <span className="text-[11px] font-bold text-[var(--muted)] font-mono">
                              {new Date(ev.occurredAt).toLocaleString('fr-FR', {
                                day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
                              })}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ── Panneau : Événements iLOQ en direct ──────────────────────────── */}
        <div className="mt-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display font-black text-[var(--txt)] text-xl tracking-tight">
                Événements iLOQ en direct
              </h2>
              {iloqLastFetch && (
                <p className="text-xs text-[var(--muted)] mt-0.5 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  Mis à jour à {iloqLastFetch.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {/* Filtre statut */}
              <div className="flex rounded-xl border border-[var(--border)] overflow-hidden text-xs font-bold font-['Poppins']">
                {(['all', 'authorized', 'denied'] as const).map((f) => (
                  <button key={f}
                    onClick={() => setStatusFilter(f)}
                    className={`px-3 py-2 transition ${statusFilter === f ? 'bg-[#74DA00] text-black' : 'text-[var(--muted)] hover:text-[var(--txt)]'}`}>
                    {f === 'all' ? 'Tous' : f === 'authorized' ? '✅ Autorisés' : '🔴 Refusés'}
                  </button>
                ))}
              </div>
              {/* Bouton refresh */}
              <button
                onClick={fetchIloqLogs}
                disabled={iloqLoading}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border)] text-xs font-bold font-['Poppins'] text-[var(--txt)] hover:bg-[var(--surface2)] transition disabled:opacity-40"
              >
                {iloqLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Actualiser
              </button>
            </div>
          </div>

          {/* Erreur */}
          {iloqError && (
            <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 text-red-400 text-sm px-4 py-3 rounded-xl mb-4 font-['Poppins']">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {iloqError}
            </div>
          )}

          {/* Tableau des logs */}
          {iloqLoading && iloqLogs.length === 0 ? (
            <div className="flex items-center justify-center py-16 bg-[var(--surface)] rounded-2xl border border-[var(--border)]">
              <Loader2 className="w-6 h-6 animate-spin text-[#74DA00]" />
            </div>
          ) : iloqLogs.length === 0 && !iloqError ? (
            <div className="flex flex-col items-center justify-center py-16 bg-[var(--surface)] rounded-2xl border border-[var(--border)]">
              <LockIcon className="w-8 h-8 text-[var(--muted)] mb-3" />
              <p className="text-sm font-bold text-[var(--txt-sub)] font-['Poppins']">Aucun événement iLOQ</p>
              <p className="text-xs text-[var(--muted)] mt-1 font-['Poppins']">
                Vérifiez que des serrures sont affectées à votre agence
              </p>
            </div>
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
              {/* En-tête tableau */}
              <div className="grid grid-cols-12 px-5 py-3 border-b border-[var(--border)] bg-[var(--surface2)]">
                <span className="col-span-3 text-[10px] font-black uppercase tracking-widest text-[var(--muted)] font-['Poppins']">Serrure</span>
                <span className="col-span-3 text-[10px] font-black uppercase tracking-widest text-[var(--muted)] font-['Poppins']">Personne</span>
                <span className="col-span-3 text-[10px] font-black uppercase tracking-widest text-[var(--muted)] font-['Poppins']">Statut</span>
                <span className="col-span-3 text-[10px] font-black uppercase tracking-widest text-[var(--muted)] font-['Poppins']">Date / Heure</span>
              </div>

              {/* Lignes */}
              <div className="divide-y divide-[var(--border)] max-h-[480px] overflow-y-auto">
                {iloqLogs.map((log, i) => (
                  <div key={`${log.flockId}-${log.timestamp}-${i}`}
                    className={`grid grid-cols-12 px-5 py-3.5 items-center text-sm font-['Poppins'] transition ${
                      log.authorized ? 'hover:bg-[var(--surface2)]' : 'bg-red-500/5 hover:bg-red-500/10'
                    }`}>
                    <div className="col-span-3 flex items-center gap-2 min-w-0">
                      <LockIcon className={`w-3.5 h-3.5 shrink-0 ${log.authorized ? 'text-[#74DA00]' : 'text-red-400'}`} />
                      <span className="truncate font-semibold text-[var(--txt)]">{log.lockName}</span>
                    </div>
                    <span className="col-span-3 text-[var(--txt-sub)] truncate">{log.person}</span>
                    <div className="col-span-3">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${
                        log.authorized
                          ? 'bg-[#74DA00]/15 text-[#74DA00] border border-[#74DA00]/30'
                          : 'bg-red-500/15 text-red-400 border border-red-500/30'
                      }`}>
                        {log.authorized ? <CheckCircle className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                        {log.status}
                      </span>
                    </div>
                    <span className="col-span-3 text-xs text-[var(--muted)] font-mono">
                      {log.timestamp
                        ? new Date(log.timestamp).toLocaleString('fr-FR', {
                            timeZone: 'Africa/Casablanca',
                            day: '2-digit', month: 'short',
                            hour: '2-digit', minute: '2-digit', second: '2-digit',
                          })
                        : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
