import * as Sentry from '@sentry/react-native';
import { addDoc, collection, Timestamp } from 'firebase/firestore';
import {
  captureSubmitFailure,
  finalizeSubmittedEntry,
  placeholderLetter,
  submitEntryWithTimeout,
  submitFirebaseTextEntry,
  supabaseSubmitOptions,
  type SubmitEntryDeps,
} from '../entrySubmitFlow';
import type { FSEntry } from '../journalStoreTypes';
import type { SessionScope } from '../sessionScope';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('firebase/firestore', () => ({
  addDoc: jest.fn(),
  collection: jest.fn(),
  Timestamp: { now: jest.fn() },
}));
jest.mock('../../firebase/config', () => ({ db: {} }));

const session: SessionScope = {
  uid: 'u1',
  isCurrent: () => true,
  write: (fn) => { fn(); return true; },
};

const movedOnSession: SessionScope = {
  uid: 'u1',
  isCurrent: () => false,
  write: () => false,
};

/** Deps over a mutable array, so a test can read back what the flow wrote to the feed. */
function depsOver(entries: FSEntry[], over: Partial<SubmitEntryDeps> = {}): SubmitEntryDeps {
  return {
    uid: 'u1',
    session,
    loadAll: async () => {},
    getEntries: () => entries,
    setEntries: (updater) => { entries.splice(0, entries.length, ...updater(entries)); },
    ...over,
  };
}

