import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { VisitButton } from '../VisitButton';
import { VISIT_COPY } from '../visitCopy';
import { DepthConsentRow } from '../../part/DepthConsentRow';
import { getPartDepthConsent, setPartDepthConsent } from '../../../supabase/journal';
import { DEPTH_CONSENT_COPY, type DepthConsentStatus } from '../../../data/depthConsent';
import * as depthConsentChanged from '../../../data/depthConsentChanged';
import { Colors } from '../../../design-tokens/colors';
import { FontFamilies, makeTypography } from '../../../design-tokens/typography';

// GOO-609: the Visit's entry on part detail. It is offered only when the Visit has a prompt to
// ask: an exile's one prompt is exile-forward, so an exile part shows no Visit until its
// go-deeper consent is settled and 'granted' (the owner's call).

const mockPush = jest.fn();
let mockUseSupabase = true;
let mockAccount = { uid: 'u1' as string | null, accountDataGeneration: 0 };
let mockTextScale = 1;

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
}));
jest.mock('../../../supabase/journal', () => ({ getPartDepthConsent: jest.fn(), setPartDepthConsent: jest.fn() }));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: unknown) => unknown) => selector(mockAccount),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette, mockTextScale) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const getConsent = getPartDepthConsent as jest.Mock;
const setConsent = setPartDepthConsent as jest.Mock;
const ENTRY = 'Visit The Planner';

const button = (roleCategory: string | null) => (
  <VisitButton partId="part-1" partName="The Planner" roleCategory={roleCategory} />
);

beforeEach(() => {
  jest.clearAllMocks();
  mockUseSupabase = true;
  mockAccount = { uid: 'u1', accountDataGeneration: 0 };
  mockTextScale = 1;
  getConsent.mockResolvedValue('not_yet');
  // journalEdits' own write tells the screen once the server takes it (journalEdits.test.ts).
  setConsent.mockImplementation(async (partId: string, status: DepthConsentStatus) =>
    depthConsentChanged.notifyDepthConsentChanged({ partId, status }),
  );
});

afterEach(() => jest.restoreAllMocks());

it('opens the Visit for the part, named as Reflect names its subject', async () => {
  await render(button('manager'));

  const entry = screen.getByRole('button', { name: ENTRY });
  expect(entry.props.accessibilityHint).toBe(VISIT_COPY.entryHint);
  expect(screen.getByText(VISIT_COPY.entryAction)).toBeTruthy();
  await fireEvent.press(entry);

  expect(mockPush).toHaveBeenCalledWith({ pathname: '/visit/[partId]', params: { partId: 'part-1' } });
});

// Reflect's label beside it follows the in-app text size, so this one does too.
it('sizes its label with the in-app text size', async () => {
  mockTextScale = 1.5;
  await render(button('manager'));

  const label = StyleSheet.flatten(screen.getByText(VISIT_COPY.entryAction).props.style);
  expect(label.fontSize).toBe(makeTypography(Colors, 1.5).subheadline.fontSize);
  expect(label.fontFamily).toBe(FontFamilies.sansBold);
});

// Only an exile's prompt is behind the gate, so no other part waits on a consent read.
it.each(['manager', 'protector', 'firefighter', 'unknown', null])(
  'shows at once for a %s part and reads no consent',
  async (role) => {
    await render(button(role));
    expect(screen.getByRole('button', { name: ENTRY })).toBeTruthy();
    expect(getConsent).not.toHaveBeenCalled();
  },
);

it('shows nothing for an exile while its consent is still being read', async () => {
  let answer!: (status: string) => void;
  getConsent.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  await render(button('exile'));

  expect(getConsent).toHaveBeenCalledWith('part-1');
  expect(screen.queryByRole('button', { name: ENTRY })).toBeNull();

  await act(async () => answer('granted'));
  expect(screen.getByRole('button', { name: ENTRY })).toBeTruthy();
});

it('shows for an exile whose go-deeper consent is granted', async () => {
  getConsent.mockResolvedValue('granted');
  await render(button('exile'));
  expect(await screen.findByRole('button', { name: ENTRY })).toBeTruthy();
});

it.each([
  ['not yet given', () => getConsent.mockResolvedValue('not_yet')],
  ['revoked', () => getConsent.mockResolvedValue('revoked')],
  ['unreadable', () => getConsent.mockRejectedValue(new Error('offline'))],
])('shows nothing for an exile whose consent is %s', async (_label, arrange) => {
  arrange();
  await render(button('exile'));
  await act(async () => {});

  expect(getConsent).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: ENTRY })).toBeNull();
});

