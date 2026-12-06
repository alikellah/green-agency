'use client';
import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { AlertCircle, Eye, EyeOff, ArrowRight, Activity } from 'lucide-react';
import Image from 'next/image';

export default function LoginPage() {
  const { login } = useAuth();
  const [email,    setEmail]    = useState('admin@greenagency.ma');
  const [password, setPassword] = useState('admin1234');
  const [show,     setShow]     = useState(false);
  const [error,    setError]    = useState('');
  const [loading,  setLoading]  = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Veuillez renseigner votre email et mot de passe');
      return;
    }
    if (cleanEmail.length > 120 || password.length > 128) {
      setError('Identifiants invalides');
      return;
    }
    setError(''); setLoading(true);
    try { await login(cleanEmail, password); }
    catch (err: any) { setError(err.message || 'Identifiants invalides'); }
    finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] flex overflow-hidden relative">

      {/* Left panel */}
      <div className="hidden lg:flex flex-col justify-between w-1/2 p-14 border-r border-[var(--border)] bg-[var(--surface)] relative">

        {/* Logo Green Agency */}
        <div className="flex items-center gap-3">
          <img
            src="/logo-black-green.svg"
            alt="Green Agency"
            className="h-[115px] 2xl:h-[144px] w-auto object-contain select-none"
          />
        </div>

        {/* Headline & Telemetry */}
        <div className="my-auto py-8">

          <h1 className="font-['Poppins'] font-bold text-[var(--txt)] text-3xl xl:text-4xl leading-tight mb-6">
            SUPERVISION <span className="text-[#74DA00]">INTELLIGENTE.</span>
          </h1>

          <p className="text-[var(--txt-sub)] text-sm font-['Poppins'] leading-relaxed max-w-md mb-10">
            Supervision temps réel, contrôle automatisé des équipements et gestion sécurisée des accès pour les agences bancaires.
          </p>

          {/* Telemetry Card — stacked horizontal rows */}
          <div className="p-5 bg-[var(--surface)] border border-[var(--border)] rounded-2xl max-w-md shadow-xl mb-10">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#74DA00]" />
                <span className="text-xs font-['Poppins'] font-bold text-[var(--txt)] uppercase tracking-wider">Télémétrie Directe</span>
              </div>
              <span className="text-[10px] font-['Poppins'] text-[#74DA00] bg-[#74DA00]/10 px-2 py-0.5 rounded border border-[#74DA00]/30 font-bold">TEMPS RÉEL</span>
            </div>

            {/* Each metric as a full horizontal row */}
            <div className="flex flex-col gap-2">
              {[
                { value: '-35%',    label: 'Réduction de consommation énergétique',  color: '#74DA00' },
                { value: '30s',     label: 'Synchronisation des accès',               color: 'var(--txt)' },
                { value: '<100ms',  label: 'Latence commande équipements LAN',        color: 'var(--txt)' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="flex items-center justify-between px-4 py-3 bg-[var(--surface2)] rounded-xl border border-[var(--border)]"
                >
                  <span className="text-[13px] font-['Poppins'] text-[var(--muted)]">{stat.label}</span>
                  <span
                    className="text-xl font-black font-display ml-4 shrink-0"
                    style={{ color: stat.color }}
                  >
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs font-['Poppins'] text-[#64748B]">
          <span>Azure Group · 2026</span>
          <span className="text-[#74DA00]/60">v1.2.0-PROD</span>
        </div>
      </div>

      {/* Right panel — Form */}
      <div className="flex-1 flex items-center justify-center p-8 lg:p-14 bg-[var(--bg)]">
        <div className="w-full max-w-sm anim-up">

          {/* Mobile logo */}
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <img
              src="/logo-black-green.svg"
              alt="Green Agency"
              className="h-[72px] w-auto object-contain select-none"
            />
          </div>

          <h2 className="font-display font-black text-[var(--txt)] text-3xl tracking-tight mb-1">Connexion</h2>
          <p className="text-[var(--muted)] text-sm font-['Poppins'] mb-8">Accédez au centre de contrôle de l'agence</p>

          {error && (
            <div className="flex items-center gap-2 bg-red-950/40 border border-red-900/50 text-red-400 text-sm font-['Poppins'] font-bold px-4 py-3 rounded-xl mb-5">
              <AlertCircle className="w-4 h-4 shrink-0" /> {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[var(--muted)] text-xs font-['Poppins'] font-bold mb-2 uppercase tracking-wider">Identifiant / Email</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                maxLength={120}
                autoComplete="username"
                spellCheck={false}
                className="field font-['Poppins']"
                placeholder="admin@greenagency.ma"
                required
              />
            </div>
            <div>
              <label className="block text-[var(--muted)] text-xs font-['Poppins'] font-bold mb-2 uppercase tracking-wider">Mot de passe</label>
              <div className="relative">
                <input
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  maxLength={128}
                  autoComplete="current-password"
                  className="field pr-12 font-mono"
                  placeholder="••••••••"
                  required
                />
                <button type="button" onClick={() => setShow(!show)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--txt)] transition">
                  {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading}
              className="btn-lime w-full py-3.5 flex items-center justify-center gap-2 disabled:opacity-50 mt-3 shadow-lg shadow-[#74DA00]/15 font-['Poppins']">
              {loading
                ? <div className="w-4 h-4 border-2 border-[#080808] border-t-transparent rounded-full animate-spin" />
                : <><span>Entrer dans la plateforme</span><ArrowRight className="w-4 h-4" /></>
              }
            </button>
          </form>

          {/* Demo accounts */}
          <div className="mt-8 pt-6 border-t border-[var(--border)]">
            <p className="text-[var(--muted)] text-xs font-['Poppins'] font-bold uppercase tracking-wider mb-3">Comptes de démonstration</p>
            <div className="space-y-2.5">
              {[
                { label: 'Admin (Technique & Configuration)', email: 'admin@greenagency.ma', pass: 'admin1234' },
                { label: 'Manager (Directeur d\'agence)', email: 'manager@banque.ma', pass: 'manager1234' },
              ].map(acc => (
                <button key={acc.label}
                  onClick={() => { setEmail(acc.email); setPassword(acc.pass); }}
                  className="w-full flex items-center justify-between px-4 py-3 bg-[var(--surface)] hover:bg-[var(--surface2)] border border-[var(--border)] hover:border-[#74DA00]/40 rounded-xl transition text-left group">
                  <div>
                    <p className="text-xs font-bold text-[var(--txt)] font-['Poppins'] group-hover:text-[#74DA00] transition">{acc.label}</p>
                    <p className="text-[11px] text-[var(--muted)] font-['Poppins'] mt-0.5">{acc.email}</p>
                  </div>
                  <span className="text-xs text-[var(--txt-sub)] font-mono font-bold">{acc.pass}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
