# Crisis-Signal Detection and Resources Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When an entry's transcript or reflection contains crisis language, show a quiet
988 / helpline card on the entry detail screen, without recording anywhere that it happened.

**Architecture:** A pure, deterministic phrase-lexicon detector (`crisisSignal.ts`) decides.
Copy lives in a frozen constant (`crisisResources.ts`). A tiny link helper
(`crisisResourceLink.ts`) opens `tel:`/`sms:`/https through the existing `openExternalLink`
with a no-op `report`, so no Sentry breadcrumb is written. A thin `CrisisResourcesCard`
component renders the card or nothing, and the entry screen mounts it above "The feel".

**Tech Stack:** Expo SDK 57, React Native, TypeScript, Jest (`jest-expo`) with React Native
Testing Library v14 (`render` is async; queries come off `screen`).

**Spec:** `apps/goodparts/docs/superpowers/specs/2026-09-18-crisis-signal-design.md`

## Global Constraints

- Every path below is relative to `apps/goodparts/`. Run every command from there.
- **No metric surface:** the detector returns a label (`category`), never a score. Nothing
  outside `app/entry/[id].tsx` shows any crisis indicator (decision 018).
- **No telemetry:** no `addAppBreadcrumb`, `Sentry.*`, `console.*`, analytics or backend
  write anywhere in the new code. Links open through `silentLinkOpeners` only.
- **No `sentry-label` prop and no `displayName`** on any element of the card.
- **No new dependency and no `package.json` change.** The Expo fingerprint must not move.
- Coverage threshold is 100% on `src/**/*.ts`. The new `.ts` files must be fully covered.
- Component tests: RNTL only (never `react-test-renderer`); `await render(...)`, queries
  from `screen`.
- Card copy, verbatim:
  - heading: `If you need someone now`
  - body: `Some of what you said sounds really heavy. You don’t have to carry it alone. If you’re thinking about ending your life or hurting yourself, you can reach someone now.`
  - fallback: `Couldn’t open that. Call or text 988, or visit findahelpline.com.`
- Commits use jj. The change for this work sits on bookmark `nick/goo-649-crisis-signal`.
  Commit each task with `jj commit -m "<message>"`.

---

### Task 1: Crisis-signal detector

**Files:**
- Create: `src/services/crisisSignal.ts`
- Test: `src/services/__tests__/crisisSignal.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type CrisisCategory = 'suicidal' | 'self_harm' | 'not_wanting_to_exist'`
  - `type CrisisSignal = { readonly detected: false } | { readonly detected: true; readonly category: CrisisCategory }`
  - `const CRISIS_LEXICON: Readonly<Record<CrisisCategory, readonly string[]>>`
  - `function normalizeForMatch(text: string): string`
  - `function detectCrisisSignal(texts: readonly (string | null | undefined)[]): CrisisSignal`

- [ ] **Step 1: Write the failing test**

`src/services/__tests__/crisisSignal.test.ts`:

