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
  textSecondary: '#5e6b58',
  textMuted: '#8a9385',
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
  textMuted: '#79836f',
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
