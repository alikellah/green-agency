import React, { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { SettingsScreen } from '@/components/SettingsScreen';
import { MeteringModeModal } from '@/components/MeteringModeModal';
import { api, EnergyConfig } from '@/lib/api';
import { useT } from '@/lib/i18n';

export default function ClientSettingsScreen() {
  const t = useT();
  const router = useRouter();
  const [meteringOpen, setMeteringOpen] = useState(false);
  const [config, setConfig] = useState<EnergyConfig | null>(null);

  const load = useCallback(async () => {
    try {
      const cfg = await api.getEnergyConfig();
      setConfig(cfg);
    } catch {}
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const modeLabel =
    config?.meteringMode === 'MAIN_METER'
      ? `${t('nrg.modeMeterShort')}${config.mainMeter?.name ? ` · ${config.mainMeter.name}` : ''}`
      : config?.meteringMode === 'DEVICES_SUM'
        ? t('nrg.modeSumShort')
        : t('nrg.meteringSource');

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(client)');
    }
  };

  return (
    <>
      <SettingsScreen
        onBack={handleBack}
        shortcuts={[
          {
            icon: 'speedometer-outline',
            title: t('nrg.meteringMode'),
            subtitle: modeLabel,
            onPress: () => setMeteringOpen(true),
          },
        ]}
      />
      <MeteringModeModal
        visible={meteringOpen}
        onClose={() => setMeteringOpen(false)}
        onSaved={() => void load()}
      />
    </>
  );
}
