import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { Badge, Button, Card, Chip, ChipRow, Input, ListRow, Screen, ScreenHeader, SectionTitle, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { roleLabel } from '@/lib/format';
import { LANGUAGES, useI18n } from '@/lib/i18n';
import { useRealtime } from '@/lib/realtime';
import { fonts, useTheme } from '@/lib/theme';

function initials(name?: string): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase() || '?';
}

/** Thème + langue : réutilisé dans l'écran Réglages ET sur l'écran de connexion. */
export function PreferencesSection() {
  const { mode, setMode } = useTheme();
  const { lang, setLang, t } = useI18n();

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 10 }}>
        <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
          {t('settings.appearance')}
        </Txt>
        <ChipRow>
          <Chip label={t('settings.light')} icon="sunny-outline" active={mode === 'light'} onPress={() => setMode('light')} />
          <Chip label={t('settings.dark')} icon="moon-outline" active={mode === 'dark'} onPress={() => setMode('dark')} />
        </ChipRow>
      </View>
      <View style={{ gap: 10 }}>
        <Txt variant="label" color="muted" style={{ textTransform: 'uppercase' }}>
          {t('settings.language')}
        </Txt>
        <ChipRow>
          {LANGUAGES.map((l) => (
            <Chip key={l.code} label={l.native} icon="language-outline" active={lang === l.code} onPress={() => setLang(l.code)} />
          ))}
        </ChipRow>
      </View>
    </View>
  );
}

export interface Shortcut {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle?: string;
  route?: Href;
  onPress?: () => void;
}

/** Écran « Réglages » commun aux deux interfaces : compte, raccourcis, apparence, langue, application, déconnexion. */
export function SettingsScreen({ shortcuts = [], onBack }: { shortcuts?: Shortcut[]; onBack?: () => void }) {
  const { user, logout } = useAuth();
  const { colors } = useTheme();
  const { connected } = useRealtime();
  const { t } = useI18n();
  const router = useRouter();
  const [iloqIdInput, setIloqIdInput] = useState(user?.iloqPersonId || user?.name || '');
  const [savingIloqId, setSavingIloqId] = useState(false);
  const [iloqSaved, setIloqSaved] = useState(false);

  async function saveIloqProfile() {
    setSavingIloqId(true);
    try {
      const { api } = await import('@/lib/api');
      await api.registerPushProfile({ iloqPersonId: iloqIdInput.trim() });
      setIloqSaved(true);
      setTimeout(() => setIloqSaved(false), 2500);
    } catch {
      // ignore
    } finally {
      setSavingIloqId(false);
    }
  }

  function confirmLogout() {
    Alert.alert(t('settings.logout'), t('settings.logoutConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.logout'), style: 'destructive', onPress: () => void logout() },
    ]);
  }

  return (
    <Screen>
      <ScreenHeader eyebrow={t('settings.eyebrow')} title={t('settings.title')} onBack={onBack} />

      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: 28,
            backgroundColor: colors.lime,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Txt variant="heading" style={{ color: colors.onLime }}>
            {initials(user?.name)}
          </Txt>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt variant="body" numberOfLines={1} style={{ fontFamily: fonts.bold }}>
            {user?.name}
          </Txt>
          <Txt variant="caption" color="txtSub" numberOfLines={1}>
            {user?.email}
          </Txt>
          <View style={{ flexDirection: 'row', marginTop: 4, gap: 6, flexWrap: 'wrap' }}>
            <Badge label={roleLabel(user?.role)} tone="neutral" />
            {user?.agency ? <Badge label={user.agency.name} tone="success" /> : null}
          </View>
        </View>
      </Card>

      {shortcuts.length > 0 ? (
        <>
          <SectionTitle>{t('settings.shortcuts')}</SectionTitle>
          <View style={{ gap: 10 }}>
            {shortcuts.map((s) => (
              <ListRow
                key={s.title}
                icon={s.icon}
                title={s.title}
                subtitle={s.subtitle}
                onPress={
                  s.onPress
                    ? s.onPress
                    : s.route
                    ? () => {
                        router.push(s.route as any);
                      }
                    : undefined
                }
              />
            ))}
          </View>
        </>
      ) : null}

      <SectionTitle>Clé iLOQ personnelle (Notifications)</SectionTitle>
      <Card style={{ gap: 10 }}>
        <Input
          label="Mon nom / identifiant sur iLOQ"
          value={iloqIdInput}
          onChangeText={setIloqIdInput}
          placeholder={user?.name || 'Ex: Nom Prénom iLOQ'}
          hint="Permet de recevoir la notification d'état de serrure uniquement lorsque VOUS ouvrez la porte."
        />
        <Button
          title={iloqSaved ? 'Profil iLOQ lié ✓' : 'Lier à ce téléphone'}
          variant="outline"
          loading={savingIloqId}
          icon={iloqSaved ? 'checkmark-circle-outline' : 'key-outline'}
          onPress={() => void saveIloqProfile()}
        />
      </Card>

      <SectionTitle>{t('settings.appearance')} · {t('settings.language')}</SectionTitle>
      <Card>
        <PreferencesSection />
      </Card>

      <SectionTitle>{t('settings.application')}</SectionTitle>
      <Card style={{ gap: 14 }}>
        <Row label={t('settings.realtime')}>
          <Badge label={connected ? t('common.active') : t('common.inactive')} tone={connected ? 'success' : 'neutral'} />
        </Row>
        <Row label={t('settings.currency')}>
          <Txt variant="body" style={{ fontFamily: fonts.bold }}>
            {t('settings.currencyValue')}
          </Txt>
        </Row>
        <Row label={t('settings.version')}>
          <Txt variant="body" style={{ fontFamily: fonts.bold }}>
            {Constants.expoConfig?.version ?? '1.0.0'}
          </Txt>
        </Row>
      </Card>

      <View style={{ marginTop: 8 }}>
        <Button title={t('settings.logout')} variant="danger" icon="log-out-outline" onPress={confirmLogout} />
      </View>

      <Txt variant="caption" color="muted" style={{ textAlign: 'center' }}>
        {t('common.footer')}
      </Txt>
    </Screen>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
      <Txt variant="body" color="txtSub" style={{ flexShrink: 1 }}>
        {label}
      </Txt>
      {children}
    </View>
  );
}
