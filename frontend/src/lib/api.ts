// API client v2 — Green Agency Multi-Tenant

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('ga_token');
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Erreur réseau' }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// ─── Auth ────────────────────────────────────────────────
export async function login(email: string, password: string) {
  return apiFetch<{ token: string; user: User }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

// ─── Dashboard ───────────────────────────────────────────
export async function getDashboard(agencyId: string) {
  return apiFetch<DashboardData>(`/api/dashboard/${agencyId}`);
}

// ─── Locks ───────────────────────────────────────────────
export async function getLocks(agencyId?: string) {
  const q = agencyId ? `?agencyId=${agencyId}` : '';
  return apiFetch<Lock[]>(`/api/locks${q}`);
}
export async function getLockEvents(lockId: string, limit = 50) {
  return apiFetch<LockEvent[]>(`/api/locks/${lockId}/events?limit=${limit}`);
}
export async function createLock(data: { iloqId: string; name: string; location?: string; agencyId?: string }) {
  return apiFetch<Lock>('/api/locks', { method: 'POST', body: JSON.stringify(data) });
}

// ─── Devices ─────────────────────────────────────────────
export async function getDevices(agencyId?: string) {
  const q = agencyId ? `?agencyId=${agencyId}` : '';
  return apiFetch<Device[]>(`/api/devices${q}`);
}
export async function controlDevice(deviceId: string, action: 'on' | 'off' | 'toggle') {
  return apiFetch<Device>(`/api/devices/${deviceId}/control`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
}
export async function getDeviceEnergy(deviceId: string) {
  return apiFetch<EnergyRecord[]>(`/api/devices/${deviceId}/energy`);
}
export async function testShellyIp(ip: string, channel = 0) {
  return apiFetch<{ success: boolean; online: boolean; latencyMs?: number; model?: string; error?: string }>('/api/devices/test-ip', {
    method: 'POST',
    body: JSON.stringify({ ip, channel }),
  });
}
export async function createDevice(data: {
  name: string; ipAddress?: string; channel?: number;
  category?: string; location?: string; model?: string; agencyId?: string;
  shellyId?: string; type?: string;
}) {
  const payload = {
    ...data,
    ipAddress: data.ipAddress || data.shellyId || '',
    category: data.category || (data.type ? data.type.toUpperCase() : 'RELAY'),
  };
  return apiFetch<Device>('/api/devices', { method: 'POST', body: JSON.stringify(payload) });
}
export async function deleteDevice(deviceId: string) {
  return apiFetch<{ success: boolean; message: string }>(`/api/devices/${deviceId}`, { method: 'DELETE' });
}

// ─── Scénarios ───────────────────────────────────────────
export async function getScenarios() {
  return apiFetch<Scenario[]>('/api/scenarios');
}
export async function getScenario(id: string) {
  return apiFetch<Scenario>(`/api/scenarios/${id}`);
}
export async function createScenario(data: {
  name: string; description?: string;
  trigger: { type: string; lockId?: string; scheduleExpr?: string };
  actions: { deviceId: string; command: string; delayMs?: number; order?: number }[];
  agencyId?: string;
}) {
  return apiFetch<Scenario>('/api/scenarios', { method: 'POST', body: JSON.stringify(data) });
}
export async function toggleScenario(id: string) {
  return apiFetch<Scenario>(`/api/scenarios/${id}/toggle`, { method: 'PATCH' });
}
export async function deleteScenario(id: string) {
  return apiFetch<{ success: boolean }>(`/api/scenarios/${id}`, { method: 'DELETE' });
}
export async function getScenarioExecutions(id: string) {
  return apiFetch<ScenarioExecution[]>(`/api/scenarios/${id}/executions`);
}

export async function confirmLockStatus(lockId: string, status: 'open' | 'closed') {
  return apiFetch<{ success: boolean; lock: Lock; event: LockEvent }>(`/api/locks/${lockId}/confirm-status`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
}

// ─── Energy ──────────────────────────────────────────────
export async function getEnergySummary(agencyId: string, period: 'day' | 'week' | 'month' = 'day') {
  return apiFetch<EnergySummary>(`/api/energy/summary?agencyId=${agencyId}&period=${period}`);
}

export async function getEnergyHistory(agencyId?: string, months = 6) {
  const q = agencyId ? `?agencyId=${agencyId}&months=${months}` : `?months=${months}`;
  return apiFetch<{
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
  }>(`/api/energy/history${q}`);
}

export async function getBilling(agencyId?: string, billingDay?: number) {
  const qs = new URLSearchParams();
  if (agencyId) qs.set('agencyId', agencyId);
  if (billingDay) qs.set('billingDay', String(billingDay));
  const s = qs.toString();
  return apiFetch<any>(`/api/energy/billing${s ? `?${s}` : ''}`);
}

export async function getEnergyConfig(agencyId?: string) {
  return apiFetch<any>(`/api/energy/config${agencyId ? `?agencyId=${agencyId}` : ''}`);
}

export async function saveEnergyConfig(data: any, agencyId?: string) {
  return apiFetch<any>(`/api/energy/config${agencyId ? `?agencyId=${agencyId}` : ''}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

// ─── Admin ───────────────────────────────────────────────
export async function getAdminTenants() {
  return apiFetch<Agency[]>('/api/admin/tenants');
}
export async function createTenant(data: { name: string; address: string; networkCidr?: string }) {
  return apiFetch<Agency>('/api/admin/tenants', { method: 'POST', body: JSON.stringify(data) });
}
export async function getAdminUsers() {
  return apiFetch<User[]>('/api/admin/users');
}
export async function createAdminUser(data: {
  email: string; name: string; password: string; role: string; agencyId?: string;
}) {
  return apiFetch<User>('/api/admin/users', { method: 'POST', body: JSON.stringify(data) });
}

// ─── Types ───────────────────────────────────────────────
export interface User {
  id: string; email: string; name: string; role: string;
  agencyId?: string | null;
  agency?: { id: string; name: string } | null;
}
export interface Agency {
  id: string; name: string; address: string; timezone: string;
  networkCidr?: string | null; isActive: boolean; createdAt: string;
  _count?: { users: number; devices: number; locks: number; scenarios: number };
  iloqConfig?: { webhookToken: string; apiUrl?: string | null } | null;
}
export interface Lock {
  id: string; iloqId: string; agencyId: string; name: string;
  location: string; status: 'open' | 'closed' | 'unknown' | 'error';
  lastEventAt: string | null;
  events?: LockEvent[];
}
export interface LockEvent {
  id: string; lockId: string; userName: string;
  eventType: 'opened' | 'closed' | 'access_denied' | 'forced';
  occurredAt: string; authorized: boolean; description?: string;
  lock?: { id: string; name: string } | null;
}
export interface Device {
  id: string; agencyId: string; name: string;
  category: 'LIGHTING' | 'HVAC' | 'SENSOR' | 'RELAY' | 'SECURITY' | 'METER';
  location: string; isOn: boolean; powerWatts: number; isOnline: boolean;
  // Champs techniques (admin seulement)
  ipAddress?: string; channel?: number; model?: string;
  // Compat UI
  type: string;
  wattsCurrent: number;
  shellyId?: string;
}
export interface EnergyRecord {
  id: string; deviceId: string; watts: number; kwhTotal: number; recordedAt: string;
}
export interface Scenario {
  id: string; agencyId: string; name: string; description?: string;
  isActive: boolean; lastFiredAt: string | null; fireCount: number; createdAt: string;
  trigger?: ScenarioTrigger | null;
  actions?: ScenarioAction[];
  executions?: ScenarioExecution[];
  _count?: { executions: number };
}
export interface ScenarioTrigger {
  id: string; scenarioId: string; type: string;
  lockId?: string | null; scheduleExpr?: string | null;
  lock?: { id: string; name: string } | null;
}
export interface ScenarioAction {
  id: string; scenarioId: string; deviceId: string;
  command: 'ON' | 'OFF' | 'TOGGLE'; delayMs: number; order: number;
  device?: { id: string; name: string; category: string };
}
export interface ScenarioExecution {
  id: string; scenarioId: string; triggeredAt: string; success: boolean; details?: string;
  rule?: { id: string; name: string } | null;
}
export interface DashboardData {
  agency: Agency;
  stats: {
    locksTotal: number; locksOpen: number; locksClosed: number;
    devicesTotal: number; devicesOn: number; totalWatts: number; alertsToday: number;
    meteringMode?: 'DEVICES_SUM' | 'MAIN_METER'; mainMeterDeviceId?: string | null; metersTotal?: number;
  };
  locks: Lock[];
  devices: Device[];
  recentEvents: LockEvent[];
  recentExecutions: ScenarioExecution[];
}
export interface EnergySummary {
  period: string; since: string; grandTotalKwh: number;
  devices: { deviceId: string; deviceName: string; totalKwh: number; avgWatts: number; records: EnergyRecord[] }[];
}
// Legacy compat
export type Rule = Scenario;
export type RuleExecution = ScenarioExecution;
