import { autoDiscoverBackend, getApiUrl, REQUEST_TIMEOUT_MS } from './config';
import { translate } from './i18n';

// ─── Types (alignés sur le backend Green Agency v2) ───────────────────────────
export interface Agency {
  id: string;
  name: string;
  address: string;
  timezone: string;
  isActive: boolean;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'AZURE_ADMIN' | 'MANAGER' | 'OPERATOR' | string;
  agencyId?: string | null;
  iloqPersonId?: string | null;
  agency?: { id: string; name: string } | null;
}

export interface LockEvent {
  id: string;
  lockId: string;
  userName: string;
  eventType: 'opened' | 'closed' | 'access_denied' | 'forced' | string;
  occurredAt: string;
  authorized: boolean;
  description?: string | null;
  lock?: { name: string; location: string };
}

export interface Lock {
  id: string;
  iloqId: string;
  agencyId: string;
  name: string;
  location: string;
  status: 'open' | 'closed' | 'unknown' | 'error' | string;
  lastEventAt: string | null;
  events?: LockEvent[];
}

export type DeviceCategory =
  | 'LIGHTING'
  | 'HVAC'
  | 'HEATING'
  | 'SHUTTER'
  | 'CURTAIN'
  | 'SENSOR'
  | 'RELAY'
  | 'SECURITY'
  | 'METER';

export interface Device {
  id: string;
  agencyId: string;
  name: string;
  category: DeviceCategory | string;
  location: string;
  isOn: boolean;
  powerWatts: number;
  isOnline: boolean;
  /** Champs techniques — renvoyés uniquement aux administrateurs Azure. */
  deviceId?: string | null;
  isCritical?: boolean;
  ipAddress?: string;
  channel?: number;
  model?: string | null;
}

export interface DashboardData {
  agency: Agency;
  meteringMode?: 'DEVICES_SUM' | 'MAIN_METER';
  mainMeterDeviceId?: string | null;
  stats: {
    locksTotal: number;
    locksOpen: number;
    locksClosed: number;
    devicesTotal: number;
    devicesOn: number;
    metersTotal?: number;
    totalWatts: number;
    alertsToday: number;
    meteringMode?: 'DEVICES_SUM' | 'MAIN_METER';
    mainMeterDeviceId?: string | null;
  };
  locks: Lock[];
  devices: Device[];
  recentEvents: LockEvent[];
}

/** Entrée du journal d'accès iLOQ (déjà filtrée sur les serrures de l'agence par le backend). */
export interface IloqLog {
  flockId: string;
  lockName: string;
  timestamp: string | null;
  errCode: number;
  status: string;
  authorized: boolean;
  person: string;
}

export interface IloqLogsResponse {
  count: number;
  total?: number;
  logs: IloqLog[];
  message?: string;
}

// ─── Énergie / facturation (MAD, tranches) ────────────────────────────────────
export interface Tranche {
  /** Borne haute en kWh/cycle ; null = dernière tranche (sans limite). */
  upTo: number | null;
  /** Prix MAD / kWh. */
  rate: number;
}

export interface EnergyConfig {
  currency: 'MAD';
  /** Jour du mois (1-28) où démarre le cycle de facturation. */
  billingDay: number;
  selectiveThreshold: number;
  tranches: Tranche[];
  meteringMode?: 'DEVICES_SUM' | 'MAIN_METER';
  mainMeterDeviceId?: string | null;
  mainMeter?: { id: string; name: string; location: string; isOnline: boolean; powerWatts: number; model?: string | null } | null;
  availableMeters?: { id: string; name: string; location: string; isOnline: boolean; powerWatts: number; model?: string | null }[];
}

export interface BillingLine {
  from: number;
  to: number | null;
  kwh: number;
  rate: number;
  amount: number;
  selective: boolean;
}

export interface BillingPeriod {
  from: string;
  to: string;
  kwh: number;
  cost: number;
  breakdown: BillingLine[];
}

