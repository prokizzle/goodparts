import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import { isExpectedGateRejection } from '../data/trial';
import { requireSupabaseSession } from '../supabase/config';
import { isSessionMismatch } from '../supabase/expectedCaller';
import { submitEntry } from '../supabase/journal';
import { CollectionGrantRequiredError, requireCollectionGrant, serverGrantRefusalOr } from './collectionGrant';
import { isProcessingWithdrawnRefusal } from './consentGate';
import { REMINDER_KIND } from './notificationConstants';
import { QUESTION_ANSWER_ACTION } from './questionReminder';

/**
 * An answer typed into a question reminder (GOO-585): it is saved as a text entry on the prompt it
 * answers, so the prompt retires as it would from the app.
 *
 * It is journal content, so it goes through the same gates as any take: the device's collection
 * grant (requireCollectionGrant, which also reads a collection withdrawal) before anything is
 * sent, then the server's own (a processing withdrawal, the trial and quota gates). It is saved
 * into the account its question was drawn for, carried in the reminder (expected caller), or
 * nowhere: a reminder without that account, or a session that is now someone else's, drops it.
 *
 * Exactly one entry: the submit key is the reminder's own notification id, so a double submit, a
 * relaunch or a retry resolves to the same entry (submit_entry's p_client_key replay). While one
 * submit of a key is in flight, another for the same key waits it out rather than racing it.
 *
 * Kept, not lost: the answer is written to the device before it is sent, so a suspended or killed
 * send leaves it there, and one that cannot be sent now (no network, no session yet, no grant, a
 * gate) stays. It is tried again whenever the app comes to the foreground, and dropped once sent,
 * after a week, when the session is another account's, or when the account signs out.
 */

const PENDING_KEY = 'goodparts:reminder-answers-pending';

/** How long an answer that could not be sent stays on the device. */
export const PENDING_ANSWER_MAX_AGE_MS = 7 * 86_400_000;

export interface ReminderAnswer {
  /** The submit key: `reminder-answer:<notification id>`. */
  key: string;
  text: string;
  promptId: string | null;
  subject: ReflectSubjectRef | null;
  /** The account its question was drawn for, carried in the reminder. */
  uid: string;
  savedAt: number;
}

export interface AnswerDeps {
  sessionUid: () => Promise<string>;
  requireGrant: (uid: string) => Promise<void>;
  submit: (answer: ReminderAnswer) => Promise<string>;
  now: () => number;
}

export const defaultAnswerDeps: AnswerDeps = {
  sessionUid: requireSupabaseSession,
  requireGrant: (uid) => requireCollectionGrant(uid),
  // A server collection-grant refusal (GOO-1020) is kept like the device's own: it is tried again.
  submit: (a) => submitEntry(a.text, undefined, a.promptId ?? undefined, a.key, a.subject, a.uid).catch((error: unknown) => {
    throw serverGrantRefusalOr(error);
  }),
  now: Date.now,
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function subjectOf(v: unknown): ReflectSubjectRef | null | undefined {
  if (v === null) return null;
  if (isObject(v) && typeof v.kind === 'string' && typeof v.id === 'string') return v as unknown as ReflectSubjectRef;
  return undefined;
}

/**
 * A notification's data. The JS response has it parsed as `data`; the bundle Android hands a
 * background task when the app is not running carries it only as the JSON string `dataString`
 * (expo-notifications' NotificationSerializer), which only the JS mapping parses.
 */
function contentData(content: unknown): unknown {
  if (!isObject(content)) return null;
  if (content.data !== undefined) return content.data;
  if (typeof content.dataString !== 'string') return null;
  try {
    return JSON.parse(content.dataString);
  } catch {
    return null;
  }
}

/**
 * The answer a notification response carries, or null for a tap, an empty answer, another
 * notification, or a reminder that does not name the account its question was drawn for.
 */
export function answerFromResponse(response: unknown, nowMs: number): ReminderAnswer | null {
  if (!isObject(response) || response.actionIdentifier !== QUESTION_ANSWER_ACTION) return null;
  const text = typeof response.userText === 'string' ? response.userText.trim() : '';
  const request = isObject(response.notification) && isObject(response.notification.request) ? response.notification.request : null;
  const data = request ? contentData(request.content) : null;
  if (!text || !request || typeof request.identifier !== 'string' || !isObject(data) || data.kind !== REMINDER_KIND) return null;
  const target = data.answer;
  if (!isObject(target) || typeof target.uid !== 'string' || target.uid === '') return null;
  const promptId = target.promptId === null || typeof target.promptId === 'string' ? target.promptId : undefined;
  const subject = subjectOf(target.subject);
  if (promptId === undefined || subject === undefined) return null;
  return { key: `reminder-answer:${request.identifier}`, text, promptId, subject, uid: target.uid, savedAt: nowMs };
}

function isAnswer(v: unknown): v is ReminderAnswer {
  return isObject(v) && typeof v.key === 'string' && typeof v.text === 'string' && typeof v.savedAt === 'number'
    && (v.promptId === null || typeof v.promptId === 'string') && typeof v.uid === 'string' && v.uid !== ''
    && subjectOf(v.subject) !== undefined;
}

/** The answers waiting to be sent. Empty when none, corrupt or unreadable. Never rejects. */
export async function getPendingReminderAnswers(): Promise<ReminderAnswer[]> {
  try {
    const parsed: unknown = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isAnswer) : [];
  } catch {
    return [];
  }
}

