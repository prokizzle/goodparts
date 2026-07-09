import { ScrollView, StyleSheet } from 'react-native';
import { ROLES, RoleKey } from '../../design-tokens/colors';
import { FilterChip } from './FilterChip';
import { JournalFilter } from './types';

interface JournalFilterRailProps {
  activeFilter: JournalFilter;
  onChange: (filter: JournalFilter) => void;
}

// The journal feed filters by IFS part role only (GOO-310). Pipeline-status
// filters (processing / complete / failed) moved to the Activity view, where
// tracking a job's progress is what the filter is actually for.
export function JournalFilterRail({ activeFilter, onChange }: JournalFilterRailProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.filterRail}
    >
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
});
