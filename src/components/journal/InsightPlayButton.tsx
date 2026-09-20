import { useEffect, useSyncExternalStore } from 'react';
import { Alert, Pressable, Text } from 'react-native';
import { usePathname } from 'expo-router';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { useJournalStore } from '../../store/journalStore';
import { isRecordingActive } from '../../services/recording';
import { playInsightSpeech, spokenInsightId, stopInsightSpeech, subscribeInsightSpeech } from '../../services/insightSpeech';
import { useRecording } from '../recording/RecordingProvider';
import { insightSpeechText } from './insightSpeechText';

function playbackError() {
  Alert.alert('Couldn’t play this insight', 'Check your device’s speech settings and try again.');
}

// A failed stop used to raise the "couldn't play" alert, which reads as nonsense when what
// actually happened is that playback would not stop.
function stopError() {
  Alert.alert('Couldn’t stop this insight', 'Check your device’s speech settings and try again.');
}

export function InsightPlayButton({ insight }: { insight: { id: string; body: string; detailBody?: string } }) {
  const { colors, type } = useTheme();
  const { takeInFlight } = useRecording();
  const uid = useJournalStore((state) => state.uid);
  const pathname = usePathname();
  const activeId = useSyncExternalStore(subscribeInsightSpeech, spokenInsightId, spokenInsightId);
  const playing = activeId === insight.id;
  const text = insightSpeechText(insight);
  useEffect(() => () => { void stopInsightSpeech(insight.id).catch(() => {}); }, [insight.id, uid, pathname, text]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Stop reading insight' : 'Play insight aloud'}
      accessibilityState={{ disabled: takeInFlight || !text }}
      disabled={takeInFlight || !text}
      onPress={() => {
        void (playing
          ? stopInsightSpeech(insight.id).catch(stopError)
          : playInsightSpeech(insight.id, text, () => !isRecordingActive(), playbackError)
              .catch(playbackError));
      }}
      style={({ pressed }) => ({ minHeight: HitTarget, paddingHorizontal: Spacing.sm,
        justifyContent: 'center', alignSelf: 'flex-start', opacity: takeInFlight ? 0.5 : 1,
        backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}
    >
      <Text style={[type.subheadline, { color: colors.accentText }]}>{playing ? 'Stop' : 'Play'}</Text>
    </Pressable>
  );
}
