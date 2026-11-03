export const Colors = {
  primary: '#3f5038',
  primaryDeep: '#2e3b2a',
  secondary: '#5c6b5a',
  accent: '#c4956a',
  accentDeep: '#a67a4f',
  // GOO-438: `accent` is a FILL colour and keeps its value (the record orb,
  // badges and brand marks must not shift) — but as TEXT it fails WCAG badly:
  // #c4956a is 2.373 on bg #f4f1ec, 1.981 on surface #e3ddd4, 2.674 on the
  // card — under even the 3:1 large-text floor. accentDeep #a67a4f fails the
  // 4.5:1 body floor too (3.378 / 2.820 / 3.806), so it cannot carry the text
  // duty either. accentText is the SAME ochre family — accentDeep's exact
  // hue/chroma (LCh C 32.3, H 68.3), lightness dropped only until every light
  // surface clears AA: L* 54.65 -> 40.86 gives 5.556 on bg, 4.638 on the
  // binding surface #e3ddd4, 6.260 on the card (and >= 5.0 on every
  // accent-tinted host AS SHIPPED: `accent+'28'` avatars, `+'2e'`/`+'22'` pills —
  // all of which sit on surfaceCard or the background. The guarantee is
  // host-dependent: the same tints composited over `surface` would land in the
  // 3.9-4.4 range, so a chip moved onto a surface-backed container needs its
  // composite re-measured, not assumed).
  accentText: '#80582f',
  // GOO-436: light surface ramp (CIE L*): surfaceDeep 82.66 -> surface 88.35 ->
  // background 95.25 -> surfaceCard 100.00. Derived, one hue family, every step
  // comfortably above the ~1.0 L* JND. bgWarm (#ede7da, L* 91.78) is deleted
  // from BOTH palettes: it had zero consumers, and its dark counterpart sat
  // BELOW the dark background (L* 9.88 vs 10.66), inverting the ramp.
  background: '#f4f1ec',
  surface: '#e3ddd4',
  surfaceDeep: '#d5cdbe',
  surfaceCard: '#ffffff',
  // GOO-440: pressed card fill. L* 93.20 — 6.8 below the resting card and 2.05
  // below the canvas. NOT #f5f1ea: that sits 0.02 L* from the canvas #f4f1ec,
  // and a pressed card that composites to the canvas reads as a hole punched
  // in the card (the GOO-451 glow bug, as a press state).
  surfacePressed: '#f0ebe2',
  // GOO-442: what "above the screen" looks like — one panel fill for every
  // scrim-backed modal surface (sheet, consent panel, activity drawer). Light
  // polarity lifts toward white, so the overlay IS the card white; three
  // surfaces previously disagreed (surface / surfaceCard / raw canvas).
  surfaceOverlay: '#ffffff',
  // GOO-449: the floating tier (tab bar, notification chrome). Light polarity
  // aliases white like the other lifted tiers — separation is carried by
  // shadow, which renders in light.
  surfaceFloating: '#ffffff',
  // GOO-442: themed backdrop. Ink-black at the same 45% the hardcoded scrims
  // used — light separation was never the problem (white panel over a dimmed
  // warm canvas reads at 3.7:1+).
  scrim: 'rgba(20,24,18,0.45)',
  textPrimary: '#2e3b2a',
  // GOO-438: textSecondary/textMuted darkened minimally (hue family kept) so
  // every sub-18px variant clears WCAG AA 4.5:1 on ALL light surfaces; the
  // binding surface is the darkest one, surface #e3ddd4.
  //   textSecondary #5e6b58 -> #586552: on #e3ddd4 4.183 -> 4.579 (bg #f4f1ec 5.485, card #fff 6.180)
  //   textMuted     #8a9385 -> #5e645b: on #e3ddd4 2.360 -> 4.510 (bg #f4f1ec 5.403, card #fff 6.087)
  // Secondary sits a step darker than muted so the role hierarchy survives the
  // compression that pinning both to ~4.5:1 forces.
  textSecondary: '#586552',
  textMuted: '#5e645b',
  textOnPrimary: '#ffffff',
  // goodparts-0i1: ink on the accent and accentDeep FILLS (Retry, View the entry, the activity
  // badge, the merge and Ask buttons). White measured 2.67:1 on accent and 3.81:1 on accentDeep,
  // so the fills keep their value and the ink goes dark instead: a warm near-black in the ochre
  // family, 6.93:1 on accent and 4.87:1 on accentDeep. One value in both palettes (dark: 8.54 / 6.93).
  textOnAccent: '#16130e',
  error: '#c45b4a',
  // `error` is a FILL/border colour; as text it fails AA on every light surface
  // (3.771 bg, 3.148 surface, 4.249 card). errorText is the same hue scaled
  // darker until it clears 4.5:1 on bg/surface/card AND on the `${error}1a` /
  // `${error}22` tints error copy sits on (floor 4.517, 22-tint over surface).
  errorText: '#8f4236',
  success: '#5c8a54',
  // GOO-445: role hues re-spread for CVD separability — every pair now
  // measures >= 10 dE00 under protanopia, deuteranopia AND tritanopia
  // (Machado severity-1.0; cvdSeparability.test.ts pins all 10 pairs).
  // CVD preserves lightness, so separation rides an L* ladder (34 / 46 / 48 /
  // 55 / 65) with hue families kept: manager darkened (was 0.1 dE from
  // protan-collapsed exile), protector nudged bluer (tritan vs manager was
  // 5.4), exile untouched, firefighter stays byte-equal to accent.
  manager: '#4b524a',
  exile: '#8b6b5a',
  firefighter: '#c4956a',
  protector: '#626c90',
  selfEnergy: '#a8b5a0',
  unknown: '#7f867d',
  // Faint ink for dividers, progress tracks and spine connectors (0.07-0.08).
  hairline: 'rgba(46,59,42,0.07)',
  // The heavier faint ink: radio/step outlines, dashed rings, inactive dots
  // (the 0.10-0.18 literals).
  hairlineStrong: 'rgba(46,59,42,0.18)',
  // Custom toggles mimic the platform switch: iOS systemFill off-track, and a
  // thumb that stays white in both themes.
  switchTrackOff: 'rgba(120,120,128,0.18)',
  switchThumb: '#ffffff',
  // Brand-mandated sign-in surfaces (and their busy placeholders). Apple: black
  // button on light, white on dark. Google: its Light / Dark button fills.
  appleButton: '#000000',
  appleButtonText: '#ffffff',
  googleButton: '#ffffff',
  googleButtonText: '#1f1f1f',
} as const;

