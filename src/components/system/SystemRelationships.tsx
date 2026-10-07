import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { accountDataKey } from '../../hooks/useResetOnAccountChange';
import { useJournalStore } from '../../store/journalStore';
import { USE_SUPABASE } from '../../supabase/config';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { SectionHead, SurfaceCard } from '../primitives';
import { SYSTEM_COPY, systemRows, systemScopeKey, systemSectionView } from './systemRows';
import { useSystemEdges } from './useSystemEdges';

/** A key change synchronously drops previous-account rows and pending rollback callbacks. */
export function SystemRelationships({ partId }: { partId?: string }) {
  const accountKey = useJournalStore(s => accountDataKey(s.uid, s.accountDataGeneration));
  const key = systemScopeKey(USE_SUPABASE, accountKey, partId);
  if (!key) return <SystemPlaceholder partId={partId} />;
  return <RelationshipList key={key} partId={partId} />;
}

function SystemPlaceholder({ partId }: { partId?: string }) {
  if (systemSectionView(0, false, partId).hidden) return null;
  return <EmptySystem />;
}

function EmptySystem() {
  const { type } = useTheme();
  return (
    <View style={styles.empty}>
      <Text style={type.title3}>{SYSTEM_COPY.emptyTitle}</Text>
      <Text style={type.body}>{SYSTEM_COPY.emptyBody}</Text>
    </View>
  );
}

function RelationshipList({ partId }: { partId?: string }) {
  const { type, colors } = useTheme();
  const router = useRouter();
  const { view, onFocus, dismissed, dismiss, failed } = useSystemEdges(partId);
  useFocusEffect(onFocus);
  const rows = systemRows(view, dismissed, partId);
  const section = systemSectionView(rows.length, failed, partId);
  if (section.hidden) return null;
  if (section.empty) return <EmptySystem />;
  return (
    <View>
      <SectionHead title={section.heading} style={styles.heading} />
      {section.error ? <Text accessibilityRole="alert" style={[type.callout, { color: colors.textSecondary }]}>{section.error}</Text> : null}
      <View style={styles.list}>
        {rows.map(row => (
          <SurfaceCard key={row.id} elevated={false} style={styles.card}>
            <Text style={type.body}>{row.sentence}</Text>
            <Text style={[type.caption, styles.count]}>{row.count}</Text>
            {row.entries.map(entry => (
              <TouchableOpacity key={entry.id} activeOpacity={ActiveOpacity} style={styles.action}
                accessibilityRole="button" accessibilityLabel={entry.label} onPress={() => router.push(entry.route)}>
                <Text style={[type.callout, { color: colors.accentText }]}>{entry.label}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity activeOpacity={ActiveOpacity} style={styles.action}
              accessibilityRole="button" accessibilityLabel={`${SYSTEM_COPY.dismiss}. ${row.sentence}`}
              onPress={() => { void dismiss(row.id); }}>
              <Text style={[type.callout, { color: colors.textSecondary }]}>{SYSTEM_COPY.dismiss}</Text>
            </TouchableOpacity>
          </SurfaceCard>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 0, paddingTop: Spacing.xxl, paddingBottom: Spacing.sm },
  list: { gap: Spacing.sm },
  card: { padding: Spacing.cardPadding },
  count: { marginTop: Spacing.sm },
  action: { minHeight: HitTarget, justifyContent: 'center', paddingVertical: Spacing.sm },
  empty: { gap: Spacing.sm, marginTop: Spacing.xxl },
});
