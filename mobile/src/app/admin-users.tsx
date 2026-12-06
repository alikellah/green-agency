import React, { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Badge, Button, Card, Chip, ChipRow, EmptyState, ErrorBanner, IconButton, Input, Loading, Screen, ScreenHeader, Sheet, Txt } from '@/components/ui';
import { AdminAgency, AdminUser, api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { fonts, useTheme } from '@/lib/theme';

export default function AdminUsersScreen() {
  const t = useT();
  const router = useRouter();
  const { colors } = useTheme();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [agencies, setAgencies] = useState<AdminAgency[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modal création
  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [iloqPersonId, setIloqPersonId] = useState('');
  const [role, setRole] = useState<'AZURE_ADMIN' | 'MANAGER'>('MANAGER');
  const [agencyId, setAgencyId] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [usersRes, agenciesRes] = await Promise.all([
        api.getAdminUsers(),
        api.getAdminAgencies(),
      ]);
      setUsers(usersRes);
      setAgencies(agenciesRes);
      if (agenciesRes.length > 0 && !agencyId) {
        setAgencyId(agenciesRes[0].id);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [agencyId, t]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  async function handleCreate() {
    if (!name.trim() || !email.trim() || !password || submitting) return;
    setSubmitting(true);
    try {
      await api.createAdminUser({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        role,
        agencyId: role === 'AZURE_ADMIN' ? undefined : agencyId,
        iloqPersonId: iloqPersonId.trim() || undefined,
      });
      setName('');
      setEmail('');
      setPassword('');
      setIloqPersonId('');
      setSheetOpen(false);
      await loadData();
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(u: AdminUser) {
    Alert.alert(
      t('adm.users.deleteConfirm'),
      u.email,
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              await api.deleteAdminUser(u.id);
              await loadData();
            } catch (e) {
              Alert.alert(t('common.error'), e instanceof Error ? e.message : t('common.error'));
            }
          },
        },
      ]
    );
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
        title={t('adm.users.title')}
        eyebrow={t('adm.users.eyebrow')}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(admin)/plus'))}
        right={
          <IconButton
            icon="add"
            label={t('adm.users.add')}
            onPress={() => setSheetOpen(true)}
          />
        }
      />

      {error ? (
        <View style={{ marginBottom: 16 }}>
          <ErrorBanner message={error} />
        </View>
      ) : null}

      {loading ? (
        <Loading />
      ) : users.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title={t('adm.users.empty')}
          text={t('common.noData')}
        />
      ) : (
        <View style={{ gap: 12 }}>
          {users.map((u) => {
            const isAdmin = u.role === 'AZURE_ADMIN';
            return (
              <Card key={u.id} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Txt variant="body" style={{ fontFamily: fonts.bold }}>
                    {u.name}
                  </Txt>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Badge
                      label={isAdmin ? 'Azure Admin' : 'Manager'}
                      tone={isAdmin ? 'neutral' : 'neutral'}
                    />
                    <IconButton
                      icon="trash-outline"
                      primary={false}
                      label={t('common.delete')}
                      onPress={() => handleDelete(u)}
                    />
                  </View>
                </View>

                <Txt variant="caption" color="txtSub">
                  {u.email}
                </Txt>

                {u.iloqPersonId ? (
                  <Txt variant="caption" color="successTxt">
                    Clé iLOQ liée : {u.iloqPersonId}
                  </Txt>
                ) : null}

                {u.agency ? (
                  <Txt variant="caption" color="muted">
                    {u.agency.name}
                  </Txt>
                ) : null}
              </Card>
            );
          })}
        </View>
      )}

      {/* Modal Création Utilisateur */}
      <Sheet
        visible={sheetOpen}
        title={t('adm.users.add')}
        onClose={() => setSheetOpen(false)}
      >
        <View style={{ gap: 14 }}>
          <Input
            label={t('adm.users.name')}
            value={name}
            onChangeText={setName}
            placeholder="Nom complet"
          />
          <Input
            label={t('adm.users.email')}
            value={email}
            onChangeText={setEmail}
            placeholder="email@banque.ma"
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <Input
            label={t('adm.users.password')}
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            secureTextEntry
          />
          <Input
            label="Identifiant / Nom sur iLOQ (ciblage notification)"
            value={iloqPersonId}
            onChangeText={setIloqPersonId}
            placeholder="Ex: Nom complet tel qu'enregistré sur iLOQ"
            hint="Garantit que seul le téléphone de cet utilisateur reçoit la demande d'état de serrure."
          />

          <View style={{ gap: 6 }}>
            <Txt variant="caption" color="txtSub">
              {t('adm.users.role')}
            </Txt>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title="Manager"
                  variant={role === 'MANAGER' ? 'primary' : 'outline'}
                  onPress={() => setRole('MANAGER')}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title="Azure Admin"
                  variant={role === 'AZURE_ADMIN' ? 'primary' : 'outline'}
                  onPress={() => setRole('AZURE_ADMIN')}
                />
              </View>
            </View>
          </View>

          {role === 'MANAGER' && agencies.length > 0 ? (
            <View style={{ gap: 6 }}>
              <Txt variant="caption" color="txtSub">
                {t('adm.users.selectAgency')}
              </Txt>
              <ChipRow>
                {agencies.map((a) => (
                  <Chip
                    key={a.id}
                    label={a.name}
                    active={agencyId === a.id}
                    onPress={() => setAgencyId(a.id)}
                  />
                ))}
              </ChipRow>
            </View>
          ) : null}

          <Button
            title={t('common.save')}
            icon="checkmark"
            variant="primary"
            loading={submitting}
            disabled={!name.trim() || !email.trim() || !password || submitting}
            onPress={handleCreate}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
