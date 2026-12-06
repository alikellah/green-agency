import React, { useCallback, useState } from 'react';
import { Alert, Linking, Platform, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  IconButton,
  Input,
  Loading,
  Screen,
  ScreenHeader,
  Sheet,
  Txt,
} from '@/components/ui';
import { AdminAgency, AdminArchiveStats, api, ShellyExportPreset } from '@/lib/api';
import { getApiUrl } from '@/lib/config';
import { useT } from '@/lib/i18n';
import { fonts, useTheme } from '@/lib/theme';

const EXPORT_PRESETS: { key: ShellyExportPreset; label: string; desc: string }[] = [
  { key: 'latest', label: 'État actuel (Direct)', desc: 'Dernier état consolidé des 31 colonnes par canal' },
  { key: '24h', label: 'Dernières 24h', desc: 'Tous les paquets et transitions des dernières 24 heures' },
  { key: '7d', label: '7 derniers jours', desc: 'Historique détaillé haute résolution (fenêtre Hot)' },
  { key: '30d', label: '30 derniers jours', desc: 'Historique mensuel consolidé sans perte de transitions' },
  { key: '90d', label: '90 derniers jours', desc: 'Archive complète sur un trimestre' },
  { key: 'custom', label: 'Dates personnalisées', desc: 'Choisir une date de début et une date de fin précises' },
];

