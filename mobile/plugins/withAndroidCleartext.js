const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Active android:usesCleartextTraffic="true" sur <application> dans AndroidManifest.xml
 * afin que l'APK Android puisse communiquer en HTTP local avec le backend Green Agency
 * (ex: http://192.168.1.16:4000) ainsi qu'avec les équipements Shelly en réseau local (192.168.33.1).
 */
module.exports = function withAndroidCleartext(config) {
  return withAndroidManifest(config, (modConfig) => {
    const mainApplication = modConfig.modResults.manifest.application?.[0];
    if (mainApplication) {
      mainApplication.$ = mainApplication.$ || {};
      mainApplication.$['android:usesCleartextTraffic'] = 'true';
    }
    return modConfig;
  });
};
