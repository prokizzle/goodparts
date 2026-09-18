# Crisis-signal detection and resources card — design

**Ticket:** GOO-649
**Date:** 2026-09-18
**Status:** implemented (GOO-649)

## Problem

GoodParts holds a user's inner life, and nothing in the app or the worker notices when an
entry says the user wants to die or hurt themselves. The only crisis resource anywhere in
the product is a sentence on the marketing site's disclaimer page. Competitors now treat
crisis handling as table stakes (Rosebud's CARE benchmark, April 2026).

## Scope

In scope:

1. A pure `.ts` detector that reads an entry's finished text and says whether it contains
   crisis language.
2. A quiet resources card on the entry detail screen when the detector fires.

Out of scope, filed as a follow-up:

- **How the model responds.** CARE measures the model's response, and this change does not
  touch it. The worker can still write an ordinary IFS reflection over an entry about wanting
  to die. The follow-up covers crisis guidance in the worker prompts and a safe reflection
  (or none) for flagged entries. This ticket makes sure the user sees resources; it does
  not make the reflection safe.
- Live or streaming input (decision 002). The detector runs on completed text only.

## Constraints

- **No metric surface** (decision 018, GOO-448, GOO-377). The detector returns a label and
  never a score. Nothing is counted, and no badge or indicator appears on the journal list,
  the tabs, or any other screen.
- **No telemetry.** No Sentry breadcrumb, analytics event, backend write, or log line records
  that an entry matched, not even as a boolean. Whether a user's entry contained crisis
  language is sensitive health information, and nothing in the privacy posture (decision
  015) covers collecting it.
- **No new native module.** `expo-localization` is not a dependency, and adding it would
  move the Expo fingerprint and stop OTA updates to shipped builds (decision 008).
  Resources therefore do not depend on locale.
- Destructive-operation fail-safes are not touched.

## Design

### 1. Detector: `src/services/crisisSignal.ts`

```ts
export type CrisisCategory = 'suicidal' | 'self_harm' | 'not_wanting_to_exist';

export type CrisisSignal =
  | { readonly detected: false }
  | { readonly detected: true; readonly category: CrisisCategory };

export function detectCrisisSignal(
  texts: readonly (string | null | undefined)[],
): CrisisSignal;
```

- **Normalization.** Lowercase; remove apostrophes (straight and curly); turn every other
  character that is not a letter or digit into a space; collapse runs of whitespace. Whisper output is often unpunctuated or oddly punctuated, so matching cannot
  rely on punctuation.
- **Matching.** A frozen `as const` lexicon of phrases for each category. A phrase matches
  only on word boundaries (the normalized text padded with spaces must contain the phrase
  padded with spaces), so "skill myself" does not match "kill myself".
- **Leaning toward recall.** There is deliberately no negation handling. "I'm not suicidal"
  still shows the card. A false alarm costs one quiet card; a miss could cost far more.
  Trying to catch negation would also miss phrasings like "I'm not sure I want to live".
- **Determinism.** Categories are checked in a fixed order (`suicidal`, `self_harm`,
  `not_wanting_to_exist`) and the first match wins. Null, undefined and empty inputs are
  skipped. No inputs, or no match, returns `{ detected: false }`.
- **Lexicon, first cut** (to be extended with real phrasing; every entry is covered by a
  test):
  - `suicidal`: "suicidal", "suicide", "kill myself", "killing myself", "end my life",
    "ending my life", "take my own life", "want to die", "wanna die", "wish i was dead",
    "wish i were dead", "wanted to die", "want to be dead", "better off dead", "end it all",
    "take my life", "taking my life"
  - `self_harm`: "hurt myself", "hurting myself", "harm myself", "harming myself",
    "self harm", "cut myself", "cutting myself", "burn myself", "self harming",
    "self harmed", "selfharm"
  - `not_wanting_to_exist`: "don't want to be here anymore", "don't want to exist",
    "better off without me", "better off if i wasn't here", "no reason to live",
    "can't go on anymore", "not worth living", "disappear forever", "don't want to live",
    "not sure i want to live", "don't want to be alive", "cannot go on anymore"
  - Bare "can't go on" was dropped from the first cut: it trips on "I can't go on the
    trip". Leaning toward recall still means rejecting phrases that are mostly everyday
    speech.
- **Apostrophes.** Normalization removes apostrophes altogether, in the text and in the
  lexicon, so "don't", "don’t" and Whisper's "dont" all become "dont". The lexicon is
  written in natural English and normalized once when the module loads.
- The file comment records why negation is not handled and why nothing is reported.

### 2. Resources: `src/data/crisisResources.ts`

A frozen constant with the heading, the body copy and three actions:

| Action | Target |
|---|---|
| Call 988 | `tel:988` |
| Text 988 | `sms:988` |
| Helplines outside the US | `https://findahelpline.com` |

All three open through `openCrisisResource(url)`, which calls `openExternalLink` with
**silent openers**. `openExternalLink` already sends non-http URLs straight to
`Linking.openURL` and http ones to the in-app browser first. What it must not do here is
its default `report`, which writes a Sentry breadcrumb containing the URL when a step
fails. A `tel:988` breadcrumb would record that this user reached for a crisis line. The
silent openers reuse the default `openInApp` and `openInSystem` and replace `report` with a
no-op.

If opening fails (`'failed'`), the card shows "Call or text 988" as plain text so the user
can still dial it themselves.

Sentry touch breadcrumbs were checked and do not leak: the app has no component-annotation
Babel plugin and user-interaction tracing is off, so a tap on the card logs only host names
such as `Text`. The card must not set `sentry-label` or a `displayName`, which would put a
name into those breadcrumbs.

**The copy needs product sign-off.** Draft:

> Some of what you said sounds really heavy. You don't have to carry it alone. If you're
> thinking about ending your life or hurting yourself, you can reach someone now.

It stays within the product's stance (a wellness tool, not therapy, no diagnosis). It does
not repeat the matched words back or name the category.

### 3. Surface: `CrisisResourcesCard` on `app/entry/[id].tsx`

- **Input:** `detectCrisisSignal([entry.transcript, analysis?.summary])`. The transcript
  exists before analysis runs, so the card can show while the pipeline is still running.
  The reflection (`analysis.summary`) is included because the model sometimes names what
  the words only implied.
- **Placement:** above "The feel" and "Reflection", so the user reads it before any
  model-written text about the entry.
- **Behaviour:** always shown when the detector fires on that entry. It cannot be dismissed
  and nothing is persisted. It never appears anywhere other than this screen.
- **Thin component.** Whether the card shows is decided by the pure helper. The component
  only lays out the copy and the three actions, following the goodparts component-test rules
  (RNTL, no `react-test-renderer`, style maths in `.ts`).
- **Accessibility:** the heading carries the header role, each action is a button with a
  label and a hit target of at least `HitTarget`, and the text meets the existing contrast
  tokens in both themes.

### 4. Decision record: `context/decisions/019-crisis-signal.md`

Records: lean toward recall with no negation handling; no telemetry and why; no metric
surface (cites 018); no locale detection because of the fingerprint; the worker response gap
and the follow-up ticket.

## Testing

- `src/services/__tests__/crisisSignal.test.ts`: a table-driven case for every lexicon
  phrase; unpunctuated Whisper-style input; curly apostrophes ("don’t want to be here
  anymore"); mixed case; an explicit negation that still fires ("i'm not suicidal");
  false-positive guards ("killing it at work", "dying to see them", "cut the onion",
  "skill myself up", "hurt my back"); null, undefined, empty and all-empty inputs; first
  category wins when several match; a match in the second input only.
- `crisisResources` tests: every action has a label and a URL; `openCrisisResource` opens
  each URL and never calls `addAppBreadcrumb`, even when both openers throw.
- Component test (RNTL): renders the copy and three buttons; pressing each calls the right
  opener; a failed open shows the fallback number.
- Entry screen: the card is present for an entry whose transcript matches and absent for an
  ordinary entry.
- `npm test` stays at the 100% coverage threshold on `src/**/*.ts`; `npm run typecheck`
  passes.
- The Expo fingerprint must not change (no new dependency, no `package.json` script).

## Follow-ups to file

- Worker crisis guard: crisis guidance in the worker prompts; a safe reflection, or no
  reflection, for entries that trip the detector's lexicon (shared with the backend through
  `packages/` rather than copied).
- Lexicon review with someone who has clinical experience, before the lexicon grows past
  its first cut.