// Every theme palette shares this shape. ColorsDark is checked against it
// (`satisfies`) so a missing or renamed key is a compile error, not a runtime
// dark-on-dark surprise.
export type ThemeColors = { readonly [K in keyof typeof Colors]: string };

// Warm dark palette — same hues as the light brand, inverted lightness so the
// "good parts" warmth survives in the dark. `primary`/`accent` are lifted for
// legibility as fills and as text on dark; `textOnPrimary` flips to dark since
// primary is now a light sage. Role hues stay recognizable but brightened.
export const ColorsDark = {
  primary: '#a8b5a0',
  primaryDeep: '#b9cdad',
  secondary: '#9aa896',
  accent: '#c4ad88',
  accentDeep: '#c4956a',
  // GOO-438: dark accent already clears AA as text on every dark surface —
  // 7.789 on bg #1a1e18, 6.303 on the binding surface #2a2f28, 6.929 on the
  // card #232821 — so accentText needs ZERO move here and shares the value.
  // The token still exists in dark so call sites can state the text duty once
  // and light (where accent cannot do both jobs) diverges underneath them.
  // (accentDeep #c4956a also passes as dark text: 6.320 / 5.114 / 5.622.)
  accentText: '#c4ad88',
  // GOO-436: the dark surface ramp is now DERIVED from the dark canvas instead
  // of guessed independently. The canvas #1a1e18 is LCh hue 134 (green) — the
  // family the old surface/surfaceDeep and two of the three text roles already
  // live in (textSecondary H 138, textMuted H 129; textPrimary #e8e4de sits at
  // H 84.9 but carries chroma 3.4 — effectively neutral, so it fights nothing)
  // — so the whole ramp commits to H≈134-136; the old surfaceCard #211e17 was
  // the stray ochre (H≈91, 44° away) and is re-derived in-family.
  //
  // Ladder (CIE L*):  background 10.66 -> surfaceCard 15.41 (+4.75, C1: exact
  // parity with light's background->card +4.75) -> surface 18.71 (+3.30) ->
  // surfaceDeep 23.60 (+4.89). Every step >= 3 L* (C2; old card step was 0.71,
  // under the ~1.0 JND — an invisible card that also broke rank vs light).
  // Old values: surfaceCard #211e17 (11.37), surface #252a23 (16.36),
  // surfaceDeep #2f342c (20.99).
  background: '#1a1e18',
  surface: '#2a2f28',
  surfaceDeep: '#343a31',
  surfaceCard: '#232821',
  // GOO-440: pressed card fill. L* 21.36 — 5.95 ABOVE the resting card (dark
  // presses lighten, per GOO-436's elevation rule: opacity nudges measure
  // ~0.2 L* here) and >= 1 L* clear of both ramp neighbours (surface 18.71,
  // surfaceDeep 23.60) so a pressed card is not mistaken for a resting one.
  surfacePressed: '#2f352d',
  // GOO-442: the modal-panel fill, aliasing the ramp's `surface` step (L*
  // 18.71 — one visible lift above the card, per GOO-436). Black scrims
  // asymptote near 1.3:1 against dark panels, so the panel's own lift is what
  // carries "above the screen" here, not the dimming.
  surfaceOverlay: '#2a2f28',
  // GOO-449: floating tier = the top of the GOO-436 ramp (L* 23.60 — 4.9
  // above the raised overlay, 8.2 above the resting card). Shadows don't
  // render in dark, so the FILL is what makes the tab bar and toasts read as
  // above the content they float over.
  surfaceFloating: '#343a31',
  // GOO-442: heavier than light (60% vs 45%) — a 45% black scrim over a
  // near-black canvas barely reads as dimming at all.
  scrim: 'rgba(0,0,0,0.6)',
  textPrimary: '#e8e4de',
  textSecondary: '#9da89a',
  // GOO-438 lifted textMuted to #87937c (4.529:1) against the OLD surface
  // #252a23 (L* 16.36). GOO-436's lighter surface #2a2f28 (L* 18.71) drops
  // that to 4.229:1, so C4 forces a further hue-preserving lift (LCh C 13.84
  // -> 13.72, H 129.1 -> 129.2; L* 59.41 -> 62.08):
  //   textMuted #87937c -> #8e9a83: surface 4.229 -> 4.623 (bg 5.713, card 5.083)
  // Hierarchy survives: textPrimary L* 90.74 > textSecondary 67.66 > textMuted
  // 62.08 — a 5.6 L* secondary->muted gap, still clearly the dimmest role.
  // goodparts-0i1: the tab bar's inactive labels sit on surfaceFloating #343a31, which the
  // GOO-436 lift above did not measure: 3.954:1 there (4.257 on surfacePressed). Lifted along the
  // same hue toward white until the floating tier clears AA:
  //   textMuted #8e9a83 -> #9aa591: surfaceFloating 3.954 -> 4.55, surfacePressed 4.90, surface 5.32
  // It stays the dimmest text role (relative luminance 0.358 against textSecondary's 0.375).
  textMuted: '#9aa591',
  textOnPrimary: '#1a1e18',
  textOnAccent: '#16130e',
  error: '#d97a68',
  // Dark error passes as text on the bare surfaces but dips to 3.74 on its own
  // `${error}22` tint; errorText is error lifted toward white until every
  // surface and tint host clears 4.5:1 (floor 4.518).
  errorText: '#df8f80',
  success: '#84b078',
  // GOO-437: these role hues actually render now (roles resolve through the
  // theme instead of a module-scope ROLES bound to Colors.*). They carry TWO
  // duties from one hex — PartChip paints the same value as 14%-alpha fill,
  // solid dot, and text — and in dark both duties pass: text >= 4.79:1 on
  // background/surfaceCard/surface (protector-on-surface is the floor; the old
  // light-hues-in-dark rendering bottomed at 2.41:1), fills sit >= 6.9 L* above
  // their host surface. Hue families stay the light palette's (manager green,
  // exile terracotta, firefighter ochre, protector blue-violet, unknown
  // grey-green) so GOO-445 (CVD separability) does not get worse.
  // GOO-445: the dark set was the worse offender — manager/unknown measured
  // 2.6 dE00 at NORMAL vision, and eight of ten pairs failed under at least
  // one CVD simulation. Re-spread on an L* ladder (63 / 67 / 76 / 81 / 82,
  // every value still >= 4.5:1 text on all three chip surfaces): firefighter
  // deepened ochre (diverges from dark accent, which keeps its fill duty),
  // exile lifted to peach, unknown lifted, protector lightened. Guard:
  // cvdSeparability.test.ts pins all 10 pairs >= 10 dE00 under all three
  // simulations.
  manager: '#98a794',
  exile: '#f6c1a2',
  firefighter: '#b19563',
  protector: '#abbbe2',
  selfEnergy: '#a4b596',
  unknown: '#c4cbc2',
  // GOO-436 (C5): composited over the new surfaceCard #232821 this hairline
  // lands at +8.0 L* (was +8.6 over #211e17) — the border still reads, and in
  // dark it is the border + fill that carry elevation (shadows don't render on
  // a dark canvas; see Shadow in spacing.ts).
  hairline: 'rgba(255,255,255,0.08)',
  hairlineStrong: 'rgba(255,255,255,0.18)',
  // iOS systemFill's dark value — the light 18% grey vanishes on the dark canvas.
  switchTrackOff: 'rgba(120,120,128,0.32)',
  switchThumb: '#ffffff',
  appleButton: '#ffffff',
  appleButtonText: '#000000',
  googleButton: '#131314',
  googleButtonText: '#e3e3e3',
} satisfies ThemeColors;

