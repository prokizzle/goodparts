import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { DepthConsentRow } from '../DepthConsentRow';
import { DEPTH_CONSENT_COPY, DEPTH_CONSENT_SHEET_COPY } from '../../../data/depthConsent';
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
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// The sheet-copy flag behind the row's `sheetReviewed` default, switchable per test so both of its
// states stay pinned (GOO-978). Each test starts from the shipped value. defineProperty, not a
// getter in a spread literal, which the spread helper reads once at mock time.
const SHIPPED_SHEET_REVIEWED: boolean =
  jest.requireActual('../../../data/depthConsent').DEPTH_CONSENT_SHEET_COPY_REVIEWED;
let mockSheetReviewed = SHIPPED_SHEET_REVIEWED;
jest.mock('../../../data/depthConsent', () => {
  const actual = { ...jest.requireActual('../../../data/depthConsent') };
  return Object.defineProperty(actual, 'DEPTH_CONSENT_SHEET_COPY_REVIEWED', { get: () => mockSheetReviewed });
});
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    surfaceCard: '#fff', hairline: '#eee', primary: '#3f5038',
    textPrimary: '#222', textSecondary: '#555', textMuted: '#999', errorText: '#a33',
    scrim: '#0008', surfaceOverlay: '#fff', textOnPrimary: '#fff',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});

const getConsent = getPartDepthConsent as jest.Mock;
const setConsent = setPartDepthConsent as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockSheetReviewed = SHIPPED_SHEET_REVIEWED;
  mockUid = 'u1';
  getConsent.mockResolvedValue('not_yet');
  setConsent.mockResolvedValue(undefined);
});

// GOO-745 / GOO-978. A checkbox row at the bottom of part detail. It shows once
// DEPTH_CONSENT_COPY_REVIEWED is set (GOO-711); `reviewed` overrides the flag so both states stay
// tested. Every grant passes through the explanation sheet; a revoke is one tap.

const checkbox = () => screen.getByRole('checkbox', { name: DEPTH_CONSENT_COPY.title });
const sheetOpen = () => screen.queryByText(DEPTH_CONSENT_SHEET_COPY.declineAction) !== null;
const tap = (element: Parameters<typeof fireEvent.press>[0]) =>
  act(async () => {
    await fireEvent.press(element);
  });
const loaded = (subtitle: string = DEPTH_CONSENT_COPY.notGrantedSubtitle) => screen.findByText(subtitle);
const grant = async () => {
  await tap(checkbox());
  await tap(screen.getByRole('button', { name: DEPTH_CONSENT_COPY.grantAction }));
};

// GOO-978: the sheet's own strings ('Not now', the (i) label) and every grant go through
// DEPTH_CONSENT_SHEET_COPY_REVIEWED. With it off the row offers no grant and no (i), only the
// revoke for a part already granted. These render with the flag's default, not the prop.
describe('while the sheet-copy flag is off', () => {
  beforeEach(() => {
    mockSheetReviewed = false;
  });

  it.each(['not_yet', 'revoked'])(
    'shows nothing for a %s part, so no grant is possible and no unreviewed string reaches the screen',
    async (status) => {
      getConsent.mockResolvedValue(status);
      await render(<DepthConsentRow partId="p1" reviewed />);
      await act(async () => {});
      expect(getConsent).toHaveBeenCalledWith('p1');
      expect(screen.queryByText(DEPTH_CONSENT_COPY.title)).toBeNull();
      expect(screen.queryByText(DEPTH_CONSENT_SHEET_COPY.declineAction)).toBeNull();
      expect(screen.queryByLabelText(DEPTH_CONSENT_SHEET_COPY.infoLabel)).toBeNull();
      expect(screen.queryByRole('button', { name: DEPTH_CONSENT_COPY.grantAction })).toBeNull();
    },
  );

  it('keeps a granted part revocable in one tap, with no (i) and no sheet', async () => {
    getConsent.mockResolvedValue('granted');
    await render(<DepthConsentRow partId="p1" reviewed />);
    await loaded(DEPTH_CONSENT_COPY.grantedSubtitle);
    expect(screen.queryByLabelText(DEPTH_CONSENT_SHEET_COPY.infoLabel)).toBeNull();
    expect(screen.queryByTestId('depth-consent-sheet')).toBeNull();

    await tap(checkbox());

    expect(setConsent).toHaveBeenCalledTimes(1);
    expect(setConsent).toHaveBeenCalledWith('p1', 'revoked', 'u1');
    expect(sheetOpen()).toBe(false);
    // Once revoked there is nothing left to offer, so the row goes.
    expect(screen.queryByText(DEPTH_CONSENT_COPY.title)).toBeNull();
  });
});

