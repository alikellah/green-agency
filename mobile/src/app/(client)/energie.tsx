import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, IconButton, Loading, Screen, ScreenHeader, SectionTitle, Sheet, StatTile, Txt } from '@/components/ui';
import { api, BillingData } from '@/lib/api';
import { formatKwh, formatMAD } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { fonts, useTheme } from '@/lib/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
type PosteKey = 'hvac' | 'lighting' | 'it';

const POSTES: ReadonlyArray<{ key: PosteKey; label: string; icon: IconName }> = [
  { key: 'hvac', label: 'Climatisation', icon: 'snow-outline' },
  { key: 'lighting', label: 'Éclairage', icon: 'bulb-outline' },
  { key: 'it', label: 'IT & autres', icon: 'hardware-chip-outline' },
];

const posteOf = (category?: string): PosteKey =>
  category === 'HVAC' ? 'hvac' : category === 'LIGHTING' ? 'lighting' : 'it';

/** Répartition par poste (agrégation de `byDevice`, compteurs exclus pour éviter le double comptage). */
function PosteBreakdown({ byDevice }: { byDevice: BillingData['byDevice'] }) {
  const { colors } = useTheme();

  const rows = useMemo(() => {
    const acc: Record<PosteKey, number> = { hvac: 0, lighting: 0, it: 0 };
    for (const d of byDevice) {
      if (d.category === 'METER') continue;
      acc[posteOf(d.category)] += d.kwh ?? 0;
    }
    const total = acc.hvac + acc.lighting + acc.it;
    return POSTES.map((p) => ({ ...p, kwh: acc[p.key], pct: total > 0 ? (acc[p.key] / total) * 100 : 0 }));
  }, [byDevice]);

  return (
    <Card style={{ gap: 12, padding: 16 }}>
      <Txt variant="heading">Répartition par poste</Txt>
      {rows.map((r) => (
        <View key={r.key} style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name={r.icon} size={16} color={colors.lime} />
            <Txt variant="body" numberOfLines={1} style={{ flex: 1, flexShrink: 1 }}>
              {r.label}
            </Txt>
            <Txt variant="caption" color="txtSub" style={{ flexShrink: 0 }}>
              {formatKwh(r.kwh)} · {Math.round(r.pct)}%
            </Txt>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surface2, overflow: 'hidden' }}>
            <View style={{ width: `${Math.min(100, r.pct)}%`, height: '100%', borderRadius: 3, backgroundColor: colors.lime }} />
          </View>
        </View>
      ))}
    </Card>
  );
}

