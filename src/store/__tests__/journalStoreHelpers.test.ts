import {
  loadForCurrentSession,
  loadForCurrentSessionWithMonitoring,
  locallyReadInsightIds,
  rethrowUnlessStale,
  sessionUnreadableFrom,
  withStoreTimeout,
} from '../journalStoreHelpers';
import * as Sentry from '@sentry/react-native';
import { SessionUnreadableError } from '../../services/sessionUnreadableEscape';
import type { SessionScope } from '../sessionScope';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

function scope(isCurrent: boolean): SessionScope {
  return {
    uid: 'u1',
    isCurrent: () => isCurrent,
    write: (apply) => {
      if (!isCurrent) return false;
      apply();
      return true;
    },
  };
}

describe('withStoreTimeout', () => {
  it('resolves with the promise value when it settles in time', async () => {
    await expect(withStoreTimeout(Promise.resolve('saved'), 1_000, 'too slow')).resolves.toBe('saved');
  });

  it('rejects with the original error rather than the timeout wording', async () => {
    const failure = new Error('network refused');

    await expect(withStoreTimeout(Promise.reject(failure), 1_000, 'too slow')).rejects.toBe(failure);
  });

  it('rejects with the timeout message when the promise never settles', async () => {
    jest.useFakeTimers();
    try {
      const pending = withStoreTimeout(new Promise<string>(() => {}), 1_000, 'too slow');
      const settled = expect(pending).rejects.toThrow('too slow');
      jest.advanceTimersByTime(1_000);
      await settled;
    } finally {
      jest.useRealTimers();
    }
  });

  it('leaves no pending timer once the promise rejects, so a late fire cannot reject twice', async () => {
    jest.useFakeTimers();
    try {
      await expect(withStoreTimeout(Promise.reject(new Error('boom')), 1_000, 'too slow')).rejects.toThrow('boom');
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('rethrowUnlessStale', () => {
  it('rethrows so the screen can show an error with Retry', () => {
    const failure = new Error('offline');

    expect(() => rethrowUnlessStale(failure, scope(true), [])).toThrow(failure);
  });

  it('resolves empty when the session moved while the request was in flight', () => {
    expect(rethrowUnlessStale(new Error('offline'), scope(false), [])).toEqual([]);
    expect(rethrowUnlessStale(new Error('offline'), scope(false), null)).toBeNull();
  });
});

describe('loadForCurrentSession', () => {
  it('returns a loader result while the requesting session is still current', async () => {
    await expect(loadForCurrentSession(() => Promise.resolve(['part']), scope(true), [])).resolves.toEqual(['part']);
  });

  it('drops a loader result when the session changes while the load is in flight', async () => {
    let isCurrent = true;
    let resolveLoad!: (value: string[]) => void;
    const session = { ...scope(true), isCurrent: () => isCurrent };
    const result = loadForCurrentSession(() => new Promise<string[]>((resolve) => { resolveLoad = resolve; }), session, []);

    isCurrent = false;
    resolveLoad(['part']);

    await expect(result).resolves.toEqual([]);
  });
});

describe('loadForCurrentSessionWithMonitoring', () => {
  it('reports a failed current-session read before rethrowing it', async () => {
    const failure = new Error('offline');

    await expect(loadForCurrentSessionWithMonitoring(
      () => Promise.reject(failure),
      scope(true),
      [],
      { flow: 'loadEntryParts', entryId: 'e1' },
    )).rejects.toBe(failure);

    expect(Sentry.captureException).toHaveBeenCalledWith(failure, {
      tags: { flow: 'loadEntryParts', entryId: 'e1' },
    });
  });

  it('reports but drops a failed read after its session changes', async () => {
    const failure = new Error('offline');

    await expect(loadForCurrentSessionWithMonitoring(
      () => Promise.reject(failure),
      scope(false),
      [],
      { flow: 'loadEntryParts', entryId: 'e1' },
    )).resolves.toEqual([]);
  });
});

describe('sessionUnreadableFrom', () => {
  it('carries the fresh-start offer through from an unreadable session', () => {
    expect(sessionUnreadableFrom(new SessionUnreadableError(true))).toEqual({ offerFreshStart: true });
    expect(sessionUnreadableFrom(new SessionUnreadableError(false))).toEqual({ offerFreshStart: false });
  });

  it('reports null for any other bootstrap failure', () => {
    expect(sessionUnreadableFrom(new Error('offline'))).toBeNull();
    expect(sessionUnreadableFrom('offline')).toBeNull();
  });
});

describe('locallyReadInsightIds', () => {
  it('starts empty so a fresh session inherits no read marks', () => {
    expect(locallyReadInsightIds.size).toBe(0);
  });
});
