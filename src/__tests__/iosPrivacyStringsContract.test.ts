// Config guard for the iOS privacy strings App Review reads (GOO-673 launch checklist).
//
// Build 97 shipped two strings from defaults: Face ID's purpose string was Expo's generic "Allow
// $(PRODUCT_NAME) to use Face ID", which does not say why (Guideline 5.1.1), and the Expo Dev
// Launcher's local-network permission and _expo._tcp Bonjour service rode along into a store
// build. Dev launcher ships a release-only strip phase, but it did not take effect on EAS.
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  DEV_CLIENT_PROFILES,
  stripDevLauncherNetworkKeys,
} from '../../plugins/withoutDevLauncherNetworkKeys';

const root = join(__dirname, '../..');
const config = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo;
const eas = JSON.parse(readFileSync(join(root, 'eas.json'), 'utf8'));

const DEV_LAUNCHER_TEXT =
  'Expo Dev Launcher uses the local network to discover and connect to development servers running on your computer.';

describe('Face ID purpose string', () => {
  it('says what Face ID is for, instead of the generic default', () => {
    const entry = config.plugins.find(
      (p: unknown) => Array.isArray(p) && p[0] === 'expo-local-authentication',
    );
    expect(entry).toBeDefined();
    const text: string = entry[1].faceIDPermission;
    expect(text).toMatch(/App Lock/);
    expect(text).not.toMatch(/\$\(PRODUCT_NAME\)/);
  });
});

describe('dev launcher network keys stay out of store builds', () => {
  it('registers the strip plugin', () => {
    expect(config.plugins).toContain('./plugins/withoutDevLauncherNetworkKeys');
  });

  it('keeps its development-client profile list in step with eas.json', () => {
    const devClient = Object.entries(eas.build)
      .filter(([, profile]) => (profile as { developmentClient?: boolean }).developmentClient)
      .map(([name]) => name)
      .sort();
    expect([...DEV_CLIENT_PROFILES].sort()).toEqual(devClient);
  });

  it('removes the dev launcher keys and every _expo._tcp entry for a store profile, keeping other services', () => {
    const plist = {
      NSLocalNetworkUsageDescription: DEV_LAUNCHER_TEXT,
      NSBonjourServices: ['_expo._tcp', '_other._tcp'],
      NSMicrophoneUsageDescription: 'mic',
    };
    expect(stripDevLauncherNetworkKeys(plist, 'production')).toEqual({
      NSBonjourServices: ['_other._tcp'],
      NSMicrophoneUsageDescription: 'mic',
    });
  });

  it('drops the Bonjour list entirely when only the dev launcher used it', () => {
    const out = stripDevLauncherNetworkKeys(
      { NSLocalNetworkUsageDescription: DEV_LAUNCHER_TEXT, NSBonjourServices: ['_expo._tcp.'] },
      'internal',
    );
    expect(out).toEqual({});
  });

  it('keeps a local-network description the app wrote itself', () => {
    const own = { NSLocalNetworkUsageDescription: 'GoodParts finds your speaker on the network.' };
    expect(stripDevLauncherNetworkKeys(own, 'production')).toEqual(own);
  });

  it.each([...DEV_CLIENT_PROFILES, undefined])('leaves the keys alone for %p, where the dev launcher needs them', (profile) => {
    const plist = { NSLocalNetworkUsageDescription: DEV_LAUNCHER_TEXT, NSBonjourServices: ['_expo._tcp'] };
    expect(stripDevLauncherNetworkKeys(plist, profile)).toEqual(plist);
  });
});
