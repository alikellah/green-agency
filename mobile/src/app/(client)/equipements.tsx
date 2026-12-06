import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Switch, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  Button,
  Card,
  Chip,
  ChipRow,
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
import { api, Device, DeviceCategory, DiscoveredShellyDevice } from '@/lib/api';
import { CATEGORY_META, categoryLabel, formatWatts, isCoverDevice } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useRealtimeEvent } from '@/lib/realtime';
import {
  ApShellyInfo,
  discoverAllShellyOnWifi,
  probeShellyAccessPoint,
  provisionShellyToAgencyWifi,
  ScannedWifiNetwork,
  scanWifiNetworksFromShellyAp,
  ShellyMqttProvisionConfig,
  waitForShellyOnAgencyWifi,
} from '@/lib/shellyDiscovery';
import { fonts, useTheme } from '@/lib/theme';

const DEVICE_TYPES: ReadonlyArray<{
  key: DeviceCategory;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}> = [
  { key: 'LIGHTING', icon: 'bulb-outline' },
  { key: 'HVAC', icon: 'snow-outline' },
  { key: 'HEATING', icon: 'flame-outline' },
  { key: 'SHUTTER', icon: 'albums-outline' },
  { key: 'CURTAIN', icon: 'swap-horizontal-outline' },
  { key: 'METER', icon: 'speedometer-outline' },
  { key: 'RELAY', icon: 'power-outline' },
];

function formatMacShort(deviceId?: string | null): string | null {
  if (!deviceId) return null;
  const mac = deviceId.split(':')[0]?.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  if (!mac || mac.length < 6) return deviceId;
  return mac.match(/.{1,2}/g)?.join(':') ?? mac;
}

