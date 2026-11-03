---
name: GoodParts
description: Forest and Linen. A quiet notebook in sage, linen and terracotta, where the parts carry the colour.
colors:
  primary: "#3f5038"
  primary-deep: "#2e3b2a"
  secondary: "#5c6b5a"
  accent: "#c4956a"
  accent-deep: "#a67a4f"
  accent-text: "#80582f"
  background: "#f4f1ec"
  surface: "#e3ddd4"
  surface-deep: "#d5cdbe"
  surface-card: "#ffffff"
  surface-pressed: "#f0ebe2"
  surface-floating: "#ffffff"
  text-primary: "#2e3b2a"
  text-secondary: "#586552"
  text-muted: "#5e645b"
  text-on-primary: "#ffffff"
  error: "#c45b4a"
  error-text: "#8f4236"
  success: "#5c8a54"
  manager: "#4b524a"
  exile: "#8b6b5a"
  firefighter: "#c4956a"
  protector: "#626c90"
  self-energy: "#a8b5a0"
  unknown: "#7f867d"
  hairline: "rgba(46,59,42,0.07)"
  hairline-strong: "rgba(46,59,42,0.18)"
  dark-primary: "#a8b5a0"
  dark-primary-deep: "#b9cdad"
  dark-secondary: "#9aa896"
  dark-accent: "#c4ad88"
  dark-accent-deep: "#c4956a"
  dark-accent-text: "#c4ad88"
  dark-background: "#1a1e18"
  dark-surface: "#2a2f28"
  dark-surface-deep: "#343a31"
  dark-surface-card: "#232821"
  dark-surface-pressed: "#2f352d"
  dark-surface-floating: "#343a31"
  dark-text-primary: "#e8e4de"
  dark-text-secondary: "#9da89a"
  dark-text-muted: "#8e9a83"
  dark-text-on-primary: "#1a1e18"
  dark-error: "#d97a68"
  dark-error-text: "#df8f80"
  dark-success: "#84b078"
  dark-manager: "#98a794"
  dark-exile: "#f6c1a2"
  dark-firefighter: "#b19563"
  dark-protector: "#abbbe2"
  dark-self-energy: "#a4b596"
  dark-unknown: "#c4cbc2"
  dark-hairline: "rgba(255,255,255,0.08)"
  dark-hairline-strong: "rgba(255,255,255,0.18)"
typography:
  display:
    fontFamily: "DMSerifDisplay-Regular, DM Serif Display, serif"
    fontSize: "34pt"
    fontWeight: 400
    lineHeight: "38pt"
    letterSpacing: "-0.3pt"
  title:
    fontFamily: "DMSerifDisplay-Regular, DM Serif Display, serif"
    fontSize: "28pt"
    fontWeight: 400
    lineHeight: "32pt"
  title2:
    fontFamily: "DMSerifDisplay-Regular, DM Serif Display, serif"
    fontSize: "22pt"
    fontWeight: 400
    lineHeight: "26pt"
  title3:
    fontFamily: "DMSerifDisplay-Regular, DM Serif Display, serif"
    fontSize: "20pt"
    fontWeight: 400
    lineHeight: "24pt"
  headline:
    fontFamily: "DMSans-Bold, DM Sans, sans-serif"
    fontSize: "17pt"
    fontWeight: 600
    lineHeight: "22pt"
  body:
    fontFamily: "DMSans-Regular, DM Sans, sans-serif"
    fontSize: "17pt"
    fontWeight: 400
    lineHeight: "24pt"
  journalBody:
    fontFamily: "DMSans-Regular, DM Sans, sans-serif"
    fontSize: "17pt"
    fontWeight: 400
    lineHeight: "25pt"
  subheadline:
    fontFamily: "DMSans-Regular, DM Sans, sans-serif"
    fontSize: "15pt"
    fontWeight: 400
    lineHeight: "20pt"
  callout:
    fontFamily: "DMSans-Regular, DM Sans, sans-serif"
    fontSize: "14pt"
    fontWeight: 400
    lineHeight: "19pt"
  footnote:
    fontFamily: "DMSans-Regular, DM Sans, sans-serif"
    fontSize: "13pt"
    fontWeight: 400
    lineHeight: "18pt"
  caption:
    fontFamily: "DMSans-Regular, DM Sans, sans-serif"
    fontSize: "12pt"
    fontWeight: 400
    lineHeight: "16pt"
  sectionEyebrow:
    fontFamily: "DMSans-Bold, DM Sans, sans-serif"
    fontSize: "12pt"
    fontWeight: 600
    letterSpacing: "1.5pt"
  chipLabel:
    fontFamily: "DMSans-Bold, DM Sans, sans-serif"
    fontSize: "11.5pt"
    fontWeight: 600
    letterSpacing: "0.3pt"
  tabLabel:
    fontFamily: "DMSans-Bold, DM Sans, sans-serif"
    fontSize: "10pt"
    fontWeight: 600
    letterSpacing: "0.3pt"
  journalTime:
    fontFamily: "DMSans-Regular, DM Sans, sans-serif"
    fontSize: "12pt"
    fontWeight: 400
    fontFeature: "tnum"
