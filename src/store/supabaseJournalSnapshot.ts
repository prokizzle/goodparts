import * as Sentry from '@sentry/react-native';
import * as sb from '../supabase/journal';
import { toError } from '../utils/errors';

type Profile = Awaited<ReturnType<typeof sb.loadProfile>>;
type ServerPrompts = Awaited<ReturnType<typeof sb.loadPrompts>>;
type ProfileFallback = Omit<Profile, 'trialEntriesUsed'> & { trialEntriesUsed: number | null };

/**
 * Fan out the Supabase reads used by a full journal refresh.
 *
 * Insights, profile status, and prompts are optional to the feed. Keep their distinct fallbacks
 * here so one endpoint's failure cannot blank the required entries, parts, and mentions.
 */
export async function loadSupabaseJournalSnapshot(
  reloadLimit: number,
  fallbackProfile: () => ProfileFallback,
  fallbackPrompts: () => ServerPrompts,
) {
  const [entries, parts, mentions, insights, profile, prompts] = await Promise.all([
    // Probe one row beyond the current feed window so hasMore is exact.
    sb.loadEntries(reloadLimit + 1),
    sb.loadParts(20),
    sb.loadMentions(20),
    sb.loadInsights(20).catch((error) => {
      Sentry.captureException(toError(error), {
        tags: { module: 'journal', flow: 'initialize', operation: 'loadInsights' },
      });
      return [];
    }),
    sb.loadProfile().catch((error) => {
      Sentry.captureException(toError(error), {
        tags: { module: 'journal', flow: 'initialize', operation: 'loadProfile' },
      });
      return fallbackProfile();
    }),
    sb.loadPrompts(sb.OPEN_PROMPTS_LIMIT).catch(() => fallbackPrompts()),
  ]);

  return { entries, parts, mentions, insights, profile, prompts };
}
