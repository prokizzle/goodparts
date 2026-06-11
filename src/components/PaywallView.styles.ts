import { StyleSheet } from 'react-native';
import { Typography } from '../design-tokens/typography';
import { Colors } from '../design-tokens/colors';

export const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 12 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(30,30,30,0.05)', alignItems: 'center', justifyContent: 'center' },
  closeIcon: { fontSize: 16, color: 'rgba(30,30,30,0.6)' },
  restoreBtn: { paddingHorizontal: 12, paddingVertical: 6 },
  restoreText: { ...Typography.captionBold, color: Colors.primary },
  body: { flex: 1 },
  bodyContent: { padding: 24, paddingBottom: 60 },
  featureList: { marginTop: 32, gap: 12 },
  productList: { marginTop: 32, gap: 10 },
});
