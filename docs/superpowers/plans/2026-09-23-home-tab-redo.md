# Home Tab Redo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the GoodParts home tab lead with the insight and a list of prompt cards (each with Record, a provenance line and a detail screen), and move journal history to its own screen.

**Architecture:** Prompt selection moves out of `app/(tabs)/journal.tsx` into one pure function, so the home list and the detail screen always see the same options. Card copy and context depth come from pure `.ts` helpers (covered at 100%). Retiring an answered prompt moves into `RecordingProvider`, so any screen can start a prompted take. The existing feed moves unchanged to `app/history.tsx`.

**Tech Stack:** Expo SDK 57, expo-router, React Native, Zustand (`useJournalStore`), Jest + RNTL v14 (`render()` is async).

**Spec:** `apps/goodparts/docs/superpowers/specs/2026-09-23-home-tab-redo-design.md`

**Linear:** project "Home tab redo: insight + prompt list" (https://linear.app/feelingmindful/project/home-tab-redo-insight-prompt-list-66924ffc4a69), GOO-716 to GOO-723.

## Global Constraints

- Run everything from `apps/goodparts`: `npm test`, `npm run typecheck`. Jest enforces 100% coverage on `src/**/*.ts`.
- `react-test-renderer` is banned in `src/`. Use RNTL v14 and `await render(...)`.
- Style math and copy logic go in pure `.ts` helpers, not in `.tsx`.
- Do not add npm scripts or dependencies. `package.json` feeds the Expo fingerprint, and a change there cuts over-the-air updates to shipped builds.
- A prompt the text does not name must never show the part's name, IFS role label, description or summary before the user answers it (see `backend/worker/src/stages/suggest-prompts.ts`, the SYSTEM prompt).
- The `•••` "Stop asking this" menu appears only on server prompts (`id !== null`).
- Recording must always be reachable without a prompt ("Speak freely").
- Commit messages: `<type>: <description>` (feat, fix, refactor, test, docs, chore). One PR per task; each PR must pass `ci`.

## Review Focus

1. **Short names matching inside other words.** A part named "Al" must not count as named by "always". The name match is on whole words (Task 3 pins this).
2. **Opening a prompt that has since been answered or dismissed.** `/prompt/[key]` for a key no longer in the options shows "This prompt has been answered", not a crash or a blank screen (Task 7).
3. **Starting a take on the detail screen, then leaving the screen before stopping.** The prompt still retires when the take stops (Task 4).
4. **The same prompt opened from two places.** The home card and the detail screen resolve the same key to the same option, including local prompts with `id: null` (Task 2).
5. **No insight and no server prompts (a brand-new user).** The home tab shows the daily prompt card, Speak freely and an empty Recent section, with no empty insight gap (Task 5).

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

Run: `npx jest src/components/journal && npm run typecheck`
Expected: PASS, with `homePromptOptions.ts` at 100% coverage.

- [ ] **Step 5: Commit**

```bash
git add src/components/journal/homePromptOptions.ts src/components/journal/__tests__/homePromptOptions.test.ts "app/(tabs)/journal.tsx"
git commit -m "refactor: extract home prompt options behind a stable key"
```

---

### Task 3 (GOO-718): Card copy: provenance line and context level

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
export function resolveSubjectInfo(option: PromptOption, parts: readonly { id: string; name: string; frequency: number }[], mentions: readonly { id: string; name: string; frequency?: number }[]): PromptSubjectInfo | null;
```

- [ ] **Step 1: Write the failing tests**

```ts
import { textNames, promptContextLevel, promptProvenanceLabel, resolveSubjectInfo } from '../promptCardModel';

const part = { kind: 'part' as const, name: 'the Critic', frequency: 4 };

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
 *  steered by what the system already believes (worker suggest-prompts SYSTEM). */
export function promptContextLevel(option: PromptOption, info: PromptSubjectInfo | null): PromptContextLevel {
  if (!option.subject) return 'none';
  if (option.subject.kind !== 'entry' && info && textNames(option.text, info.name)) return 'profile';
  return 'quotes';
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function promptProvenanceLabel(option: PromptOption, info: PromptSubjectInfo | null): string {
  if (!option.subject) return option.id ? 'Something new to explore' : "Today's question";
  if (option.subject.kind === 'entry') return 'From your first entry';
  if (promptContextLevel(option, info) !== 'profile' || !info?.name) return 'From your recent entries';
  const name = capitalize(info.name.trim());
  if (option.subject.kind === 'mention') return `About ${name}`;
  return info.frequency && info.frequency > 1 ? `${name} · came up ${info.frequency} times` : name;
}

export function resolveSubjectInfo(
  option: PromptOption,
  parts: readonly { id: string; name: string; frequency: number }[],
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

**Files:**
- Create: `src/components/journal/promptCards/PromptCard.tsx`
- Create: `src/components/journal/promptCards/PromptCardList.tsx`
- Create: `src/components/journal/promptCards/PromptCard.styles.ts`
- Create: `src/components/journal/SpeakFreelyRow.tsx`
- Modify: `app/(tabs)/journal.tsx` (list header order; drop `RecordHeroCard` pager props)
- Modify: `src/components/journal/index.ts` (exports)
- Test: `src/components/journal/__tests__/PromptCardList.test.tsx`, update `JournalTabScreen.test.tsx`

**Interfaces:**
- Consumes: `selectHomePromptOptions`, `promptOptionKey` (Task 2); `resolveSubjectInfo`, `promptProvenanceLabel` (Task 3); `ContentMenu` (existing, for "Stop asking this")
- Produces:

```tsx
interface PromptCardListProps {
  options: readonly PromptOption[];
  parts: readonly Part[];
  mentions: readonly Mention[];
  recordDisabled: boolean;
  takeInFlight: boolean;
  onRecord: (option: PromptOption) => void;
  onOpen: (key: string) => void;
  onDismiss: (promptId: string) => void;
}
```

- [ ] **Step 1: Write the failing component test**

```tsx
import { render, screen, fireEvent } from '@testing-library/react-native';
import { PromptCardList } from '../promptCards/PromptCardList';

const options = [
  { id: 's1', text: 'When the meeting replays at 2am, what does that voice say?', subject: { kind: 'part' as const, id: 'p1' } },
  { id: null, text: 'What is the Critic trying to protect you from?', subject: { kind: 'part' as const, id: 'p2' } },
];
const parts = [
  { id: 'p1', name: 'the Worrier', frequency: 3 },
  { id: 'p2', name: 'the Critic', frequency: 4 },
] as never;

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

it('offers Stop asking this only on server prompts', async () => {
  await render(<PromptCardList options={options} parts={parts} mentions={[]} recordDisabled={false} takeInFlight={false} onRecord={jest.fn()} onOpen={jest.fn()} onDismiss={jest.fn()} />);
  expect(screen.getAllByLabelText('More options')).toHaveLength(1);
});
```

Match the `More options` label to the one `ContentMenu` already uses (check `src/components/ContentMenu.tsx` and use its exact label).

- [ ] **Step 2: Run and confirm it fails**

Run: `npx jest src/components/journal/__tests__/PromptCardList.test.tsx`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the cards**

`PromptCard.tsx` renders, inside a `PressableSurface`: a row with the provenance line (`type.microWide`, `colors.textSecondary`) and, for `option.id !== null`, the `ContentMenu` with one action "Stop asking this" calling `onDismiss(option.id)`. Below it, the prompt text as a `Pressable` headline (`accessibilityRole="button"`, `accessibilityHint="Opens where this question comes from"`) calling `onOpen(promptOptionKey(option))`. Below that, a compact Record button (`accessibilityLabel={`Record: ${option.text}`}`), disabled when `recordDisabled || takeInFlight`. Put spacing and colour choices in `PromptCard.styles.ts` using `makeStyles(colors, type)`, the same pattern as `InsightBriefCard.styles.ts`.

`PromptCardList.tsx` maps options to `PromptCard`, computing `resolveSubjectInfo(option, parts, mentions)` and `promptProvenanceLabel(option, info)` for each, keyed by `promptOptionKey(option)`.

`SpeakFreelyRow.tsx`: a single row "Or just speak freely" with a mic glyph, calling `onRecord(null)`.

- [ ] **Step 4: Rewire `journal.tsx`'s list header**

Order: `JournalGreeting`, `MergeCandidateBanner`, insight (`InsightBriefCard`, no "Today's brief" section head; keep "See all" as a small link under it), `PromptCardList`, dismiss `InlineError`, `SpeakFreelyRow`, `OfflineBanner`. The recording state (elapsed time, stop) no longer lives in a home card: `RecordingSheet` already shows a live take on every screen, so remove `RecordHeroCard` from the home tab. Remove the `listRef.scrollToOffset` on start. `beginRecord` becomes:

```ts
const onRecordOption = (option: PromptOption | null) => {
  if (!recording && !allGranted) return;
  beginRecordCtx(option?.id ?? null, { promptText: option?.text, subject: option?.subject ?? null });
};
```

Keep the permission prompt behaviour: when `!allGranted`, the first card's Record button calls `refreshPermission` the way `RecordHeroCard` did (copy that handler).

- [ ] **Step 5: Update `JournalTabScreen.test.tsx`**

Replace pager assertions (page dots, swipe) with: the insight renders before the first prompt card; each record-answerable prompt renders a card; "Or just speak freely" starts a take with `promptId` null. Add the Review Focus case: with no insight and no server prompts, the screen shows the daily prompt card and Speak freely, and no insight container (`queryByLabelText(/Open today's brief/)` is null).

- [ ] **Step 6: Run the app suite and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS at the 100% threshold.

- [ ] **Step 7: Check it on a device**

Run the dev client (not Expo Go, see `apps/goodparts/CLAUDE.md`), open the home tab in light and dark mode, and confirm: the insight is first, all prompts are visible without swiping, Record starts a take with the sheet showing, and the menu appears only on server prompts.

- [ ] **Step 8: Commit**

```bash
git add src/components/journal "app/(tabs)/journal.tsx"
git commit -m "feat: lead the home tab with the insight and a list of prompt cards"
```

---

### Task 6 (GOO-721): Move the feed to History, keep a Recent strip

**Files:**
- Create: `app/history.tsx` (the current `FlatList`, filter rail, day header, pagination, empty and error states, moved from `journal.tsx` unchanged)
- Create: `src/components/journal/recentFeed.ts`
- Modify: `app/(tabs)/journal.tsx` (becomes a `ScrollView` with header content + Recent)
- Modify: `app/_layout.tsx` (register `history` in the stack with title "Your journal")
- Test: `src/components/journal/__tests__/recentFeed.test.ts`; move feed-related cases from `JournalTabScreen.test.tsx` into a new `HistoryScreen.test.tsx`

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

Cut the `FlatList` (with `onEndReached`, `ListEmptyComponent`, `ListFooterComponent`, the filter state and the `emptyPrompt`/`onStartFresh` logic) into `app/history.tsx` as `export default function HistoryScreen()`. On the home tab, render a `SectionHead title="Recent"` with `action="See all"` → `router.push('/history')` when there is at least one entry, then `recentFeed(buildJournalFeed(entries, inFlight)).rows` as `JournalFeedRow`s. Keep the first-load skeleton and the empty/error `EmptyPrompt` on the home tab for the Recent section (entries empty is the new-user case), and keep the first-completion handoff effect on the home tab, since it must fire where the user records.

- [ ] **Step 5: Tests**

`HistoryScreen.test.tsx` gets the filter, pagination, offline-footer and start-fresh cases moved from `JournalTabScreen.test.tsx` (same assertions, rendering `<HistoryScreen />`). `JournalTabScreen.test.tsx` adds: with 5 entries, 3 rows render and "See all" pushes `/history`; with 0 entries, no "See all".

- [ ] **Step 6: Run the suite and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add app/history.tsx app/_layout.tsx "app/(tabs)/journal.tsx" src/components/journal
git commit -m "feat: move journal history to its own screen with a Recent strip on home"
```

---

### Task 7 (GOO-722): Prompt detail screen

**Files:**
- Create: `app/prompt/[key].tsx`, `app/prompt/_layout.tsx` (copy `app/insight/_layout.tsx`)
- Create: `src/components/journal/promptDetailModel.ts`
- Test: `src/components/journal/__tests__/promptDetailModel.test.ts`, `src/components/journal/__tests__/PromptDetailScreen.test.tsx`

**Interfaces:**
- Consumes: `selectHomePromptOptions`, `findPromptOption` (Task 2); `resolveSubjectInfo`, `promptContextLevel`, `promptProvenanceLabel` (Task 3); `useJournalStore().loadPartAppearances(partId, limit)` (existing, used by `app/part/[id].tsx`)
- Produces: `export const DETAIL_QUOTE_COUNT = 3; export function detailQuotes(appearances: readonly { quote: string | null; createdAt: string | null }[], count?: number): string[]`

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
- a key naming a part in its text shows the part's description and a "See this part" link;
- a server prompt key with an unnamed part subject shows quotes and does **not** show the part name, description or role;
- a subjectless key shows no context section;
- an unknown key shows "This prompt has been answered" and a Back button;
- Record calls `beginRecord` with the option's id, text and subject.

- [ ] **Step 2: Run and confirm they fail**

Run: `npx jest src/components/journal/__tests__/promptDetailModel.test.ts src/components/journal/__tests__/PromptDetailScreen.test.tsx`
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

`app/prompt/[key].tsx`: read `key` from `useLocalSearchParams`, build options exactly as the home tab does (same store selectors and `selectHomePromptOptions`), and `findPromptOption`. If it is null, render the answered state. Otherwise render the provenance line, the prompt as a large headline, then by `promptContextLevel`:
- `profile` + part: name, `roleCategory` label via the existing role label helper, `summary ?? description`, `detailQuotes` from `loadPartAppearances(id, 20)`, link to `/part/[id]`;
- `profile` + mention: name, relationship, summary, link to `/mention/[id]`;
- `quotes`: heading "What you've said before" and `detailQuotes` only (for an entry subject, the entry's title and first 200 characters of transcript);
- `none`: one line, "Say whatever comes. There's no wrong answer."

Load appearances with `useKeyedLoad` as `app/part/[id].tsx` does, so a failed load shows Retry and not "no quotes". A fixed-bottom Record button calls `useRecording().beginRecord(option.id, { promptText: option.text, subject: option.subject })`; Task 4 guarantees retirement if the user leaves.

- [ ] **Step 4: Run the suite and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/prompt src/components/journal
git commit -m "feat: add prompt detail screen with context matched to the prompt"
```

---

### Task 8 (GOO-723): Remove the pager and update the docs

**Files:**
- Delete: `src/components/journal/recordHero/promptPagerState.ts` and its test, and pager code in `RecordHeroIdle.tsx`; delete `RecordHeroCard.tsx` and `recordHero/` entirely if nothing imports them (check with `grep -rn "recordHero\|RecordHeroCard" src app`)
- Modify: `context/intent/feature-guided-prompts.md` (Acceptance Criteria)
- Modify: `docs/plans/2026-07-01-home-card-layout-design.md` (status line)

- [ ] **Step 1: Delete dead code**

Remove the files above and their exports from `src/components/journal/index.ts`. Keep `yieldedContent.ts` if anything still imports it.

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

- [ ] **Step 3: Mark the old design superseded**

Change the status line of `2026-07-01-home-card-layout-design.md` to `**Status:** Superseded by docs/superpowers/specs/2026-09-23-home-tab-redo-design.md`.

- [ ] **Step 4: Run the full suite and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS at 100%, no unused exports flagged.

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