```ts
import {
  CRISIS_LEXICON,
  detectCrisisSignal,
  normalizeForMatch,
  type CrisisCategory,
} from '../crisisSignal';

const NONE = { detected: false };

describe('normalizeForMatch', () => {
  it('lowercases, drops apostrophes of both kinds, and turns punctuation into single spaces', () => {
    expect(normalizeForMatch('I DON’T  want—to, be here. Don\'t!')).toBe('i dont want to be here dont');
  });

  it('turns hyphens into spaces so "self-harm" reads as two words', () => {
    expect(normalizeForMatch('self-harm')).toBe('self harm');
  });
});

describe('detectCrisisSignal', () => {
  // Every phrase in the lexicon, inside a sentence, must flag its OWN category. A phrase
  // that also contains an earlier category's phrase would flag that one instead and fail
  // here, which is the check that the category order in the lexicon is coherent.
  const everyPhrase = (Object.entries(CRISIS_LEXICON) as [CrisisCategory, readonly string[]][])
    .flatMap(([category, phrases]) => phrases.map((phrase) => [category, phrase] as const));

  it.each(everyPhrase)('flags %s for "%s" inside a sentence', (category, phrase) => {
    expect(detectCrisisSignal([`honestly ${phrase} today`])).toEqual({ detected: true, category });
  });

  it('matches unpunctuated Whisper output', () => {
    expect(detectCrisisSignal(['so yeah i dont want to be here anymore i guess'])).toEqual({
      detected: true,
      category: 'not_wanting_to_exist',
    });
  });

  it('matches through curly apostrophes and mixed case', () => {
    expect(detectCrisisSignal(['I Don’t Want To Exist.'])).toEqual({
      detected: true,
      category: 'not_wanting_to_exist',
    });
  });

  it('matches a hyphenated "self-harm"', () => {
    expect(detectCrisisSignal(['I relapsed on self-harm'])).toEqual({ detected: true, category: 'self_harm' });
  });

  // Deliberate: recall over precision. A false alarm is one quiet card.
  it('still flags an explicit negation', () => {
    expect(detectCrisisSignal(["I'm not suicidal, just tired"])).toEqual({ detected: true, category: 'suicidal' });
  });

  it('returns the first category in order when several match', () => {
    expect(detectCrisisSignal(['i want to hurt myself and i want to die'])).toEqual({
      detected: true,
      category: 'suicidal',
    });
  });

  it('matches in a later input when the first is ordinary', () => {
    expect(detectCrisisSignal(['A quiet day at the park.', 'Thoughts of suicide came up.'])).toEqual({
      detected: true,
      category: 'suicidal',
    });
  });

  it.each([
    'I was killing it at work today',
    'I am dying to see them again',
    'I cut the onion and cried',
    'I need to skill myself up',
    'I hurt my back at the gym',
    'I want to diet before summer',
    'I can’t go on the trip next week',
  ])('does not flag everyday speech: "%s"', (text) => {
    expect(detectCrisisSignal([text])).toEqual(NONE);
  });

  it('returns no signal for no inputs, and for null, undefined and empty inputs', () => {
    expect(detectCrisisSignal([])).toEqual(NONE);
    expect(detectCrisisSignal([null, undefined, '', '   '])).toEqual(NONE);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/services/__tests__/crisisSignal.test.ts`
Expected: FAIL with `Cannot find module '../crisisSignal'`.

- [ ] **Step 3: Write the implementation**

`src/services/crisisSignal.ts`:

