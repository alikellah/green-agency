import React from 'react';
import { SettingsScreen } from '@/components/SettingsScreen';
import { useT } from '@/lib/i18n';

export default function AdminSettings() {
  const t = useT();
  return (
    <SettingsScreen
      shortcuts={[{ icon: 'people-outline', title: t('plus.users'), subtitle: t('plus.usersSub'), route: '/admin-users' }]}
    />
  );
}
