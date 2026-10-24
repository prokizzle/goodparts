/**
 * GOO-918: the store refuses to send journal text, names or relationships without the collection
 * grant, whatever screen or drain called it. A refusal throws CollectionGrantRequiredError before
 * any network call, so the caller keeps the text and the inline note offers the switch.
 */
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../supabase/config', () => ({
  ensureSupabaseAuth: jest.fn(),
  abandonSupabaseBootstrap: jest.fn(),
  startFreshSession: jest.fn(),
  supabase: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
}));
jest.mock('../../supabase/auth', () => ({ redeemPendingMergeClaim: jest.fn() }));
jest.mock('../../supabase/ensureBoundOnLaunch', () => ({ ensureBoundOnLaunch: jest.fn(async () => 'no-session') }));
jest.mock('../../services/mergeClaimRetry', () => ({
  createMergeClaimRetry: () => ({ run: jest.fn(), scheduleAfter: jest.fn(), cancel: jest.fn() }),
}));
jest.mock('../../supabase/journal', () => ({
  submitEntry: jest.fn(),
  renamePart: jest.fn(),
  mergeParts: jest.fn(),
  renamePerson: jest.fn(),
  updatePersonRelationship: jest.fn(),
  seedPrompts: jest.fn(),
  suggestPartNames: jest.fn(),
}));
jest.mock('../../services/onboardingProfile', () => ({ getOnboardingProfile: jest.fn(), saveOnboardingProfile: jest.fn(), updateOnboardingProfile: jest.fn() }));
const mockStatus = jest.fn();
jest.mock('../../services/collectionGrant', () => {
  const actual = jest.requireActual('../../services/collectionGrant');
  return {
    ...actual,
    collectionGrantStatus: (...a: unknown[]) => mockStatus(...a),
    requireCollectionGrant: async (uid: string | null, options?: { mergedFrom?: string }) => {
      const status = await mockStatus(uid, options ?? {});
      if (status !== 'granted') throw new actual.CollectionGrantRequiredError(status);
    },
  };
});
const mockDeferSeed = jest.fn();
jest.mock('../seedGrantGate', () => ({ deferSeedUntilGranted: (...a: unknown[]) => mockDeferSeed(...a) }));

import { useJournalStore } from '../journalStore';
import { CollectionGrantRequiredError } from '../../services/collectionGrant';

const journal = jest.requireMock('../../supabase/journal');
const profile = jest.requireMock('../../services/onboardingProfile');
const state = () => useJournalStore.getState();
const loadAll = jest.fn().mockResolvedValue(undefined);
/** The device's profile as updateOnboardingProfile sees it when its update runs. */
let storedProfile: Record<string, unknown>;

beforeEach(() => {
  jest.clearAllMocks();
  state().reset();
  useJournalStore.setState({ uid: 'u1', loadAll, entries: [] });
  mockStatus.mockResolvedValue('granted');
  journal.submitEntry.mockResolvedValue('e1');
  journal.renamePart.mockResolvedValue({ collision: false });
  journal.renamePerson.mockResolvedValue({ collision: false });
  journal.mergeParts.mockResolvedValue(undefined);
  journal.updatePersonRelationship.mockResolvedValue(undefined);
  journal.seedPrompts.mockResolvedValue(undefined);
  journal.suggestPartNames.mockResolvedValue({ suggestions: [], source: 'llm' });
  profile.getOnboardingProfile.mockResolvedValue({ firstPart: 'Inner Critic', focus: 'stress', capturedForUid: 'u1', seededAt: null });
  profile.saveOnboardingProfile.mockResolvedValue(undefined);
  storedProfile = { firstPart: 'Inner Critic', focus: 'stress', capturedForUid: 'u1', seededAt: null };
  profile.updateOnboardingProfile.mockImplementation(async (update: (latest: unknown) => Record<string, unknown> | null) => {
    storedProfile = update(storedProfile) ?? storedProfile;
  });
});

describe('addEntry', () => {
  it.each(['missing', 'unknown'] as const)('refuses with no network call when the grant is %s', async (status) => {
    mockStatus.mockResolvedValue(status);
    const refusal = state().addEntry('I wrote this today', undefined, null);
    await expect(refusal).rejects.toBeInstanceOf(CollectionGrantRequiredError);
    await expect(refusal).rejects.toMatchObject({ status: status });
    expect(journal.submitEntry).not.toHaveBeenCalled();
  });

  it('sends under a grant, checked for the account the entry belongs to', async () => {
    await state().addEntry('I wrote this today', undefined, null, { expectedUid: 'u1' });
    expect(mockStatus).toHaveBeenCalledWith('u1', { mergedFrom: undefined });
    expect(journal.submitEntry).toHaveBeenCalledTimes(1);
  });

  it('accepts the merged-from grant of a drain-admitted take', async () => {
    mockStatus.mockImplementation(async (_uid: string, options: { mergedFrom?: string }) =>
      options.mergedFrom === 'anon' ? 'granted' : 'missing');
    await state().addEntry('I said this today', 12, null, { expectedUid: 'u1', consentMergedFrom: 'anon' });
    expect(journal.submitEntry).toHaveBeenCalledTimes(1);
  });
});

