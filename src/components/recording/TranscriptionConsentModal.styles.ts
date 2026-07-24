import { StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

type Colors = ReturnType<typeof useTheme>['colors'];

export const makeStyles = (colors: Colors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.45)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 28,
    },
    card: {
      width: '100%',
      maxWidth: 420,
      borderRadius: 20,
      padding: 24,
      backgroundColor: colors.surfaceCard,
    },
    title: { marginBottom: 10 },
    body: { marginBottom: 22, lineHeight: 22 },
    primaryBtn: {
      height: 52,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryText: { fontSize: 15, fontWeight: '700' },
    secondaryBtn: {
      height: 48,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 6,
    },
    secondaryText: { fontSize: 14, fontWeight: '600' },
  });
