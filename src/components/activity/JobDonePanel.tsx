import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../../design-tokens/colors';

interface JobDonePanelProps {
  onView: () => void;
}

export function JobDonePanel({ onView }: JobDonePanelProps) {
  return (
    <View style={styles.doneCard}>
      <Text style={styles.doneText}>
        Everything settled. Your entry is ready, with what came up gathered alongside it.
      </Text>
      <TouchableOpacity onPress={onView} style={styles.viewEntryBtn} activeOpacity={0.85}>
        <Text style={styles.viewEntryText}>View the entry</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  doneCard: {
    marginTop: 12,
    borderRadius: 16,
    padding: 16,
    backgroundColor: 'rgba(92,138,84,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(92,138,84,0.20)',
  },
  doneText: { fontSize: 13.5, lineHeight: 20, color: Colors.textPrimary },
  viewEntryBtn: {
    marginTop: 13,
    height: 44,
    borderRadius: 12,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
  },
  viewEntryText: { color: '#fff', fontWeight: '600', fontSize: 14.5 },
});
