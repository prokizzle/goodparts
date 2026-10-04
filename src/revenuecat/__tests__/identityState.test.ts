import { hasCurrentRevenueCatSession, hasReadyRevenueCatIdentity } from '../identityState';

describe('hasCurrentRevenueCatSession', () => {
  const requested = { uid: 'user-1', sessionEpoch: 4 };

  it('accepts the same journal session', () => {
    expect(hasCurrentRevenueCatSession(requested, { ...requested })).toBe(true);
  });

  it.each([
    ['the account changed', { ...requested, uid: 'user-2' }],
    ['the same account started a newer session', { ...requested, sessionEpoch: 5 }],
  ])('rejects when %s', (_reason, current) => {
    expect(hasCurrentRevenueCatSession(requested, current)).toBe(false);
  });
});

describe('hasReadyRevenueCatIdentity', () => {
  it('requires the identified and desired SDK user to match a signed-in journal user', () => {
    expect(hasReadyRevenueCatIdentity(
      { uid: 'user-1' },
      { desiredUid: 'user-1', identifiedUid: 'user-1', logoutComplete: false },
    )).toBe(true);
  });

  it.each([
    ['the requested SDK identity differs', { desiredUid: 'user-2', identifiedUid: 'user-1', logoutComplete: false }],
    ['the SDK has not finished identifying', { desiredUid: 'user-1', identifiedUid: null, logoutComplete: false }],
  ])('rejects a signed-in user when %s', (_reason, identity) => {
    expect(hasReadyRevenueCatIdentity({ uid: 'user-1' }, identity)).toBe(false);
  });

  it('requires a completed SDK logout for an anonymous journal session', () => {
    expect(hasReadyRevenueCatIdentity(
      { uid: null },
      { desiredUid: null, identifiedUid: null, logoutComplete: true },
    )).toBe(true);
  });

  it('rejects an anonymous session until the SDK logout completes', () => {
    expect(hasReadyRevenueCatIdentity(
      { uid: null },
      { desiredUid: null, identifiedUid: null, logoutComplete: false },
    )).toBe(false);
  });
});