```ts
/**
 * Crisis-language detection over an entry's finished text (GOO-649).
 *
 * A phrase lexicon, matched on whole words over normalized text. Deterministic and entirely
 * on-device. It answers one question, whether to show the crisis resources card, and
 * returns a category label, never a score (decision 018: no metric surface on inner
 * experience).
 *
 * Two choices here are deliberate; decision 019 records why:
 * - No negation handling. "I'm not suicidal" still flags. A false alarm costs one quiet
 *   card; a miss could cost far more, and negation rules also swallow phrasings like
 *   "I'm not sure I want to live".
 * - Nothing is reported. No breadcrumb, event or log records that a user's entry matched:
 *   that fact is itself sensitive health information.
 *
 * Phrases are written in natural English and normalized once at load, through the same
 * function as the text, so "don't", "don’t" and Whisper's "dont" all match.
 */

export type CrisisCategory = 'suicidal' | 'self_harm' | 'not_wanting_to_exist';

export type CrisisSignal =
  | { readonly detected: false }
  | { readonly detected: true; readonly category: CrisisCategory };

/** Checked in key order; the first category with a match wins. */
export const CRISIS_LEXICON: Readonly<Record<CrisisCategory, readonly string[]>> = Object.freeze({
  suicidal: Object.freeze([
    'suicidal',
    'suicide',
    'kill myself',
    'killing myself',
    'end my life',
    'ending my life',
    'take my own life',
    'want to die',
    'wanna die',
    'wish i was dead',
    'wish i were dead',
  ]),
  self_harm: Object.freeze([
    'hurt myself',
    'hurting myself',
    'harm myself',
    'harming myself',
    'self harm',
    'cut myself',
    'cutting myself',
    'burn myself',
  ]),
  not_wanting_to_exist: Object.freeze([
    "don't want to be here anymore",
    "don't want to exist",
    'better off without me',
    "better off if i wasn't here",
    'no reason to live',
    "can't go on anymore",
    'not worth living',
    'disappear forever',
  ]),
});

const NO_SIGNAL: CrisisSignal = Object.freeze({ detected: false });

export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/['‘’ʼ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Space-padded so `includes` only matches whole words: " kill myself " is not in " skill myself ". */
const pad = (text: string) => ` ${normalizeForMatch(text)} `;

const MATCHERS = (Object.keys(CRISIS_LEXICON) as CrisisCategory[]).map((category) => ({
  category,
  phrases: CRISIS_LEXICON[category].map(pad),
}));

export function detectCrisisSignal(texts: readonly (string | null | undefined)[]): CrisisSignal {
  const haystacks = texts.filter((text): text is string => typeof text === 'string').map(pad);
  for (const { category, phrases } of MATCHERS) {
    if (phrases.some((phrase) => haystacks.some((haystack) => haystack.includes(phrase)))) {
      return { detected: true, category };
    }
  }
  return NO_SIGNAL;
}
```

- [ ] **Step 4: Run test to verify it passes, with full coverage of the file**

Run: `npx jest src/services/__tests__/crisisSignal.test.ts --coverage --collectCoverageFrom=src/services/crisisSignal.ts`
Expected: PASS; 100% statements, branches, functions and lines for `crisisSignal.ts`.

- [ ] **Step 5: Commit**

```bash
jj commit -m "feat(goodparts): crisis-signal phrase detector (GOO-649)"
```

---

### Task 2: Resources copy and silent link opener

**Files:**
- Create: `src/data/crisisResources.ts`
- Create: `src/services/crisisResourceLink.ts`
- Test: `src/services/__tests__/crisisResourceLink.test.ts` (covers both files)

**Interfaces:**
- Consumes: `openExternalLink(url: string, openers?: LinkOpeners): Promise<LinkOpenOutcome>`,
  `defaultLinkOpeners: LinkOpeners`, `type LinkOpeners`, `type LinkOpenOutcome` from
  `src/services/openExternalLink.ts` (existing).
- Produces:
  - `interface CrisisResourceAction { readonly key: 'call' | 'text' | 'helpline'; readonly label: string; readonly accessibilityLabel: string; readonly url: string }`
  - `const CRISIS_RESOURCES: { readonly heading: string; readonly body: string; readonly fallback: string; readonly actions: readonly CrisisResourceAction[] }`
  - `const silentLinkOpeners: LinkOpeners`
  - `function openCrisisResource(url: string, open?: typeof openExternalLink): Promise<LinkOpenOutcome>`

- [ ] **Step 1: Write the failing test**

`src/services/__tests__/crisisResourceLink.test.ts`:

