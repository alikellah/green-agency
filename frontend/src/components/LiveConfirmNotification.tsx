'use client';
import { useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { confirmLockStatus } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Key, CheckCircle, XCircle, X } from 'lucide-react';

const WS_URL = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000';

interface PendingAccess {
  lockId: string;
  lockName: string;
  userName: string;
  detectedEvent: string;
}

export default function LiveConfirmNotification() {
  const { user } = useAuth();
  const [pending, setPending] = useState<PendingAccess | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    const agencyId = user.agencyId || 'agency-pilote-001';
    const s: Socket = io(WS_URL, { transports: ['websocket'] });
    s.emit('join:agency', agencyId);

    s.on('lock:confirm_needed', (payload: any) => {
      if (payload?.lockId) {
        setPending(payload);
      }
    });

    return () => {
      s.disconnect();
    };
  }, [user]);

  async function handleConfirm(status: 'open' | 'closed') {
    if (!pending || loading) return;
    setLoading(true);
    try {
      await confirmLockStatus(pending.lockId, status);
      setPending(null);
    } catch (e: any) {
      console.error('Erreur confirmation lock:', e);
    } finally {
      setLoading(false);
    }
  }

  if (!pending) return null;

  return (
    <div className="fixed top-4 right-4 z-50 max-w-md w-full bg-[var(--surface)] border border-[#74DA00]/40 rounded-2xl shadow-2xl p-4.5 animate-in fade-in slide-in-from-top-4 duration-300">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#74DA00] flex items-center justify-center shrink-0 text-[#080808]">
            <Key className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-display font-black text-sm text-[var(--txt)]">
              Accès Détecté : {pending.lockName}
            </h4>
            <p className="text-xs text-[var(--txt-sub)] font-medium">
              Passage de <span className="font-bold text-[var(--txt)]">{pending.userName}</span>. Confirmez l&apos;action pour lancer les scénarios :
            </p>
          </div>
        </div>
        <button
          onClick={() => setPending(null)}
          className="text-[var(--muted)] hover:text-[var(--txt)] transition-colors p-1"
          aria-label="Fermer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-2.5 mt-3.5">
        <button
          onClick={() => handleConfirm('open')}
          disabled={loading}
          className="flex-1 py-2 px-3 rounded-xl bg-[#74DA00] hover:bg-[#68c500] text-[#080808] font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm"
        >
          <CheckCircle className="w-4 h-4" />
          Ouverture (Scénario)
        </button>
        <button
          onClick={() => handleConfirm('closed')}
          disabled={loading}
          className="flex-1 py-2 px-3 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface)] text-[var(--txt)] border border-[var(--border)] font-bold text-xs flex items-center justify-center gap-1.5 transition-all"
        >
          <XCircle className="w-4 h-4" />
          Fermeture (Scénario)
        </button>
      </div>
    </div>
  );
}
