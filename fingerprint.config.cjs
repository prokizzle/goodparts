// The native license list must match the dependencies in an OTA bundle.
const { createHash } = require('node:crypto');
const { collectMobileNotices } = require('../../scripts/mobile-notices.mjs');
module.exports = {
  extraSources: [
    {
      type: 'contents',
      id: 'bundled-license-notices',
      contents: createHash('sha256').update(JSON.stringify({
        notices: collectMobileNotices(__dirname),
        android: require('../../scripts/mobile-license-sources.json').androidLicenses,
      })).digest('hex'),
      reasons: ['License notices are embedded in the native binary'],
    },
    { type: 'file', filePath: '../../scripts/mobile-notices.gradle', reasons: ['Native archive notice collection'] },
  ],
};