rounded:
  xs: "4pt"
  sm: "8pt"
  md: "12pt"
  lg: "14pt"
  xl: "16pt"
  xxl: "22pt"
  pill: "999pt"
spacing:
  xs: "4pt"
  sm: "8pt"
  md: "12pt"
  lg: "16pt"
  xl: "20pt"
  xxl: "24pt"
  xxxl: "32pt"
  screen-horizontal: "20pt"
components:
  surface-card:
    backgroundColor: "{colors.surface-card}"
    rounded: "{rounded.lg}"
    padding: "16pt"
  part-chip:
    textColor: "{colors.manager}"
    typography: "{typography.chipLabel}"
    rounded: "{rounded.pill}"
    padding: "4pt 9pt"
    height: "24pt"
  filter-chip:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.pill}"
    height: "36pt"
  button-speak-freely:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.text-on-primary}"
    typography: "{typography.headline}"
    rounded: "{rounded.pill}"
    height: "52pt"
  button-speak-freely-pressed:
    backgroundColor: "{colors.primary-deep}"
    textColor: "{colors.text-on-primary}"
    rounded: "{rounded.pill}"
    height: "52pt"
  button-record-prompt:
    textColor: "{colors.accent-text}"
    typography: "{typography.callout}"
    rounded: "{rounded.pill}"
    height: "36pt"
  record-orb:
    backgroundColor: "{colors.primary}"
    rounded: "{rounded.pill}"
    size: "84pt"
  stop-orb:
    backgroundColor: "{colors.error}"
    rounded: "{rounded.pill}"
    size: "78pt"
  icon-button:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.pill}"
    size: "44pt"
  logo-mark:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.text-on-primary}"
    size: "30pt"
  paywall-plan-card:
    backgroundColor: "{colors.surface-card}"
    rounded: "{rounded.lg}"
  top-bar:
    backgroundColor: "{colors.background}"
    height: "54pt"
---

# Design System: GoodParts

## Overview

**Creative North Star: "Forest and Linen"** (a working name: no visual direction is recorded in a
decision or by Nick, so this names what the code already is.)

GoodParts looks like a private notebook kept outdoors: linen paper (`background`), white cards
laid on it, deep forest ink for text and the one main action, and a terracotta accent used
sparingly, as a fill, never as text. The display face is DM Serif Display, a soft high-contrast
serif that heads screens and names things; everything a person reads at length is DM Sans. The
interface itself is nearly colourless. Colour belongs to the parts: each IFS role has its own
hue, and those hues are the brightest things on most screens.

Density is calm: one column, a 20pt screen margin, cards with 16pt padding, and motion that only
ever drifts or breathes. The shell is native on each OS (a SwiftUI tab bar on iOS, a Material 3
navigation bar on Android); the screens inside are one shared design. Light and dark are both
first-class and follow the system unless the person picks one.

The tokens live in `src/design-tokens/` and are reached through `useTheme()`
(`src/theme/ThemeContext.tsx`). Much of the app still bypasses them; the Do's and Don'ts list
where.

**Key Characteristics:**

