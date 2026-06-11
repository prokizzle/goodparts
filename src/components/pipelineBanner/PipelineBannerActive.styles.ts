import { StyleSheet } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';

export const styles = StyleSheet.create({
  bannerWrap: { paddingHorizontal: 18, marginTop: 18 },
  banner: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 22,
    backgroundColor: Colors.surfaceCard,
    shadowColor: '#2e3b2a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 28,
    elevation: 4,
    padding: 18,
    borderWidth: 0.5,
    borderColor: 'rgba(196,149,106,0.15)',
  },
  bannerRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
    letterSpacing: 0.5,
  },
  headline: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 21,
    color: Colors.textPrimary,
    lineHeight: 24,
    marginTop: 4,
  },
  sub: { fontSize: 12.5, color: Colors.textMuted, marginTop: 3 },
  aggregateTrack: { flexDirection: 'row', gap: 5, marginTop: 14 },
  trackSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(46,59,42,0.08)',
    overflow: 'hidden',
  },
  trackFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    borderRadius: 2,
  },
});
