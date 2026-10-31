import React, { useCallback, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet, Share } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sentry from '@sentry/react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { Radius, Spacing } from '../../src/design-tokens/spacing';
import { SettingsScreen, SettingsCard } from '../../src/components/settings/SettingsScreen';
import { InlineError } from '../../src/components/primitives';
import { useJournalStore } from '../../src/store/journalStore';
import { useResetOnAccountChange } from '../../src/hooks/useResetOnAccountChange';
import {
  ACCOUNT_EXPORT_INCLUDES,
  EXPORT_WRITE_FAILED,
  accountExportFailureCopy,
} from '../../src/services/accountExportCopy';

// Loaded on use through require, as privacy-request.tsx loads its service: jest cannot evaluate a
// dynamic import() without --experimental-vm-modules.
const loadService = () => require('../../src/supabase/accountExport') as typeof import('../../src/supabase/accountExport');

/**
 * GOO-892: the export is the server's copy of the whole account (export_account_data), written as
 * it came. It used to serialise the store, which held only what the app had loaded.
 */
export default function ExportScreen() {
  const { colors, type } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uid = useJournalStore((s) => s.uid);
  // Advanced when the session's account changes, as privacy-request.tsx does (GOO-556): an
  // export started under one account must never be written or shared after the switch.
  const accountEpoch = useRef(0);
  const resetForAccountChange = useCallback(() => {
    accountEpoch.current += 1;
    setError(null);
  }, []);
  useResetOnAccountChange(uid, resetForAccountChange);

  async function handleExport() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!uid) {
        setError(accountExportFailureCopy('no_session'));
        return;
      }
      const epoch = accountEpoch.current;
      const result = await loadService().fetchAccountExport(uid);
      if (epoch !== accountEpoch.current) return;
      if (!result.ok) {
        setError(accountExportFailureCopy(result.failure));
        return;
      }
      const json = JSON.stringify(result.document, null, 2);
      // Both directories can be null on Android — bail out clearly rather than
      // writing to a "null..." path.
      const dir = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
      if (!dir) {
        setError('Export failed: could not access local storage to write the export.');
        return;
      }
      const uri = dir + 'goodparts-export.json';
      await FileSystem.writeAsStringAsync(uri, json);
      if (epoch !== accountEpoch.current) {
        // The account changed while the file was written: the previous account's journal must
        // not stay on disk where the next share or a file browser could reach it.
        await FileSystem.deleteAsync(uri, { idempotent: true });
        return;
      }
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
      setError(EXPORT_WRITE_FAILED);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsScreen title="Export your data" subtitle="Your account from our servers, as JSON">
      <SettingsCard style={styles.summaryCard}>
        {ACCOUNT_EXPORT_INCLUDES.map((row, i) => (
          <View
            key={row}
            style={[
              styles.summaryRow,
              i < ACCOUNT_EXPORT_INCLUDES.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
            ]}
          >
            <Text style={[type.body, { color: colors.textPrimary }]}>{row}</Text>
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
        onPress={() => { void handleExport(); }}
        style={[styles.exportButton, { backgroundColor: colors.primary, opacity: busy ? 0.7 : 1 }]}
      >
        {busy ? (
          <ActivityIndicator testID="export-busy" color={colors.textOnPrimary} />
        ) : (
          <Text style={[type.headline, { color: colors.textOnPrimary }]}>Export</Text>
        )}
      </TouchableOpacity>
      {error ? (
        <InlineError message={error} onRetry={() => void handleExport()} style={styles.error} />
      ) : null}

      <Text style={[type.caption, styles.caption, { color: colors.textMuted }]}>
        Your account as our servers hold it, not only what this device has loaded. Not included: our internal processing records, billing system records, search data built from your entries, notification tokens for your devices, audio recordings, and fields only our staff can see.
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
