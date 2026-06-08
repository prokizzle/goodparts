import { useEffect, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AudioModule } from 'expo-audio';
import { Colors } from '../design-tokens/colors';
import { Typography } from '../design-tokens/typography';
import { GoodPartsIcon } from './GoodPartsIcon';

interface PermissionState {
  microphone: boolean;
}

export function usePermissions(): { allGranted: boolean; states: PermissionState } {
  const [micGranted, setMicGranted] = useState(false);

  const check = () => {
    AudioModule.getRecordingPermissionsAsync().then((perm) => {
      setMicGranted(perm.granted);
    });
  };

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, []);

  return {
    allGranted: micGranted,
    states: { microphone: micGranted },
  };
}

interface PermissionsGateProps {
  onAllGranted?: () => void;
}

export function PermissionsGate({ onAllGranted }: PermissionsGateProps) {
  const { allGranted, states } = usePermissions();
  const [requesting, setRequesting] = useState(false);

  useEffect(() => {
    if (allGranted) {
      onAllGranted?.();
    }
  }, [allGranted, onAllGranted]);

  if (allGranted) return null;

  const handleGrantMic = async () => {
    setRequesting(true);
    const { granted, canAskAgain } = await AudioModule.getRecordingPermissionsAsync();
    if (!granted && !canAskAgain) {
      // User previously denied — system dialog won't appear again.
      // Open Settings so they can toggle it manually.
      await Linking.openSettings();
      setRequesting(false);
      return;
    }
    const result = await AudioModule.requestRecordingPermissionsAsync();
    if (!result.granted) {
      setRequesting(false);
    }
    // If granted, the useEffect will catch it and auto-dismiss
  };

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <GoodPartsIcon name="mic" size={44} color={Colors.accent} />
        <Text style={styles.title}>Microphone access</Text>
        <Text style={styles.body}>
          GoodParts needs your microphone to record journal entries. Your voice
          stays on-device and is never stored in the cloud as audio.
        </Text>
        <TouchableOpacity
          style={[styles.button, requesting && styles.buttonDisabled]}
          onPress={handleGrantMic}
          disabled={requesting}
          activeOpacity={0.82}
        >
          <GoodPartsIcon
            name="micFill"
            size={18}
            color={requesting ? Colors.textMuted : Colors.white}
          />
          <Text style={[styles.buttonText, requesting && styles.buttonTextDisabled]}>
            {requesting ? 'Opening settings...' : 'Enable microphone'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
    backgroundColor: Colors.background,
  },
  card: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 28,
    borderRadius: 22,
    backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5,
    borderColor: Colors.hairline,
    width: '100%',
    maxWidth: 340,
  },
  title: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 22,
    lineHeight: 27,
    color: Colors.textPrimary,
    marginTop: 16,
    textAlign: 'center',
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 24,
  },
  button: {
    minHeight: 48,
    paddingHorizontal: 24,
    borderRadius: 14,
    backgroundColor: Colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  buttonDisabled: {
    backgroundColor: Colors.surface,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.white,
  },
  buttonTextDisabled: {
    color: Colors.textMuted,
  },
});
