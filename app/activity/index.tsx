import { useMemo } from 'react';
import { ScrollView, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors } from '../../src/design-tokens/colors';
import { Typography } from '../../src/design-tokens/typography';
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
import { PipelineBanner } from '../../src/components/PipelineBanner';
import { ProcessingEntryCard } from '../../src/components/ProcessingEntryCard';

const TODAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

export default function ActivityHome() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const jobs = usePipelineJobs();
  const inFlight = useMemo(
    () => jobs.filter((j) => j.state === 'running' || j.state === 'queued' || j.state === 'paused'),
    [jobs]
  );
  const activeCount = useMemo(() => jobs.filter((j) => j.state === 'running').length, [jobs]);
  // Computed per render so the label rolls over at midnight without remount.
  const todayLabel = TODAY_FORMATTER.format(new Date()).replace(',', ' ·');

  return (
    <ScrollView
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: 50 }}
      style={{ backgroundColor: Colors.background }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.topBar}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>g</Text>
        </View>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          onPress={() => router.push('/activity/queue')}
          style={styles.activityPill}
          activeOpacity={0.7}
        >
          <View style={[styles.activityDot, { backgroundColor: activeCount > 0 ? Colors.accent : Colors.textMuted }]} />
          <Text style={styles.activityLabel}>Activity</Text>
          {activeCount > 0 && (
            <View style={styles.activityBadge}>
              <Text style={styles.activityBadgeText}>{activeCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      <View style={styles.greeting}>
        <Text style={Typography.sectionEyebrow}>{todayLabel}</Text>
        <Text style={[Typography.display, { fontSize: 32, marginTop: 4 }]}>Hello, friend.</Text>
      </View>

      <PipelineBanner jobs={jobs} />

      {inFlight.length > 0 && (
        <>
          <View style={styles.sectionHeader}>
            <Text style={Typography.sectionEyebrow}>What's tending now</Text>
          </View>
          <View style={styles.cardList}>
            {inFlight.map((job) => (
              <ProcessingEntryCard key={job.id} job={job} />
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 8 },
  logo: { width: 28, height: 28, borderRadius: 8, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  logoText: { fontFamily: Typography.title2.fontFamily, fontSize: 16, color: Colors.textOnPrimary },
  activityPill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7, paddingHorizontal: 12,
    borderRadius: 999, backgroundColor: Colors.surfaceCard,
    shadowColor: '#2e3b2a', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 2,
  },
  activityDot: { width: 8, height: 8, borderRadius: 4 },
  activityLabel: { fontSize: 12.5, fontWeight: '600', color: Colors.textPrimary },
  activityBadge: {
    minWidth: 17, height: 17, borderRadius: 999, paddingHorizontal: 5,
    backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center',
  },
  activityBadgeText: { fontSize: 10, fontWeight: '700', color: Colors.white },
  greeting: { paddingHorizontal: 24, paddingBottom: 4 },
  sectionHeader: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 10 },
  cardList: { paddingHorizontal: 18, gap: 10 },
});
