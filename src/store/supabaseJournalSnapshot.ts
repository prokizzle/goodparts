import * as Sentry from '@sentry/react-native';
import * as sb from '../supabase/journal';
import { toError } from '../utils/errors';

type Profile = Awaited<ReturnType<typeof sb.loadProfile>>;
type ServerPrompts = Awaited<ReturnType<typeof sb.loadPrompts>>;
/**
 * How many of the newest lived takes the snapshot reads beside the feed. The streak and the
 * last-entry label read lived days from these (an import can fill the feed page), so it covers
 * well over the feed's first page.
 */
export const LIVED_TAKES_LIMIT = 60;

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
  const [entries, parts, mentions, insights, profile, prompts, livedTakes] = await Promise.all([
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
    // Optional: null leaves the feed page as the only account of lived takes, as before imports.
    sb.loadLivedTakes(LIVED_TAKES_LIMIT).catch((error) => {
      Sentry.captureException(toError(error), {
        tags: { module: 'journal', flow: 'initialize', operation: 'loadLivedTakes' },
      });
      return null;
    }),
  ]);

  return { entries, parts, mentions, insights, profile, prompts, livedTakes };
}
