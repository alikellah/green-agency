/**
 * Facturation électrique par tranches (MAD) + cycles de facturation.
 *
 * Grille par défaut : Basse Tension (ONEE / régies) — prix en MAD TTC par kWh.
 *   • Consommation ≤ seuil sélectif (150 kWh / cycle) : facturation PROGRESSIVE
 *     (chaque tranche est facturée à son propre prix).
 *   • Consommation  > seuil sélectif : facturation SÉLECTIVE
 *     (le prix de la tranche où se situe la consommation totale s'applique à TOUTE la consommation).
 * La grille et le seuil sont modifiables par agence (modèle EnergyTariff).
 */

const CURRENCY = 'MAD';

const DEFAULT_TRANCHES = [
  { upTo: 100,  rate: 0.9010 },
  { upTo: 150,  rate: 1.0732 },
  { upTo: 200,  rate: 1.0732 },
  { upTo: 300,  rate: 1.1676 },
  { upTo: 500,  rate: 1.3817 },
  { upTo: null, rate: 1.5958 },
];
const DEFAULT_THRESHOLD = 150;

function clampBillingDay(day) {
  const d = parseInt(day, 10);
  if (!Number.isFinite(d)) return 1;
  return Math.min(28, Math.max(1, d));
}

/** Valide / normalise une grille de tranches. Retourne null si invalide. */
function normalizeTranches(input) {
  if (!Array.isArray(input) || input.length === 0) return null;
  const out = [];
  let prev = 0;
  for (let i = 0; i < input.length; i++) {
    const rate = Number(input[i]?.rate);
    const last = i === input.length - 1;
    const upTo = last ? null : Number(input[i]?.upTo);
    if (!Number.isFinite(rate) || rate < 0) return null;
    if (!last && (!Number.isFinite(upTo) || upTo <= prev)) return null;
    out.push({ upTo, rate: Math.round(rate * 10000) / 10000 });
    if (!last) prev = upTo;
  }
  return out;
}

/** Charge la config d'une agence (valeurs par défaut si absente). */
function resolveConfig(row) {
  let tranches = null;
  let meteringMode = 'DEVICES_SUM'; // 'DEVICES_SUM' | 'MAIN_METER'
  let mainMeterDeviceId = null;

  if (row?.tranchesJson) {
    try {
      const parsed = JSON.parse(row.tranchesJson);
      if (Array.isArray(parsed)) {
        tranches = normalizeTranches(parsed);
      } else if (parsed && typeof parsed === 'object') {
        tranches = normalizeTranches(parsed.tranches);
        if (parsed.meteringMode === 'MAIN_METER' || parsed.meteringMode === 'DEVICES_SUM') {
          meteringMode = parsed.meteringMode;
        }
        if (typeof parsed.mainMeterDeviceId === 'string' || parsed.mainMeterDeviceId === null) {
          mainMeterDeviceId = parsed.mainMeterDeviceId;
        }
      }
    } catch { tranches = null; }
  }

  // Si des colonnes explicites existent sur row (migration future), elles priment
  if (row?.meteringMode) meteringMode = row.meteringMode;
  if (row?.mainMeterDeviceId) mainMeterDeviceId = row.mainMeterDeviceId;

  return {
    currency: CURRENCY,
    billingDay: clampBillingDay(row?.billingDay ?? 1),
    selectiveThreshold: Number.isFinite(row?.selectiveThreshold) ? row.selectiveThreshold : DEFAULT_THRESHOLD,
    tranches: tranches || DEFAULT_TRANCHES,
    meteringMode,
    mainMeterDeviceId,
  };
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Calcule le coût d'une consommation (kWh) sur un cycle. */
function computeCost(kwh, cfg) {
  const { tranches, selectiveThreshold } = cfg;
  const lines = [];
  let total = 0;
  const consumption = Math.max(0, kwh);

  // Bornes basses de chaque tranche
  const bounds = tranches.map((t, i) => ({ from: i === 0 ? 0 : tranches[i - 1].upTo, to: t.upTo, rate: t.rate }));

  if (consumption > selectiveThreshold) {
    // Sélectif : un seul prix pour toute la consommation
    const tr = bounds.find((b) => b.to === null || consumption <= b.to) || bounds[bounds.length - 1];
    const amount = consumption * tr.rate;
    lines.push({ from: tr.from, to: tr.to, kwh: consumption, rate: tr.rate, amount: round2(amount), selective: true });
    total = amount;
  } else {
    // Progressif : chaque tranche à son prix
    for (const b of bounds) {
      if (consumption <= b.from) break;
      const upper = b.to === null ? consumption : Math.min(consumption, b.to);
      const part = upper - b.from;
      if (part <= 0) continue;
      const amount = part * b.rate;
      lines.push({ from: b.from, to: b.to, kwh: part, rate: b.rate, amount: round2(amount), selective: false });
      total += amount;
    }
  }
  return { kwh: consumption, total: round2(total), lines, mode: consumption > selectiveThreshold ? 'selective' : 'progressive' };
}

/**
 * Bornes du cycle de facturation courant, du précédent et du suivant.
 * Le cycle démarre le `billingDay` à 00:00 (heure locale du serveur).
 */
function cycleBounds(billingDay, ref = new Date()) {
  const day = clampBillingDay(billingDay);
  let y = ref.getFullYear();
  let m = ref.getMonth();
  if (ref.getDate() < day) m -= 1;
  const start = new Date(y, m, day, 0, 0, 0, 0);
  const end = new Date(y, m + 1, day, 0, 0, 0, 0);
  const prevStart = new Date(y, m - 1, day, 0, 0, 0, 0);
  return { start, end, prevStart, prevEnd: start };
}

module.exports = {
  CURRENCY, DEFAULT_TRANCHES, DEFAULT_THRESHOLD,
  clampBillingDay, normalizeTranches, resolveConfig, computeCost, cycleBounds, round2,
};
