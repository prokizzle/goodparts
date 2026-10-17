import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import type { PromptOption } from '../components/journal/promptGenerator';
import { onAppLockChange } from '../services/appLockPreferences';
import { noteReminderAccount } from '../services/reminderAccountWatch';
import { clearReminderAccountState, refreshReminderQuestions, retryReminderAnswers } from '../services/notifications';
import { reminderQuestionFrom, type ReminderQuestion } from '../services/questionReminder';

export interface ReminderQuestionDeps {
  noteAccount: (uid: string | null, clear: () => Promise<void>) => Promise<boolean>;
  refresh: (questions: readonly ReminderQuestion[], uid: string | null, force?: boolean) => Promise<void>;
  clearAccount: () => Promise<void>;
  retry: () => Promise<void>;
  onLockChange: (listener: () => void) => () => void;
}

const DEFAULT_DEPS: ReminderQuestionDeps = {
  noteAccount: noteReminderAccount,
  refresh: refreshReminderQuestions,
  clearAccount: clearReminderAccountState,
  retry: retryReminderAnswers,
  onLockChange: (listener) => onAppLockChange(() => listener()),
};

/**
 * Keeps the question reminder (GOO-585) on home's questions: a change of question rebuilds the
 * reminders, and so does every return to the foreground, which extends their four weeks, and a
 * change of the app lock, which hides or shows the question. An answer kept on the device because
 * it could not be sent is tried again on launch and on every return to the foreground. When the
 * signed-in account changes (sign out, deletion, another account), the last one's question
 * reminders, kept answers and question record are cleared before anything else is scheduled.
 */
export function useReminderQuestions(
  options: readonly PromptOption[],
  uid: string | null,
  deps: ReminderQuestionDeps = DEFAULT_DEPS,
): void {
  const questions = useMemo(() => options.map(reminderQuestionFrom), [options]);
  const keys = `${uid ?? ''}\n${questions.map((q) => q.key).join('\n')}`;
  const latest = useRef({ questions, deps, uid });
  latest.current = { questions, deps, uid };

  // Account changes: one seen here (a sign-out to no account), and one that happened while this
  // was unmounted or the app was not running, found against the account noted on the device.
  // After a clear, the reminders are rebuilt for whoever is signed in now.
  const seenUid = useRef(uid);
  useEffect(() => {
    const previous = seenUid.current;
    seenUid.current = uid;
    const { deps: current } = latest.current;
    const rebuild = () => latest.current.deps.refresh(latest.current.questions, latest.current.uid, true);
    if (previous !== null && uid === null) {
      void current.clearAccount().then(rebuild);
      return;
    }
    void current.noteAccount(uid, current.clearAccount).then((cleared) => (cleared ? rebuild() : undefined));
  }, [uid]);

  // Keyed by the questions' keys, not the array: home rebuilds its options on every render.
  const sentKeys = useRef<string | null>(null);
  useEffect(() => {
    if (sentKeys.current === keys) return;
    sentKeys.current = keys;
    void latest.current.deps.refresh(questions, uid);
  }, [keys, questions, uid]);

  useEffect(() => {
    const { deps: current } = latest.current;
    void current.retry();
    const app = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void latest.current.deps.retry();
      void latest.current.deps.refresh(latest.current.questions, latest.current.uid, true);
    });
    const lock = current.onLockChange(() => {
      void latest.current.deps.refresh(latest.current.questions, latest.current.uid, true);
    });
    return () => {
      app.remove();
      lock();
    };
  }, []);
}
