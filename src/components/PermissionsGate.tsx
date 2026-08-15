import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { AudioModule } from 'expo-audio';
import { useTheme } from '../theme/ThemeContext';
import { Radius } from '../design-tokens/spacing';
import { usePermissions } from '../hooks/usePermissions';
import { copyForPermission } from './permissions/permissionsCopy';
import { PermissionRow } from './permissions/PermissionRow';
import { PermissionsActionRow } from './permissions/PermissionsActionRow';

interface PermissionsGateProps {
  onAllGranted?: () => void;
}

export function PermissionsGate({ onAllGranted }: PermissionsGateProps) {
  const { colors } = useTheme();
  const { allGranted } = usePermissions();
  const [requesting, setRequesting] = useState(false);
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
    try {
      const { granted, canAskAgain } = await AudioModule.getRecordingPermissionsAsync();
      if (!granted && !canAskAgain) {
        await Linking.openSettings();
        return;
      }
      await AudioModule.requestRecordingPermissionsAsync();
    } finally {
      setRequesting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <PermissionRow item={micCopy} />
        <PermissionsActionRow item={micCopy} requesting={requesting} onPress={handleGrantMic} />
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
      paddingHorizontal: 32,
      backgroundColor: colors.background,
    },
    card: {
      alignItems: 'center',
      paddingVertical: 36,
      paddingHorizontal: 28,
      borderRadius: Radius.xxl,
      backgroundColor: colors.surfaceCard,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      width: '100%',
      maxWidth: 340,
    },
  });
