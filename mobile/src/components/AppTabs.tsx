import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ColorValue, Pressable, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import {
  isEventForCurrentUser,
  LockAccessPayload,
  setupUserNotifications,
  subscribeToNotificationActions,
  triggerSystemLockNotification,
} from '@/lib/notifications';
import { useRealtimeEvent } from '@/lib/realtime';
import { fonts, useTheme } from '@/lib/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function tabIcon(active: IconName, inactive: IconName) {
  // eslint-disable-next-line react/display-name
  return ({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) => (
    <Ionicons name={focused ? active : inactive} size={size} color={color as string} />
  );
}

/**
 * Notification interactive de confirmation d'accès (Ouverture ou Fermeture) pour déclencher les automatisations.
 * S'affiche UNIQUEMENT sur le téléphone de la personne qui a ouvert la porte (et dans sa barre de notification système).
 */
export function AccessConfirmNotification() {
  const { colors } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [pendingAccess, setPendingAccess] = useState<LockAccessPayload | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Initialise les permissions et le canal de notification système au montage
  useEffect(() => {
    if (user) {
      void setupUserNotifications();
    }
  }, [user]);

  // Permet de confirmer l'état directement depuis les boutons de la barre de notification du téléphone
  useEffect(() => {
    return subscribeToNotificationActions(
      async (lockId, status) => {
        try {
          const { api } = await import('@/lib/api');
          await api.confirmLockStatus(lockId, status);
          setPendingAccess((prev) => (prev?.lockId === lockId ? null : prev));
        } catch (e) {
          console.warn('Erreur confirmation depuis barre de notification:', e);
        }
      },
      (payload) => {
        setPendingAccess(payload);
      }
    );
  }, []);

  useRealtimeEvent('lock:confirm_needed', (payload: LockAccessPayload) => {
    // Filtrage strict : ne s'affiche QUE sur le téléphone de la personne ayant ouvert la porte
    if (!isEventForCurrentUser(payload, user)) {
      return;
    }
    setPendingAccess(payload);
    void triggerSystemLockNotification(payload);
  });

  const handleConfirm = async (status: 'open' | 'closed') => {
    if (!pendingAccess || submitting) return;
    setSubmitting(true);
    try {
      const { api } = await import('@/lib/api');
      await api.confirmLockStatus(pendingAccess.lockId, status);
      setPendingAccess(null);
    } catch (e) {
      console.warn('Erreur confirmation accès:', e);
    } finally {
      setSubmitting(false);
    }
  };

  if (!pendingAccess) return null;

  return (
    <View
      style={{
        position: 'absolute',
        top: insets.top + 8,
        left: 16,
        right: 16,
        backgroundColor: colors.surface,
        borderRadius: 18,
        padding: 16,
        gap: 12,
        elevation: 8,
        shadowColor: '#000',
        shadowOpacity: 0.25,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        zIndex: 9999,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              backgroundColor: colors.lime,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="key" size={20} color={colors.onLime} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant="body" style={{ fontFamily: fonts.bold }}>
              Accès détecté : {pendingAccess.lockName}
            </Txt>
            <Txt variant="caption" color="txtSub">
              Passage de {pendingAccess.userName}. Confirmez l'état :
            </Txt>
          </View>
        </View>
        <Pressable onPress={() => setPendingAccess(null)} hitSlop={10}>
          <Ionicons name="close" size={20} color={colors.muted} />
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable
          onPress={() => handleConfirm('open')}
          disabled={submitting}
          style={{
            flex: 1,
            backgroundColor: colors.lime,
            borderRadius: 12,
            paddingVertical: 10,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Txt variant="caption" style={{ fontFamily: fonts.bold, color: colors.onLime }}>
            🟢 Ouvert (Déclencher scénario)
          </Txt>
        </Pressable>
        <Pressable
          onPress={() => handleConfirm('closed')}
          disabled={submitting}
          style={{
            flex: 1,
            backgroundColor: colors.surface2,
            borderRadius: 12,
            paddingVertical: 10,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Txt variant="caption" style={{ fontFamily: fonts.bold, color: colors.txt }}>
            🔴 Fermé (Déclencher scénario)
          </Txt>
        </Pressable>
      </View>
    </View>
  );
}

/** Bannière d'alerte temps réel (ex : accès refusé) affichée au-dessus de tous les onglets. */
export function AlertBanner() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useT();
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setMessage(null);
  }, []);

  useRealtimeEvent('alert', (payload: { message?: string }) => {
    setMessage(payload?.message ?? t('layout.alert'));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), 8000);
  });

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  if (!message) return null;

  return (
    <Pressable
      onPress={dismiss}
      accessibilityRole="alert"
      style={{
        position: 'absolute',
        top: insets.top + 8,
        left: 16,
        right: 16,
        backgroundColor: colors.danger,
        borderRadius: 16,
        padding: 14,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        elevation: 6,
        shadowColor: '#000',
        shadowOpacity: 0.25,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
      }}
    >
      <Ionicons name="warning" size={22} color="#FFFFFF" />
      <Txt variant="caption" style={{ flex: 1, color: '#FFFFFF', fontFamily: fonts.bold }}>
        {message}
      </Txt>
      <Ionicons name="close" size={20} color="#FFFFFF" />
    </Pressable>
  );
}

/** Conteneur d'onglets commun aux deux interfaces (même apparence, même thème stable). */
export function AppTabs({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.successTxt,
          tabBarInactiveTintColor: colors.muted,
          tabBarAllowFontScaling: false,
          tabBarLabelStyle: { fontFamily: fonts.bold, fontSize: 10.5 },
          // Fond explicite sur chaque scène : pas de flash blanc/noir au changement d'onglet.
          sceneStyle: { backgroundColor: colors.bg },
          tabBarStyle: {
            backgroundColor: colors.surface,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            elevation: 0,
            shadowOpacity: 0,
            height: 60 + insets.bottom,
            paddingTop: 6,
            paddingBottom: Math.max(insets.bottom, 8),
          },
        }}
      >
        {children}
      </Tabs>
      <AccessConfirmNotification />
      <AlertBanner />
    </View>
  );
}