/**
 * Every change to the kept list runs here, one after another: each one reads the list, changes it
 * and writes it back, so two changes at once (a retry, a new answer, a removal) cannot overwrite
 * each other. Resolves true when the change is stored (or there was nothing to change), false when
 * the write failed. Never rejects.
 */
let pendingChain: Promise<unknown> = Promise.resolve();

function mutatePending(change: (answers: ReminderAnswer[]) => ReminderAnswer[] | null): Promise<boolean> {
  const run = pendingChain.then(async () => {
    const next = change(await getPendingReminderAnswers());
    if (next === null) return true;
    return writeList(next);
  });
  pendingChain = run;
  return run;
}

async function writeList(next: readonly ReminderAnswer[]): Promise<boolean> {
  try {
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

/**
 * Keeps `answer` on the device: 'stored', or 'failed' when the write failed (then it is not safe
 * to let anything else that holds it go). A retry only refreshes an answer still kept: 'absent'
 * means it was cleared since the retry read the list (a sign-out), and it must not be sent.
 */
function keep(answer: ReminderAnswer, retry: boolean): Promise<'stored' | 'failed' | 'absent'> {
  let absent = false;
  return mutatePending((answers) => {
    if (retry && !answers.some((a) => a.key === answer.key)) {
      absent = true;
      return null;
    }
    return [...answers.filter((a) => a.key !== answer.key), answer];
  }).then((ok) => (absent ? 'absent' : ok ? 'stored' : 'failed'));
}

function forget(key: string): Promise<boolean> {
  return mutatePending((answers) => (answers.some((a) => a.key === key) ? answers.filter((a) => a.key !== key) : null));
}

/** Clears every kept answer: the account signed out or was deleted. Never rejects. */
export async function clearPendingReminderAnswers(): Promise<void> {
  const run = pendingChain.then(async () => {
    try {
      await AsyncStorage.removeItem(PENDING_KEY);
    } catch {
      // Each one is still dropped on its next try, since its account is no longer this session's.
    }
  });
  pendingChain = run;
  await run;
}

/** A refusal that is the gates working, not a fault worth reporting. */
const expectedRefusal = (e: unknown) =>
  e instanceof CollectionGrantRequiredError || isExpectedGateRejection(e) || isProcessingWithdrawnRefusal(e);

const inFlight = new Set<string>();

/**
 * `kept` is stored on the device for a later try; `unstored` could be neither sent nor stored, so
 * the caller must keep whatever else still holds it (the notification response).
 */
export type AnswerOutcome = 'saved' | 'kept' | 'unstored' | 'dropped' | 'in-flight';

/** Send one answer, keeping it on the device when it cannot be sent now. Never rejects. */
export async function submitReminderAnswer(
  answer: ReminderAnswer,
  deps: AnswerDeps = defaultAnswerDeps,
  retry = false,
): Promise<AnswerOutcome> {
  if (inFlight.has(answer.key)) return 'in-flight';
  inFlight.add(answer.key);
  try {
    return await send(answer, deps, retry);
  } finally {
    inFlight.delete(answer.key);
  }
}

async function send(answer: ReminderAnswer, deps: AnswerDeps, retry: boolean): Promise<AnswerOutcome> {
  // On the device first: a send cut short by a suspend or a kill leaves it to be tried again.
  const kept = await keep(answer, retry);
  if (kept === 'absent') return 'dropped';
  const notSent: AnswerOutcome = kept === 'stored' ? 'kept' : 'unstored';
  let uid: string;
  try {
    uid = await deps.sessionUid();
  } catch {
    return notSent;
  }
  if (answer.uid !== uid) {
    await forget(answer.key);
    return 'dropped';
  }
  try {
    await deps.requireGrant(uid);
    await deps.submit(answer);
    await forget(answer.key);
    return 'saved';
  } catch (err) {
    if (isSessionMismatch(err)) {
      await forget(answer.key);
      return 'dropped';
    }
    if (!expectedRefusal(err)) Sentry.captureException(err, { tags: { flow: 'reminderAnswer' } });
    return notSent;
  }
}

/**
 * Try every kept answer again, dropping those older than a week. Resolves how many were saved, so
 * the caller refreshes the journal only when one was. Never rejects.
 */
export async function retryPendingReminderAnswers(deps: AnswerDeps = defaultAnswerDeps): Promise<number> {
  const fresh = (answers: ReminderAnswer[]) => answers.filter((a) => deps.now() - a.savedAt <= PENDING_ANSWER_MAX_AGE_MS);
  await mutatePending((answers) => (fresh(answers).length === answers.length ? null : fresh(answers)));
  let saved = 0;
  for (const answer of fresh(await getPendingReminderAnswers())) {
    if ((await submitReminderAnswer(answer, deps, true)) === 'saved') saved += 1;
  }
  return saved;
}
