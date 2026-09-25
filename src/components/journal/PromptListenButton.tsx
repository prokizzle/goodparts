import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { usePathname } from 'expo-router';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { useJournalStore } from '../../store/journalStore';
import { isRecordingActive } from '../../services/recording';
import { playInsightSpeech, spokenInsightId, stopInsightSpeech, subscribeInsightSpeech, warmSpeechEngine } from '../../services/insightSpeech';

const LISTEN_HEIGHT = 44;

function readError() {
  Alert.alert('Couldn’t read this question aloud', 'Check your device’s speech settings and try again.');
}

function stopError() {
  Alert.alert('Couldn’t stop reading this question', 'Check your device’s speech settings and try again.');
}

interface Props {
  /** Namespaced for the shared speech controller, e.g. `prompt:<card key>`. */
  speechId: string;
  text: string;
  /** Record's own disabled state: no mic grant, or a take already in flight. */
  disabled: boolean;
  /** Opens the recorder exactly as the screen's Record does. */
  onFinished: () => void;
}

/**
 * Reads a prompt's question aloud on an explicit tap, then opens its recorder when the reading
 * ends (GOO-739, opt-in). Never plays on its own: decision 028 extends 023's "no autoplay or
 * background playback" to prompts. Record stays available the whole time and skips the reading,
 * since starting a take stops speech before the mic opens.
 */
export function PromptListenButton({ speechId, text, disabled, onFinished }: Props) {
  const { colors, type } = useTheme();
  const uid = useJournalStore((state) => state.uid);
  const pathname = usePathname();
  const activeId = useSyncExternalStore(subscribeInsightSpeech, spokenInsightId, spokenInsightId);
  const reading = activeId === speechId;
  // The reading can end several renders after the tap; Record's latest closure is what it opens.
  // The screen shows Listen only with the setting on, so starting the engine now is expected
  // work, and it spares the first tap the wait (GOO-739).
  useEffect(() => { warmSpeechEngine(); }, []);
  const finished = useRef(onFinished);
  useEffect(() => { finished.current = onFinished; }, [onFinished]);
  // Leaving the screen (a push to a part keeps it mounted), switching account, or a new
  // question ends the reading before it can open a recorder here.
  useEffect(() => () => { void stopInsightSpeech(speechId).catch(() => {}); }, [speechId, text, uid, pathname]);

  const inert = !reading && (disabled || !text.trim());
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={reading ? 'Stop reading the question' : 'Listen to the question, then record'}
      accessibilityHint={reading ? undefined : 'Recording starts when the question ends.'}
      accessibilityState={{ disabled: inert }}
      disabled={inert}
      activeOpacity={ActiveOpacity}
      onPress={() => {
        void (reading
          ? stopInsightSpeech(speechId).catch(stopError)
          : playInsightSpeech(speechId, text, () => !isRecordingActive(), readError, () => finished.current())
              .catch(readError));
      }}
      style={[styles.button, { borderColor: inert ? colors.hairline : colors.accentText }]}
    >
      <GoodPartsIcon name={reading ? 'stop' : 'speaker'} size={16} color={inert ? colors.textMuted : colors.accentText} />
      <Text style={[type.subheadline, { color: inert ? colors.textMuted : colors.accentText }]}>{reading ? 'Stop' : 'Listen, then record'}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    height: LISTEN_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Spacing.sm,
  },
});
