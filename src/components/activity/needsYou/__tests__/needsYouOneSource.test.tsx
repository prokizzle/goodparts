/**
 * One source of truth (GOO-941): the inbox and the Home banner read the same prompt row from the
 * REAL journal store. Acting on either retires it through one resolve_prompt call and both
 * surfaces drop it, with no extra invalidation. Only the backend and native edges are faked
 * (the same set journalStoreDetailLoaders.test.ts uses).
 */
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('firebase/firestore', () => ({}));
jest.mock('../../../../firebase/config', () => ({ db: {}, ensureAuthenticated: jest.fn(), abandonFirebaseAuth: jest.fn() }));
jest.mock('../../../../supabase/config', () => ({
  USE_SUPABASE: true,
  ensureSupabaseAuth: jest.fn(),
  abandonSupabaseBootstrap: jest.fn(),
  supabase: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
}));
jest.mock('../../../../supabase/auth', () => ({ redeemPendingMergeClaim: jest.fn() }));
jest.mock('../../../../supabase/ensureBoundOnLaunch', () => ({ ensureBoundOnLaunch: jest.fn(async () => 'no-session') }));
jest.mock('../../../../supabase/journal', () => ({ resolvePrompt: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  saveOnboardingProfile: jest.fn(),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../../../../hooks/useNetworkStatus', () => ({ useNetworkStatus: () => true }));
jest.mock('../../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../consent/CollectionConsentNote', () => ({ CollectionConsentNoteAuto: () => null }));
jest.mock('../../../../theme/ThemeContext', () =>
  require('../../../journal/__tests__/journalTabMocks').journalTabModuleMocks.themeContext(),
);

import * as sb from '../../../../supabase/journal';
import { useJournalStore } from '../../../../store/journalStore';
import { MergeCandidateBanner } from '../../../journal/MergeCandidateBanner';
import { NeedsYouSection } from '../NeedsYouSection';

const KEEP = 'Keep separate: Fixer and The Protector. You won’t be asked again.';
const prompt = {
  id: 'pm',
  type: 'disambiguate',
  text: '',
  targetKind: 'part',
  targetId: 'a',
  targetId2: 'b',
  payload: { reason: 'Both guard against rejection.' },
  priority: 4,
  createdAt: '2026-10-01T12:00:00Z',
};

function seed() {
  useJournalStore.setState({
    uid: 'u1',
    sessionEpoch: 0,
    serverPrompts: [prompt],
    parts: [
      { id: 'a', name: 'Fixer', canonicalName: 'fixer', roleCategory: 'manager' },
      { id: 'b', name: 'The Protector', canonicalName: 'the protector', roleCategory: 'protector' },
    ],
    mentions: [],
    entries: [],
  });
}

const both = () => (
  <>
    <MergeCandidateBanner />
    <NeedsYouSection />
  </>
);

beforeEach(() => {
  jest.clearAllMocks();
  seed();
});

it.each([
  ['the inbox', 1],
  ['the banner', 0],
])('keeping a pair separate in %s clears it from both surfaces', async (_where, index) => {
  await render(both());
  expect(screen.getAllByLabelText(KEEP)).toHaveLength(2);
  expect(screen.getByText('Needs you')).toBeTruthy();

  await act(async () => {
    await fireEvent.press(screen.getAllByLabelText(KEEP)[index]);
  });

  expect(sb.resolvePrompt).toHaveBeenCalledTimes(1);
  expect(sb.resolvePrompt).toHaveBeenCalledWith('pm', 'dismissed', 'u1');
  expect(screen.queryAllByLabelText(KEEP)).toHaveLength(0);
  expect(screen.queryByText('Needs you')).toBeNull();
  expect(useJournalStore.getState().serverPrompts).toEqual([]);
});
