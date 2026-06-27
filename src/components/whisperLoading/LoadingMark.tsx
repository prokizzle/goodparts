import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

interface Props {
  isError: boolean;
}

export function LoadingMark({ isError }: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View style={styles.mark}>
      {isError ? (
        <Text style={styles.markText}>!</Text>
      ) : (
        <ActivityIndicator color={colors.primary} />
      )}
    </View>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    mark: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.surfaceCard,
      borderWidth: 0.5,
      borderColor: c.hairline,
      marginBottom: 18,
    },
    markText: {
      fontFamily: Typography.headline.fontFamily,
      fontSize: 20,
      fontWeight: '600',
      color: c.error,
    },
  });
