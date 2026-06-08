import { StyleSheet } from 'react-native';

const serif = 'DMSerifDisplay-Regular';
const sans = 'DMSans-Regular';
const sansBold = 'DMSans-Bold';

export const Typography = StyleSheet.create({
  display: { fontFamily: serif, fontSize: 34, lineHeight: 38, letterSpacing: -0.3, color: '#2e3b2a' },
  title: { fontFamily: serif, fontSize: 28, lineHeight: 32, color: '#2e3b2a' },
  title2: { fontFamily: serif, fontSize: 22, lineHeight: 26, color: '#2e3b2a' },
  headline: { fontFamily: sansBold, fontSize: 15, fontWeight: '600', lineHeight: 20, color: '#2e3b2a' },
  body: { fontFamily: sans, fontSize: 15, lineHeight: 22, color: '#2e3b2a' },
  subheadline: { fontFamily: sans, fontSize: 13, lineHeight: 18, color: '#5e6b58' },
  footnote: { fontFamily: sans, fontSize: 12, lineHeight: 16, color: '#8a9385' },
  caption: { fontFamily: sans, fontSize: 11, lineHeight: 14, color: '#8a9385' },
  captionBold: { fontFamily: sansBold, fontSize: 11, fontWeight: '600', lineHeight: 14, color: '#8a9385' },
  sectionEyebrow: { fontFamily: sansBold, fontSize: 11, fontWeight: '600', letterSpacing: 1.5, textTransform: 'uppercase' as any, color: '#5e6b58' },
  tabLabel: { fontFamily: sansBold, fontSize: 10, fontWeight: '600', letterSpacing: 0.3 },
  journalBody: { fontFamily: sans, fontSize: 15, lineHeight: 23, color: '#2e3b2a' },
  journalTime: { fontFamily: sans, fontSize: 12, color: '#8a9385', fontVariant: ['tabular-nums'] as any },
});
