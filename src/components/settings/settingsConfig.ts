export interface SettingsRowConfig {
  /** Stable id used to attach dynamic subtitle/value/badge/onPress in the screen. */
  readonly key: string;
  readonly icon: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly value?: string;
  readonly badge?: string;
  readonly destructive?: boolean;
  /** Push target. Typed routes are off, so a plain path string is what router.push wants. */
  readonly route?: string;
}

export interface SettingsSection {
  readonly title?: string;
  readonly rows: readonly SettingsRowConfig[];
}

// Static skeleton. Rows whose subtitle/value/badge/action depend on runtime
// state (reminders, theme, subscription, app lock, account) are enriched by key
// in app/(tabs)/settings.tsx — see DYNAMIC_ROW handling there.
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    title: 'Practice',
    rows: [
      { key: 'reminders', icon: '🔔', title: 'Reminders & rhythms', subtitle: 'Off', route: '/settings/reminders' },
      { key: 'parts', icon: '👤', title: 'Parts management', subtitle: 'Browse your parts', route: '/settings/parts' },
    ],
  },
  {
    title: 'Appearance',
    rows: [
      { key: 'theme', icon: '🌙', title: 'Theme', value: 'System', route: '/settings/theme' },
      { key: 'display', icon: '✏️', title: 'Display & typography', subtitle: 'Text size', route: '/settings/display' },
    ],
  },
  {
    title: 'Privacy & data',
    rows: [
      { key: 'privacy', icon: '🛡', title: 'Privacy & data', subtitle: 'On-device · encrypted', route: '/settings/privacy' },
      { key: 'sync', icon: '☁️', title: 'Sync & backup', value: '—' },
      { key: 'applock', icon: '🔒', title: 'App lock', value: 'Off', route: '/settings/app-lock' },
      { key: 'export', icon: '📥', title: 'Export your data', subtitle: 'JSON · transcripts', route: '/settings/export' },
    ],
  },
  {
    title: 'Subscription',
    rows: [
      { key: 'subscription', icon: '✦', title: 'GoodParts Plus', subtitle: 'Loading…' },
      { key: 'restore', icon: '♻️', title: 'Restore purchases' },
    ],
  },
  {
    title: 'Support',
    rows: [
      { key: 'feedback', icon: '💜', title: 'Send feedback' },
      { key: 'help', icon: '❓', title: 'Help & guides' },
    ],
  },
  {
    rows: [{ key: 'auth', icon: '🚪', title: 'Sign in' }],
  },
];
