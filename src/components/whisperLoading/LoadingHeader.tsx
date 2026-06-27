import { StyleSheet, Text } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

interface Props {
  title: string;
  detail: string;
}

export function LoadingHeader({ title, detail }: Props) {
  const { colors } = useTheme();
  return (
    <>
      <Text style={[styles.eyebrow, { color: colors.textSecondary }]}>VOICE MODEL</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={[styles.detail, { color: colors.textSecondary }]}>{detail}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  eyebrow: {
    ...Typography.sectionEyebrow,
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  title: {
    ...Typography.title,
    textAlign: 'center',
  },
  detail: {
    ...Typography.subheadline,
    textAlign: 'center',
    marginTop: 10,
    maxWidth: 300,
  },
});