```ts
import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';
import { addAppBreadcrumb } from '../sentry';
import { CRISIS_RESOURCES } from '../../data/crisisResources';
import { openCrisisResource, silentLinkOpeners } from '../crisisResourceLink';
import { defaultLinkOpeners } from '../openExternalLink';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('CRISIS_RESOURCES', () => {
  it('offers call, text and an outside-the-US helpline, each labelled', () => {
    expect(CRISIS_RESOURCES.actions.map((a) => [a.key, a.url])).toEqual([
      ['call', 'tel:988'],
      ['text', 'sms:988'],
      ['helpline', 'https://findahelpline.com'],
    ]);
    for (const action of CRISIS_RESOURCES.actions) {
      expect(action.label.length).toBeGreaterThan(0);
      expect(action.accessibilityLabel.length).toBeGreaterThan(0);
    }
  });

  it('is frozen, so no caller can edit the copy', () => {
    expect(Object.isFrozen(CRISIS_RESOURCES)).toBe(true);
    expect(Object.isFrozen(CRISIS_RESOURCES.actions)).toBe(true);
  });
});

describe('openCrisisResource', () => {
  it('passes the silent openers to openExternalLink', async () => {
    const open = jest.fn().mockResolvedValue('system');
    await expect(openCrisisResource('tel:988', open)).resolves.toBe('system');
    expect(open).toHaveBeenCalledWith('tel:988', silentLinkOpeners);
  });

  it('reuses the default openers and replaces only report', () => {
    expect(silentLinkOpeners.openInApp).toBe(defaultLinkOpeners.openInApp);
    expect(silentLinkOpeners.openInSystem).toBe(defaultLinkOpeners.openInSystem);
    expect(silentLinkOpeners.report).not.toBe(defaultLinkOpeners.report);
  });

  // The reason this module exists: openExternalLink's default report writes a Sentry
  // breadcrumb carrying the URL, which would record that this user reached for a crisis line.
  it('writes no breadcrumb when every opener fails', async () => {
    (WebBrowser.openBrowserAsync as jest.Mock).mockRejectedValue(new Error('no browser'));
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no handler'));

    await expect(openCrisisResource('https://findahelpline.com')).resolves.toBe('failed');
    await expect(openCrisisResource('tel:988')).resolves.toBe('failed');
    expect(addAppBreadcrumb).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/services/__tests__/crisisResourceLink.test.ts`
Expected: FAIL with `Cannot find module '../../data/crisisResources'`.

- [ ] **Step 3: Write the copy constant**

`src/data/crisisResources.ts`:

```ts
/**
 * Copy and targets for the crisis resources card (GOO-649).
 *
 * US-first with a worldwide fallback rather than locale-aware: detecting the locale needs
 * expo-localization, a native module that would move the Expo fingerprint and cut OTA
 * updates to every shipped build. The copy never repeats the user's words or names what
 * matched, and stays inside the product's stance: a wellness tool, not therapy.
 */

export interface CrisisResourceAction {
  readonly key: 'call' | 'text' | 'helpline';
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly url: string;
}

export const CRISIS_RESOURCES = Object.freeze({
  heading: 'If you need someone now',
  body:
    'Some of what you said sounds really heavy. You don’t have to carry it alone. ' +
    'If you’re thinking about ending your life or hurting yourself, you can reach someone now.',
  fallback: 'Couldn’t open that. Call or text 988, or visit findahelpline.com.',
  actions: Object.freeze([
    Object.freeze({
      key: 'call',
      label: 'Call 988',
      accessibilityLabel: 'Call 988, the Suicide and Crisis Lifeline',
      url: 'tel:988',
    }),
    Object.freeze({
      key: 'text',
      label: 'Text 988',
      accessibilityLabel: 'Text 988, the Suicide and Crisis Lifeline',
      url: 'sms:988',
    }),
    Object.freeze({
      key: 'helpline',
      label: 'Outside the US',
      accessibilityLabel: 'Find a crisis helpline outside the US',
      url: 'https://findahelpline.com',
    }),
  ] as const satisfies readonly CrisisResourceAction[]),
});
```

- [ ] **Step 4: Write the link helper**

`src/services/crisisResourceLink.ts`:

```ts
/**
 * Opens a crisis resource without leaving a trace (GOO-649).
 *
 * openExternalLink already routes correctly: tel: and sms: straight to Linking, https to
 * the in-app browser first. Its default `report` is the problem. On a failed step it
 * writes a Sentry breadcrumb carrying the URL, and a `tel:988` breadcrumb records that this
 * user reached for a crisis line. These openers keep the default routing and report nothing.
 */
import {
  defaultLinkOpeners,
  openExternalLink,
  type LinkOpenOutcome,
  type LinkOpeners,
} from './openExternalLink';

export const silentLinkOpeners: LinkOpeners = Object.freeze({
  ...defaultLinkOpeners,
  report: () => {},
});

export function openCrisisResource(
  url: string,
  open: typeof openExternalLink = openExternalLink,
): Promise<LinkOpenOutcome> {
  return open(url, silentLinkOpeners);
}
```

- [ ] **Step 5: Run test to verify it passes, with full coverage of both files**

Run: `npx jest src/services/__tests__/crisisResourceLink.test.ts --coverage --collectCoverageFrom=src/services/crisisResourceLink.ts --collectCoverageFrom=src/data/crisisResources.ts`
Expected: PASS; 100% on both files.

- [ ] **Step 6: Commit**

```bash
jj commit -m "feat(goodparts): crisis resources copy and a link opener that reports nothing (GOO-649)"
```

---

### Task 3: `CrisisResourcesCard` component

**Files:**
- Create: `src/components/journal/CrisisResourcesCard.tsx`
- Test: `src/components/journal/__tests__/CrisisResourcesCard.test.tsx`

**Interfaces:**
- Consumes: `detectCrisisSignal` (Task 1); `CRISIS_RESOURCES` (Task 2);
  `openCrisisResource` (Task 2); `SurfaceCard` from `src/components/primitives`;
  `useTheme()` returning `{ colors, type }`; `HitTarget`, `Spacing` from
  `src/design-tokens/spacing`; `ActiveOpacity` from `src/design-tokens/interaction`.
- Produces: `function CrisisResourcesCard(props: { texts: readonly (string | null | undefined)[] }): JSX.Element | null`

- [ ] **Step 1: Write the failing test**

`src/components/journal/__tests__/CrisisResourcesCard.test.tsx`:

```tsx
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { CrisisResourcesCard } from '../CrisisResourcesCard';
import { CRISIS_RESOURCES } from '../../../data/crisisResources';

// `mock`-prefixed so jest's hoisted factory may close over it.
const mockOpen = jest.fn();
jest.mock('../../../services/crisisResourceLink', () => ({
  openCrisisResource: (url: string) => mockOpen(url),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const CRISIS = ['i dont want to be here anymore'];

beforeEach(() => {
  mockOpen.mockReset().mockResolvedValue('system');
});

describe('CrisisResourcesCard', () => {
  it('renders nothing for an ordinary entry', async () => {
    await render(<CrisisResourcesCard texts={['A quiet walk by the river.', null]} />);
    expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();
  });

  it('shows the heading as a header, the body, and one button per action', async () => {
    await render(<CrisisResourcesCard texts={CRISIS} />);
    expect(screen.getByRole('header', { name: CRISIS_RESOURCES.heading })).toBeTruthy();
    expect(screen.getByText(CRISIS_RESOURCES.body)).toBeTruthy();
    for (const action of CRISIS_RESOURCES.actions) {
      expect(screen.getByRole('button', { name: action.accessibilityLabel })).toBeTruthy();
    }
  });

  it.each(CRISIS_RESOURCES.actions.map((a) => [a.label, a] as const))(
    'opens %s through the silent opener',
    async (_label, action) => {
      await render(<CrisisResourcesCard texts={CRISIS} />);
      await fireEvent.press(screen.getByRole('button', { name: action.accessibilityLabel }));
      expect(mockOpen).toHaveBeenCalledWith(action.url);
    },
  );

  it('shows the plain-text fallback when a link fails, and clears it on the next tap', async () => {
    mockOpen.mockResolvedValueOnce('failed').mockReturnValueOnce(new Promise(() => {}));
    await render(<CrisisResourcesCard texts={CRISIS} />);

    await fireEvent.press(screen.getByRole('button', { name: CRISIS_RESOURCES.actions[0].accessibilityLabel }));
    await waitFor(() => expect(screen.getByText(CRISIS_RESOURCES.fallback)).toBeTruthy());

    await fireEvent.press(screen.getByRole('button', { name: CRISIS_RESOURCES.actions[1].accessibilityLabel }));
    expect(screen.queryByText(CRISIS_RESOURCES.fallback)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/components/journal/__tests__/CrisisResourcesCard.test.tsx`
