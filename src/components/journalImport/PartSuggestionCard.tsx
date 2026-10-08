import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import type { PartSuggestion } from '../../supabase/journalImportMapper';
import type { RoleKey } from '../../design-tokens/colors';
import { InlineError, PartChip, SurfaceCard } from '../primitives';
import { ImportActionButton } from './ImportActionButton';
import { IMPORT_COPY, suggestionActionLabel } from './journalImportCopy';

interface PartSuggestionCardProps {
  suggestion: PartSuggestion;
  /** The part it would add to, by its current name, when the person already has it. */
  existingPartName: string | null;
  busy: boolean;
  error: string | null;
  onKeep: (name?: string) => void;
  onDismiss: () => void;
}

/**
 * One part suggested from imported writing (decision 020). Keep, rename then keep, or let it go.
 * Nothing is written to the parts map until Keep (`confirm_part_suggestion`).
 */
export function PartSuggestionCard({ suggestion, existingPartName, busy, error, onKeep, onDismiss }: PartSuggestionCardProps) {
  const { colors, type } = useTheme();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(suggestion.name);
  const trimmed = name.trim();
  const spoken = (action: string) => suggestionActionLabel(action, suggestion.name);
  return (
    <SurfaceCard elevated={false} style={styles.card}>
      <View style={styles.head}>
        <Text style={[type.headline, styles.name]} accessibilityRole="header">
          {suggestion.name}
        </Text>
        <PartChip role={suggestion.roleCategory as RoleKey} compact />
      </View>
      <Text style={[type.caption, styles.line]}>
        {existingPartName ? `${IMPORT_COPY.seenIn(suggestion.evidenceCount)} · ${IMPORT_COPY.addsTo(existingPartName)}` : IMPORT_COPY.seenIn(suggestion.evidenceCount)}
      </Text>
      {suggestion.description ? <Text style={[type.footnote, styles.line, { color: colors.textPrimary }]}>{suggestion.description}</Text> : null}
      {suggestion.firstQuote ? (
        <Text style={[type.footnote, styles.quote, { borderLeftColor: colors.hairline }]}>{`“${suggestion.firstQuote}”`}</Text>
      ) : null}
      {error ? <InlineError message={error} style={styles.line} /> : null}
      {renaming ? (
        <View style={styles.line}>
          <TextInput
            value={name}
            onChangeText={setName}
            accessibilityLabel={spoken(IMPORT_COPY.nameLabel)}
            maxLength={60}
            autoFocus
            style={[type.body, styles.input, { borderColor: colors.hairline, color: colors.textPrimary, backgroundColor: colors.background }]}
          />
          <View style={styles.actions}>
            <ImportActionButton
              tone="primary"
              label={IMPORT_COPY.keepAs}
              accessibilityLabel={spoken(IMPORT_COPY.keepAs)}
              onPress={() => onKeep(trimmed)}
              busy={busy}
              disabled={trimmed === ''}
            />
            <ImportActionButton label={IMPORT_COPY.cancel} accessibilityLabel={spoken(IMPORT_COPY.cancel)} onPress={() => setRenaming(false)} disabled={busy} />
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          <ImportActionButton tone="primary" label={IMPORT_COPY.keep} accessibilityLabel={spoken(IMPORT_COPY.keep)} onPress={() => onKeep()} busy={busy} />
          <ImportActionButton label={IMPORT_COPY.rename} accessibilityLabel={spoken(IMPORT_COPY.rename)} onPress={() => setRenaming(true)} disabled={busy} />
          <ImportActionButton label={IMPORT_COPY.notThis} accessibilityLabel={spoken(IMPORT_COPY.notThis)} onPress={onDismiss} disabled={busy} />
        </View>
      )}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: Spacing.md, padding: Spacing.lg, borderRadius: Radius.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  name: { flexShrink: 1 },
  line: { marginTop: Spacing.xs },
  quote: { marginTop: Spacing.sm, paddingLeft: Spacing.sm, borderLeftWidth: 2 },
  input: { padding: Spacing.sm, borderRadius: Radius.md, borderWidth: StyleSheet.hairlineWidth },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.md },
});
