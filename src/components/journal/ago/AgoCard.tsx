import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../../../theme/ThemeContext';
import { GoodPartsIcon } from '../../GoodPartsIcon';
import { PressableSurface } from '../../primitives';
import { makeStyles } from '../EntryCompletionCard.styles';
import { AGO_DISMISS_LABEL, AGO_OPEN_HINT, agoAccessibilityLabel, agoEyebrow, agoPartLine } from './agoCopy';
import type { AgoEcho } from './agoEcho';

interface AgoCardProps {
  echo: AgoEcho;
  onOpen: () => void;
  onDismiss: () => void;
}

/**
 * Home's Ago card (GOO-766): one past entry on its anniversary. A tap opens the entry itself, not a
 * summary of it. It wears the completion card's shape (GOO-911), the other one-at-a-time card on
 * home, so the two read as one family; home never shows both at once.
 */
export function AgoCard({ echo, onOpen, onDismiss }: AgoCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  return (
    <PressableSurface style={styles.card}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={agoAccessibilityLabel(echo)}
        accessibilityHint={AGO_OPEN_HINT}
        style={({ pressed }) => [styles.body, pressed && styles.bodyPressed]}
      >
        <View style={styles.eyebrowRow}>
          <GoodPartsIcon name="calendar" size={13} color={colors.accentText} />
          <Text style={styles.eyebrow}>{agoEyebrow(echo)}</Text>
        </View>
        <Text style={styles.title}>{echo.label}</Text>
        {echo.partName !== null && <Text style={styles.line}>{agoPartLine(echo.partName)}</Text>}
      </Pressable>
      <Pressable
        onPress={onDismiss}
        accessibilityRole="button"
        accessibilityLabel={AGO_DISMISS_LABEL}
        style={({ pressed }) => [styles.dismiss, pressed && styles.dismissPressed]}
      >
        <GoodPartsIcon name="close" size={17} color={colors.textSecondary} />
      </Pressable>
    </PressableSurface>
  );
}
