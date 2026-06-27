import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

interface Props {
  onRetry: () => void;
}

export function LoadingRetry({ onRetry }: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <TouchableOpacity style={styles.retryButton} activeOpacity={0.8} onPress={onRetry}>
      <Text style={styles.retryText}>Try again</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    retryButton: {
      minWidth: 132,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.primary,
      marginTop: 24,
    },
    retryText: {
      ...Typography.headline,
      color: c.textOnPrimary,
    },
  });