export default function EnergyScreen() {
  const { colors } = useTheme();
  const t = useT();

  const [billing, setBilling] = useState<BillingData | null>(null);
  const [historyCycles, setHistoryCycles] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [savingDay, setSavingDay] = useState(false);

  const load = useCallback(async () => {
    try {
      const [bData, hData] = await Promise.all([api.getBilling(), api.getEnergyHistory(undefined, 6)]);
      setBilling(bData);
      setSelectedDay(bData.config.billingDay);
      setHistoryCycles(hData.cycles || []);
      setError(null);
    } catch (e: any) {
      setError(e.message || t('common.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const handleSaveDay = async () => {
    setSavingDay(true);
    try {
      await api.saveEnergyConfig({ billingDay: selectedDay });
      setSheetOpen(false);
      await load();
    } catch (e: any) {
      setError(e.message || 'Erreur enregistrement');
    } finally {
      setSavingDay(false);
    }
  };

  const isSelective = billing?.current.mode === 'selective';
  const comparison = billing?.comparison;

  return (
    <Screen scroll={false}>
      <FlatList
        data={billing?.byDevice || []}
        keyExtractor={(item) => item.deviceId}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 12 }}
        ListHeaderComponent={
          <View style={{ gap: 16, marginBottom: 8 }}>
            <ScreenHeader
              eyebrow={t('nrg.eyebrow')}
              title={t('nrg.title')}
              right={<IconButton icon="calendar-outline" onPress={() => setSheetOpen(true)} label={t('nrg.changeBillingDay')} />}
            />

            {error ? <ErrorBanner message={error} onRetry={() => void load()} onDismiss={() => setError(null)} /> : null}

            {/* Bandeau facturation — flexShrink pour éviter tout débordement */}
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14 }}>
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 12,
                  backgroundColor: colors.surface2,
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="calendar" size={20} color={colors.lime} />
              </View>
              <View style={{ flex: 1, flexShrink: 1, minWidth: 0 }}>
                <Txt variant="body" numberOfLines={2} style={{ fontFamily: fonts.bold, flexShrink: 1 }}>
                  {t('nrg.billingDayLabel', { day: String(billing?.config.billingDay ?? 1) })}
                </Txt>
                <Txt variant="caption" color="txtSub" numberOfLines={1} style={{ flexShrink: 1 }}>
                  Cycle en cours : jusqu&apos;au{' '}
                  {billing?.current.to ? new Date(billing.current.to).toLocaleDateString() : 'fin de cycle'}
                </Txt>
              </View>
              <Pressable onPress={() => setSheetOpen(true)} hitSlop={8} style={{ paddingVertical: 6, paddingHorizontal: 4, flexShrink: 0 }}>
                <Txt variant="caption" style={{ color: colors.lime, fontFamily: fonts.bold }}>
                  Modifier
                </Txt>
              </Pressable>
            </Card>

            {/* Grille KPI 2x2 */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              <StatTile icon="flash-outline" label={t('nrg.consumption')} value={formatKwh(billing?.current.kwh ?? 0)} />
              <StatTile icon="cash-outline" label={t('nrg.cost')} value={formatMAD(billing?.current.cost ?? 0)} tone="success" />
              <StatTile
                icon={isSelective ? 'alert-circle-outline' : 'trending-up-outline'}
                label={t('nrg.tariffMode')}
                value={isSelective ? t('nrg.selective') : t('nrg.progressive')}
                tone={isSelective ? 'danger' : 'neutral'}
              />
              <StatTile icon="pie-chart-outline" label={t('nrg.forecast')} value={formatMAD(billing?.forecast.cost ?? 0)} />
            </View>

            {/* Répartition par poste */}
            {billing?.byDevice?.length ? <PosteBreakdown byDevice={billing.byDevice} /> : null}

            {/* Comparaison M-1 */}
            <Card style={{ gap: 8, padding: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Txt variant="heading" style={{ flex: 1, flexShrink: 1 }}>
                  {t('nrg.comparisonLastMonth')}
                </Txt>
                <Badge
                  label={
                    comparison?.costPct !== null && comparison?.costPct !== undefined
                      ? `${comparison.costPct > 0 ? '+' : ''}${comparison.costPct}%`
                      : 'N/A'
                  }
                  tone={(comparison?.costPct ?? 0) <= 0 ? 'success' : 'danger'}
                />
              </View>
              <Txt variant="caption" color="txtSub">
                {t('nrg.lastMonthSamePeriod')} : {formatMAD(billing?.previousToDate.cost ?? 0)} ({formatKwh(billing?.previousToDate.kwh ?? 0)})
              </Txt>
              <Txt variant="caption" color="muted">
                {t('nrg.lastMonthFull', {
                  kwh: String(billing?.previous.kwh ?? 0),
                  cost: formatMAD(billing?.previous.cost ?? 0),
                })}
              </Txt>
            </Card>

            {/* Tranches */}
            {billing?.current.breakdown && billing.current.breakdown.length > 0 ? (
              <Card style={{ gap: 10, padding: 16 }}>
                <Txt variant="heading">{t('nrg.tranchesGrid')}</Txt>
                {billing.current.breakdown.map((line, idx) => (
                  <View
                    key={idx}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      paddingVertical: 4,
                      borderBottomWidth: idx < billing.current.breakdown.length - 1 ? 0.5 : 0,
                      borderBottomColor: colors.surface2,
                    }}
                  >
                    <View style={{ flex: 1, flexShrink: 1 }}>
                      <Txt variant="body" numberOfLines={1} style={{ fontFamily: fonts.semibold }}>
                        {line.to !== null ? t('nrg.trancheUpTo', { kwh: String(line.to) }) : t('nrg.trancheAbove', { kwh: String(line.from) })}
                      </Txt>
                      <Txt variant="caption" color="muted">
                        {t('nrg.rate', { rate: line.rate.toFixed(4) })}
                      </Txt>
                    </View>
                    <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                      <Txt variant="body" style={{ fontFamily: fonts.bold, color: colors.lime }}>
                        {formatMAD(line.amount)}
                      </Txt>
                      <Txt variant="caption" color="txtSub">
                        {formatKwh(line.kwh)}
                      </Txt>
                    </View>
                  </View>
                ))}
              </Card>
            ) : null}

            {/* Historique */}
            {historyCycles.length > 0 ? (
              <View style={{ gap: 10 }}>
                <SectionTitle>{t('nrg.historyTitle')}</SectionTitle>
                {historyCycles.map((cycle, idx) => (
                  <Card key={idx} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, gap: 10 }}>
                    <View style={{ flex: 1, flexShrink: 1, gap: 2 }}>
                      <Txt variant="body" style={{ fontFamily: fonts.bold, textTransform: 'capitalize' }} numberOfLines={1}>
                        {cycle.monthLabel}
                      </Txt>
                      <Txt variant="caption" color="txtSub" numberOfLines={1}>
                        {formatKwh(cycle.kwh)}
                      </Txt>
                    </View>
                    <Txt variant="heading" style={{ color: colors.lime, flexShrink: 0 }}>
                      {formatMAD(cycle.cost)}
                    </Txt>
                  </Card>
                ))}
              </View>
            ) : null}

            <SectionTitle>{t('nrg.byDevice')}</SectionTitle>
          </View>
        }
        ListEmptyComponent={
          loading ? <Loading /> : <EmptyState icon="flash-outline" title="Aucune donnée" text="La consommation apparaîtra ici." />
        }
        renderItem={({ item }) => (
          <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, gap: 10 }}>
            <View style={{ flex: 1, flexShrink: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Txt variant="body" numberOfLines={1} style={{ fontFamily: fonts.bold, flexShrink: 1 }}>
                  {item.name}
                </Txt>
                {item.isMainMeter ? (
                  <Badge label="Compteur Principal" tone="success" />
                ) : item.category === 'METER' ? (
                  <Badge label="Compteur" tone="neutral" />
                ) : null}
              </View>
              <Txt variant="caption" color="txtSub" numberOfLines={1}>
                {item.location} · {item.share}% du total
              </Txt>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 2, flexShrink: 0 }}>
              <Txt variant="body" style={{ fontFamily: fonts.bold, color: colors.txt }}>
                {formatKwh(item.kwh)}
              </Txt>
              <Txt variant="caption" style={{ color: colors.lime }}>
                {formatMAD(item.cost)}
              </Txt>
            </View>
          </Card>
        )}
      />

      <Sheet visible={sheetOpen} onClose={() => setSheetOpen(false)} title={t('nrg.billingDayModalTitle')}>
        <View style={{ gap: 16 }}>
          <Txt variant="caption" color="txtSub">
            {t('nrg.billingDayHint')}
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => (
              <Chip key={day} label={String(day)} active={selectedDay === day} onPress={() => setSelectedDay(day)} />
            ))}
          </View>
          <Button title={t('common.save')} onPress={handleSaveDay} loading={savingDay} />
        </View>
      </Sheet>
    </Screen>
  );
}
