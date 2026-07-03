import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../src/theme/ThemeContext';
import { Typography } from '../../src/design-tokens/typography';
import { roleCategoryToColor, ROLES } from '../../src/design-tokens/colors';
import { useJournalStore } from '../../src/store/journalStore';
import { GoodPartsIcon } from '../../src/components/GoodPartsIcon';
import {
  SettingsScreen,
  SettingsCard,
} from '../../src/components/settings/SettingsScreen';

type Part = {
  id: string;
  name: string;
  canonicalName?: string;
  roleCategory: string;
  summary?: string;
  frequency?: number;
  color?: string;
};

// Turn a raw roleCategory (e.g. "self_energy") into a friendly label when the
// role isn't one of the known ROLES keys.
function humanizeRole(roleCategory: string): string {
  const cleaned = roleCategory.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'Unsettled';
  return cleaned
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function roleLabel(roleCategory: string): string {
  const known = ROLES[roleCategory.toLowerCase() as keyof typeof ROLES];
  return known ? known.label : humanizeRole(roleCategory);
}

export default function PartsSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const parts = useJournalStore((s) => s.parts) as Part[];

  const subtitle = `${parts.length} ${parts.length === 1 ? 'part' : 'parts'}`;

  return (
    <SettingsScreen title="Parts" subtitle={subtitle}>
      {parts.length === 0 ? (
        <SettingsCard>
          <View style={styles.emptyState}>
            <Text
              style={[
                Typography.body,
                { color: colors.textSecondary, textAlign: 'center' },
              ]}
            >
              No parts yet — they'll appear as you journal.
            </Text>
          </View>
        </SettingsCard>
      ) : (
        <SettingsCard>
          {parts.map((part, index) => {
            const isLast = index === parts.length - 1;
            return (
              <Pressable
                key={part.id}
                onPress={() =>
                  router.push({ pathname: '/settings/part/[id]', params: { id: part.id } })
                }
                style={({ pressed }) => [
                  styles.row,
                  !isLast && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.hairline,
                  },
                  pressed && { opacity: 0.6 },
                ]}
              >
                <View
                  style={[
                    styles.dot,
                    { backgroundColor: roleCategoryToColor(part.roleCategory) },
                  ]}
                />
                <View style={styles.rowText}>
                  <Text
                    style={[Typography.body, { color: colors.textPrimary }]}
                    numberOfLines={1}
                  >
                    {part.name}
                  </Text>
                  <Text
                    style={[
                      Typography.caption,
                      { color: colors.textSecondary, marginTop: 2 },
                    ]}
                    numberOfLines={1}
                  >
                    {roleLabel(part.roleCategory)}
                  </Text>
                </View>
                <GoodPartsIcon name="chevronRight" size={22} color={colors.textMuted} style={styles.chevron} />
              </Pressable>
            );
          })}
        </SettingsCard>
      )}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  emptyState: {
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 12,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  rowText: {
    flex: 1,
  },
  chevron: {
    fontSize: 22,
    lineHeight: 22,
    marginLeft: 8,
  },
});
