import { ScrollView, StyleSheet, View } from 'react-native';
import { Colors, STATUS_FILTERS, StatusFilter, ROLES, RoleKey } from '../../design-tokens/colors';
import { FilterChip } from './FilterChip';
import { JournalFilter } from './types';

interface JournalFilterRailProps {
  activeFilter: JournalFilter;
  onChange: (filter: JournalFilter) => void;
}

const statusTones: Record<StatusFilter, string> = {
  all: Colors.primary,
  processing: Colors.accent,
  complete: Colors.success,
  failed: Colors.error,
};

export function JournalFilterRail({ activeFilter, onChange }: JournalFilterRailProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.filterRail}
    >
      {(Object.keys(STATUS_FILTERS) as StatusFilter[]).map((key) => (
        <FilterChip
          key={`status-${key}`}
          label={STATUS_FILTERS[key].label}
          tone={statusTones[key]}
          active={activeFilter === key}
          onPress={() => onChange(key)}
        />
      ))}
      <View style={styles.divider} />
      {(Object.keys(ROLES) as RoleKey[]).map((role) => (
        <FilterChip
          key={`role-${role}`}
          label={ROLES[role].label}
          tone={ROLES[role].color}
          active={activeFilter === role}
          onPress={() => onChange(activeFilter === role ? 'all' : role)}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  filterRail: {
    paddingHorizontal: 20,
    paddingBottom: 13,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  divider: {
    width: 1,
    height: 20,
    backgroundColor: Colors.hairline,
    marginHorizontal: 4,
  },
});