function defaultDateOffset(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export default function AdminAgenciesScreen() {
  const t = useT();
  const { colors } = useTheme();
  const [agencies, setAgencies] = useState<AdminAgency[]>([]);
  const [archiveStats, setArchiveStats] = useState<AdminArchiveStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modal création d'agence
  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [networkCidr, setNetworkCidr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Modal extraction Excel Shelly par agence
  const [exportAgency, setExportAgency] = useState<AdminAgency | null>(null);
  const [exportPreset, setExportPreset] = useState<ShellyExportPreset>('24h');
  const [customFrom, setCustomFrom] = useState(() => defaultDateOffset(7));
  const [customTo, setCustomTo] = useState(() => defaultDateOffset(0));
  const [exporting, setExporting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [res, stats] = await Promise.all([
        api.getAdminAgencies(),
        api.getAdminArchiveStats().catch(() => null),
      ]);
      setAgencies(res);
      if (stats) setArchiveStats(stats);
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
    }, [loadData]),
  );

  async function handleCreate() {
    if (!name.trim() || !address.trim() || submitting) return;
    setSubmitting(true);
    try {
      await api.createAdminAgency({
        name: name.trim(),
        address: address.trim(),
        networkCidr: networkCidr.trim() || undefined,
      });
      setName('');
      setAddress('');
      setNetworkCidr('');
      setSheetOpen(false);
      await loadData();
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleArchive(agency: AdminAgency) {
    Alert.alert(t('adm.archiveAgency'), agency.name, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.confirm'),
        style: 'destructive',
        onPress: async () => {
          try {
            await api.archiveAdminAgency(agency.id);
            await loadData();
          } catch (e) {
            Alert.alert(t('common.error'), e instanceof Error ? e.message : t('common.error'));
          }
        },
      },
    ]);
  }

  async function handleCompactArchive() {
    if (compacting) return;
    setCompacting(true);
    try {
      const res = await api.compactAdminArchive();
      if (res.stats) setArchiveStats({ ...res.stats, mqtt: res.mqtt });
      Alert.alert(
        'Sauvegarde optimisée',
        'La compaction horaire et le nettoyage anti-saturation ont été exécutés avec succès.',
      );
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('common.error'));
    } finally {
      setCompacting(false);
    }
  }

  function openExportModal(agency: AdminAgency) {
    setExportAgency(agency);
    setExportPreset('24h');
  }

  async function handleDownloadShellyExcel() {
    if (!exportAgency || exporting) return;
    if (exportPreset === 'custom' && (!/^\d{4}-\d{2}-\d{2}$/.test(customFrom.trim()) || !/^\d{4}-\d{2}-\d{2}$/.test(customTo.trim()))) {
      Alert.alert('Format de date', 'Veuillez saisir les dates au format AAAA-MM-JJ (ex: 2026-11-27).');
      return;
    }

    setExporting(true);
    try {
      const ticketRes = await api.createShellyExportTicket(exportAgency.id, {
        preset: exportPreset,
        from: exportPreset === 'custom' ? customFrom.trim() : undefined,
        to: exportPreset === 'custom' ? customTo.trim() : undefined,
      });

      const base = getApiUrl().replace(/\/+$/, '');
      const downloadUrl = `${base}${ticketRes.path}`;

      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = '';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        await Linking.openURL(downloadUrl);
      }

      setExportAgency(null);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : 'Échec de génération du fichier Excel.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        loadData();
      }}
    >
      <ScreenHeader
        title={t('adm.agenciesTitle')}
        eyebrow={t('adm.agenciesEyebrow')}
        right={
          <IconButton
            icon="add"
            label={t('adm.addAgency')}
            onPress={() => setSheetOpen(true)}
          />
        }
      />

      {error ? (
        <View style={{ marginBottom: 8 }}>
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        </View>
      ) : null}

      {/* Carte de Supervision MQTT & Sauvegarde Active Anti-Saturation */}
      {archiveStats ? (
        <Card style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="shield-checkmark" size={18} color={colors.purple} />
              <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                {t('adm.archiveGuardTitle')}
              </Txt>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Badge
                label={archiveStats.mqtt?.connected ? 'MQTT Connecté' : 'Wi-Fi + Prêt MQTT'}
                tone={archiveStats.mqtt?.connected ? 'success' : 'purple'}
              />
              <Pressable
                onPress={handleCompactArchive}
                disabled={compacting}
                style={({ pressed }) => ({
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 999,
                  backgroundColor: colors.surface2,
                  opacity: pressed || compacting ? 0.65 : 1,
                })}
              >
                <Txt variant="label" style={{ color: colors.txt }}>
                  {compacting ? '…' : t('adm.archiveCompact')}
                </Txt>
              </Pressable>
            </View>
          </View>

          {/* Jauge mémoire d'archive */}
          <View style={{ height: 6, borderRadius: 999, backgroundColor: colors.surface2, overflow: 'hidden' }}>
            <View
              style={{
                width: `${Math.max(2, Math.min(100, archiveStats.usagePercent))}%`,
                height: '100%',
                backgroundColor: archiveStats.usagePercent > 80 ? colors.dangerTxt : colors.lime,
              }}
            />
          </View>

          <Txt variant="caption" color="txtSub">
            {archiveStats.totalArchiveRows} / {archiveStats.maxArchiveRows} paquets archivés (~{archiveStats.estimatedSizeKb} Ko) · Hot {archiveStats.hotWindowDays}j · Rétention {archiveStats.retentionDays}j
          </Txt>
        </Card>
      ) : null}

      {loading ? (
        <Loading />
      ) : agencies.length === 0 ? (
        <EmptyState
          icon="business-outline"
          title={t('adm.agenciesTitle')}
          text={t('common.noData')}
        />
      ) : (
        <View style={{ gap: 12 }}>
          {agencies.map((agency) => {
            const archivedCount = archiveStats?.perAgencyCounts?.[agency.id] ?? 0;
            return (
              <Card key={agency.id} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                      {agency.name}
                    </Txt>
                    <Txt variant="caption" color="txtSub">
                      {agency.address}
                    </Txt>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Badge
                      label={agency.isActive ? t('common.active') : t('common.inactive')}
                      tone={agency.isActive ? 'success' : 'neutral'}
                    />
                    <IconButton
                      icon="archive-outline"
                      primary={false}
                      label={t('adm.archiveAgency')}
                      onPress={() => handleArchive(agency)}
                    />
                  </View>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  {agency.networkCidr ? <Badge label={`CIDR: ${agency.networkCidr}`} tone="neutral" /> : null}
                  <Badge label={`${archivedCount} paquet(s) Shelly`} tone="purple" />
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <Txt variant="caption" color="muted">
                    {t('adm.agencyDetails', {
                      users: agency._count?.users || 0,
                      devs: agency._count?.devices || 0,
                      locks: agency._count?.locks || 0,
                    })}
                  </Txt>

                  {/* Bouton Extraction Shelly (.xlsx) directement à côté de chaque agence */}
                  <Pressable
                    onPress={() => openExportModal(agency)}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('adm.exportShelly')} ${agency.name}`}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 14,
                      paddingVertical: 9,
                      borderRadius: 12,
                      backgroundColor: colors.purple,
                      opacity: pressed ? 0.82 : 1,
                    })}
                  >
                    <Ionicons name="download-outline" size={16} color={colors.onPurple} />
                    <Txt variant="caption" style={{ color: colors.onPurple, fontFamily: fonts.bold }}>
                      {t('adm.exportShelly')}
                    </Txt>
                  </Pressable>
                </View>
              </Card>
            );
          })}
        </View>
      )}

      {/* Modal Extraction Shelly (.xlsx) selon l'intervalle choisi */}
      <Sheet
        visible={Boolean(exportAgency)}
        title={t('adm.exportTitle', { name: exportAgency?.name || '' })}
        onClose={() => setExportAgency(null)}
      >
        <View style={{ gap: 14 }}>
          <Txt variant="caption" color="txtSub">
            Génère un classeur Excel conforme au modèle <Txt variant="caption" style={{ fontFamily: fonts.bold }}>shelly_inputs_all_complet.xlsx</Txt> (feuille <Txt variant="caption" style={{ fontFamily: fonts.bold }}>device_channels</Txt> à 31 colonnes + synthèse de l'agence).
          </Txt>

          <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
            {t('adm.exportPeriod')}
          </Txt>

          <View style={{ gap: 8 }}>
            {EXPORT_PRESETS.map((opt) => {
              const selected = exportPreset === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setExportPreset(opt.key)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    padding: 12,
                    borderRadius: 14,
                    borderWidth: 1.5,
                    borderColor: selected ? colors.purple : colors.border,
                    backgroundColor: selected ? colors.purpleBg : colors.surface2,
                  }}
                >
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={selected ? colors.purple : colors.muted}
                  />
                  <View style={{ flex: 1 }}>
                    <Txt variant="body" style={{ fontFamily: fonts.bold, color: selected ? colors.purpleTxt : colors.txt }}>
                      {opt.label}
                    </Txt>
                    <Txt variant="caption" color="txtSub">
                      {opt.desc}
                    </Txt>
                  </View>
                </Pressable>
              );
            })}
          </View>

          {exportPreset === 'custom' ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Input
                  label="Du (AAAA-MM-JJ)"
                  value={customFrom}
                  onChangeText={setCustomFrom}
                  placeholder="2026-11-01"
                  autoCapitalize="none"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label="Au (AAAA-MM-JJ)"
                  value={customTo}
                  onChangeText={setCustomTo}
                  placeholder="2026-11-27"
                  autoCapitalize="none"
                />
              </View>
            </View>
          ) : null}

          <Button
            title={t('adm.exportDownload')}
            icon="download-outline"
            variant="purple"
            loading={exporting}
            disabled={exporting}
            onPress={handleDownloadShellyExcel}
          />
        </View>
      </Sheet>

      {/* Modal Création Agence */}
      <Sheet
        visible={sheetOpen}
        title={t('adm.addAgency')}
        onClose={() => setSheetOpen(false)}
      >
        <View style={{ gap: 14 }}>
          <Input
            label={t('adm.agencyName')}
            value={name}
            onChangeText={setName}
            placeholder="Ex: Agence Casablanca Finance City"
          />
          <Input
            label={t('adm.agencyAddress')}
            value={address}
            onChangeText={setAddress}
            placeholder="Ex: Bd de l'Aéropostale, Casablanca"
          />
          <Input
            label={t('adm.networkCidr')}
            value={networkCidr}
            onChangeText={setNetworkCidr}
            placeholder="Ex: 192.168.10.0/24"
            autoCapitalize="none"
          />
          <Button
            title={t('common.save')}
            icon="checkmark"
            variant="primary"
            loading={submitting}
            disabled={!name.trim() || !address.trim() || submitting}
            onPress={handleCreate}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
