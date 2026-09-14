import { StyleSheet, Text } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import type { PermissionItem } from './permissionsCopy';

interface Props {
  item: PermissionItem;
}

export function PermissionRow({ item }: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <>
      {/* GOO-438: the permission glyph pairs with its label — accentText
          (WCAG 1.4.11 needs 3:1 for meaningful graphics; accent was 2.37:1). */}
      <GoodPartsIcon name={item.iconName as any} size={44} color={colors.accentText} />
      <Text style={styles.title}>{item.label}</Text>
      <Text style={styles.body}>{item.body}</Text>
    </>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    title: {
      fontFamily: Typography.title2.fontFamily,
      fontSize: 22,
      lineHeight: 27,
      color: c.textPrimary,
      marginTop: Spacing.lg,
      textAlign: 'center',
    },
    body: {
      fontSize: 14,
      lineHeight: 20,
      color: c.textSecondary,
      textAlign: 'center',
      marginTop: Spacing.sm,
      marginBottom: Spacing.xxl,
    },
  });
