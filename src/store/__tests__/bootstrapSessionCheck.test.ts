import { isStaleBootstrapAfterAuthRead } from '../bootstrapSessionCheck';

describe('isStaleBootstrapAfterAuthRead', () => {
  it('allows a bootstrap when the session epoch did not move', () => {
    expect(
      isStaleBootstrapAfterAuthRead({
        epochBeforeAuth: 2,
        uidBeforeAuth: 'user-a',
        epochAfterAuth: 2,
        storeUidAfterAuth: 'user-a',
        authReadUid: 'user-a',
      }),
    ).toBe(false);
  });

  it('allows the first anonymous sign-in ensureSupabaseAuth performs at launch', () => {
    expect(
      isStaleBootstrapAfterAuthRead({
        epochBeforeAuth: 0,
        uidBeforeAuth: null,
        epochAfterAuth: 1,
        storeUidAfterAuth: 'anon-1',
        authReadUid: 'anon-1',
      }),
    ).toBe(false);
  });

  it('restarts when sign-out lands during the auth read at launch', () => {
    // Persisted session A was read, then cleared before the read returned — comparing uids
    // alone sees null -> null and looks unchanged.
    expect(
      isStaleBootstrapAfterAuthRead({
        epochBeforeAuth: 0,
        uidBeforeAuth: null,
        epochAfterAuth: 1,
        storeUidAfterAuth: null,
        authReadUid: 'user-a',
      }),
    ).toBe(true);
  });

  it('restarts when another account signed in during the auth read', () => {
    expect(
      isStaleBootstrapAfterAuthRead({
        epochBeforeAuth: 1,
        uidBeforeAuth: 'user-a',
        epochAfterAuth: 2,
        storeUidAfterAuth: 'user-b',
        authReadUid: 'user-a',
      }),
    ).toBe(true);
  });

  it('restarts after A -> B -> A even when the auth read uid matches again', () => {
    expect(
      isStaleBootstrapAfterAuthRead({
        epochBeforeAuth: 3,
        uidBeforeAuth: 'user-a',
        epochAfterAuth: 5,
        storeUidAfterAuth: 'user-a',
        authReadUid: 'user-a',
      }),
    ).toBe(true);
  });

  it('restarts when the first sign-in transition adopted a different uid than the auth read', () => {
    expect(
      isStaleBootstrapAfterAuthRead({
        epochBeforeAuth: 0,
        uidBeforeAuth: null,
        epochAfterAuth: 1,
        storeUidAfterAuth: 'user-b',
        authReadUid: 'user-a',
      }),
    ).toBe(true);
  });
});
