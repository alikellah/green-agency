import { Platform } from 'react-native';
import { isRunningInExpoGo, requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { api, User } from './api';

export interface LockAccessPayload {
  lockId: string;
  lockName: string;
  userName: string;
  targetUserId?: string | null;
  targetEmail?: string | null;
  detectedEvent: string;
  timestamp?: string;
}

function normalizeIdentity(str?: string | null): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s@.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Vérifie strictement si l'événement d'ouverture de serrure iLOQ concerne
 * l'utilisateur connecté sur CE téléphone (et non son collègue).
 */
export function isEventForCurrentUser(payload: LockAccessPayload, currentUser: User | null): boolean {
  if (!payload?.lockId || !currentUser) return false;

  if (payload.targetUserId) {
    return payload.targetUserId === currentUser.id;
  }

  if (payload.targetEmail && currentUser.email) {
    return payload.targetEmail.toLowerCase() === currentUser.email.toLowerCase();
  }

  const eventPerson = normalizeIdentity(payload.userName);
  if (!eventPerson || eventPerson === 'inconnu' || eventPerson === 'unknown') {
    return false;
  }

  if (currentUser.iloqPersonId) {
    const normIloq = normalizeIdentity(currentUser.iloqPersonId);
    if (normIloq && normIloq === eventPerson) return true;
  }

  const normUserName = normalizeIdentity(currentUser.name);
  if (normUserName && normUserName === eventPerson) return true;

  const userTokens = normUserName.split(' ').filter((t) => t.length >= 2);
  const eventTokens = eventPerson.split(' ').filter((t) => t.length >= 2);
  if (userTokens.length > 0 && eventTokens.length > 0) {
    const allMatch = userTokens.every((t) => eventTokens.includes(t));
    if (allMatch) return true;
  }

  return false;
}

function hasNativeModule(name: string): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return Boolean(requireOptionalNativeModule(name));
  } catch {
    return false;
  }
}

/**
 * Charge uniquement les sous-modules natifs réellement présents dans le binaire courant.
 * Évite d'importer le barrel `expo-notifications` qui tente de charger `ExpoTopicSubscriptionModule`
 * (absent dans Expo Go sur Android depuis SDK 53+).
 */
export async function setupUserNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    if (hasNativeModule('ExpoNotificationsHandlerModule') && hasNativeModule('ExpoNotificationPresenter')) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { setNotificationHandler } = require('expo-notifications/build/NotificationsHandler');
      setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });
    }

    if (Platform.OS === 'android' && hasNativeModule('ExpoNotificationChannelManager')) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { setNotificationChannelAsync } = require('expo-notifications/build/setNotificationChannelAsync');
      await setNotificationChannelAsync('iloq-access', {
        name: 'Accès Serrures iLOQ',
        importance: 5, // AndroidImportance.MAX
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#74DA00',
        sound: 'default',
      });
    }

    if (hasNativeModule('ExpoNotificationCategoriesModule')) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { setNotificationCategoryAsync } = require('expo-notifications/build/setNotificationCategoryAsync');
      await setNotificationCategoryAsync('LOCK_CONFIRM', [
        {
          identifier: 'CONFIRM_OPEN',
          buttonTitle: '🟢 Porte Ouverte',
          options: { opensAppToForeground: false },
        },
        {
          identifier: 'CONFIRM_CLOSED',
          buttonTitle: '🔴 Porte Fermée',
          options: { opensAppToForeground: false },
        },
      ]);
    }

    if (hasNativeModule('ExpoNotificationPermissionsModule')) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getPermissionsAsync, requestPermissionsAsync } = require('expo-notifications/build/NotificationPermissions');
      const { status: existingStatus } = await getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await requestPermissionsAsync();
        finalStatus = status;
      }
      if (finalStatus !== 'granted') return;
    }

    // L'enregistrement Push distant n'est disponible que dans l'APK compilé (hors Expo Go)
    if (!isRunningInExpoGo() && hasNativeModule('ExpoPushTokenManager')) {
      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ?? (Constants as any).easConfig?.projectId;
      if (projectId) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { getExpoPushTokenAsync } = require('expo-notifications/build/getExpoPushTokenAsync');
        const tokenRes = await getExpoPushTokenAsync({ projectId });
        if (tokenRes?.data) {
          await api.registerPushProfile({ pushToken: tokenRes.data });
        }
      }
    }
  } catch {
    // Repli silencieux si un sous-module n'est pas supporté sur l'appareil courant
  }
}

/**
 * Affiche immédiatement une notification native dans la barre de statut du téléphone
 * de la personne qui vient d'actionner la serrure iLOQ.
 */
export async function triggerSystemLockNotification(payload: LockAccessPayload): Promise<void> {
  if (!hasNativeModule('ExpoNotificationScheduler')) return;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { scheduleNotificationAsync } = require('expo-notifications/build/scheduleNotificationAsync');
    await scheduleNotificationAsync({
      content: {
        title: `🔓 Accès détecté : ${payload.lockName}`,
        body: `${payload.userName}, confirmez l'état de la serrure (Ouvert ou Fermé) pour lancer le scénario.`,
        sound: 'default',
        priority: 'max',
        categoryIdentifier: 'LOCK_CONFIRM',
        data: payload,
      },
      trigger: null,
    });
  } catch {
    // Fallback silencieux
  }
}

/**
 * Écoute les réponses aux boutons d'action directement depuis la barre de notification du téléphone.
 */
export function subscribeToNotificationActions(
  onConfirmFromBar: (lockId: string, status: 'open' | 'closed') => void,
  onSelectNotification: (payload: LockAccessPayload) => void,
): () => void {
  if (!hasNativeModule('ExpoNotificationsEmitter')) return () => {};

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { addNotificationResponseReceivedListener } = require('expo-notifications/build/NotificationsEmitter');
    const sub = addNotificationResponseReceivedListener((response: any) => {
      const actionId = response?.actionIdentifier;
      const data = response?.notification?.request?.content?.data as LockAccessPayload | undefined;
      if (!data?.lockId) return;

      if (actionId === 'CONFIRM_OPEN') {
        onConfirmFromBar(data.lockId, 'open');
      } else if (actionId === 'CONFIRM_CLOSED') {
        onConfirmFromBar(data.lockId, 'closed');
      } else {
        onSelectNotification(data);
      }
    });

    return () => {
      try {
        sub?.remove?.();
      } catch {}
    };
  } catch {
    return () => {};
  }
}
