import {
  Colors,
  ColorsDark,
  ROLE_LABELS,
  makeRoles,
  roleCategoryToColor,
  StatusFilter,
  STATUS_FILTERS,
  RoleKey,
  type ThemeColors,
} from '../colors';

describe('Colors', () => {
  it('has all expected palette entries', () => {
    expect(Colors.primary).toBe('#3f5038');
    expect(Colors.accent).toBe('#c4956a');
    expect(Colors.background).toBe('#f4f1ec');
    expect(Colors.error).toBe('#c45b4a');
    expect(Colors.success).toBe('#5c8a54');
  });
});

describe('makeRoles (GOO-437)', () => {
  it('maps each role key to a label and the palette color it was given', () => {
    const roles = makeRoles(Colors);
    expect(roles.manager.label).toBe('Manager');
    expect(roles.manager.color).toBe(Colors.manager);
    expect(roles.protector.label).toBe('Protector');
    expect(roles.protector.color).toBe(Colors.protector);
  });

  it('has unknown as fallback role', () => {
    const roles = makeRoles(Colors);
    expect(roles.unknown.label).toBe('Unsettled');
    expect(roles.unknown.color).toBe(Colors.unknown);
  });

  it('resolves the DARK palette to ColorsDark hues — the hues the frozen ROLES constant left dead', () => {
    const roles = makeRoles(ColorsDark);
    const lightHues = Object.values(Colors) as string[];
    (Object.keys(ROLE_LABELS) as RoleKey[]).forEach((key) => {
      expect(roles[key].color).toBe(ColorsDark[key]);
      // The defect this ticket fixes: dark mode painting a light-palette hue.
      expect(lightHues).not.toContain(roles[key].color);
    });
  });

  it('labels are identical across palettes (labels are not themed)', () => {
    const light = makeRoles(Colors);
    const dark = makeRoles(ColorsDark);
    (Object.keys(ROLE_LABELS) as RoleKey[]).forEach((key) => {
      expect(dark[key].label).toBe(light[key].label);
      expect(light[key].label).toBe(ROLE_LABELS[key]);
    });
  });
});

describe('roleCategoryToColor (GOO-437: palette-parameterized)', () => {
  it('returns the color for known role categories (case-insensitive)', () => {
    expect(roleCategoryToColor(Colors, 'manager')).toBe(Colors.manager);
    expect(roleCategoryToColor(Colors, 'Manager')).toBe(Colors.manager);
    expect(roleCategoryToColor(Colors, 'MANAGER')).toBe(Colors.manager);
    expect(roleCategoryToColor(Colors, 'exile')).toBe(Colors.exile);
    expect(roleCategoryToColor(Colors, 'firefighter')).toBe(Colors.firefighter);
    expect(roleCategoryToColor(Colors, 'protector')).toBe(Colors.protector);
    expect(roleCategoryToColor(Colors, 'PROTECTOR')).toBe(Colors.protector);
  });

  it('resolves through the palette it is handed, not a frozen one', () => {
    expect(roleCategoryToColor(ColorsDark, 'manager')).toBe(ColorsDark.manager);
    expect(roleCategoryToColor(ColorsDark, 'exile')).toBe(ColorsDark.exile);
    expect(roleCategoryToColor(ColorsDark, 'manager')).not.toBe(Colors.manager);
  });

  it('returns unknown color for unrecognized categories', () => {
    expect(roleCategoryToColor(Colors, '')).toBe(Colors.unknown);
    expect(roleCategoryToColor(Colors, 'goblin')).toBe(Colors.unknown);
    expect(roleCategoryToColor(ColorsDark, 'self')).toBe(ColorsDark.unknown);
  });
});

describe('STATUS_FILTERS', () => {
  it('has all, processing, complete, failed keys', () => {
    expect(Object.keys(STATUS_FILTERS)).toEqual(['all', 'processing', 'complete', 'failed']);
  });
});