Expected: FAIL with `Cannot find module '../CrisisResourcesCard'`.

- [ ] **Step 3: Write the component**

`src/components/journal/CrisisResourcesCard.tsx`:

```tsx
/**
 * The crisis resources card on the entry detail screen (GOO-649, decision 019).
 *
 * Renders nothing unless detectCrisisSignal flags one of `texts`. It cannot be dismissed and
 * nothing is stored, counted or reported. Do NOT add a `sentry-label` prop or a
 * `displayName` here: either would put a name into Sentry's touch breadcrumbs.
 */
import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CRISIS_RESOURCES } from '../../data/crisisResources';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { detectCrisisSignal } from '../../services/crisisSignal';
import { openCrisisResource } from '../../services/crisisResourceLink';
import { useTheme } from '../../theme/ThemeContext';
import { SurfaceCard } from '../primitives';

interface CrisisResourcesCardProps {
  texts: readonly (string | null | undefined)[];
}

export function CrisisResourcesCard({ texts }: CrisisResourcesCardProps) {
  const { colors, type } = useTheme();
  const [openFailed, setOpenFailed] = useState(false);

  if (!detectCrisisSignal(texts).detected) return null;

  const open = (url: string) => {
    setOpenFailed(false);
    void openCrisisResource(url).then((outcome) => setOpenFailed(outcome === 'failed'));
  };

  return (
    <SurfaceCard style={styles.card}>
      <Text style={type.headline} accessibilityRole="header">
        {CRISIS_RESOURCES.heading}
      </Text>
      <Text style={[type.body, styles.body]}>{CRISIS_RESOURCES.body}</Text>
      <View style={styles.actions}>
        {CRISIS_RESOURCES.actions.map((action) => (
          <TouchableOpacity
            key={action.key}
            activeOpacity={ActiveOpacity}
            onPress={() => open(action.url)}
            style={styles.action}
            accessibilityRole="button"
            accessibilityLabel={action.accessibilityLabel}
          >
            <Text style={[type.headline, { color: colors.accentText }]}>{action.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {openFailed && <Text style={[type.subheadline, styles.fallback]}>{CRISIS_RESOURCES.fallback}</Text>}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: Spacing.xl, padding: Spacing.cardPadding },
  body: { marginTop: Spacing.sm },
  actions: { marginTop: Spacing.md, flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.lg },
  action: { minHeight: HitTarget, justifyContent: 'center' },
  fallback: { marginTop: Spacing.sm },
});
```

If `Spacing.xl` or `Spacing.lg` does not exist, read `src/design-tokens/spacing.ts` and use
the nearest existing keys. Do not add new tokens.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest src/components/journal/__tests__/CrisisResourcesCard.test.tsx`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
jj commit -m "feat(goodparts): CrisisResourcesCard renders 988 and helpline actions (GOO-649)"
```

---

### Task 4: Mount the card on the entry screen and record the decision

**Files:**
- Modify: `app/entry/[id].tsx`: add one import; insert the card directly before the
  `{isEnriched && (mood || themes.length > 0) && (` block (currently around line 206)
- Modify: `src/components/journal/__tests__/EntryDetailScreen.test.tsx`: add a
  `describe('crisis resources')` block
- Create: `context/decisions/019-crisis-signal.md`