export interface BillingData {
  currency: 'MAD';
  config: EnergyConfig;
  current: BillingPeriod & { now: string; mode: 'progressive' | 'selective' };
  previous: BillingPeriod;
  /** Cycle précédent, limité au même nombre de jours écoulés (comparaison équitable). */
  previousToDate: { kwh: number; cost: number };
  comparison: {
    kwhDiff: number;
    costDiff: number;
    /** null si le cycle précédent n'a aucune donnée. */
    kwhPct: number | null;
    costPct: number | null;
  };
  forecast: { kwh: number; cost: number };
  daily: { day: number; date: string; currentKwh: number | null; previousKwh: number | null }[];
  byDevice: { deviceId: string; name: string; location: string; category?: string; isMainMeter?: boolean; kwh: number; cost: number; share: number }[];
}

// ─── Scénarios (automatisation) ───────────────────────────────────────────────
export interface ScenarioTrigger {
  id: string;
  type: 'LOCK_OPENED' | 'LOCK_CLOSED' | 'SCHEDULE' | 'DEVICE_STATE_CHANGE' | string;
  lockId?: string | null;
  scheduleExpr?: string | null;
  deviceId?: string | null;
  lock?: { id: string; name: string } | null;
}

export interface ScenarioAction {
  id: string;
  deviceId: string;
  command: 'ON' | 'OFF' | 'TOGGLE' | string;
  delayMs: number;
  order: number;
  device?: { id: string; name: string; category: string };
}

export interface ScenarioExecution {
  id: string;
  scenarioId: string;
  triggeredAt: string;
  success: boolean;
  details?: string | null;
}

export interface Scenario {
  id: string;
  agencyId: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  lastFiredAt: string | null;
  fireCount: number;
  createdAt: string;
  trigger?: ScenarioTrigger | null;
  actions?: ScenarioAction[];
  executions?: ScenarioExecution[];
  _count?: { executions?: number; actions?: number };
}

export interface ScenarioInput {
  name: string;
  description?: string;
  trigger: { type: string; lockId?: string; scheduleExpr?: string; deviceId?: string };
  actions: { deviceId: string; command: string; delayMs?: number; order?: number }[];
  agencyId?: string;
}

// ─── Administration Azure ─────────────────────────────────────────────────────
export interface AdminAgency extends Agency {
  networkCidr?: string | null;
  createdAt: string;
  _count?: { users: number; devices: number; locks: number; scenarios: number };
}

export interface AdminArchiveStats {
  totalArchiveRows: number;
  totalStateRows: number;
  maxArchiveRows: number;
  usagePercent: number;
  estimatedSizeKb: number;
  hotWindowDays: number;
  retentionDays: number;
  heartbeatMinutes: number;
  oldestRecordAt: string | null;
  newestRecordAt: string | null;
  lastMaintenanceAt: string | null;
  perAgencyCounts: Record<string, number>;
  mqtt?: {
    configured: boolean;
    connected: boolean;
    brokerUrl: string | null;
    onlineDevicesCount: number;
    knownPrefixesCount: number;
  };
}

export type ShellyExportPreset = 'latest' | '24h' | '7d' | '30d' | '90d' | 'custom';

export interface AdminUser extends User {
  createdAt: string;
}

export interface IloqSyncStatus {
  status: 'connecting' | 'connected' | 'error';
  connected: boolean;
  lastAttemptAt: string | null;
  lastSyncAt: string | null;
  error: string | null;
  total: number;
  programmed: number;
  skipped: number;
}

export interface IloqAvailableLock {
  flockId: string;
  locationCode: string;
  description: string;
  lockingObject: string;
  serialNumber: number;
  keyChamber: string;
  assignedTo: { id: string; name: string } | null;
}

export interface IloqLocksResponse {
  count: number;
  /** Serrures non programmées, masquées côté serveur. */
  skipped: number;
  status: IloqSyncStatus;
  locks: IloqAvailableLock[];
}

