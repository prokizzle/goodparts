/**
 * The open question home shows now: its last card, which the curiosity widget mirrors, when that
 * card is about a part (`openQuestionFor`). Set by useHomePromptOptions whenever its options
 * change; null until they are ready, and null for any other card. In memory only,
 * for screens inside the app that cannot reach the options' context, such as the trial reveal on
 * the record gate's upgrade screen (GOO-1150). Never published to a widget or notification.
 *
 * A tiny external store for useSyncExternalStore: `subscribeOpenQuestion` and
 * `currentOpenQuestion` (the snapshot). Listeners hear only real changes, so a sheet that is open
 * when home publishes or clears its question follows it.
 */
import type { PromptOption } from '../components/journal/promptOptions';

let current: string | null = null;
let listeners: ReadonlySet<() => void> = new Set();

/**
 * The open question a card may lend the reveal: only a prompt about a part. A prompt about a
 * person (subject `mention`, server `target_kind = 'person'`) names someone in the user's life,
 * and the reveal never shows third-party names. An untargeted prompt is left out too: the model
 * writes some of them, and no field marks one free of a name. Decided on the subject, not the
 * text, so a renamed or unlisted person cannot slip through.
 */
export function openQuestionFor(option: PromptOption | undefined): string | null {
  return option?.subject?.kind === 'part' ? option.text : null;
}

export function setOpenQuestion(text: string | null): void {
  if (text === current) return;
  current = text;
  // A snapshot of the set: a listener that unsubscribes while being told skips no one.
  for (const listener of listeners) listener();
}

/** Called after every change to the question. Returns the unsubscribe. */
export function subscribeOpenQuestion(listener: () => void): () => void {
  listeners = new Set([...listeners, listener]);
  return () => {
    listeners = new Set([...listeners].filter((l) => l !== listener));
  };
}

export function currentOpenQuestion(): string | null {
  return current;
}
