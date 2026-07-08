import { ScrollView, StyleSheet, View } from 'react-native';
import { STATUS_FILTERS, StatusFilter, ROLES, RoleKey } from '../../design-tokens/colors';
import { useTheme } from '../../theme/ThemeContext';
import { FilterChip } from './FilterChip';
import { JournalFilter } from './types';

interface JournalFilterRailProps {
  activeFilter: JournalFilter;
  onChange: (filter: JournalFilter) => void;
}

const makeStatusTones = (
  colors: ReturnType<typeof useTheme>['colors'],
): Record<StatusFilter, string> => ({
  all: colors.primary,
  processing: colors.accent,
  complete: colors.success,
  failed: colors.error,
});

export function JournalFilterRail({ activeFilter, onChange }: JournalFilterRailProps) {
  const { colors } = useTheme();
  const statusTones = makeStatusTones(colors);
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
          onPress={() => onChange(activeFilter === key ? 'all' : key)}
        />
      ))}
      <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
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
    marginHorizontal: 4,
  },
});
