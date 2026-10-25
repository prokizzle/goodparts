/**
 * "Where this entry lives" (GOO-596): one line per artifact, re-read each time the screen gains
 * focus. The words and the rules that pick them live in entryResidency.ts and
 * entryResidencyCopy.ts; this only loads the two facts and lays the lines out.
 *
 * Nothing here can fail the screen: no answer (an old database, no network) shows the unchecked
 * lines, and a missing local check shows no local line.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { SectionHead, SurfaceCard } from '../primitives';
import { ENTRY_RESIDENCY_COPY } from './entryResidencyCopy';
import {
  entryResidencyView,
  formatResidencyTime,
  formatResidencyWhen,
  parseEntryResidency,
  type EntryResidencyFacts,
} from '../../services/entryResidency';
import { fetchEntryProvenance } from '../../supabase/journal';
import { hasLocalRecording } from '../../services/entryLocalCopy';

interface Props {
  entryId: string;
  createdAt: Date | undefined;
  clientSubmitKey: string | undefined;
  audioObjectKey: string | undefined;
  /** The screen is focused: each gain of focus re-reads, so a delete elsewhere shows. */
  focused: boolean;
}

type Loaded = { facts: EntryResidencyFacts | null; localCopy: boolean };

export function EntryResidencyBlock({ entryId, createdAt, clientSubmitKey, audioObjectKey, focused }: Props) {
  const { colors, type } = useTheme();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!focused) return;
    let live = true;
    const keys = { clientSubmitKey: clientSubmitKey ?? null, audioObjectKey: audioObjectKey ?? null };
    void Promise.all([fetchEntryProvenance(entryId), hasLocalRecording(entryId, keys)]).then(([raw, localCopy]) => {
      if (live) setLoaded({ facts: parseEntryResidency(raw), localCopy });
    });
    return () => {
      live = false;
    };
  }, [entryId, clientSubmitKey, audioObjectKey, focused]);

  if (!loaded) return null;
  const view = entryResidencyView({
    ...loaded,
    createdAt,
    formatWhen: formatResidencyWhen,
    formatTime: formatResidencyTime,
  });

  return (
    <View testID="entry-residency">
      <SectionHead title={ENTRY_RESIDENCY_COPY.title} style={styles.section} />
      <SurfaceCard style={styles.card}>
        {view.lines.map((line) => (
          <Text key={line} style={[type.subheadline, styles.line]}>
            {line}
          </Text>
        ))}
        {view.footer && (
          <Text style={[type.footnote, styles.footer, { color: colors.textSecondary }]}>{view.footer}</Text>
        )}
      </SurfaceCard>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: 0, paddingTop: Spacing.xxxl, paddingBottom: Spacing.sm },
  card: { padding: Spacing.cardPadding },
  line: { marginBottom: Spacing.sm },
  footer: { marginTop: Spacing.xs },
});
