import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { requireCollectionGrant } from '../collectionGrant';
import { submitEntry } from '../../supabase/journal';
import { requireSupabaseSession } from '../../supabase/config';
import {
  PENDING_ANSWER_MAX_AGE_MS,
  defaultAnswerDeps,
  answerFromResponse,
  clearPendingReminderAnswers,
  getPendingReminderAnswers,
  retryPendingReminderAnswers,
  submitReminderAnswer,
  type AnswerDeps,
  type ReminderAnswer,
} from '../reminderAnswer';
import { CollectionGrantRequiredError } from '../collectionGrant';
import { SESSION_MISMATCH } from '../../supabase/expectedCaller';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => {
  let stored: Record<string, string> = {};
  return {
    getItem: jest.fn(async (k: string) => stored[k] ?? null),
    setItem: jest.fn(async (k: string, v: string) => { stored[k] = v; }),
    removeItem: jest.fn(async (k: string) => { delete stored[k]; }),
    __reset: () => { stored = {}; },
  };
});
jest.mock('../collectionGrant', () => {
  class CollectionGrantRequiredError extends Error {}
  // The server's refusal read as the device's own (GOO-1020); anything else passes through.
  const serverGrantRefusalOr = (e: unknown) =>
    e instanceof Error && e.message === 'collection_grant_missing' ? new CollectionGrantRequiredError('unknown') : e;
  return { CollectionGrantRequiredError, requireCollectionGrant: jest.fn(), serverGrantRefusalOr };
});
jest.mock('../../supabase/journal', () => ({ submitEntry: jest.fn() }));
jest.mock('../../supabase/config', () => ({ requireSupabaseSession: jest.fn() }));

const NOW = 1_800_000_000_000;

function response(over: { action?: string; text?: string; data?: unknown; id?: string } = {}) {
  return {
    actionIdentifier: over.action ?? 'answer',
    userText: over.text ?? '  It wants me to rest.  ',
    notification: {
      request: {
        identifier: over.id ?? 'notif-1',
        content: { data: over.data ?? { kind: 'goodparts-reminder', answer: { promptId: 's1', subject: null, uid: 'uid-a' } } },
      },
    },
  };
}

function deps(over: Partial<AnswerDeps> = {}): AnswerDeps {
  return {
    sessionUid: jest.fn(async () => 'uid-a'),
    requireGrant: jest.fn(async () => {}),
    submit: jest.fn(async () => 'entry-1'),
    now: () => NOW,
    ...over,
  };
}

const ANSWER: ReminderAnswer = { key: 'reminder-answer:notif-1', text: 'It wants me to rest.', promptId: 's1', subject: null, uid: 'uid-a', savedAt: NOW };

beforeEach(() => {
  jest.clearAllMocks();
  (jest.requireMock('@react-native-async-storage/async-storage') as { __reset: () => void }).__reset();
});

describe('answerFromResponse (GOO-585)', () => {
  it('reads a typed answer to a question reminder, keyed by its notification', () => {
    expect(answerFromResponse(response(), NOW)).toEqual(ANSWER);
  });

  it('keeps the subject of the day’s pick, which has no prompt id', () => {
    const data = { kind: 'goodparts-reminder', answer: { promptId: null, subject: { kind: 'part', id: 'p1' }, uid: 'uid-a' } };
    expect(answerFromResponse(response({ data }), NOW)).toMatchObject({ promptId: null, subject: { kind: 'part', id: 'p1' } });
  });

  it('is null for a plain tap, an empty answer, or any other notification', () => {
    expect(answerFromResponse(response({ action: 'expo.modules.notifications.actions.DEFAULT' }), NOW)).toBeNull();
    expect(answerFromResponse(response({ text: '   ' }), NOW)).toBeNull();
    expect(answerFromResponse(response({ data: { kind: 'goodparts-reminder' } }), NOW)).toBeNull();
    expect(answerFromResponse(response({ data: { kind: 'security_notice', answer: { promptId: 's1', subject: null } } }), NOW)).toBeNull();
    expect(answerFromResponse(response({ data: { kind: 'goodparts-reminder', answer: { promptId: 7, subject: 'x', uid: 'uid-a' } } }), NOW)).toBeNull();
    expect(answerFromResponse(response({ data: { kind: 'goodparts-reminder', answer: { promptId: 's1', subject: null, uid: 'uid-a' } } }), NOW)?.uid).toBe('uid-a');
    expect(answerFromResponse(null, NOW)).toBeNull();
  });
});

