import { StyleSheet, Text } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { GoodPartsIcon } from '../GoodPartsIcon';
import type { PermissionItem } from './permissionsCopy';

interface Props {
  item: PermissionItem;
}

export function PermissionRow({ item }: Props) {
  return (
    <>
      <GoodPartsIcon name={item.iconName as any} size={44} color={Colors.accent} />
      <Text style={styles.title}>{item.label}</Text>
      <Text style={styles.body}>{item.body}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 22,
    lineHeight: 27,
    color: Colors.textPrimary,
    marginTop: 16,
    textAlign: 'center',
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 24,
  },
});
