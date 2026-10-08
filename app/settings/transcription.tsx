import React, { useRef, useState } from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { SettingsScreen, SettingsCard, SettingsGroupLabel } from '../../src/components/settings/SettingsScreen';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import { InlineError } from '../../src/components/primitives';
import { CloudDisclosureNotice } from '../../src/components/consent/CloudDisclosureNotice';
import { CloudDisclosureFullSheet } from '../../src/components/consent/CloudDisclosureFull';
import { useCloudDisclosureSheet } from '../../src/components/consent/useCloudDisclosureSheet';
import { useTheme } from '../../src/theme/ThemeContext';
import { ActiveOpacity } from '../../src/design-tokens/interaction';
import { Spacing } from '../../src/design-tokens/spacing';
import {
  cachedTranscriptionPreference,
  saveTranscriptionChoice,
  saveCloudChoiceWithConsent,
} from '../../src/services/transcriptionPreference';
import type { TranscriptionChoice } from '../../src/services/transcriptionPreferenceState';
import { ON_DEVICE_TRANSCRIPTION_SELECTABLE } from '../../src/services/transcription/transcriberConfig';
import {
  visibleTranscriptionOptions,
  transcriptionSettingsNote,
  effectiveDisplayedChoice,
} from '../../src/services/transcriptionSettingsOptions';
import { prefetchWhisperModel } from '../../src/services/recording';
import { useJournalStore } from '../../src/store/journalStore';

const OPTIONS = visibleTranscriptionOptions(ON_DEVICE_TRANSCRIPTION_SELECTABLE);
const NOTE = transcriptionSettingsNote(ON_DEVICE_TRANSCRIPTION_SELECTABLE);

type InlineFailure = { message: string; retry?: () => void };

export default function TranscriptionSettingsScreen() {
  const { colors, type } = useTheme();
  // null (unchosen) resolves to the cloud default, so mirror that here — and while on-device is
  // unselectable (v1), the only visible option is cloud regardless of any stored choice.
  const [choice, setChoice] = useState<TranscriptionChoice>(
    effectiveDisplayedChoice(cachedTranscriptionPreference().choice, ON_DEVICE_TRANSCRIPTION_SELECTABLE),
  );
  const [failure, setFailure] = useState<InlineFailure | null>(null);
  const disclosure = useCloudDisclosureSheet();
  // The last choice that actually persisted — what a failed save rolls back to.
  const saved = useRef(choice);
  // Only the newest selection may roll back or report.
  const latest = useRef(0);

  const startDownload = async (seq: number) => {
    try {
      await prefetchWhisperModel();
    } catch {
      // The choice is saved; only the download failed, so keep the choice and offer a retry.
      if (seq === latest.current) {
        setFailure({
          message: 'The on-device model didn’t download. Check your connection.',
          retry: () => {
            setFailure(null);
            void startDownload(seq);
          },
        });
      }
    }
  };

  const select = async (next: TranscriptionChoice) => {
    const seq = ++latest.current;
    setChoice(next);
    setFailure(null);
    try {
      // The savers never reject — they resolve false on a failed write — so a false
      // result is turned into the rollback path here.
      // Switching to Cloud captures consent here (the second consent surface) so the
      // next off-device upload proceeds without a separate prompt. Choice and consent go
      // in one write: a failure then leaves neither in storage, and the service restores
      // its cache to what storage holds, so this rollback matches the runtime.
      const ok =
        next === 'cloud'
          ? await saveCloudChoiceWithConsent(useJournalStore.getState().uid, Date.now(), 'app_settings')
          : await saveTranscriptionChoice(next);
      if (!ok) throw new Error('transcription choice not saved');
      saved.current = next;
    } catch {
      if (seq !== latest.current) return;
      setChoice(saved.current);
      setFailure({ message: 'Couldn’t save your transcription choice. Please try again.' });
      return;
    }
    // Switching to Private starts the on-device model download so it's ready to record.
    if (next === 'onDevice') await startDownload(seq);
  };

  return (
    <SettingsScreen title="Transcription" subtitle="Where your words are transcribed">
      <SettingsGroupLabel>Engine</SettingsGroupLabel>
      <SettingsCard>
        {OPTIONS.map((option, index) => {
          const selected = option.value === choice;
          return (
            <TouchableOpacity
              key={option.value}
              activeOpacity={ActiveOpacity}
              onPress={() => void select(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              style={[
                styles.row,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
              ]}
            >
              <View style={styles.rowText}>
                <Text style={[type.body, { color: colors.textPrimary }]}>{option.label}</Text>
                <Text style={[type.footnote, styles.desc, { color: colors.textSecondary }]}>
                  {option.desc}
                </Text>
              </View>
              {selected ? (
                <GoodPartsIcon name="check" size={16} color={colors.primary} style={styles.check} />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </SettingsCard>
      {failure ? (
        <InlineError message={failure.message} onRetry={failure.retry} style={styles.error} />
      ) : null}

      {/* Tapping Cloud is itself the grant, and the ledger hashes this disclosure, so it shows
          whichever engine is chosen: it must be on screen before the tap, not after. */}
      <CloudDisclosureNotice
        onOpenFull={disclosure.openFull}
        focusLinkSignal={disclosure.focusLinkSignal}
        style={styles.notice}
      />
      <CloudDisclosureFullSheet visible={disclosure.fullOpen} onClose={disclosure.closeFull} />
      {NOTE ? <Text style={[type.caption, { color: colors.textMuted }, styles.note]}>{NOTE}</Text> : null}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.lg,
  },
  rowText: { flex: 1 },
  desc: { marginTop: Spacing.xs },
  check: { fontSize: 16, marginLeft: Spacing.md },
  error: { marginBottom: Spacing.sm, paddingHorizontal: Spacing.xs },
  notice: { paddingHorizontal: Spacing.xs, marginTop: Spacing.lg },
  note: { paddingHorizontal: Spacing.xs, marginTop: Spacing.xs },
});
