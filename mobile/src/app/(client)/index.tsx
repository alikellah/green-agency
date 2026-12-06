import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, Switch, View } from 'react-native';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { AccessRow } from '@/components/AccessRow';
import { Badge, Card, EmptyState, ErrorBanner, IconButton, Loading, Screen, ScreenHeader, SectionTitle, StatTile, Txt } from '@/components/ui';
import { api, DashboardData, Device, IloqLog } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CATEGORY_META, categoryLabel, formatWatts, isCoverDevice } from '@/lib/format';
import { useDebouncedCallback } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import { useRealtimeEvent } from '@/lib/realtime';
import { fonts, useTheme } from '@/lib/theme';

/** Tuile équipement interactive (grille 2 colonnes sur l'écran principal) */
function SmartDeviceTile({
  device,
  pending,
  onCommand,
}: {
  device: Device;
  pending: boolean;
  onCommand: (device: Device, action: 'on' | 'off' | 'open' | 'close') => void;
}) {
  const { colors } = useTheme();
  const t = useT();
  const meta = CATEGORY_META[device.category] ?? CATEGORY_META.RELAY;
  const cover = isCoverDevice(device.category);
  const isMeter = device.category === 'METER';
  const offline = !device.isOnline;
  const isPurple = meta.accent === 'purple';

  const activeBg = isPurple ? colors.purpleBg : colors.successBg;
  const activeFg = isPurple ? colors.purpleTxt : colors.successTxt;
  const activeTrack = isPurple ? colors.purple : colors.lime;

  return (
    <Card
      style={{
        width: '48.2%',
        padding: 14,
        gap: 10,
        borderColor: device.isOn ? (isPurple ? colors.purple : colors.lime) : colors.border,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 13,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: device.isOn ? activeBg : colors.surface2,
          }}
        >
          <Ionicons
            name={meta.icon}
            size={21}
            color={device.isOn ? activeFg : colors.muted}
          />
        </View>

        {isMeter ? (
          <Badge label="kW" tone="neutral" />
        ) : cover ? (
          <Badge label={device.isOn ? 'Ouvert' : 'Fermé'} tone={device.isOn ? 'purple' : 'neutral'} />
        ) : (
          <Switch
            value={device.isOn}
            disabled={pending || (device.isCritical && device.isOn)}
            onValueChange={(next) => onCommand(device, next ? 'on' : 'off')}
            trackColor={{ false: colors.surface2, true: activeTrack }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={colors.surface2}
            accessibilityLabel={`${device.isOn ? t('dev.turnOff', { name: device.name }) : t('dev.turnOn', { name: device.name })}`}
          />
        )}
      </View>

      <View style={{ gap: 2 }}>
        <Txt variant="body" numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 14 }}>
          {device.name}
        </Txt>
        <Txt variant="caption" color={offline ? 'muted' : 'txtSub'} numberOfLines={1} style={{ fontSize: 12 }}>
          {isMeter
            ? formatWatts(device.powerWatts)
            : cover
              ? `${categoryLabel(device.category)}${offline ? ` · ${t('common.offline')}` : ''}`
              : device.isOn
                ? `${t('dev.on')} · ${formatWatts(device.powerWatts)}`
                : `${categoryLabel(device.category)} · ${offline ? t('common.offline') : t('dev.off')}`}
        </Txt>
      </View>

      {/* Deux boutons toujours visibles pour les Volets et Rideaux : Ouvrir / Fermer */}
      {cover ? (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
          <Pressable
            disabled={pending}
            onPress={() => onCommand(device, 'open')}
            style={({ pressed }) => ({
              flex: 1,
              height: 34,
              borderRadius: 10,
              backgroundColor: colors.purple,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              opacity: pressed || pending ? 0.65 : 1,
            })}
            accessibilityRole="button"
            accessibilityLabel={`Ouvrir ${device.name}`}
          >
            <Ionicons name="chevron-up" size={14} color={colors.onPurple} />
            <Txt variant="caption" style={{ color: colors.onPurple, fontFamily: fonts.bold, fontSize: 11.5 }}>
              Ouvrir
            </Txt>
          </Pressable>
          <Pressable
            disabled={pending || Boolean(device.isCritical)}
            onPress={() => onCommand(device, 'close')}
            style={({ pressed }) => ({
              flex: 1,
              height: 34,
              borderRadius: 10,
              backgroundColor: colors.surface2,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              opacity: pressed || pending || device.isCritical ? 0.65 : 1,
            })}
            accessibilityRole="button"
            accessibilityLabel={`Fermer ${device.name}`}
          >
            <Ionicons name="chevron-down" size={14} color={colors.txt} />
            <Txt variant="caption" style={{ color: colors.txt, fontFamily: fonts.bold, fontSize: 11.5 }}>
              Fermer
            </Txt>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );
}

export default function HomeScreen() {
  const { user, agencyId } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const navigation = useNavigation<any>();
  const t = useT();
  const [data, setData] = useState<DashboardData | null>(null);
  const [logs, setLogs] = useState<IloqLog[]>([]);
  const [logsNote, setLogsNote] = useState<string | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const pendingRef = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!agencyId) return;
    const [dash, iloq] = await Promise.allSettled([api.getDashboard(agencyId), api.getIloqLogs({ limit: 5 })]);

    if (dash.status === 'fulfilled') {
      setData(dash.value);
      setError(null);
    } else {
      setError(dash.reason instanceof Error ? dash.reason.message : t('common.error'));
    }

    if (iloq.status === 'fulfilled') {
      setLogs(iloq.value.logs);
      setLogsNote(iloq.value.message ?? null);
      setLogsError(null);
    } else {
      setLogsError(
        iloq.reason instanceof Error ? iloq.reason.message : t('home.logsUnavailable'),
      );
    }
    setInitialLoading(false);
  }, [agencyId, t]);

  const reloadSoon = useDebouncedCallback(() => void load(), 1200);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useRealtimeEvent('device:updated', (updated: Device) => {
    if (!updated?.id || pendingRef.current.has(updated.id)) return;
    setData((prev) =>
      prev
        ? {
            ...prev,
            devices: prev.devices.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)),
          }
        : prev,
    );
  });
  useRealtimeEvent('device:created', () => reloadSoon());
  useRealtimeEvent('device:deleted', () => reloadSoon());
  useRealtimeEvent('lock:event', reloadSoon);
  useRealtimeEvent('lock:status', reloadSoon);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const handleDeviceCommand = useCallback(async (device: Device, action: 'on' | 'off' | 'open' | 'close') => {
    setActionError(null);
    pendingRef.current.add(device.id);
    setPending(new Set(pendingRef.current));

    const optimisticOn = action === 'on' || action === 'open';
    setData((prev) =>
      prev
        ? {
            ...prev,
            devices: prev.devices.map((d) => (d.id === device.id ? { ...d, isOn: optimisticOn } : d)),
          }
        : prev,
    );

    try {
      const updated = await api.controlDevice(device.id, action);
      setData((prev) => {
        if (!prev) return prev;
        const nextDevices = prev.devices.map((d) => (d.id === device.id ? { ...d, ...updated } : d));
        const relayDevs = nextDevices.filter((d) => d.category !== 'METER');
        const devicesOn = relayDevs.filter((d) => d.isOn).length;
        return {
          ...prev,
          devices: nextDevices,
          stats: { ...prev.stats, devicesOn },
        };
      });
    } catch (e) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              devices: prev.devices.map((d) => (d.id === device.id ? { ...d, isOn: device.isOn } : d)),
            }
          : prev,
      );
      setActionError(e instanceof Error ? `${device.name} : ${e.message}` : `Commande impossible sur ${device.name}`);
    } finally {
      pendingRef.current.delete(device.id);
      setPending(new Set(pendingRef.current));
    }
  }, []);

  const firstName = user?.name?.split(' ')[0] ?? '';
  const stats = data?.stats;
  const timeZone = data?.agency.timezone;
  const quickDevices = useMemo(() => (data?.devices ?? []).slice(0, 8), [data?.devices]);

  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh}>
      <ScreenHeader
        eyebrow={firstName ? t('home.hello', { name: firstName }) : t('home.helloNoName')}
        title={data?.agency.name ?? user?.agency?.name ?? t('home.defaultTitle')}
        right={
          <IconButton
            icon="settings-outline"
            tone="neutral"
            label={t('tab.more')}
            onPress={() => router.push('/reglages')}
          />
        }
      />

      {error ? <ErrorBanner message={error} onRetry={() => void load()} onDismiss={() => setError(null)} /> : null}
      {actionError ? <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} /> : null}

      {initialLoading && !data ? (
        <Loading />
      ) : stats ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <StatTile
              icon={stats.meteringMode === 'MAIN_METER' ? 'speedometer-outline' : 'flash-outline'}
              label={stats.meteringMode === 'MAIN_METER' ? t('nrg.modeMeterShort') : t('home.consumption')}
              value={formatWatts(stats.totalWatts)}
              tone="success"
            />
            <StatTile
              icon="hardware-chip-outline"
              label={t('home.devicesOn')}
              value={`${stats.devicesOn} / ${stats.devicesTotal}`}
              tone="purple"
            />
            <StatTile icon="lock-closed-outline" label={t('home.locks')} value={String(stats.locksTotal)} />
            <StatTile
              icon={stats.alertsToday > 0 ? 'warning-outline' : 'shield-checkmark-outline'}
              label={t('home.denied')}
              value={String(stats.alertsToday)}
              tone={stats.alertsToday > 0 ? 'danger' : 'success'}
            />
          </View>

          {/* Grille équipements interactive sur l'accueil */}
          <SectionTitle
            right={
              <Pressable onPress={() => navigation.navigate('equipements')} hitSlop={8}>
                <Txt variant="caption" style={{ color: colors.purpleTxt, fontFamily: fonts.bold }}>
                  Gérer →
                </Txt>
              </Pressable>
            }
          >
            {t('tab.devices')}
          </SectionTitle>

          {quickDevices.length === 0 ? (
            <EmptyState icon="hardware-chip-outline" title={t('dev.empty')} text={t('dev.emptyText')} />
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 }}>
              {quickDevices.map((d) => (
                <SmartDeviceTile
                  key={d.id}
                  device={d}
                  pending={pending.has(d.id)}
                  onCommand={handleDeviceCommand}
                />
              ))}
            </View>
          )}

          <SectionTitle>{t('home.lastAccess')}</SectionTitle>
          {logsError ? (
            <ErrorBanner message={logsError} onRetry={() => void load()} />
          ) : logs.length === 0 ? (
            <EmptyState
              icon="key-outline"
              title={t('home.noRecentTitle')}
              text={logsNote ?? t('home.noRecentText')}
            />
          ) : (
            <View style={{ gap: 10 }}>
              {logs.map((log, i) => (
                <AccessRow key={`${log.flockId}-${log.timestamp}-${i}`} log={log} timeZone={timeZone} />
              ))}
            </View>
          )}
        </>
      ) : null}
    </Screen>
  );
}
