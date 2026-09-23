# Home Tab Redo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the GoodParts home tab lead with the insight and a list of prompt cards (each with Record, a provenance line and a detail screen), and move journal history to its own screen.

**Architecture:** Prompt selection moves out of `app/(tabs)/journal.tsx` into one pure function, so the home list and the detail screen always see the same options. Card copy and context depth come from pure `.ts` helpers (covered at 100%). Retiring an answered prompt moves into `RecordingProvider`, so any screen can start a prompted take. The existing feed moves to `app/history.tsx` unchanged, except that home keeps its own empty and error states and History's empty state offers no record action (Task 6).

**Tech Stack:** Expo SDK 57, expo-router, React Native, Zustand (`useJournalStore`), Jest + RNTL v14 (`render()` is async).

**Spec:** `apps/goodparts/docs/superpowers/specs/2026-09-23-home-tab-redo-design.md`

**Linear:** project "Home tab redo: insight + prompt list" (https://linear.app/feelingmindful/project/home-tab-redo-insight-prompt-list-66924ffc4a69), GOO-716 to GOO-723.

## Global Constraints

- Run everything from `apps/goodparts`. Jest enforces 100% coverage on `src/**/*.ts` only when it collects coverage. `npm run test:ci` (`jest --forceExit --coverage`, the command the required `ci` job runs) collects it, and plain `npm test` does not. Iterate with `npm test` or a focused `npx jest`, and run `npm run test:ci && npm run typecheck` before a task's commit.
- `react-test-renderer` is banned in `src/`. Use RNTL v14 and `await render(...)`.
- Style math and copy logic go in pure `.ts` helpers, not in `.tsx`.
- Do not add npm scripts or dependencies. `package.json` feeds the Expo fingerprint, and a change there cuts over-the-air updates to shipped builds.
- A prompt the text does not name must never show the part's name, IFS role label, description or summary before the user answers it (see `backend/worker/src/stages/suggest-prompts.ts`, the SYSTEM prompt).
- The `•••` "Stop asking this" menu appears only on server prompts (`id !== null`).
- Recording must always be reachable without a prompt ("Speak freely").
- Commit messages: `<type>: <description>` (feat, fix, refactor, test, docs, chore). One PR per task; each PR must pass `ci`.

## Review Focus

1. **Short names matching inside other words.** A part named "Al" must not count as named by "always". The name match is on whole words (Task 3 pins this).
2. **Opening a prompt that has since been answered or dismissed.** `/prompt/[key]` for a key no longer in the options shows "This question isn't open anymore" and points back to the home tab, not a crash or a blank screen (Task 7). The screen says "This prompt has been answered" only after a take for that prompt really recorded and stopped, from whichever screen started it (GOO-725).
3. **Starting a take on the detail screen, then leaving the screen before stopping.** The prompt still retires when the take stops (Task 4).
4. **The same prompt opened from two places.** The home card and the detail screen resolve the same key to the same option, including local prompts with `id: null` (Task 2 gives each option a stable key; both screens read their options from `useHomePromptOptions()`, which since GOO-725 returns the one app-wide instance that `HomePromptOptionsProvider` holds, mounted once in `app/_layout.tsx`).
5. **No insight and no server prompts (a brand-new user).** The home tab shows the daily prompt card, Speak freely and an empty Recent section, with no empty insight gap. Task 5 tests the daily card, Speak freely and the missing insight. Task 6 tests the empty Recent section, because the Recent strip does not exist until Task 6 builds it.

---

### Task 1 (GOO-716): Carry the subject through the daily prompt (bug fix)

The daily prompt that names a part or person currently reaches the card with `subject: null`, so a take answering it is not attached to that part.

**Files:**
- Modify: `src/components/journal/promptGenerator.ts` (`GeneratedPrompt`, `generatePrompts`, `buildPromptOptions`)
- Modify: `app/(tabs)/journal.tsx:198-202` (the `buildPromptOptions` call)
- Test: `src/components/journal/__tests__/promptGenerator.test.ts`

**Interfaces:**
- Produces: `GeneratedPrompt.subject: ReflectSubjectRef | null`
- Produces: `buildPromptOptions(serverPrompts, fallback: { text: string; subject: ReflectSubjectRef | null }, lead?)`

- [ ] **Step 1: Write the failing tests**

Add to `promptGenerator.test.ts`:

```ts
describe('generatePrompts subjects', () => {
  it('attaches the part or person a templated prompt names', () => {
    const out = generatePrompts(
      [{ id: 'p1', name: 'the Critic' }],
      [{ id: 'm1', name: 'Danielle' }],
    );
    expect(out.find((p) => p.id === 'part:p1')?.subject).toEqual({ kind: 'part', id: 'p1' });
    expect(out.find((p) => p.id === 'person:m1')?.subject).toEqual({ kind: 'mention', id: 'm1' });
  });

  it('gives seed and general prompts no subject (the seed names an archetype, not a part)', () => {
    const out = generatePrompts([], [], { firstPart: 'The Planner', focus: 'stress' });
    expect(out.every((p) => p.subject === null)).toBe(true);
  });
});

it('keeps the daily fallback’s subject so a take is stored against the part it names', () => {
  expect(
    buildPromptOptions([], { text: 'What is the Critic trying to protect you from?', subject: { kind: 'part', id: 'p1' } }),
  ).toEqual([
    { id: null, text: 'What is the Critic trying to protect you from?', subject: { kind: 'part', id: 'p1' } },
  ]);
});
```

Change the existing `buildPromptOptions` calls in this file from `'Daily reflection'` to `{ text: 'Daily reflection', subject: null }`. Update the existing `generatePrompts` `toEqual` expectations to include `subject` (part: `{ kind: 'part', id }`, person: `{ kind: 'mention', id }`, seed and general: `null`).

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx jest src/components/journal/__tests__/promptGenerator.test.ts`
Expected: FAIL (`subject` is undefined, and `buildPromptOptions` renders the object as the text).

- [ ] **Step 3: Implement**

In `promptGenerator.ts`:

```ts
export interface GeneratedPrompt {
  id: string;
  text: string;
  source: 'part' | 'person' | 'general';
  /** The part or person this prompt names, so a take answering it is stored against that
   *  record. Null for seed and general prompts: the seed names an onboarding archetype,
   *  which is never a real part. */
  subject: ReflectSubjectRef | null;
}
```

In `generatePrompts`, set `subject: { kind: 'part', id: p.id }` on part prompts, `subject: { kind: 'mention', id: m.id }` on person prompts, and `subject: null` on `seed:part`, `seed:focus:*` and `general:*`.

In `buildPromptOptions`, change the second parameter and the last element:

```ts
export function buildPromptOptions(
  serverPrompts: readonly PromptOptionSource[],
  fallback: { text: string; subject: ReflectSubjectRef | null },
  lead?: PromptOption | null,
): PromptOption[] {
  // ...unchanged `rest`...
  return [
    ...(lead ? [lead] : []),
    ...rest,
    { id: null, text: fallback.text, subject: fallback.subject },
  ];
}
```

Update the doc comment on `isSpecificPrompt`: the daily fallback is specific when it names a part or person, which is now correct.

In `app/(tabs)/journal.tsx`:

```ts
const promptOptions = buildPromptOptions(
  recordAnswerable,
  dayPrompt
    ? { text: dayPrompt.text, subject: dayPrompt.subject }
    : { text: "What's asking for your attention right now?", subject: null },
  firstSession,
);
```

- [ ] **Step 4: Run the tests and typecheck**

Run: `npx jest src/components/journal && npm run typecheck`
Expected: PASS. Fix any other `GeneratedPrompt` literal the typecheck flags by adding `subject`.

- [ ] **Step 5: Commit**

```bash
git add src/components/journal/promptGenerator.ts src/components/journal/__tests__/promptGenerator.test.ts "app/(tabs)/journal.tsx"
git commit -m "fix: store daily-prompt takes against the part or person they name"
```

---

### Task 2 (GOO-717): One source of prompt options, with stable keys

**Files:**
- Create: `src/components/journal/homePromptOptions.ts`
- Modify: `app/(tabs)/journal.tsx` (replace the inline option building, lines ~180-203)
- Test: `src/components/journal/__tests__/homePromptOptions.test.ts`

**Interfaces:**
- Consumes: `buildPromptOptions`, `filterRecordAnswerablePrompts`, `pickPrompt` (promptGenerator), `firstSessionPrompt` (firstSessionPrompt.ts)
- Produces:

```ts
export interface HomePromptInput {
  serverPrompts: readonly ServerPromptLike[];      // { id, type, text, targetKind, targetId }
  generated: readonly GeneratedPrompt[];            // selectGeneratedPrompts output
  localDay: number;
  firstSession: PromptOption | null;                // firstSessionPrompt(...) result
}
export const DEFAULT_DAILY_PROMPT = "What's asking for your attention right now?";
export function selectHomePromptOptions(input: HomePromptInput): PromptOption[];
export function promptOptionKey(option: PromptOption): string;
export function findPromptOption(options: readonly PromptOption[], key: string): PromptOption | null;
```

Key rule: a server prompt's key is its id; a local prompt with a subject is `${subject.kind}:${subject.id}`; the subjectless daily prompt is `daily`.

- [ ] **Step 1: Write the failing tests**

```ts
import { selectHomePromptOptions, promptOptionKey, findPromptOption, DEFAULT_DAILY_PROMPT } from '../homePromptOptions';

const server = [
  { id: 's1', type: 'gap_fill', text: 'When the meeting replays at 2am…', targetKind: 'part', targetId: 'p1' },
  { id: 's2', type: 'disambiguate', text: 'Same Sara?', targetKind: null, targetId: null },
];

describe('selectHomePromptOptions', () => {
  it('drops non-recordable types and ends with the daily prompt', () => {
    const out = selectHomePromptOptions({
      serverPrompts: server,
      generated: [{ id: 'part:p9', text: 'What is the Critic…?', source: 'part', subject: { kind: 'part', id: 'p9' } }],
      localDay: 0,
      firstSession: null,
    });
    expect(out.map((o) => o.id)).toEqual(['s1', null]);
    expect(out[1].subject).toEqual({ kind: 'part', id: 'p9' });
  });

  it('falls back to the default text when nothing was generated', () => {
    const out = selectHomePromptOptions({ serverPrompts: [], generated: [], localDay: 3, firstSession: null });
    expect(out).toEqual([{ id: null, text: DEFAULT_DAILY_PROMPT, subject: null }]);
  });
});

describe('promptOptionKey', () => {
  it('uses the server id, else the subject, else daily', () => {
    expect(promptOptionKey({ id: 's1', text: 'x', subject: null })).toBe('s1');
    expect(promptOptionKey({ id: null, text: 'x', subject: { kind: 'entry', id: 'e1' } })).toBe('entry:e1');
    expect(promptOptionKey({ id: null, text: 'x', subject: null })).toBe('daily');
  });
});

describe('findPromptOption', () => {
  it('returns the matching option or null once it has been retired', () => {
    const opts = [{ id: 's1', text: 'x', subject: null }];
    expect(findPromptOption(opts, 's1')).toBe(opts[0]);
    expect(findPromptOption(opts, 's9')).toBeNull();
  });
});
```

- [ ] **Step 2: Run and confirm they fail**

Run: `npx jest src/components/journal/__tests__/homePromptOptions.test.ts`
Expected: FAIL, "Cannot find module '../homePromptOptions'".

- [ ] **Step 3: Implement `homePromptOptions.ts`**

```ts
import {
  buildPromptOptions,
  filterRecordAnswerablePrompts,
  pickPrompt,
  type GeneratedPrompt,
  type PromptOption,
  type PromptOptionSource,
} from './promptGenerator';

export const DEFAULT_DAILY_PROMPT = "What's asking for your attention right now?";

type ServerPromptLike = PromptOptionSource & { type: string };

export interface HomePromptInput {
  serverPrompts: readonly ServerPromptLike[];
  generated: readonly GeneratedPrompt[];
  localDay: number;
  firstSession: PromptOption | null;
}

/** The home list and the prompt detail screen both read this, so a key resolves to the
 *  same option on either screen. */
export function selectHomePromptOptions(input: HomePromptInput): PromptOption[] {
  const day = pickPrompt(input.generated, input.localDay);
  return buildPromptOptions(
    filterRecordAnswerablePrompts(input.serverPrompts),
    day ? { text: day.text, subject: day.subject } : { text: DEFAULT_DAILY_PROMPT, subject: null },
    input.firstSession,
  );
}

export function promptOptionKey(option: PromptOption): string {
  if (option.id) return option.id;
  if (option.subject) return `${option.subject.kind}:${option.subject.id}`;
  return 'daily';
}

export function findPromptOption(options: readonly PromptOption[], key: string): PromptOption | null {
  return options.find((o) => promptOptionKey(o) === key) ?? null;
}
```

Check that `pickPrompt` is exported from `promptGenerator.ts` (it is used by `journal.tsx`). In `journal.tsx`, replace the `dayPrompt`, `recordAnswerable` and `buildPromptOptions` lines with one `selectHomePromptOptions` call. Keep `firstSessionPrompt` computed in the screen and pass `filterRecordAnswerablePrompts(serverPrompts)` to it as today.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx jest src/components/journal --coverage --collectCoverageFrom=src/components/journal/homePromptOptions.ts && npm run typecheck`
Expected: PASS, with `homePromptOptions.ts` at 100% coverage.

- [ ] **Step 5: Commit**

```bash
git add src/components/journal/homePromptOptions.ts src/components/journal/__tests__/homePromptOptions.test.ts "app/(tabs)/journal.tsx"
git commit -m "refactor: extract home prompt options behind a stable key"
```

---

### Task 3 (GOO-718): Card copy: provenance line and context level

> **Amended after the Task 3 review (GOO-718).** The interface, tests and Step 3 below match the
> shipped code.
> - `resolveSubjectInfo`'s `parts` element takes `frequency?: number`, like `mentions`. The store
>   holds `FSPart`/`FSMention` rows, whose `frequency` is optional, and the earlier
>   `frequency: number` failed typecheck (TS2345) for the callers in Tasks 5 and 7. A missing
>   count resolves to `frequency: null`.
> - `promptContextLevel` returns `quotes` for a server prompt (`id !== null`) about a part,
>   whatever its text says. The worker never names the part, but its own example "that watchful
>   voice" would match a part called "Watchful Voice". A server prompt about a person keeps the
>   text rule, since the worker may use a name.
> - Step 1 adds tests for both, plus the `entry` branch of `resolveSubjectInfo` and a loaded
>   mention with no count, so Step 4 reaches 100% coverage.

**Files:**
- Create: `src/components/journal/promptCardModel.ts`
- Test: `src/components/journal/__tests__/promptCardModel.test.ts`

**Interfaces:**
- Consumes: `PromptOption` (promptGenerator)
- Produces:

```ts
export interface PromptSubjectInfo { kind: 'part' | 'mention' | 'entry'; name: string | null; frequency: number | null }
export type PromptContextLevel = 'profile' | 'quotes' | 'none';
export function textNames(text: string, name: string | null): boolean;
export function promptContextLevel(option: PromptOption, info: PromptSubjectInfo | null): PromptContextLevel;
export function promptProvenanceLabel(option: PromptOption, info: PromptSubjectInfo | null): string;
export function resolveSubjectInfo(option: PromptOption, parts: readonly { id: string; name: string; frequency?: number }[], mentions: readonly { id: string; name: string; frequency?: number }[]): PromptSubjectInfo | null;
```

- [ ] **Step 1: Write the failing tests**

```ts
import type { FSMention, FSPart } from '../../../store/journalStore';
import { textNames, promptContextLevel, promptProvenanceLabel, resolveSubjectInfo } from '../promptCardModel';

const part = { kind: 'part' as const, name: 'the Critic', frequency: 4 };

// The worker's own GOOD example (suggest-prompts SYSTEM) reuses a descriptive phrase that a
// part can also be called. The worker never names the part, so the match is coincidence.
const watchfulPart = { kind: 'part' as const, name: 'Watchful Voice', frequency: 3 };
const watchfulServerPrompt = {
  id: 's1',
  text: 'What might soften if that watchful voice took a quiet break?',
  subject: { kind: 'part' as const, id: 'p1' },
};
const danielle = { kind: 'mention' as const, name: 'Danielle', frequency: 2 };
const danielleServerPrompt = {
  id: 's2',
  text: 'What is alive with Danielle this week?',
  subject: { kind: 'mention' as const, id: 'm1' },
};

describe('textNames', () => {
  it('matches the name as whole words, ignoring case', () => {
    expect(textNames('What is The Critic protecting?', 'the Critic')).toBe(true);
  });
  it('does not match a short name inside another word', () => {
    expect(textNames('You always hold back', 'Al')).toBe(false);
    expect(textNames('Part2 spoke up', 'Part')).toBe(false);
  });
  it('finds a later whole-word match after a partial one', () => {
    expect(textNames('Always, Al comes back', 'Al')).toBe(true);
  });
  it('treats regex characters in names literally', () => {
    expect(textNames('What does (Mom) want?', '(Mom)')).toBe(true);
  });
  it('is false for a missing or blank name', () => {
    expect(textNames('anything', null)).toBe(false);
    expect(textNames('anything', '  ')).toBe(false);
  });
});

describe('promptContextLevel', () => {
  it('is profile when the text names the subject', () => {
    expect(promptContextLevel({ id: null, text: 'What is the Critic protecting?', subject: { kind: 'part', id: 'p1' } }, part)).toBe('profile');
  });
  it('is quotes when the subject is not named (server prompts avoid the name)', () => {
    expect(promptContextLevel({ id: 's1', text: 'When the meeting replays at 2am…', subject: { kind: 'part', id: 'p1' } }, part)).toBe('quotes');
  });
  it('is quotes for a server prompt about a part, even when its words match the part name', () => {
    expect(textNames(watchfulServerPrompt.text, watchfulPart.name)).toBe(true);
    expect(promptContextLevel(watchfulServerPrompt, watchfulPart)).toBe('quotes');
  });
  it('keeps the text rule for a server prompt about a person, whom the worker may name', () => {
    expect(promptContextLevel(danielleServerPrompt, danielle)).toBe('profile');
  });
  it('is quotes for an entry subject', () => {
    expect(promptContextLevel({ id: null, text: 'What more is there?', subject: { kind: 'entry', id: 'e1' } }, { kind: 'entry', name: null, frequency: null })).toBe('quotes');
  });
  it('is none with no subject', () => {
    expect(promptContextLevel({ id: null, text: 'Daily', subject: null }, null)).toBe('none');
  });
});

describe('promptProvenanceLabel', () => {
  it('names a named part with its count', () => {
    expect(promptProvenanceLabel({ id: null, text: 'What is the Critic protecting?', subject: { kind: 'part', id: 'p1' } }, part)).toBe('The Critic · came up 4 times');
  });
  it('never names a part the text does not name', () => {
    expect(promptProvenanceLabel({ id: 's1', text: 'When the meeting replays…', subject: { kind: 'part', id: 'p1' } }, part)).toBe('From your recent entries');
  });
  it('never names a server prompt’s part, even when its words match the name', () => {
    expect(promptProvenanceLabel(watchfulServerPrompt, watchfulPart)).toBe('From your recent entries');
  });
  it('labels a server prompt that names its person', () => {
    expect(promptProvenanceLabel(danielleServerPrompt, danielle)).toBe('About Danielle');
  });
  it('labels a named person', () => {
    expect(promptProvenanceLabel({ id: null, text: 'What is alive with Danielle?', subject: { kind: 'mention', id: 'm1' } }, { kind: 'mention', name: 'Danielle', frequency: 2 })).toBe('About Danielle');
  });
  it('labels the first-session entry prompt', () => {
    expect(promptProvenanceLabel({ id: null, text: 'What more is there?', subject: { kind: 'entry', id: 'e1' } }, { kind: 'entry', name: null, frequency: null })).toBe('From your first entry');
  });
  it('labels a subjectless server prompt and the daily prompt', () => {
    expect(promptProvenanceLabel({ id: 's9', text: 'x', subject: null }, null)).toBe('Something new to explore');
    expect(promptProvenanceLabel({ id: null, text: 'x', subject: null }, null)).toBe("Today's question");
  });
  it('drops the count when it is unknown or 1', () => {
    expect(promptProvenanceLabel({ id: null, text: 'the Critic?', subject: { kind: 'part', id: 'p1' } }, { ...part, frequency: 1 })).toBe('The Critic');
    expect(promptProvenanceLabel({ id: null, text: 'the Critic?', subject: { kind: 'part', id: 'p1' } }, { ...part, frequency: null })).toBe('The Critic');
  });
});

describe('resolveSubjectInfo', () => {
  it('looks the subject up by kind', () => {
    const opt = { id: null, text: 'x', subject: { kind: 'part' as const, id: 'p1' } };
    expect(resolveSubjectInfo(opt, [{ id: 'p1', name: 'the Critic', frequency: 4 }], [])).toEqual(part);
  });
  it('returns name null when the record is not loaded, and null with no subject', () => {
    expect(resolveSubjectInfo({ id: null, text: 'x', subject: { kind: 'mention', id: 'm9' } }, [], [])).toEqual({ kind: 'mention', name: null, frequency: null });
    expect(resolveSubjectInfo({ id: null, text: 'x', subject: null }, [], [])).toBeNull();
  });
  it('returns frequency null for a loaded mention that has no count', () => {
    const opt = { id: null, text: 'x', subject: { kind: 'mention' as const, id: 'm1' } };
    expect(resolveSubjectInfo(opt, [], [{ id: 'm1', name: 'Danielle' }])).toEqual({ kind: 'mention', name: 'Danielle', frequency: null });
  });
  it('takes the store rows as they are, and a loaded part with no count resolves to frequency null', () => {
    // FSPart and FSMention are what useJournalStore holds; both declare frequency optional.
    const parts: FSPart[] = [{ id: 'p1', name: 'the Critic', canonicalName: 'the critic', roleCategory: 'manager' }];
    const mentions: FSMention[] = [];
    const opt = { id: null, text: 'x', subject: { kind: 'part' as const, id: 'p1' } };
    expect(resolveSubjectInfo(opt, parts, mentions)).toEqual({ kind: 'part', name: 'the Critic', frequency: null });
  });
  it('describes an entry subject without looking anything up', () => {
    const opt = { id: null, text: 'x', subject: { kind: 'entry' as const, id: 'e1' } };
    expect(resolveSubjectInfo(opt, [{ id: 'e1', name: 'not an entry', frequency: 9 }], [])).toEqual({ kind: 'entry', name: null, frequency: null });
  });
});
```

- [ ] **Step 2: Run and confirm they fail**

Run: `npx jest src/components/journal/__tests__/promptCardModel.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `promptCardModel.ts`**

```ts
import type { PromptOption } from './promptGenerator';

export interface PromptSubjectInfo {
  kind: 'part' | 'mention' | 'entry';
  name: string | null;
  frequency: number | null;
}

export type PromptContextLevel = 'profile' | 'quotes' | 'none';

/** A letter (any cased script) or digit. Not a regex: Hermes support for lookbehind and
 *  \p{…} escapes is not something to bet a render on. */
const isWordChar = (ch: string | undefined): boolean =>
  !!ch && (ch.toLowerCase() !== ch.toUpperCase() || (ch >= '0' && ch <= '9'));

/** Whether the prompt text names the subject. Whole words only, so "Al" is not found in
 *  "always"; a name with punctuation like "(Mom)" still matches. */
export function textNames(text: string, name: string | null): boolean {
  const n = name?.trim().toLowerCase();
  if (!n) return false;
  const hay = text.toLowerCase();
  for (let i = hay.indexOf(n); i !== -1; i = hay.indexOf(n, i + 1)) {
    if (!isWordChar(hay[i - 1]) && !isWordChar(hay[i + n.length])) return true;
  }
  return false;
}

/** How much context the detail screen may show. A prompt the text does not name must not
 *  show the part's profile: server prompts avoid the name on purpose so the answer is not
 *  steered by what the system already believes (worker suggest-prompts SYSTEM).
 *
 *  A server prompt (`id !== null`) about a part is therefore always `quotes`. The worker
 *  never names the part, but it does anchor the question in the part's felt quality, and
 *  part names come from the same words: its own example "that watchful voice" would match a
 *  part called "Watchful Voice". Such a match is coincidence, not the prompt naming the part.
 *  A server prompt about a person keeps the text rule, because the worker may use the name. */
export function promptContextLevel(option: PromptOption, info: PromptSubjectInfo | null): PromptContextLevel {
  if (!option.subject) return 'none';
  if (option.subject.kind === 'part' && option.id !== null) return 'quotes';
  if (option.subject.kind !== 'entry' && info && textNames(option.text, info.name)) return 'profile';
  return 'quotes';
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The line under a prompt card's headline saying where the prompt comes from. It names
 *  the subject only when the prompt text already does (see promptContextLevel). */
export function promptProvenanceLabel(option: PromptOption, info: PromptSubjectInfo | null): string {
  if (!option.subject) return option.id ? 'Something new to explore' : "Today's question";
  if (option.subject.kind === 'entry') return 'From your first entry';
  if (promptContextLevel(option, info) !== 'profile' || !info?.name) return 'From your recent entries';
  const name = capitalize(info.name.trim());
  if (option.subject.kind === 'mention') return `About ${name}`;
  return info.frequency && info.frequency > 1 ? `${name} · came up ${info.frequency} times` : name;
}

/** The loaded name and count for a prompt's subject. A record that is not loaded yields
 *  `name: null`, which labels the card generically. An `insight` subject (never on a
 *  prompt option) is looked up among mentions, finds nothing, and falls back the same way.
 *  `frequency` is optional on both lists because the store's rows (FSPart, FSMention)
 *  declare it so; a missing count resolves to `null`. */
export function resolveSubjectInfo(
  option: PromptOption,
  parts: readonly { id: string; name: string; frequency?: number }[],
  mentions: readonly { id: string; name: string; frequency?: number }[],
): PromptSubjectInfo | null {
  const s = option.subject;
  if (!s) return null;
  if (s.kind === 'entry') return { kind: 'entry', name: null, frequency: null };
  const kind = s.kind === 'part' ? 'part' : 'mention';
  const hit = (kind === 'part' ? parts : mentions).find((r) => r.id === s.id);
  return { kind, name: hit?.name ?? null, frequency: hit?.frequency ?? null };
}
```

`ReflectSubjectKind` also includes `insight`. A prompt option never carries one, and `resolveSubjectInfo` maps any non-part, non-entry kind to `mention` lookup, which returns `name: null`, so the label falls back safely.

- [ ] **Step 4: Run tests, confirm 100% coverage of the file**

Run: `npx jest src/components/journal/__tests__/promptCardModel.test.ts --coverage --collectCoverageFrom=src/components/journal/promptCardModel.ts`
Expected: PASS, 100% on all four metrics.

- [ ] **Step 5: Commit**

```bash
git add src/components/journal/promptCardModel.ts src/components/journal/__tests__/promptCardModel.test.ts
git commit -m "feat: add prompt card provenance and context-level rules"
```

---

### Task 4 (GOO-719): Retire answered prompts in RecordingProvider

Today `journal.tsx` retires the answered server prompt when `recording` flips from true to false. A take started on the detail screen would never retire if the user left that screen. Move the rule into the provider, which lives for the whole app.

**Files:**
- Create: `src/components/recording/promptRetirement.ts` (pure transition rule)
- Modify: `src/components/recording/RecordingProvider.tsx` (`beginRecord` records the prompt id; an effect retires on a real stop)
- Modify: `app/(tabs)/journal.tsx` (delete `activePromptIdRef`, `wasRecordingRef` and the retire effect, lines ~262-285)
- Test: `src/components/recording/__tests__/promptRetirement.test.ts`

**Interfaces:**
- Produces: `promptToRetire(prev: { wasRecording: boolean; promptId: string | null }, recording: boolean): string | null`

- [ ] **Step 1: Write the failing test**

```ts
import { promptToRetire } from '../promptRetirement';

describe('promptToRetire', () => {
  it('retires the prompt on a real stop', () => {
    expect(promptToRetire({ wasRecording: true, promptId: 's1' }, false)).toBe('s1');
  });
  it('does nothing on a failed start (recording never flipped true)', () => {
    expect(promptToRetire({ wasRecording: false, promptId: 's1' }, false)).toBeNull();
  });
  it('does nothing while still recording, or for a free or local take', () => {
    expect(promptToRetire({ wasRecording: true, promptId: 's1' }, true)).toBeNull();
    expect(promptToRetire({ wasRecording: true, promptId: null }, false)).toBeNull();
  });
});
```

- [ ] **Step 2: Run and confirm it fails**

Run: `npx jest src/components/recording/__tests__/promptRetirement.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

`promptRetirement.ts`:

```ts
/** The server prompt to retire after this render, or null. Only a real stop counts: a
 *  failed start never flips `recording` true, so the prompt on screen is not consumed
 *  (GOO-318). Local prompts carry a null id and have nothing to retire. */
export function promptToRetire(
  prev: { wasRecording: boolean; promptId: string | null },
  recording: boolean,
): string | null {
  return prev.wasRecording && !recording ? prev.promptId : null;
}
```

In `RecordingProvider.tsx`, add `const activePromptIdRef = useRef<string | null>(null)` and `const wasRecordingRef = useRef(false)`. Inside `beginRecord`, set `activePromptIdRef.current = promptId` only on the path that actually dispatches a start (after the trial and consent gates; the consent handlers that start a held take must set it as well). Then add:

```ts
const retireServerPrompt = useJournalStore((s) => s.retireServerPrompt);
useEffect(() => {
  const id = promptToRetire({ wasRecording: wasRecordingRef.current, promptId: activePromptIdRef.current }, recording);
  if (id) retireServerPrompt(id);
  if (!recording && wasRecordingRef.current) activePromptIdRef.current = null;
  wasRecordingRef.current = recording;
}, [recording, retireServerPrompt]);
```

Delete the equivalent refs and effect from `journal.tsx`. Keep `recordingIsFreeRef` there until Task 5 removes the pager.

- [ ] **Step 4: Run the recording and journal suites**

Run: `npx jest src/components/recording src/components/journal && npm run typecheck`
Expected: PASS. If `JournalTabScreen.test.tsx` asserted retirement, move that assertion to a provider test that starts and stops a take through `useRecording().beginRecord('s1')` and expects `retireServerPrompt` to be called with `'s1'`.

- [ ] **Step 5: Commit**

```bash
git add src/components/recording "app/(tabs)/journal.tsx"
git commit -m "refactor: retire answered prompts in RecordingProvider"
```

---

### Task 5 (GOO-720): Home layout: insight first, prompt card list, Speak freely

> **Amended after the Task 3 review (GOO-718).** The text below already carries these changes.
> - **Store rows:** `PromptCardListProps.parts`/`mentions` are the store's rows (`FSPart`,
>   `FSMention`), not model `Part`/`Mention`. `useJournalStore((s) => s.parts)` is `FSPart[]`
>   with an optional `frequency`, and passing it to a `Part[]` prop is TS2322. Task 3 widened
>   `resolveSubjectInfo` to accept it, and the test fixture no longer hides this behind `as never`.
> - **Mic permission:** removing `RecordHeroCard` also removes the home tab's only
>   `MicrophoneAccess`, the one control that requests mic permission
>   (`usePermissions().refresh` only re-reads the status), and the `RecordHeroFooter` that shows
>   `useRecording()`'s `error`/`hint`. Step 4 renders both on home, Speak freely gets a
>   `disabled` prop, and Step 5 tests the no-permission state. The earlier line "the first
>   card's Record button calls `refreshPermission` the way `RecordHeroCard` did" is withdrawn:
>   `RecordHeroCard` never did that, and a disabled button cannot run a handler.
> - **No detail links yet:** `onOpen` is optional and `journal.tsx` passes none, so a card's
>   headline is plain text until Task 7 creates `/prompt/[key]` and wires `onOpen`. Every merge
>   ships over the air, so no merged state may link to a missing route.
> - **Speak freely during a take:** Speak freely is also disabled while `takeInFlight`, and the
>   `onRecordOption` guard returns during a take. While recording, `beginRecord` is a stop
>   toggle (`RecordingProvider.tsx`, `if (recording) { void handleMic(null); … }`), so an
>   enabled Speak freely would end the take. The old home hid it while
>   `recording || takeInFlight` (`RecordHeroCard.tsx:55`). `RecordingSheet` owns stop.
> - **No Recent section yet:** Review Focus #5's new-user case includes an empty Recent section,
>   but the Recent strip does not exist until Task 6 builds it. Step 5 tests the rest of that
>   state (the daily card, Speak freely, no insight), and Task 6 tests the empty Recent section.

> **Amended after the Task 5 review (GOO-720).** The text below already carries these changes.
> - **Card order:** the headline comes first, with the `•••` menu at the trailing edge of its
>   row, then the provenance line, then Record. The spec's "Prompt card" says "Prompt text as
>   the headline. A provenance line under it".
> - **The status sits under the control that raised it:** a start can fail without opening the
>   RecordingSheet (the voice model still preparing, a consent save error, a start failure). The
>   error or hint is then the only feedback. One slot above the list would be off screen when
>   the user presses a lower card's Record. `MicrophoneAccess` stays alone above the list. One
>   `RecordHeroFooter` renders, in one of three places: in the tapped card, under Speak freely,
>   or above the list (`recordStatusPlacement.ts`).
> - **The insight is larger:** the spec shows it "larger and first". `InsightBriefCard` gets a
>   28/32 title, 3 title lines and 5 body lines, and the label "Open insight: …", since the
>   "Today's brief" heading is gone.

**Files:**
- Create: `src/components/journal/promptCards/PromptCard.tsx`
- Create: `src/components/journal/promptCards/PromptCardList.tsx`
- Create: `src/components/journal/promptCards/PromptCard.styles.ts`
- Create: `src/components/journal/SpeakFreelyRow.tsx`
- Create: `src/components/journal/recordStatusPlacement.ts`
- Modify: `app/(tabs)/journal.tsx` (list header order; drop `RecordHeroCard` pager props)
- Modify: `src/components/journal/InsightBriefCard.tsx` and `InsightBriefCard.styles.ts` (larger title, longer clamps, "Open insight" label)
- Modify: `src/components/journal/recordHero/RecordHeroFooter.tsx` (doc comment only)
- Modify: `src/components/journal/index.ts` (exports)
- Test: `src/components/journal/__tests__/PromptCardList.test.tsx`, `src/components/journal/__tests__/recordStatusPlacement.test.ts`, `src/components/journal/__tests__/InsightBriefCard.test.tsx`; update `JournalTabScreen.test.tsx` and `InsightBriefCard.styles.test.ts`

**Interfaces:**
- Consumes: `selectHomePromptOptions`, `promptOptionKey` (Task 2); `resolveSubjectInfo`, `promptProvenanceLabel` (Task 3); `ContentMenu` (existing, for "Stop asking this"); `MicrophoneAccess` (existing, `src/components/permissions/MicrophoneAccess.tsx`) and `RecordHeroFooter` (existing, `src/components/journal/recordHero/RecordHeroFooter.tsx`), both moved onto home from `RecordHeroCard`
- Produces:

```tsx
import type { ReactNode } from 'react';
import type { FSMention, FSPart } from '../../../store/journalStore';

/** The recording flow's status and the key of the card whose Record raised it. */
interface PromptCardRecordStatus {
  key: string;
  node: ReactNode;
}

interface PromptCardListProps {
  options: readonly PromptOption[];
  // The store's rows, exactly as journal.tsx reads them (not model Part/Mention: TS2322).
  parts: readonly FSPart[];
  mentions: readonly FSMention[];
  recordDisabled: boolean;
  takeInFlight: boolean;
  onRecord: (option: PromptOption) => void;
  // Optional until Task 7 adds /prompt/[key]. Absent: the headline is plain text.
  onOpen?: (key: string) => void;
  onDismiss: (promptId: string) => void;
  // Rendered under the Record of the card with this key, and in no other card.
  recordStatus?: PromptCardRecordStatus;
}
```

```ts
// src/components/journal/recordStatusPlacement.ts
export const SPEAK_FREELY_KEY = 'speak-freely';
export type RecordStatusPlacement =
  | { at: 'hidden' }
  | { at: 'aboveList' }
  | { at: 'speakFreely' }
  | { at: 'card'; key: string };
export function recordStatusPlacement(
  lastTapKey: string | null,
  options: readonly PromptOption[],
  grantRowShown: boolean,
): RecordStatusPlacement;
```

- [ ] **Step 1: Write the failing component test**

```tsx
import { render, screen, fireEvent } from '@testing-library/react-native';
import type { FSPart } from '../../../store/journalStore';
import { PromptCardList } from '../promptCards/PromptCardList';

const options = [
  { id: 's1', text: 'When the meeting replays at 2am, what does that voice say?', subject: { kind: 'part' as const, id: 'p1' } },
  { id: null, text: 'What is the Critic trying to protect you from?', subject: { kind: 'part' as const, id: 'p2' } },
];
// Typed as the store's rows with no cast, so `npm run typecheck` checks the prop against
// what journal.tsx actually passes.
const parts: FSPart[] = [
  { id: 'p1', name: 'the Worrier', canonicalName: 'the worrier', roleCategory: 'manager', frequency: 3 },
  { id: 'p2', name: 'the Critic', canonicalName: 'the critic', roleCategory: 'manager', frequency: 4 },
];

it('renders one card per prompt with provenance, and never names an unnamed part', async () => {
  await render(<PromptCardList options={options} parts={parts} mentions={[]} recordDisabled={false} takeInFlight={false} onRecord={jest.fn()} onOpen={jest.fn()} onDismiss={jest.fn()} />);
  expect(screen.getByText('From your recent entries')).toBeTruthy();
  expect(screen.getByText('The Critic · came up 4 times')).toBeTruthy();
  expect(screen.queryByText(/Worrier/)).toBeNull();
});

it('records against the tapped card and opens detail by key', async () => {
  const onRecord = jest.fn();
  const onOpen = jest.fn();
  await render(<PromptCardList options={options} parts={parts} mentions={[]} recordDisabled={false} takeInFlight={false} onRecord={onRecord} onOpen={onOpen} onDismiss={jest.fn()} />);
  fireEvent.press(screen.getAllByRole('button', { name: /Record/ })[1]);
  expect(onRecord).toHaveBeenCalledWith(options[1]);
  fireEvent.press(screen.getByText(options[0].text));
  expect(onOpen).toHaveBeenCalledWith('s1');
});

it('shows the headline as plain text when there is nowhere to open yet', async () => {
  await render(<PromptCardList options={options} parts={parts} mentions={[]} recordDisabled={false} takeInFlight={false} onRecord={jest.fn()} onDismiss={jest.fn()} />);
  expect(screen.getByText(options[0].text)).toBeTruthy();
  expect(screen.queryByRole('button', { name: options[0].text })).toBeNull();
});

it('offers Stop asking this only on server prompts', async () => {
  await render(<PromptCardList options={options} parts={parts} mentions={[]} recordDisabled={false} takeInFlight={false} onRecord={jest.fn()} onOpen={jest.fn()} onDismiss={jest.fn()} />);
  expect(screen.getAllByLabelText('More options')).toHaveLength(1);
});
```

Match the `More options` label to the one `ContentMenu` already uses (check `src/components/ContentMenu.tsx` and use its exact label).

Add these cases as well:
- `PromptCardList.test.tsx`: a card's headline renders before its provenance line, which renders before its Record. The spec's "Prompt card" gives that order: "Prompt text as the headline. A provenance line under it". A server prompt's menu sits in the headline's row, not in a row above it. A `recordStatus` that names the second card's key renders once, inside that card after its Record, and in no other card. A `recordStatus` whose key no card holds renders nowhere.
- `recordStatusPlacement.test.ts` covers five cases:
  - Before any home tap, the status goes above the list.
  - After a tap, it goes into the card with that key, for a server key and for a `part:` key, while that card is in `options`.
  - After `SPEAK_FREELY_KEY`, it goes under Speak freely.
  - Once the tapped card has left `options`, it goes back above the list.
  - While the grant row shows, it is hidden, whatever the last tap was.
- `InsightBriefCard.test.tsx`: the card's button is named `Open insight: <title>` and opens the insight, and nothing is named after "today's brief". The title clamps at 3 lines and the body at 5. `InsightBriefCard.styles.test.ts` pins the title at `Typography.title`'s 28/32, including at text scale 1.3.

- [ ] **Step 2: Run and confirm it fails**

Run: `npx jest src/components/journal/__tests__/PromptCardList.test.tsx src/components/journal/__tests__/recordStatusPlacement.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the cards**

`PromptCard.tsx` renders its rows inside a `PressableSurface` with ordinary padding (no empty row above the question), in this order:
1. **The headline row.** The prompt text is the headline. For `option.id !== null`, the `ContentMenu` sits at the row's trailing edge, top-aligned so the `•••` sits on the headline's first line. It has one action, "Stop asking this", which calls `onDismiss(option.id)`. When `onOpen` is given, the headline is a `Pressable` (`accessibilityRole="button"`, `accessibilityHint="Opens where this question comes from"`) that calls `onOpen(promptOptionKey(option))`. When `onOpen` is absent, the headline is the same text as a plain `Text`, with no role and no hint, so nothing on the card points at a screen that does not exist yet. A server prompt's card and a local prompt's card start their questions at the same height.
2. **The provenance line** (`type.microWide`, `colors.textSecondary`), under the headline, as the spec orders them.
3. **A compact Record button** (`accessibilityLabel={`Record: ${option.text}`}`), disabled when `recordDisabled || takeInFlight`. The optional `recordStatus` node renders under it.

Give the `PressableSurface` no `onPress` in either case: it then renders a plain `View`, and the headline, the menu and Record stay the card's only controls. Put spacing and colour choices in `PromptCard.styles.ts` using `makeStyles(colors, type)`, the same pattern as `InsightBriefCard.styles.ts`.

`PromptCardList.tsx` maps options to `PromptCard`, computing `resolveSubjectInfo(option, parts, mentions)` and `promptProvenanceLabel(option, info)` for each, keyed by `promptOptionKey(option)`. It passes `recordStatus.node` only to the card whose `promptOptionKey` equals `recordStatus.key`.

`recordStatusPlacement.ts` says where home shows the recording flow's error and hint:
- `hidden` while the grant row shows;
- `speakFreely` after a tap with `SPEAK_FREELY_KEY`;
- `card` with the key, while a card with that key is in `options`;
- `aboveList` otherwise: there has been no home tap, or the tapped card has left the list.

`SPEAK_FREELY_KEY` is `'speak-freely'`. No option key can equal it: a server id is a uuid, and a local key is `daily` or `<kind>:<id>`.

`SpeakFreelyRow.tsx`: a single row "Or just speak freely" with a mic glyph, calling `onRecord(null)`. It takes a `disabled` prop, which it passes to its `Pressable` (that also sets `accessibilityState.disabled`). journal.tsx passes it `!allGranted || takeInFlight`, so it stays disabled until the mic is granted and while a take is live. During a take `beginRecord` is a stop toggle, so an enabled row would end the take; `RecordingSheet` owns stop.

`InsightBriefCard`: the spec shows the insight "larger and first", and larger means larger than the card shows today. Home is the card's only user, so change it directly, with no variant:
- The title takes `Typography.title`'s metrics (28/32, the `title` serif), replacing the off-scale 21/25. Like the old size, it stays fixed at any text scale, so it stays under the greeting's 36pt.
- The title clamps at 3 lines instead of 2, and the body at 5 instead of 3.
- `accessibilityLabel` becomes `Open insight: ${insight.title}`, because this task removes the "Today's brief" heading that the old label named.

Nothing else in the card changes.

- [ ] **Step 4: Rewire `journal.tsx`'s list header**

Order: `JournalGreeting`, `MergeCandidateBanner`, insight (`InsightBriefCard`, no "Today's brief" section head; keep "See all" as a small link under it), the grant row (or the status when it falls back above the list, below), `PromptCardList`, dismiss `InlineError`, `SpeakFreelyRow` (with the status under it after a free take), `OfflineBanner`. The recording state (elapsed time, stop) no longer lives in a home card: `RecordingSheet` already shows a live take on every screen, so remove `RecordHeroCard` from the home tab. Remove the `listRef.scrollToOffset` on start. Read `takeInFlight` from `useRecording()` alongside `recording`. `beginRecord` becomes:

```ts
const onRecordOption = (option: PromptOption | null) => {
  // Home never stops a take: every control that calls this is disabled while one is in
  // flight, and beginRecordCtx is a stop toggle while recording. RecordingSheet owns stop.
  if (!allGranted || takeInFlight) return;
  setLastRecordTap(option ? promptOptionKey(option) : SPEAK_FREELY_KEY);
  beginRecordCtx(option?.id ?? null, { promptText: option?.text, subject: option?.subject ?? null });
};
```

The empty journal's own record prompt starts a free take through `onRecordOption(null)` too. It is a button only when `allGranted && !takeInFlight`. Otherwise it is plain text, since home never stops a take.

Render `PromptCardList` with no `onOpen`, since every merge ships over the air and the route does not exist yet. Task 7 passes `onOpen` when it creates `/prompt/[key]`.

Keep the permission prompt and the recording status on home. `RecordHeroCard` held the tab's only mic-permission request and the only place `useRecording()`'s `error` and `hint` were shown, and `RecordingSheet` shows neither. A start can fail without opening the sheet: the voice model is still preparing, a consent save fails, or the start itself fails. The status is then the only feedback, so it goes under the control that raised it. One slot above the list would not work, because the cards can push it off screen. Split `RecordHeroCard`'s switch (its `recordDisabled && !recording` branch) like this:

```tsx
// The key of home's last record tap. Cleared when home loses focus: a take started on
// another screen is not this tap's.
const [lastRecordTap, setLastRecordTap] = useState<string | null>(null);
useEffect(() => {
  if (!isFocused) setLastRecordTap(null);
}, [isFocused]);
const showGrantRow = !allGranted && !recording;
const statusAt = recordStatusPlacement(lastRecordTap, promptOptions, showGrantRow);
const recordStatus = <RecordHeroFooter error={error} hint={hint} />;

// Directly above PromptCardList (below the insight):
{showGrantRow
  ? <MicrophoneAccess onGranted={refreshPermission} />
  : statusAt.at === 'aboveList' && recordStatus}
// On PromptCardList:
recordStatus={statusAt.at === 'card' ? { key: statusAt.key, node: recordStatus } : undefined}
// Directly under SpeakFreelyRow:
{statusAt.at === 'speakFreely' && recordStatus}
```

- `MicrophoneAccess` calls `AudioModule.requestRecordingPermissionsAsync()`, or `Linking.openSettings()` once the OS stops asking. It renders nothing while `allGranted` is `null` (still checking), and it calls `onGranted` when access arrives.
- The grant row goes above the list on its own. It explains why the Record buttons below it are disabled, so it has to come before them. While it shows, no status renders anywhere. It stands in for the status, as it did in the old record card.
- Otherwise exactly one `RecordHeroFooter` renders, in one of three places:
  - inside the tapped card, under its Record;
  - directly under `SpeakFreelyRow`, after a free take from Speak freely or the empty-journal prompt;
  - above the list, when there has been no home tap since home was last focused, or when the tapped card has left the list (retired, or answered from another screen).
- The footer announces its error as an alert (`accessibilityLiveRegion`). A denial mid-flow (`error === 'Microphone permission denied'`) shows `MicrophoneAccess` again through the footer, wherever the footer is.
- Pass `recordDisabled={!allGranted}` and `takeInFlight={takeInFlight}` to `PromptCardList`, and `disabled={!allGranted || takeInFlight}` to `SpeakFreelyRow`. Keep the `if (!allGranted || takeInFlight) return;` guard in `onRecordOption` as a backstop that matches those disabled states.
- `RecordHeroFooter` stays in use after this task. Its doc comment now says it sits under the control that raised it. Task 8 deletes the pager files and keeps `recordHero/RecordHeroFooter.tsx`.

- [ ] **Step 5: Update `JournalTabScreen.test.tsx`**

Replace pager assertions (page dots, swipe) with: the insight renders before the first prompt card; each record-answerable prompt renders a card; "Or just speak freely" starts a take with `promptId` null. Add the Review Focus case: with no insight and no server prompts, the screen shows the daily prompt card and Speak freely, and no insight container (`queryByLabelText(/Open insight/)` is null). Do not assert anything about a Recent section here: it does not exist yet, and Task 6 tests the empty one.

Replace the `RecordHeroCard`-based mic cases ("keeps the journal mounted with capture disabled when mic access is %s") with a no-permission case. Mock `MicrophoneAccess` with a stub that records its props, and add `PromptCardList`, `SpeakFreelyRow` and `RecordHeroFooter` to the `jest.mock('../index', …)` stubs if journal.tsx imports them through `src/components/journal/index.ts`.
- **`allGranted === false`, not recording:** `MicrophoneAccess` renders and its `onGranted` is `mockRefreshPermission`. Every prompt card's Record button and Speak freely are disabled, pressing them does not call `beginRecord`, and `RecordHeroFooter` is not rendered.
- **`allGranted === null`:** the same buttons are disabled. `MicrophoneAccess`'s own guard keeps it blank, so only assert that it received `onGranted`.
- **After a rerender with `allGranted === true`:** `MicrophoneAccess` is gone, `RecordHeroFooter` receives `error` and `hint` from `useRecording()`, and Speak freely starts a take with `promptId` null.
- **During a take (`allGranted === true`, the `useRecording` mock returning `recording: true, takeInFlight: true`):** Speak freely and every prompt card's Record button are disabled, and pressing Speak freely does not call `beginRecord`, so home cannot stop the take by accident.
- **No card links anywhere yet:** the prompt text renders, and no button is named after it (`queryByRole('button', { name: <prompt text> })` is null).

Add the cases for where a blocked start is reported. Give the screen an insight and two server prompts. Have the `useRecording` mock's `beginRecord` return false and then return a `hint`, as the provider does when the voice model is not ready. Each case checks that exactly one `RecordHeroFooter` renders:
- After pressing the second card's Record, the hint renders inside that card, after its Record, and nowhere else.
- After Speak freely, it renders directly under Speak freely. The same holds after the empty-journal prompt.
- With no home tap, it renders above the list, after the insight and before the first card.
- Once the pressed card leaves the list, it falls back to above the list.
- After home loses focus and regains it, it renders above the list.
- While the grant row shows, no status renders anywhere.

Keep the existing empty-journal case ("does not offer an inert record button in the empty journal without mic access"). With `MicrophoneAccess` now on home, its `queryByRole('button')` assertion needs the stub to render no button, or it needs to be narrowed to the feed's empty prompt.

- [ ] **Step 6: Run the app suite and typecheck**

Run: `npm run test:ci && npm run typecheck`
Expected: PASS, with no coverage threshold failure. `test:ci` is `jest --forceExit --coverage`,
the command the required `ci` job runs. Plain `npm test` does not collect coverage, so it would
pass with part of `PromptCard.styles.ts`, which is inside the coverage scope, untested.

- [ ] **Step 7: Check it on a device**

Run the dev client (not Expo Go, see `apps/goodparts/CLAUDE.md`), open the home tab in light and dark mode, and confirm:
- The insight is first and larger than before.
- All prompts are visible without swiping.
- Each card shows its question first, the provenance line under it, then Record. On a server prompt the `•••` sits on the question's first line.
- Record starts a take with the sheet showing.
- Speak freely and the Record buttons are disabled until the sheet stops the take.
- Tapping a card's text does nothing yet (Task 7 adds the detail screen).
- The menu appears only on server prompts.
- While the voice model is still preparing, pressing a lower card's Record shows the hint inside that card.

Also turn the microphone off for GoodParts in system Settings and reopen the tab. The grant row should show above the cards, Record and Speak freely should be disabled, and allowing access from the row should enable them.

- [ ] **Step 8: Commit**

```bash
git add src/components/journal "app/(tabs)/journal.tsx"
git commit -m "feat: lead the home tab with the insight and a list of prompt cards"
```

---

### Task 6 (GOO-721): Move the feed to History, keep a Recent strip

**Files:**
- Create: `app/history.tsx` (the current `FlatList`, filter rail, day header, pagination, empty and error states, moved from `journal.tsx` unchanged, except that the empty state offers no record action: see Step 4)
- Create: `src/components/journal/recentFeed.ts`
- Create: `src/components/journal/StartFreshControl.tsx` (the start-fresh control, its `confirmDestructive` call and its styles, moved out of `journal.tsx` unchanged: home and History both render it, see Step 4)
- Modify: `app/(tabs)/journal.tsx` (becomes a `ScrollView` with header content + Recent)
- Modify: `app/_layout.tsx` (register `history` in the stack with title "Your journal")
- Test: `src/components/journal/__tests__/recentFeed.test.ts`; a new `HistoryScreen.test.tsx` (see Step 5)

**Interfaces:**
- Consumes: `buildJournalFeed` (journalFeedItems.ts), `JournalFeedRow`
- Produces: `export const RECENT_COUNT = 3; export function recentFeed<T>(feed: readonly T[], count?: number): { rows: T[]; hasMore: boolean }`

- [ ] **Step 1: Write the failing test**

```ts
import { recentFeed, RECENT_COUNT } from '../recentFeed';

it('takes the newest rows and says whether more exist', () => {
  expect(recentFeed([1, 2, 3, 4])).toEqual({ rows: [1, 2, 3], hasMore: true });
  expect(recentFeed([1, 2])).toEqual({ rows: [1, 2], hasMore: false });
  expect(recentFeed([])).toEqual({ rows: [], hasMore: false });
  expect(RECENT_COUNT).toBe(3);
});
```

- [ ] **Step 2: Run and confirm it fails**

Run: `npx jest src/components/journal/__tests__/recentFeed.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `recentFeed.ts`**

```ts
export const RECENT_COUNT = 3;

/** The home tab's Recent strip: the newest feed rows (in-flight rows included, since the
 *  feed already orders them first) and whether History has more. */
export function recentFeed<T>(feed: readonly T[], count: number = RECENT_COUNT): { rows: T[]; hasMore: boolean } {
  return { rows: feed.slice(0, count), hasMore: feed.length > count };
}
```

- [ ] **Step 4: Move the feed**

Cut the `FlatList` (with `onEndReached`, `ListEmptyComponent`, `ListFooterComponent` and the filter state) into `app/history.tsx` as `export default function HistoryScreen()`, and give History its own `emptyPrompt` logic. Both screens render the start-fresh control from `StartFreshControl.tsx`, so its confirmation and copy live in one place. On the home tab, render a `SectionHead title="Recent"` with `action="See all"` → `router.push('/history')` when there is at least one entry, then `recentFeed(buildJournalFeed(entries, inFlight)).rows` as `JournalFeedRow`s. Keep the first-load skeleton, the empty/error `EmptyPrompt` and its start-fresh control on the home tab for the Recent section (entries empty is the new-user case), and keep the first-completion handoff effect on the home tab, since it must fire where the user records. Carry Task 5's record-status wiring into the `ScrollView` unchanged: `lastRecordTap` (set in `onRecordOption`), the effect that clears it when home loses focus, `recordStatusPlacement(lastRecordTap, promptOptions, showGrantRow)`, and its three render sites (the grant row or status slot directly above `PromptCardList`, `PromptCardList`'s `recordStatus` prop, and the status directly under `SpeakFreelyRow`). Home's `EmptyPrompt` still starts a free take through `onRecordOption(null)`. Its record action is a button only when `allGranted && !takeInFlight`, and its retry action stays a button whatever the mic or take state, because a reload neither records nor stops a take. The start-fresh control has to stay on home: `journalEmptyPrompt` offers it only when there are no entries, and then home shows no "See all", so nothing on home leads to History.

