import type { Href } from 'expo-router';

export interface SettingsRowConfig {
  readonly icon: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly value?: string;
  readonly badge?: string;
  readonly destructive?: boolean;
  readonly hasAction: boolean;
  /** When set, the row navigates to this route on press. */
  readonly route?: Href;
}

export interface SettingsSection {
  readonly title?: string;
  readonly rows: readonly SettingsRowConfig[];
}

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    title: 'Practice',
    rows: [
      { icon: '🔔', title: 'Reminders & rhythms', subtitle: 'Morning - 7:30am - weekdays', hasAction: true },
      { icon: '🍃', title: 'Prompts library', subtitle: 'Drawn from your parts & people', route: '/prompts', hasAction: true },
      { icon: '👤', title: 'Parts management', subtitle: 'Rename, merge, archive', hasAction: true },
    ],
  },
  {
    title: 'Appearance',
    rows: [
      { icon: '🌙', title: 'Theme', value: 'Light', hasAction: true },
      { icon: '✏️', title: 'Display & typography', subtitle: 'Text size, density', hasAction: true },
    ],
  },
  {
    title: 'Privacy & data',
    rows: [
      { icon: '🛡', title: 'Privacy & data', subtitle: 'On-device · E2E encrypted', hasAction: true },
      { icon: '☁️', title: 'Sync & backup', value: 'iCloud', hasAction: true },
      { icon: '🔒', title: 'App lock', value: 'Face ID', hasAction: true },
      { icon: '📥', title: 'Export your data', subtitle: 'JSON · audio · transcripts', hasAction: true },
    ],
  },
  {
    title: 'Subscription',
    rows: [
      { icon: '✦', title: 'GoodParts Plus', subtitle: 'Renews Jun 14 - $4.99/mo', badge: 'Active', hasAction: true },
      { icon: '💜', title: 'Send feedback', hasAction: true },
      { icon: '❓', title: 'Help & guides', hasAction: true },
    ],
  },
  {
    rows: [
      { icon: '🚪', title: 'Sign out', destructive: true, hasAction: false },
    ],
  },
];
