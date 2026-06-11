import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';

interface Props {
  isError: boolean;
}

export function LoadingMark({ isError }: Props) {
  return (
    <View style={styles.mark}>
      {isError ? (
        <Text style={styles.markText}>!</Text>
      ) : (
        <ActivityIndicator color={Colors.primary} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5,
    borderColor: Colors.hairline,
    marginBottom: 18,
  },
  markText: {
    fontFamily: Typography.headline.fontFamily,
    fontSize: 20,
    fontWeight: '600',
    color: Colors.error,
  },
});
