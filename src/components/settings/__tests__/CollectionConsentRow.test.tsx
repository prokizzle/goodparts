import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { CollectionConsentRow } from '../CollectionConsentRow';
import { CONSENT_ROW_LABEL } from '../../consent/consentToggleCopy';
import { grantCollectionConsent } from '../../../services/collectionConsentActions';
import {
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  grantConsent,
  type TranscriptionPreference,
} from '../../../services/transcriptionPreferenceState';

const UID = '55555555-5555-4555-8555-555555555555';
const OTHER_UID = '66666666-6666-4666-8666-666666666666';

let mockPref: TranscriptionPreference = DEFAULT_TRANSCRIPTION_PREFERENCE;
let mockLanded: (() => void)[] = [];
jest.mock('../../../services/transcriptionPreference', () => ({
  loadTranscriptionPreference: jest.fn(async () => mockPref),
  onTranscriptionPreferenceLanded: (listener: () => void) => {
    mockLanded.push(listener);
    return () => {
      mockLanded = mockLanded.filter((l) => l !== listener);
    };
  },
}));
jest.mock('../../../services/collectionConsentActions', () => ({ grantCollectionConsent: jest.fn() }));
jest.mock('../../../utils/accessibilityFocus', () => ({ focusAccessibilityLater: () => () => {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const mockGrant = grantCollectionConsent as jest.Mock;
const toggle = () => screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection });
const granted = (uid: string) => grantConsent(DEFAULT_TRANSCRIPTION_PREFERENCE, uid, 1, 'app_onboarding');

beforeEach(() => {
  jest.clearAllMocks();
  mockPref = DEFAULT_TRANSCRIPTION_PREFERENCE;
  mockLanded = [];
  mockGrant.mockImplementation(async () => {
    mockPref = granted(UID);
    for (const listener of mockLanded) listener();
    return true;
  });
});

describe('CollectionConsentRow', () => {
  it('is on with this account’s device grant and no withdrawal', async () => {
    mockPref = granted(UID);
    await render(<CollectionConsentRow uid={UID} withdrawn={false} onTurnOff={jest.fn()} onTurnedOn={jest.fn()} />);
    await waitFor(() => expect(toggle().props.value).toBe(true));
    expect(screen.getByText('On. Your entries are stored and analysed in the cloud.')).toBeTruthy();
  });

  it('is off when only another account on this phone has a grant', async () => {
    mockPref = granted(OTHER_UID);
    await render(<CollectionConsentRow uid={UID} withdrawn={false} onTurnOff={jest.fn()} onTurnedOn={jest.fn()} />);
    await waitFor(() => expect(screen.getByText(/Nothing new from this phone/)).toBeTruthy());
    expect(toggle().props.value).toBe(false);
  });

  it('turning on grants from Settings, with the withdrawal state the screen read, then tells the screen', async () => {
    const onTurnedOn = jest.fn();
    await render(<CollectionConsentRow uid={UID} withdrawn onTurnOff={jest.fn()} onTurnedOn={onTurnedOn} />);
    await fireEvent(toggle(), 'valueChange', true);

    await waitFor(() => expect(onTurnedOn).toHaveBeenCalledTimes(1));
    expect(mockGrant).toHaveBeenCalledWith(UID, 'app_settings', { withdrawn: true });
  });

  it('holds the switch while the grant is saved', async () => {
    let finish: (ok: boolean) => void = () => {};
    mockGrant.mockImplementationOnce(() => new Promise<boolean>((r) => { finish = r; }));
    await render(<CollectionConsentRow uid={UID} withdrawn={false} onTurnOff={jest.fn()} onTurnedOn={jest.fn()} />);
    await fireEvent(toggle(), 'valueChange', true);
    expect(toggle().props.disabled).toBe(true);
    await act(async () => finish(true));
    await waitFor(() => expect(toggle().props.disabled).toBe(false));
  });

  it('says so and stays off when the grant fails', async () => {
    mockGrant.mockResolvedValueOnce(false);
    const onTurnedOn = jest.fn();
    await render(<CollectionConsentRow uid={UID} withdrawn={false} onTurnOff={jest.fn()} onTurnedOn={onTurnedOn} />);
    await fireEvent(toggle(), 'valueChange', true);

    await waitFor(() => expect(screen.getByText(/Couldn’t turn that on/)).toBeTruthy());
    expect(toggle().props.value).toBe(false);
    expect(onTurnedOn).not.toHaveBeenCalled();
  });

  it('turning off hands the withdrawal to the screen and records nothing itself', async () => {
    mockPref = granted(UID);
    const onTurnOff = jest.fn();
    await render(<CollectionConsentRow uid={UID} withdrawn={false} onTurnOff={onTurnOff} onTurnedOn={jest.fn()} />);
    await waitFor(() => expect(toggle().props.value).toBe(true));
    await fireEvent(toggle(), 'valueChange', false);
    expect(onTurnOff).toHaveBeenCalledTimes(1);
    expect(mockGrant).not.toHaveBeenCalled();
  });

  it('is held while the screen is changing a withdrawal, and off one cannot be turned on until withdrawals load', async () => {
    const view = await render(
      <CollectionConsentRow uid={UID} withdrawn={false} busy onTurnOff={jest.fn()} onTurnedOn={jest.fn()} />,
    );
    expect(toggle().props.disabled).toBe(true);
    await view.rerender(<CollectionConsentRow uid={UID} withdrawn={null} onTurnOff={jest.fn()} onTurnedOn={jest.fn()} />);
    expect(toggle().props.disabled).toBe(true);
    expect(screen.getByText(/once your account controls load/)).toBeTruthy();
  });

  it('stops listening once it is gone', async () => {
    const view = await render(<CollectionConsentRow uid={UID} withdrawn={false} onTurnOff={jest.fn()} onTurnedOn={jest.fn()} />);
    expect(mockLanded).toHaveLength(1);
    await view.unmount();
    expect(mockLanded).toHaveLength(0);
  });
});
