import { ScrollView, StyleSheet } from 'react-native';
import { RoleKey } from '../../design-tokens/colors';
import { Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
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
  // GOO-437: themed role colors — the pill tint must follow the palette.
  const { roles } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.filterRail}
    >
      {(Object.keys(roles) as RoleKey[]).map((role) => (
        <FilterChip
          key={`role-${role}`}
          label={roles[role].label}
          tone={roles[role].color}
          active={activeFilter === role}
          onPress={() => onChange(activeFilter === role ? 'all' : role)}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  filterRail: {
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.md,
    gap: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
  },
});
