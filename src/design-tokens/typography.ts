import { StyleSheet, type TextStyle } from 'react-native';
import type { ThemeColors } from './colors';

const serif = 'DMSerifDisplay-Regular';
const sans = 'DMSans-Regular';
const sansBold = 'DMSans-Bold';

/** The loaded faces, for call sites that set a weight inline: a bare
 *  `fontWeight` without a family falls back to the system font on BOTH
 *  platforms (GOO-502) — pair weight with `FontFamilies.sansBold`. */
export const FontFamilies = { serif, sans, sansBold } as const;

// GOO-502: Android reserves extra vertical space for ascenders/descenders by
// default (`includeFontPadding`), sinking DM Serif/DM Sans baselines visibly
// below their iOS positions in fixed-height rows. iOS ignores the flag.
const noFontPadding = { includeFontPadding: false as const };

// GOO-446: letter-spacing was 7 ad-hoc values across 25 declarations. Four
// named tracks; the letterSpacing scan holds source to these.
export const Tracking = {
  subtle: 0.3,
  label: 0.5,
  wide: 1.2,
  eyebrow: 1.5,
} as const;

// Color is deliberately ABSENT from every static variant. RN <Text> does not
// inherit color from parent views and has no global default we control, so a
// baked-in hex here becomes the color everywhere a call site forgets to
// override it — which is how GOO-435 shipped light-palette ink onto the dark
// canvas (journal transcript measured at 1.406:1, vs the 4.5:1 WCAG AA floor).
// With no color in the token, a forgotten override renders RN's default black:
// ugly and instantly visible in either theme, instead of silently unreadable
// in one. Theme-correct color is merged per variant by makeTypography below;
// consume `type` from useTheme(), not this constant, for anything user-facing.
export const Typography = StyleSheet.create({
  display: { ...noFontPadding, fontFamily: serif, fontSize: 34, lineHeight: 38, letterSpacing: -0.3 },
  title: { ...noFontPadding, fontFamily: serif, fontSize: 28, lineHeight: 32 },
  title2: { ...noFontPadding, fontFamily: serif, fontSize: 22, lineHeight: 26 },
  // GOO-446: title3 is the serif FLOOR — DM Serif Display is optically wrong
  // below ~20 (the audit found it doing body work at 17-19). A serif heading
  // smaller than this becomes headline (sans), not a smaller serif.
  title3: { ...noFontPadding, fontFamily: serif, fontSize: 20, lineHeight: 24 },
  headline: { ...noFontPadding, fontFamily: sansBold, fontSize: 17, fontWeight: '600', lineHeight: 22 },
  body: { ...noFontPadding, fontFamily: sans, fontSize: 17, lineHeight: 24 },
  subheadline: { ...noFontPadding, fontFamily: sans, fontSize: 15, lineHeight: 20 },
  // GOO-446: the single most-used size in the app (22 sites) was not on the
  // scale — the scale was HIG sizes copied verbatim, describing an app other
  // than this one. Now it is on the scale.
  callout: { ...noFontPadding, fontFamily: sans, fontSize: 14, lineHeight: 19 },
  footnote: { ...noFontPadding, fontFamily: sans, fontSize: 13, lineHeight: 18 },
  caption: { ...noFontPadding, fontFamily: sans, fontSize: 12, lineHeight: 16 },
  captionBold: { ...noFontPadding, fontFamily: sansBold, fontSize: 12, fontWeight: '600', lineHeight: 16 },
  sectionEyebrow: { ...noFontPadding, fontFamily: sansBold, fontSize: 12, fontWeight: '600', letterSpacing: 1.5, textTransform: 'uppercase' },
  tabLabel: { ...noFontPadding, fontFamily: sansBold, fontSize: 10, fontWeight: '600', letterSpacing: 0.3 },
  journalBody: { ...noFontPadding, fontFamily: sans, fontSize: 17, lineHeight: 25 },
  journalTime: { ...noFontPadding, fontFamily: sans, fontSize: 12, fontVariant: ['tabular-nums'] },
  // Tracked variants: the size/weight/track combinations components were
  // assembling inline with `letterSpacing: Tracking.*`, so a call site picks a
  // variant instead of restating the metrics.
  captionLabel: { ...noFontPadding, fontFamily: sans, fontSize: 12, lineHeight: 16, letterSpacing: Tracking.label, textTransform: 'uppercase' },
  captionBoldTracked: { ...noFontPadding, fontFamily: sansBold, fontSize: 12, fontWeight: '600', lineHeight: 16, letterSpacing: Tracking.subtle },
  captionBoldLabel: { ...noFontPadding, fontFamily: sansBold, fontSize: 12, fontWeight: '600', lineHeight: 16, letterSpacing: Tracking.label },
  chipLabel: { ...noFontPadding, fontFamily: sansBold, fontSize: 11.5, fontWeight: '600', letterSpacing: Tracking.subtle },
  microLabel: { ...noFontPadding, fontFamily: sansBold, fontSize: 11, fontWeight: '700', letterSpacing: Tracking.label },
  microWide: { ...noFontPadding, fontFamily: sansBold, fontSize: 11, fontWeight: '600', letterSpacing: Tracking.wide },
  microEyebrow: { ...noFontPadding, fontFamily: sansBold, fontSize: 11, fontWeight: '600', letterSpacing: Tracking.eyebrow },
  badgeLabel: { ...noFontPadding, fontFamily: sansBold, fontSize: 10, fontWeight: '600', letterSpacing: Tracking.wide },
});

export type TypographyVariant = keyof typeof Typography;
export type ThemedTypography = Record<TypographyVariant, TextStyle>;

// tabLabel is the one variant with no role: NativeTabBar tints it per-state
// (active/inactive), so a token color would always be overridden anyway.
const VARIANT_TEXT_ROLE: Record<
  Exclude<TypographyVariant, 'tabLabel'>,
  'textPrimary' | 'textSecondary' | 'textMuted'
> = {
  display: 'textPrimary',
  title: 'textPrimary',
  title2: 'textPrimary',
  title3: 'textPrimary',
  headline: 'textPrimary',
  body: 'textPrimary',
  callout: 'textPrimary',
  journalBody: 'textPrimary',
  subheadline: 'textSecondary',
  sectionEyebrow: 'textSecondary',
  footnote: 'textMuted',
  caption: 'textMuted',
  captionBold: 'textMuted',
  journalTime: 'textMuted',
  captionLabel: 'textMuted',
  captionBoldTracked: 'textMuted',
  captionBoldLabel: 'textMuted',
  chipLabel: 'textMuted',
  microLabel: 'textMuted',
  microWide: 'textMuted',
  microEyebrow: 'textSecondary',
  badgeLabel: 'textMuted',
};

// Builds the theme-aware variant set: same metrics as Typography with the
// palette's text role merged in and fontSize/lineHeight multiplied by the
// user's text scale. letterSpacing is intentionally NOT scaled — tracking is
// tuned per size band, and scaling it makes large serif headings gappy.
export function makeTypography(colors: ThemeColors, scale = 1): ThemedTypography {
  const variants = Object.keys(Typography) as TypographyVariant[];
  return Object.fromEntries(
    variants.map((name) => {
      const base = Typography[name];
      const style: TextStyle = {
        ...base,
        fontSize: base.fontSize * scale,
        ...('lineHeight' in base ? { lineHeight: base.lineHeight * scale } : {}),
        ...(name === 'tabLabel' ? {} : { color: colors[VARIANT_TEXT_ROLE[name]] }),
      };
      return [name, style] as const;
    }),
  ) as ThemedTypography;
}
