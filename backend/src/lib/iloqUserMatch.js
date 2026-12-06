/**
 * Utilitaire de correspondance d'identité entre un événement d'accès iLOQ et un utilisateur Green Agency.
 *
 * Problème résolu :
 * Lorsque l'API iLOQ remonte un événement d'accès (Person.FullName, PersonName ou Person_ID),
 * seul le téléphone de la personne qui a réellement déverrouillé la serrure doit recevoir
 * la notification de confirmation d'état (Ouvert / Fermé) — et NON ses collègues qui ont aussi
 * accès à cette même serrure.
 */

function normalizeIdentity(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s@.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Trouve l'utilisateur Green Agency correspondant à la personne ayant ouvert la serrure iLOQ.
 *
 * Ordre de priorité :
 * 1. Correspondance exacte sur `user.iloqPersonId` (identifiant ou nom exact configuré sur le profil)
 * 2. Correspondance exacte (insensible à la casse et aux accents) sur `user.name` ou `user.email`
 * 3. Correspondance par jetons (prénom + nom dans n'importe quel ordre, ex: "ALAMI Karim" == "Karim Alami")
 *
 * @param {Array} agencyUsers - Liste des utilisateurs de l'agence ({ id, name, email, iloqPersonId, pushToken })
 * @param {string} iloqPersonName - Nom ou identifiant remonté par l'API iLOQ
 * @param {string} [iloqPersonId] - ID optionnel remonté par iLOQ (Person_ID)
 * @returns {Object|null} L'utilisateur cible unique, ou null si aucune correspondance fiable
 */
function matchUserForIloqEvent(agencyUsers, iloqPersonName, iloqPersonId = null) {
  if (!Array.isArray(agencyUsers) || agencyUsers.length === 0) return null;

  const normEventName = normalizeIdentity(iloqPersonName);
  const normEventId = normalizeIdentity(iloqPersonId);

  if ((!normEventName || normEventName === 'inconnu' || normEventName === 'unknown') && !normEventId) {
    return null;
  }

  // 1. Correspondance sur iloqPersonId explicite
  if (normEventId || normEventName) {
    const byExplicitId = agencyUsers.find((u) => {
      if (!u.iloqPersonId) return false;
      const normUserIloq = normalizeIdentity(u.iloqPersonId);
      return normUserIloq && (normUserIloq === normEventId || normUserIloq === normEventName);
    });
    if (byExplicitId) return byExplicitId;
  }

  if (!normEventName) return null;

  // 2. Correspondance exacte sur le nom complet ou l'email
  const byExactNameOrEmail = agencyUsers.find((u) => {
    const normName = normalizeIdentity(u.name);
    const normEmail = normalizeIdentity(u.email);
    const emailLocal = normEmail.split('@')[0]?.replace(/[._-]/g, ' ');
    return normName === normEventName || normEmail === normEventName || emailLocal === normEventName;
  });
  if (byExactNameOrEmail) return byExactNameOrEmail;

  // 3. Correspondance par jetons (ex: "Dupont Jean" <-> "Jean Dupont")
  const eventTokens = normEventName.split(' ').filter((t) => t.length >= 2);
  if (eventTokens.length > 0) {
    const byTokens = agencyUsers.find((u) => {
      const userTokens = normalizeIdentity(u.name)
        .split(' ')
        .filter((t) => t.length >= 2);
      if (userTokens.length === 0) return false;
      // Tous les jetons du nom utilisateur sont présents dans le nom iLOQ (ou inversement si >= 2 jetons)
      const allUserInEvent = userTokens.every((t) => eventTokens.includes(t));
      const allEventInUser = eventTokens.every((t) => userTokens.includes(t));
      return allUserInEvent || (eventTokens.length >= 2 && allEventInUser);
    });
    if (byTokens) return byTokens;
  }

  return null;
}

/**
 * Envoie une notification Push native via Expo Push Service au téléphone de l'utilisateur ciblé
 * (fonctionne même lorsque l'application est en arrière-plan ou l'écran verrouillé).
 */
async function sendTargetedExpoPush(user, payload) {
  if (!user?.pushToken || !user.pushToken.startsWith('ExponentPushToken')) return;
  try {
    const axios = require('axios');
    await axios.post(
      'https://exp.host/--/api/v2/push/send',
      {
        to: user.pushToken,
        sound: 'default',
        priority: 'high',
        title: `🔓 ${payload.lockName}`,
        body: `Bonjour ${user.name}, confirmez-vous l'ouverture ou la fermeture de cette porte ?`,
        data: payload,
      },
      {
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        timeout: 4000,
      }
    );
  } catch (err) {
    console.warn('[Push Notification] Échec envoi Expo Push:', err.message);
  }
}

module.exports = {
  normalizeIdentity,
  matchUserForIloqEvent,
  sendTargetedExpoPush,
};
