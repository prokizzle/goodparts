export const Colors = {
  primary: '#3f5038',
  primaryDeep: '#2e3b2a',
  secondary: '#5c6b5a',
  accent: '#c4956a',
  accentDeep: '#a67a4f',
  background: '#f4f1ec',
  bgWarm: '#ede7da',
  surface: '#e3ddd4',
  surfaceDeep: '#d5cdbe',
  surfaceCard: '#ffffff',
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
  error: '#c45b4a',
  success: '#5c8a54',
  manager: '#5c6b5a',
  exile: '#8b6b5a',
  firefighter: '#c4956a',
  protector: '#6a6f86',
  selfEnergy: '#a8b5a0',
  unknown: '#7a8577',
  white: '#ffffff',
  hairline: 'rgba(46,59,42,0.07)',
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
  background: '#1a1e18',
  bgWarm: '#1e1b14',
  surface: '#252a23',
  surfaceDeep: '#2f342c',
  surfaceCard: '#211e17',
  textPrimary: '#e8e4de',
  textSecondary: '#9da89a',
  // GOO-438: dark textMuted lifted minimally to clear 4.5:1 on all dark
  // surfaces; the binding surface is the lightest one, surface #252a23.
  //   textMuted #79836f -> #87937c: on #252a23 3.688 -> 4.529 (bg #1a1e18 5.226, card #211e17 5.143)
  // Still darker than textSecondary #9da89a (5.928 on #252a23), so hierarchy holds.
  textMuted: '#87937c',
  textOnPrimary: '#1a1e18',
  error: '#d97a68',
  success: '#84b078',
  manager: '#9aa896',
  exile: '#bd9684',
  firefighter: '#c4ad88',
  protector: '#9398b0',
  selfEnergy: '#a4b596',
  unknown: '#9aa394',
  white: '#ffffff',
  hairline: 'rgba(255,255,255,0.08)',
} satisfies ThemeColors;

// Role vocabulary mirrors the backend analysis output (PROTECTOR / EXILE /
// FIREFIGHTER / MANAGER), lower-cased. "protector" is the IFS umbrella role the
// model emits when it does not split a protector into manager vs firefighter.
export const ROLES = {
  manager: { label: 'Manager', color: Colors.manager },
  exile: { label: 'Exile', color: Colors.exile },
  firefighter: { label: 'Firefighter', color: Colors.firefighter },
  protector: { label: 'Protector', color: Colors.protector },
  unknown: { label: 'Unsettled', color: Colors.unknown },
} as const;

const ROLE_CATEGORY_COLORS: Record<string, string> = {
  manager: Colors.manager,
  exile: Colors.exile,
  firefighter: Colors.firefighter,
  protector: Colors.protector,
};

export function roleCategoryToColor(roleCategory: string): string {
  // Own-property guarded for the same reason as partRoleGlyph: a bare lookup on an object
  // literal returns a FUNCTION for a key that collides with Object.prototype, and
  // `?? Colors.unknown` does not catch a function. Latent today (role_category is an enum),
  // but this function exists to guarantee a colour comes back.
  const key = roleCategory.toLowerCase();
  return Object.hasOwn(ROLE_CATEGORY_COLORS, key) ? ROLE_CATEGORY_COLORS[key] : Colors.unknown;
}

export const STATUS_FILTERS = {
  all: { label: 'All' },
  processing: { label: 'Processing' },
  complete: { label: 'Complete' },
  failed: { label: 'Failed' },
} as const;

export type StatusFilter = keyof typeof STATUS_FILTERS;

export type RoleKey = keyof typeof ROLES;
