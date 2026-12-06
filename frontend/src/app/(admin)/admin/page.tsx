'use client';
import { useEffect, useState } from 'react';
import { getAdminTenants, getAdminUsers, Agency, User } from '@/lib/api';
import Link from 'next/link';
import {
  Building2, Users, Cpu, ShieldAlert, CheckCircle2,
  WifiOff, AlertTriangle, ArrowRight, TrendingUp, Globe
} from 'lucide-react';

export default function AdminFleetPage() {
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [users,    setUsers]    = useState<User[]>([]);
  const [loading,  setLoading]  = useState(true);

  useEffect(() => {
    Promise.all([getAdminTenants(), getAdminUsers()])
      .then(([a, u]) => { setAgencies(a); setUsers(u); })
      .finally(() => setLoading(false));
  }, []);

  const active    = agencies.filter(a => a.isActive);
  const inactive  = agencies.filter(a => !a.isActive);
  const totalDev  = agencies.reduce((s, a) => s + (a._count?.devices || 0), 0);
  const totalLock = agencies.reduce((s, a) => s + (a._count?.locks || 0), 0);
  const needAttn  = agencies.filter(a => a.isActive && (a._count?.devices || 0) === 0);

  const KPIS = [
    { label: 'Agences actives',      value: active.length,   icon: Building2,    lime: true },
    { label: 'Utilisateurs clients', value: users.filter(u => u.role !== 'AZURE_ADMIN').length, icon: Users, lime: false },
    { label: 'Modules Shelly',       value: totalDev,         icon: Cpu,          lime: false },
    { label: 'Serrures iLOQ',        value: totalLock,        icon: ShieldAlert,  lime: false },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] p-6 lg:p-8 anim-up">
      {/* Header */}
      <div className="mb-8">
        <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#74DA00]/10 border border-[#74DA00]/30 rounded-md mb-4">
          <Globe className="w-3.5 h-3.5 text-[#74DA00]" />
          <span className="text-xs font-['Poppins'] font-bold text-[#74DA00] uppercase tracking-wider">
            Azure Group · Back-Office
          </span>
        </div>
        <h1 className="font-display font-black text-[var(--txt)] text-3xl lg:text-4xl tracking-tight">
          Fleet Dashboard
        </h1>
        <p className="text-[var(--txt-sub)] text-sm font-['Poppins'] mt-1">
          Vue globale de toutes les agences Green Agency
        </p>
      </div>

      {/* KPI Cards */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="card animate-pulse h-28" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {KPIS.map(({ label, value, icon: Icon, lime }, i) => (
            <div key={i} className={lime ? 'card-lime' : 'card'}>
              <div className="flex items-start justify-between mb-3">
                <Icon className={`w-5 h-5 ${lime ? 'text-[#080808]/60' : 'text-[var(--txt-sub)]'}`} />
              </div>
              <p className={`font-display font-black text-4xl tracking-tight ${lime ? 'text-[#080808]' : 'text-[var(--txt)]'}`}>
                {value}
              </p>
              <p className={`text-xs font-['Poppins'] font-bold mt-1 ${lime ? 'text-[#080808]/60' : 'text-[var(--txt-sub)]'}`}>
                {label}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Agences nécessitant attention */}
        <div className="lg:col-span-2 card">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-display font-bold text-[var(--txt)] text-base">Agences · Vue d'ensemble</h2>
              <p className="text-xs font-['Poppins'] text-[var(--txt-sub)] mt-0.5">{agencies.length} agence(s) enregistrée(s)</p>
            </div>
            <Link href="/admin/agences"
              className="text-xs font-['Poppins'] font-bold text-[#74DA00] hover:underline flex items-center gap-1">
              Voir tout <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {loading ? (
            <div className="space-y-2">
              {[...Array(3)].map((_, i) => <div key={i} className="h-14 bg-[var(--surface2)] rounded-xl animate-pulse" />)}
            </div>
          ) : (
            <div className="space-y-2">
              {agencies.slice(0, 6).map(agency => {
                const hasDevices = (agency._count?.devices || 0) > 0;
                const hasUsers   = (agency._count?.users   || 0) > 0;
                const ok         = agency.isActive && hasDevices && hasUsers;

                return (
                  <Link key={agency.id} href={`/admin/agences`}
                    className="flex items-center gap-4 px-4 py-3 bg-[var(--surface2)] hover:bg-[var(--surface)] border border-[var(--border)] hover:border-[#74DA00]/30 rounded-xl transition group">
                    <div className={`w-2 h-2 rounded-full shrink-0 ${agency.isActive ? 'bg-[#74DA00]' : 'bg-[var(--muted)]'}`} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-display font-bold text-[var(--txt)] truncate group-hover:text-[#74DA00] transition">
                        {agency.name}
                      </p>
                      <p className="text-[11px] font-['Poppins'] text-[var(--txt-sub)] mt-0.5">
                        {agency._count?.devices || 0} équipements · {agency._count?.locks || 0} serrures · {agency._count?.users || 0} utilisateurs
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!hasDevices && <span className="text-[10px] font-['Poppins'] font-bold text-orange-400 bg-orange-950/40 border border-orange-900/40 px-2 py-0.5 rounded">Sans matériel</span>}
                      {!hasUsers   && <span className="text-[10px] font-['Poppins'] font-bold text-red-400 bg-red-950/40 border border-red-900/40 px-2 py-0.5 rounded">Sans accès</span>}
                      {ok          && <CheckCircle2 className="w-4 h-4 text-[#74DA00]" />}
                      {!agency.isActive && <span className="text-[10px] font-['Poppins'] font-bold text-[var(--muted)]">Archivée</span>}
                    </div>
                  </Link>
                );
              })}
              {agencies.length === 0 && (
                <p className="text-center text-sm font-['Poppins'] text-[var(--txt-sub)] py-8">
                  Aucune agence. <Link href="/admin/agences" className="text-[#74DA00] hover:underline">Créez la première →</Link>
                </p>
              )}
            </div>
          )}
        </div>

        {/* Raccourcis Admin */}
        <div className="space-y-4">
          <div className="card">
            <h2 className="font-display font-bold text-[var(--txt)] text-base mb-4">Actions rapides</h2>
            <div className="space-y-2">
              {[
                { href: '/admin/agences',      icon: Building2,   label: 'Nouvelle agence',       sub: 'Provisionner un tenant' },
                { href: '/admin/utilisateurs', icon: Users,       label: 'Créer un accès client', sub: 'Directeur / Manager' },
                { href: '/admin/materiel',     icon: Cpu,         label: 'Config matériel',       sub: 'Shelly Pro + iLOQ' },
              ].map(({ href, icon: Icon, label, sub }) => (
                <Link key={href} href={href}
                  className="flex items-center gap-3 px-4 py-3 bg-[var(--surface2)] hover:bg-[var(--surface)] border border-[var(--border)] hover:border-[#74DA00]/30 rounded-xl transition group">
                  <div className="w-8 h-8 rounded-lg bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center shrink-0 group-hover:bg-[#74DA00]/10 transition">
                    <Icon className="w-4 h-4 text-[var(--txt-sub)] group-hover:text-[#74DA00]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-display font-bold text-[var(--txt)] group-hover:text-[#74DA00] transition">{label}</p>
                    <p className="text-[11px] font-['Poppins'] text-[var(--txt-sub)]">{sub}</p>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--muted)] group-hover:text-[#74DA00] transition" />
                </Link>
              ))}
            </div>
          </div>

          {/* Alerte agences sans matériel */}
          {needAttn.length > 0 && (
            <div className="p-4 bg-orange-950/20 border border-orange-900/40 rounded-xl">
              <div className="flex items-center gap-2 mb-2">
                <AlertTriangle className="w-4 h-4 text-orange-400" />
                <span className="text-xs font-['Poppins'] font-bold text-orange-400 uppercase tracking-wider">Attention requise</span>
              </div>
              <p className="text-xs font-['Poppins'] text-[var(--txt-sub)]">
                {needAttn.length} agence(s) active(s) sans équipements configurés.
              </p>
              <Link href="/admin/materiel" className="text-xs font-['Poppins'] font-bold text-orange-400 hover:underline mt-1 block">
                Configurer le matériel →
              </Link>
            </div>
          )}

          {/* Stat rapide */}
          <div className="card">
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="w-4 h-4 text-[#74DA00]" />
              <span className="text-xs font-['Poppins'] font-bold text-[var(--txt-sub)] uppercase tracking-wider">Déploiement</span>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-['Poppins'] text-[var(--txt-sub)]">Agences actives</span>
                <span className="text-xs font-display font-bold text-[#74DA00]">{active.length} / {agencies.length}</span>
              </div>
              <div className="w-full h-1.5 bg-[var(--surface2)] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#74DA00] rounded-full transition-all duration-500"
                  style={{ width: agencies.length ? `${(active.length / agencies.length) * 100}%` : '0%' }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
