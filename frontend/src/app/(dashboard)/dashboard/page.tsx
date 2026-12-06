'use client';
import { useEffect, useCallback, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { getDashboard, DashboardData, LockEvent } from '@/lib/api';
import { Lock, Cpu, Zap, AlertTriangle, RefreshCw, ArrowUpRight, CheckCircle, XCircle } from 'lucide-react';

const AGENCY_ID = 'agency-pilote-001';
const WS_URL    = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000';

function EventRow({ event }: { event: LockEvent }) {
  const map: Record<string, [string, string]> = {
    opened:        ['Ouverture',    'pill-lime' ],
    closed:        ['Fermeture',    'pill-white'],
    access_denied: ['Accès refusé', 'pill-red'  ],
  };
  const [label, cls] = map[event.eventType] || [event.eventType, 'pill-white'];
  return (
    <div className="flex items-center gap-3 py-3 border-b border-[var(--border)] last:border-0">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-[var(--txt)] truncate">{event.userName}</p>
        <p className="text-xs font-semibold text-[var(--txt-sub)] truncate">{event.lock?.name || 'Serrure'}</p>
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0">
        <span className={`pill ${cls}`}>{label}</span>
        <span className="text-[11px] font-bold text-[var(--muted)] font-mono">
          {new Date(event.occurredAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const [data,        setData]       = useState<DashboardData | null>(null);
  const [loading,     setLoading]    = useState(true);
  const [liveEvents,  setLiveEvents] = useState<LockEvent[]>([]);
  const [alerts,      setAlerts]     = useState<string[]>([]);
  const [lastRefresh, setLastRefresh]= useState(new Date());

  const load = useCallback(async () => {
    try { const d = await getDashboard(AGENCY_ID); setData(d); setLastRefresh(new Date()); }
    catch {} finally { setLoading(false); }
  }, []);

  useEffect(() => {
    load();
    const s: Socket = io(WS_URL, { transports: ['websocket'] });
    s.emit('join:agency', AGENCY_ID);
    s.on('lock:event', ({ event, lock }: any) => { setLiveEvents(p => [{ ...event, lock }, ...p].slice(0, 20)); load(); });
    s.on('alert', ({ message }: any) => {
      setAlerts(p => [message, ...p].slice(0, 3));
      setTimeout(() => setAlerts(p => p.slice(0, -1)), 7000);
    });
    s.on('device:updated', load); s.on('rule:executed', load);
    const iv = setInterval(load, 30000);
    return () => { s.disconnect(); clearInterval(iv); };
  }, [load]);

  if (loading) return (
    <div className="flex items-center justify-center h-screen bg-[var(--bg)]">
      <div className="flex flex-col items-center gap-4">
        <div className="w-10 h-10 rounded-full border-3 border-[#74DA00] border-t-transparent animate-spin" />
        <p className="text-[var(--txt-sub)] text-sm font-bold">Chargement...</p>
      </div>
    </div>
  );
  if (!data) return null;

  const { stats, locks, devices, recentEvents, recentExecutions } = data;
  const allEvents = [...liveEvents, ...recentEvents]
    .sort((a,b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .slice(0, 10);

  return (
    <div className="relative min-h-screen bg-[var(--bg)]">
      <div className="relative z-10 p-6 lg:p-8 max-w-7xl mx-auto space-y-7 anim-up">

        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <p className="label-sub mb-1">Vue d'ensemble</p>
            <h1 className="font-display font-black text-[var(--txt)] text-3xl lg:text-4xl tracking-tight">
              {data.agency.name}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[var(--txt-sub)] text-xs font-bold font-mono hidden sm:block">
              {lastRefresh.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
            </span>
            <button onClick={load} className="btn-ghost">
              <RefreshCw className="w-3.5 h-3.5" /> <span className="hidden sm:block">Actualiser</span>
            </button>
          </div>
        </div>

        {/* Alerts */}
        {alerts.map((a, i) => (
          <div key={i} className="flex items-center gap-3 bg-red-950/30 border border-red-900/50 text-red-400 px-4 py-3 rounded-2xl text-sm font-bold anim-up">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {a}
          </div>
        ))}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Serrures — lime card */}
          <div className="card-lime relative overflow-hidden" style={{ borderRadius: '1.25rem 0.5rem 1.25rem 0.5rem' }}>
            <div className="absolute top-3 right-3">
              <Lock className="w-5 h-5 text-[#080808]/40" />
            </div>
            <p className="text-[#080808]/70 text-xs font-display font-extrabold uppercase tracking-wider mb-2">Serrures</p>
            <p className="font-display font-black text-[#080808] text-4xl lg:text-5xl tracking-tight leading-none">
              {stats.locksClosed}<span className="text-2xl text-[#080808]/50">/{stats.locksTotal}</span>
            </p>
            <p className="text-[#080808]/80 text-xs mt-2 font-bold">
              {stats.locksOpen > 0 ? `${stats.locksOpen} ouverte(s)` : 'Toutes fermées'}
            </p>
          </div>

          {/* Equipements */}
          <div className="card relative overflow-hidden">
            <div className="absolute top-3 right-3">
              <Cpu className="w-5 h-5 text-[var(--muted)] opacity-40" />
            </div>
            <p className="label-sub mb-2">Équipements</p>
            <p className="stat-num text-[var(--txt)]">
              {stats.devicesOn}<span className="text-2xl text-[var(--muted)]">/{stats.devicesTotal}</span>
            </p>
            <p className="text-[var(--txt-sub)] text-xs mt-2 font-bold">{stats.totalWatts} W actifs</p>
          </div>

          {/* Watts */}
          <div className="card relative overflow-hidden">
            <div className="absolute top-3 right-3">
              <Zap className="w-5 h-5 text-[var(--muted)] opacity-40" />
            </div>
            <p className="label-sub mb-2">Consommation</p>
            <p className="stat-num text-[#74DA00]">
              {stats.totalWatts}<span className="text-2xl font-bold text-[var(--muted)]"> W</span>
            </p>
            <p className="text-[var(--txt-sub)] text-xs mt-2 font-bold">
              {stats.meteringMode === 'MAIN_METER' ? 'Compteur armoire' : 'Somme des relais'}
            </p>
          </div>

          {/* Alertes */}
          <div className={`card relative overflow-hidden ${stats.alertsToday > 0 ? 'border-red-900/50' : ''}`}>
            <div className="absolute top-3 right-3">
              <AlertTriangle className="w-5 h-5 text-[var(--muted)] opacity-40" />
            </div>
            <p className="label-sub mb-2">Alertes</p>
            <p className={`stat-num ${stats.alertsToday > 0 ? 'text-red-500' : 'text-[var(--txt)]'}`}>
              {stats.alertsToday}
            </p>
            <p className="text-[var(--txt-sub)] text-xs mt-2 font-bold">
              {stats.alertsToday === 0 ? 'Aucun incident' : "Accès suspects aujourd'hui"}
            </p>
          </div>
        </div>

        {/* Main grid */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">

          {/* Locks panel */}
          <div className="lg:col-span-3 card" style={{ borderRadius: '1.5rem 0.5rem 1.5rem 0.5rem' }}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display font-extrabold text-[var(--txt)] text-lg">Serrures iLOQ</h2>
              <a href="/locks" className="btn-outline-lime text-xs px-3 py-1">
                Audit trail <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
            <div className="space-y-2.5">
              {locks.map(lock => (
                <div key={lock.id} className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[var(--surface2)] hover:border hover:border-[#74DA00]/20 transition">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                    lock.status === 'closed' ? 'bg-[#74DA00] text-[#080808] shadow-sm' : 'bg-red-500 text-white shadow-sm'}`}>
                    <Lock className="w-5 h-5" strokeWidth={2.5} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-extrabold text-[var(--txt)] truncate font-display">{lock.name}</p>
                    <p className="text-xs text-[var(--txt-sub)] font-bold truncate">{lock.location}</p>
                  </div>
                  <span className={`pill ${lock.status === 'closed' ? 'pill-lime' : 'pill-red'}`}>
                    {lock.status === 'closed' ? 'Fermé' : 'Ouvert'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Activity feed */}
          <div className="lg:col-span-2 card" style={{ borderRadius: '0.5rem 1.5rem 0.5rem 1.5rem' }}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display font-extrabold text-[var(--txt)] text-lg">Activité récente</h2>
              <div className="w-2.5 h-2.5 rounded-full bg-[#74DA00] pulse-lime" />
            </div>
            <div className="overflow-y-auto max-h-72">
              {allEvents.length === 0
                ? <p className="text-[var(--txt-sub)] text-xs font-bold text-center py-8">Aucun événement</p>
                : allEvents.map(ev => <EventRow key={ev.id} event={ev} />)
              }
            </div>
          </div>
        </div>

        {/* Devices + Automations */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

          {/* Devices */}
          <div className="card" style={{ borderRadius: '0.5rem 1.5rem 0.5rem 1.5rem' }}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display font-extrabold text-[var(--txt)] text-lg">Équipements</h2>
              <a href="/devices" className="btn-outline-lime text-xs px-3 py-1">
                Contrôler <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
            <div className="space-y-2">
              {devices.slice(0, 5).map(dev => (
                <div key={dev.id} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-[var(--surface2)] transition">
                  <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${dev.isOn ? 'bg-[#74DA00] pulse-lime' : 'bg-[var(--border)]'}`} />
                  <span className="text-sm font-bold text-[var(--txt)] flex-1 truncate">{dev.name}</span>
                  {dev.isOn && <span className="text-xs text-[#74DA00] font-display font-extrabold bg-[#080808] px-2 py-0.5 rounded-md border border-[#74DA00]/30">{Math.round(dev.wattsCurrent)}W</span>}
                  <span className={`text-xs font-display font-extrabold ${dev.isOn ? 'text-[#74DA00]' : 'text-[var(--muted)]'}`}>
                    {dev.isOn ? 'ON' : 'OFF'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Automations */}
          <div className="card" style={{ borderRadius: '1.5rem 0.5rem 1.5rem 0.5rem' }}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display font-extrabold text-[var(--txt)] text-lg">Automatisations</h2>
              <a href="/automation" className="btn-outline-lime text-xs px-3 py-1">
                Voir tout <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
            {recentExecutions.length === 0
              ? <p className="text-[var(--txt-sub)] text-xs font-bold text-center py-8">Aucune exécution</p>
              : <div className="space-y-2">
                  {recentExecutions.map(ex => (
                    <div key={ex.id} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-[var(--surface2)] transition">
                      {ex.success
                        ? <CheckCircle className="w-4 h-4 text-[#74DA00] shrink-0" />
                        : <XCircle    className="w-4 h-4 text-red-400 shrink-0" />}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-[var(--txt)] truncate">{ex.rule?.name}</p>
                        <p className="text-xs text-[var(--txt-sub)] font-bold">
                          {new Date(ex.triggeredAt).toLocaleString('fr-FR')}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
            }
          </div>
        </div>
      </div>
    </div>
  );
}