- Linen canvas, white cards, forest ink; terracotta as a quiet fill.
- Serif for names and headings (never below 20pt), sans for everything read.
- Role colours carry meaning and are tuned to stay distinct under colour blindness.
- Elevation is a warm shadow in light mode and a lighter surface in dark mode.
- A native tab bar per OS; everything else shared.
- Motion is slow and optional: every loop stops under Reduce Motion.

## Colors

A sage-and-linen neutral world with one terracotta accent and five role hues that do the
signalling, plus a Self energy tint.

### Primary

- **Forest Ink** (`primary` #3f5038, dark #a8b5a0): the main action fill (Speak freely, the record
  orb, paywall buttons), the active tab, the logo mark. In dark mode it inverts to a pale sage
  with `text-on-primary` going dark.
- **Deep Forest** (`primary-deep` #2e3b2a, dark #b9cdad): the pressed state of a primary fill.
- **Terracotta** (`accent` #c4956a, dark #c4ad88): fills only, usually at 24 alpha (the prompt
  card's Record pill). As text it fails AA, so text uses **Terracotta Text** (`accent-text`
  #80582f) instead (GOO-438, `colors.ts:7-21`).

### Secondary

The five part roles (`colors.ts:67-79`, dark `181-194`): **Manager** (#4b524a), **Exile**
(#8b6b5a), **Firefighter** (#c4956a), **Protector** (#626c90) and **Unknown** (#7f867d, labelled
"Unsettled" in `ROLE_LABELS`). Those five are the only roles `ROLE_LABELS` and `makeRoles` know,
and each pair of them is held apart under colour-vision simulation by `cvdSeparability.test.ts`
(GOO-445). **Self energy** (`selfEnergy` #a8b5a0, dark #a4b596) is a palette token beside them,
not a sixth role: no part carries it, and the separability test does not cover it. Resolve a role's colour through
`roleCategoryToColor` (`colors.ts:254-261`), never by hex.

### Neutral

- **Linen** (`background` #f4f1ec, dark #1a1e18): the canvas, the splash and the Android night
  background (`app.json`).
- A lightness ladder of surfaces (GOO-436): `surface` #e3ddd4, `surface-deep` #d5cdbe,
  `surface-card` white, `surface-pressed` #f0ebe2, `surface-overlay` and `surface-floating` white;
  in dark mode they climb from #232821 to #343a31.
- Text: `text-primary` #2e3b2a, `text-secondary` #586552, `text-muted` #5e645b. Each meets AA on
  the canvas, as noted per token in `colors.ts`.
- **Hairlines**, not grey borders: `hairline` (forest at 7%) and `hairline-strong` (18%); white
  at 8% and 18% in dark mode.
- `error` #c45b4a is a fill (the stop orb); `error-text` #8f4236 is its text form. `success`
  #5c8a54.

### Named Rules

**The Parts Carry the Colour Rule.** Chrome stays sage, linen and white; the saturated hues are
the five roles. A screen's brightest mark should be a part.

**The Fill-Not-Text Rule.** Terracotta and error red are fills. Text in those families uses
`accent-text` and `error-text`, which pass AA.

**The Both-Themes Rule.** Every colour key exists in `Colors` and `ColorsDark`
(`ColorsDark satisfies ThemeColors`); a new colour without its dark value does not compile.

## Typography

**Display Font:** DM Serif Display (`DMSerifDisplay-Regular`, loaded in `app/_layout.tsx`)
**Body Font:** DM Sans (`DMSans-Regular`; `DMSans-Bold` maps to the 700 file and is declared as
weight 600)

**Character:** a soft, bookish serif names things (screen titles, part names, the recording
timer) over a plain geometric sans that does all the reading.

### Hierarchy

- **Display** (34/38, -0.3 tracking): the largest screen heads.
- **Title, Title 2, Title 3** (28/32, 22/26, 20/24): screen and card heads. Title 3 is the serif
  floor (GOO-446): below 20pt DM Serif Display reads wrong, so smaller heads switch to sans.
- **Headline** (17/22, 600) and **Body** (17/24): the sans workhorses. **Journal body** (17/25)
  is body with one more point of leading, for entries.
- **Subheadline, Callout, Footnote, Caption** (15/20, 14/19, 13/18, 12/16): supporting text.
- **Labels:** `sectionEyebrow` (12, 1.5 tracking, uppercase), `chipLabel` (11.5), `tabLabel`
  (10), the micro and badge labels (10 to 11, 0.5 to 1.5 tracking), all at weight 600 or 700.
- **Journal time** (12, tabular figures).

`makeTypography` (`typography.ts:108`) scales size and line height by the in-app text size
(small 0.9, medium 1, large 1.15, `appearancePreferences.ts`); tracking does not scale. The OS
font scale applies on top. Static variants carry no colour; `typography.ts:76-102` assigns each a
text role.

### Named Rules

**The Serif Floor Rule.** Serif at 20pt and up only. Anything smaller is DM Sans.

**The Variant-Not-Number Rule.** Text takes a `Typography` variant, so the in-app text size
reaches it. An inline `fontSize` skips that scale (see Don'ts).

## Layout

One column with a 20pt screen margin (`Spacing.screenHorizontal`) on a 4pt base: 4, 8, 12, 16,
20, 24, 32 (`spacing.ts:7-18`). Cards pad 16; sections sit 24 apart. The top bar is a 54pt
sibling of the tabs, not a navigation header: linen, a hairline under it, the logo mark on the
left and actions on the right (`AppTopBar.tsx`, `appTopBarMetrics.ts`). Root screens push from
the right; the entry-delete review rises from the bottom (`app/_layout.tsx`).

Touch targets are 44pt on iOS and 48dp on Android (`HitTarget`, `spacing.ts:38-42`);
`hitSlopToReach` extends a small control's reach rather than enlarging it. Layering uses
`ZIndex`: base 0, raised 1, header 10, overlay 100, toast 1000 (`zIndex.ts`).

### Named Rules

**The One Column Rule.** Content runs in a single column at the screen margin; the app is phone
only (`supportsTablet: false`).

## Elevation & Depth

Light mode lifts cards with warm, soft shadows; dark mode never draws them and lifts with a
lighter surface plus a hairline instead (`spacing.ts:76-122`).

- `cardWarm` (forest #2e3b2a, y 2, 5%, blur 12): the elevated card.
- `card` (black, y 2, 8%, blur 6): the logo mark and plain cards.
- `cardSubtle` (y 1, 4%, blur 1), `toast` (y 4, 12%, blur 12).
- `hero` (y 2, 40%, blur 4): the only shadow drawn in both themes, on the record orb.

There is no blur and no Liquid Glass of the app's own; the only glass is the system's, in the
iOS tab bar.

### Named Rules

**The Surface-Climbs-in-the-Dark Rule.** In dark mode depth is a step up the surface ladder, never
a shadow. Only the record orb keeps one.

## Shapes

Radii run 4, 8, 12, 14, 16, 22 and pill (`Radius`, `spacing.ts:20-33`). Cards are 14 (`lg`),
the record dock 16 (`xl`); chips, buttons, orbs and icon buttons are pills or circles. Geometry
radii (size / 2) and 2 to 3pt progress tracks stay inline as measurements. The logo mark is a
rounded square at 0.28 of its size.

### Named Rules

**The Fourteen Rule.** A card is 14. A control is a pill.

## Components

### Cards

`SurfaceCard` and `PressableSurface` (`src/components/primitives/`): `surface-card` fill, a 0.5pt
hairline, radius 14, `cardWarm` when elevated. Pressing fills to `surface-pressed`
(`pressableSurfaceStyle.ts`), not an opacity dip.

### Part Chips

`PartChip` (`primitives/PartChip.tsx`): a pill tinted with the role's colour at 24 alpha, a 5pt
solid dot and the name in the role colour; 24pt tall (22 compact), 12pt (11 compact) at 600.
`FilterChip` (`journal/FilterChip.tsx`) is the neutral sibling: 36pt, card fill with hairline, a
6pt dot, 13pt at 700 in `text-secondary`.

### Recording Controls

The signature controls. There is no shared Button primitive; each action is built where it lives.

- **Speak freely** (`speakFreelyStyle.ts`): a 52pt forest pill; `primary-deep` when pressed,
  hairline when disabled.
- **Record pill** on a prompt card (`PromptCard.styles.ts`): 36pt, terracotta at 24 alpha,
  `accent-text` label at 14/600.
- **Record orb** (`RecordModal.tsx`): an 84pt forest circle with the `hero` shadow.
- **Stop orb** (`RecordHeroRecording.tsx`): a 78pt `error` circle, under a serif 38/44 tabular
  timer.

Haptics mark only three moments: a medium impact on record start, a light one on stop, a success
notification when an entry completes (`useRecordingFlow.ts`, `useEntryCompletionFeedback.ts`).

### Icon Buttons and Icons

`IconButton`: a hit-target circle in translucent `surface-card` with a hairline and a 17pt icon in
`text-secondary`. Icons are Ionicons only, through `GoodPartsIcon.tsx` (18pt, `text-primary`,
hidden from assistive tech), named through `iconGlyphs.ts` (GOO-447). Tab icons are SF Symbols on
iOS (book, tag, two people, sparkles) and vector drawables generated from the Ionicons glyphs on
Android (`assets/tab-icons/`).

### Navigation

`NativeTabBar` (`src/components/navigation/`) chooses per OS:

- **iOS:** an `@expo/ui` SwiftUI `TabView`, tinted `primary`, Liquid Glass on iOS 26 and later.
- **Android:** a Material 3 `NavigationBar` on `surface-floating`, no tonal elevation, an
  indicator in the active colour at 24 alpha, labels at 700 active and 500 inactive.
- **Fallback:** a floating 68pt pill.

Active tabs are `primary`; inactive are `text-muted`.

### Sheets

Record and consent flows open as page sheets sliding up; recording in progress is full screen;
menus fade in over the scrim (`ContentMenu.tsx`, `MoreWaysSheet`). The record dock sits on
`surface-overlay` at radius 16 (`RecordingSheet.tsx`).

### Paywall

`PaywallCTAButton`: plan cards on `surface-card`, radius 14, a hairline; the recommended plan adds
only a 1.5pt `primary` border. The buy button is a forest pill with 14/700 text; the secondary is
a hairline outline.

### Motion

Durations are named, not tuned per call: fast 160, gentle 220, breathe 1500ms
(`motion.ts`). Every processing loop keeps the one `breathe` beat. No springs. Press feedback
is opacity 0.7 (`ActiveOpacity`) or a surface fill on cards. `useReduceMotionLive` follows the system setting live, and every loop
(the processing ring, waveform, splash, constellation, stage glyphs) runs only when it reads
false; the activity drawer's duration drops to 0.

## Do's and Don'ts

### Do:

- **Do** take colours from `useTheme()` and text from a `Typography` variant, so dark mode and the
  in-app text size reach every screen.
- **Do** colour a part by its role through `roleCategoryToColor`.
- **Do** use `accent-text` or `error-text` whenever terracotta or red would be text.
- **Do** keep loops behind `useReduceMotionLive`.
- **Do** keep the tab bar native to each OS.

### Don't:

- **Don't** add inline `fontSize` values; 145 already skip the text scale (for example
  `RecordHeroRecording.tsx`, `PartChip.tsx`, `PromptCard.styles.ts`).
- **Don't** hardcode hexes. The known holdouts: about 35 light-only hexes in
  `src/data/pipeline.ts`, mapped back to roles by `jobTones.ts` (which maps #7a8b6e to `primary`);
  unthemed role dots in `onboardingStepCopy.ts` (Manager there is #5c6b5a, not the manager token);
  hand-copied palettes in `widgets/EntryProgressActivity.tsx` (its `muted` #5e6b58 predates
  GOO-438) and `services/curiosityWidgetNative.tsx`. Widgets cannot read the theme, so theirs need
  syncing by hand.
- **Don't** pick a new press opacity; 0.72 to 0.86 appear at 11 sites against the 0.7 token.
- **Don't** add another sheet top radius; 14, 16 and 22 are all in use.
- **Don't** draw shadows in dark mode, or blur and glass of the app's own.
- **Don't** set serif below 20pt.
- **Don't** add a metric surface about inner experience (no streaks or stat rows; decision 018).
- **Don't** load the bundled but unused `Nunito-*` or `DMSans-500` files without a decision.