// GOO-978, signed off under the GOO-711 owner path on 2026-10-07: with the flag on, every grant
// opens the sheet and writes only on its confirm; 'Not now' writes nothing; a revoke is one tap.
describe('with the sheet-copy flag on, as shipped', () => {
  it('ships with the flag on', () => {
    expect(SHIPPED_SHEET_REVIEWED).toBe(true);
  });

  it('opens the sheet on check, and writes the grant only on confirm', async () => {
    mockSheetReviewed = true;
    await render(<DepthConsentRow partId="p1" reviewed />);
    await loaded();
    expect(screen.getByRole('button', { name: DEPTH_CONSENT_SHEET_COPY.infoLabel })).toBeTruthy();

    await tap(checkbox());

    expect(sheetOpen()).toBe(true);
    expect(setConsent).not.toHaveBeenCalled();

    await tap(screen.getByRole('button', { name: DEPTH_CONSENT_COPY.grantAction }));

    expect(setConsent).toHaveBeenCalledTimes(1);
    expect(setConsent).toHaveBeenCalledWith('p1', 'granted', 'u1');
    expect(checkbox().props.accessibilityState.checked).toBe(true);
  });

  it('writes nothing on Not now', async () => {
    mockSheetReviewed = true;
    await render(<DepthConsentRow partId="p1" reviewed />);
    await loaded();
    await tap(checkbox());

    await tap(screen.getByRole('button', { name: DEPTH_CONSENT_SHEET_COPY.declineAction }));

    expect(sheetOpen()).toBe(false);
    expect(setConsent).not.toHaveBeenCalled();
    expect(checkbox().props.accessibilityState.checked).toBe(false);
  });

  it('revokes at once, with no sheet', async () => {
    mockSheetReviewed = true;
    getConsent.mockResolvedValue('granted');
    await render(<DepthConsentRow partId="p1" reviewed />);
    await loaded(DEPTH_CONSENT_COPY.grantedSubtitle);

    await tap(checkbox());

    expect(sheetOpen()).toBe(false);
    expect(setConsent).toHaveBeenCalledWith('p1', 'revoked', 'u1');
    expect(screen.getByText(DEPTH_CONSENT_COPY.notGrantedSubtitle)).toBeTruthy();
  });
});

it('renders nothing and reads nothing while the copy is not reviewed', async () => {
  await render(<DepthConsentRow partId="p1" reviewed={false} />);
  expect(screen.queryByText(DEPTH_CONSENT_COPY.title)).toBeNull();
  expect(getConsent).not.toHaveBeenCalled();
});

it('shows by default for a granted part, with the app\'s stance note as a caption under the row', async () => {
  getConsent.mockResolvedValue('granted');
  await render(<DepthConsentRow partId="p1" />);
  expect(await loaded(DEPTH_CONSENT_COPY.grantedSubtitle)).toBeTruthy();
  expect(screen.getByText(DEPTH_CONSENT_COPY.stanceNote)).toBeTruthy();
});

it('keeps its place while the read is in flight: a disabled, busy, unchecked checkbox', async () => {
  getConsent.mockReturnValue(new Promise(() => {}));
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  expect(checkbox().props.accessibilityState).toEqual({ checked: false, disabled: true, busy: true });
  expect(screen.getByText(DEPTH_CONSENT_COPY.loadingSubtitle)).toBeTruthy();
  await tap(checkbox());
  expect(sheetOpen()).toBe(false);
});

it('is never pre-checked', async () => {
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();
  expect(getConsent).toHaveBeenCalledWith('p1');
  expect(checkbox().props.accessibilityState).toEqual({ checked: false, disabled: false, busy: false });
});

it('opens the explanation sheet on check, and grants only on confirm', async () => {
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();

  await tap(checkbox());

  expect(sheetOpen()).toBe(true);
  expect(screen.getByText(DEPTH_CONSENT_COPY.grantedSubtitle)).toBeTruthy();
  expect(screen.getAllByText(DEPTH_CONSENT_COPY.stanceNote)).toHaveLength(2);
  expect(setConsent).not.toHaveBeenCalled();
  expect(checkbox().props.accessibilityState.checked).toBe(false);

  await tap(screen.getByRole('button', { name: DEPTH_CONSENT_COPY.grantAction }));

  expect(setConsent).toHaveBeenCalledWith('p1', 'granted', 'u1');
  expect(sheetOpen()).toBe(false);
  expect(checkbox().props.accessibilityState).toEqual({ checked: true, disabled: false, busy: false });
  expect(screen.getByText(DEPTH_CONSENT_COPY.grantedSubtitle)).toBeTruthy();
});

it('writes nothing when the sheet is declined', async () => {
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();
  await tap(checkbox());

  await tap(screen.getByRole('button', { name: DEPTH_CONSENT_SHEET_COPY.declineAction }));

  expect(sheetOpen()).toBe(false);
  expect(setConsent).not.toHaveBeenCalled();
  expect(checkbox().props.accessibilityState.checked).toBe(false);
});

it('closes the sheet, writing nothing, on the system back gesture', async () => {
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();
  await tap(checkbox());

  await act(async () => {
    await fireEvent(screen.getByTestId('depth-consent-sheet'), 'requestClose');
  });

  expect(sheetOpen()).toBe(false);
  expect(setConsent).not.toHaveBeenCalled();
});