describe('entrySubmitFlow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('captures unexpected submit failures', () => {
    captureSubmitFailure(new Error('boom'), 'submitEntry');
    expect(Sentry.captureException).toHaveBeenCalled();
  });

  it('tags the capture with the Postgres error fields', () => {
    captureSubmitFailure(
      { message: 'insert denied', code: '42501', details: 'row-level security', hint: 'check policy' },
      'submitAudioEntry',
    );

    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'submitAudioEntry', code: '42501' },
      extra: { message: 'insert denied', details: 'row-level security', hint: 'check policy' },
    });
  });

  it('captures a thrown value that carries no Postgres fields at all', () => {
    captureSubmitFailure(undefined, 'submitEntry');

    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { flow: 'submitEntry', code: undefined },
      extra: { message: undefined, details: undefined, hint: undefined },
    });
  });

  it('skips a by-design gate rejection so the paywall path is not reported as an error', () => {
    captureSubmitFailure({ message: 'trial_exhausted' }, 'submitEntry');
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('skips a session mismatch, which is the server correctly refusing a stale caller', () => {
    captureSubmitFailure({ message: 'session_mismatch' }, 'submitAudioEntry');
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('captures without the dev console log in a release build', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    const dev = globalThis as unknown as { __DEV__: boolean };
    const wasDev = dev.__DEV__;
    dev.__DEV__ = false;

    try {
      captureSubmitFailure(new Error('boom'), 'submitEntry');
    } finally {
      dev.__DEV__ = wasDev;
      consoleError.mockRestore();
    }

    expect(consoleError).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalled();
  });

  it('returns the entry id from a submit that resolves within the bound', async () => {
    await expect(
      submitEntryWithTimeout({ submit: async () => 'entry-1', flowTag: 'submitEntry' }),
    ).resolves.toBe('entry-1');
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('reports and rethrows a failed submit so the caller still sees the rejection', async () => {
    const failure = new Error('network down');

    await expect(
      submitEntryWithTimeout({ submit: async () => { throw failure; }, flowTag: 'submitAudioEntry' }),
    ).rejects.toBe(failure);
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('rethrows an expected gate rejection without reporting it', async () => {
    await expect(
      submitEntryWithTimeout({
        submit: async () => { throw { message: 'daily_quota_exceeded' }; },
        flowTag: 'submitEntry',
      }),
    ).rejects.toEqual({ message: 'daily_quota_exceeded' });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('finalizes a submitted entry with placeholder when reload misses the row', async () => {
    const entries: Array<{ id: string; transcript: string; status: string }> = [];
    const entryId = await finalizeSubmittedEntry(
      {
        uid: 'u1',
        session,
        loadAll: async () => {},
        getEntries: () => entries,
        setEntries: (updater) => { entries.splice(0, entries.length, ...updater(entries)); },
      },
      'e1',
      undefined,
      { transcript: 'hello', status: 'received' },
    );
    expect(entryId).toBe('e1');
    expect(entries).toEqual([{ id: 'e1', transcript: 'hello', status: 'received', createdAt: expect.any(Date) }]);
  });

  it('runs the post-submit hook before reloading', async () => {
    const order: string[] = [];
    const entries: FSEntry[] = [];

    await finalizeSubmittedEntry(
      depsOver(entries, { loadAll: async () => { order.push('reload'); } }),
      'e1',
      { onEntrySubmitted: async (id) => { order.push(`hook:${id}`); } },
      { transcript: 'hello', status: 'received' },
    );

    expect(order).toEqual(['hook:e1', 'reload']);
  });

  it('still finalizes when the post-submit hook rejects', async () => {
    const entries: FSEntry[] = [];

    // The submit is already committed by this point, so a failing hook must not turn a
    // successful save into a rejection the caller would retry.
    await expect(
      finalizeSubmittedEntry(
        depsOver(entries),
        'e1',
        { onEntrySubmitted: () => Promise.reject(new Error('hook blew up')) },
        { transcript: 'hello', status: 'received' },
      ),
    ).resolves.toBe('e1');
    expect(entries).toHaveLength(1);
  });

  it('still finalizes when the post-submit reload fails', async () => {
    const entries: FSEntry[] = [];

    await expect(
      finalizeSubmittedEntry(
        depsOver(entries, { loadAll: async () => { throw new Error('reload failed'); } }),
        'e1',
        undefined,
        { transcript: 'hello', status: 'received' },
      ),
    ).resolves.toBe('e1');
    expect(entries).toEqual([{ id: 'e1', transcript: 'hello', status: 'received', createdAt: expect.any(Date) }]);
  });

  it('leaves the feed alone when the reload already brought the row back', async () => {
    const entries: FSEntry[] = [{ id: 'e1', transcript: 'from server', status: 'cleaning' }];

    await finalizeSubmittedEntry(depsOver(entries), 'e1', undefined, {
      transcript: 'hello',
      status: 'received',
    });

    expect(entries).toEqual([{ id: 'e1', transcript: 'from server', status: 'cleaning' }]);
  });

  it('does not write a placeholder into a feed that now belongs to another account', async () => {
    const entries: FSEntry[] = [];

    const entryId = await finalizeSubmittedEntry(
      depsOver(entries, { session: movedOnSession }),
      'e1',
      undefined,
      { transcript: 'hello', status: 'received' },
    );

    expect(entryId).toBe('e1');
    expect(entries).toEqual([]);
  });

  it('places the placeholder ahead of older entries', async () => {
    const entries: FSEntry[] = [{ id: 'old', transcript: 'yesterday', status: 'enriched', createdAt: new Date(0) }];

    await finalizeSubmittedEntry(depsOver(entries), 'e1', undefined, {
      transcript: 'hello',
      status: 'received',
    });

    expect(entries.map((e) => e.id)).toEqual(['e1', 'old']);
  });

  it('writes a text entry to Firestore and returns its document id', async () => {
    (collection as jest.Mock).mockReturnValue('entries-collection');
    (Timestamp.now as jest.Mock).mockReturnValue('ts');
    (addDoc as jest.Mock).mockResolvedValue({ id: 'fb-1' });

    await expect(submitFirebaseTextEntry('u1', 'hello there', 12, 'prompt-7')).resolves.toBe('fb-1');

    expect(collection).toHaveBeenCalledWith({}, 'users', 'u1', 'entries');
    expect(addDoc).toHaveBeenCalledWith('entries-collection', {
      transcript: 'hello there',
      status: 'received',
      audioDuration: 12,
      promptId: 'prompt-7',
      createdAt: 'ts',
    });
  });

  it('stores nulls for a text entry with no duration and no prompt', async () => {
    (addDoc as jest.Mock).mockResolvedValue({ id: 'fb-2' });

    await expect(submitFirebaseTextEntry('u1', 'typed', undefined, null)).resolves.toBe('fb-2');

    expect((addDoc as jest.Mock).mock.calls[0][1]).toMatchObject({
      audioDuration: null,
      promptId: null,
    });
  });

  it('rejects when the Firestore write fails', async () => {
    (addDoc as jest.Mock).mockRejectedValue(new Error('firestore down'));

    await expect(submitFirebaseTextEntry('u1', 'typed', undefined, undefined)).rejects.toThrow('firestore down');
  });
});

// GOO-786: only a letter take carries submit options; everything else calls the RPC as before.
describe('supabaseSubmitOptions', () => {
  it('carries a letter\'s addressee', () => {
    expect(supabaseSubmitOptions({ addressee: { kind: 'to_self_past' } })).toEqual({ addressee: { kind: 'to_self_past' } });
  });

  it.each([
    ['no hooks', undefined],
    ['no addressee', {}],
    ['a null addressee', { addressee: null }],
  ])('is undefined for %s', (_label, hooks) => {
    expect(supabaseSubmitOptions(hooks)).toBeUndefined();
  });
});

// GOO-910 review: the pending card goes once the submit succeeds, so a placeholder written after a
// failed or missed reload has to carry the take's subject, or home offers that day's card again.
describe("a placeholder's subject", () => {
  it('carries the subject the take answered', async () => {
    const entries: FSEntry[] = [];
    const subject = { kind: 'mention' as const, id: 'm1' };
    await finalizeSubmittedEntry(
      depsOver(entries, { loadAll: async () => { throw new Error('offline'); } }),
      'e1',
      { subject },
      { transcript: '', status: 'transcribing' },
    );
    expect(entries).toEqual([{ id: 'e1', transcript: '', status: 'transcribing', createdAt: expect.any(Date), subject }]);
  });

  it('adds no subject when the take answered nothing', async () => {
    const entries: FSEntry[] = [];
    await finalizeSubmittedEntry(depsOver(entries), 'e1', { subject: null }, { transcript: 'hi', status: 'received' });
    expect('subject' in entries[0]).toBe(false);
  });
});

// GOO-787 review: a letter whose reload missed its row still reads as a letter, so the feed shows
// its tag at once and entry detail stays copy-only, never offering the share sheet.
describe('a letter\'s placeholder', () => {
  it('carries the letter it was submitted as', async () => {
    const entries: FSEntry[] = [];
    const letter = { kind: 'to_part' as const, partId: 'p1' };
    await finalizeSubmittedEntry(depsOver(entries), 'e1', undefined, { transcript: '', status: 'transcribing', letter });
    expect(entries).toEqual([{ id: 'e1', transcript: '', status: 'transcribing', createdAt: expect.any(Date), letter }]);
  });

  it('adds no letter to a plain take\'s placeholder', async () => {
    const entries: FSEntry[] = [];
    await finalizeSubmittedEntry(depsOver(entries), 'e1', undefined, { transcript: 'hi', status: 'received' });
    expect('letter' in entries[0]).toBe(false);
  });

  it.each([
    ['a part by id', { kind: 'to_part', partId: 'p1' }, { kind: 'to_part', partId: 'p1' }],
    ['a part not yet on the roster', { kind: 'from_part', pendingPartName: 'The Worrier' }, { kind: 'from_part', name: 'The Worrier' }],
    ['a person by id', { kind: 'to_person', personId: 'm1' }, { kind: 'to_person', personId: 'm1' }],
    ['a person by name', { kind: 'to_person', personName: 'Sam' }, { kind: 'to_person', name: 'Sam' }],
    ['a past self', { kind: 'to_self_past' }, { kind: 'to_self_past' }],
  ] as const)('reads %s as the letter the server stores', (_label, addressee, letter) => {
    expect(placeholderLetter(addressee, true)).toEqual(letter);
  });

  it.each([
    ['no addressee', undefined, true],
    ['a null addressee', null, true],
    ['the Firebase fallback, which stores a plain take', { kind: 'to_self_future' } as const, false],
  ])('is no letter for %s', (_label, addressee, lettersStored) => {
    expect(placeholderLetter(addressee, lettersStored)).toBeUndefined();
  });
});