History's copy of the empty state offers no record action. It reaches the `record` state only when there are no entries, which "See all" never leads to, though entries can drop to 0 while History is open. It renders that state's `emptyPrompt.text` as plain text, with no `onPress`. A record control on History would need a grant row and a place to show a blocked start, and History has neither: both stay on home (Task 5), one step back. With no record action, History needs neither `usePermissions` nor `useRecording`. Its clear-filter and retry actions move unchanged, and its start-fresh control is the `StartFreshControl` home renders.

- [ ] **Step 5: Tests**

`HistoryScreen.test.tsx` (rendering `<HistoryScreen />`) gets a copy of the start-fresh cases from `JournalTabScreen.test.tsx`, since both screens keep that control, and one new case: with 0 entries, the empty prompt's text renders and no button is named after it. `JournalTabScreen.test.tsx` has no filter, pagination or offline-footer cases to move, because it stubs `FeedFooter` and never asserts on `loadMoreEntries`, so write them for History: a filter with no matches shows the clear-filter prompt, and pressing it clears the filter; `onEndReached` loads the next page only when the feed is unfiltered, online, has more entries, is not already loading one and has no page error; offline, the retry in the footer does nothing. `JournalTabScreen.test.tsx` adds: with 5 entries, 3 rows render and "See all" pushes `/history`; with 0 entries, no "See all". The 0-entries case is Review Focus #5's empty Recent section. Task 5 already tested the rest of that state, so give this case no insight and no server prompts as well. The home tab's record cases are not feed cases, so they stay in `JournalTabScreen.test.tsx` and pass unchanged: the mic-access and live-take cases, the six "where a blocked start is reported" cases, and the empty-journal prompt's record and retry cases. The start-fresh cases stay there too.

