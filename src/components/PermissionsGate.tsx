import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { AudioModule } from 'expo-audio';
import { useTheme } from '../theme/ThemeContext';
import { Radius, Spacing } from '../design-tokens/spacing';
import { usePermissions } from '../hooks/usePermissions';
import { copyForPermission } from './permissions/permissionsCopy';
import { PermissionRow } from './permissions/PermissionRow';
import { PermissionsActionRow } from './permissions/PermissionsActionRow';
import { InlineError } from './primitives/InlineError';

interface PermissionsGateProps {
  onAllGranted?: () => void;
}

/** Shown under the button when the permission request or the Settings hand-off throws. */
export const MIC_PERMISSION_ERROR = "We couldn't reach the microphone setting. Please try again.";

/** Shown when the user declines the prompt; the button stays live (and opens Settings once the OS stops asking). */
export const MIC_PERMISSION_DENIED =
  'GoodParts needs the microphone to record. Tap again to allow it, or turn it on in Settings.';

export function PermissionsGate({ onAllGranted }: PermissionsGateProps) {
  const { colors } = useTheme();
  const { allGranted } = usePermissions();
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const micCopy = copyForPermission('mic');
  const styles = makeStyles(colors);

  useEffect(() => {
    if (allGranted) {
      onAllGranted?.();
    }
  }, [allGranted, onAllGranted]);

  if (allGranted) return null;

  const handleGrantMic = async () => {
    setRequesting(true);
    setError(null);
    try {
      const { granted, canAskAgain } = await AudioModule.getRecordingPermissionsAsync();
      if (!granted && !canAskAgain) {
        await Linking.openSettings();
        return;
      }
      // A denial resolves rather than throws; without this the gate stays blocked silently.
      const response = await AudioModule.requestRecordingPermissionsAsync();
      if (!response.granted) setError(MIC_PERMISSION_DENIED);
    } catch {
      setError(MIC_PERMISSION_ERROR);
    } finally {
      setRequesting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <PermissionRow item={micCopy} />
        <PermissionsActionRow item={micCopy} requesting={requesting} onPress={handleGrantMic} />
        {error ? <InlineError message={error} style={styles.error} /> : null}
      </View>
    </View>
  );
}

// Re-export the hook so existing importers (e.g. app/(tabs)/journal.tsx)
// that import `usePermissions` from this path continue to work without
// a breaking change.
export { usePermissions } from '../hooks/usePermissions';

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    container: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Spacing.xxxl,
      backgroundColor: colors.background,
    },
    card: {
      alignItems: 'center',
      paddingVertical: Spacing.xxxl,
      paddingHorizontal: Spacing.xxl,
      borderRadius: Radius.xxl,
      backgroundColor: colors.surfaceCard,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      width: '100%',
      maxWidth: 340,
    },
    error: { marginTop: Spacing.md, alignSelf: 'stretch' },
  });
