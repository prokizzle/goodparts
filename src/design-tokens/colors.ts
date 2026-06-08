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
  textOnPrimary: '#f4f1ec',
  error: '#c45b4a',
  success: '#5c8a54',
  manager: '#5c6b5a',
  exile: '#8b6b5a',
  firefighter: '#c4956a',
  selfEnergy: '#7a8b6e',
  unknown: '#7a8577',
  white: '#ffffff',
  hairline: 'rgba(46,59,42,0.07)',
} as const;

export const ROLES = {
  manager: { label: 'Manager', color: Colors.manager },
  exile: { label: 'Exile', color: Colors.exile },
  firefighter: { label: 'Firefighter', color: Colors.firefighter },
  self: { label: 'Self energy', color: Colors.selfEnergy },
  unknown: { label: 'Unsettled', color: Colors.unknown },
} as const;

const ROLE_CATEGORY_COLORS: Record<string, string> = {
  manager: Colors.manager,
  exile: Colors.exile,
  firefighter: Colors.firefighter,
  self: Colors.selfEnergy,
};

export function roleCategoryToColor(roleCategory: string): string {
  return ROLE_CATEGORY_COLORS[roleCategory.toLowerCase()] ?? Colors.unknown;
}

export const STATUS_FILTERS = {
  all: { label: 'All' },
  processing: { label: 'Processing' },
  complete: { label: 'Complete' },
  failed: { label: 'Failed' },
} as const;

export type StatusFilter = keyof typeof STATUS_FILTERS;

export type RoleKey = keyof typeof ROLES;
