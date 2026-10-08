import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { useCollectionGrant, type CollectionGrantGate } from '../../hooks/useCollectionGrant';
import { ConsentToggleRow } from './ConsentToggleRow';
import { COLLECTION_NOTE_COPY } from './collectionNoteCopy';

export interface CollectionConsentNoteProps {
  /** The gate whose answer the note shows; a screen that also checks before sending passes its own. */
  gate: CollectionGrantGate;
  /** What the note says when the grant is missing; defaults to the typed-text line. */
  missingMessage?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * The inline note beside a gated action (GOO-918), never a modal. With no collection grant it says
 * nothing was sent and offers the collection switch; turning it on records the grant (the gate's
 * inline channel) and the note goes, so the person can send what they wrote. While the grant
 * cannot be checked it says so and offers to check again. Granted, or still checking, it renders
 * nothing.
 */
export function CollectionConsentNote({ gate, missingMessage = COLLECTION_NOTE_COPY.missing, style }: CollectionConsentNoteProps) {
  const { colors, type } = useTheme();
  if (gate.status !== 'missing' && gate.status !== 'unknown') return null;
  const box = [styles.box, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }, style];
  if (gate.status === 'unknown') {
    return (
      <View style={box} accessibilityLiveRegion="polite" testID="collection-consent-note">
        <Text style={[type.footnote, { color: colors.textSecondary }]}>{COLLECTION_NOTE_COPY.unknown}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => void gate.check()}
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
        >
          <Text style={[type.footnote, styles.retryText, { color: colors.primary }]}>{COLLECTION_NOTE_COPY.retry}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={box} accessibilityLiveRegion="polite" testID="collection-consent-note">
      <Text style={[type.footnote, { color: colors.textSecondary }]}>{missingMessage}</Text>
      <ConsentToggleRow
        kind="collection"
        value={gate.granting}
        disabled={gate.granting}
        onValueChange={(next) => {
          if (next) void gate.grant();
        }}
        caption={gate.grantFailed ? COLLECTION_NOTE_COPY.grantFailed : null}
        captionTone="error"
      />
    </View>
  );
}

/** The note with its own gate, for a surface that only shows it and lets the store refuse sends. */
export function CollectionConsentNoteAuto(props: Omit<CollectionConsentNoteProps, 'gate'>) {
  const gate = useCollectionGrant();
  return <CollectionConsentNote gate={gate} {...props} />;
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: Radius.md, padding: Spacing.md, gap: Spacing.sm },
  retry: { minHeight: HitTarget, justifyContent: 'center', alignSelf: 'flex-start' },
  retryText: { textDecorationLine: 'underline' },
  pressed: { opacity: 0.6 },
});
