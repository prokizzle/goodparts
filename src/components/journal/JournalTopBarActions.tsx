import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { hitSlopToReach, Radius, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { IconButton } from '../primitives';
import { ProcessingRing } from './ProcessingRing';
import { activityBadgeCopy, activityBadgeNumber } from './journalTopBarSelectors';

interface JournalTopBarActionsProps {
  isPro: boolean;
  activityCount: number;
  inFlightCount: number;
  failedCount: number;
  /** Open "Needs you" decisions (GOO-941); counted on the badge with failures. */
  needsYouCount?: number;
  onOpenPro: () => void;
  onOpenSettings: () => void;
  onOpenActivity: () => void;
}

export function JournalTopBarActions({
  isPro,
  activityCount,
  inFlightCount,
  failedCount,
  needsYouCount = 0,
  onOpenPro,
  onOpenSettings,
  onOpenActivity,
}: JournalTopBarActionsProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const badge = activityBadgeNumber(needsYouCount, failedCount);
  return (
    <>
      {!isPro && (
        <TouchableOpacity
          onPress={onOpenPro}
          hitSlop={PRO_PILL_SLOP}
          style={styles.proPill}
          activeOpacity={ActiveOpacity}
          accessibilityLabel="Open GoodParts Pro"
          accessibilityRole="button"
        >
          {/* GOO-438: the pill's sparkle pairs with the "Pro" label — both take
              accentText (accentDeep failed AA on light); the pill's accent
              tint fill below stays. */}
          <GoodPartsIcon name="sparkles" size={12} color={colors.accentText} />
          <Text style={styles.proPillText} maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE}>
            Pro
          </Text>
        </TouchableOpacity>
      )}
      <IconButton icon="gear" onPress={onOpenSettings} label="Settings" />
      <View style={styles.activityWrap}>
        {inFlightCount > 0 && <ProcessingRing />}
        {/* GOO-475: this button always navigates to /activity. The drawer's
            disclosure lives on the peek strip's chevron, the only control that
            opens it — so there is no mode to reflect here. */}
        <IconButton
          icon="activity"
          onPress={onOpenActivity}
          label={activityBadgeCopy(activityCount, inFlightCount, failedCount, needsYouCount)}
        >
          {/* A calm number, no alarm colour: what is owed a tap. The button's label already
              says it in words, so the badge itself is hidden from assistive tech. */}
          {badge !== 0 && (
            <View
              style={styles.iconBadge}
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
            >
              <Text style={styles.iconBadgeText} maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE}>
                {badge}
              </Text>
            </View>
          )}
        </IconButton>
      </View>
    </>
  );
}

// The badge grows sideways with its text (minWidth, no fixed width) but sits on a 44pt control,
// so its text stops scaling at 1.3x rather than covering the icon.
const BADGE_MAX_FONT_SCALE = 1.3;

// GOO-439: the pill's measured visual (~54 x 36) — the dense top bar can't grow the box.
const PRO_PILL_SLOP = hitSlopToReach(54, 36);

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    activityWrap: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconBadge: {
      position: 'absolute',
      top: -1,
      right: -1,
      minWidth: 17,
      minHeight: 17,
      borderRadius: Radius.pill,
      paddingHorizontal: Spacing.xs,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: colors.background,
    },
    iconBadgeText: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 9,
      fontWeight: '700',
      // goodparts-0i1: ink on the accent badge fill is textOnAccent; white was 2.67:1 on light
      // accent (and 2.17:1 on dark, GOO-437).
      color: colors.textOnAccent,
      fontVariant: ['tabular-nums'],
    },
    proPill: {
      minHeight: 36,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.pill,
      backgroundColor: `${colors.accent}22`,
    },
    // GOO-438: 11px informational label — accentDeep measured 2.82:1 on the
    // light surface; accentText clears 4.5:1 on the pill's accent+'22' tint.
    // Capped like the badge: the bar row holds it, and chrome that grows unbounded would
    // push the row past the height the screens below pad for (goodparts-v7i, A11Y-13).
    proPillText: {
      ...type.microLabel,
      color: colors.accentText,
    },
  });
