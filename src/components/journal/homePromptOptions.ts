import {
  buildPromptOptions,
  filterRecordAnswerablePrompts,
  pickPrompt,
  type GeneratedPrompt,
  type PromptOption,
  type PromptOptionSource,
} from './promptGenerator';

/** The daily prompt when nothing could be generated, not even a general one. */
export const DEFAULT_DAILY_PROMPT = "What's asking for your attention right now?";

type ServerPromptLike = PromptOptionSource & { type: string };

export interface HomePromptInput {
  /** Every server prompt, priority-ordered; the non-record-answerable types are dropped here. */
  serverPrompts: readonly ServerPromptLike[];
  /** `selectGeneratedPrompts` output: the pool the daily prompt is picked from. */
  generated: readonly GeneratedPrompt[];
  /** The local day number that rotates the daily pick. */
  localDay: number;
  /** `firstSessionPrompt(...)`'s result, promoted to the front when present. */
  firstSession: PromptOption | null;
}

/**
 * Builds the home tab's prompt options. It runs once for the whole app, in
 * HomePromptOptionsProvider (useHomePromptOptionsSource), and home and the prompt detail screen
 * both read that one result, so a key resolves to the same option on both. The input itself
 * moves: the daily prompt is picked from `generated` by `localDay`, so the pick changes when the
 * pool does (the onboarding seed arriving, a part or mention reload, a merge) and at local
 * midnight.
 */
export function selectHomePromptOptions(input: HomePromptInput): PromptOption[] {
  const day = pickPrompt(input.generated, input.localDay);
  return buildPromptOptions(
    filterRecordAnswerablePrompts(input.serverPrompts),
    day ? { text: day.text, subject: day.subject } : { text: DEFAULT_DAILY_PROMPT, subject: null },
    input.firstSession,
  );
}

/**
 * A key for an option that, unlike its index, survives another prompt retiring. A server
 * prompt is keyed by its id, which always names the same text. A local prompt is keyed by a
 * slot, not a text: the part, person or entry it names, or `daily` for the subjectless daily
 * prompt. When the daily pick moves (see selectHomePromptOptions), `daily` names the new pick
 * and a subject key can stop resolving. A screen that holds a key across renders, like the
 * prompt detail screen, must keep the local option it first resolved rather than resolve the key
 * again. It must also store that option with its key and drop it when the key changes, because
 * a route can give the same screen instance a new key. Dropped, not just ignored while the key
 * differs: a key the screen comes back to is then resolved again, not shown as it was before.
 */
export function promptOptionKey(option: PromptOption): string {
  if (option.id) return option.id;
  if (option.subject) return `${option.subject.kind}:${option.subject.id}`;
  return 'daily';
}

/**
 * True when one take answers `option` for good, so the prompt screen can say it was answered.
 * That covers a server prompt, which the take's submit marks answered, and the first-session
 * lead about the entry itself, which leaves home once the take's entry lands (it needs exactly
 * one entry). Home keeps offering every other local option (the day's pick, with or without a
 * part or mention), so a take never closes those.
 */
export function answersOnce(option: PromptOption): boolean {
  return option.id !== null || option.subject?.kind === 'entry';
}

/** The option a key names in `options`, or null: a server prompt that has retired, or a local
 *  slot these options no longer hold. */
export function findPromptOption(options: readonly PromptOption[], key: string): PromptOption | null {
  return options.find((o) => promptOptionKey(o) === key) ?? null;
}
