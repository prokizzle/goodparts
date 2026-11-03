import {
  buildPromptOptions,
  filterRecordAnswerablePrompts,
  findPromptById,
  pickPrompt,
  type GeneratedPrompt,
  type PromptOption,
  type PromptOptionSource,
} from './promptGenerator';
import type { ReflectSubjectRef } from '../../data/reflectSubject';
import { localDayNumber } from '../../utils/localDay';
import { GENERAL_QUESTIONS } from './seedQuestionPool';
import { EMPTY_SEED_HISTORY, pickSeedDaily, type SeedHistory } from './seedRotation';

/** The daily prompt when nothing could be generated, not even a general one: general question 0. */
export const DEFAULT_DAILY_PROMPT = GENERAL_QUESTIONS[0];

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
  /** `subjectsAnsweredToday(...)`: the parts and people the day's pick must not name again. */
  answeredToday: readonly ReflectSubjectRef[];
  /** `firstQuestionChoice(...)`: the starter question picked in onboarding, pinned as the day's pick. */
  firstQuestionId?: string | null;
  /** The seed questions already shown on this device (GOO-1115); absent reads as none. */
  seedHistory?: SeedHistory;
}

/**
 * The starter question chosen on onboarding's last step (GOO-1109), or null. It stands in for the
 * day's pick only until the first take: "Start with this question" opens `/prompt/daily`, so the
 * daily slot has to hold the chosen question, and after that first answer the pick rotates as usual.
 */
export function firstQuestionChoice(profile: { firstQuestionId?: string } | null, livedTakeCount: number): string | null {
  if (livedTakeCount > 0) return null;
  return profile?.firstQuestionId ?? null;
}

const subjectKey = (subject: ReflectSubjectRef) => `${subject.kind}:${subject.id}`;

/**
 * The parts and people answered today, which the day's pick retires until tomorrow (GOO-910):
 * the subject of every entry created since local midnight, and of every pending take, whatever
 * its day. The pending takes are what retire a card the moment its take stops, the way
 * withoutPendingTakePrompts retires a server prompt, rather than when processing ends; the entry
 * takes over once the take is saved and its card goes.
 *
 * Reads the store's entries, which hold the newest entries first and at least PAGE_SIZE of them
 * (loadEntries), so today's are there unless more than a page was recorded today. An entry with no
 * creation time cannot be placed in a day and retires nothing.
 */
export function subjectsAnsweredToday(input: {
  entries: readonly { createdAt?: Date; subject?: ReflectSubjectRef }[];
  pendingTakes: readonly { subject?: ReflectSubjectRef | null }[];
  localDay: number;
}): ReflectSubjectRef[] {
  const fromEntries = input.entries
    .filter((e) => e.createdAt !== undefined && localDayNumber(e.createdAt.getTime()) === input.localDay)
    .map((e) => e.subject);
  const fromTakes = input.pendingTakes.map((t) => t.subject);
  return [...fromEntries, ...fromTakes].filter((s): s is ReflectSubjectRef => !!s);
}

/**
 * The pool without the prompts naming a subject answered today. Applied to generatePrompts'
 * output, after it has decided whether the onboarding seed applies, so a user whose every part and
 * person is answered gets a general prompt (always in the pool) and never the seed again.
 */
function withoutAnsweredSubjects(
  generated: readonly GeneratedPrompt[],
  answered: readonly ReflectSubjectRef[],
): GeneratedPrompt[] {
  const retired = new Set(answered.map(subjectKey));
  return generated.filter((p) => !p.subject || !retired.has(subjectKey(p.subject)));
}

/**
 * Builds the home tab's prompt options, with the seed history after the day's pick. It runs once
 * for the whole app, in HomePromptOptionsProvider (useHomePromptOptionsSource), and home and the
 * prompt detail screen both read that one result, so a key resolves to the same option on both.
 *
 * The daily prompt, in order of precedence:
 * - the starter question chosen in onboarding, until the first take (an id saved by 1.0.2 or 1.0.3
 *   still resolves, findPromptById);
 * - while the pool holds the onboarding seed, the seed rotation (pickSeedDaily, GOO-1115):
 *   onboarding's first card on the first day, then a question not yet shown, from a set that turns
 *   by day;
 * - otherwise the pick from `generated` by `localDay` (pickPrompt), which does not depend on the
 *   pool's order: it changes at local midnight, when its subject is answered (`answeredToday`), when
 *   it leaves the pool, or when a prompt that outranks it joins (a new part or mention). A
 *   frequency change or a tie returned the other way round moves nothing.
 *
 * `seedHistory` comes back as the same object when the pick recorded nothing new.
 */
export function selectHomePrompts(input: HomePromptInput): { options: PromptOption[]; seedHistory: SeedHistory } {
  const history = input.seedHistory ?? EMPTY_SEED_HISTORY;
  const pool = withoutAnsweredSubjects(input.generated, input.answeredToday);
  const chosen = input.firstQuestionId ? findPromptById(pool, input.firstQuestionId) : undefined;
  // A chosen question is recorded in the seed history too, so it is not offered again too soon.
  const rotated = pickSeedDaily(pool, input.localDay, history, chosen);
  const day = rotated?.prompt ?? chosen ?? pickPrompt(pool, input.localDay);
  const options = buildPromptOptions(
    filterRecordAnswerablePrompts(input.serverPrompts),
    day ? { text: day.text, subject: day.subject } : { text: DEFAULT_DAILY_PROMPT, subject: null },
    input.firstSession,
  );
  return { options, seedHistory: rotated?.history ?? history };
}

/** selectHomePrompts' options alone, for a caller that keeps no seed history. */
export function selectHomePromptOptions(input: HomePromptInput): PromptOption[] {
  return selectHomePrompts(input).options;
}

/**
 * The options' whole content as one string (goodparts-bs5, PERF-02): every field of every option,
 * in order, including any field PromptOption gains later. The provider keeps its context value
 * while this is unchanged: the options are rebuilt on most store changes, and a new array each
 * time re-rendered home, the prompt screen and the widget publish with it. Options are plain data.
 * Two equal options built with their keys in a different order differ here, which costs one extra
 * render and never a missed change.
 */
export function promptOptionsSignature(options: readonly PromptOption[]): string {
  return JSON.stringify(options);
}

/**
 * A key for an option that, unlike its index, survives another prompt retiring. A server
 * prompt is keyed by its id, which always names the same text. A local prompt is keyed by a
 * slot, not a text: the part, person or entry it names, or `daily` for the subjectless daily
 * prompt. When the daily pick moves (see selectHomePromptOptions), `daily` names the new pick
 * and a subject key can stop resolving: it does as soon as a take on it starts. A screen that holds a key across renders, like the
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
 * That covers a server prompt, which the take's submit marks answered; the first-session lead
 * about the entry itself, which leaves home once the take's entry lands (it needs exactly one
 * entry); and the day's pick about a part or person, whose subject the take retires for the rest
 * of the local day (subjectsAnsweredToday, GOO-910). Only the subjectless daily prompt stays on
 * offer after a take, so a take never closes that one.
 */
export function answersOnce(option: PromptOption): boolean {
  return option.id !== null || option.subject !== null;
}

/** The option a key names in `options`, or null: a server prompt that has retired, or a local
 *  slot these options no longer hold. */
export function findPromptOption(options: readonly PromptOption[], key: string): PromptOption | null {
  return options.find((o) => promptOptionKey(o) === key) ?? null;
}
