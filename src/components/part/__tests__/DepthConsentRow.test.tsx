import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { DepthConsentRow } from '../DepthConsentRow';
import { DEPTH_CONSENT_COPY } from '../../../data/depthConsent';
import { getPartDepthConsent, setPartDepthConsent } from '../../../supabase/journal';

jest.mock('../../../supabase/journal', () => ({
  getPartDepthConsent: jest.fn(),
  setPartDepthConsent: jest.fn(),
}));
jest.mock('../../../supabase/config', () => ({ USE_SUPABASE: true }));
let mockUid: string | null = 'u1';
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: { uid: string | null }) => unknown) => selector({ uid: mockUid }),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    surfaceCard: '#fff', hairline: '#eee', primary: '#3f5038',
    textPrimary: '#222', textSecondary: '#555', textMuted: '#999', errorText: '#a33',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});

const getConsent = getPartDepthConsent as jest.Mock;
const setConsent = setPartDepthConsent as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockUid = 'u1';
  getConsent.mockResolvedValue('not_yet');
  setConsent.mockResolvedValue(undefined);
});

// GOO-745. The control shows once DEPTH_CONSENT_COPY_REVIEWED is set (GOO-711); `reviewed` overrides
// the flag so both states stay tested.

it('renders nothing and reads nothing while the copy is not reviewed', async () => {
  await render(<DepthConsentRow partId="p1" reviewed={false} />);
  expect(screen.queryByText(DEPTH_CONSENT_COPY.title)).toBeNull();
  expect(getConsent).not.toHaveBeenCalled();
});

it('shows by default, with the app\'s stance note under it', async () => {
  await render(<DepthConsentRow partId="p1" />);
  expect(await screen.findByText(DEPTH_CONSENT_COPY.notGrantedSubtitle)).toBeTruthy();
  expect(screen.getByText(DEPTH_CONSENT_COPY.stanceNote)).toBeTruthy();
});

it('shows the part\'s consent and grants it', async () => {
  await render(<DepthConsentRow partId="p1" reviewed />);
  expect(await screen.findByText(DEPTH_CONSENT_COPY.notGrantedSubtitle)).toBeTruthy();
  expect(getConsent).toHaveBeenCalledWith('p1');

  await act(async () => {
    await fireEvent.press(screen.getByText(DEPTH_CONSENT_COPY.grantAction));
  });

  expect(setConsent).toHaveBeenCalledWith('p1', 'granted', 'u1');
  expect(screen.getByText(DEPTH_CONSENT_COPY.grantedSubtitle)).toBeTruthy();
  expect(screen.getByText(DEPTH_CONSENT_COPY.revokeAction)).toBeTruthy();
});

it('can be revoked at any time', async () => {
  getConsent.mockResolvedValue('granted');
  await render(<DepthConsentRow partId="p1" reviewed />);
  await screen.findByText(DEPTH_CONSENT_COPY.revokeAction);

  await act(async () => {
    await fireEvent.press(screen.getByText(DEPTH_CONSENT_COPY.revokeAction));
  });

  expect(setConsent).toHaveBeenCalledWith('p1', 'revoked', 'u1');
  expect(screen.getByText(DEPTH_CONSENT_COPY.grantAction)).toBeTruthy();
});

it('says so when the save fails, and keeps the state it had', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  setConsent.mockRejectedValue(new Error('network'));
  await render(<DepthConsentRow partId="p1" reviewed />);
  await screen.findByText(DEPTH_CONSENT_COPY.grantAction);

  await act(async () => {
    await fireEvent.press(screen.getByText(DEPTH_CONSENT_COPY.grantAction));
  });

  expect(alert).toHaveBeenCalledWith(DEPTH_CONSENT_COPY.failureTitle, DEPTH_CONSENT_COPY.failureMessage);
  expect(screen.getByText(DEPTH_CONSENT_COPY.notGrantedSubtitle)).toBeTruthy();
  alert.mockRestore();
});

it('offers nothing to tap when the read fails', async () => {
  getConsent.mockRejectedValue(new Error('network'));
  await render(<DepthConsentRow partId="p1" reviewed />);
  expect(await screen.findByText(DEPTH_CONSENT_COPY.unavailableSubtitle)).toBeTruthy();
  expect(screen.queryByText(DEPTH_CONSENT_COPY.grantAction)).toBeNull();
});

it('ignores a save that finishes after the row moved to another part', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let finish!: (fail?: boolean) => void;
  setConsent.mockImplementation(
    () => new Promise<void>((resolve, reject) => (finish = (fail) => (fail ? reject(new Error('x')) : resolve()))),
  );
  getConsent.mockImplementation(async (id: string) => (id === 'p1' ? 'not_yet' : 'granted'));
  const view = await render(<DepthConsentRow partId="p1" reviewed />);
  await screen.findByText(DEPTH_CONSENT_COPY.grantAction);
  await act(async () => {
    await fireEvent.press(screen.getByText(DEPTH_CONSENT_COPY.grantAction));
  });

  await view.rerender(<DepthConsentRow partId="p2" reviewed />);
  await screen.findByText(DEPTH_CONSENT_COPY.revokeAction);
  await act(async () => finish(true));

  // p2's own state stands, and p1's failure is not reported over p2.
  expect(screen.getByText(DEPTH_CONSENT_COPY.grantedSubtitle)).toBeTruthy();
  expect(alert).not.toHaveBeenCalled();
  alert.mockRestore();
});

it('ignores a successful save that lands after the account changed', async () => {
  let finish!: () => void;
  setConsent.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
  const view = await render(<DepthConsentRow partId="p1" reviewed />);
  await screen.findByText(DEPTH_CONSENT_COPY.grantAction);
  await act(async () => {
    await fireEvent.press(screen.getByText(DEPTH_CONSENT_COPY.grantAction));
  });

  mockUid = 'u2';
  getConsent.mockResolvedValue('not_yet');
  await view.rerender(<DepthConsentRow partId="p1" reviewed />);
  await screen.findByText(DEPTH_CONSENT_COPY.grantAction);
  await act(async () => finish());

  expect(screen.getByText(DEPTH_CONSENT_COPY.notGrantedSubtitle)).toBeTruthy();
});

it('says nothing about a save that fails after the screen was left', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let fail!: () => void;
  setConsent.mockImplementation(() => new Promise<void>((_, reject) => (fail = () => reject(new Error('x')))));
  const view = await render(<DepthConsentRow partId="p1" reviewed />);
  await screen.findByText(DEPTH_CONSENT_COPY.grantAction);
  await act(async () => {
    await fireEvent.press(screen.getByText(DEPTH_CONSENT_COPY.grantAction));
  });

  await view.unmount();
  await act(async () => fail());

  expect(alert).not.toHaveBeenCalled();
  alert.mockRestore();
});