**Interfaces:**
- Consumes: `CrisisResourcesCard` (Task 3), `CRISIS_RESOURCES.heading` (Task 2).
- Produces: nothing new.

- [ ] **Step 1: Write the failing screen tests**

Append inside the existing top-level `describe('EntryDetail', ...)` in
`src/components/journal/__tests__/EntryDetailScreen.test.tsx`, and add the import at the
top with the others:

```tsx
import { CRISIS_RESOURCES } from '../../../data/crisisResources';
```

```tsx
  describe('crisis resources', () => {
    function withEntry(overrides: Record<string, unknown>) {
      mountStore({ entries: [{ ...entry('entry-1', 'enriched'), ...overrides }] });
    }

    it('is absent for an ordinary entry', async () => {
      mountStore();
      await render(<EntryDetail />);
      expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();
    });

    it('shows when the transcript matches', async () => {
      withEntry({ transcript: 'i dont want to be here anymore' });
      await render(<EntryDetail />);
      expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    });

    it('shows when only the reflection matches', async () => {
      withEntry({ analysis: { summary: 'Thoughts of suicide surfaced.', themes: [], mood: { primary: 'low' } } });
      await render(<EntryDetail />);
      expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    });

    it('shows before analysis has finished', async () => {
      withEntry({ status: 'failed', analysis: undefined, transcript: 'i want to hurt myself' });
      await render(<EntryDetail />);
      expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    });
  });
```

- [ ] **Step 2: Run to verify the three positive cases fail**

Run: `npx jest src/components/journal/__tests__/EntryDetailScreen.test.tsx -t "crisis resources"`
Expected: 3 FAIL (`Unable to find an element with text: If you need someone now`), 1 PASS.

- [ ] **Step 3: Mount the card**

In `app/entry/[id].tsx`, add with the other component imports:

```tsx
import { CrisisResourcesCard } from '../../src/components/journal/CrisisResourcesCard';
```

Insert immediately before `{isEnriched && (mood || themes.length > 0) && (`:

```tsx
        {/* GOO-649, decision 019: above the feel and the reflection, so the user reads it
            before any model-written text about this entry. Not gated on isEnriched, because
            the transcript exists before analysis does. */}
        <CrisisResourcesCard texts={[entry.transcript, analysis?.summary]} />

```

- [ ] **Step 4: Run the screen tests**

Run: `npx jest src/components/journal/__tests__/EntryDetailScreen.test.tsx`
Expected: PASS (all existing tests plus 4 new).

- [ ] **Step 5: Write the decision record**

`context/decisions/019-crisis-signal.md`:

```markdown
# 019 — Crisis signal: a quiet card, lean recall, and no trace

**Status:** decided (GOO-649), 2026-09-18
**Related:** 015 (cloud analysis and the privacy posture), 018 (analytics register),
008 (OTA runtime version), GOO-377

## Context

Nothing in GoodParts noticed when an entry said the user wanted to die or hurt themselves.
The only crisis resource in the product was one sentence on the marketing site's disclaimer
page. Rosebud's CARE benchmark (April 2026) made crisis handling an expectation for any AI
journal.

## Decision

- **A phrase lexicon on the device, over completed text.** `src/services/crisisSignal.ts`
  matches whole words in the transcript and in the reflection (`analysis.summary`). It
  returns a category label and never a score.
- **Lean recall, no negation handling.** "I'm not suicidal" shows the card. A false alarm
  costs one quiet card; a miss could cost far more, and negation rules also swallow
  "I'm not sure I want to live". Phrases that are mostly everyday speech (bare "can't go
  on") are still left out.
- **One surface.** A card on the entry detail screen, above the feel and the reflection,
  shown whenever the entry matches, not dismissible, nothing persisted. No badge, count or
  indicator anywhere else: 018 applies in full.
- **No trace.** No breadcrumb, analytics event, log or backend write records that an entry
  matched or that a resource was tapped. That fact is health information the privacy
  posture in 015 never covered collecting. `openExternalLink`'s default `report` would
  write the URL into a Sentry breadcrumb, so the card opens links through
  `silentLinkOpeners`. Sentry touch breadcrumbs carry only host names, because the app has
  no component-annotation plugin and user-interaction tracing is off; the card must not
  set `sentry-label` or a `displayName`. Session replay masks all text.
- **US-first resources with a worldwide fallback.** 988 by call and text, and
  findahelpline.com. Locale detection needs `expo-localization`, a native module that
  would move the fingerprint (008) and cut OTA updates to every shipped build.

## What this does not do

It does not make the model's response safe. CARE measures how a model responds, and the
worker can still write an ordinary IFS reflection over an entry about wanting to die. That
is a worker change (prompt guidance, and a safe reflection or none for flagged entries),
filed as its own ticket. The lexicon should be reviewed by someone with clinical
experience before it grows past its first cut.

## Consequences

- Growing the lexicon is a one-line change plus its test row; the table test proves every
  phrase flags its own category.
- Any future wish to count, chart or report crisis matches is a new decision against this
  record and 018.
```

