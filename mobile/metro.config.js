const { getDefaultConfig } = require('expo/metro-config');

// Synchronise automatiquement l'IP Wi-Fi active dans .env à chaque lancement
try {
  require('./scripts/sync-ip').syncIp();
} catch (e) {
  // Ignoré en cas d'erreur mineure
}

module.exports = getDefaultConfig(__dirname);
