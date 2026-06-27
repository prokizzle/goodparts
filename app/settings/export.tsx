import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet, Share, Alert } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useTheme } from '../../src/theme/ThemeContext';
import { Typography } from '../../src/design-tokens/typography';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';
import { useJournalStore } from '../../src/store/journalStore';

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export default function ExportScreen() {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);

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
    try {
      const state = useJournalStore.getState();
      const payload = {
        exportedAt: new Date().toISOString(),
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
        Alert.alert('Export failed', 'Could not access local storage to write the export.');
        return;
      }
      const uri = dir + 'goodparts-export.json';
      await FileSystem.writeAsStringAsync(uri, json);
      // expo-sharing attaches the file on both iOS and Android; RN Share's `url`
      // is iOS-only and would drop the file on Android.
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/json',
          dialogTitle: 'Export your GoodParts data',
          UTI: 'public.json',
        });
      } else {
        await Share.share({ url: uri, message: 'My GoodParts journal export' });
      }
    } catch {
      Alert.alert('Export failed', 'Could not create the export file.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsScreen title="Export your data" subtitle="Everything, as JSON">
      <SettingsCard style={styles.summaryCard}>
        {summaryRows.map((row, i) => (
          <View
            key={row}
            style={[
              styles.summaryRow,
              i < summaryRows.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
            ]}
          >
            <Text style={[Typography.body, { color: colors.textPrimary }]}>{row}</Text>
          </View>
        ))}
      </SettingsCard>

      <TouchableOpacity
        accessibilityRole="button"
        activeOpacity={0.85}
        disabled={busy}
        onPress={handleExport}
        style={[styles.exportButton, { backgroundColor: colors.primary, opacity: busy ? 0.7 : 1 }]}
      >
        {busy ? (
          <ActivityIndicator color={colors.textOnPrimary} />
        ) : (
          <Text style={[Typography.headline, { color: colors.textOnPrimary }]}>Export</Text>
        )}
      </TouchableOpacity>

      <Text style={[Typography.caption, styles.caption, { color: colors.textMuted }]}>
        Includes transcripts, detected parts, people, and insights. Audio files are not included.
      </Text>
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    marginTop: 18,
    paddingHorizontal: 16,
    paddingVertical: 2,
  },
  summaryRow: {
    paddingVertical: 14,
  },
  exportButton: {
    marginTop: 20,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 54,
  },
  caption: {
    marginTop: 14,
    paddingHorizontal: 4,
    lineHeight: 18,
  },
});