describe('submitReminderAnswer (GOO-585)', () => {
  it('saves the answer as a text entry against its prompt, under the account it was typed in', async () => {
    const d = deps();
    await expect(submitReminderAnswer(ANSWER, d)).resolves.toBe('saved');
    expect(d.requireGrant).toHaveBeenCalledWith('uid-a');
    expect(d.submit).toHaveBeenCalledWith(ANSWER);
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });

  it('keeps an answer it could not send, so a later launch sends it with the same key', async () => {
    const d = deps({ submit: jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('entry-1') });
    await expect(submitReminderAnswer(ANSWER, d)).resolves.toBe('kept');
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'reminderAnswer' } });
    await expect(getPendingReminderAnswers()).resolves.toEqual([ANSWER]);

    await retryPendingReminderAnswers(d);
    expect(d.submit).toHaveBeenLastCalledWith(ANSWER);
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });

  it('sends nothing without the collection grant, and keeps the answer quietly', async () => {
    const d = deps({ requireGrant: jest.fn().mockRejectedValue(new CollectionGrantRequiredError('missing')) });
    await expect(submitReminderAnswer(ANSWER, d)).resolves.toBe('kept');
    expect(d.submit).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    await expect(getPendingReminderAnswers()).resolves.toHaveLength(1);
  });

  it('keeps an answer typed with no session readable yet', async () => {
    const d = deps({ sessionUid: jest.fn().mockRejectedValue(new Error('no session')) });
    await expect(submitReminderAnswer(ANSWER, d)).resolves.toBe('kept');
    expect(d.submit).not.toHaveBeenCalled();
    await expect(getPendingReminderAnswers()).resolves.toEqual([ANSWER]);
  });

  it('never sends one account’s answer to another: it is dropped once the session is someone else', async () => {
    await submitReminderAnswer(ANSWER, deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) }));
    const other = deps({ sessionUid: jest.fn(async () => 'uid-b') });
    await retryPendingReminderAnswers(other);
    expect(other.submit).not.toHaveBeenCalled();
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });

  it('drops an answer the server says belongs to another session', async () => {
    const d = deps({ submit: jest.fn().mockRejectedValue(new Error(SESSION_MISMATCH)) });
    await expect(submitReminderAnswer(ANSWER, d)).resolves.toBe('dropped');
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });

  it('lets a kept answer go after a week', async () => {
    await submitReminderAnswer(ANSWER, deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) }));
    const later = deps({ now: () => NOW + PENDING_ANSWER_MAX_AGE_MS + 1 });
    await retryPendingReminderAnswers(later);
    expect(later.submit).not.toHaveBeenCalled();
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });

  it('sends a double submit of the same reply once at a time; the key makes a repeat harmless', async () => {
    let release: (id: string) => void = () => {};
    const d = deps({ submit: jest.fn(() => new Promise<string>((r) => { release = r; })) });
    const first = submitReminderAnswer(ANSWER, d);
    const second = submitReminderAnswer(ANSWER, d);
    await expect(second).resolves.toBe('in-flight');
    await new Promise((r) => setTimeout(r, 0)); // the answer is kept on the device before it is sent
    release('entry-1');
    await expect(first).resolves.toBe('saved');
    expect(d.submit).toHaveBeenCalledTimes(1);
  });

  it('keeps one copy of an answer kept twice', async () => {
    const failing = deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) });
    await submitReminderAnswer(ANSWER, failing);
    await submitReminderAnswer(ANSWER, failing);
    await expect(getPendingReminderAnswers()).resolves.toHaveLength(1);
  });

  it('reads a corrupt or unreadable store as empty', async () => {
    const storage = AsyncStorage as unknown as { getItem: jest.Mock };
    storage.getItem.mockResolvedValueOnce('not json');
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
    const withSubject = { ...ANSWER, key: 'k2', subject: { kind: 'part', id: 'p1' } };
    storage.getItem.mockResolvedValueOnce(JSON.stringify([{ key: 1 }, ANSWER, withSubject, { ...ANSWER, subject: 'x' }, 7]));
    await expect(getPendingReminderAnswers()).resolves.toEqual([ANSWER, withSubject]);
    storage.getItem.mockResolvedValueOnce(JSON.stringify({ not: 'a list' }));
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
    storage.getItem.mockRejectedValueOnce(new Error('disk'));
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });

  it('still sends when the phone could not keep the answer first', async () => {
    (AsyncStorage as unknown as { setItem: jest.Mock }).setItem.mockRejectedValueOnce(new Error('disk'));
    await expect(submitReminderAnswer(ANSWER, deps())).resolves.toBe('saved');
  });

  it('says so when the answer could be neither sent nor stored, so the response is not let go', async () => {
    (AsyncStorage as unknown as { setItem: jest.Mock }).setItem.mockRejectedValueOnce(new Error('disk'));
    await expect(submitReminderAnswer(ANSWER, deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) }))).resolves.toBe('unstored');
    (AsyncStorage as unknown as { setItem: jest.Mock }).setItem.mockRejectedValueOnce(new Error('disk'));
    await expect(submitReminderAnswer(ANSWER, deps({ sessionUid: jest.fn().mockRejectedValue(new Error('no session')) }))).resolves.toBe('unstored');
  });
});