export interface DiscoveredShellyDevice {
  mac: string;
  deviceId: string;
  ipAddress: string;
  generation: number;
  model: string;
  rawModel?: string;
  name?: string | null;
  mode: 'relay' | 'cover' | 'meter' | string;
  channels: number;
  usedChannels: { channel: number; name: string; id: string }[];
  fullyAssigned: boolean;
}

export interface ShellyTestResult {
  success: boolean;
  online: boolean;
  latencyMs?: number;
  generation?: number;
  model?: string;
  mode?: 'relay' | 'cover' | 'meter' | string;
  channels?: number;
  mac?: string | null;
  error?: string;
}

// ─── Erreurs ──────────────────────────────────────────────────────────────────
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// ─── Session (alimentée par AuthProvider) ─────────────────────────────────────
let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

/** Appelé quand une requête authentifiée reçoit un 401 (token expiré / invalide). */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

/** Teste la connectivité directe avec le serveur backend (route /api/health) */
export async function checkServerHealth(targetUrl?: string): Promise<{ ok: boolean; version?: string; error?: string }> {
  const base = (targetUrl || getApiUrl()).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${base}/api/health`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: true, version: data?.version ?? '2.0.0' };
  } catch (e) {
    const aborted = (e as { name?: string })?.name === 'AbortError';
    return { ok: false, error: aborted ? translate('common.timeout') : translate('common.networkError') };
  } finally {
    clearTimeout(timer);
  }
}

// ─── Transport ────────────────────────────────────────────────────────────────
async function executeFetch(baseUrl: string, path: string, options: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${baseUrl}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...(options.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await executeFetch(getApiUrl(), path, options);
  } catch (firstErr) {
    // Auto-réparation transparente : si l'IP a changé ou qu'un ancien tunnel est mort,
    // on scanne le réseau local et on relance la requête sans déranger l'utilisateur.
    const discovered = await autoDiscoverBackend();
    if (discovered) {
      try {
        res = await executeFetch(discovered, path, options);
      } catch (secondErr) {
        const aborted = (secondErr as { name?: string })?.name === 'AbortError';
        const baseMsg = aborted ? translate('common.timeout') : translate('common.networkError');
        throw new ApiError(`${baseMsg} (${discovered})`, 0);
      }
    } else {
      const aborted = (firstErr as { name?: string })?.name === 'AbortError';
      const currentUrl = getApiUrl();
      const baseMsg = aborted ? translate('common.timeout') : translate('common.networkError');
      throw new ApiError(`${baseMsg} (${currentUrl})`, 0);
    }
  }

  // Ne jamais supposer du JSON : une erreur serveur peut renvoyer du HTML.
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    if (res.status === 401 && authToken) onUnauthorized?.();
    const body = data as { error?: string; message?: string } | null;
    const fallback = res.status >= 500 ? translate('common.serverError') : `${translate('common.error')} ${res.status}`;
    throw new ApiError(body?.error || body?.message || fallback, res.status);
  }

  return data as T;
}

// ─── Endpoints ────────────────────────────────────────────────────────────────
export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  me: () => request<{ user: User }>('/api/auth/me'),

  registerPushProfile: (data: { pushToken?: string | null; iloqPersonId?: string }) =>
    request<{ success: boolean; user: User }>('/api/auth/push-token', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getDashboard: (agencyId: string) => request<DashboardData>(`/api/dashboard/${agencyId}`),

  getDevices: (agencyId?: string) =>
    request<Device[]>(`/api/devices${agencyId ? `?agencyId=${agencyId}` : ''}`),

  controlDevice: (deviceId: string, action: 'on' | 'off' | 'toggle' | 'open' | 'close' | 'stop') =>
    request<Device>(`/api/devices/${deviceId}/control`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  getLocks: () => request<Lock[]>('/api/locks'),

  getIloqLogs: (opts: { limit?: number; status?: 'authorized' | 'denied' } = {}) => {
    const qs = new URLSearchParams();
    if (opts.limit) qs.set('limit', String(opts.limit));
    if (opts.status) qs.set('status', opts.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<IloqLogsResponse>(`/api/iloq/logs${suffix}`);
  },

  getMqttConfig: () =>
    request<{ enabled: boolean; server: string | null; user: string | null; pass: string | null }>(
      '/api/devices/mqtt-config',
    ),

  discoverShellyDevices: (subnet?: string) =>
    request<{ count: number; devices: DiscoveredShellyDevice[] }>(
      `/api/devices/discover${subnet ? `?subnet=${encodeURIComponent(subnet)}` : ''}`,
    ),

  resolveShellyByMac: (mac: string) =>
    request<{ found: boolean; device?: DiscoveredShellyDevice }>('/api/devices/resolve-mac', {
      method: 'POST',
      body: JSON.stringify({ mac }),
    }),

  addDevice: (data: {
    name: string;
    mac?: string;
    ipAddress?: string;
    deviceId?: string;
    isCritical?: boolean;
    category?: string;
    location?: string;
    channel?: number;
    model?: string;
    agencyId?: string;
    setAsMainMeter?: boolean;
  }) =>
    request<Device>('/api/devices', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateDevice: (
    deviceId: string,
    data: Partial<{
      name: string;
      location: string;
      category: string;
      channel: number;
      isCritical: boolean;
    }>,
  ) =>
    request<Device>(`/api/devices/${deviceId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  syncDevice: (deviceId: string) =>
    request<Device>(`/api/devices/${deviceId}/sync`, {
      method: 'POST',
    }),

  deleteDevice: (deviceId: string) =>
    request<{ success: boolean; message: string }>(`/api/devices/${deviceId}`, {
      method: 'DELETE',
    }),

  testShellyIp: (ip: string, channel = 0) =>
    request<ShellyTestResult>('/api/devices/test-ip', { method: 'POST', body: JSON.stringify({ ip, channel }) }),

  confirmLockStatus: (lockId: string, status: 'open' | 'closed') =>
    request<{ success: boolean; lock: Lock; event: LockEvent }>(`/api/locks/${lockId}/confirm-status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),

  // ── Énergie ────────────────────────────────────────────────────────────────
  /** `agencyId` : requis pour l'administrateur Azure, ignoré pour un client (son agence est utilisée). */
  getBilling: (agencyId?: string, billingDay?: number) => {
    const qs = new URLSearchParams();
    if (agencyId) qs.set('agencyId', agencyId);
    if (billingDay) qs.set('billingDay', String(billingDay));
    const s = qs.toString();
    return request<BillingData>(`/api/energy/billing${s ? `?${s}` : ''}`);
  },

  getEnergyConfig: (agencyId?: string) =>
    request<EnergyConfig>(`/api/energy/config${agencyId ? `?agencyId=${agencyId}` : ''}`),

  getEnergyHistory: (agencyId?: string, months = 6) => {
    const qs = new URLSearchParams();
    if (agencyId) qs.set('agencyId', agencyId);
    qs.set('months', String(months));
    return request<{
      agencyId: string;
      billingDay: number;
      currency: string;
      cycles: {
        cycleIndex: number;
        monthLabel: string;
        from: string;
        to: string;
        kwh: number;
        cost: number;
        currency: string;
        mode: string;
        breakdown: any[];
      }[];
    }>(`/api/energy/history?${qs.toString()}`);
  },

  /** billingDay / meteringMode : client + admin. tranches / selectiveThreshold : administrateur Azure uniquement. */
  saveEnergyConfig: (
    data: {
      billingDay?: number;
      tranches?: Tranche[];
      selectiveThreshold?: number;
      meteringMode?: 'DEVICES_SUM' | 'MAIN_METER';
      mainMeterDeviceId?: string | null;
    },
    agencyId?: string,
  ) =>
    request<EnergyConfig>(`/api/energy/config${agencyId ? `?agencyId=${agencyId}` : ''}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  // ── Scénarios ──────────────────────────────────────────────────────────────
  getScenarios: () => request<Scenario[]>('/api/scenarios'),
  getScenario: (id: string) => request<Scenario>(`/api/scenarios/${id}`),
  createScenario: (data: ScenarioInput) =>
    request<Scenario>('/api/scenarios', { method: 'POST', body: JSON.stringify(data) }),
  updateScenario: (id: string, data: Partial<ScenarioInput> & { isActive?: boolean }) =>
    request<Scenario>(`/api/scenarios/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  toggleScenario: (id: string) => request<Scenario>(`/api/scenarios/${id}/toggle`, { method: 'PATCH' }),
  deleteScenario: (id: string) => request<{ success: boolean }>(`/api/scenarios/${id}`, { method: 'DELETE' }),
  getScenarioExecutions: (id: string) => request<ScenarioExecution[]>(`/api/scenarios/${id}/executions`),

  // ── Administration Azure (AZURE_ADMIN) ─────────────────────────────────────
  getAdminAgencies: () => request<AdminAgency[]>('/api/admin/tenants'),
  createAdminAgency: (data: { name: string; address: string; timezone?: string; networkCidr?: string }) =>
    request<AdminAgency>('/api/admin/tenants', { method: 'POST', body: JSON.stringify(data) }),
  updateAdminAgency: (id: string, data: Partial<{ name: string; address: string; isActive: boolean; networkCidr: string }>) =>
    request<AdminAgency>(`/api/admin/tenants/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  archiveAdminAgency: (id: string) =>
    request<{ success: boolean }>(`/api/admin/tenants/${id}`, { method: 'DELETE' }),
  getAdminArchiveStats: () => request<AdminArchiveStats>('/api/admin/tenants/archive-stats'),
  compactAdminArchive: () =>
    request<{ run: any; stats: AdminArchiveStats; mqtt: AdminArchiveStats['mqtt'] }>(
      '/api/admin/tenants/archive-compact',
      { method: 'POST' },
    ),
  createShellyExportTicket: (
    agencyId: string,
    opts: { preset: ShellyExportPreset; from?: string; to?: string },
  ) =>
    request<{ ticket: string; path: string }>(`/api/admin/tenants/${agencyId}/shelly-export-ticket`, {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  getAdminUsers: () => request<AdminUser[]>('/api/admin/users'),
  createAdminUser: (data: {
    email: string;
    name: string;
    password: string;
    role: 'AZURE_ADMIN' | 'MANAGER';
    agencyId?: string;
    iloqPersonId?: string;
  }) =>
    request<AdminUser>('/api/admin/users', { method: 'POST', body: JSON.stringify(data) }),
  deleteAdminUser: (id: string) => request<{ success: boolean }>(`/api/admin/users/${id}`, { method: 'DELETE' }),

  /** Statut de la connexion iLOQ automatique (aucun test manuel nécessaire). */
  getIloqStatus: () => request<IloqSyncStatus>('/api/iloq/status'),
  /** Serrures iLOQ PROGRAMMÉES uniquement (les autres sont masquées par le serveur). */
  getIloqLocks: (refresh = false) => request<IloqLocksResponse>(`/api/iloq/locks${refresh ? '?refresh=1' : ''}`),
  assignIloqLocks: (agencyId: string, locks: { flockId: string; name: string }[]) =>
    request<{ success: boolean; assigned: number; errors: { flockId: string; error: string }[] }>(
      '/api/iloq/locks/assign',
      { method: 'POST', body: JSON.stringify({ agencyId, locks }) },
    ),
  /** Journal iLOQ d'une agence précise (admin). */
  getIloqLogsForAgency: (agencyId: string, limit = 50) =>
    request<IloqLogsResponse>(`/api/iloq/logs?agencyId=${agencyId}&limit=${limit}`),
};
