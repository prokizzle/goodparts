import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet, Share } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sentry from '@sentry/react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { Radius, Spacing } from '../../src/design-tokens/spacing';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';
import { InlineError } from '../../src/components/primitives';
import { useJournalStore } from '../../src/store/journalStore';

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export default function ExportScreen() {
  const { colors, type } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Subscribe to live counts so the summary reflects current data.
  const entries = useJournalStore((s) => s.entries);
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
  const insights = useJournalStore((s) => s.insights);

  const summaryRows = [
    pluralize(entries.length, 'entry', 'entries'),
    pluralize(parts.length, 'part', 'parts'),
    pluralize(mentions.length, 'person', 'people'),
    pluralize(insights.length, 'insight', 'insights'),
  ];

  async function handleExport() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const state = useJournalStore.getState();
      const payload = {
        exportedAt: new Date().toISOString(),
        uid: state.uid,
        scope: 'loaded-data',
        entries: state.entries,
        parts: state.parts,
        mentions: state.mentions,
        insights: state.insights,
      };
      const json = JSON.stringify(payload, null, 2);
      // Both directories can be null on Android — bail out clearly rather than
      // writing to a "null..." path.
      const dir = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
      if (!dir) {
        setError('Export failed: could not access local storage to write the export.');
        return;
      }
      const uri = dir + 'goodparts-export.json';
      await FileSystem.writeAsStringAsync(uri, json);
      // expo-sharing is the only path that attaches the file on both platforms.
      // Load it lazily — a static import would crash this screen on an older
      // dev-client binary that lacks the native module. The catch handles that
      // (common) case AND logs any OTHER import failure to Sentry before falling
      // back to RN Share, so a real regression inside expo-sharing isn't masked.
      let Sharing: typeof import('expo-sharing') | null = null;
      try {
        Sharing = await import('expo-sharing');
      } catch (e) {
        Sentry.captureException(e, { tags: { flow: 'exportShareImport' } });
        Sharing = null;
      }
      let sharedViaExpo = false;
      if (Sharing && (await Sharing.isAvailableAsync())) {
        // expo-sharing is present: commit to it as the file-attaching path. Mark
        // handled BEFORE the call so a shareAsync failure does NOT silently fall
        // back to RN Share (which can't attach the file on Android) — a real
        // error propagates to the outer catch and surfaces "Export failed".
        sharedViaExpo = true;
        await Sharing.shareAsync(uri, {
          mimeType: 'application/json',
          dialogTitle: 'Export your GoodParts data',
          UTI: 'public.json',
        });
      }
      if (!sharedViaExpo) {
        // RN Share fallback (expo-sharing unavailable). `url` attaches the file
        // on iOS but is ignored on Android, so put the file path in the message
        // too — otherwise Android users get neither an attachment nor the path.
        await Share.share({ url: uri, message: `My GoodParts journal export\n${uri}` });
      }
    } catch {
      setError('Export failed: could not create the export file.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsScreen title="Export your data" subtitle="Currently loaded data, as JSON">
      <SettingsCard style={styles.summaryCard}>
        {summaryRows.map((row, i) => (
          <View
            key={row}
            style={[
              styles.summaryRow,
              i < summaryRows.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
            ]}
          >
            <Text style={[type.body, styles.count, { color: colors.textPrimary }]}>{row}</Text>
          </View>
        ))}
      </SettingsCard>

      <TouchableOpacity
        accessibilityRole="button"
        // While busy the Text child gives way to the ActivityIndicator, so the
        // control needs its own name; the state keeps the spinner audible.
        accessibilityLabel="Export your data"
        accessibilityState={{ busy }}
        activeOpacity={0.85}
        disabled={busy}
        onPress={handleExport}
        style={[styles.exportButton, { backgroundColor: colors.primary, opacity: busy ? 0.7 : 1 }]}
      >
        {busy ? (
          <ActivityIndicator color={colors.textOnPrimary} />
        ) : (
          <Text style={[type.headline, { color: colors.textOnPrimary }]}>Export</Text>
        )}
      </TouchableOpacity>
      {error ? (
        <InlineError message={error} onRetry={() => void handleExport()} style={styles.error} />
      ) : null}

      <Text style={[type.caption, styles.caption, { color: colors.textMuted }]}>
        Exports only the entries, parts, people, and insights currently loaded in the app. Older or unloaded records may be missing. Audio files are not included.
      </Text>
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    marginTop: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xs,
  },
  summaryRow: {
    paddingVertical: Spacing.lg,
  },
  count: { fontVariant: ['tabular-nums'] },
  exportButton: {
    marginTop: Spacing.xl,
    borderRadius: Radius.xl,
    paddingVertical: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 54,
  },
  error: { marginTop: Spacing.sm, paddingHorizontal: Spacing.xs },
  caption: {
    marginTop: Spacing.lg,
    paddingHorizontal: Spacing.xs,
    lineHeight: 18,
  },
});