it('revokes at once in one tap, with no sheet', async () => {
  getConsent.mockResolvedValue('granted');
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded(DEPTH_CONSENT_COPY.grantedSubtitle);
  expect(checkbox().props.accessibilityState.checked).toBe(true);

  await tap(checkbox());

  expect(sheetOpen()).toBe(false);
  expect(setConsent).toHaveBeenCalledWith('p1', 'revoked', 'u1');
  expect(checkbox().props.accessibilityState.checked).toBe(false);
  expect(screen.getByText(DEPTH_CONSENT_COPY.notGrantedSubtitle)).toBeTruthy();
});

it('asks again on every grant, not only the first', async () => {
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();
  await grant();
  await tap(checkbox());
  expect(setConsent).toHaveBeenLastCalledWith('p1', 'revoked', 'u1');

  await tap(checkbox());

  expect(sheetOpen()).toBe(true);
  expect(setConsent).toHaveBeenCalledTimes(2);
});

it('shows the value being saved, busy, while the save is in flight', async () => {
  let finish!: () => void;
  setConsent.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();

  await grant();

  expect(checkbox().props.accessibilityState).toEqual({ checked: true, disabled: true, busy: true });
  expect(screen.getByText(DEPTH_CONSENT_COPY.savingSubtitle)).toBeTruthy();
  await act(async () => finish());
  expect(checkbox().props.accessibilityState).toEqual({ checked: true, disabled: false, busy: false });
});

it('opens the same sheet from the (i) affordance, and confirming there grants', async () => {
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();

  await tap(screen.getByRole('button', { name: DEPTH_CONSENT_SHEET_COPY.infoLabel }));
  expect(sheetOpen()).toBe(true);
  await tap(screen.getByRole('button', { name: DEPTH_CONSENT_COPY.grantAction }));

  expect(setConsent).toHaveBeenCalledWith('p1', 'granted', 'u1');
});

it('offers no grant from the (i) sheet once granted', async () => {
  getConsent.mockResolvedValue('granted');
  const view = await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded(DEPTH_CONSENT_COPY.grantedSubtitle);

  await tap(screen.getByRole('button', { name: DEPTH_CONSENT_SHEET_COPY.infoLabel }));

  expect(sheetOpen()).toBe(true);
  expect(screen.queryByRole('button', { name: DEPTH_CONSENT_COPY.grantAction })).toBeNull();
  await view.unmount();
});

it('closes an open sheet when the row moves to another part', async () => {
  const view = await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();
  await tap(checkbox());
  expect(sheetOpen()).toBe(true);

  await view.rerender(<DepthConsentRow partId="p2" reviewed sheetReviewed />);
  await loaded();

  expect(sheetOpen()).toBe(false);
});

it('says so when the save fails, and keeps the state it had', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  setConsent.mockRejectedValue(new Error('network'));
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();

  await grant();

  expect(alert).toHaveBeenCalledWith(DEPTH_CONSENT_COPY.failureTitle, DEPTH_CONSENT_COPY.failureMessage);
  expect(screen.getByText(DEPTH_CONSENT_COPY.notGrantedSubtitle)).toBeTruthy();
  expect(checkbox().props.accessibilityState.checked).toBe(false);
  alert.mockRestore();
});

it('offers nothing to change when the read fails', async () => {
  getConsent.mockRejectedValue(new Error('network'));
  await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  expect(await screen.findByText(DEPTH_CONSENT_COPY.unavailableSubtitle)).toBeTruthy();
  expect(checkbox().props.accessibilityState).toEqual({ checked: false, disabled: true, busy: false });
  await tap(checkbox());
  expect(sheetOpen()).toBe(false);
});

it('ignores a save that finishes after the row moved to another part', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let finish!: (fail?: boolean) => void;
  setConsent.mockImplementation(
    () => new Promise<void>((resolve, reject) => (finish = (fail) => (fail ? reject(new Error('x')) : resolve()))),
  );
  getConsent.mockImplementation(async (id: string) => (id === 'p1' ? 'not_yet' : 'granted'));
  const view = await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();
  await grant();

  await view.rerender(<DepthConsentRow partId="p2" reviewed sheetReviewed />);
  await loaded(DEPTH_CONSENT_COPY.grantedSubtitle);
  await act(async () => finish(true));

  // p2's own state stands, and p1's failure is not reported over p2.
  expect(screen.getByText(DEPTH_CONSENT_COPY.grantedSubtitle)).toBeTruthy();
  expect(alert).not.toHaveBeenCalled();
  alert.mockRestore();
});

it('ignores a successful save that lands after the account changed', async () => {
  let finish!: () => void;
  setConsent.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
  const view = await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();
  await grant();

  mockUid = 'u2';
  getConsent.mockResolvedValue('not_yet');
  await view.rerender(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();
  await act(async () => finish());

  expect(screen.getByText(DEPTH_CONSENT_COPY.notGrantedSubtitle)).toBeTruthy();
});

it('says nothing about a save that fails after the screen was left', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let fail!: () => void;
  setConsent.mockImplementation(() => new Promise<void>((_, reject) => (fail = () => reject(new Error('x')))));
  const view = await render(<DepthConsentRow partId="p1" reviewed sheetReviewed />);
  await loaded();
  await grant();

  await view.unmount();
  await act(async () => fail());

  expect(alert).not.toHaveBeenCalled();
  alert.mockRestore();
});