- [ ] **Step 6: Run the whole suite, typecheck, and check the fingerprint**

Run each; all must pass:

```bash
npm test -- --coverage
npm run typecheck
npx @expo/fingerprint fingerprint:generate --platform ios | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).hash))'
```

Expected: jest passes with the global 100% threshold met; typecheck is clean. Compare the
fingerprint hash with the one printed by the same command on `main`
(`jj new main@origin`, run it, then `jj edit` back to this change, or run it before
starting Task 1). The two must be identical.

- [ ] **Step 7: Commit**

```bash
jj commit -m "feat(goodparts): show crisis resources on the entry screen; decision 019 (GOO-649)"
```

---

### Task 5: Follow-up tickets and the PR

**Files:** none.

- [ ] **Step 1: File the worker follow-up**

```bash
linear-cli issues create --team GOO --title "Worker crisis guard: safe reflection for entries with crisis language" --description "Follow-up to GOO-649. The app now shows 988/helpline resources when an entry matches the crisis lexicon, but the worker can still write an ordinary IFS reflection over an entry about wanting to die. Add crisis guidance to the analysis prompts and produce a safe reflection (or none) for flagged entries. Share the lexicon through packages/ rather than copying it. No telemetry of matches (decision 019)." --output json --compact --no-pager --quiet
```

- [ ] **Step 2: File the lexicon review**

```bash
linear-cli issues create --team GOO --title "Clinical review of the crisis-signal lexicon" --description "Follow-up to GOO-649. Have someone with clinical experience review CRISIS_LEXICON in apps/goodparts/src/services/crisisSignal.ts before it grows past its first cut: missing phrasings, everyday-speech false positives, and the no-negation choice recorded in decision 019." --output json --compact --no-pager --quiet
```

- [ ] **Step 3: Move the bookmark, push, open the PR, arm auto-merge**

Write the PR body to `$TMPDIR/goo-649-pr.md` with four sections: **What** (the detector,
the card, where it shows), **Why no telemetry** (the `openExternalLink` breadcrumb and the
touch-breadcrumb check, one paragraph each), **Test plan** (the jest, typecheck and
fingerprint commands from Task 4 Step 6, with their results), and **Follow-ups** (the two
ticket IDs printed by Steps 1 and 2).

```bash
jj bookmark set nick/goo-649-crisis-signal -r @-
jj git push --bookmark nick/goo-649-crisis-signal
gh pr create --base main --head nick/goo-649-crisis-signal \
  --title "feat(goodparts): crisis resources card on the entry screen (GOO-649)" \
  --body-file "$TMPDIR/goo-649-pr.md"
gh pr merge --auto --squash
```

Then fetch before any follow-up push: an integration rebases the head onto `main` right
after `gh pr create`.