describe('names and relationships', () => {
  const sends = [
    ['renamePart', () => state().renamePart('p1', 'The Worrier'), () => journal.renamePart],
    ['mergeParts with a name', () => state().mergeParts('p1', 'p2', 'The Worrier'), () => journal.mergeParts],
    ['renamePerson', () => state().renamePerson('m1', 'Sam'), () => journal.renamePerson],
    ['updatePersonRelationship', () => state().updatePersonRelationship('m1', 'Climbing partner'), () => journal.updatePersonRelationship],
    // The edge function builds its prompt from quotes of the person's own entries and sends it to
    // the LLM, so the fetch is a send of journal text like any other.
    ['suggestPartNames', () => state().suggestPartNames('p1', 3), () => journal.suggestPartNames],
  ] as const;

  it.each(sends)('%s refuses with no network call without a grant', async (_name, send, rpc) => {
    mockStatus.mockResolvedValue('missing');
    await expect(send()).rejects.toBeInstanceOf(CollectionGrantRequiredError);
    expect(rpc()).not.toHaveBeenCalled();
  });

  it.each(sends)('%s refuses while the grant cannot be checked', async (_name, send, rpc) => {
    mockStatus.mockResolvedValue('unknown');
    await expect(send()).rejects.toMatchObject({ status: 'unknown' });
    expect(rpc()).not.toHaveBeenCalled();
  });

  it.each(sends)('%s sends under a grant', async (_name, send, rpc) => {
    await send();
    expect(rpc()).toHaveBeenCalledTimes(1);
  });

  it('merges without a name with no grant check: no text is sent', async () => {
    mockStatus.mockResolvedValue('missing');
    await state().mergeParts('p1', 'p2', null);
    expect(journal.mergeParts).toHaveBeenCalledTimes(1);
    expect(mockStatus).not.toHaveBeenCalled();
  });
});

describe('maybeSeedOnboardingPrompts', () => {
  it('defers the seed until a grant lands, stamping nothing', async () => {
    mockStatus.mockResolvedValue('missing');
    await state().maybeSeedOnboardingPrompts();
    expect(journal.seedPrompts).not.toHaveBeenCalled();
    expect(profile.updateOnboardingProfile).not.toHaveBeenCalled();
    expect(mockDeferSeed).toHaveBeenCalledTimes(1);
  });

  it('defers while the grant cannot be checked', async () => {
    mockStatus.mockResolvedValue('unknown');
    await state().maybeSeedOnboardingPrompts();
    expect(journal.seedPrompts).not.toHaveBeenCalled();
    expect(mockDeferSeed).toHaveBeenCalledTimes(1);
  });

  it('defers, stamping and reporting nothing, when the server refuses for want of a recorded grant (GOO-1020)', async () => {
    const Sentry = jest.requireMock('@sentry/react-native');
    journal.seedPrompts.mockRejectedValue(new Error('collection_grant_missing [code=P0001]'));
    await state().maybeSeedOnboardingPrompts();
    expect(journal.seedPrompts).toHaveBeenCalledTimes(1);
    expect(storedProfile).toEqual(expect.objectContaining({ seededAt: null }));
    expect(mockDeferSeed).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('seeds once a grant exists, and the deferred retry seeds the same way', async () => {
    mockStatus.mockResolvedValue('missing');
    await state().maybeSeedOnboardingPrompts();
    const retry = mockDeferSeed.mock.calls[0][0] as () => Promise<void>;
    mockStatus.mockResolvedValue('granted');
    await retry();
    expect(journal.seedPrompts).toHaveBeenCalledWith('Inner Critic', 'stress', 'u1');
    expect(storedProfile).toEqual(expect.objectContaining({ seededAt: expect.any(Number) }));
  });

  // Copilot on #1048: the stamp used to save the snapshot read before the grant and RPC awaits.
  it('stamps only seededAt, on the profile as it stands after the RPC', async () => {
    storedProfile = { ...storedProfile, firstQuestionId: 'general:3' };
    journal.seedPrompts.mockImplementation(async () => {
      // The first-question choice is cleared while the RPC is in flight.
      const { firstQuestionId: _cleared, ...rest } = storedProfile;
      storedProfile = rest;
    });
    await state().maybeSeedOnboardingPrompts();
    expect(storedProfile).toEqual({ firstPart: 'Inner Critic', focus: 'stress', capturedForUid: 'u1', seededAt: expect.any(Number) });
  });

  it('claims an ownerless profile for the account, then seeds and stamps it', async () => {
    profile.getOnboardingProfile.mockResolvedValue({ firstPart: 'Inner Critic', focus: 'stress', capturedForUid: null, seededAt: null });
    storedProfile = { ...storedProfile, capturedForUid: null };
    await state().maybeSeedOnboardingPrompts();
    expect(journal.seedPrompts).toHaveBeenCalledWith('Inner Critic', 'stress', 'u1');
    expect(storedProfile).toEqual(expect.objectContaining({ capturedForUid: 'u1', seededAt: expect.any(Number) }));
  });

  it('neither seeds nor stamps a profile another account claimed meanwhile', async () => {
    profile.getOnboardingProfile.mockResolvedValue({ firstPart: 'Inner Critic', focus: 'stress', capturedForUid: null, seededAt: null });
    storedProfile = { ...storedProfile, capturedForUid: 'u2' };
    await state().maybeSeedOnboardingPrompts();
    expect(journal.seedPrompts).not.toHaveBeenCalled();
    expect(storedProfile).toEqual(expect.objectContaining({ capturedForUid: 'u2', seededAt: null }));
  });

  it('does not ask for the grant when there is nothing to seed', async () => {
    profile.getOnboardingProfile.mockResolvedValue({ firstPart: 'Inner Critic', focus: 'stress', capturedForUid: 'u1', seededAt: 5 });
    await state().maybeSeedOnboardingPrompts();
    expect(mockStatus).not.toHaveBeenCalled();
    expect(mockDeferSeed).not.toHaveBeenCalled();
  });
});
