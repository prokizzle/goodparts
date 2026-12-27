// The native license list must match the dependencies in an OTA bundle.
const { createHash } = require('node:crypto');
const { collectMobileNotices } = require('./scripts/shared/mobile-notices.mjs');
module.exports = {
  // SDK 58 defaults to 'balanced', which ignores expo.version and eas.json; both stay runtime
  // inputs so the OTA-versus-store-build rules hold (GOO-466).
  preset: 'strict',
  extraSources: [
    {
      type: 'contents',
      id: 'bundled-license-notices',
      contents: createHash('sha256').update(JSON.stringify({
        notices: collectMobileNotices(__dirname),
        android: require('./scripts/shared/mobile-license-sources.json').androidLicenses,
      })).digest('hex'),
      reasons: ['License notices are embedded in the native binary'],
    },
    { type: 'file', filePath: 'scripts/shared/mobile-notices.gradle', reasons: ['Native archive notice collection'] },
  ],
};
