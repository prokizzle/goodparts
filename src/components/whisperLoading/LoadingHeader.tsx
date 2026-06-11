import { StyleSheet, Text } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';

interface Props {
  title: string;
  detail: string;
}

export function LoadingHeader({ title, detail }: Props) {
  return (
    <>
      <Text style={styles.eyebrow}>VOICE MODEL</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.detail}>{detail}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  eyebrow: {
    ...Typography.sectionEyebrow,
    color: Colors.textSecondary,
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  title: {
    ...Typography.title,
    textAlign: 'center',
  },
  detail: {
    ...Typography.subheadline,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 10,
    maxWidth: 300,
  },
});
