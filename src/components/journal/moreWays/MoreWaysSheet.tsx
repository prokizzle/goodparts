import type { RefObject } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  HitTarget,
  Radius,
  Shadow,
  Spacing,
} from "../../../design-tokens/spacing";
import { useTheme } from "../../../theme/ThemeContext";
import { GoodPartsIcon } from "../../GoodPartsIcon";
import { MORE_WAYS_COPY, type MoreWaysEntry } from "./moreWaysEntries";

interface MoreWaysSheetProps {
  visible: boolean;
  entries: readonly MoreWaysEntry[];
  /** Takes screen-reader focus when the sheet opens. */
  headingRef: RefObject<TextInstance | null>;
  onChoose: (entry: MoreWaysEntry) => void;
  /** Close, the backdrop, or the platform back action. */
  onDismiss: () => void;
}

/**
 * The sheet behind home's "More ways to begin" row (GOO-977). The panel is marked modal, so
 * VoiceOver stays inside it, and the Modal holds TalkBack in its own window; Close is inside the
 * panel for that reason, and the backdrop is a tap target for sighted users only.
 */
export function MoreWaysSheet({
  visible,
  entries,
  headingRef,
  onChoose,
  onDismiss,
}: MoreWaysSheetProps) {
  return (
    <Modal
      testID="more-ways-modal"
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <SheetPanel
        entries={entries}
        headingRef={headingRef}
        onChoose={onChoose}
        onDismiss={onDismiss}
      />
    </Modal>
  );
}

/** Mounted only while the Modal shows, so the safe-area read happens only for an open sheet. */
function SheetPanel({
  entries,
  headingRef,
  onChoose,
  onDismiss,
}: Omit<MoreWaysSheetProps, "visible">) {
  const { colors, type } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  return (
    <View style={styles.container}>
      <Pressable
        testID="more-ways-backdrop"
        style={styles.backdrop}
        onPress={onDismiss}
        accessible={false}
        importantForAccessibility="no"
      />
      <View
        testID="more-ways-sheet"
        accessibilityViewIsModal
        style={[styles.sheet, { paddingBottom: Spacing.lg + insets.bottom }]}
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
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel={MORE_WAYS_COPY.close}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <GoodPartsIcon
              name="close"
              size={18}
              color={colors.textSecondary}
            />
          </Pressable>
        </View>
        {/* Bounded and scrollable: with large text or a short viewport no option is ever cut off.
            The header with Close stays fixed above it. */}
        <ScrollView testID="more-ways-options" bounces={false}>
          {entries.map((entry) => (
            <Pressable
              key={entry.key}
              onPress={() => onChoose(entry)}
              accessibilityRole="button"
              accessibilityLabel={entry.title}
              accessibilityHint={entry.hint}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <GoodPartsIcon
                name={entry.icon}
                size={20}
                color={colors.textSecondary}
              />
              <View style={styles.rowText}>
                <Text style={[type.headline, styles.rowTitle]}>
                  {entry.title}
                </Text>
                <Text style={[type.subheadline, styles.rowHint]}>
                  {entry.hint}
                </Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>["colors"]) =>
  StyleSheet.create({
    container: { flex: 1, justifyContent: "flex-end" },
    // GOO-442's shared scrim token, as ContentMenu's sheet uses.
    backdrop: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.scrim,
    },
    // GOO-442's one modal-panel fill, anchored to the bottom within thumb reach.
    sheet: {
      backgroundColor: colors.surfaceOverlay,
      borderTopLeftRadius: Radius.xxl,
      borderTopRightRadius: Radius.xxl,
      maxHeight: "80%",
      paddingTop: Spacing.sm,
      paddingHorizontal: Spacing.sm,
      ...Shadow.hero,
    },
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
