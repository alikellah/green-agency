import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInputInstance, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '@/components/Logo';
import { PreferencesSection } from '@/components/SettingsScreen';
import { Button, ErrorBanner, Input, Sheet, Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

export default function LoginScreen() {
  const { login } = useAuth();
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  const canSubmit = email.trim().length > 0 && password.length > 0 && !loading;

  async function submit() {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password || loading) return;
    if (cleanEmail.length > 120 || password.length > 128) {
      setError(t('login.failed'));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await login(cleanEmail, password);
      // La navigation vers l'interface (admin ou utilisateur) est automatique (routes protégées par rôle).
    } catch (e) {
      setError(e instanceof Error ? e.message : t('login.failed'));
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingHorizontal: 24,
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 24,
        }}
      >
        {/* Langue et thème accessibles dès la connexion */}
        <Pressable
          onPress={() => setPrefsOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={t('login.preferences')}
          hitSlop={10}
          style={{
            position: 'absolute',
            top: insets.top + 8,
            end: 20,
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: colors.surface,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="options-outline" size={22} color={colors.txt} />
        </Pressable>

        <View style={{ alignItems: 'center', marginBottom: 24 }}>
          <View
            style={{
              paddingVertical: 14,
              paddingHorizontal: 22,
              borderRadius: 22,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Logo height={58} />
          </View>
        </View>

        <Txt variant="title" style={{ textAlign: 'center', fontSize: 24 }}>{t('login.title')}</Txt>
        <Txt variant="body" color="txtSub" style={{ marginTop: 4, marginBottom: 24, textAlign: 'center' }}>
          {t('login.subtitle')}
        </Txt>

        {error ? (
          <View style={{ marginBottom: 16 }}>
            <ErrorBanner message={error} onDismiss={() => setError(null)} />
          </View>
        ) : null}

        <View style={{ gap: 18 }}>
          <Input
            label={t('login.email')}
            value={email}
            onChangeText={setEmail}
            placeholder="vous@entreprise.ma"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            editable={!loading}
            maxLength={120}
            style={{ height: 54 }}
          />

          <View>
            <Input
              ref={passwordRef}
              label={t('login.password')}
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              style={{ height: 54, paddingEnd: 52 }}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={submit}
              editable={!loading}
              maxLength={128}
            />
            <Pressable
              onPress={() => setShowPassword((v) => !v)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? t('login.hidePwd') : t('login.showPwd')}
              style={{ position: 'absolute', end: 16, bottom: 0, height: 54, justifyContent: 'center' }}
            >
              <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.muted} />
            </Pressable>
          </View>

          <View style={{ marginTop: 6 }}>
            <Button title={t('login.submit')} icon="arrow-forward" onPress={submit} loading={loading} disabled={!canSubmit} />
          </View>
        </View>

        <Txt variant="caption" color="muted" style={{ textAlign: 'center', marginTop: 40 }}>
          {t('common.footer')}
        </Txt>
      </ScrollView>

      <Sheet visible={prefsOpen} title={t('login.preferences')} onClose={() => setPrefsOpen(false)}>
        <PreferencesSection />
      </Sheet>
    </KeyboardAvoidingView>
  );
}