/**
 * Contrast is a property of the token PAIR, not of either colour alone, so it is
 * checked here rather than at each call site.
 *
 * The pair that matters most is textOnPrimary against primary: ColorsDark.primary
 * is a light sage (#a8b5a0), so a filled button that paints raw white on it lands
 * at 2.15:1 — below even the 3:1 large-text floor. textOnPrimary exists precisely
 * to flip for that case, and this pins it so a future palette change cannot
 * quietly undo it.
 */
function relativeLuminance(hex: string): number {
  const channels = (hex.replace('#', '').match(/../g) ?? []).map((pair) => {
    const v = parseInt(pair, 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('token contrast', () => {
  // WCAG AA for normal-size text. Button labels here are 14px, below the 18.66px
  // bold threshold that would allow the looser 3:1.
  const AA_NORMAL = 4.5;

  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ])('textOnPrimary is readable on primary in the %s palette', (_name, palette) => {
    expect(contrastRatio(palette.textOnPrimary, palette.primary)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it('is the reason filled buttons must not use raw white in dark mode', () => {
    // Documents the defect this guards against rather than asserting a bug is
    // present. Literal '#ffffff' because GOO-437 deleted the `white` token:
    // every legitimate use was either on-fill ink (now textOnPrimary) or a
    // theme-invariant branded/platform white, kept as an annotated literal.
    expect(contrastRatio('#ffffff', ColorsDark.primary)).toBeLessThan(AA_NORMAL);
    expect(contrastRatio(ColorsDark.textOnPrimary, ColorsDark.primary)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  // GOO-437: textOnPrimary is now also the ink on accent/accentDeep/error fills
  // (record orbs, merge buttons, badges). In dark, every such pair clears AA
  // (measured 5.58 on error up to 7.87 on primary) — pin it so a dark palette
  // edit cannot regress the swap this ticket made. Light accent and accentDeep fills now carry
  // textOnAccent instead (goodparts-0i1); contrastPairs.test.ts pins every ink/fill pair in both
  // palettes.
  it('dark: textOnPrimary clears AA on every filled-control tone', () => {
    for (const fill of [ColorsDark.primary, ColorsDark.accent, ColorsDark.accentDeep, ColorsDark.error]) {
      expect(contrastRatio(ColorsDark.textOnPrimary, fill)).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  });
});

// ---------------------------------------------------------------------------
// GOO-436: THE SURFACE-RAMP GUARD
//
// The light surface ramp was derived from its canvas; the dark one was not —
// dark surfaceCard sat 0.71 L* off the background (below the ~1.0 L* JND, i.e.
// an invisible card) and the ramp mixed two hue families. This guard pins the
// perceptual shape of the ramp in BOTH palettes so a palette edit cannot
// silently flatten it again:
//   1. every adjacent surface step is >= 1.0 L* (perceptible),
//   2. surfaceCard keeps the same elevation rank across palettes
//      (nearest surface to the canvas, then surface, then surfaceDeep),
//   3. bgWarm stays deleted (its dark value sat BELOW the background,
//      inverting the ramp; it had zero consumers).
//
// CIE L* is implemented here (sRGB -> linear -> Y -> L*) on purpose, like the
// contrast helpers above, so the gate cannot drift with a library change.
// ---------------------------------------------------------------------------
function cieLstar(hex: string): number {
  const y = relativeLuminance(hex); // Y: photometric luminance of the sRGB color
  const epsilon = 216 / 24389; // CIE standard intent values
  const kappa = 24389 / 27;
  const fy = y > epsilon ? Math.cbrt(y) : (kappa * y + 16) / 116;
  return 116 * fy - 16;
}

describe('GOO-436: surface ramp guard', () => {
  // Surfaces that participate in the elevation ramp, in dark elevation order
  // (canvas first, then increasingly lifted). Light runs the other polarity
  // (surfaces darker than the canvas recede), so step checks sort by L*.
  const SURFACE_RAMP = ['background', 'surfaceCard', 'surface', 'surfaceDeep'] as const;
  const JND = 1.0; // ~just-noticeable difference in CIE L*

  const PALETTES: ReadonlyArray<readonly [string, ThemeColors]> = [
    ['light', Colors],
    ['dark', ColorsDark],
  ];

  it.each(PALETTES)('%s: every adjacent surface step is >= 1.0 L*', (_name, palette) => {
    const ladder = SURFACE_RAMP.map((key) => cieLstar(palette[key])).sort((a, b) => a - b);
    for (let i = 1; i < ladder.length; i += 1) {
      expect(ladder[i] - ladder[i - 1]).toBeGreaterThanOrEqual(JND);
    }
  });

  it('dark: elevation lightens monotonically — background < surfaceCard < surface < surfaceDeep', () => {
    const ladder = SURFACE_RAMP.map((key) => cieLstar(ColorsDark[key]));
    const ascending = [...ladder].sort((a, b) => a - b);
    expect(ladder).toEqual(ascending);
  });

  it('surfaceCard occupies the same elevation rank in both palettes', () => {
    // Elevation rank: sort the non-canvas surfaces by |L* - L*(background)|.
    // In both palettes the card must be the surface NEAREST the canvas (the
    // one thing that changes across palettes is the direction of "nearest").
    const elevationRank = (palette: ThemeColors): number => {
      const canvas = cieLstar(palette.background);
      return (['surfaceCard', 'surface', 'surfaceDeep'] as const)
        .map((key) => ({ key, distance: Math.abs(cieLstar(palette[key]) - canvas) }))
        .sort((a, b) => a.distance - b.distance)
        .findIndex(({ key }) => key === 'surfaceCard');
    };
    expect(elevationRank(Colors)).toBe(0);
    expect(elevationRank(ColorsDark)).toBe(elevationRank(Colors));
  });

  it.each(PALETTES)('%s: bgWarm stays deleted', (_name, palette) => {
    expect(Object.hasOwn(palette, 'bgWarm')).toBe(false);
  });

  // GOO-442: chrome and modal elevation. The top bar was an opaque overlay at
  // exactly the canvas colour (1.000:1 — scrolled content vanished at an
  // invisible boundary) and three modal surfaces disagreed about what "above
  // the screen" looks like (surface vs surfaceCard vs the raw canvas).
  describe('GOO-442: surfaceOverlay + scrim', () => {
    it.each(PALETTES)('%s: the overlay panel is lifted at least to the card', (_name, palette) => {
      // Lift is "lighter" in BOTH palettes: light polarity lifts toward white
      // (the card IS the lift ceiling), dark lifts away from the canvas per
      // GOO-436. An overlay below the card would read as UNDER the content.
      expect(cieLstar(palette.surfaceOverlay)).toBeGreaterThanOrEqual(cieLstar(palette.surfaceCard));
    });

    it('dark: the overlay sits a visible step ABOVE the card', () => {
      expect(cieLstar(ColorsDark.surfaceOverlay) - cieLstar(ColorsDark.surfaceCard)).toBeGreaterThanOrEqual(JND);
    });

    it.each(PALETTES)('%s: scrim is a themed rgba value', (_name, palette) => {
      expect(palette.scrim).toMatch(/^rgba\(\d+,\s*\d+,\s*\d+,\s*0\.\d+\)$/);
    });

    it('dark scrim alpha exceeds light — a 45% black scrim barely reads over a dark canvas', () => {
      const alpha = (rgba: string): number => Number(rgba.match(/0\.\d+(?=\))/)![0]);
      expect(alpha(ColorsDark.scrim)).toBeGreaterThan(alpha(Colors.scrim));
    });
  });

  // GOO-449: the elevation TIERS. Resting card, floating tab bar and
  // notification chrome all used the same surface token — nothing read as
  // above anything else (the audit's "no floating tier"). Dark carries tiers
  // by fill (shadows don't render there, GOO-436); light carries them by
  // shadow, so its fills may alias.
  describe('GOO-449: elevation tiers', () => {
    it('dark: resting < raised < floating, each a visible step', () => {
      const card = cieLstar(ColorsDark.surfaceCard);
      const raised = cieLstar(ColorsDark.surfaceOverlay);
      const floating = cieLstar(ColorsDark.surfaceFloating);
      expect(raised - card).toBeGreaterThanOrEqual(JND);
      expect(floating - raised).toBeGreaterThanOrEqual(JND);
    });

    it('light: tiers never invert (shadow carries the separation)', () => {
      expect(cieLstar(Colors.surfaceFloating)).toBeGreaterThanOrEqual(cieLstar(Colors.surfaceOverlay));
      expect(cieLstar(Colors.surfaceOverlay)).toBeGreaterThanOrEqual(cieLstar(Colors.surfaceCard));
    });
  });

  // GOO-440: the pressed card fill. The audit measured the old opacity-nudge
  // press at dL* -0.22 in dark — an order of magnitude under JND; the control
  // responded and the user could not tell. The pressed state is now a fill
  // change, and this guard holds it visible in both palettes.
  describe('GOO-440: surfacePressed', () => {
    it.each(PALETTES)('%s: pressed sits >= 1.0 L* from the resting card', (_name, palette) => {
      expect(Math.abs(cieLstar(palette.surfacePressed) - cieLstar(palette.surfaceCard))).toBeGreaterThanOrEqual(JND);
    });

    it.each(PALETTES)('%s: pressed is NOT the canvas colour (GOO-451 lesson)', (_name, palette) => {
      // #f5f1ea (the "obvious" light pressed tone) lands at L* 95.27 — 0.02
      // from the canvas. A pressed card that composites to the canvas reads as
      // a hole punched in the card, exactly the glow bug the device pass found.
      expect(Math.abs(cieLstar(palette.surfacePressed) - cieLstar(palette.background))).toBeGreaterThanOrEqual(JND);
    });

    it('dark: pressed moves TOWARD the viewer (lighter), per the elevation rule', () => {
      expect(cieLstar(ColorsDark.surfacePressed)).toBeGreaterThan(cieLstar(ColorsDark.surfaceCard));
    });

    it('light: pressed moves INTO the page (darker than the card)', () => {
      expect(cieLstar(Colors.surfacePressed)).toBeLessThan(cieLstar(Colors.surfaceCard));
    });

    it('dark: pressed stays distinguishable from its ramp neighbours', () => {
      // If pressed collides with surface or surfaceDeep, a pressed card becomes
      // indistinguishable from a resting higher-elevation surface.
      for (const key of ['surface', 'surfaceDeep'] as const) {
        expect(Math.abs(cieLstar(ColorsDark.surfacePressed) - cieLstar(ColorsDark[key]))).toBeGreaterThanOrEqual(JND);
      }
    });
  });

  it('control: the pre-GOO-436 dark ramp fails the step guard', () => {
    // The values this ticket replaced, hardcoded as the RED baseline: the old
    // card sat 0.71 L* off the canvas — under the JND this suite enforces.
    const oldDark = { background: '#1a1e18', surfaceCard: '#211e17' };
    // Absolute difference: the claim is imperceptibility — a magnitude — so the
    // assertion must hold whichever side of the canvas the old card sat on. A
    // signed comparison would pass vacuously for ANY darker-than-canvas value.
    expect(Math.abs(cieLstar(oldDark.surfaceCard) - cieLstar(oldDark.background))).toBeLessThan(JND);
  });
});

// ---------------------------------------------------------------------------
// GOO-437: THE ROLE-COLOR DUTY GUARD
//
// PartChip spends ONE role hex three ways: a 14%-alpha fill (`${tone}24`), a
// solid dot, and the chip TEXT — two duties with opposite lightness needs in
// dark mode. The old module-scope ROLES constant froze the light hues into dark
// (chip text bottomed at 2.41:1 on the dark surface); resolving roles through
// the palette must keep BOTH duties passing in dark:
//   1. TEXT: every dark role hue >= 4.5:1 (AA normal — chip text is 11-12px)
//      against all three surfaces chips render on. Floor today: protector on
//      surface, 4.79:1.
//   2. FILL: the composited 14% tint sits >= 3 L* above its host surface in
//      BOTH palettes (>= 3x the ~1.0 JND; measured floor 4.21, light
//      firefighter on background).
//   3. The light hues are byte-frozen — GOO-437 must not change light's
//      rendered appearance. (Light chip TEXT has pre-existing sub-AA pairs,
//      firefighter 2.67:1 on card — flagged, out of scope here.)
// sRGB-space alpha compositing mirrors what React Native does with #rrggbbaa.
// ---------------------------------------------------------------------------
const ROLE_KEYS = Object.keys(ROLE_LABELS) as RoleKey[];

function compositeAlpha(fgHex: string, alpha: number, bgHex: string): string {
  const channels = (hex: string) => (hex.replace('#', '').match(/../g) ?? []).map((p) => parseInt(p, 16));
  const fg = channels(fgHex);
  const bg = channels(bgHex);
  const mixed = fg.map((c, i) => Math.round(alpha * c + (1 - alpha) * bg[i]));
  return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

describe('GOO-437: role-color duty guard', () => {
  const CHIP_FILL_ALPHA = 0x24 / 255; // PartChip's `${tone}24`
  const CHIP_SURFACES = ['background', 'surfaceCard', 'surface'] as const;

  it.each(ROLE_KEYS)('dark: %s passes the TEXT duty on every chip surface', (key) => {
    const tone = makeRoles(ColorsDark)[key].color;
    for (const surface of CHIP_SURFACES) {
      expect(contrastRatio(tone, ColorsDark[surface])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ] as const)('%s: every role passes the FILL duty (14%% tint >= 3 L* off its surface)', (_name, palette) => {
    for (const key of ROLE_KEYS) {
      const tone = makeRoles(palette)[key].color;
      for (const surface of CHIP_SURFACES) {
        const fill = compositeAlpha(tone, CHIP_FILL_ALPHA, palette[surface]);
        expect(Math.abs(cieLstar(fill) - cieLstar(palette[surface]))).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('light: role hues are byte-frozen — changing the rendered look takes a ticket', () => {
    // GOO-437 froze the original values; GOO-445 deliberately re-froze after
    // the CVD re-spread (exile and firefighter byte-identical to the originals;
    // firefighter stays byte-equal to the light accent).
    expect(makeRoles(Colors)).toEqual({
      manager: { label: 'Manager', color: '#4b524a' },
      exile: { label: 'Exile', color: '#8b6b5a' },
      firefighter: { label: 'Firefighter', color: '#c4956a' },
      protector: { label: 'Protector', color: '#626c90' },
      unknown: { label: 'Unsettled', color: '#7f867d' },
    });
  });

  it('control: the pre-GOO-437 rendering (light hues on dark surfaces) fails the TEXT duty', () => {
    // The frozen ROLES constant painted Colors.manager in dark mode — 2.65:1 on
    // the dark card. RED baseline hardcoded like GOO-436's ramp control.
    expect(contrastRatio(Colors.manager, ColorsDark.surfaceCard)).toBeLessThan(4.5);
  });

  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ] as const)('%s: the white token stays deleted', (_name, palette) => {
    // GOO-437 removed `white`: on-fill ink is textOnPrimary; the few genuinely
    // theme-invariant whites (switch thumbs, brand surfaces) are annotated
    // literals at their call sites.
    expect(Object.hasOwn(palette, 'white')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// GOO-438: THE ACCENT-AS-TEXT DUTY GUARD
//
// `accent` is a FILL/brand colour (record orb, badges, button fills) and is
// deliberately NOT gated as text — light accent sits at 2.67:1 on the card and
// that is fine for a fill under its own on-fill ink (textOnPrimary). The text
// duty lives in `accentText`: same terracotta/ochre family, moved only as far
// as AA demands. Every surface text renders on is gated, in both palettes; the
// binding surface is the one nearest the ink's lightness (light: surface
// #e3ddd4 at 4.638; dark: surface #2a2f28 at 6.303).
// ---------------------------------------------------------------------------
describe('GOO-438: accent-as-text duty guard', () => {
  const TEXT_SURFACES = ['background', 'surface', 'surfaceCard'] as const;

  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ] as const)('%s: accentText clears AA (4.5:1) on every text surface', (_name, palette) => {
    for (const surface of TEXT_SURFACES) {
      expect(contrastRatio(palette.accentText, palette[surface])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('control: the old ink — accent itself — fails AA on every light surface', () => {
    // The defect this ticket fixes: #c4956a coloured informational text and
    // never cleared even the 3:1 large-text floor on light (max 2.674 on the
    // card). RED baseline hardcoded like GOO-436/437's controls, so the guard
    // stays meaningful if the accent fill value ever moves.
    for (const surface of TEXT_SURFACES) {
      expect(contrastRatio('#c4956a', Colors[surface])).toBeLessThan(3.0);
    }
  });

  it('control: light accentDeep also fails as text — why its text sites moved to accentText', () => {
    // accentDeep #a67a4f measures 2.820 on the binding surface #e3ddd4, so the
    // Pro/Free pill, transcript toggle, etc. could not simply stay on it.
    expect(contrastRatio(Colors.accentDeep, Colors.surface)).toBeLessThan(4.5);
  });

  it('accent stays byte-frozen in both palettes — fills and brand must not shift', () => {
    expect(Colors.accent).toBe('#c4956a');
    expect(ColorsDark.accent).toBe('#c4ad88');
  });

  it('dark: accentText shares the accent value — it already clears AA, so zero move', () => {
    // Not redundancy: the token is what lets call sites state the TEXT duty,
    // and lets light diverge where its accent cannot do both jobs.
    expect(ColorsDark.accentText).toBe(ColorsDark.accent);
  });
});

// ---------------------------------------------------------------------------
// THE ERROR-AS-TEXT DUTY GUARD
//
// Same split as accent/accentText: `error` fills dots, borders and tints;
// `errorText` carries copy. Gated on every text surface AND on the error tints
// that error copy sits on (`${error}1a` chips, `${error}22` panels).
// ---------------------------------------------------------------------------
describe('error-as-text duty guard', () => {
  const TEXT_SURFACES = ['background', 'surface', 'surfaceCard'] as const;
  const ERROR_TINT_ALPHAS = [0x1a / 255, 0x22 / 255];

  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ] as const)('%s: errorText clears AA on every surface and every error tint', (_name, palette) => {
    for (const surface of TEXT_SURFACES) {
      expect(contrastRatio(palette.errorText, palette[surface])).toBeGreaterThanOrEqual(4.5);
      for (const alpha of ERROR_TINT_ALPHAS) {
        const tint = compositeAlpha(palette.error, alpha, palette[surface]);
        expect(contrastRatio(palette.errorText, tint)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('control: light error itself fails AA as text on every surface', () => {
    for (const surface of TEXT_SURFACES) {
      expect(contrastRatio(Colors.error, Colors[surface])).toBeLessThan(4.5);
    }
  });
});

describe('control and brand tokens', () => {
  it('switch thumb stays white in both themes, like the platform switch', () => {
    expect(Colors.switchThumb).toBe('#ffffff');
    expect(ColorsDark.switchThumb).toBe('#ffffff');
  });

  it('switch off-track is heavier in dark, where the light 18% grey vanishes', () => {
    expect(Colors.switchTrackOff).toBe('rgba(120,120,128,0.18)');
    expect(ColorsDark.switchTrackOff).toBe('rgba(120,120,128,0.32)');
  });

  it('Apple button is black on light and white on dark, with inverted ink', () => {
    expect([Colors.appleButton, Colors.appleButtonText]).toEqual(['#000000', '#ffffff']);
    expect([ColorsDark.appleButton, ColorsDark.appleButtonText]).toEqual(['#ffffff', '#000000']);
  });

  it.each([
    ['light', Colors],
    ['dark', ColorsDark],
  ] as const)('%s: brand button ink clears AA on its own fill', (_name, palette) => {
    expect(contrastRatio(palette.appleButtonText, palette.appleButton)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(palette.googleButtonText, palette.googleButton)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('roleCategoryToColor prototype-collision inputs (regression)', () => {
  // Same latent bug as partRoleGlyph: a bare lookup on an object literal returns a
  // function for a prototype-member key, which `?? colors.unknown` cannot catch.
  // Both palettes, so the guard cannot quietly hold for only one of them.
  it.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf'])(
    'falls back to the unknown colour for %s',
    (key) => {
      expect(roleCategoryToColor(Colors, key)).toBe(Colors.unknown);
      expect(roleCategoryToColor(ColorsDark, key)).toBe(ColorsDark.unknown);
    },
  );
});

