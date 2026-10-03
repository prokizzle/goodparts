import { captureSession, expectedUidForSession, type SessionIdentity } from '../sessionScope';

/** A stand-in for the store's session identity. `transition` models what the store does. */
function session(initial: string | null) {
  let identity: SessionIdentity = { uid: initial, epoch: 0 };
  return {
    read: () => identity,
    transition: (uid: string | null) => {
      identity = { uid, epoch: identity.epoch + 1 };
    },
  };
}

describe('captureSession', () => {
  it('writes when the session has not changed', () => {
    const s = session('user-a');
    const scope = captureSession(s.read);
    const applied: string[] = [];

    expect(scope.write(() => applied.push('wrote'))).toBe(true);
    expect(applied).toEqual(['wrote']);
    expect(scope.isCurrent()).toBe(true);
    expect(scope.uid).toBe('user-a');
  });

  it('drops the write when another account signed in while the fetch was in flight', () => {
    const s = session('user-a');
    const scope = captureSession(s.read);
    const applied: string[] = [];

    s.transition('user-b');

    expect(scope.write(() => applied.push('wrote'))).toBe(false);
    // Nothing touched the store: a partial write is how one account's rows reach another's.
    expect(applied).toEqual([]);
    expect(scope.isCurrent()).toBe(false);
  });

  it('drops the write when the user signed out while the fetch was in flight', () => {
    const s = session('user-a');
    const scope = captureSession(s.read);

    s.transition(null);

    expect(scope.write(() => {})).toBe(false);
  });

  it('drops the write after A -> B -> A, even though the uid matches again', () => {
    // The Supabase loaders call requireSupabaseSession() inside their awaits, so a request captured
    // under A can go out under B and resolve once the user is back on A. Comparing uids alone
    // would accept B's rows into A's journal.
    const s = session('user-a');
    const scope = captureSession(s.read);

    s.transition('user-b');
    s.transition('user-a');

    expect(s.read().uid).toBe('user-a');
    expect(scope.isCurrent()).toBe(false);
    expect(scope.write(() => {})).toBe(false);
  });

  it('drops a write captured while signed out once a session begins', () => {
    const s = session(null);
    const scope = captureSession(s.read);
    expect(scope.uid).toBeNull();

    s.transition('user-a');

    expect(scope.write(() => {})).toBe(false);
  });

  it('re-reads the identity on every check rather than snapshotting it once', () => {
    let identity: SessionIdentity = { uid: 'user-a', epoch: 3 };
    const scope = captureSession(() => identity);

    expect(scope.isCurrent()).toBe(true);
    identity = { uid: 'user-a', epoch: 4 };
    expect(scope.isCurrent()).toBe(false);
    identity = { uid: 'user-a', epoch: 3 };
    expect(scope.isCurrent()).toBe(true);
  });
});

describe('expectedUidForSession', () => {
  it.each([
    ['uses the captured uid when a caller did not pin one', 'user-a', undefined, 'user-a'],
    ['keeps a matching caller pin', 'user-a', 'user-a', 'user-a'],
    ['keeps the unowned session when neither has a uid', null, undefined, null],
  ])('%s', (_name, sessionUid, expectedUid, result) => {
    expect(expectedUidForSession(sessionUid, expectedUid)).toBe(result);
  });

  it('refuses a write pinned to another account before it can reach the RPC', () => {
    expect(() => expectedUidForSession('user-a', 'user-b')).toThrow('session_mismatch');
  });

  it('distinguishes an explicit null pin from an omitted one', () => {
    expect(() => expectedUidForSession('user-a', null)).toThrow('session_mismatch');
  });
});
