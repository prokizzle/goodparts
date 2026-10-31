import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { AudioModule } from 'expo-audio';
import { Spacing } from '../../design-tokens/spacing';
import { usePermissions } from '../../hooks/usePermissions';
import { duringPermissionPrompt } from '../../services/permissionPromptState';
import { copyForPermission } from './permissionsCopy';
import { PermissionRow } from './PermissionRow';
import { PermissionsActionRow } from './PermissionsActionRow';
import { InlineError } from '../primitives/InlineError';

interface MicrophoneAccessProps {
  onGranted?: () => void;
}

/** Shown under the button when the permission request or the Settings hand-off throws. */
export const MIC_PERMISSION_ERROR = "We couldn't reach the microphone setting. Please try again.";

/** Shown when the user declines the prompt; the button stays live (and opens Settings once the OS stops asking). */
export const MIC_PERMISSION_DENIED =
  'GoodParts needs the microphone to record. Tap again to allow it, or turn it on in Settings.';

export function MicrophoneAccess({ onGranted }: MicrophoneAccessProps) {
  const { allGranted, checkFailed, canAskAgain, refresh } = usePermissions();
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const micCopy = copyForPermission('mic');

  useEffect(() => {
    if (allGranted) {
      onGranted?.();
    }
  }, [allGranted, onGranted]);

  if (allGranted !== false) return null;

  const handleGrantMic = async () => {
    setRequesting(true);
    setError(null);
    try {
      const { granted, canAskAgain } = await AudioModule.getRecordingPermissionsAsync();
      if (granted) {
        await refresh();
        return;
      }
      if (!canAskAgain) {
        await Linking.openSettings();
        return;
      }
      // A denial resolves rather than throws; keep the recovery action available.
      // Marked open so AppLockGate does not read Android's pause for the dialog as a leave (goodparts-81y).
      const response = await duringPermissionPrompt(() => AudioModule.requestRecordingPermissionsAsync());
      if (!response.granted) setError(MIC_PERMISSION_DENIED);
      await refresh();
    } catch {
      setError(MIC_PERMISSION_ERROR);
    } finally {
      setRequesting(false);
    }
  };

  const visibleError = error || (checkFailed ? MIC_PERMISSION_ERROR : null);
  return (
    <View style={styles.container}>
      <PermissionRow item={micCopy} />
      <PermissionsActionRow item={micCopy} requesting={requesting} onPress={handleGrantMic} opensSettings={!canAskAgain} />
      {visibleError ? <InlineError message={visibleError} style={styles.error} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', paddingVertical: Spacing.lg },
  error: { marginTop: Spacing.md, alignSelf: 'stretch' },
});
