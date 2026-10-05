import type { GoodPartsIconName } from '../iconGlyphs';
import { APP_STANCE_NOTE } from '../../data/appStance';

/** Semantic icon tints, resolved against the active theme in SettingsRow.
 *  GOO-438: 'accentText' replaced 'accent' — the tint paints a 15px glyph next
 *  to the row title (an informational icon), and accent measured 1.98:1 on the
 *  light surface. The row's `tint + '1f'` chip fill composites accentText
 *  instead; a slightly deeper chip is the cost of a legible glyph. */
export type SettingsIconTint = 'accentText' | 'manager' | 'success' | 'selfEnergy';

export interface SettingsRowConfig {
  /** Stable id used to attach dynamic subtitle/value/badge/onPress in the screen. */
  readonly key: string;
  readonly icon?: GoodPartsIconName;
  readonly iconColor?: SettingsIconTint;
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
  /** Optional muted help text below the group (matches the handoff spec). */
  readonly footer?: string;
  readonly rows: readonly SettingsRowConfig[];
}

// Static skeleton. Rows whose subtitle/value/badge/action depend on runtime
// state (reminders, theme, subscription, app lock, account) are enriched by key
// in app/(tabs)/settings.tsx — see DYNAMIC_ROW handling there.
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    title: 'Practice',
    rows: [
      { key: 'eyes-closed', icon: 'moon', iconColor: 'selfEnergy', title: 'Eyes-closed recording', subtitle: 'Off', route: '/settings/eyes-closed' },
      { key: 'read-aloud', icon: 'speaker', iconColor: 'selfEnergy', title: 'Read prompts aloud', subtitle: 'Off', route: '/settings/read-prompts-aloud' },
      { key: 'curiosity-widget', icon: 'sparkles', iconColor: 'accentText', title: "Today's question widget", subtitle: 'Off', route: '/settings/curiosity-widget' },
      { key: 'reminders', icon: 'bell', iconColor: 'accentText', title: 'Reminders & rhythms', subtitle: 'Off', route: '/settings/reminders' },
      { key: 'parts', icon: 'people', iconColor: 'manager', title: 'Parts management', subtitle: 'Browse your parts', route: '/settings/parts' },
    ],
  },
  {
    title: 'Appearance',
    rows: [
      { key: 'theme', icon: 'feather', title: 'Theme', value: 'System', route: '/settings/theme' },
      { key: 'display', icon: 'pencil', title: 'Display & typography', subtitle: 'Text size', route: '/settings/display' },
    ],
  },
  {
    title: 'Privacy & data',
    footer: 'Your recordings become text, and that text is analyzed to find your parts, the people you mention, and your insights. Nothing you write is ever used to train AI.',
    rows: [
      { key: 'microphone', icon: 'mic', title: 'Microphone', subtitle: 'Manage access in device Settings' },
      { key: 'privacy', icon: 'check', iconColor: 'success', title: 'Privacy & data', subtitle: 'Encrypted · never trains AI', route: '/settings/privacy' },
      // Shown only when cloud transcription is enabled (filtered at runtime in
      // app/(tabs)/settings.tsx); the choice has no effect while the flag is off.
      { key: 'transcription', icon: 'mic', title: 'Transcription', subtitle: 'Cloud', route: '/settings/transcription' },
      { key: 'sync', icon: 'cloud', title: 'Sync & backup', value: '—' },
      { key: 'applock', icon: 'gear', title: 'App lock', value: 'Off', route: '/settings/app-lock' },
      { key: 'export', icon: 'layers', title: 'Export your data', subtitle: 'Your account from our servers · JSON', route: '/settings/export' },
    ],
  },
  {
    title: 'Subscription',
    rows: [
      { key: 'subscription', icon: 'sparkles', iconColor: 'accentText', title: 'GoodParts Pro', subtitle: 'Loading…' },
      { key: 'restore', icon: 'refresh', title: 'Restore purchases' },
    ],
  },
  {
    title: 'Support',
    // The app's standing statement of what it is and is not (GOO-711).
    footer: APP_STANCE_NOTE,
    rows: [
      { key: 'feedback', icon: 'feather', title: 'Contact support' },
      { key: 'help', icon: 'book', title: 'Help & guides' },
      { key: 'licenses', icon: 'book', title: 'Open-source licenses' },
    ],
  },
  {
    rows: [
      { key: 'auth', title: 'Sign in' },
      // Title is overridden at render time by deleteAccountCopy(), which varies it on
      // whether the user is signed in (GOO-376). This literal is the signed-in wording so
      // the static config does not read as the truth while showing something else.
      { key: 'delete-account', title: 'Delete My Account and Data', destructive: true },
    ],
  },
];

/**
 * A backend uid also exists for anonymous sessions; it does not provide account recovery.
 *
 * `resolved` is false until `getAccount()` has answered. The screen's `account` starts at
 * SIGNED_OUT while `uid` is already available for a signed-in user, so judging the pair before
 * the fetch lands would tell a linked user their journal is "not linked to a sign-in" and then
 * take it back a moment later. Say nothing until the answer is in.
 */
/**
 * The anonymous-account retention rule (GOO-934). The GOO-898 sweep deletes an anonymous account
 * after 12 months without use, through the same path as a self-serve account deletion. Published
 * here and on goodparts.ai/privacy at least 30 days before the sweep's first live run.
 */
export const ANONYMOUS_RETENTION_NOTE =
  "If you haven't signed in, your account is anonymous. We delete an anonymous account and its journal after 12 months without use, the same way as deleting your account yourself, including asking our service providers to delete their copies. Opening GoodParts, or signing in, keeps it.";

export function accountBackupStatus(
  account: { signedIn: boolean; identityUnknown?: boolean },
  uid: string | null,
  resolved = true,
) {
  if (!resolved) return { value: '—', notice: null };
  if (account.identityUnknown) {
    return { value: 'Check sign-in', notice: "We couldn't confirm your sign-in. Check your connection and try again." };
  }
  if (account.signedIn) return { value: uid ? 'On' : 'Off', notice: null };
  return {
    value: uid ? 'Sign in' : 'Off',
    notice: uid
      ? `Your journal is not linked to a sign-in. Sign in to keep access if you lose this session or change devices. ${ANONYMOUS_RETENTION_NOTE}`
      : 'Your journal is not linked to a sign-in. Sign in to keep access if you lose this session or change devices.',
  };
}
