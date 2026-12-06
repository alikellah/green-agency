import React from 'react';
import { Tabs } from 'expo-router';
import { AppTabs, tabIcon } from '@/components/AppTabs';
import { useT } from '@/lib/i18n';

/** Interface ADMINISTRATEUR (Azure) : aperçu, agences, matériel, serrures iLOQ + réglages (utilisateurs dedans). */
export default function AdminLayout() {
  const t = useT();
  return (
    <AppTabs>
      <Tabs.Screen name="index" options={{ title: t('tab.overview'), tabBarIcon: tabIcon('grid', 'grid-outline') }} />
      <Tabs.Screen
        name="agences"
        options={{ title: t('tab.agencies'), tabBarIcon: tabIcon('business', 'business-outline') }}
      />
      <Tabs.Screen
        name="materiel"
        options={{ title: t('tab.hardware'), tabBarIcon: tabIcon('hardware-chip', 'hardware-chip-outline') }}
      />
      <Tabs.Screen name="iloq" options={{ title: t('tab.iloq'), tabBarIcon: tabIcon('lock-closed', 'lock-closed-outline') }} />
      <Tabs.Screen name="plus" options={{ title: t('tab.more'), tabBarIcon: tabIcon('settings', 'settings-outline') }} />
    </AppTabs>
  );
}
