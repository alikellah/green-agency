'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { LayoutDashboard, Lock, Cpu, Zap, Settings2, LogOut, Sun, Moon, Menu, X, Shield, Building2, Users, Wrench, Globe } from 'lucide-react';
import { useState, useEffect } from 'react';

const NAV = [
  { href: '/dashboard',  icon: LayoutDashboard, label: 'Dashboard'    },
  { href: '/locks',      icon: Lock,            label: 'Serrures iLOQ'},
  { href: '/devices',    icon: Cpu,             label: 'Équipements'  },
  { href: '/automation', icon: Settings2,       label: 'Scénarios'    },
  { href: '/energy',     icon: Zap,             label: 'Énergie & Coût'},
];

const ADMIN_NAV = [
  { href: '/admin',              icon: Globe,      label: 'Fleet Dashboard' },
  { href: '/admin/agences',      icon: Building2,  label: 'Agences'         },
  { href: '/admin/utilisateurs', icon: Users,      label: 'Accès Clients'   },
  { href: '/admin/materiel',     icon: Wrench,     label: 'Matériel'        },
  { href: '/admin/iloq',         icon: Lock,       label: 'iLOQ — Serrures' },
];

export default function Sidebar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const [open,  setOpen]  = useState(false);
  const [darkTheme, setDarkTheme] = useState(false);

  useEffect(() => {
    document.documentElement.className = darkTheme ? 'dark' : '';
  }, [darkTheme]);

  const Links = () => (
    <nav className="flex-1 px-3.5 py-4 space-y-1.5 overflow-y-auto">
      {NAV.map(({ href, icon: Icon, label }) => {
        const active = pathname === href || pathname.startsWith(href + '/');
        return (
          <Link key={href} href={href} onClick={() => setOpen(false)}
            className={`nav-link ${active ? 'active' : ''}`}>
            <Icon className="w-4 h-4 shrink-0" />
            <span className="flex-1 font-bold">{label}</span>
            {active && <span className="w-2 h-2 rounded-full bg-[#080808] shrink-0" />}
          </Link>
        );
      })}

      {/* Section Administration — AZURE_ADMIN uniquement */}
      {user?.role === 'AZURE_ADMIN' && (
        <>
          <div className="pt-4 pb-2">
            <div className="flex items-center gap-2 px-2">
              <div className="flex-1 h-px bg-[var(--border)]" />
              <span className="text-[9px] font-['Poppins'] font-black text-[#74DA00] uppercase tracking-widest bg-[#74DA00]/10 px-2 py-0.5 rounded border border-[#74DA00]/30">
                Azure Group
              </span>
              <div className="flex-1 h-px bg-[var(--border)]" />
            </div>
          </div>
          {ADMIN_NAV.map(({ href, icon: Icon, label }) => {
            const active = pathname === href || pathname.startsWith(href + '/');
            return (
              <Link key={href} href={href} onClick={() => setOpen(false)}
                className={`nav-link ${active ? 'bg-[#74DA00]/15 text-[#74DA00] border border-[#74DA00]/20' : ''}`}>
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 font-bold">{label}</span>
                {active && <span className="w-2 h-2 rounded-full bg-[#74DA00] shrink-0" />}
              </Link>
            );
          })}
        </>
      )}
    </nav>
  );

  const Bottom = () => (
    <div className="px-3.5 pb-6 space-y-3">
      {/* Theme toggle — Clean rotating button */}
      <div className="flex items-center justify-between px-3 py-2 bg-[var(--surface2)] rounded-xl border border-[var(--border)]">
        <span className="text-xs font-bold text-[var(--txt-sub)]">Thème</span>
        <button
          onClick={() => setDarkTheme(p => !p)}
          title={darkTheme ? 'Basculer en Mode Clair' : 'Basculer en Mode Sombre'}
          className="p-2 rounded-lg bg-[var(--surface)] text-[var(--txt)] hover:text-[#74DA00] transition-all duration-250 ease-in-out hover:scale-110 active:rotate-180">
          {darkTheme ? (
            <Sun className="w-4 h-4 text-yellow-500 transition-transform duration-250 ease-in-out" />
          ) : (
            <Moon className="w-4 h-4 text-indigo-500 transition-transform duration-250 ease-in-out" />
          )}
        </button>
      </div>

      {/* User */}
      <div className="flex items-center gap-3 px-3 py-2.5 bg-[var(--surface2)] rounded-xl border border-[var(--border)]">
        <div className="w-8 h-8 rounded-lg bg-[#74DA00] flex items-center justify-center text-[#080808] font-black font-display text-xs shrink-0 shadow-sm">
          {user?.name?.[0]?.toUpperCase() || 'A'}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-[var(--txt)] truncate font-display">{user?.name}</p>
          <p className="text-[10px] font-semibold text-[var(--muted)] capitalize">{user?.role}</p>
        </div>
      </div>

      <button onClick={logout} className="nav-link w-full text-red-500 font-bold hover:text-red-400 hover:bg-red-950/20 py-2">
        <LogOut className="w-4 h-4 shrink-0" />
        Déconnexion
      </button>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex flex-col w-64 shrink-0 bg-[var(--surface)] border-r border-[var(--border)] h-screen sticky top-0 transition-colors z-30">
        {/* Logo */}
        <div className="flex items-center gap-3 px-5 py-5 border-b border-[var(--border)]">
          {/* Logo Green Agency — bascule selon le thème */}
          <img
            src={!darkTheme ? '/logo-black-green.svg' : '/logo-white-green.svg'}
            alt="Green Agency"
            className="h-16 w-full object-contain select-none p-2"
          />
        </div>

        <Links />
        <Bottom />
      </aside>

      {/* Mobile top bar */}
      <div className="md:hidden fixed top-0 left-0 right-0 z-40 bg-[var(--surface)] border-b border-[var(--border)] px-5 py-3 flex items-center justify-between">
        <img
          src={!darkTheme ? '/logo-black-green.svg' : '/logo-white-green.svg'}
          alt="Green Agency"
          className="h-10 w-auto object-contain select-none"
        />
        <button onClick={() => setOpen(p => !p)} className="p-1.5 rounded-lg hover:bg-[var(--surface2)] text-[var(--txt)] transition duration-250 ease-in-out">
          {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile drawer */}
      {open && (
        <div className="md:hidden fixed inset-0 z-30 bg-black/70 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <aside className="absolute left-0 top-0 bottom-0 w-64 bg-[var(--surface)] border-r border-[var(--border)] rounded-tr-[24px] rounded-br-[24px] flex flex-col pt-16"
            onClick={e => e.stopPropagation()}>
            <Links />
            <Bottom />
          </aside>
        </div>
      )}
    </>
  );
}