describe('the default path (GOO-585)', () => {
  it('checks the grant and submits through submit_entry with the key, the prompt, the subject and the account', async () => {
    (requireSupabaseSession as jest.Mock).mockResolvedValue('uid-a');
    (submitEntry as jest.Mock).mockResolvedValue('entry-1');
    const withSubject = { ...ANSWER, promptId: null, subject: { kind: 'part' as const, id: 'p1' } };
    await expect(submitReminderAnswer(withSubject)).resolves.toBe('saved');
    expect(requireCollectionGrant).toHaveBeenCalledWith('uid-a');
    expect(submitEntry).toHaveBeenCalledWith('It wants me to rest.', undefined, undefined, 'reminder-answer:notif-1', { kind: 'part', id: 'p1' }, 'uid-a');
    await submitReminderAnswer(ANSWER);
    expect(submitEntry).toHaveBeenLastCalledWith('It wants me to rest.', undefined, 's1', 'reminder-answer:notif-1', null, 'uid-a');
    expect(defaultAnswerDeps.now()).toBeGreaterThan(0);
    // A retry with nothing kept sends nothing.
    (submitEntry as jest.Mock).mockClear();
    await retryPendingReminderAnswers();
    expect(submitEntry).not.toHaveBeenCalled();
  });
});

describe('expected refusals (GOO-585)', () => {
  it('keeps the answer without reporting the gates working', async () => {
    for (const message of ['trial_exhausted', 'processing_withdrawn']) {
      const d = deps({ submit: jest.fn().mockRejectedValue(new Error(message)) });
      await expect(submitReminderAnswer(ANSWER, d)).resolves.toBe('kept');
    }
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('keeps an answer the server refused for want of a recorded grant, unreported (GOO-1020)', async () => {
    (submitEntry as jest.Mock).mockRejectedValue(new Error('collection_grant_missing'));
    await expect(submitReminderAnswer(ANSWER)).resolves.toBe('kept');
    expect(Sentry.captureException).not.toHaveBeenCalled();
    await expect(getPendingReminderAnswers()).resolves.toEqual([ANSWER]);
    (submitEntry as jest.Mock).mockRejectedValue(new Error('offline'));
    await expect(submitReminderAnswer(ANSWER)).resolves.toBe('kept');
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('sends a kept answer bound to this account', async () => {
    await expect(submitReminderAnswer(ANSWER, deps())).resolves.toBe('saved');
  });

  it('skips malformed answers and responses', () => {
    const bad = { ...response(), notification: { request: { identifier: 3, content: { data: { kind: 'goodparts-reminder', answer: { promptId: null, subject: null } } } } } };
    expect(answerFromResponse(bad, NOW)).toBeNull();
    expect(answerFromResponse({ actionIdentifier: 'answer', userText: 'x', notification: null }, NOW)).toBeNull();
    expect(answerFromResponse({ ...response(), userText: 5 }, NOW)).toBeNull();
    expect(answerFromResponse(response({ data: { kind: 'goodparts-reminder', answer: { promptId: 's1', subject: null, uid: '' } } }), NOW)).toBeNull();
    expect(answerFromResponse(response({ data: { kind: 'goodparts-reminder', answer: { promptId: null, subject: { kind: 1 } } } }), NOW)).toBeNull();
  });
});

describe('the account an answer belongs to (GOO-585 review)', () => {
  it('drops an answer typed on a reminder that names no account', () => {
    const noUid = { kind: 'goodparts-reminder', answer: { promptId: null, subject: { kind: 'part', id: 'p1' } } };
    expect(answerFromResponse(response({ data: noUid }), NOW)).toBeNull();
  });

  it('never saves account A’s answer into B after a sign-out or a deletion: it is dropped, not sent', async () => {
    const answerForA = answerFromResponse(response(), NOW)!;
    const b = deps({ sessionUid: jest.fn(async () => 'uid-b') });
    await expect(submitReminderAnswer(answerForA, b)).resolves.toBe('dropped');
    expect(b.requireGrant).not.toHaveBeenCalled();
    expect(b.submit).not.toHaveBeenCalled();
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });

  it('keeps an answer typed with no session yet under its own account, and drops it if B is signed in later', async () => {
    await submitReminderAnswer(ANSWER, deps({ sessionUid: jest.fn().mockRejectedValue(new Error('no session')) }));
    await expect(getPendingReminderAnswers()).resolves.toEqual([ANSWER]);
    const b = deps({ sessionUid: jest.fn(async () => 'uid-b') });
    await retryPendingReminderAnswers(b);
    expect(b.submit).not.toHaveBeenCalled();
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });
});

describe('Android, app not running (GOO-585 review)', () => {
  it('reads the answer from the raw native bundle, whose data is only a JSON string', () => {
    const bundle = {
      actionIdentifier: 'answer',
      userText: 'Slow down.',
      notification: {
        request: {
          identifier: 'notif-9',
          content: { title: 'A moment with your parts', dataString: JSON.stringify({ kind: 'goodparts-reminder', answer: { promptId: 's1', subject: null, uid: 'uid-a' } }) },
        },
      },
    };
    expect(answerFromResponse(bundle, NOW)).toEqual({ ...ANSWER, key: 'reminder-answer:notif-9', text: 'Slow down.' });
  });

  it('is null for a bundle whose data string is missing or not JSON', () => {
    const base = { actionIdentifier: 'answer', userText: 'x', notification: { request: { identifier: 'n' } } };
    expect(answerFromResponse({ ...base, notification: { request: { identifier: 'n', content: { dataString: '{oops' } } } }, NOW)).toBeNull();
    expect(answerFromResponse({ ...base, notification: { request: { identifier: 'n', content: { title: 't' } } } }, NOW)).toBeNull();
    expect(answerFromResponse(base, NOW)).toBeNull();
  });
});

describe('kept before it is sent (GOO-585 review)', () => {
  it('is on the device while the send is in flight, so a kill mid-send loses nothing', async () => {
    let release: (id: string) => void = () => {};
    const d = deps({ submit: jest.fn(() => new Promise<string>((r) => { release = r; })) });
    const sending = submitReminderAnswer(ANSWER, d);
    await new Promise((r) => setTimeout(r, 0));
    await expect(getPendingReminderAnswers()).resolves.toEqual([ANSWER]);
    release('entry-1');
    await expect(sending).resolves.toBe('saved');
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });

  it('clears every kept answer when the account signs out', async () => {
    await submitReminderAnswer(ANSWER, deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) }));
    await clearPendingReminderAnswers();
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
    (AsyncStorage as unknown as { removeItem: jest.Mock }).removeItem.mockRejectedValueOnce(new Error('disk'));
    await expect(clearPendingReminderAnswers()).resolves.toBeUndefined();
  });
});

describe('the kept list under overlapping changes (GOO-585 review)', () => {
  const other: ReminderAnswer = { ...ANSWER, key: 'reminder-answer:notif-2', text: 'Another.' };

  it('keeps both of two answers kept at once, under different keys', async () => {
    const failing = deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) });
    await Promise.all([submitReminderAnswer(ANSWER, failing), submitReminderAnswer(other, failing)]);
    const keys = (await getPendingReminderAnswers()).map((a) => a.key).sort();
    expect(keys).toEqual([ANSWER.key, other.key]);
  });

  it('a removal and a new answer at once leave exactly the new one', async () => {
    const failing = deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) });
    await submitReminderAnswer(ANSWER, failing);
    await Promise.all([submitReminderAnswer(ANSWER, deps()), submitReminderAnswer(other, failing)]);
    await expect(getPendingReminderAnswers()).resolves.toEqual([other]);
  });

  it('a retry and a sign-out clear at once: the clear wins', async () => {
    await submitReminderAnswer(ANSWER, deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) }));
    await Promise.all([retryPendingReminderAnswers(deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) })), clearPendingReminderAnswers()]);
    await expect(getPendingReminderAnswers()).resolves.toEqual([]);
  });
});

describe('the retry count (GOO-585 review)', () => {
  it('says how many it saved, so the journal refreshes only when one was', async () => {
    const failing = deps({ submit: jest.fn().mockRejectedValue(new Error('offline')) });
    await submitReminderAnswer(ANSWER, failing);
    await submitReminderAnswer({ ...ANSWER, key: 'reminder-answer:notif-3' }, failing);
    await expect(retryPendingReminderAnswers(failing)).resolves.toBe(0);
    await expect(retryPendingReminderAnswers(deps())).resolves.toBe(2);
  });
});