- [ ] **Step 6: Run the suite and typecheck**

Run: `npm run test:ci && npm run typecheck`
Expected: PASS, with no coverage threshold failure. `test:ci` is `jest --forceExit --coverage`,
the command the required `ci` job runs. Plain `npm test` does not collect coverage, so it would
pass with part of `recentFeed.ts`, which is inside the coverage scope, untested.

- [ ] **Step 7: Commit**

```bash
git add app/history.tsx app/_layout.tsx "app/(tabs)/journal.tsx" src/components/journal
git commit -m "feat: move journal history to its own screen with a Recent strip on home"
```

---

### Task 7 (GOO-722): Prompt detail screen

> **Amended after the Task 2 and Task 3 reviews (GOO-717, GOO-718).** The text below already carries these changes.
> - **One options hook:** the home tab builds its options from the onboarding seed, the
>   generated prompts, the server prompts, the first-session lead and the local day. A second
>   copy of that on the detail screen would drift from the first, and Review Focus #4 needs both
>   screens to resolve a key to the same option. This task moves the building into
>   `useHomePromptOptions()` in `src/hooks/`, and both `journal.tsx` and the detail screen read it.
> - **A local key names a slot, not a text:** `promptOptionKey` gives `daily` to whichever
>   subjectless prompt the day's pick lands on, and `part:<id>`/`mention:<id>` to a pick with a
>   subject. `pickPrompt` takes index `localDay % pool.length`, so the pick moves when the pool's
>   length or order changes (the onboarding seed arriving, a part or mention reload, a merge)
>   and at local midnight. Resolving the key on every render would fail in two ways:
>   1. **Onboarding-seed users** (no named parts or mentions). The seed is read asynchronously,
>      so the screen's first render builds the 4-prompt general pool instead of the seed pool of
>      up to 7. `daily` shows a different question from the card that was tapped, then swaps
>      when the read lands, and a Record tap in between stores the other text.
>   2. **Everyone.** A pool change or midnight while the screen is open re-picks. A subject key
>      then resolves to null, and the screen says "This prompt has been answered" when nothing
>      was answered. A `daily` key shows a different question, or resolves to null when the new
>      pick has a subject.
>
>   So the hook also returns `seedSettled`. The screen resolves its key only once that is true,
>   and freezes the option at its first resolve. A server option is frozen too (see "Every
>   option is frozen" below).
> - **A frozen option belongs to its key:** Expo Router can give the screen a new `key` without
>   remounting it (`router.setParams`, or a navigation that updates the route's parameters in
>   place). The screen therefore stores the frozen option with the key it was resolved for, and
>   drops it when the key changes. Ignoring it only while the key differs is not enough: back on
>   that key, the screen would show what the key resolved to on the earlier visit, possibly an
>   earlier day's pick, instead of resolving it again. Case (d) pins both halves. Home's
>   `router.push` mounts a fresh screen, so this is hardening, not a live bug. A `key={key}`
>   remount would also work, but it would restart the seed read and flash the pending state.
> - **Only a local key reaches a part's profile:** Task 3 classes every server prompt about a
>   part as `quotes`, whatever its text says. The part-profile test therefore uses a local key
>   (`part:<id>`, a daily prompt whose text names the part). Built from a server prompt whose
>   text names the part, the same test would fail, and the fix would be the test, not the rule.
> - **Card links:** Task 5 leaves `PromptCardList`'s `onOpen` out, so no merged state links to a
>   route that does not exist yet. This task wires it, and flips Task 5's "no card links" test.
> - **The hook's `active` check is a covered branch:** the seed read moves out of `journal.tsx`,
>   which is outside the coverage scope, into a hook under the 100% threshold. Its `active` check
>   is false only for a read that settles after the hook unmounted or the store's `uid` changed,
>   so Step 1 names one of each. Step 4 runs the suite with coverage (`npm run test:ci`), because
>   plain `npm test` would pass with those branches untested.
> - **Record reports a blocked start here:** a start can fail without opening the RecordingSheet
>   (the voice model not ready, a consent save error, a start failure, a denial mid-flow), and
>   home's `RecordHeroFooter` sits behind the stack. So this screen's Record is disabled while
>   `takeInFlight` or without mic access, `MicrophoneAccess` shows when
>   `!allGranted && !recording`, and one `RecordHeroFooter` renders directly under Record.
>   During a take `beginRecord` is a stop toggle, and `RecordingSheet` owns stop.
> - **Home's status wiring survives the hook move:** since Task 5, home keeps the key of its
>   last record tap and renders one `RecordHeroFooter` in the tapped card, under Speak freely,
>   or above the list (`recordStatusPlacement.ts`). It clears the tap when home loses focus.
>   Moving the option building into `useHomePromptOptions()` keeps that wiring
>   (`lastRecordTap`, the `isFocused` reset, `recordStatusPlacement(...)` and its three render
>   sites) and its JournalTabScreen cases.
> - **Headline, then provenance:** the open state shows the prompt first and the provenance
>   line under it. The spec lists this screen as "the prompt, the provenance line, a context
>   section", and Task 5's card uses the same order.
> - **Every option is frozen, and "answered" is claimed only when known:** after every enriched
>   entry, suggest-prompts replaces the open server set with new ids, so a live server key would
>   close while the user reads it. The screen freezes a server option at its first resolve, as it
>   does a local one. It records the key a take started for through `beginRecord`'s
>   `opts.onStart`, which runs on the direct dispatch and on the consent-held resume. It says
>   "This prompt has been answered" only when a server prompt leaves the options after such a
>   take, and "This question isn’t open anymore" for every other settled key with no option.
>   Case (c) presses Record before the prompt retires, (c2) replaces the server set with no tap,
>   and (d) steps through a key nothing resolves before it returns to `part:p9`.
> - **An account switch closes the screen:** it can happen while the screen stays mounted
>   ("See this part", then an appearance's entry, whose `router.push('/parts')` stacks Settings
>   and sign-in on top). On a uid change the screen drops its frozen option and started-here key
>   and shows the closed state, without resolving again. An `accountDataKey` change retries the
>   appearance loads, as the part screen does.
> - **The local day is read on resume:** home can stay mounted in the background overnight, and
>   nothing re-renders it on a healthy resume, while a detail screen mounted after it reads
>   today. `useHomePromptOptions` holds the day and re-reads it on AppState `'active'`.
> - **A mention's appearance text is not a quote:** `entry_persons.context` is the model's note
>   on how the person came up. At the `quotes` level a mention shows the encouragement line and
>   loads nothing. In the profile its notes render under "Where they came up", without quotation
>   marks. A `quotes`-level section with nothing quotable shows the encouragement line too.
> - **The answered state keeps the take's status:** a failed stop or enqueue reports after the
>   stop, when the prompt has already retired, so `RecordHeroFooter` renders there as well.
> - **Root Stack registration:** `app/_layout.tsx` registers `prompt` with `slide_from_right`,
>   as it does `entry`, `part`, `mention` and `insight`.

**Files:**
- Create: `app/prompt/[key].tsx`, `app/prompt/_layout.tsx` (copy `app/insight/_layout.tsx`)
- Create: `src/hooks/useHomePromptOptions.ts`
- Create: `src/components/journal/promptDetailModel.ts`
- Modify: `app/(tabs)/journal.tsx` (read the options from `useHomePromptOptions()`; pass `onOpen` to `PromptCardList`)
- Modify: `app/_layout.tsx` (register `prompt` in the root Stack with `animation: 'slide_from_right'`, as `entry`, `part`, `mention` and `insight` are, for the Android push transition)
- Test: `src/components/journal/__tests__/promptDetailModel.test.ts`, `src/components/journal/__tests__/PromptDetailScreen.test.tsx`, `src/hooks/__tests__/useHomePromptOptions.test.ts`; update `JournalTabScreen.test.tsx`

**Interfaces:**
- Consumes: `selectHomePromptOptions`, `findPromptOption`, `promptOptionKey` (Task 2); `resolveSubjectInfo`, `promptContextLevel`, `promptProvenanceLabel` (Task 3); `useJournalStore().loadPartAppearances(partId, limit)` and `loadMentionAppearances(mentionId, limit)` (existing, used by `app/part/[id].tsx` and `app/mention/[id].tsx`); `accountDataKey` and `useResetOnAccountChange` (existing, GOO-556); `useRecording()`'s `beginRecord` (with `opts.onStart`), `recording`, `takeInFlight`, `error`, `hint`, `usePermissions()`, `MicrophoneAccess` and `RecordHeroFooter` (existing, rendered on home since Task 5); `getOnboardingProfile`, `onboardingSeedFor`, `selectGeneratedPrompts`, `selectDisplayEntries`, `firstSessionPrompt`, `filterRecordAnswerablePrompts` (existing, read by `journal.tsx` today and moved into the hook)
- Produces:
  - `export function useHomePromptOptions(): { options: PromptOption[]; seedSettled: boolean }`. `seedSettled` starts false. It turns true when the hook's onboarding-profile read finishes, whether the read resolves or rejects. `journal.tsx` reads only `options`. The home tab renders as it did before the move, except that the local day is read at mount and on each return to the foreground instead of on every render (Step 3).
  - `export const DETAIL_QUOTE_COUNT = 3; export function detailQuotes(appearances: readonly { quote: string | null; createdAt: string | null }[], count?: number): string[]`

- [ ] **Step 1: Write the failing tests**

```ts
import { detailQuotes, DETAIL_QUOTE_COUNT } from '../promptDetailModel';

it('keeps the newest non-empty quotes', () => {
  expect(
    detailQuotes([
      { quote: 'old', createdAt: '2026-01-01' },
      { quote: null, createdAt: '2026-03-01' },
      { quote: '  ', createdAt: '2026-03-02' },
      { quote: 'new', createdAt: '2026-04-01' },
    ]),
  ).toEqual(['new', 'old']);
  expect(DETAIL_QUOTE_COUNT).toBe(3);
});
```

`PromptDetailScreen.test.tsx` (mock `useLocalSearchParams` the way `InsightDetailScreen.test.tsx` does):
- a local key naming a part in its text (`part:<id>`: choose parts so that the day's pick is a daily prompt that names the part) shows the part's description and a "See this part" link. Build this case from a local option only. Task 3 classes every server prompt about a part as `quotes`, so a server key would not reach the profile even if its text named the part;
- a server prompt key with an unnamed part subject shows quotes and does **not** show the part name, description or role;
- a server prompt key with an unnamed part whose appearances hold nothing quotable shows the `none` line and no quotes heading;
- a server prompt key about a person its text does not name (`What do you wish your boss understood?` about "Sarah") shows the `none` line. It shows no name, summary or relationship, no appearance text under any heading, and it never calls `loadMentionAppearances`. A mention's appearance `context` is the model's note on how the person came up (detect-persons), not the user's words;
- a server prompt key that names its person shows the person's profile, and the appearance notes under "Where they came up" as written: no quotation marks, and no "What you've said before" heading;
- a first-session key (`entry:<id>`) shows the entry's title and excerpt, and the `none` line once the entry has left the store (the question stays frozen);
- a subjectless key shows no context section;
- an unknown key shows "This question isn’t open anymore" and a Back button, and not "This prompt has been answered";
- Record calls `beginRecord` with the option's id and `{ promptText, subject, onStart }`: the option's text and subject, and a callback that records the key a take started for on this screen. Later cases list only the text and subject.
- An open key renders the headline before the provenance line. The spec lists this
  screen as "the prompt, the provenance line, a context section", and home's card uses the
  same order.
- A blocked start shows its status under Record (gap-0): the `useRecording` mock's
  `beginRecord` returns false and the mock then returns `hint: 'Voice model is preparing'`.
  After pressing Record, that hint renders once, directly under the Record button.
- During a take (`recording: true, takeInFlight: true`), Record is disabled, and pressing it
  does not call `beginRecord`, so this screen cannot stop the take.
- Without mic access (`allGranted` false, not recording), `MicrophoneAccess` renders with
  `onGranted` set to `usePermissions().refresh`, Record is disabled, and no status renders.
- A take's status still shows after its prompt retires (adv-3): press Record on a server key,
  then, inside one `act`, retire the prompt and set the mock's `error` to `'Transcription failed'`.
  The answered state renders with that error.

Three cases cover an account change while the screen stays mounted. It is reachable: "See this
part" opens the part screen, an appearance there opens an entry, and the entry's
`router.push('/parts')` stacks a second `(tabs)` on the root stack, whose top bar leads to
Settings and sign-in, all on top of this screen.
- A uid change closes the screen. Render `daily`, then set the store's `uid` to another
  account inside `act`. The closed copy renders, with no headline and no Record, although the
  new account's options resolve `daily` too: the new account tapped no card.
- A first uid after none is not a switch. Mount with `uid: null`, render `daily`, then set `uid`.
  The question and an enabled Record stay.
- An `accountDataGeneration` change under the same uid reloads the quotes (GOO-523). The loader
  runs a second time, and the second answer's quote renders.

The cases above need the mocked seed read to settle before they assert. Mock it to resolve to
null by default, as `JournalTabScreen.test.tsx` does, and flush it (`await act(async () => {})`).
Without the flush, the unknown-key case would see the pending state instead of the closed
state. The `useRecording` mock's `beginRecord` runs `opts.onStart` and returns true, as the
provider's direct dispatch does.

The cases below pin the resolution rule. Within one visit to a key (a run of renders with the
same `key`), the screen shows the first option the key resolved to once the seed read settled,
local or server. It says a prompt has been answered only for a server prompt that left the
options after a take started on this screen:
- **(a) The seed read is pending, then settles.**
  - Setup:
    - The store has no parts, mentions or server prompts.
    - `getOnboardingProfile` returns a promise that the test resolves by hand. It resolves
      to a profile with `firstPart` and `focus` that `onboardingSeedFor` accepts for the
      store's `uid`.
    - The clock is pinned to a day on which the seed pool's pick differs from the general
      pool's.
  - Build both expected texts with `generatePrompts` and `selectHomePromptOptions` for the
    same local day. As a precondition, assert that the two texts differ.
  - Render key `daily`.
  - Before the read resolves: neither text is on screen, neither the answered nor the closed
    copy is either, and there is no Record button.
  - After it resolves: the seed pick's text is on screen, and the general pick's text has
    never rendered.
  - Record calls `beginRecord(null, { promptText: <seed pick>, subject: null })`.
- **(b) A pool change keeps a frozen local option.**
  - Choose parts so that the day's pick is part `p9`, then render `part:p9`.
  - Inside `act`, set the store's `parts` so that the pick moves. As a precondition, assert
    that `findPromptOption` on the rebuilt options no longer returns the p9 text.
  - The p9 text still renders, and "This prompt has been answered" does not.
  - Record calls `beginRecord(null, { promptText: <p9 text>, subject: { kind: 'part', id: 'p9' } })`.
  - Repeat the test for a `daily` key. A pool change that moves the pick onto a part makes
    `daily` resolve to null.
- **(c) A server prompt that retires after a take started here is answered.**
  - Render a server prompt's key and press Record. The mock runs `opts.onStart`.
  - Call the store's `retireServerPrompt(id)` inside `act`, as the provider does when the take
    stops.
  - The answered state renders, with no Record button.
  - Repeat with a take the consent sheet holds: the mock returns false and keeps `opts`, and the
    test runs `opts.onStart` inside `act` before retiring, as `handleConsentAccept` does. The
    answered state renders. `beginRecord`'s false return on that path is why the screen marks a
    start through `onStart` and not through the return.
  - This guards the started-here half of the rule: freezing every option with no started-here
    gate keeps the retired prompt on screen.
- **(c2) A server prompt the worker replaced stays open.**
  - Render a server prompt's key (`s1`). Do not press Record.
  - Inside `act`, replace the store's `serverPrompts` with a set that lacks `s1`. After every
    enriched entry, suggest-prompts deletes the open `enrich`/`gap_fill` rows and inserts new
    ids, and the prompt sync reloads `serverPrompts`.
  - `s1`'s text still renders, Record is enabled, and neither the answered nor the closed copy
    renders.
  - Record calls `beginRecord('s1', { promptText: <s1 text>, subject: <s1 subject> })`. That is
    safe against a replaced id: `submit_entry` and `submit_audio_entry` mark a prompt answered
    only `where status = 'open'` and set `entries.prompt_id` only `if found`, and the subject
    still attaches.
  - This guards the freeze: a live server option would close here. An answered state without
    the started-here gate would claim an answer here.
- **(d) A key change on the same screen drops the frozen option.**
  - Mock `useLocalSearchParams` with a mutable key (`() => ({ key: mockKey })`), the way
    `EntryDetailScreen.test.tsx` mocks `mockId`.
  - The store holds a server prompt `s1` and parts chosen so that the day's pick is part `p9`.
    Render `part:p9`, so its option is frozen.
  - Set `mockKey` to `gone`, a key nothing resolves, then `rerender` the same element. The
    screen instance is kept, which is what a parameter update in place does. The closed copy
    renders and the p9 text does not.
  - Inside `act`, rename part `p9` in the store without moving it, so the day's pick stays on
    `p9` and only its text changes. As a precondition, assert that `findPromptOption` on the
    rebuilt options gives `part:p9` the new text.
  - Set `mockKey` back to `part:p9` and `rerender`. The new text renders and the first visit's
    text does not. Record then calls `beginRecord(null, { promptText: <new text>, subject: { kind: 'part', id: 'p9' } })`.
  - Set `mockKey` to `s1` and `rerender`. The `s1` text renders and the p9 text does not.
    Record calls `beginRecord('s1', { promptText: <s1 text>, subject: <s1 subject> })`.
  - This guards both halves of the key rule. A frozen option kept without its key would still
    show p9 at `gone`. A frozen option kept with its key but never dropped shows the closed copy
    at `gone`, but back on `part:p9` it would show the first visit's text again, which can be an
    earlier day's pick. The step through `gone` has to come straight after `part:p9`: since
    every option is frozen, a key that resolves (like `s1`) replaces the frozen option and would
    hide that mutant.

`src/hooks/__tests__/useHomePromptOptions.test.ts` (`renderHook`) checks that, for a store with
server prompts and parts, the hook returns what `selectHomePromptOptions` gives for the same
inputs (the server prompts, the generated prompts, the local day and the first-session lead).
It also checks three things about `seedSettled`:
- It is false until `getOnboardingProfile` settles.
- It is true once the read resolves.
- It is true once the read rejects, and the options then carry no seed.

One case pins the local day (gap-1). Spy on `AppState.addEventListener` to capture the
listener, and pin the clock to a day whose `daily` pick differs from the next day's. After the
clock moves to the next day, a re-render and a `'background'` event keep the first day's
options. An `'active'` event moves them to the next day, and unmount removes the listener.

The threshold on `src/**/*.ts` is 100%, and the hook is not on the exclusion list, so the tests
must cover the resolve path, the reject path, and the false side of each `active` check. A check
is false only for a read that settles after the hook unmounted or the store's `uid` changed. Two
more cases reach that side, one on each path. They are the same pair as `useKeyedLoad.test.ts`'s
`ignores an answer that settles after the key changed` and
`ignores a failure that settles after unmount`:
- A read that resolves after the store's `uid` changed is ignored. Let the new account's read
  settle first. Then resolve the old read with a profile that `onboardingSeedFor` accepts for the
  new `uid`, so that only the `active` check keeps it out. The options still carry no seed.
- A read that rejects after the hook unmounted is ignored.

`JournalTabScreen.test.tsx`: Task 5's "no card links anywhere yet" case asserts that no button is
named after a prompt's text. This task makes the headline a button, so replace that case:
pressing a card's text calls `router.push({ pathname: '/prompt/[key]', params: { key } })` with
that card's `promptOptionKey`.

- [ ] **Step 2: Run and confirm they fail**

Run: `npx jest src/components/journal/__tests__/promptDetailModel.test.ts src/components/journal/__tests__/PromptDetailScreen.test.tsx src/hooks/__tests__/useHomePromptOptions.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`promptDetailModel.ts`:

```ts
export const DETAIL_QUOTE_COUNT = 3;

export function detailQuotes(
  appearances: readonly { quote: string | null; createdAt: string | null }[],
  count: number = DETAIL_QUOTE_COUNT,
): string[] {
  return appearances
    .filter((a): a is { quote: string; createdAt: string | null } => !!a.quote?.trim())
    .slice()
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
    .slice(0, count)
    .map((a) => a.quote.trim());
}
```

`src/hooks/useHomePromptOptions.ts`: move `journal.tsx`'s option building into the hook
unchanged:
- the onboarding-profile read, re-run when the store's `uid` changes, with its `active` guard;
- `selectGeneratedPrompts` with `onboardingSeedFor(seed, uid)`, so another account never sees
  the seed;
- the local day, held in state: read at mount and again on AppState `'active'`, not on every
  render (see below);
- `firstSessionPrompt` over `selectDisplayEntries`, the pipeline statuses, parts, mentions and
  the record-answerable server prompts;
- `selectHomePromptOptions`.

The read has to set `seedSettled` on failure as well as on success. Today's `.catch(() => {})`
only swallows the error, so a failed read would leave the detail screen pending forever.
`seedSettled` reports this hook instance's first read, and a re-read on an account change does
not reset it: on a uid change the detail screen drops its frozen option and shows the closed
state, and it never resolves its key again for the new account (see below).

The local day moves out of the render (gap-1). Home can stay mounted in the background
overnight, and nothing re-renders it on a healthy resume: the permission refresh sets equal
values, and the prompt sync reloads only on a prompts-table change. A detail screen mounted
after the resume would read today and resolve the tapped card's key to a different question,
or to none. So the hook reads the day at mount and again when AppState turns `'active'`, and
home re-renders to today on resume. `src/hooks` is under the 100% threshold, so the listener
has a hook case (Step 1).

In `journal.tsx`, replace that block with `const { options: promptOptions } = useHomePromptOptions();`.
Keep its own `parts` and `mentions` selectors, which `PromptCardList` still takes. Pass
`onOpen={(key) => router.push({ pathname: '/prompt/[key]', params: { key } })}` to
`PromptCardList`. Task 5 left `onOpen` out until this route existed, so this is the change that
makes a card's headline open the detail screen.

`app/prompt/[key].tsx`: read `key` from `useLocalSearchParams`. Take `{ options, seedSettled }` from `useHomePromptOptions()`, so the options are built exactly as the home tab builds them. Then resolve the key:

```tsx
const { options, seedSettled } = useHomePromptOptions();
const uid = useJournalStore((s) => s.uid);
const current = findPromptOption(options, key);
// Until the onboarding-seed read settles, a seed user's pool is the general one, and `daily`
// would name a different question from the card that was tapped.
const live = seedSettled ? current : null;
// Every option, local or server, is frozen at its first resolve for the current key, so the
// headline and Record keep the question the user tapped. A local key names a slot (the day's
// pick), not a text, and the pick moves when the pool changes or the day turns. A server
// prompt's id can vanish without an answer: after every enriched entry, suggest-prompts replaces
// the open set with new ids. The state is set while rendering, React's pattern for adjusting
// state when an input changes.
// The frozen option belongs to the key it was resolved for. Expo Router can give this screen
// instance a new `key` without remounting it (`router.setParams`, or a navigate that updates the
// params in place), so when the key changes the old key's option is dropped and the new key is
// resolved as it stands. Ignoring a stale option, the way `app/entry/[id].tsx` ignores its
// per-entry flags while the id differs, is not enough here: the option would come back with its
// key and show what the key resolved to on an earlier visit, possibly an earlier day's pick.
// `option: null` pins "nothing" for a key: the account-change close below.
const [pinned, setPinned] = useState<{ key: string; option: PromptOption | null } | null>(null);
// The key a take was started for on this screen. beginRecord's onStart runs on the direct
// dispatch and on the consent-held resume; its boolean return is false on the consent path.
const [startedFor, setStartedFor] = useState<string | null>(null);
const [accountUid, setAccountUid] = useState(uid);
const held = pinned?.key === key ? pinned : null;
if (uid !== accountUid) {
  // Another account: drop the frozen option and the started-here key, and close without
  // resolving again. A first uid after none (the store hydrating) is not a switch.
  setAccountUid(uid);
  if (accountUid !== null) {
    setPinned({ key, option: null });
    setStartedFor(null);
  }
} else if (held === null) {
  const next = live !== null ? { key, option: live } : null;
  if (next !== null || pinned !== null) setPinned(next);
}
const option = held ? held.option : live;
// "Answered" only when it is known: a server prompt left the options after a take started here.
const answered = option !== null && option.id !== null && startedFor === key && current === null;
```

Render one of four states:
- **Pending** (`option` is null and `seedSettled` is false): Back, plus a `Skeleton` block inside `LOADING_REGION_A11Y`, the way the `!isResolved` branch of `app/insight/[id].tsx` does it. No headline, no answered or closed copy, and no Record button, so nothing can be recorded against a pick that is about to change.
- **Answered** (`answered`): Back, "This prompt has been answered", the body line, and `<RecordHeroFooter error={error} hint={hint} />`, which renders only while either is set. The take started here has stopped, but its status can still arrive: `finalizeRecording` reports the stop first and a failed stop or enqueue after it, and an auto-stop sets a hint (adv-3). No Record button.
- **Closed** (`option` is null and `seedSettled` is true): Back, "This question isn’t open anymore", and the body line. This covers every settled key with no option: an unknown or stale key, a local pick that moved before its first resolve, and an account switch. The copy claims no answer. No Record button.
- **Open** (otherwise): the prompt as a large headline, the provenance line under it, then context by `promptContextLevel`:
  - `profile` + part: name, `roleCategory` label via the existing role label helper, `summary ?? description`, `detailQuotes` from `loadPartAppearances(id, 20)`, link to `/part/[id]`;
  - `profile` + mention: name, relationship, summary, the newest `DETAIL_QUOTE_COUNT` appearance notes from `loadMentionAppearances(id, 20)` under "Where they came up", link to `/mention/[id]`. A note is `entry_persons.context`, which detect-persons asks the model to write as a "brief description of how they were mentioned". It is not the user's words, so it renders as written, upright and without quotation marks, never under "What you've said before";
  - `quotes`: heading "What you've said before" and `detailQuotes` only (for an entry subject, the entry's title and first 200 characters of transcript). A mention at this level shows the `none` line and loads nothing: it has no words of the user's own, and its notes can name the person and read into them. A loaded section with nothing quotable, and an entry that has left the store, show the `none` line too, so the question never stands alone;
  - `none`: one line, "Say whatever comes. There's no wrong answer."

Load appearances with `useKeyedLoad` as `app/part/[id].tsx` does, so a failed load shows Retry and not "no quotes". Retry them when `accountDataKey(uid, accountDataGeneration)` changes (`useResetOnAccountChange`), as that screen does, so rows a merge claim moves into the account under the same uid reach the section. A uid change closes the screen first, so this reload serves the same account. A fixed-bottom Record button calls `useRecording().beginRecord(option.id, { promptText: option.text, subject: option.subject, onStart: () => setStartedFor(key) })` with the resolved `option`, which is the one frozen for the current key. Task 4 guarantees retirement if the user leaves. Disable it (`disabled` and `accessibilityState.disabled`) when `!allGranted || takeInFlight`, and return early from its handler on the same condition, as home's `onRecordOption` does: during a take `beginRecord` is a stop toggle, and `RecordingSheet` owns stop. When `!allGranted && !recording`, render `<MicrophoneAccess onGranted={refresh} />` (from `usePermissions()`) above the button, as home does above its cards. Otherwise render one `<RecordHeroFooter error={error} hint={hint} />` directly under the button, so a blocked start (model not ready, consent save error, start failure, a denial mid-flow) shows next to the tap that raised it (gap-0).

Known residuals that this task leaves alone:
- A tap on home before home's own seed read lands opens the pre-seed pick's key (`daily`), and this screen, which waits for the seed, then shows the seed pick. That window is the home tab's existing first-frame swap. Closing it would change how home renders, and Task 2 keeps home exactly as it was.
- A local midnight that passes while the app stays in the foreground does not move home's day until the next resume or mount. A card tapped in that window opens today's pick for its key on this screen. Before this task, home also kept the old pick until something re-rendered it.
- A take whose native start fails after dispatch has still run `onStart`. If the worker then replaces its server prompt while this screen is open, the screen says the prompt was answered.

- [ ] **Step 4: Run the suite and typecheck**

Run: `npm run test:ci && npm run typecheck`
Expected: PASS, with no coverage threshold failure. `test:ci` is `jest --forceExit --coverage`,
the command the required `ci` job runs. Plain `npm test` does not collect coverage, so it would
pass with a branch of the hook untested.

- [ ] **Step 5: Commit**

```bash
git add app/prompt src/components/journal src/hooks "app/(tabs)/journal.tsx" app/_layout.tsx
git commit -m "feat: add prompt detail screen with context matched to the prompt"
```

---

### Task 8 (GOO-723): Remove the pager and update the docs

> **Amended after the Task 5 review (GOO-720).** The text below already carries these changes.
> - **An exact delete list:** the old list was written for the import graph before Task 5. It
>   pruned "pager code in `RecordHeroIdle.tsx`" and offered "`recordHero/` entirely". Either
>   could leave a dead `RecordHeroIdle.tsx` behind, with its own second "Stop asking this"
>   confirm flow. Coverage would not see it, because the threshold covers `src/**/*.ts` and
>   that file is `.tsx`. The imports after Task 5:
>   - `RecordHeroIdle.tsx` and `yieldedContent.ts`: only `RecordHeroCard.tsx`.
>   - `promptPagerState.ts`: only `RecordHeroIdle.tsx`.
>   - `RecordHeroCard`: only `index.ts`.
>   - `RecordHeroFooter.tsx`: home, through `index.ts`, and `MicrophoneAccess.test.tsx`.
>   - `RecordHeroRecording.tsx`: `RecordModal.tsx`.
>
>   So four files and three tests go, two files stay, and `recordHero/` stays.
> - **The insights intent doc:** Task 5 removed home's "Today's brief" heading and renamed the
>   insight card's label to "Open insight: …". `context/intent/feature-insights.md` still says
>   the insight appears on the journal under "Today's brief", so it joins this task's docs
>   scope as Step 2b.

**Files:**
- Delete: `src/components/journal/RecordHeroCard.tsx`
- Delete: `src/components/journal/recordHero/RecordHeroIdle.tsx` and `recordHero/__tests__/RecordHeroIdle.test.tsx`
- Delete: `src/components/journal/recordHero/promptPagerState.ts` and `recordHero/__tests__/promptPagerState.test.ts`
- Delete: `src/components/journal/recordHero/yieldedContent.ts` and `recordHero/__tests__/yieldedContent.test.ts`
- Modify: `src/components/journal/index.ts` (drop the `RecordHeroCard` export; keep `RecordHeroFooter`)
- Keep: `src/components/journal/recordHero/RecordHeroFooter.tsx` (home renders it under the control that raised a status; `MicrophoneAccess.test.tsx` imports it) and `recordHero/RecordHeroRecording.tsx` (`RecordModal.tsx` imports it)
- Modify: `context/intent/feature-guided-prompts.md` (Acceptance Criteria)
- Modify: `context/intent/feature-insights.md` ("Today's brief" paragraph and acceptance criterion)
- Modify: `docs/plans/2026-07-01-home-card-layout-design.md` (status line)

- [ ] **Step 1: Delete dead code**

Remove the files above and the `RecordHeroCard` export from `src/components/journal/index.ts`. Then confirm nothing dangles: `git grep -n "RecordHeroCard\|RecordHeroIdle\|promptPagerState\|yieldedContent" -- src app` prints nothing (comments included; reword any comment that still names a deleted file), and `git grep -n "recordHero/" -- src app` lists only `RecordHeroFooter` and `RecordHeroRecording` imports. If a later task added an importer of a file on the delete list, stop and report it rather than keeping the file.

- [ ] **Step 2: Update the intent doc**

Replace the card-and-pager criteria ("The record card always displays exactly one prompt…", "With more than one prompt available, the card can be swiped…", "With exactly one prompt available, no dots…", "an answered prompt is removed from the card's rotation…") with:

```md
- The home tab lists every record-answerable prompt as its own card, in priority order,
  after the first-session lead and before the daily prompt.
- Each card shows where it comes from, a Record action, and (server prompts only) "Stop asking this".
- A prompt's detail screen shows the part or person profile only when the prompt's text names it;
  otherwise it shows the user's own quotes and never the part's name or role.
- An answered prompt leaves the list when its take stops, whichever screen started it.
- Recording without a prompt is always one tap from the home tab.
```

- [ ] **Step 2b: Update the insights intent doc**

In `context/intent/feature-insights.md`, replace the **Today's brief.** paragraph with one that
says the single highest-ranked insight leads the home tab, above the prompt cards, and opens the
same expanded detail (keep its reason: an observation reaches the user where they already are).
Replace the acceptance criterion "The highest-ranked insight also appears on the journal as
"Today's brief" and opens its detail." with "The highest-ranked insight leads the home tab, above
the prompt cards, and opens its detail." No "Today's brief" wording is left in the file.

- [ ] **Step 3: Mark the old design superseded**

Change the status line of `2026-07-01-home-card-layout-design.md` to `**Status:** Superseded by docs/superpowers/specs/2026-09-23-home-tab-redo-design.md`.

- [ ] **Step 4: Run the full suite and typecheck**

Run: `npm run test:ci && npm run typecheck`
Expected: PASS, with no coverage threshold failure and no unused exports flagged. `test:ci` is
`jest --forceExit --coverage`, the command the required `ci` job runs. Plain `npm test` does not
collect coverage, so it would still pass if a deleted test was the only one that reached a line of
a kept `.ts` file.

- [ ] **Step 5: Commit**

```bash
git add -A src/components/journal context/intent docs/plans
git commit -m "chore: remove the prompt pager and update the guided-prompts intent"
```

---

## Order and dependencies

Task 1 ships alone first (bug fix). Tasks 2, 3 and 4 depend on nothing but Task 1 and can run in parallel. Task 5 needs 2, 3 and 4. Tasks 6 and 7 need 5 and can run in parallel. Task 8 is last.

## Follow-up (not in this plan)

A worker-written provenance payload on `enrich`/`gap_fill` prompts (source entry id, reason), so the provenance line can say why now rather than only where from.
