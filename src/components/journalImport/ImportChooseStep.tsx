import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { InlineError } from '../primitives';
import { ImportActionButton } from './ImportActionButton';
import { IMPORT_COPY, importProblemText, type ImportProblem } from './journalImportCopy';

interface ImportChooseStepProps {
  /** Why the last pick or paste gave nothing to review, or null. */
  problem: ImportProblem | null;
  reading: boolean;
  onPickFile: () => void;
  onPreviewPaste: (text: string) => void;
}

/** Step one: what can come in, and the two ways in. Nothing leaves the phone here. */
export function ImportChooseStep({ problem, reading, onPickFile, onPreviewPaste }: ImportChooseStepProps) {
  const { colors, type } = useTheme();
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  return (
    <View>
      <Text style={[type.title, styles.title]} accessibilityRole="header">
        {IMPORT_COPY.title}
      </Text>
      <Text style={[type.body, styles.gap]}>{IMPORT_COPY.intro}</Text>
      <Text style={[type.footnote, styles.gap]}>{IMPORT_COPY.formats}</Text>
      <Text style={[type.footnote, styles.small]}>{IMPORT_COPY.oncePerAccount}</Text>
      {problem ? <InlineError message={importProblemText(problem)} style={styles.gap} /> : null}
      <View style={styles.actions}>
        <ImportActionButton tone="primary" label={IMPORT_COPY.chooseFile} onPress={onPickFile} busy={reading} />
        {!pasting ? <ImportActionButton label={IMPORT_COPY.pasteInstead} onPress={() => setPasting(true)} disabled={reading} /> : null}
      </View>
      {pasting ? (
        <View style={styles.gap}>
          <TextInput
            value={pasted}
            onChangeText={setPasted}
            multiline
            accessibilityLabel={IMPORT_COPY.pasteLabel}
            placeholder={IMPORT_COPY.pastePlaceholder}
            placeholderTextColor={colors.textMuted}
            textAlignVertical="top"
            style={[
              type.body,
              styles.paste,
              { backgroundColor: colors.surfaceCard, borderColor: colors.hairline, color: colors.textPrimary },
            ]}
          />
          <View style={styles.actions}>
            <ImportActionButton
              label={IMPORT_COPY.previewPaste}
              onPress={() => onPreviewPaste(pasted)}
              disabled={pasted.trim() === '' || reading}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: Spacing.lg },
  gap: { marginTop: Spacing.md },
  small: { marginTop: Spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.lg },
  paste: { minHeight: 180, padding: Spacing.md, borderRadius: Radius.md, borderWidth: StyleSheet.hairlineWidth },
});
