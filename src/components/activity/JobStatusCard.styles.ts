import { StyleSheet } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { Colors } from '../../design-tokens/colors';

export const styles = StyleSheet.create({
  statusCard: {
    borderRadius: 16,
    padding: 16,
    backgroundColor: Colors.surfaceCard,
    shadowColor: '#2e3b2a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 16,
    elevation: 3,
    borderWidth: 0.5,
    borderColor: Colors.hairline,
    overflow: 'hidden',
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  statusIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headlineRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  statusHeadline: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 19,
    color: Colors.textPrimary,
    lineHeight: 22,
  },
  statusPct: { fontSize: 12.5, color: Colors.textMuted, fontWeight: '600' },
  statusSub: { fontSize: 12.5, color: Colors.textMuted, marginTop: 2 },
  elapsedBlock: { alignItems: 'flex-end' },
  elapsedLabel: { fontSize: 11, color: Colors.textMuted, fontWeight: '500' },
  elapsedValue: { fontSize: 13, color: Colors.textPrimary, fontWeight: '600' },
  overallTrack: {
    height: 5,
    borderRadius: 3,
    marginTop: 13,
    backgroundColor: 'rgba(46,59,42,0.07)',
    overflow: 'hidden',
  },
  overallFill: { height: 5, borderRadius: 3 },
});
