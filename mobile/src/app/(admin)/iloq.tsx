import React, { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Badge, Button, Card, EmptyState, ErrorBanner, Loading, Screen, ScreenHeader, Sheet, Txt } from '@/components/ui';
import { AdminAgency, api, IloqAvailableLock, IloqSyncStatus } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { fonts, useTheme } from '@/lib/theme';

export default function AdminIloqScreen() {
  const t = useT();
  const { colors } = useTheme();
  const [status, setStatus] = useState<IloqSyncStatus | null>(null);
  const [locks, setLocks] = useState<IloqAvailableLock[]>([]);
  const [skippedCount, setSkippedCount] = useState(0);
  const [agencies, setAgencies] = useState<AdminAgency[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Assign modal
  const [assignLock, setAssignLock] = useState<IloqAvailableLock | null>(null);
  const [targetAgencyId, setTargetAgencyId] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);

  const loadData = useCallback(async (refresh = false) => {
    try {
      const [locksRes, agenciesRes] = await Promise.all([
        api.getIloqLocks(refresh),
        api.getAdminAgencies(),
      ]);
      setLocks(locksRes.locks);
      setSkippedCount(locksRes.skipped);
      setStatus(locksRes.status);
      setAgencies(agenciesRes);
      if (agenciesRes.length > 0 && !targetAgencyId) {
        setTargetAgencyId(agenciesRes[0].id);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [targetAgencyId, t]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  async function handleAssign() {
    if (!assignLock || !targetAgencyId || assigning) return;
    setAssigning(true);
    try {
      await api.assignIloqLocks(targetAgencyId, [
        { flockId: assignLock.flockId, name: assignLock.description || assignLock.lockingObject },
      ]);
      Alert.alert(t('common.success'), t('hw.assignSuccess'));
      setAssignLock(null);
      await loadData(true);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('common.error'));
    } finally {
      setAssigning(false);
    }
  }

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        loadData(true);
      }}
    >
      <ScreenHeader
        title={t('hw.iloqTitle')}
        eyebrow={t('hw.iloqEyebrow')}
      />

      {error ? (
        <View style={{ marginBottom: 16 }}>
          <ErrorBanner message={error} />
        </View>
      ) : null}

      {/* iLOQ Status Card */}
      {status ? (
        <Card style={{ marginBottom: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Txt variant="body" style={{ fontFamily: fonts.bold }}>
              {t('hw.autoConnect')}
            </Txt>
            <Badge
              label={
                status.connected
                  ? t('hw.statusConnected')
                  : status.status === 'connecting'
                    ? t('hw.statusConnecting')
                    : t('hw.statusError')
              }
              tone={status.connected ? 'success' : status.status === 'connecting' ? 'neutral' : 'danger'}
            />
          </View>
          <Txt variant="caption" color="txtSub">
            {t('hw.programmedCount', { count: status.programmed })}
          </Txt>
          {skippedCount > 0 ? (
            <Txt variant="caption" color="muted">
              {t('hw.skippedNotice', { count: skippedCount })}
            </Txt>
          ) : null}
        </Card>
      ) : null}

      {loading ? (
        <Loading />
      ) : locks.length === 0 ? (
        <EmptyState
          icon="lock-closed-outline"
          title={t('hw.noLocks')}
          text={t('common.noData')}
        />
      ) : (
        <View style={{ gap: 12 }}>
          {locks.map((lock) => (
            <Card key={lock.flockId} style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                    {lock.description || lock.lockingObject}
                  </Txt>
                  <Txt variant="caption" color="txtSub">
                    {lock.locationCode || 'iLOQ S50'} · S/N: {lock.serialNumber}
                  </Txt>
                </View>
                {lock.assignedTo ? (
                  <Badge label={lock.assignedTo.name} tone="neutral" />
                ) : (
                  <Button
                    title={t('hw.assign')}
                    variant="outline"
                    onPress={() => setAssignLock(lock)}
                  />
                )}
              </View>
            </Card>
          ))}
        </View>
      )}

      {/* Modal Affectation Agence */}
      <Sheet
        visible={!!assignLock}
        title={t('hw.assign')}
        onClose={() => setAssignLock(null)}
      >
        <View style={{ gap: 14 }}>
          <Txt variant="body">
            {assignLock?.description || assignLock?.lockingObject}
          </Txt>
          <Txt variant="caption" color="txtSub">
            {t('hw.selectAgency')}
          </Txt>
          <View style={{ gap: 8 }}>
            {agencies.map((agency) => (
              <Button
                key={agency.id}
                title={agency.name}
                variant={targetAgencyId === agency.id ? 'primary' : 'outline'}
                onPress={() => setTargetAgencyId(agency.id)}
              />
            ))}
          </View>
          <Button
            title={t('common.confirm')}
            icon="checkmark"
            variant="primary"
            loading={assigning}
            disabled={!targetAgencyId || assigning}
            onPress={handleAssign}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
