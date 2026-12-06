import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Chip, ErrorBanner, Input, Sheet, Txt } from './ui';
import { api, Device, DiscoveredShellyDevice } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { discoverAllShellyOnWifi } from '@/lib/shellyDiscovery';
import { fonts, useTheme } from '@/lib/theme';

interface MeteringModeModalProps {
  visible: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export function MeteringModeModal({ visible, onClose, onSaved }: MeteringModeModalProps) {
  const { colors } = useTheme();
  const t = useT();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<'DEVICES_SUM' | 'MAIN_METER'>('DEVICES_SUM');
  const [selectedMeterId, setSelectedMeterId] = useState<string | null>(null);
  const [availableMeters, setAvailableMeters] = useState<Device[]>([]);

  // Ajout rapide sans IP (scan automatique Shelly EM / 3EM)
  const [showAddMeter, setShowAddMeter] = useState(false);
  const [scanningMeters, setScanningMeters] = useState(false);
  const [foundMeters, setFoundMeters] = useState<DiscoveredShellyDevice[]>([]);
  const [selectedFound, setSelectedFound] = useState<DiscoveredShellyDevice | null>(null);
  const [meterName, setMeterName] = useState('Compteur Général Armoire');
  const [meterLocation, setMeterLocation] = useState('Armoire Principale');
  const [addingMeter, setAddingMeter] = useState(false);
  const [addMeterError, setAddMeterError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfg, devs] = await Promise.all([api.getEnergyConfig(), api.getDevices()]);
      setMode(cfg.meteringMode || 'DEVICES_SUM');
      setSelectedMeterId(cfg.mainMeterDeviceId || null);

      const meters = devs.filter((d) => d.category === 'METER');
      setAvailableMeters(meters.length > 0 ? meters : devs);
      if (meters.length > 0 && !cfg.mainMeterDeviceId) {
        setSelectedMeterId(meters[0].id);
      }
    } catch (e: any) {
      setError(e.message || 'Impossible de charger la configuration.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      void load();
      setShowAddMeter(false);
      setAddMeterError(null);
    }
  }, [visible, load]);

  const startMeterScan = async () => {
    setShowAddMeter(true);
    setScanningMeters(true);
    setAddMeterError(null);
    try {
      const list = await discoverAllShellyOnWifi();
      setFoundMeters(list);
      const preferred = list.find((d) => d.mode === 'meter' && !d.fullyAssigned) || list.find((d) => !d.fullyAssigned) || list[0] || null;
      setSelectedFound(preferred);
    } catch (e: any) {
      setAddMeterError(e.message || 'Erreur lors de la recherche des compteurs Shelly.');
    } finally {
      setScanningMeters(false);
    }
  };

  const handleSave = async () => {
    if (mode === 'MAIN_METER' && !selectedMeterId) {
      setError('Veuillez sélectionner ou détecter un compteur intelligent Shelly.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.saveEnergyConfig({
        meteringMode: mode,
        mainMeterDeviceId: mode === 'MAIN_METER' ? selectedMeterId : null,
      });
      onSaved?.();
      onClose();
    } catch (e: any) {
      setError(e.message || "Erreur lors de l'enregistrement");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateMeter = async () => {
    if (!meterName.trim() || !selectedFound) {
      setAddMeterError('Sélectionnez un compteur détecté et indiquez un nom.');
      return;
    }
    setAddingMeter(true);
    setAddMeterError(null);
    try {
      const newDev = await api.addDevice({
        name: meterName.trim(),
        mac: selectedFound.mac,
        ipAddress: selectedFound.ipAddress,
        model: selectedFound.model,
        location: meterLocation.trim() || 'Armoire Principale',
        category: 'METER',
        setAsMainMeter: true,
      });
      setAvailableMeters((prev) => [newDev, ...prev]);
      setSelectedMeterId(newDev.id);
      setMode('MAIN_METER');
      setShowAddMeter(false);
      Alert.alert('Compteur configuré', `${newDev.name} a été enregistré comme compteur principal.`);
    } catch (e: any) {
      setAddMeterError(e.message || "Erreur lors de l'ajout du compteur.");
    } finally {
      setAddingMeter(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('nrg.meteringMode')}>
      {loading ? (
        <View style={{ paddingVertical: 32, alignItems: 'center' }}>
          <ActivityIndicator size="large" color={colors.lime} />
        </View>
      ) : (
        <View style={{ gap: 16 }}>
          {error ? <ErrorBanner message={error} /> : null}

          <Txt variant="caption" color="txtSub">
            Sélectionnez la façon dont l&apos;application mesure la consommation totale de l&apos;agence :
          </Txt>

          <Pressable onPress={() => setMode('DEVICES_SUM')}>
            <Card
              style={{
                padding: 14,
                gap: 8,
                borderWidth: mode === 'DEVICES_SUM' ? 2 : 1,
                borderColor: mode === 'DEVICES_SUM' ? colors.lime : colors.border,
                backgroundColor: mode === 'DEVICES_SUM' ? colors.surface2 : colors.surface,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name="git-network-outline" size={22} color={colors.lime} />
                  <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                    {t('nrg.modeSum')}
                  </Txt>
                </View>
                <Ionicons
                  name={mode === 'DEVICES_SUM' ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={mode === 'DEVICES_SUM' ? colors.lime : colors.muted}
                />
              </View>
              <Txt variant="caption" color="txtSub">
                {t('nrg.modeSumDesc')}
              </Txt>
            </Card>
          </Pressable>

          <Pressable onPress={() => setMode('MAIN_METER')}>
            <Card
              style={{
                padding: 14,
                gap: 8,
                borderWidth: mode === 'MAIN_METER' ? 2 : 1,
                borderColor: mode === 'MAIN_METER' ? colors.lime : colors.border,
                backgroundColor: mode === 'MAIN_METER' ? colors.surface2 : colors.surface,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name="speedometer-outline" size={22} color={colors.lime} />
                  <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                    {t('nrg.modeMeter')}
                  </Txt>
                </View>
                <Ionicons
                  name={mode === 'MAIN_METER' ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={mode === 'MAIN_METER' ? colors.lime : colors.muted}
                />
              </View>
              <Txt variant="caption" color="txtSub">
                {t('nrg.modeMeterDesc')}
              </Txt>
            </Card>
          </Pressable>

          {mode === 'MAIN_METER' && (
            <View style={{ gap: 10, paddingLeft: 4 }}>
              <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
                {t('nrg.selectMeter')}
              </Txt>

              {availableMeters.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {availableMeters.map((m) => {
                    const selected = selectedMeterId === m.id;
                    return (
                      <Chip
                        key={m.id}
                        label={`${selected ? '✓ ' : ''}${m.name} (${m.location})`}
                        active={selected}
                        onPress={() => setSelectedMeterId(m.id)}
                      />
                    );
                  })}
                </View>
              ) : (
                <Txt variant="caption" color="muted">
                  {t('nrg.noMeterConfigured')}
                </Txt>
              )}

              {!showAddMeter ? (
                <Pressable
                  onPress={() => void startMeterScan()}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}
                >
                  <Ionicons name="wifi" size={18} color={colors.purpleTxt} />
                  <Txt variant="caption" style={{ color: colors.purpleTxt, fontFamily: fonts.bold }}>
                    Détecter un compteur Shelly sur le Wi-Fi (EM / 3EM)
                  </Txt>
                </Pressable>
              ) : (
                <Card style={{ gap: 12, padding: 14, backgroundColor: colors.surface2 }}>
                  <Txt variant="heading" style={{ fontSize: 16 }}>
                    {t('nrg.addMeter')}
                  </Txt>
                  {addMeterError ? <ErrorBanner message={addMeterError} /> : null}

                  {scanningMeters ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <ActivityIndicator size="small" color={colors.purple} />
                      <Txt variant="caption" color="txtSub">
                        Recherche automatique des compteurs Shelly sur le Wi-Fi…
                      </Txt>
                    </View>
                  ) : foundMeters.length === 0 ? (
                    <Txt variant="caption" color="muted">
                      Aucun module Shelly détecté sur le Wi-Fi.
                    </Txt>
                  ) : (
                    <View style={{ gap: 6 }}>
                      {foundMeters.map((fm) => (
                        <Chip
                          key={fm.mac}
                          label={`${fm.model} (ID ${fm.mac.slice(-6)})`}
                          active={selectedFound?.mac === fm.mac}
                          onPress={() => setSelectedFound(fm)}
                        />
                      ))}
                    </View>
                  )}

                  <Input label="Nom du compteur" value={meterName} onChangeText={setMeterName} />
                  <Input label="Emplacement" value={meterLocation} onChangeText={setMeterLocation} />

                  <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                    <Button title="Annuler" variant="outline" onPress={() => setShowAddMeter(false)} />
                    <Button
                      title="Ajouter"
                      variant="purple"
                      onPress={handleCreateMeter}
                      loading={addingMeter}
                      disabled={!selectedFound || !meterName.trim()}
                    />
                  </View>
                </Card>
              )}
            </View>
          )}

          <Button title={t('nrg.saveMethod')} onPress={handleSave} loading={saving} />
        </View>
      )}
    </Sheet>
  );
}