// Rows can move into the account under the same uid (GOO-523), consent included.
it('reads the consent again when the account data changes', async () => {
  getConsent.mockResolvedValueOnce('not_yet').mockResolvedValueOnce('granted');
  const view = await render(button('exile'));
  await act(async () => {});
  expect(screen.queryByRole('button', { name: ENTRY })).toBeNull();

  mockAccount = { uid: 'u1', accountDataGeneration: 1 };
  await view.rerender(button('exile'));

  expect(await screen.findByRole('button', { name: ENTRY })).toBeTruthy();
  expect(getConsent).toHaveBeenCalledTimes(2);
});

// The Firebase fallback has no Visit RPCs.
it.each(['exile', 'manager'])('renders nothing and reads nothing without Supabase, for a %s part', async (role) => {
  mockUseSupabase = false;
  await render(button(role));

  expect(screen.queryByRole('button', { name: ENTRY })).toBeNull();
  expect(getConsent).not.toHaveBeenCalled();
});

// The go-deeper row sits on the same screen and writes after both read the consent (GOO-745).
describe('beside the go-deeper row', () => {
  const withRow = (partId = 'part-1') => (
    <>
      <DepthConsentRow partId={partId} />
      {button('exile')}
    </>
  );
  const press = (label: string) =>
    act(async () => {
      await fireEvent.press(screen.getByText(label));
    });

  it('hides the Visit once going deeper is stopped', async () => {
    getConsent.mockResolvedValue('granted');
    await render(withRow());
    await screen.findByRole('button', { name: ENTRY });

    await press(DEPTH_CONSENT_COPY.revokeAction);

    expect(setConsent).toHaveBeenCalledWith('part-1', 'revoked', 'u1');
    expect(screen.queryByRole('button', { name: ENTRY })).toBeNull();
    expect(getConsent).toHaveBeenCalledTimes(2);
  });

  it('offers the Visit once going deeper is allowed', async () => {
    await render(withRow());
    await screen.findByText(DEPTH_CONSENT_COPY.grantAction);
    expect(screen.queryByRole('button', { name: ENTRY })).toBeNull();

    await press(DEPTH_CONSENT_COPY.grantAction);

    expect(screen.getByRole('button', { name: ENTRY })).toBeTruthy();
    expect(getConsent).toHaveBeenCalledTimes(2);
  });

  it('ignores a change to another part', async () => {
    await render(withRow('part-2'));
    await screen.findByText(DEPTH_CONSENT_COPY.grantAction);

    await press(DEPTH_CONSENT_COPY.grantAction);

    expect(setConsent).toHaveBeenCalledWith('part-2', 'granted', 'u1');
    expect(screen.queryByRole('button', { name: ENTRY })).toBeNull();
  });

  // Rows moving in under the same uid bring the server's answer, which is newer than the change.
  it('reads the consent again, and drops the change, when the account data changes', async () => {
    const view = await render(button('exile'));
    await act(async () => depthConsentChanged.notifyDepthConsentChanged({ partId: 'part-1', status: 'granted' }));
    expect(screen.getByRole('button', { name: ENTRY })).toBeTruthy();

    mockAccount = { uid: 'u1', accountDataGeneration: 1 };
    await view.rerender(button('exile'));
    await act(async () => {});

    expect(getConsent).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: ENTRY })).toBeNull();
  });

  it('keeps a change with its part when the button moves to another', async () => {
    const view = await render(button('exile'));
    await act(async () => depthConsentChanged.notifyDepthConsentChanged({ partId: 'part-1', status: 'granted' }));
    expect(screen.getByRole('button', { name: ENTRY })).toBeTruthy();

    await view.rerender(<VisitButton partId="part-2" partName="The Planner" roleCategory="exile" />);
    await act(async () => {});

    expect(getConsent).toHaveBeenLastCalledWith('part-2');
    expect(screen.queryByRole('button', { name: ENTRY })).toBeNull();
  });

  it('stops listening when it unmounts', async () => {
    const unsubscribe = jest.fn();
    const subscribe = jest.spyOn(depthConsentChanged, 'subscribeDepthConsentChanged').mockReturnValue(unsubscribe);
    const view = await render(button('exile'));
    expect(subscribe).toHaveBeenCalledTimes(1);

    await view.unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
