import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';
import { addAppBreadcrumb } from '../sentry';
import { CRISIS_RESOURCES, type CrisisResourceAction } from '../../data/crisisResources';
import { openCrisisResource, silentLinkOpeners } from '../crisisResourceLink';
import { defaultLinkOpeners } from '../openExternalLink';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('CRISIS_RESOURCES', () => {
  it('offers call, text and an outside-the-US helpline, each labelled', () => {
    expect(CRISIS_RESOURCES.actions.map((a) => [a.key, a.url])).toEqual([
      ['call', 'tel:988'],
      ['text', 'sms:988'],
      ['helpline', 'https://findahelpline.com'],
    ]);
    for (const action of CRISIS_RESOURCES.actions) {
      expect(action.label.length).toBeGreaterThan(0);
      expect(action.accessibilityLabel.length).toBeGreaterThan(0);
    }
  });

  it('is frozen, so no caller can edit the copy', () => {
    expect(Object.isFrozen(CRISIS_RESOURCES)).toBe(true);
    expect(Object.isFrozen(CRISIS_RESOURCES.actions)).toBe(true);
  });

  it('has verbatim copy with curly apostrophes', () => {
    expect(CRISIS_RESOURCES.heading).toBe('If you need someone now');
    expect(CRISIS_RESOURCES.body).toBe(
      'Some of what you said sounds really heavy. You don’t have to carry it alone. ' +
        'If you’re thinking about ending your life or hurting yourself, you can reach someone now.'
    );
    expect(CRISIS_RESOURCES.fallback).toBe(
      'Couldn’t open that. Call or text 988, or visit findahelpline.com.'
    );
  });

  it('action types are properly narrowed to literal unions (compile-time guard)', () => {
    // Type-level check: this ensures key is not widened to string.
    const first: CrisisResourceAction = CRISIS_RESOURCES.actions[0];
    expect(first.key).toBe('call');
    // Runtime assertion of the key set, so the test can actually fail.
    expect(CRISIS_RESOURCES.actions.map((a) => a.key)).toEqual(['call', 'text', 'helpline']);
  });
});

describe('openCrisisResource', () => {
  it('passes the silent openers to openExternalLink', async () => {
    const open = jest.fn().mockResolvedValue('system');
    await expect(openCrisisResource('tel:988', open)).resolves.toBe('system');
    expect(open).toHaveBeenCalledWith('tel:988', silentLinkOpeners);
  });

  it('reuses the default openers and replaces only report', () => {
    expect(silentLinkOpeners.openInApp).toBe(defaultLinkOpeners.openInApp);
    expect(silentLinkOpeners.openInSystem).toBe(defaultLinkOpeners.openInSystem);
    expect(silentLinkOpeners.report).not.toBe(defaultLinkOpeners.report);
  });

  // The reason this module exists: openExternalLink's default report writes a Sentry
  // breadcrumb carrying the URL, which would record that this user reached for a crisis line.
  it('writes no breadcrumb when every opener fails', async () => {
    (WebBrowser.openBrowserAsync as jest.Mock).mockRejectedValue(new Error('no browser'));
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no handler'));

    await expect(openCrisisResource('https://findahelpline.com')).resolves.toBe('failed');
    await expect(openCrisisResource('tel:988')).resolves.toBe('failed');
    expect(addAppBreadcrumb).not.toHaveBeenCalled();
  });
});