// Role vocabulary mirrors the backend analysis output (PROTECTOR / EXILE /
// FIREFIGHTER / MANAGER), lower-cased. "protector" is the IFS umbrella role the
// model emits when it does not split a protector into manager vs firefighter.
//
// GOO-437: labels are deliberately separate from colors — labels are not themed,
// so lookups that only need a name (partRoleLabel, day headers) stay theme-free,
// while every COLOR lookup goes through makeRoles/roleCategoryToColor with the
// active palette. The old module-scope ROLES bound Colors.* at import time,
// which froze dark mode to the light hues (and left the ColorsDark role hues
// dead), so a module constant carrying colors must not come back.
export const ROLE_LABELS = {
  manager: 'Manager',
  exile: 'Exile',
  firefighter: 'Firefighter',
  protector: 'Protector',
  unknown: 'Unsettled',
} as const;

export type RoleKey = keyof typeof ROLE_LABELS;

export type ThemedRoles = { readonly [K in RoleKey]: { label: string; color: string } };

/** Role label+color resolved against a palette. ThemeContext memoizes one per
 *  palette and exposes it from useTheme() as `roles`, so components keep the
 *  `roles[key].label` / `roles[key].color` shape the old ROLES constant had. */
export function makeRoles(colors: ThemeColors): ThemedRoles {
  return {
    manager: { label: ROLE_LABELS.manager, color: colors.manager },
    exile: { label: ROLE_LABELS.exile, color: colors.exile },
    firefighter: { label: ROLE_LABELS.firefighter, color: colors.firefighter },
    protector: { label: ROLE_LABELS.protector, color: colors.protector },
    unknown: { label: ROLE_LABELS.unknown, color: colors.unknown },
  };
}

// Maps a backend role_category to its palette token key (not to a hex — the hex
// is the palette's business, which is the whole point of GOO-437).
const ROLE_CATEGORY_TOKEN: Record<string, RoleKey> = {
  manager: 'manager',
  exile: 'exile',
  firefighter: 'firefighter',
  protector: 'protector',
};

export function roleCategoryToColor(colors: ThemeColors, roleCategory: string): string {
  // Own-property guarded for the same reason as partRoleGlyph: a bare lookup on an object
  // literal returns a FUNCTION for a key that collides with Object.prototype, and
  // `?? colors.unknown` does not catch a function. Latent today (role_category is an enum),
  // but this function exists to guarantee a colour comes back.
  const key = roleCategory.toLowerCase();
  return Object.hasOwn(ROLE_CATEGORY_TOKEN, key) ? colors[ROLE_CATEGORY_TOKEN[key]] : colors.unknown;
}

export const STATUS_FILTERS = {
  all: { label: 'All' },
  processing: { label: 'Processing' },
  complete: { label: 'Complete' },
  failed: { label: 'Failed' },
} as const;

export type StatusFilter = keyof typeof STATUS_FILTERS;
