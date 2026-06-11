import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { AudioModule } from 'expo-audio';
import { Colors } from '../design-tokens/colors';
import { usePermissions } from '../hooks/usePermissions';
import { copyForPermission } from './permissions/permissionsCopy';
import { PermissionRow } from './permissions/PermissionRow';
import { PermissionsActionRow } from './permissions/PermissionsActionRow';

interface PermissionsGateProps {
  onAllGranted?: () => void;
}

export function PermissionsGate({ onAllGranted }: PermissionsGateProps) {
  const { allGranted } = usePermissions();
  const [requesting, setRequesting] = useState(false);
  const micCopy = copyForPermission('mic');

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
});
