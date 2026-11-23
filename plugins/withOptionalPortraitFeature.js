const { withAndroidManifest } = require('expo/config-plugins');

const PORTRAIT_FEATURE = 'android.hardware.screen.portrait';

module.exports = function withOptionalPortraitFeature(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    const features = manifest['uses-feature'] ?? (manifest['uses-feature'] = []);
    const portraitFeature = features.find(
      (feature) => feature.$?.['android:name'] === PORTRAIT_FEATURE,
    );

    if (portraitFeature) {
      portraitFeature.$['android:required'] = 'false';
    } else {
      features.push({
        $: {
          'android:name': PORTRAIT_FEATURE,
          'android:required': 'false',
        },
      });
    }

    return config;
  });
};
