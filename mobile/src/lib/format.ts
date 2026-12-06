import { DEFAULT_TIMEZONE } from './config';
import { getLocale, translate } from './i18n';

/** "12 oct., 14:32" dans le fuseau de l'agence, selon la langue courante. */
export function formatDateTime(iso?: string | null, timeZone: string = DEFAULT_TIMEZONE): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(getLocale(), {
      timeZone,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    // Intl avec fuseau non disponible sur certains moteurs : repli sur l'heure locale du téléphone.
    return d.toLocaleString(getLocale());
  }
}

/** Date seule : "12 oct. 2026". */
export function formatDate(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(getLocale(), { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
  } catch {
    return d.toLocaleDateString(getLocale());
  }
}

/** "à l'instant", "il y a 5 min", "il y a 3 h", sinon date complète. */
export function formatRelative(iso?: string | null, timeZone: string = DEFAULT_TIMEZONE): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const diffMin = Math.round((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return translate('common.justNow');
  if (diffMin < 60) return translate('common.minAgo', { n: diffMin });
  if (diffMin < 24 * 60) return translate('common.hourAgo', { n: Math.round(diffMin / 60) });
  return formatDateTime(iso, timeZone);
}

/** 850 → "850 W", 1240 → "1,24 kW" */
export function formatWatts(watts: number | null | undefined): string {
  const w = Number.isFinite(watts as number) ? (watts as number) : 0;
  if (w >= 1000) return `${(w / 1000).toLocaleString(getLocale(), { maximumFractionDigits: 2 })} kW`;
  return `${Math.round(w)} W`;
}

/** 12.3456 → "12,35 kWh" */
export function formatKwh(kwh: number | null | undefined, digits = 2): string {
  const v = Number.isFinite(kwh as number) ? (kwh as number) : 0;
  return `${v.toLocaleString(getLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })} kWh`;
}

/** Montants en dirham marocain : 143.76 → "143,76 MAD" (devise unique de l'application). */
export function formatMAD(amount: number | null | undefined, digits = 2): string {
  const v = Number.isFinite(amount as number) ? (amount as number) : 0;
  return `${v.toLocaleString(getLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })} MAD`;
}

/** 12.34 → "+12,3 %" / "-4,0 %" ; null → "—" */
export function formatPercent(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

export const roleLabel = (role?: string | null): string => {
  if (!role) return '';
  const key = `role.${role === 'AZURE_ADMIN' ? 'AZURE_ADMIN' : 'MANAGER'}`;
  return translate(key);
};

export const categoryLabel = (category?: string | null): string =>
  translate(`category.${category && CATEGORY_META[category] ? category : 'RELAY'}`);

export const CATEGORY_META: Record<
  string,
  {
    icon:
      | 'bulb-outline'
      | 'snow-outline'
      | 'flame-outline'
      | 'albums-outline'
      | 'swap-horizontal-outline'
      | 'radio-outline'
      | 'power-outline'
      | 'shield-checkmark-outline'
      | 'speedometer-outline';
    accent?: 'lime' | 'purple';
    isCover?: boolean;
  }
> = {
  LIGHTING: { icon: 'bulb-outline', accent: 'lime' },
  HVAC: { icon: 'snow-outline', accent: 'purple' },
  HEATING: { icon: 'flame-outline', accent: 'purple' },
  SHUTTER: { icon: 'albums-outline', accent: 'purple', isCover: true },
  CURTAIN: { icon: 'swap-horizontal-outline', accent: 'purple', isCover: true },
  METER: { icon: 'speedometer-outline', accent: 'lime' },
  RELAY: { icon: 'power-outline', accent: 'lime' },
  SENSOR: { icon: 'radio-outline', accent: 'purple' },
  SECURITY: { icon: 'shield-checkmark-outline', accent: 'purple' },
};

export function isCoverDevice(category?: string | null): boolean {
  return Boolean(category && CATEGORY_META[category]?.isCover);
}
