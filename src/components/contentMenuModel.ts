import { Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Sentry from '@sentry/react-native';
import { composeShareText, defaultShareFields, type CopyableField } from '../services/contentActions';

/**
 * What the overflow menu offers, shared by its two presentations (goodparts-i4h): the native
 * pull-down on iOS (ContentMenu.ios.tsx) and the bottom panel elsewhere (ContentMenuPanel.tsx).
 * Labels, order and accessible names are decided here once, so the two cannot drift.
 */

/**
 * A non-copy action offered at the bottom of the menu (GOO-392).
 *
 * Exists so a rare per-item action can reuse this menu — its trigger, hit targets and
 * screen-reader handling — instead of a second near-identical component. The app has no
 * long-press or swipe-action vocabulary anywhere, so the ellipsis trigger is the only
 * affordance for this kind of thing that a user has already been taught here.
 */
export interface ContentMenuAction {
  id: string;
  label: string;
  onPress: () => void;
  /** Irreversible (deleting an entry, GOO-1040): drawn as destructive in either presentation. */
  destructive?: boolean;
}

export interface ContentMenuProps {
  /** Fields for this screen, from the matching `*Fields()` helper. */
  fields: readonly CopyableField[];
  /** Heading for shared text (a date, a part name). Not used for copy. */
  shareHeading?: string | null;
  /** Describes the screen for assistive tech: "entry", "part", "person". */
  contentLabel: string;
  /** Extra actions below the share row. Home's server prompt cards pass "Stop asking this" here,
   *  with no fields; every other caller passes none. */
  actions?: readonly ContentMenuAction[];
  /**
   * How the trigger's hint names `actions` after copy and share ("and other actions"), in the
   * caller's reviewed copy. Used only while there are actions.
   */
  actionsHint?: string;
  /**
   * The trigger's accessible name, in place of "Options for this <contentLabel>". For a menu
   * repeated down a list, where every trigger would otherwise share one name and none would
   * say which item it belongs to (GOO-726).
   */
  triggerLabel?: string;
  /** Dims the trigger and ignores taps, for a moment when the menu's actions must not run. */
  disabled?: boolean;
  /**
   * Says the trigger is busy to assistive tech, for work one of its actions started that is still
   * running (an entry delete, GOO-1040). Retry buttons say the same while they run.
   */
  busy?: boolean;
  /**
   * False for content that must never leave the app through the share sheet: an unsent letter
   * (GOO-787, backend decision 019). The menu then offers copy only, and says so.
   */
  shareable?: boolean;
}

export type ContentMenuItem =
  | (ItemBase & { kind: 'copy'; field: CopyableField })
  | (ItemBase & { kind: 'share' })
  | (ItemBase & { kind: 'action'; action: ContentMenuAction });

interface ItemBase {
  key: string;
  /** The visible label. */
  title: string;
  /** "GoodParts" on a field the model wrote, so a copy says whose words it carries. */
  subtitle?: string;
  /**
   * The accessible name. The copy rows are near-identical by label ("Summary", "Title"), so it
   * carries both the action and whose words these are, or VoiceOver reads a list of nouns.
   */
  accessibilityLabel: string;
  destructive: boolean;
  /** A divider goes above this item: share, and the first action, each start a group. */
  startsGroup: boolean;
}

export function contentMenuItems(input: {
  fields: readonly CopyableField[];
  shareable: boolean;
  actions: readonly ContentMenuAction[];
  contentLabel: string;
}): ContentMenuItem[] {
  const copies: ContentMenuItem[] = input.fields.map((field) => {
    const noun = field.label.toLowerCase();
    const yours = field.source === 'you';
    return {
      kind: 'copy',
      key: `copy:${field.id}`,
      field,
      title: `Copy ${noun}`,
      subtitle: yours ? undefined : 'GoodParts',
      accessibilityLabel: yours ? `Copy ${noun}, your words` : `Copy ${noun}, written by GoodParts`,
      destructive: false,
      startsGroup: false,
    };
  });
  const share: ContentMenuItem[] =
    input.fields.length > 0 && input.shareable
      ? [
          {
            kind: 'share',
            key: 'share',
            title: 'Share…',
            accessibilityLabel: `Share this ${input.contentLabel}`,
            destructive: false,
            startsGroup: true,
          },
        ]
      : [];
  const actions: ContentMenuItem[] = input.actions.map((action, index) => ({
    kind: 'action',
    key: `action:${action.id}`,
    action,
    title: action.label,
    accessibilityLabel: action.label,
    destructive: action.destructive === true,
    // Only above the first action, so a run of them reads as one group. The native menu draws
    // no divider above its first item.
    startsGroup: index === 0,
  }));
  return [...copies, ...share, ...actions];
}

// Both runners swallow their own failures. They call native modules — a clipboard that refuses,
// a share sheet that will not present — and an unhandled rejection from a tap is a redbox in dev
// and a silent crash risk in release. Copy and share are conveniences; neither is worth taking
// the screen down for.

/**
 * Copies one field verbatim, with no heading and no provenance note. The user picked this one
 * field and is pasting it somewhere they are already typing — they know what they tapped.
 * Sharing is the case that needs labelling, because the reader chose none of it.
 */
export async function copyContentField(field: CopyableField): Promise<void> {
  try {
    await Clipboard.setStringAsync(field.value);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'contentMenu.copy', field: field.id } });
  }
}

export async function shareContent(heading: string | null, fields: readonly CopyableField[]): Promise<void> {
  const message = composeShareText(heading, defaultShareFields(fields));
  if (!message) return;
  try {
    await Share.share({ message });
  } catch (e) {
    // Includes the user dismissing the sheet on some platforms, so this is reported rather
    // than surfaced — nothing here is worth interrupting them over.
    Sentry.captureException(e, { tags: { flow: 'contentMenu.share' } });
  }
}

/** Runs an item. Every presentation closes itself first. */
export function runContentMenuItem(item: ContentMenuItem, heading: string | null, fields: readonly CopyableField[]): void {
  if (item.kind === 'copy') void copyContentField(item.field);
  else if (item.kind === 'share') void shareContent(heading, fields);
  else item.action.onPress();
}
