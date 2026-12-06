import React, { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, Switch, View } from 'react-native';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, IconButton, Input, Loading, Screen, ScreenHeader, Sheet, StatTile, Txt } from '@/components/ui';
import { api, Device, Lock, Scenario } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { fonts, useTheme } from '@/lib/theme';

export default function ScenariosScreen() {
  const router = useRouter();
  const navigation = useNavigation<any>();
  const { colors } = useTheme();
  const t = useT();

  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [locks, setLocks] = useState<Lock[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Formulaire de création
  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [trigType, setTrigType] = useState<'LOCK_OPENED' | 'LOCK_CLOSED' | 'SCHEDULE'>('LOCK_OPENED');
  const [selectedLockIds, setSelectedLockIds] = useState<string[]>([]);
  const [scheduleHour, setScheduleHour] = useState('08');
  const [scheduleMinute, setScheduleMinute] = useState('00');
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([]);
  const [command, setCommand] = useState<'ON' | 'OFF' | 'TOGGLE'>('ON');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [scnList, lockList, devList] = await Promise.all([
        api.getScenarios(),
        api.getLocks(),
        api.getDevices(),
      ]);
      setScenarios(scnList);
      setLocks(lockList);
      setDevices(devList);
      if (lockList.length > 0) {
        setSelectedLockIds((prev) => (prev.length === 0 ? [lockList[0].id] : prev));
      }
      if (devList.length > 0) {
        setSelectedDeviceIds((prev) => (prev.length === 0 ? [devList[0].id] : prev));
      }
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
    }, [load])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const handleToggle = async (scenario: Scenario) => {
    const prev = scenario.isActive;
    setScenarios((list) => list.map((s) => (s.id === scenario.id ? { ...s, isActive: !prev } : s)));
    try {
      const updated = await api.toggleScenario(scenario.id);
      setScenarios((list) => list.map((s) => (s.id === scenario.id ? updated : s)));
    } catch (e: any) {
      setScenarios((list) => list.map((s) => (s.id === scenario.id ? { ...s, isActive: prev } : s)));
      Alert.alert(t('common.error'), e.message || 'Action impossible');
    }
  };

  const handleDelete = (id: string) => {
    Alert.alert(t('scn.deleteConfirm'), t('scn.deleteConfirmText'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteScenario(id);
            setScenarios((list) => list.filter((s) => s.id !== id));
          } catch (e: any) {
            Alert.alert(t('common.error'), e.message);
          }
        },
      },
    ]);
  };

  const toggleLockId = (id: string) => {
    setSelectedLockIds((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]
    );
  };

  const toggleDeviceId = (id: string) => {
    setSelectedDeviceIds((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id]
    );
  };

  const handleCreate = async () => {
    if (!name.trim()) {
      setFormError(t('scn.name') + ' obligatoire');
      return;
    }
    if ((trigType === 'LOCK_OPENED' || trigType === 'LOCK_CLOSED') && selectedLockIds.length === 0) {
      setFormError('Veuillez sélectionner au moins une serrure');
      return;
    }
    if (selectedDeviceIds.length === 0) {
      setFormError('Veuillez sélectionner au moins un équipement');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const scheduleExpr = trigType === 'SCHEDULE' ? `${scheduleMinute} ${scheduleHour} * * *` : undefined;
      const trigger = {
        type: trigType,
        lockId: trigType !== 'SCHEDULE' ? selectedLockIds.join(',') : undefined,
        scheduleExpr,
      };
      const actions = selectedDeviceIds.map((deviceId, order) => ({
        deviceId,
        command,
        delayMs: 0,
        order,
      }));

      const created = await api.createScenario({
        name: name.trim(),
        description: description.trim() || undefined,
        trigger,
        actions,
      });

      setScenarios((list) => [created, ...list]);
      setSheetOpen(false);
      setName('');
      setDescription('');
    } catch (e: any) {
      setFormError(e.message || 'Erreur création');
    } finally {
      setSaving(false);
    }
  };

  const renderTriggerDesc = (s: Scenario) => {
    if (s.trigger?.type === 'LOCK_OPENED' || s.trigger?.type === 'LOCK_CLOSED') {
      const icon = s.trigger.type === 'LOCK_OPENED' ? '🟢 À l\'ouverture de' : '🔴 À la fermeture de';
      const lockIds = (s.trigger.lockId || '').split(',').map((id) => id.trim()).filter(Boolean);
      let lockNames = '';
      if (lockIds.length > 0) {
        lockNames = lockIds
          .map((id) => locks.find((l) => l.id === id)?.name || (s.trigger?.lock?.id === id ? s.trigger?.lock?.name : null) || id)
          .join(', ');
      } else {
        lockNames = s.trigger.lock?.name || 'Serrure';
      }
      return `${icon} : ${lockNames}`;
    }
    if (s.trigger?.type === 'SCHEDULE') {
      return `⏰ Horaire : ${s.trigger.scheduleExpr || 'Programmé'}`;
    }
    return 'Déclencheur personnalisé';
  };

  return (
    <Screen scroll={false}>
      <FlatList
        data={scenarios}
        keyExtractor={(item) => item.id}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 12 }}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 8 }}>
            <ScreenHeader
              eyebrow={t('scn.eyebrow')}
              title={t('scn.title')}
              right={<IconButton icon="add" tone="purple" onPress={() => setSheetOpen(true)} label={t('scn.create')} />}
            />
            {error ? <ErrorBanner message={error} onRetry={() => void load()} onDismiss={() => setError(null)} /> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <Loading />
          ) : (
            <EmptyState icon="git-network-outline" title={t('scn.empty')} text={t('scn.emptyText')} />
          )
        }
        renderItem={({ item }) => (
          <Card style={{ gap: 12, padding: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                  {item.name}
                </Txt>
                {item.description ? (
                  <Txt variant="caption" color="txtSub">
                    {item.description}
                  </Txt>
                ) : null}
              </View>
              <Switch
                value={item.isActive}
                onValueChange={() => handleToggle(item)}
                trackColor={{ false: colors.surface2, true: colors.purple }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={{ backgroundColor: colors.surface2, padding: 10, borderRadius: 12, gap: 4 }}>
              <Txt variant="caption" style={{ fontFamily: fonts.semibold, color: colors.txt }}>
                {renderTriggerDesc(item)}
              </Txt>
              {item.actions && item.actions.length > 0 ? (
                <Txt variant="caption" color="txtSub">
                  ➔ Action : {item.actions[0].command} sur{' '}
                  {item.actions.map((a) => a.device?.name || 'Équipement').join(', ')}
                </Txt>
              ) : null}
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Txt variant="caption" color="muted">
                {item.lastFiredAt
                  ? t('scn.lastFired', { when: formatDateTime(item.lastFiredAt) })
                  : t('scn.fireCount', { count: item.fireCount })}
              </Txt>
              <Pressable onPress={() => handleDelete(item.id)} hitSlop={10}>
                <Ionicons name="trash-outline" size={18} color={colors.dangerTxt} />
              </Pressable>
            </View>
          </Card>
        )}
      />

      <Sheet visible={sheetOpen} onClose={() => setSheetOpen(false)} title={t('scn.create')}>
        <View style={{ gap: 14 }}>
          {formError ? <ErrorBanner message={formError} onDismiss={() => setFormError(null)} /> : null}

          <Input label={t('scn.name')} placeholder={t('scn.namePh')} value={name} onChangeText={setName} />

          <Input label={t('scn.desc')} placeholder={t('scn.descPh')} value={description} onChangeText={setDescription} />

          {/* Type de déclencheur */}
          <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
            {t('scn.trigger')}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Chip
              label={t('scn.trigLockOpen')}
              active={trigType === 'LOCK_OPENED'}
              onPress={() => setTrigType('LOCK_OPENED')}
            />
            <Chip
              label={t('scn.trigLockClose')}
              active={trigType === 'LOCK_CLOSED'}
              onPress={() => setTrigType('LOCK_CLOSED')}
            />
            <Chip
              label={t('scn.trigSchedule')}
              active={trigType === 'SCHEDULE'}
              onPress={() => setTrigType('SCHEDULE')}
            />
          </View>

          {/* Sélection de serrures (multiple) */}
          {trigType !== 'SCHEDULE' && (
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Txt variant="label" color="muted">
                  {t('scn.selectLock')} ({selectedLockIds.length} sélectionnée{selectedLockIds.length > 1 ? 's' : ''})
                </Txt>
                {locks.length > 1 ? (
                  <Pressable
                    onPress={() =>
                      setSelectedLockIds(
                        selectedLockIds.length === locks.length ? [locks[0].id] : locks.map((l) => l.id)
                      )
                    }
                  >
                    <Txt variant="caption" style={{ color: colors.lime, fontFamily: fonts.bold }}>
                      {selectedLockIds.length === locks.length ? 'Désélectionner' : 'Tout sélectionner'}
                    </Txt>
                  </Pressable>
                ) : null}
              </View>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {locks.map((l) => {
                  const active = selectedLockIds.includes(l.id);
                  return (
                    <Chip
                      key={l.id}
                      label={active ? `✓ ${l.name}` : l.name}
                      active={active}
                      onPress={() => toggleLockId(l.id)}
                    />
                  );
                })}
              </View>
            </View>
          )}

          {/* Heure pour SCHEDULE */}
          {trigType === 'SCHEDULE' && (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Input label="Heure (00-23)" value={scheduleHour} onChangeText={setScheduleHour} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <Input label="Minute (00-59)" value={scheduleMinute} onChangeText={setScheduleMinute} keyboardType="numeric" />
              </View>
            </View>
          )}

          {/* Action sur équipements (multiple) */}
          <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
            {t('scn.actions')}
          </Txt>
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Txt variant="caption" color="txtSub">
                {t('scn.device')} ({selectedDeviceIds.length} sélectionné{selectedDeviceIds.length > 1 ? 's' : ''})
              </Txt>
              {devices.length > 1 ? (
                <Pressable
                  onPress={() =>
                    setSelectedDeviceIds(
                      selectedDeviceIds.length === devices.length ? [devices[0].id] : devices.map((d) => d.id)
                    )
                  }
                >
                  <Txt variant="caption" style={{ color: colors.lime, fontFamily: fonts.bold }}>
                    {selectedDeviceIds.length === devices.length ? 'Désélectionner' : 'Tout sélectionner'}
                  </Txt>
                </Pressable>
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {devices.map((d) => {
                const active = selectedDeviceIds.includes(d.id);
                return (
                  <Chip
                    key={d.id}
                    label={active ? `✓ ${d.name}` : d.name}
                    active={active}
                    onPress={() => toggleDeviceId(d.id)}
                  />
                );
              })}
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Txt variant="caption" color="txtSub">
              {t('scn.command')}
            </Txt>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Chip label={t('scn.on')} active={command === 'ON'} onPress={() => setCommand('ON')} />
              <Chip label={t('scn.off')} active={command === 'OFF'} onPress={() => setCommand('OFF')} />
              <Chip label={t('scn.toggle')} active={command === 'TOGGLE'} onPress={() => setCommand('TOGGLE')} />
            </View>
          </View>

          <Button title={t('common.save')} variant="purple" onPress={handleCreate} loading={saving} disabled={!name.trim()} />
        </View>
      </Sheet>
    </Screen>
  );
}
