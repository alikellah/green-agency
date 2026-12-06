import React from 'react';
import { Tabs } from 'expo-router';
import { AppTabs, tabIcon } from '@/components/AppTabs';
import { useT } from '@/lib/i18n';

/**
 * Interface UTILISATEUR (client) :
 * 5 onglets métier : Accueil · Appareils · Scénarios · Accès · Énergie.
 * La page Réglages est une route Stack dédiée (`/reglages`) sans redirection parasite.
 */
export default function ClientLayout() {
  const t = useT();
  return (
    <AppTabs>
      <Tabs.Screen name="index" options={{ title: t('tab.home'), tabBarIcon: tabIcon('home', 'home-outline') }} />
      <Tabs.Screen
        name="equipements"
        options={{ title: t('tab.devices'), tabBarIcon: tabIcon('hardware-chip', 'hardware-chip-outline') }}
      />
      <Tabs.Screen
        name="scenarios"
        options={{ title: t('tab.scenarios'), tabBarIcon: tabIcon('sparkles', 'sparkles-outline') }}
      />
      <Tabs.Screen name="acces" options={{ title: t('tab.access'), tabBarIcon: tabIcon('key', 'key-outline') }} />
      <Tabs.Screen name="energie" options={{ title: t('tab.energy'), tabBarIcon: tabIcon('flash', 'flash-outline') }} />
    </AppTabs>
  );
}
