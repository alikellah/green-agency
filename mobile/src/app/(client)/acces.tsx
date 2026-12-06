import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AccessRow } from '@/components/AccessRow';
import { Badge, Card, Chip, EmptyState, ErrorBanner, Loading, ScreenHeader, SectionTitle, Txt } from '@/components/ui';
import { api, IloqLog, Lock } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { useDebouncedCallback } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import { useRealtimeEvent } from '@/lib/realtime';
import { fonts, useTheme } from '@/lib/theme';

type Filter = 'all' | 'authorized' | 'denied';

function LockCard({ lock }: { lock: Lock }) {
  const { colors } = useTheme();
  const t = useT();
  const state =
    lock.status === 'open'
      ? { label: t('acc.open'), tone: 'success' as const }
      : lock.status === 'closed'
        ? { label: t('acc.closed'), tone: 'neutral' as const }
        : lock.status === 'error'
          ? { label: t('acc.anomaly'), tone: 'danger' as const }
          : null;

  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
      <View
        style={{
          width: 42,
          height: 42,
          borderRadius: 14,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.surface2,
        }}
      >
        <Ionicons name="lock-closed-outline" size={22} color={colors.txt} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Txt variant="body" numberOfLines={1} style={{ fontFamily: fonts.bold }}>
          {lock.name}
        </Txt>
        <Txt variant="caption" color="txtSub" numberOfLines={1}>
          {lock.location}
        </Txt>
        {lock.lastEventAt ? (
          <Txt variant="caption" color="muted">
            {t('acc.lastActivity', { when: formatRelative(lock.lastEventAt) })}
          </Txt>
        ) : null}
      </View>
      {state ? <Badge label={state.label} tone={state.tone} /> : null}
    </Card>
  );
}

export default function AccessScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useT();

  const [locks, setLocks] = useState<Lock[]>([]);
  const [logs, setLogs] = useState<IloqLog[]>([]);
  const [logsNote, setLogsNote] = useState<string | null>(null);
  const [locksError, setLocksError] = useState<string | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [lockRes, logRes] = await Promise.allSettled([api.getLocks(), api.getIloqLogs({ limit: 100 })]);

    if (lockRes.status === 'fulfilled') {
      setLocks(lockRes.value);
      setLocksError(null);
    } else {
      setLocksError(lockRes.reason instanceof Error ? lockRes.reason.message : t('common.error'));
    }

    if (logRes.status === 'fulfilled') {
      setLogs(logRes.value.logs);
      setLogsNote(logRes.value.message ?? null);
      setLogsError(null);
    } else {
      setLogsError(
        logRes.reason instanceof Error ? logRes.reason.message : t('home.logsUnavailable'),
      );
    }
    setInitialLoading(false);
  }, [t]);

  const reloadSoon = useDebouncedCallback(() => void load(), 1200);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useRealtimeEvent('lock:event', reloadSoon);
  useRealtimeEvent('lock:status', reloadSoon);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const visible = useMemo(() => {
    if (filter === 'authorized') return logs.filter((l) => l.authorized);
    if (filter === 'denied') return logs.filter((l) => !l.authorized);
    return logs;
  }, [logs, filter]);

  const header = (
    <View style={{ gap: 16, paddingBottom: 4 }}>
      <ScreenHeader eyebrow={t('acc.eyebrow')} title={t('acc.title')} />

      {locksError ? <ErrorBanner message={locksError} onRetry={() => void load()} onDismiss={() => setLocksError(null)} /> : null}

      {locks.length > 0 ? (
        <>
          <SectionTitle>{t('acc.myLocks')}</SectionTitle>
          <View style={{ gap: 10 }}>
            {locks.map((l) => (
              <LockCard key={l.id} lock={l} />
            ))}
          </View>
        </>
      ) : null}

      <SectionTitle>{t('acc.log')}</SectionTitle>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip
          label={t('acc.fAll')}
          active={filter === 'all'}
          onPress={() => setFilter('all')}
        />
        <Chip
          label={t('acc.fAuthorized')}
          active={filter === 'authorized'}
          onPress={() => setFilter('authorized')}
        />
        <Chip
          label={t('acc.fDenied')}
          active={filter === 'denied'}
          onPress={() => setFilter('denied')}
        />
      </View>

      {logsError ? <ErrorBanner message={logsError} onRetry={() => void load()} onDismiss={() => setLogsError(null)} /> : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <FlatList
        data={logsError ? [] : visible}
        keyExtractor={(log, i) => `${log.flockId}-${log.timestamp}-${i}`}
        renderItem={({ item }) => <AccessRow log={item} timeZone={undefined} />}
        ListHeaderComponent={header}
        ListEmptyComponent={
          initialLoading ? (
            <Loading />
          ) : logsError ? undefined : (
            <EmptyState
              icon="key-outline"
              title={
                filter === 'denied'
                  ? t('acc.emptyDenied')
                  : filter === 'authorized'
                    ? t('acc.emptyAuthorized')
                    : t('acc.emptyAll')
              }
              text={logs.length === 0 ? (logsNote ?? t('home.noRecentText')) : undefined}
            />
          )
        }
        contentContainerStyle={{ padding: 20, paddingBottom: 32, gap: 10 }}
        showsVerticalScrollIndicator={false}
        refreshing={refreshing}
        onRefresh={onRefresh}
      />
    </View>
  );
}
