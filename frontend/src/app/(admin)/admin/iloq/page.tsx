'use client';

/**
 * Page Admin — Gestion des serrures iLOQ
 * Accessible uniquement aux AZURE_ADMIN via le groupe de routes (admin).
 *
 * Fonctionnalités :
 *   1. Synchroniser les serrures depuis l'API iLOQ (GET /api/iloq/locks)
 *   2. Sélectionner des serrures et les affecter à une agence
 *   3. Vérifier le statut de connexion à l'API iLOQ (GET /api/iloq/health)
 */

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import {
  RefreshCw, CheckCircle, XCircle, Lock, Building2,
  ChevronRight, AlertTriangle, Wifi, WifiOff, Loader2
} from 'lucide-react';

// URL du backend — identique au reste du projet
const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

// ── Types ────────────────────────────────────────────────────────────────────
interface IloqLock {
  flockId: string;
  locationCode: string;
}

interface Agency {
  id: string;
  name: string;
  address: string;
  isActive: boolean;
}

type ApiStatus = 'idle' | 'loading' | 'ok' | 'error';

// ── Composant principal ──────────────────────────────────────────────────────
export default function AdminIloqPage() {
  const { token } = useAuth();

  // État API iLOQ
  const [apiStatus,    setApiStatus]    = useState<ApiStatus>('idle');
  const [apiDetail,    setApiDetail]    = useState('');

  // Serrures iLOQ
  const [iloqLocks,    setIloqLocks]    = useState<IloqLock[]>([]);
  const [selectedIds,  setSelectedIds]  = useState<Set<string>>(new Set());
  const [locksLoading, setLocksLoading] = useState(false);
  const [locksError,   setLocksError]   = useState('');

  // Agences disponibles
  const [agencies,     setAgencies]     = useState<Agency[]>([]);
  const [targetAgency, setTargetAgency] = useState('');

  // Affectation
  const [assigning,    setAssigning]    = useState(false);
  const [assignResult, setAssignResult] = useState<{ success: boolean; message: string } | null>(null);

  const apiHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  // ── Vérifier le statut de l'API iLOQ ──────────────────────────────────────
  async function checkApiHealth() {
    setApiStatus('loading');
    setApiDetail('');
    try {
      const res = await fetch(`${API}/api/iloq/health`, { headers: apiHeaders });
      const data = await res.json();
      if (res.ok) {
        setApiStatus('ok');
        setApiDetail(data.message ?? 'Connexion établie');
      } else {
        setApiStatus('error');
        setApiDetail(data.detail ?? data.message ?? 'Erreur inconnue');
      }
    } catch (err) {
      setApiStatus('error');
      setApiDetail('Impossible de contacter le backend');
    }
  }

  // ── Récupérer les serrures depuis iLOQ ────────────────────────────────────
  async function fetchIloqLocks() {
    setLocksLoading(true);
    setLocksError('');
    setIloqLocks([]);
    setSelectedIds(new Set());
    try {
      const res = await fetch(`${API}/api/iloq/locks`, { headers: apiHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? data.error ?? 'Erreur API');
      setIloqLocks(data.locks ?? []);
    } catch (err: any) {
      setLocksError(err.message);
    } finally {
      setLocksLoading(false);
    }
  }

  // ── Charger les agences depuis notre BDD ──────────────────────────────────
  useEffect(() => {
    async function loadAgencies() {
      try {
        const res = await fetch(`${API}/api/admin/tenants`, { headers: apiHeaders });
        const data = await res.json();
        setAgencies(Array.isArray(data) ? data : []);
        if (data.length > 0) setTargetAgency(data[0].id);
      } catch { /* silencieux */ }
    }
    if (token) loadAgencies();
  }, [token]);

  // ── Gérer la sélection des serrures ──────────────────────────────────────
  function toggleLock(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAll() {
    setSelectedIds(new Set(iloqLocks.map((l) => l.flockId)));
  }

  function deselectAll() {
    setSelectedIds(new Set());
  }

  // ── Affecter les serrures sélectionnées à l'agence cible ─────────────────
  async function assignLocks() {
    if (!targetAgency || selectedIds.size === 0) return;
    setAssigning(true);
    setAssignResult(null);

    const locksToAssign = iloqLocks
      .filter((l) => selectedIds.has(l.flockId))
      .map((l) => ({ flockId: l.flockId, name: l.locationCode }));

    try {
      const res = await fetch(`${API}/api/iloq/locks/assign`, {
        method:  'POST',
        headers: apiHeaders,
        body:    JSON.stringify({ agencyId: targetAgency, locks: locksToAssign }),
      });
      const data = await res.json();
      if (res.ok) {
        setAssignResult({
          success: true,
          message: `✅ ${data.assigned} serrure(s) affectée(s) avec succès.`,
        });
        setSelectedIds(new Set());
      } else {
        setAssignResult({ success: false, message: data.error ?? 'Erreur lors de l\'affectation' });
      }
    } catch (err: any) {
      setAssignResult({ success: false, message: err.message });
    } finally {
      setAssigning(false);
    }
  }

  // ── Rendu ─────────────────────────────────────────────────────────────────
  return (
    <div className="p-6 max-w-5xl mx-auto space-y-8">

      {/* En-tête */}
      <div>
        <h1 className="text-2xl font-display font-black text-[var(--txt)] tracking-tight">
          Gestion iLOQ
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1 font-['Poppins']">
          Synchronisez les serrures depuis l'API iLOQ v2 et affectez-les à vos agences.
        </p>
      </div>

      {/* ── Section 1 : Statut API ─────────────────────────────────────────── */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            {apiStatus === 'ok'      && <Wifi      className="w-5 h-5 text-[#74DA00]" />}
            {apiStatus === 'error'   && <WifiOff   className="w-5 h-5 text-red-500" />}
            {apiStatus === 'loading' && <Loader2   className="w-5 h-5 text-[var(--muted)] animate-spin" />}
            {apiStatus === 'idle'    && <Wifi      className="w-5 h-5 text-[var(--muted)]" />}
            <h2 className="font-bold text-[var(--txt)] font-['Poppins']">Connexion API iLOQ</h2>
          </div>
          <button
            onClick={checkApiHealth}
            disabled={apiStatus === 'loading'}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-['Poppins'] font-bold bg-[#74DA00] text-black hover:bg-[#62B800] transition disabled:opacity-50"
          >
            {apiStatus === 'loading' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Tester la connexion
          </button>
        </div>

        {apiStatus !== 'idle' && (
          <div className={`text-sm font-['Poppins'] px-4 py-3 rounded-xl border ${
            apiStatus === 'ok'
              ? 'bg-[#74DA00]/10 border-[#74DA00]/30 text-[#74DA00]'
              : apiStatus === 'error'
              ? 'bg-red-500/10 border-red-500/30 text-red-400'
              : 'bg-[var(--surface2)] border-[var(--border)] text-[var(--muted)]'
          }`}>
            {apiDetail || 'Test en cours…'}
          </div>
        )}
      </div>

      {/* ── Section 2 : Récupération des serrures ─────────────────────────── */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Lock className="w-5 h-5 text-[#74DA00]" />
            <h2 className="font-bold text-[var(--txt)] font-['Poppins']">Serrures disponibles sur iLOQ</h2>
          </div>
          <button
            onClick={fetchIloqLocks}
            disabled={locksLoading}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-['Poppins'] font-bold border border-[var(--border)] text-[var(--txt)] hover:bg-[var(--surface2)] transition disabled:opacity-50"
          >
            {locksLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Récupérer depuis iLOQ
          </button>
        </div>

        {locksError && (
          <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 text-red-400 text-sm px-4 py-3 rounded-xl mb-4">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="font-['Poppins']">{locksError}</span>
          </div>
        )}

        {iloqLocks.length > 0 && (
          <>
            {/* Barre de sélection rapide */}
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs text-[var(--muted)] font-['Poppins']">
                {selectedIds.size} / {iloqLocks.length} sélectionnée(s)
              </span>
              <div className="flex gap-2">
                <button onClick={selectAll}   className="text-xs text-[#74DA00] font-['Poppins'] hover:underline">Tout sélectionner</button>
                <span className="text-[var(--border)]">|</span>
                <button onClick={deselectAll} className="text-xs text-[var(--muted)] font-['Poppins'] hover:underline">Tout désélectionner</button>
              </div>
            </div>

            {/* Liste des serrures */}
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {iloqLocks.map((lock) => (
                <label
                  key={lock.flockId}
                  className="flex items-center gap-3 px-4 py-3 bg-[var(--surface2)] rounded-xl border border-[var(--border)] cursor-pointer hover:border-[#74DA00]/40 transition"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(lock.flockId)}
                    onChange={() => toggleLock(lock.flockId)}
                    className="w-4 h-4 accent-[#74DA00]"
                  />
                  <Lock className="w-4 h-4 text-[var(--muted)] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-[var(--txt)] font-['Poppins'] truncate">
                      {lock.locationCode}
                    </p>
                    <p className="text-xs text-[var(--muted)] font-mono">{lock.flockId}</p>
                  </div>
                </label>
              ))}
            </div>
          </>
        )}

        {!locksLoading && iloqLocks.length === 0 && !locksError && (
          <p className="text-sm text-[var(--muted)] font-['Poppins'] text-center py-6">
            Cliquez sur "Récupérer depuis iLOQ" pour charger les serrures.
          </p>
        )}
      </div>

      {/* ── Section 3 : Affectation ──────────────────────────────────────────── */}
      {iloqLocks.length > 0 && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Building2 className="w-5 h-5 text-[#74DA00]" />
            <h2 className="font-bold text-[var(--txt)] font-['Poppins']">Affecter à une agence</h2>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            {/* Sélecteur d'agence */}
            <select
              value={targetAgency}
              onChange={(e) => setTargetAgency(e.target.value)}
              className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface2)] text-[var(--txt)] text-sm font-['Poppins'] focus:outline-none focus:border-[#74DA00] transition"
            >
              <option value="">— Choisir une agence —</option>
              {agencies.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>

            {/* Bouton d'affectation */}
            <button
              onClick={assignLocks}
              disabled={assigning || selectedIds.size === 0 || !targetAgency}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-['Poppins'] font-bold text-sm bg-[#74DA00] text-black hover:bg-[#62B800] transition disabled:opacity-40"
            >
              {assigning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
              Affecter {selectedIds.size > 0 ? `(${selectedIds.size})` : ''} serrure(s)
            </button>
          </div>

          {/* Résultat de l'affectation */}
          {assignResult && (
            <div className={`flex items-start gap-2 text-sm font-['Poppins'] px-4 py-3 rounded-xl border mt-4 ${
              assignResult.success
                ? 'bg-[#74DA00]/10 border-[#74DA00]/30 text-[#74DA00]'
                : 'bg-red-500/10 border-red-500/30 text-red-400'
            }`}>
              {assignResult.success
                ? <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                : <XCircle    className="w-4 h-4 shrink-0 mt-0.5" />
              }
              {assignResult.message}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