function DeviceRow({
  device,
  pending,
  onCommand,
  onOpenSettings,
}: {
  device: Device;
  pending: boolean;
  onCommand: (device: Device, action: 'on' | 'off' | 'open' | 'close' | 'stop') => void;
  onOpenSettings: (device: Device) => void;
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
        gap: 12,
        padding: 14,
        borderColor: device.isOn ? (isPurple ? colors.purple : colors.lime) : colors.border,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable
          onPress={() => onOpenSettings(device)}
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: device.isOn ? activeBg : colors.surface2,
          }}
        >
          <Ionicons
            name={meta.icon}
            size={22}
            color={device.isOn ? activeFg : colors.muted}
          />
        </Pressable>

        <Pressable onPress={() => onOpenSettings(device)} style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Txt variant="body" numberOfLines={1} style={{ fontFamily: fonts.bold, flexShrink: 1 }}>
              {device.name}
            </Txt>
            {device.isCritical ? <Badge label="Critique" tone="purple" /> : null}
          </View>
          <Txt variant="caption" color="txtSub" numberOfLines={1}>
            {categoryLabel(device.category)} · {device.location}
          </Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: offline ? colors.danger : colors.lime,
              }}
            />
            <Txt variant="caption" color="muted" numberOfLines={1}>
              {offline
                ? t('common.offline')
                : cover
                  ? device.isOn
                    ? 'Ouvert'
                    : 'Fermé'
                  : isMeter
                    ? `${t('common.online')} · ${formatWatts(device.powerWatts)}`
                    : device.isOn
                      ? `${t('dev.on')} · ${formatWatts(device.powerWatts)}`
                      : t('dev.off')}
            </Txt>
          </View>
        </Pressable>

        {/* Commande directe + Bouton Paramètres/Infos */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {isMeter ? (
            <Txt variant="body" style={{ color: colors.lime, fontFamily: fonts.bold }}>
              {formatWatts(device.powerWatts)}
            </Txt>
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

          <Pressable
            onPress={() => onOpenSettings(device)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Paramètres de ${device.name}`}
            style={({ pressed }) => ({
              width: 36,
              height: 36,
              borderRadius: 11,
              backgroundColor: colors.surface2,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Ionicons name="settings-outline" size={18} color={colors.txtSub} />
          </Pressable>
        </View>
      </View>

      {/* Boutons toujours visibles et actifs pour Volet & Rideaux : Ouvrir / Stop / Fermer */}
      {cover ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            disabled={pending}
            onPress={() => onCommand(device, 'open')}
            style={({ pressed }) => ({
              flex: 1,
              height: 38,
              borderRadius: 11,
              backgroundColor: colors.purple,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              opacity: pressed || pending ? 0.7 : 1,
            })}
          >
            <Ionicons name="chevron-up" size={16} color={colors.onPurple} />
            <Txt variant="caption" style={{ color: colors.onPurple, fontFamily: fonts.bold }}>
              Ouvrir
            </Txt>
          </Pressable>
          <Pressable
            disabled={pending}
            onPress={() => onCommand(device, 'stop')}
            style={({ pressed }) => ({
              flex: 0.75,
              height: 38,
              borderRadius: 11,
              backgroundColor: colors.surface2,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              opacity: pressed || pending ? 0.7 : 1,
            })}
          >
            <Ionicons name="pause" size={14} color={colors.txt} />
            <Txt variant="caption" style={{ color: colors.txt, fontFamily: fonts.bold }}>
              Stop
            </Txt>
          </Pressable>
          <Pressable
            disabled={pending || Boolean(device.isCritical)}
            onPress={() => onCommand(device, 'close')}
            style={({ pressed }) => ({
              flex: 1,
              height: 38,
              borderRadius: 11,
              backgroundColor: colors.surface2,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              opacity: pressed || pending || device.isCritical ? 0.65 : 1,
            })}
          >
            <Ionicons name="chevron-down" size={16} color={colors.txt} />
            <Txt variant="caption" style={{ color: colors.txt, fontFamily: fonts.bold }}>
              Fermer
            </Txt>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );
}

export default function DevicesScreen() {
  const { colors } = useTheme();
  const t = useT();

  const [devices, setDevices] = useState<Device[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const pendingRef = useRef<Set<string>>(new Set());

  // ── Modale d'ajout d'équipement (Zero-IP Shelly Smart Discovery) ──
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<'wifi_scan' | 'new_ap'>('wifi_scan');

  // Scan Wi-Fi automatique
  const [scanningWifi, setScanningWifi] = useState(false);
  const [discoveredList, setDiscoveredList] = useState<DiscoveredShellyDevice[]>([]);
  const [selectedShelly, setSelectedShelly] = useState<DiscoveredShellyDevice | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<number>(0);

  // Mode Jumelage Nouveau Shelly (Point d'Accès 192.168.33.1)
  const [apShelly, setApShelly] = useState<ApShellyInfo | null>(null);
  const [wifiNetworks, setWifiNetworks] = useState<ScannedWifiNetwork[]>([]);
  const [scanningApWifi, setScanningApWifi] = useState(false);
  const [agencySsid, setAgencySsid] = useState('');
  const [agencyWifiPass, setAgencyWifiPass] = useState('');
  const [pairingStatus, setPairingStatus] = useState<string | null>(null);

  // Champs communs d'ajout
  const [newName, setNewName] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newCategory, setNewCategory] = useState<DeviceCategory>('LIGHTING');
  const [setAsMainMeter, setSetAsMainMeter] = useState(false);
  const [isCritical, setIsCritical] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // ── Modale Paramètres & Infos d'un équipement existant ──
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [editName, setEditName] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editCategory, setEditCategory] = useState<DeviceCategory>('LIGHTING');
  const [editChannel, setEditChannel] = useState<number>(0);
  const [editCritical, setEditCritical] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [syncingDevice, setSyncingDevice] = useState(false);
  const [deletingDevice, setDeletingDevice] = useState(false);
  const [editNotice, setEditNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await api.getDevices();
      setDevices((prev) =>
        list.map((d) => (pendingRef.current.has(d.id) ? (prev.find((p) => p.id === d.id) ?? d) : d)),
      );
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chargement impossible.');
    } finally {
      setInitialLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useRealtimeEvent('device:updated', (updated: Device) => {
    if (!updated?.id || pendingRef.current.has(updated.id)) return;
    setDevices((prev) => prev.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)));
    setEditingDevice((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
  });
  useRealtimeEvent('device:deleted', (payload: { id?: string }) => {
    if (payload?.id) setDevices((prev) => prev.filter((d) => d.id !== payload.id));
  });
  useRealtimeEvent('device:created', (payload: Device) => {
    if (payload?.id) setDevices((prev) => (prev.some((d) => d.id === payload.id) ? prev : [...prev, payload]));
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const setPendingFor = useCallback((id: string, isPending: boolean) => {
    if (isPending) pendingRef.current.add(id);
    else pendingRef.current.delete(id);
    setPending(new Set(pendingRef.current));
  }, []);

  const onCommand = useCallback(
    async (device: Device, action: 'on' | 'off' | 'open' | 'close' | 'stop') => {
      setActionError(null);
      setPendingFor(device.id, true);
      const optimisticOn =
        action === 'on' || action === 'open'
          ? true
          : action === 'off' || action === 'close'
            ? false
            : device.isOn;
      setDevices((prev) => prev.map((d) => (d.id === device.id ? { ...d, isOn: optimisticOn } : d)));
      try {
        const updated = await api.controlDevice(device.id, action);
        setDevices((prev) => prev.map((d) => (d.id === device.id ? { ...d, ...updated } : d)));
      } catch (e) {
        setDevices((prev) => prev.map((d) => (d.id === device.id ? { ...d, isOn: device.isOn } : d)));
        setActionError(
          e instanceof Error ? `${device.name} : ${e.message}` : `Impossible de commander ${device.name}.`,
        );
      } finally {
        setPendingFor(device.id, false);
      }
    },
    [setPendingFor],
  );

  // ── Scan automatique des Shelly sur le Wi-Fi ──
  const runWifiDiscovery = useCallback(async () => {
    setScanningWifi(true);
    setAddError(null);
    try {
      const list = await discoverAllShellyOnWifi();
      setDiscoveredList(list);
      // Auto-sélectionner le premier module ayant encore une sortie libre
      const firstAvailable = list.find((d) => !d.fullyAssigned) || list[0] || null;
      if (firstAvailable) {
        selectDiscoveredModule(firstAvailable);
      } else {
        setSelectedShelly(null);
      }
    } catch (e) {
      setAddError(e instanceof Error ? e.message : 'Erreur lors du scan Wi-Fi.');
    } finally {
      setScanningWifi(false);
    }
  }, []);

  function selectDiscoveredModule(mod: DiscoveredShellyDevice) {
    setSelectedShelly(mod);
    // Choisir automatiquement la première sortie libre (ex: O2 si O1 est déjà utilisée)
    const usedSet = new Set((mod.usedChannels || []).map((u) => u.channel));
    let freeCh = 0;
    for (let c = 0; c < (mod.channels || 1); c++) {
      if (!usedSet.has(c)) {
        freeCh = c;
        break;
      }
    }
    setSelectedChannel(freeCh);

    if (mod.mode === 'cover') {
      setNewCategory((prev) => (isCoverDevice(prev) ? prev : 'SHUTTER'));
    } else if (mod.mode === 'meter') {
      setNewCategory('METER');
    }
  }

  const mqttProvisionRef = useRef<ShellyMqttProvisionConfig | null>(null);

  // Pré-charge silencieusement la config du broker MQTT tant que le téléphone est sur Internet/Wi-Fi agence,
  // afin de l'injecter automatiquement dans un Shelly neuf (192.168.33.1) lors du jumelage initial.
  useEffect(() => {
    if (!isAddOpen) return;
    api
      .getMqttConfig()
      .then((cfg) => {
        mqttProvisionRef.current = cfg;
      })
      .catch(() => {});
  }, [isAddOpen]);

  // Lance automatiquement le scan à l'ouverture de la modale d'ajout
  useEffect(() => {
    if (isAddOpen && addMode === 'wifi_scan') {
      void runWifiDiscovery();
    }
  }, [isAddOpen, addMode, runWifiDiscovery]);

  // Détection automatique en continu d'un Shelly neuf (192.168.33.1) quand l'onglet "Nouveau Shelly" est actif
  useEffect(() => {
    if (!isAddOpen || addMode !== 'new_ap') return;
    let active = true;

    const checkAp = async () => {
      const found = await probeShellyAccessPoint();
      if (!active) return;
      if (found) {
        setApShelly((prev) => {
          if (!prev || prev.mac !== found.mac) {
            if (found.mode === 'cover') setNewCategory('SHUTTER');
            else if (found.mode === 'meter') setNewCategory('METER');
            // Scanner automatiquement les réseaux Wi-Fi vus par le Shelly
            setScanningApWifi(true);
            scanWifiNetworksFromShellyAp(found.generation)
              .then((nets) => {
                if (!active) return;
                setWifiNetworks(nets);
                if (nets.length > 0) setAgencySsid((s) => s || nets[0].ssid);
              })
              .finally(() => {
                if (active) setScanningApWifi(false);
              });
          }
          return found;
        });
      }
    };

    void checkAp();
    const interval = setInterval(checkAp, 2500);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isAddOpen, addMode]);

  function resetAddModal() {
    setAddMode('wifi_scan');
    setSelectedShelly(null);
    setSelectedChannel(0);
    setApShelly(null);
    setWifiNetworks([]);
    setAgencySsid('');
    setAgencyWifiPass('');
    setPairingStatus(null);
    setNewName('');
    setNewLocation('');
    setNewCategory('LIGHTING');
    setSetAsMainMeter(false);
    setIsCritical(false);
    setAddError(null);
  }

  async function handleSaveFromWifiScan() {
    if (!selectedShelly || !newName.trim()) return;
    setAddError(null);
    setIsAdding(true);
    try {
      const ch = isCoverDevice(newCategory) || newCategory === 'METER' ? 0 : selectedChannel;
      await api.addDevice({
        name: newName.trim(),
        mac: selectedShelly.mac,
        ipAddress: selectedShelly.ipAddress,
        location: newLocation.trim() || 'Tableau Électrique',
        category: newCategory,
        channel: ch,
        isCritical,
        model: selectedShelly.model,
        setAsMainMeter: newCategory === 'METER' ? setAsMainMeter : false,
      });
      setIsAddOpen(false);
      resetAddModal();
      await load();
    } catch (e) {
      setAddError(e instanceof Error ? e.message : 'Ajout impossible.');
    } finally {
      setIsAdding(false);
    }
  }

  async function handlePairNewApShelly() {
    if (!apShelly || !newName.trim() || !agencySsid.trim()) return;
    setAddError(null);
    setIsAdding(true);
    try {
      setPairingStatus('Activation MQTT + envoi du Wi-Fi au module Shelly…');
      await provisionShellyToAgencyWifi(apShelly, agencySsid.trim(), agencyWifiPass, mqttProvisionRef.current);

      setPairingStatus('Connexion du module Shelly au Wi-Fi en cours…');
      const joined = await waitForShellyOnAgencyWifi(apShelly.mac, 8);

      const ch = isCoverDevice(newCategory) || newCategory === 'METER' ? 0 : selectedChannel;
      await api.addDevice({
        name: newName.trim(),
        mac: apShelly.mac,
        ipAddress: joined?.ipAddress,
        location: newLocation.trim() || 'Tableau Électrique',
        category: newCategory,
        channel: ch,
        isCritical,
        model: joined?.model || apShelly.model,
        setAsMainMeter: newCategory === 'METER' ? setAsMainMeter : false,
      });

      setIsAddOpen(false);
      resetAddModal();
      await load();
    } catch (e) {
      setAddError(
        e instanceof Error
          ? e.message
          : 'Impossible de terminer le jumelage Wi-Fi. Vérifiez le mot de passe Wi-Fi.',
      );
    } finally {
      setPairingStatus(null);
      setIsAdding(false);
    }
  }

  // ── Gestion de la fiche Paramètres / Infos / Suppression d'un équipement ──
  function openDeviceSettings(dev: Device) {
    setEditingDevice(dev);
    setEditName(dev.name);
    setEditLocation(dev.location);
    setEditCategory((dev.category as DeviceCategory) || 'RELAY');
    setEditChannel(dev.channel ?? 0);
    setEditCritical(Boolean(dev.isCritical));
    setEditNotice(null);
  }

  async function handleSyncDevice() {
    if (!editingDevice) return;
    setSyncingDevice(true);
    setEditNotice(null);
    try {
      const synced = await api.syncDevice(editingDevice.id);
      setEditingDevice(synced);
      setDevices((prev) => prev.map((d) => (d.id === synced.id ? synced : d)));
      setEditNotice({
        ok: synced.isOnline,
        msg: synced.isOnline
          ? `Module synchronisé en direct (${synced.model || 'Shelly'})`
          : 'Le module ne répond pas sur le Wi-Fi actuellement.',
      });
    } catch (e) {
      setEditNotice({ ok: false, msg: e instanceof Error ? e.message : 'Échec de synchronisation.' });
    } finally {
      setSyncingDevice(false);
    }
  }

  async function handleSaveDeviceSettings() {
    if (!editingDevice || !editName.trim()) return;
    setEditSaving(true);
    setEditNotice(null);
    try {
      const updated = await api.updateDevice(editingDevice.id, {
        name: editName.trim(),
        location: editLocation.trim() || 'Tableau Électrique',
        category: editCategory,
        channel: isCoverDevice(editCategory) || editCategory === 'METER' ? 0 : editChannel,
        isCritical: editCritical,
      });
      setDevices((prev) => prev.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)));
      setEditingDevice(null);
    } catch (e) {
      setEditNotice({ ok: false, msg: e instanceof Error ? e.message : 'Modification impossible.' });
    } finally {
      setEditSaving(false);
    }
  }

  function confirmDeleteDevice() {
    if (!editingDevice) return;
    const target = editingDevice;

    const executeDelete = async () => {
      setDeletingDevice(true);
      try {
        await api.deleteDevice(target.id);
        setDevices((prev) => prev.filter((d) => d.id !== target.id));
        setEditingDevice(null);
      } catch (e) {
        setEditNotice({ ok: false, msg: e instanceof Error ? e.message : 'Suppression impossible.' });
      } finally {
        setDeletingDevice(false);
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(`Voulez-vous vraiment supprimer « ${target.name} » ?`)) {
        void executeDelete();
      }
      return;
    }

    Alert.alert(
      t('dev.deleteTitle', { name: target.name }),
      t('dev.deleteText'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.delete'), style: 'destructive', onPress: () => void executeDelete() },
      ],
    );
  }

  const sorted = useMemo(
    () => [...devices].sort((a, b) => a.location.localeCompare(b.location, 'fr') || a.name.localeCompare(b.name, 'fr')),
    [devices],
  );
  const onCount = devices.filter((d) => d.isOn).length;
  const activeChannelsCount =
    addMode === 'wifi_scan'
      ? selectedShelly?.mode === 'relay'
        ? selectedShelly.channels
        : 1
      : apShelly?.mode === 'relay'
        ? apShelly.channels
        : 1;

  return (
    <>
      <Screen refreshing={refreshing} onRefresh={onRefresh}>
        <ScreenHeader
          eyebrow={t('dev.eyebrow')}
          title={t('tab.devices')}
          right={
            <IconButton
              icon="add"
              onPress={() => setIsAddOpen(true)}
              label={t('dev.add')}
            />
          }
        />
        {devices.length > 0 ? (
          <Txt variant="body" color="txtSub" style={{ marginTop: -8 }}>
            {t('dev.summary', { on: String(onCount), total: String(devices.length) })}
          </Txt>
        ) : null}

        {error ? <ErrorBanner message={error} onRetry={() => void load()} onDismiss={() => setError(null)} /> : null}
        {actionError ? <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} /> : null}

        {initialLoading && devices.length === 0 ? (
          <Loading />
        ) : devices.length === 0 && !error ? (
          <EmptyState
            icon="hardware-chip-outline"
            title={t('dev.empty')}
            text={t('dev.emptyText')}
          />
        ) : (
          <View style={{ gap: 10 }}>
            {sorted.map((d) => (
              <DeviceRow
                key={d.id}
                device={d}
                pending={pending.has(d.id)}
                onCommand={onCommand}
                onOpenSettings={openDeviceSettings}
              />
            ))}
          </View>
        )}
      </Screen>

      {/* ─────────────── MODALE 1 : AJOUTER UN ÉQUIPEMENT SHELLY (SANS IP) ─────────────── */}
      <Sheet
        visible={isAddOpen}
        onClose={() => {
          setIsAddOpen(false);
          resetAddModal();
        }}
        title={t('dev.add')}
      >
        <View style={{ gap: 14 }}>
          {addError ? <ErrorBanner message={addError} onDismiss={() => setAddError(null)} /> : null}

          {/* Sélecteur de méthode façon App Shelly */}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              onPress={() => setAddMode('wifi_scan')}
              style={{
                flex: 1,
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: 14,
                backgroundColor: addMode === 'wifi_scan' ? colors.purple : colors.surface2,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <Ionicons
                name="wifi"
                size={16}
                color={addMode === 'wifi_scan' ? colors.onPurple : colors.txt}
              />
              <Txt
                variant="caption"
                style={{
                  fontFamily: fonts.bold,
                  color: addMode === 'wifi_scan' ? colors.onPurple : colors.txt,
                }}
              >
                Sur le Wi-Fi
              </Txt>
            </Pressable>

            <Pressable
              onPress={() => setAddMode('new_ap')}
              style={{
                flex: 1,
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: 14,
                backgroundColor: addMode === 'new_ap' ? colors.purple : colors.surface2,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <Ionicons
                name="add-circle-outline"
                size={16}
                color={addMode === 'new_ap' ? colors.onPurple : colors.txt}
              />
              <Txt
                variant="caption"
                style={{
                  fontFamily: fonts.bold,
                  color: addMode === 'new_ap' ? colors.onPurple : colors.txt,
                }}
              >
                Nouveau Shelly
              </Txt>
            </Pressable>
          </View>

          {addMode === 'wifi_scan' ? (
            /* ── ONGLET A : Scan automatique des Shelly déjà sur le Wi-Fi de l'agence ── */
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
                  Modules Shelly détectés
                </Txt>
                <Pressable onPress={() => void runWifiDiscovery()} disabled={scanningWifi} hitSlop={8}>
                  <Txt variant="caption" style={{ color: colors.purpleTxt, fontFamily: fonts.bold }}>
                    {scanningWifi ? 'Recherche…' : 'Actualiser le scan'}
                  </Txt>
                </Pressable>
              </View>

              {scanningWifi ? (
                <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}>
                  <ActivityIndicator color={colors.purple} />
                  <View style={{ flex: 1 }}>
                    <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                      Recherche automatique sur le Wi-Fi…
                    </Txt>
                    <Txt variant="caption" color="muted">
                      Détection des modules Shelly de l&apos;agence en cours
                    </Txt>
                  </View>
                </Card>
              ) : discoveredList.length === 0 ? (
                <Card style={{ gap: 8, padding: 14 }}>
                  <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                    Aucun module Shelly détecté sur ce Wi-Fi
                  </Txt>
                  <Txt variant="caption" color="txtSub">
                    Si le module Shelly vient d&apos;être branché pour la 1re fois, touchez l&apos;onglet « Nouveau Shelly » ci-dessus pour le connecter au Wi-Fi.
                  </Txt>
                </Card>
              ) : (
                <View style={{ gap: 8 }}>
                  {discoveredList.map((mod) => {
                    const selected = selectedShelly?.mac === mod.mac;
                    return (
                      <Pressable
                        key={mod.mac}
                        onPress={() => selectDiscoveredModule(mod)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 12,
                          padding: 12,
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: selected ? colors.purple : colors.border,
                          backgroundColor: selected ? colors.purpleBg : colors.surface,
                        }}
                      >
                        <Ionicons
                          name={selected ? 'radio-button-on' : 'radio-button-off'}
                          size={20}
                          color={selected ? colors.purple : colors.muted}
                        />
                        <View style={{ flex: 1 }}>
                          <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                            {mod.model}
                          </Txt>
                          <Txt variant="caption" color="muted">
                            ID : {mod.mac.slice(-6)} · Gen {mod.generation}
                            {mod.usedChannels.length > 0
                              ? ` · ${mod.usedChannels.length}/${mod.channels} sortie(s) utilisée(s)`
                              : ' · Prêt à configurer'}
                          </Txt>
                        </View>
                        {mod.fullyAssigned ? (
                          <Badge label="Déjà ajouté" tone="neutral" />
                        ) : (
                          <Badge label="Disponible" tone="success" />
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          ) : (
            /* ── ONGLET B : Jumelage d'un module Shelly neuf (sans application Shelly externe) ── */
            <View style={{ gap: 10 }}>
              <Card
                style={{
                  gap: 8,
                  padding: 14,
                  backgroundColor: apShelly ? colors.successBg : colors.surface2,
                  borderColor: apShelly ? colors.lime : colors.border,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons
                    name={apShelly ? 'checkmark-circle' : 'wifi-outline'}
                    size={22}
                    color={apShelly ? colors.successTxt : colors.purpleTxt}
                  />
                  <View style={{ flex: 1 }}>
                    <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                      {apShelly
                        ? `Module détecté : ${apShelly.model}`
                        : '1. Connectez-vous au Wi-Fi du Shelly'}
                    </Txt>
                    <Txt variant="caption" color="txtSub">
                      {apShelly
                        ? `ID matériel : ${apShelly.mac} — Choisissez maintenant le Wi-Fi de l’agence ci-dessous.`
                        : 'Ouvrez les réglages Wi-Fi du téléphone et choisissez le réseau commençant par « shelly… ». La détection est automatique.'}
                    </Txt>
                  </View>
                </View>
              </Card>

              {wifiNetworks.length > 0 ? (
                <View style={{ gap: 6 }}>
                  <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
                    Réseaux Wi-Fi détectés autour du module
                  </Txt>
                  <ChipRow>
                    {wifiNetworks.slice(0, 6).map((net) => (
                      <Chip
                        key={net.ssid}
                        label={net.ssid}
                        icon="wifi-outline"
                        active={agencySsid === net.ssid}
                        onPress={() => setAgencySsid(net.ssid)}
                      />
                    ))}
                  </ChipRow>
                </View>
              ) : scanningApWifi ? (
                <Txt variant="caption" color="muted">
                  Recherche des réseaux Wi-Fi de l&apos;agence…
                </Txt>
              ) : null}

              <Input
                label="Nom du Wi-Fi de l’agence (SSID)"
                placeholder="Ex : Fibre_Agence"
                value={agencySsid}
                onChangeText={setAgencySsid}
                autoCapitalize="none"
              />
              <Input
                label="Mot de passe du Wi-Fi de l’agence"
                placeholder="Mot de passe Wi-Fi"
                value={agencyWifiPass}
                onChangeText={setAgencyWifiPass}
                secureTextEntry
                autoCapitalize="none"
              />
            </View>
          )}

          {/* Choix de la sortie O1 / O2 si le Shelly sélectionné possède plusieurs relais */}
          {activeChannelsCount > 1 && !isCoverDevice(newCategory) && newCategory !== 'METER' ? (
            <View style={{ gap: 6 }}>
              <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
                Sortie câblée sur le module
              </Txt>
              <ChipRow>
                {Array.from({ length: activeChannelsCount }, (_, idx) => {
                  const usedBy = selectedShelly?.usedChannels?.find((u) => u.channel === idx);
                  return (
                    <Chip
                      key={idx}
                      label={usedBy ? `Sortie O${idx + 1} (${usedBy.name})` : `Sortie O${idx + 1}`}
                      active={selectedChannel === idx}
                      onPress={() => setSelectedChannel(idx)}
                    />
                  );
                })}
              </ChipRow>
            </View>
          ) : null}

          {/* Type d'équipement */}
          <View style={{ gap: 6 }}>
            <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
              Type d&apos;équipement
            </Txt>
            <ChipRow>
              {DEVICE_TYPES.map((item) => (
                <Chip
                  key={item.key}
                  label={categoryLabel(item.key)}
                  active={newCategory === item.key}
                  onPress={() => setNewCategory(item.key)}
                  icon={item.icon}
                />
              ))}
            </ChipRow>
          </View>

          <Input
            label={t('dev.name')}
            placeholder={
              newCategory === 'SHUTTER'
                ? 'Ex : Volet Vitrine'
                : newCategory === 'CURTAIN'
                  ? 'Ex : Rideaux Bureau'
                  : newCategory === 'HEATING'
                    ? 'Ex : Chauffage Accueil'
                    : newCategory === 'METER'
                      ? 'Ex : Compteur Général Armoire'
                      : t('dev.namePh')
            }
            value={newName}
            onChangeText={setNewName}
          />

          <Input
            label={t('dev.location')}
            placeholder={t('dev.locationPh')}
            value={newLocation}
            onChangeText={setNewLocation}
          />

          {newCategory === 'METER' ? (
            <Pressable
              onPress={() => setSetAsMainMeter((prev) => !prev)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 12,
                borderRadius: 14,
                backgroundColor: setAsMainMeter ? colors.successBg : colors.surface,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Ionicons
                name={setAsMainMeter ? 'checkbox' : 'square-outline'}
                size={22}
                color={setAsMainMeter ? colors.lime : colors.muted}
              />
              <View style={{ flex: 1 }}>
                <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                  {t('nrg.setAsMainMeter')}
                </Txt>
                <Txt variant="caption" color="muted">
                  {t('nrg.setAsMainMeterDesc')}
                </Txt>
              </View>
            </Pressable>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                  Équipement critique
                </Txt>
                <Txt variant="caption" color="muted">
                  Empêche toute coupure accidentelle
                </Txt>
              </View>
              <Switch
                value={isCritical}
                onValueChange={setIsCritical}
                trackColor={{ false: colors.surface2, true: colors.purple }}
                thumbColor="#FFFFFF"
              />
            </View>
          )}

          {pairingStatus ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ActivityIndicator size="small" color={colors.purple} />
              <Txt variant="caption" color="txtSub" style={{ fontFamily: fonts.bold }}>
                {pairingStatus}
              </Txt>
            </View>
          ) : null}

          {addMode === 'wifi_scan' ? (
            <Button
              title={t('common.save')}
              onPress={handleSaveFromWifiScan}
              loading={isAdding}
              disabled={!newName.trim() || !selectedShelly}
            />
          ) : (
            <Button
              title="Connecter au Wi-Fi & Ajouter"
              variant="purple"
              icon="checkmark-circle-outline"
              onPress={handlePairNewApShelly}
              loading={isAdding}
              disabled={!newName.trim() || !apShelly || !agencySsid.trim()}
            />
          )}
        </View>
      </Sheet>

      {/* ─────────────── MODALE 2 : PARAMÈTRES, INFOS & SUPPRESSION D'UN ÉQUIPEMENT ─────────────── */}
      <Sheet
        visible={!!editingDevice}
        onClose={() => setEditingDevice(null)}
        title={editingDevice ? `Paramètres — ${editingDevice.name}` : 'Paramètres'}
      >
        {editingDevice ? (
          <View style={{ gap: 16 }}>
            {editNotice ? (
              <View
                style={{
                  paddingVertical: 12,
                  paddingLeft: 14,
                  paddingRight: 10,
                  borderRadius: 14,
                  backgroundColor: editNotice.ok ? colors.successBg : colors.dangerBg,
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: 8,
                }}
              >
                <Ionicons
                  name={editNotice.ok ? 'checkmark-circle' : 'alert-circle'}
                  size={18}
                  color={editNotice.ok ? colors.successTxt : colors.dangerTxt}
                  style={{ marginTop: 1 }}
                />
                <Txt
                  variant="caption"
                  style={{
                    flex: 1,
                    color: editNotice.ok ? colors.successTxt : colors.dangerTxt,
                    fontFamily: fonts.bold,
                  }}
                >
                  {editNotice.msg}
                </Txt>
                <Pressable onPress={() => setEditNotice(null)} hitSlop={10} style={{ padding: 2 }}>
                  <Ionicons
                    name="close"
                    size={18}
                    color={editNotice.ok ? colors.successTxt : colors.dangerTxt}
                  />
                </Pressable>
              </View>
            ) : null}

            {/* Bloc d'informations techniques du module Shelly */}
            <Card style={{ gap: 10, padding: 14, backgroundColor: colors.surface2 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
                  Informations du module
                </Txt>
                <Badge
                  label={editingDevice.isOnline ? t('common.online') : t('common.offline')}
                  tone={editingDevice.isOnline ? 'success' : 'danger'}
                />
              </View>

              <InfoLine label="Modèle matériel" value={editingDevice.model || 'Module Shelly'} />
              <InfoLine
                label="Sortie relais"
                value={
                  isCoverDevice(editingDevice.category)
                    ? 'O1 + O2 (Moteur Volet / Rideau)'
                    : editingDevice.category === 'METER'
                      ? 'Mesure globale'
                      : `Sortie O${(editingDevice.channel ?? 0) + 1}`
                }
              />
              {formatMacShort(editingDevice.deviceId) ? (
                <InfoLine label="Identifiant MAC" value={formatMacShort(editingDevice.deviceId)!} />
              ) : null}
              <InfoLine label="Puissance actuelle" value={formatWatts(editingDevice.powerWatts)} />

              <Button
                title="Synchroniser / Tester le module"
                variant="purple"
                icon="refresh-outline"
                loading={syncingDevice}
                onPress={handleSyncDevice}
              />
            </Card>

            {/* Formulaire de paramétrage */}
            <Input
              label={t('dev.name')}
              value={editName}
              onChangeText={setEditName}
              placeholder={t('dev.namePh')}
            />

            <Input
              label={t('dev.location')}
              value={editLocation}
              onChangeText={setEditLocation}
              placeholder={t('dev.locationPh')}
            />

            <View style={{ gap: 6 }}>
              <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
                Type d&apos;équipement
              </Txt>
              <ChipRow>
                {DEVICE_TYPES.map((item) => (
                  <Chip
                    key={item.key}
                    label={categoryLabel(item.key)}
                    active={editCategory === item.key}
                    onPress={() => setEditCategory(item.key)}
                    icon={item.icon}
                  />
                ))}
              </ChipRow>
            </View>

            {!isCoverDevice(editCategory) && editCategory !== 'METER' ? (
              <View style={{ gap: 6 }}>
                <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
                  Sortie pilotée sur le Shelly
                </Txt>
                <ChipRow>
                  {[0, 1].map((ch) => (
                    <Chip
                      key={ch}
                      label={`Sortie O${ch + 1}`}
                      active={editChannel === ch}
                      onPress={() => setEditChannel(ch)}
                    />
                  ))}
                </ChipRow>
              </View>
            ) : null}

            {editCategory !== 'METER' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1, flexShrink: 1 }}>
                  <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                    Équipement critique
                  </Txt>
                  <Txt variant="caption" color="muted">
                    Verrouille l&apos;arrêt ou la fermeture accidentelle
                  </Txt>
                </View>
                <Switch
                  value={editCritical}
                  onValueChange={setEditCritical}
                  trackColor={{ false: colors.surface2, true: colors.purple }}
                  thumbColor="#FFFFFF"
                />
              </View>
            ) : null}

            <Button
              title="Enregistrer les modifications"
              icon="checkmark"
              onPress={handleSaveDeviceSettings}
              loading={editSaving}
              disabled={!editName.trim()}
            />

            <Button
              title="Supprimer cet équipement"
              variant="danger"
              icon="trash-outline"
              loading={deletingDevice}
              onPress={confirmDeleteDevice}
            />
          </View>
        ) : null}
      </Sheet>
    </>
  );
}

function InfoLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
      <Txt variant="caption" color="txtSub">
        {label}
      </Txt>
      <Txt variant="caption" style={{ fontFamily: fonts.bold, flexShrink: 1 }} numberOfLines={1}>
        {value}
      </Txt>
    </View>
  );
}
