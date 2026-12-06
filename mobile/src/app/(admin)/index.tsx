import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Badge, Card, EmptyState, ErrorBanner, Loading, Screen, ScreenHeader, SectionTitle, StatTile, Txt } from '@/components/ui';
import { AdminAgency, AdminUser, api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { fonts, useTheme } from '@/lib/theme';

export default function AdminOverviewScreen() {
  const t = useT();
  const { colors } = useTheme();
  const [agencies, setAgencies] = useState<AdminAgency[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [agenciesRes, usersRes] = await Promise.all([
        api.getAdminAgencies(),
        api.getAdminUsers(),
      ]);
      setAgencies(agenciesRes);
      setUsers(usersRes);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const activeAgencies = agencies.filter((a) => a.isActive);
  const totalDevices = agencies.reduce((s, a) => s + (a._count?.devices || 0), 0);
  const totalLocks = agencies.reduce((s, a) => s + (a._count?.locks || 0), 0);

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        loadData();
      }}
    >
      <ScreenHeader
        title={t('adm.overview')}
        eyebrow={t('adm.overviewEyebrow')}
      />

      {error ? (
        <View style={{ marginBottom: 16 }}>
          <ErrorBanner message={error} />
        </View>
      ) : null}

      {loading ? (
        <Loading />
      ) : (
        <View style={{ gap: 20 }}>
          {/* KPI Grid */}
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <StatTile
                  icon="business-outline"
                  label={t('adm.totalAgencies')}
                  value={`${activeAgencies.length}/${agencies.length}`}
                  hint={t('adm.activeAgencies', { count: activeAgencies.length })}
                  tone="success"
                />
              </View>
              <View style={{ flex: 1 }}>
                <StatTile
                  icon="people-outline"
                  label={t('adm.totalUsers')}
                  value={String(users.length)}
                  hint={`${users.filter((u) => u.role === 'AZURE_ADMIN').length} admin`}
                  tone="neutral"
                />
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <StatTile
                  icon="hardware-chip-outline"
                  label={t('adm.totalDevices')}
                  value={String(totalDevices)}
                  tone="neutral"
                />
              </View>
              <View style={{ flex: 1 }}>
                <StatTile
                  icon="lock-closed-outline"
                  label={t('adm.totalLocks')}
                  value={String(totalLocks)}
                  tone="neutral"
                />
              </View>
            </View>
          </View>

          {/* Agences récentes / actives */}
          <SectionTitle right={<Badge label={`${agencies.length}`} tone="neutral" />}>
            {t('adm.agenciesTitle')}
          </SectionTitle>

          {agencies.length === 0 ? (
            <EmptyState
              icon="business-outline"
              title={t('adm.overview')}
              text={t('common.noData')}
            />
          ) : (
            <View style={{ gap: 10 }}>
              {agencies.map((agency) => (
                <Card key={agency.id} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                      {agency.name}
                    </Txt>
                    <Badge
                      label={agency.isActive ? t('common.active') : t('common.inactive')}
                      tone={agency.isActive ? 'success' : 'neutral'}
                    />
                  </View>
                  <Txt variant="caption" color="txtSub">
                    {agency.address}
                  </Txt>
                  {agency.networkCidr ? (
                    <Txt variant="caption" color="muted">
                      CIDR: {agency.networkCidr}
                    </Txt>
                  ) : null}
                  <Txt variant="caption" color="muted" style={{ marginTop: 4 }}>
                    {t('adm.agencyDetails', {
                      users: agency._count?.users || 0,
                      devs: agency._count?.devices || 0,
                      locks: agency._count?.locks || 0,
                    })}
                  </Txt>
                </Card>
              ))}
            </View>
          )}
        </View>
      )}
    </Screen>
  );
}
