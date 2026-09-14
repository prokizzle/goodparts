import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';
import { addAppBreadcrumb } from '../sentry';
import {
  createLinkTaps,
  defaultLinkOpeners,
  isWebUrl,
  openExternalLink,
  type LinkOpenOutcome,
  type LinkOpeners,
} from '../openExternalLink';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));

const TERMS_URL = 'https://feelingmindful.com/apps/good-parts/terms';
const PRIVACY_URL = 'https://feelingmindful.com/apps/good-parts/privacy';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeOpeners(over: Partial<LinkOpeners> = {}): LinkOpeners {
  return {
    openInApp: jest.fn().mockResolvedValue({ type: 'cancel' }),
    openInSystem: jest.fn().mockResolvedValue(undefined),
    report: jest.fn(),
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('isWebUrl', () => {
  it.each([
    ['https://feelingmindful.com/apps/good-parts/privacy', true],
    ['http://example.com', true],
    ['HTTPS://SUPPORT.FEELINGMINDFUL.COM', true],
    ['mailto:someone@example.com', false],
    ['app-settings:', false],
    ['market://details?id=com.feelingmindful.goodparts', false],
    ['httpsfeelingmindful.com', false],
  ])('%s is a web URL: %s', (url, expected) => {
    expect(isWebUrl(url)).toBe(expected);
  });
});

describe('openExternalLink', () => {
  it('opens a web link in the in-app browser and nowhere else', async () => {
    const openers = makeOpeners();

    await expect(openExternalLink(TERMS_URL, openers)).resolves.toBe('inApp');

    expect(openers.openInApp).toHaveBeenCalledWith(TERMS_URL);
    expect(openers.openInSystem).not.toHaveBeenCalled();
    expect(openers.report).not.toHaveBeenCalled();
  });

  it('counts an in-app browser that resolves with no result as opened, without a report', async () => {
    const openers = makeOpeners({ openInApp: jest.fn().mockResolvedValue(undefined) });

    await expect(openExternalLink(TERMS_URL, openers)).resolves.toBe('inApp');

    expect(openers.openInSystem).not.toHaveBeenCalled();
    expect(openers.report).not.toHaveBeenCalled();
  });

  // iOS resolves 'locked' while another browser session is held: a double tap during the
  // present animation, or a session whose presentation never completed and now blocks every
  // later tap. Opening Safari as well would be wrong for the first, so it still counts as
  // opened, but the report makes the second visible.
  it('counts a locked in-app browser as opened, and reports it', async () => {
    const openers = makeOpeners({ openInApp: jest.fn().mockResolvedValue({ type: 'locked' }) });

    await expect(openExternalLink(TERMS_URL, openers)).resolves.toBe('inApp');

    expect(openers.openInSystem).not.toHaveBeenCalled();
    expect(openers.report).toHaveBeenCalledTimes(1);
    expect(openers.report).toHaveBeenCalledWith('inApp', TERMS_URL, 'locked');
  });

  it('falls back to the system handler when the in-app browser throws', async () => {
    const inAppError = new Error('No matching browser activity found');
    const openers = makeOpeners({ openInApp: jest.fn().mockRejectedValue(inAppError) });

    await expect(openExternalLink(TERMS_URL, openers)).resolves.toBe('system');

    expect(openers.openInSystem).toHaveBeenCalledWith(TERMS_URL);
    expect(openers.report).toHaveBeenCalledTimes(1);
    expect(openers.report).toHaveBeenCalledWith('inApp', TERMS_URL, inAppError);
  });

  it('resolves to failed, rather than rejecting, when both ways fail', async () => {
    const inAppError = new Error('unavailable');
    const systemError = new Error('refused');
    const openers = makeOpeners({
      openInApp: jest.fn().mockRejectedValue(inAppError),
      openInSystem: jest.fn().mockRejectedValue(systemError),
    });

    await expect(openExternalLink(TERMS_URL, openers)).resolves.toBe('failed');

    expect(openers.report).toHaveBeenNthCalledWith(1, 'inApp', TERMS_URL, inAppError);
    expect(openers.report).toHaveBeenNthCalledWith(2, 'system', TERMS_URL, systemError);
  });

  it('hands a non-web link straight to the system handler', async () => {
    const openers = makeOpeners();

    await expect(openExternalLink('mailto:someone@example.com', openers)).resolves.toBe('system');

    expect(openers.openInApp).not.toHaveBeenCalled();
    expect(openers.openInSystem).toHaveBeenCalledWith('mailto:someone@example.com');
  });

  it('resolves to failed when the system handler refuses a non-web link', async () => {
    const systemError = new Error('no handler');
    const openers = makeOpeners({ openInSystem: jest.fn().mockRejectedValue(systemError) });

    await expect(openExternalLink('mailto:someone@example.com', openers)).resolves.toBe('failed');

    expect(openers.openInApp).not.toHaveBeenCalled();
    expect(openers.report).toHaveBeenCalledTimes(1);
    expect(openers.report).toHaveBeenCalledWith('system', 'mailto:someone@example.com', systemError);
  });
});

describe('createLinkTaps', () => {
  it('resolves the latest tap with its outcome', async () => {
    const open = jest.fn().mockResolvedValue('failed');
    const taps = createLinkTaps(open);

    await expect(taps.open(TERMS_URL)).resolves.toBe('failed');

    expect(open).toHaveBeenCalledWith(TERMS_URL);
  });

  // A tap's fallback can fail after a later tap has started, and on iOS that later tap's
  // in-app browser stays pending until it is dismissed. Its never settling must not matter.
  it('supersedes an earlier tap once a later one has started, even one that never settles', async () => {
    const privacy = deferred<LinkOpenOutcome>();
    const open = jest
      .fn()
      .mockReturnValueOnce(privacy.promise)
      .mockReturnValueOnce(new Promise<never>(() => {}));
    const taps = createLinkTaps(open);

    const privacyTap = taps.open(PRIVACY_URL);
    void taps.open(TERMS_URL);
    privacy.resolve('failed');

    await expect(privacyTap).resolves.toBe('superseded');
    expect(open).toHaveBeenNthCalledWith(1, PRIVACY_URL);
    expect(open).toHaveBeenNthCalledWith(2, TERMS_URL);
  });

  it('still reports a later tap that settles before an earlier one', async () => {
    const privacy = deferred<LinkOpenOutcome>();
    const open = jest.fn().mockReturnValueOnce(privacy.promise).mockResolvedValueOnce('failed');
    const taps = createLinkTaps(open);

    const privacyTap = taps.open(PRIVACY_URL);
    await expect(taps.open(TERMS_URL)).resolves.toBe('failed');
    privacy.resolve('inApp');

    await expect(privacyTap).resolves.toBe('superseded');
  });

  // For unmount: nothing started before cancel reports, and a remount (StrictMode) still works.
  it('supersedes a pending tap on cancel, and reports taps started after it', async () => {
    const taps = createLinkTaps(jest.fn().mockResolvedValue('failed'));

    const pending = taps.open(TERMS_URL);
    taps.cancel();

    await expect(pending).resolves.toBe('superseded');
    await expect(taps.open(TERMS_URL)).resolves.toBe('failed');
  });

  it('opens through openExternalLink by default', async () => {
    (WebBrowser.openBrowserAsync as jest.Mock).mockResolvedValue({ type: 'opened' });

    await expect(createLinkTaps().open(TERMS_URL)).resolves.toBe('inApp');

    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(TERMS_URL);
  });
});

describe('defaultLinkOpeners', () => {
  it('opens the in-app browser with expo-web-browser', async () => {
    (WebBrowser.openBrowserAsync as jest.Mock).mockResolvedValue({ type: 'opened' });
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    await expect(openExternalLink(TERMS_URL)).resolves.toBe('inApp');

    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(TERMS_URL);
    expect(openURL).not.toHaveBeenCalled();
    openURL.mockRestore();
  });

  it('falls back to Linking.openURL as the system handler', async () => {
    (WebBrowser.openBrowserAsync as jest.Mock).mockRejectedValue(new Error('unavailable'));
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    await expect(openExternalLink(TERMS_URL)).resolves.toBe('system');

    expect(openURL).toHaveBeenCalledWith(TERMS_URL);
    openURL.mockRestore();
  });

  it('leaves a warning breadcrumb naming the stage that failed', () => {
    defaultLinkOpeners.report('inApp', TERMS_URL, new Error('boom'));

    expect(addAppBreadcrumb).toHaveBeenCalledWith(
      'link',
      'link failed to open',
      { stage: 'inApp', url: TERMS_URL, error: 'Error: boom' },
      'warning',
    );
  });
});
