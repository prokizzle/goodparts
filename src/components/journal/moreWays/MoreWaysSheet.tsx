import type { RefObject } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextInstance,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  HitTarget,
  Radius,
  Spacing,
} from "../../../design-tokens/spacing";
import { useTheme } from "../../../theme/ThemeContext";
import { GoodPartsIcon } from "../../GoodPartsIcon";
import { useSheetRoute } from "../../sheets/sheetBridge";
import { MORE_WAYS_COPY, type MoreWaysEntry } from "./moreWaysEntries";

interface MoreWaysSheetProps {
  visible: boolean;
  entries: readonly MoreWaysEntry[];
  /** Takes screen-reader focus when the sheet opens. */
  headingRef: RefObject<TextInstance | null>;
  /** Runs after the sheet has gone, so a screen it pushes lands under nothing. */
  onChoose: (entry: MoreWaysEntry) => void;
  /** Close, a swipe down, or the platform back action. */
  onDismiss: () => void;
}

/** What the more-ways route renders from: the sheet's props without `visible`. */
export type MoreWaysSheetEntry = Omit<MoreWaysSheetProps, "visible">;

/** The more-ways sheet route (app/more-ways.tsx), registered in the root Stack as a formSheet. */
export const MORE_WAYS_SHEET_HREF = "/more-ways";

/**
 * The sheet behind home's "More ways to begin" row (GOO-977). A native formSheet route since
 * goodparts-i4h: it rises, fits its rows, and a swipe down closes it, like every system sheet.
 * The trigger keeps this component's `visible` API; the sheet bridge carries the props to the
 * route. VoiceOver stays inside the presented sheet, and Close stays inside it too.
 */
export function MoreWaysSheet({ visible, ...entry }: MoreWaysSheetProps) {
  const router = useRouter();
  useSheetRoute("more-ways", MORE_WAYS_SHEET_HREF, visible, entry, router.push);
  return null;
}

interface MoreWaysSheetContentProps {
  entries: readonly MoreWaysEntry[];
  headingRef: RefObject<TextInstance | null>;
  onChoose: (entry: MoreWaysEntry) => void;
  onClose: () => void;
}

/** The sheet's rows, rendered by the route inside the native sheet. */
export function MoreWaysSheetContent({
  entries,
  headingRef,
  onChoose,
  onClose,
}: MoreWaysSheetContentProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);

  // Focus starts on the heading: MoreWaysToBegin moves it there on open, through `headingRef`,
  // and back to its row on a dismissal (GOO-977).

  return (
    // The bottom inset is measured, not assumed: an iOS 26 sheet floating clear of the home
    // indicator gets none, an edge-attached one (iOS 18, the full detent, Android) gets it.
    <SafeAreaView
      edges={["bottom"]}
      testID="more-ways-sheet"
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
      style={styles.sheet}
    >
      <View style={styles.header}>
        <Text
          ref={headingRef}
          accessibilityRole="header"
          style={[type.headline, styles.heading]}
        >
          {MORE_WAYS_COPY.trigger}
        </Text>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={MORE_WAYS_COPY.close}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <GoodPartsIcon name="close" size={18} color={colors.textSecondary} />
        </Pressable>
      </View>
      {/* Bounded and scrollable: with large text or a short viewport no option is ever cut off.
          The header with Close stays fixed above it. It bounces only when it overflows
          (MOT-13). */}
      <ScrollView testID="more-ways-options" alwaysBounceVertical={false} style={styles.options}>
        {entries.map((entry) => (
          <Pressable
            key={entry.key}
            onPress={() => onChoose(entry)}
            accessibilityRole="button"
            accessibilityLabel={entry.title}
            accessibilityHint={entry.hint}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <GoodPartsIcon name={entry.icon} size={20} color={colors.textSecondary} />
            <View style={styles.rowText}>
              <Text style={[type.headline, styles.rowTitle]}>{entry.title}</Text>
              <Text style={[type.subheadline, styles.rowHint]}>{entry.hint}</Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>["colors"]) =>
  StyleSheet.create({
    // The native sheet draws the surface, corners and grabber (goodparts-i4h); GOO-442's
    // modal-panel fill is set on the route's content style.
    // fitToContents sizes the sheet to these rows, up to the screen. Past that the sheet is
    // capped, so the content and its list shrink to it and the list scrolls; nothing is clipped.
    sheet: {
      flexShrink: 1,
      paddingTop: Spacing.lg,
      paddingHorizontal: Spacing.sm,
      paddingBottom: Spacing.lg,
    },
    options: { flexShrink: 1 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingLeft: Spacing.md,
      marginBottom: Spacing.xs,
    },
    heading: { flex: 1, color: colors.textPrimary },
    close: {
      width: HitTarget,
      height: HitTarget,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: Radius.pill,
    },
    // Left-aligned rows: an icon, then the title with its hint under it as visible text.
    row: {
      minHeight: HitTarget,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-start",
      gap: Spacing.md,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.md,
      borderRadius: Radius.lg,
    },
    rowText: { flex: 1, gap: 2 },
    rowTitle: { color: colors.textPrimary },
    rowHint: { color: colors.textSecondary },
    // A fill change, the surfaces' press language (GOO-440).
    pressed: { backgroundColor: colors.surfacePressed },
  });
