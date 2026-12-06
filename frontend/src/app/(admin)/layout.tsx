'use client';
import { useAuth } from '@/lib/auth-context';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import Sidebar from '@/components/Sidebar';
import { ShieldAlert } from 'lucide-react';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  // Loading state
  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]">
        <div className="w-10 h-10 border-3 border-[#74DA00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // ── SECURITY WALL : accès refusé si pas AZURE_ADMIN ─────
  if (user.role !== 'AZURE_ADMIN') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#080808]">
        <div className="text-center max-w-sm px-6">
          <div className="w-16 h-16 rounded-2xl bg-red-950/40 border border-red-900/50 flex items-center justify-center mx-auto mb-6">
            <ShieldAlert className="w-8 h-8 text-red-400" />
          </div>
          <h1 className="font-display font-black text-white text-2xl tracking-tight mb-3">
            Accès Restreint
          </h1>
          <p className="text-[#94A3B8] text-sm font-['Poppins'] leading-relaxed mb-6">
            Cet espace est réservé exclusivement aux techniciens et administrateurs
            <strong className="text-white"> Azure Group</strong>.<br />
            Votre compte n'a pas les droits nécessaires.
          </p>
          <button
            onClick={() => router.push('/dashboard')}
            className="btn-lime px-6 py-2.5 font-['Poppins'] font-bold text-sm">
            Retour au Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[var(--bg)]">
      <Sidebar />
      <main className="flex-1 min-w-0 md:pt-0 pt-14">
        {children}
      </main>
    </div>
  );
}
