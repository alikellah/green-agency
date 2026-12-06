'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  getEnergySummary, EnergySummary,
  getBilling, getEnergyConfig, saveEnergyConfig, getEnergyHistory,
  getAdminTenants, Agency
} from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';
import { Zap, Calendar, TrendingDown, TrendingUp, History, Info, Save, Gauge, Layers, CheckCircle2 } from 'lucide-react';

const PALETTE = ['#74DA00', '#94A3B8', '#64748B', '#62B800', '#CBD5E1', '#475569'];

export default function EnergyPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'AZURE_ADMIN';

  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [selectedAgencyId, setSelectedAgencyId] = useState<string>('');

  // Données de facturation par tranches
  const [billing, setBilling] = useState<any>(null);
  const [historyCycles, setHistoryCycles] = useState<any[]>([]);
  const [billingDay, setBillingDay] = useState<number>(1);
  const [savingDay, setSavingDay] = useState(false);
  const [daySavedMsg, setDaySavedMsg] = useState(false);

  // Méthode de suivi (Somme des relais vs Compteur digital armoire)
  const [meteringMode, setMeteringMode] = useState<'DEVICES_SUM' | 'MAIN_METER'>('DEVICES_SUM');
  const [mainMeterDeviceId, setMainMeterDeviceId] = useState<string>('');
  const [savingMethod, setSavingMethod] = useState(false);
  const [methodSavedMsg, setMethodSavedMsg] = useState(false);

  // Données télémétrie en direct
  const [summary, setSummary] = useState<EnergySummary | null>(null);
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day');
  const [loading, setLoading] = useState(true);

  // Charger la liste des agences pour l'admin
  useEffect(() => {
    if (isAdmin) {
      getAdminTenants().then(res => {
        setAgencies(res);
        if (res.length > 0 && !selectedAgencyId) {
          setSelectedAgencyId(res[0].id);
        }
      });
    }
  }, [isAdmin, selectedAgencyId]);

  const activeAgencyId = isAdmin ? selectedAgencyId : user?.agencyId;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [billingData, histData, sumData] = await Promise.all([
        getBilling(activeAgencyId || undefined),
        getEnergyHistory(activeAgencyId || undefined, 6),
        getEnergySummary(activeAgencyId || 'agency-pilote-001', period),
      ]);
      setBilling(billingData);
      setBillingDay(billingData?.config?.billingDay || 1);
      setMeteringMode(billingData?.config?.meteringMode || 'DEVICES_SUM');
      setMainMeterDeviceId(billingData?.config?.mainMeterDeviceId || '');
      setHistoryCycles(histData?.cycles || []);
      setSummary(sumData);
    } catch (e) {
      console.error('Erreur chargement énergie:', e);
    } finally {
      setLoading(false);
    }
  }, [activeAgencyId, period]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleSaveBillingDay() {
    setSavingDay(true);
    try {
      await saveEnergyConfig({ billingDay }, activeAgencyId || undefined);
      setDaySavedMsg(true);
      setTimeout(() => setDaySavedMsg(false), 3000);
      await loadData();
    } catch (e: any) {
      alert(e.message || 'Erreur enregistrement');
    } finally {
      setSavingDay(false);
    }
  }

  async function handleSaveMetering(newMode: 'DEVICES_SUM' | 'MAIN_METER', newMeterId?: string) {
    setSavingMethod(true);
    try {
      const meterId = newMeterId !== undefined ? newMeterId : mainMeterDeviceId;
      await saveEnergyConfig({
        meteringMode: newMode,
        mainMeterDeviceId: meterId,
      }, activeAgencyId || undefined);
      setMeteringMode(newMode);
      if (newMeterId !== undefined) setMainMeterDeviceId(newMeterId);
      setMethodSavedMsg(true);
      setTimeout(() => setMethodSavedMsg(false), 3000);
      await loadData();
    } catch (e: any) {
      alert(e.message || 'Erreur enregistrement de la méthode');
    } finally {
      setSavingMethod(false);
    }
  }

  const chartData = (() => {
    if (!summary?.devices[0]?.records) return [];
    return summary.devices[0].records.map((r, i) => {
      const pt: any = {
        t: new Date(r.recordedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      };
      summary.devices.forEach(dev => {
        if (dev.records[i]) pt[dev.deviceName] = Math.round(dev.records[i].watts);
      });
      return pt;
    });
  })();

  const PLABELS = { day: "Aujourd'hui", week: 'Semaine', month: 'Mois' } as const;

  return (
    <div className="relative min-h-screen bg-[var(--bg)]">
      <div className="relative z-10 p-6 lg:p-8 max-w-7xl mx-auto anim-up">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-8">
          <div>
            <p className="label-sub mb-1">Supervision Énergétique</p>
            <h1 className="font-display font-black text-[var(--txt)] text-3xl lg:text-4xl tracking-tight">
              Consommation & Facturation (MAD)
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isAdmin && agencies.length > 0 && (
              <select
                value={selectedAgencyId}
                onChange={(e) => setSelectedAgencyId(e.target.value)}
                className="bg-[var(--surface)] text-[var(--txt)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs font-bold font-display"
              >
                {agencies.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            )}

            <div className="flex gap-2">
              {(['day', 'week', 'month'] as const).map(p => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={`px-4 py-1.5 rounded-full text-xs font-display font-bold transition border ${
                    period === p
                      ? 'bg-[#74DA00] text-[#080808] border-[#74DA00] shadow-sm'
                      : 'bg-[var(--surface)] text-[var(--txt-sub)] border-[var(--border)] hover:border-[#74DA00]/40'
                  }`}
                >
                  {PLABELS[p]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Section Méthode de suivi de consommation (Somme des relais vs Compteur intelligent Shelly) */}
        <div className="card mb-6 border border-[var(--border)] bg-[var(--surface)] p-6 rounded-2xl shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#74DA00]/10 text-[#74DA00] flex items-center justify-center shrink-0">
                <Gauge className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display font-bold text-base text-[var(--txt)]">
                    Méthode de suivi de la consommation
                  </h3>
                  <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-[#74DA00]/15 text-[#74DA00] border border-[#74DA00]/30 uppercase tracking-wide">
                    {meteringMode === 'MAIN_METER' ? '2. Compteur digital' : '1. Somme des relais'}
                  </span>
                </div>
                <p className="text-xs text-[var(--txt-sub)] font-medium mt-0.5">
                  Choisissez la source utilisée pour la mesure globale (kWh) et le calcul des tranches ONEE.
                </p>
              </div>
            </div>

            {methodSavedMsg && (
              <span className="text-xs text-[#74DA00] font-bold">
                ✓ Méthode mise à jour avec succès !
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Méthode 1: Somme des modules relais Shelly */}
            <div
              onClick={() => handleSaveMetering('DEVICES_SUM')}
              className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                meteringMode === 'DEVICES_SUM'
                  ? 'bg-[#74DA00]/10 border-[#74DA00] shadow-sm'
                  : 'bg-[var(--surface2)] border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  meteringMode === 'DEVICES_SUM' ? 'bg-[#74DA00] text-[#080808]' : 'bg-[var(--surface)] text-[var(--txt-sub)]'
                }`}>
                  <Layers className="w-4 h-4" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display font-bold text-sm text-[var(--txt)]">
                      1. Somme des relais Shelly
                    </h4>
                    {meteringMode === 'DEVICES_SUM' && (
                      <CheckCircle2 className="w-4 h-4 text-[#74DA00]" />
                    )}
                  </div>
                  <p className="text-xs text-[var(--txt-sub)] mt-1 leading-relaxed">
                    Additionne la puissance et la consommation de chaque module relais connecté de l'agence.
                  </p>
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-[var(--border)] flex justify-between items-center text-[11px] text-[var(--muted)]">
                <span>Modules individuels</span>
                <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] uppercase ${
                  meteringMode === 'DEVICES_SUM' ? 'bg-[#74DA00] text-[#080808]' : 'bg-[var(--surface)] text-[var(--txt-sub)]'
                }`}>
                  {meteringMode === 'DEVICES_SUM' ? 'Mode Actif' : 'Sélectionner'}
                </span>
              </div>
            </div>

            {/* Méthode 2: Compteur intelligent armoire Shelly */}
            <div
              className={`p-4 rounded-xl border transition-all flex flex-col justify-between ${
                meteringMode === 'MAIN_METER'
                  ? 'bg-[#74DA00]/10 border-[#74DA00] shadow-sm'
                  : 'bg-[var(--surface2)] border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div>
                <div className="flex items-start gap-3 cursor-pointer" onClick={() => handleSaveMetering('MAIN_METER')}>
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    meteringMode === 'MAIN_METER' ? 'bg-[#74DA00] text-[#080808]' : 'bg-[var(--surface)] text-[var(--txt-sub)]'
                  }`}>
                    <Gauge className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <h4 className="font-display font-bold text-sm text-[var(--txt)]">
                        2. Compteur intelligent armoire
                      </h4>
                      {meteringMode === 'MAIN_METER' && (
                        <CheckCircle2 className="w-4 h-4 text-[#74DA00]" />
                      )}
                    </div>
                    <p className="text-xs text-[var(--txt-sub)] mt-1 leading-relaxed">
                      Lecture directe du compteur Shelly (EM, 3EM) dans l'armoire principale sans entrer dans les sommes.
                    </p>
                  </div>
                </div>

                {/* Dropdown choix compteur digital */}
                <div className="mt-3">
                  <label className="block text-[11px] font-bold text-[var(--txt-sub)] uppercase tracking-wider mb-1">
                    Compteur armoire sélectionné :
                  </label>
                  {billing?.config?.availableMeters && billing.config.availableMeters.length > 0 ? (
                    <select
                      value={mainMeterDeviceId || (billing?.config?.mainMeter?.id ?? '')}
                      onChange={(e) => {
                        const newId = e.target.value;
                        setMainMeterDeviceId(newId);
                        handleSaveMetering('MAIN_METER', newId);
                      }}
                      className="w-full bg-[var(--surface)] text-[var(--txt)] border border-[var(--border)] rounded-xl px-3 py-1.5 text-xs font-bold font-display"
                    >
                      {billing.config.availableMeters.map((m: any) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.location || 'Armoire'}) — {m.isOnline ? 'En ligne' : 'Hors ligne'}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-xs text-amber-500 font-medium">
                      Aucun compteur configuré. Ajoutez un module "Compteur intelligent" dans la page Équipements.
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-[var(--border)] flex justify-between items-center text-[11px] text-[var(--muted)]">
                <span>Précision compteur général</span>
                <button
                  type="button"
                  disabled={savingMethod}
                  onClick={() => handleSaveMetering('MAIN_METER')}
                  className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] uppercase ${
                    meteringMode === 'MAIN_METER' ? 'bg-[#74DA00] text-[#080808]' : 'bg-[var(--surface)] text-[var(--txt-sub)]'
                  }`}
                >
                  {meteringMode === 'MAIN_METER' ? 'Mode Actif' : 'Sélectionner'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Section Sélecteur de date de début de facturation */}
        <div className="card mb-8 border border-[var(--border)] bg-[var(--surface)] p-6 rounded-2xl shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#74DA00]/10 text-[#74DA00] flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-[var(--txt)]">
                  Date de début du cycle de facturation
                </h3>
                <p className="text-xs text-[var(--txt-sub)] font-medium">
                  Spécifiez le jour exact du mois (1 à 28) où démarre le calcul des tranches pour cette agence.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <select
                value={billingDay}
                onChange={(e) => setBillingDay(Number(e.target.value))}
                className="bg-[var(--surface2)] text-[var(--txt)] border border-[var(--border)] rounded-xl px-4 py-2 font-bold text-sm"
              >
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>Chaque {d} du mois</option>
                ))}
              </select>
              <button
                onClick={handleSaveBillingDay}
                disabled={savingDay}
                className="btn-primary py-2 px-4 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                {savingDay ? 'Enregistrement...' : 'Valider'}
              </button>
            </div>
          </div>
          {daySavedMsg && (
            <p className="text-xs text-[#74DA00] font-bold mt-3">
              ✓ Date de facturation mise à jour et recalculée avec succès !
            </p>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-10 h-10 rounded-full border-3 border-[#74DA00] border-t-transparent animate-spin" />
          </div>
        ) : (
          <>
            {/* KPI Cards — Tranches & Comparaison M-1 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
              <div className="card-lime p-5 rounded-2xl">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-[#080808]/70 text-xs font-display font-bold uppercase tracking-wider">
                    Facture du cycle en cours
                  </p>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-[#080808]/15 text-[#080808]">
                    {meteringMode === 'MAIN_METER' ? 'Compteur armoire' : 'Somme relais'}
                  </span>
                </div>
                <p className="font-display font-black text-[#080808] text-3xl lg:text-4xl tracking-tight leading-none mb-1">
                  {(billing?.current?.cost ?? 0).toFixed(2)} <span className="text-lg">MAD</span>
                </p>
                <p className="text-[#080808]/80 text-xs font-semibold">
                  {billing?.current?.kwh?.toFixed(2) ?? 0} kWh consommés
                  {meteringMode === 'MAIN_METER' && billing?.config?.mainMeter?.name && ` (${billing.config.mainMeter.name})`}
                </p>
              </div>

              <div className="card p-5 rounded-2xl">
                <p className="label-sub mb-1">Régime tarifaire</p>
                <p className="font-display font-extrabold text-[var(--txt)] text-xl capitalize mb-1">
                  {billing?.current?.mode === 'selective' ? 'Sélectif (>150 kWh)' : 'Progressif (≤150 kWh)'}
                </p>
                <p className="text-xs text-[var(--muted)]">
                  {billing?.current?.mode === 'selective'
                    ? 'Tarif plein appliqué sur la totalité'
                    : 'Calcul par tranches progressives'}
                </p>
              </div>

              <div className="card p-5 rounded-2xl">
                <p className="label-sub mb-1">Comparaison Mois Dernier (M-1)</p>
                <div className="flex items-center gap-2 mb-1">
                  {(billing?.comparison?.costPct ?? 0) <= 0 ? (
                    <TrendingDown className="w-5 h-5 text-[#74DA00]" />
                  ) : (
                    <TrendingUp className="w-5 h-5 text-red-500" />
                  )}
                  <p className={`font-display font-black text-2xl ${(billing?.comparison?.costPct ?? 0) <= 0 ? 'text-[#74DA00]' : 'text-red-500'}`}>
                    {billing?.comparison?.costPct !== null ? `${billing?.comparison?.costPct}%` : 'N/A'}
                  </p>
                </div>
                <p className="text-xs text-[var(--muted)]">
                  Même période : {billing?.previousToDate?.cost?.toFixed(2) ?? 0} MAD ({billing?.previousToDate?.kwh?.toFixed(1) ?? 0} kWh)
                </p>
              </div>

              <div className="card p-5 rounded-2xl">
                <p className="label-sub mb-1">Projection Fin de Cycle</p>
                <p className="font-display font-black text-[var(--txt)] text-3xl mb-1">
                  {(billing?.forecast?.cost ?? 0).toFixed(0)} <span className="text-base text-[var(--muted)]">MAD</span>
                </p>
                <p className="text-xs text-[var(--muted)]">
                  Volume estimé : {billing?.forecast?.kwh?.toFixed(0) ?? 0} kWh
                </p>
              </div>
            </div>

            {/* Grille de décomposition des tranches */}
            {billing?.current?.breakdown && billing.current.breakdown.length > 0 && (
              <div className="card mb-8 p-6 rounded-2xl">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-display font-bold text-lg text-[var(--txt)]">
                    Décomposition du calcul par tranches (Facture actuelle)
                  </h3>
                  <span className="text-xs px-2.5 py-1 rounded-full bg-[var(--surface2)] font-mono text-[var(--txt-sub)]">
                    Devise : MAD
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-xs text-[var(--muted)] uppercase font-display">
                        <th className="py-2.5 text-left">Tranche (kWh)</th>
                        <th className="py-2.5 text-right">Volume consommé</th>
                        <th className="py-2.5 text-right">Prix unitaire (MAD/kWh)</th>
                        <th className="py-2.5 text-right">Montant (MAD)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {billing.current.breakdown.map((line: any, idx: number) => (
                        <tr key={idx} className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface2)] transition">
                          <td className="py-3 font-semibold text-[var(--txt)]">
                            {line.from} à {line.to !== null ? `${line.to} kWh` : '+ de kWh'}
                          </td>
                          <td className="py-3 text-right font-mono text-[var(--txt-sub)]">
                            {line.kwh.toFixed(2)} kWh
                          </td>
                          <td className="py-3 text-right font-mono text-[var(--txt-sub)]">
                            {line.rate.toFixed(4)}
                          </td>
                          <td className="py-3 text-right font-bold text-[#74DA00] font-mono">
                            {line.amount.toFixed(2)} MAD
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Section Historique des cycles passés */}
            {historyCycles.length > 0 && (
              <div className="card mb-8 p-6 rounded-2xl">
                <div className="flex items-center gap-2.5 mb-6">
                  <History className="w-5 h-5 text-[#74DA00]" />
                  <h3 className="font-display font-bold text-lg text-[var(--txt)]">
                    Historique de consommation (Cycles précédents)
                  </h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {historyCycles.map((c: any, idx: number) => (
                    <div key={idx} className="p-4 rounded-xl bg-[var(--surface2)] border border-[var(--border)]">
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-display font-bold text-sm text-[var(--txt)] capitalize">
                          {c.monthLabel}
                        </span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--surface)] text-[var(--muted)]">
                          {c.mode === 'selective' ? 'Sélectif' : 'Progressif'}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between mt-3">
                        <span className="text-xs text-[var(--muted)]">Consommation :</span>
                        <span className="font-mono font-bold text-sm text-[var(--txt)]">{c.kwh.toFixed(2)} kWh</span>
                      </div>
                      <div className="flex items-baseline justify-between mt-1">
                        <span className="text-xs text-[var(--muted)]">Montant :</span>
                        <span className="font-mono font-bold text-base text-[#74DA00]">{c.cost.toFixed(2)} MAD</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Graphique de puissance par équipement */}
            <div className="card mb-8 p-6 rounded-2xl">
              <p className="font-display font-extrabold text-[var(--txt)] text-lg mb-6">
                Puissance par équipement en direct (Watts)
              </p>
              {chartData.length === 0 ? (
                <p className="text-[var(--txt-sub)] text-sm font-bold text-center py-10">
                  Pas assez de données pour le moment
                </p>
              ) : (
                <ResponsiveContainer width="100%" height={280}>
                  <AreaChart data={chartData}>
                    <defs>
                      {summary?.devices.map((_, i) => (
                        <linearGradient key={i} id={`g${i}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={PALETTE[i % PALETTE.length]} stopOpacity={0.3} />
                          <stop offset="95%" stopColor={PALETTE[i % PALETTE.length]} stopOpacity={0} />
                        </linearGradient>
                      ))}
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.15)" />
                    <XAxis
                      dataKey="t"
                      tick={{ fontSize: 11, fill: 'currentColor', fontFamily: 'Poppins', fontWeight: 600 }}
                      tickLine={false}
                      axisLine={{ stroke: 'var(--border)' }}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: 'currentColor', fontFamily: 'Poppins', fontWeight: 600 }}
                      tickLine={false}
                      axisLine={false}
                      unit="W"
                    />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 14,
                        fontSize: 12,
                        color: 'var(--txt)',
                        fontFamily: 'Poppins',
                        fontWeight: 700,
                        boxShadow: '0 8px 30px rgba(0,0,0,0.15)',
                      }}
                      formatter={(v: any, n: any) => [`${v} W`, String(n ?? '')]}
                    />
                    <Legend
                      wrapperStyle={{
                        fontSize: 12,
                        color: 'var(--txt-sub)',
                        fontFamily: 'Montserrat',
                        fontWeight: 700,
                        paddingTop: 10,
                      }}
                    />
                    {summary?.devices.map((dev, i) => (
                      <Area
                        key={dev.deviceId}
                        type="monotone"
                        dataKey={dev.deviceName}
                        stroke={PALETTE[i % PALETTE.length]}
                        fill={`url(#g${i})`}
                        strokeWidth={2}
                        dot={false}
                      />
                    ))}
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Table par équipement */}
            <div className="card p-6 rounded-2xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
                <div>
                  <p className="font-display font-extrabold text-[var(--txt)] text-lg">
                    Détail analytique par équipement
                  </p>
                  <p className="text-xs text-[var(--txt-sub)]">
                    {meteringMode === 'MAIN_METER'
                      ? 'Consommation relevée par le compteur armoire et comparaison avec les modules individuels'
                      : 'Répartition de la consommation par module relais connecté'}
                  </p>
                </div>
                {meteringMode === 'MAIN_METER' && billing?.config?.mainMeter && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#74DA00]/15 text-[#74DA00] border border-[#74DA00]/30">
                    <Gauge className="w-3.5 h-3.5" />
                    Compteur actif : {billing.config.mainMeter.name}
                  </span>
                )}
              </div>

              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    {['Équipement', 'Emplacement', 'Consommation (kWh)', 'Coût estimé (MAD)', 'Part'].map(h => (
                      <th key={h} className={`py-3 label-sub ${h === 'Équipement' || h === 'Emplacement' ? 'text-left' : 'text-right'}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(billing?.byDevice && billing.byDevice.length > 0
                    ? billing.byDevice
                    : (summary?.devices || []).map((d: any) => ({
                        deviceId: d.deviceId,
                        name: d.deviceName,
                        location: 'Agence',
                        category: 'RELAY',
                        isMainMeter: false,
                        kwh: d.totalKwh,
                        cost: d.totalKwh * 1.15,
                        share: (summary?.grandTotalKwh ?? 0) > 0 ? (d.totalKwh / summary!.grandTotalKwh) * 100 : 0,
                      }))
                  ).map((dev: any, i: number) => {
                    return (
                      <tr key={dev.deviceId} className={`border-b border-[var(--border)] hover:bg-[var(--surface2)] transition ${dev.isMainMeter ? 'bg-[#74DA00]/5 font-bold' : ''}`}>
                        <td className="py-3.5 font-display font-bold text-[var(--txt)] flex items-center gap-2.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ background: dev.isMainMeter ? '#74DA00' : PALETTE[i % PALETTE.length] }}
                          />
                          <span>{dev.name}</span>
                          {dev.isMainMeter && (
                            <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[#74DA00]/20 text-[#74DA00] border border-[#74DA00]/40">
                              Compteur Principal
                            </span>
                          )}
                          {dev.category === 'METER' && !dev.isMainMeter && (
                            <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[var(--surface2)] text-[var(--txt-sub)] border border-[var(--border)]">
                              Compteur
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 text-xs text-[var(--txt-sub)] font-medium">{dev.location || '—'}</td>
                        <td className="py-3.5 text-right font-bold text-[var(--txt-sub)] font-mono">{dev.kwh.toFixed(3)} kWh</td>
                        <td className="py-3.5 text-right font-bold text-[#74DA00] font-mono">
                          {dev.cost.toFixed(2)} MAD
                        </td>
                        <td className="py-3.5 text-right">
                          <div className="flex items-center justify-end gap-2.5">
                            <div className="w-16 h-1.5 bg-[var(--border)] rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${Math.min(100, dev.share)}%`, background: dev.isMainMeter ? '#74DA00' : PALETTE[i % PALETTE.length] }}
                              />
                            </div>
                            <span className="text-xs font-bold text-[var(--muted)] w-10 font-mono">{dev.share.toFixed(1)}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
