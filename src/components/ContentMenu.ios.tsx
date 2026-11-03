import { Fragment } from 'react';
import { StyleSheet } from 'react-native';
import { Button, Divider, Host, Image, Menu, Text } from '@expo/ui/swift-ui';
import {
  accessibilityHint,
  accessibilityLabel,
  contentShape,
  disabled as disabledModifier,
  frame,
  menuOrder,
  shapes,
} from '@expo/ui/swift-ui/modifiers';

import { useTheme } from '../theme/ThemeContext';
import { HitTarget } from '../design-tokens/spacing';
import { contentMenuTriggerHint, contentMenuTriggerLabel } from '../services/contentActions';
import { contentMenuItems, runContentMenuItem, type ContentMenuProps } from './contentMenuModel';

export type { ContentMenuAction, ContentMenuProps } from './contentMenuModel';

/**
 * The overflow menu (GOO-366) on iOS: a native pull-down that opens from its ellipsis, with
 * the system's destructive styling and its own dismissal (goodparts-i4h, HIG-08, MOT-06). It
 * replaced a bottom panel that faded in far from the trigger. What it offers, and every
 * accessible name, comes from contentMenuModel.ts, shared with the Android panel.
 *
 * Every label names the CONTENT and never a use, a recipient or a purpose (GOO-132, App
 * Store Guideline 1.4.1); see ContentMenuPanel.tsx.
 */
export function ContentMenu({
  fields,
  shareHeading = null,
  contentLabel,
  actions = [],
  actionsHint,
  triggerLabel,
  disabled = false,
  busy = false,
  shareable = true,
}: ContentMenuProps) {
  const { colors } = useTheme();

  // Nothing to offer renders no trigger at all (GOO-366): see ContentMenuPanel.
  if (fields.length === 0 && actions.length === 0) return null;

  const items = contentMenuItems({ fields, shareable, actions, contentLabel });
  const label = triggerLabel ?? contentMenuTriggerLabel(fields.length > 0, shareable, contentLabel);
  const hint = contentMenuTriggerHint(fields.length > 0, shareable, actions.length > 0 ? actionsHint : undefined);

  return (
    <Host style={styles.host}>
      <Menu
        label={
          <Image
            systemName="ellipsis"
            size={17}
            color={disabled ? colors.textMuted : colors.textSecondary}
            // The full 44pt square opens the menu, not just the glyph.
            modifiers={[frame({ width: HitTarget, height: HitTarget }), contentShape(shapes.rectangle())]}
          />
        }
        modifiers={[
          accessibilityLabel(label),
          // Three dots read as "dot dot dot" without a label; the hint says what the menu holds.
          accessibilityHint(hint),
          // Busy (an entry delete running, GOO-1040) holds the menu too: its actions must not
          // run twice. The disabled trait is what VoiceOver announces.
          disabledModifier(disabled || busy),
          // Items read top to bottom from the trigger, as on the panel, not reversed.
          menuOrder('fixed'),
        ]}
      >
        {items.map((item, index) => (
          <Fragment key={item.key}>
            {item.startsGroup && index > 0 ? <Divider /> : null}
            <Button
              role={item.destructive ? 'destructive' : 'default'}
              onPress={() => runContentMenuItem(item, shareHeading, fields)}
              modifiers={[accessibilityLabel(item.accessibilityLabel)]}
            >
              {item.subtitle
                ? [<Text key="title">{item.title}</Text>, <Text key="subtitle">{item.subtitle}</Text>]
                : <Text>{item.title}</Text>}
            </Button>
          </Fragment>
        ))}
      </Menu>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: { width: HitTarget, height: HitTarget },
});
