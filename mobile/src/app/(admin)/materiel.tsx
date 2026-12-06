import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chip, ChipRow, EmptyState, ErrorBanner, Loading, Screen, ScreenHeader, Txt } from '@/components/ui';
import { AdminAgency, api, Device } from '@/lib/api';
import { CATEGORY_META, formatWatts } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { fonts, useTheme } from '@/lib/theme';

export default function AdminHardwareScreen() {
  const t = useT();
  const { colors } = useTheme();
  const [agencies, setAgencies] = useState<AdminAgency[]>([]);
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, string>>({});

  const loadAgencies = useCallback(async () => {
    try {
      const res = await api.getAdminAgencies();
      setAgencies(res);
      if (res.length > 0 && !selectedAgencyId) {
        setSelectedAgencyId(res[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    }
  }, [selectedAgencyId, t]);

  const loadDevices = useCallback(async (agencyId: string) => {
    try {
      setLoading(true);
      const res = await api.getDevices(agencyId);
      setDevices(res);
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
      loadAgencies();
    }, [loadAgencies])
  );

  useFocusEffect(
    useCallback(() => {
      if (selectedAgencyId) {
        loadDevices(selectedAgencyId);
      } else {
        setLoading(false);
      }
    }, [selectedAgencyId, loadDevices])
  );

  async function testConnection(dev: Device) {
    if (!dev.ipAddress) return;
    setTestingId(dev.id);
    try {
      const res = await api.testShellyIp(dev.ipAddress, dev.channel ?? 0);
      if (res.online) {
        setTestResult((prev) => ({
          ...prev,
          [dev.id]: t('hw.testSuccess', { ms: res.latencyMs ?? 15, model: res.model ?? dev.model ?? 'Shelly' }),
        }));
      } else {
        setTestResult((prev) => ({
          ...prev,
          [dev.id]: t('hw.testFailed'),
        }));
      }
    } catch {
      setTestResult((prev) => ({
        ...prev,
        [dev.id]: t('hw.testFailed'),
      }));
    } finally {
      setTestingId(null);
    }
  }

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        if (selectedAgencyId) loadDevices(selectedAgencyId);
      }}
    >
      <ScreenHeader
        title={t('hw.title')}
        eyebrow={t('hw.eyebrow')}
      />

      {/* Agency Filter Chips */}
      {agencies.length > 0 ? (
        <View style={{ marginBottom: 14 }}>
          <ChipRow>
            {agencies.map((a) => (
              <Chip
                key={a.id}
                label={a.name}
                active={selectedAgencyId === a.id}
                onPress={() => setSelectedAgencyId(a.id)}
              />
            ))}
          </ChipRow>
        </View>
      ) : null}

      {error ? (
        <View style={{ marginBottom: 16 }}>
          <ErrorBanner message={error} />
        </View>
      ) : null}

      {loading ? (
        <Loading />
      ) : devices.length === 0 ? (
        <EmptyState
          icon="hardware-chip-outline"
          title={t('hw.empty')}
          text={t('common.noData')}
        />
      ) : (
        <View style={{ gap: 12 }}>
          {devices.map((device) => {
            const meta = CATEGORY_META[device.category] ?? CATEGORY_META.RELAY;
            const offline = !device.isOnline;
            const resMsg = testResult[device.id];

            return (
              <Card key={device.id} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 14,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: device.isOn && !offline ? colors.successBg : colors.surface2,
                    }}
                  >
                    <Ionicons
                      name={meta.icon}
                      size={22}
                      color={device.isOn && !offline ? colors.successTxt : colors.muted}
                    />
                  </View>

                  <View style={{ flex: 1, gap: 1 }}>
                    <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                      {device.name}
                    </Txt>
                    <Txt variant="caption" color="txtSub">
                      {device.location} · {device.model || 'Shelly'}
                    </Txt>
                    {device.ipAddress ? (
                      <Txt variant="caption" color="muted">
                        IP: {device.ipAddress} (ch: {device.channel ?? 0})
                      </Txt>
                    ) : null}
                  </View>

                  <Badge
                    label={offline ? t('hw.offline') : t('hw.online')}
                    tone={offline ? 'danger' : 'success'}
                  />
                </View>

                {resMsg ? (
                  <Txt
                    variant="caption"
                    color={resMsg.includes(t('hw.testFailed')) ? 'danger' : 'successTxt'}
                    style={{ fontFamily: fonts.semibold }}
                  >
                    {resMsg}
                  </Txt>
                ) : null}

                {device.ipAddress ? (
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                    <Button
                      title={t('hw.testConnection')}
                      icon="flash-outline"
                      variant="outline"
                      loading={testingId === device.id}
                      onPress={() => testConnection(device)}
                    />
                  </View>
                ) : null}
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}
