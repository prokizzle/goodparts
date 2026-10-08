import { createContext, useContext, useEffect, useReducer, useState } from 'react';
import { AppState } from 'react-native';
import { useJournalStore } from '../store/journalStore';
import { selectDisplayEntries, selectGeneratedPrompts } from '../store/journalStoreSelectors';
import { onboardingSeedFor } from '../store/onboardingSeedGate';
import { getOnboardingProfile, subscribeOnboardingProfile, type OnboardingProfile } from '../services/onboardingProfile';
import { filterRecordAnswerablePrompts, withoutPendingTakePrompts, type PromptOption } from '../components/journal/promptGenerator';
import { promptOptionKey, selectHomePromptOptions, subjectsAnsweredToday } from '../components/journal/homePromptOptions';
import { firstSessionPrompt } from '../components/journal/firstSessionPrompt';
import { localDayNumber, msUntilNextLocalDay } from '../utils/localDay';

// Pure, so the daily-pick modules can read the day without importing React. Re-exported for the
// callers that have always imported them from here.
export { localDayNumber, msUntilNextLocalDay };

export interface HomePromptOptions {
  /** One per home card, in the card order (see useHomePromptOptionsSource). */
  options: PromptOption[];
  /** True after the account's onboarding seed read has settled. */
  ready: boolean;
}

/** The one app-wide instance, provided by HomePromptOptionsProvider. */
export const HomePromptOptionsContext = createContext<HomePromptOptions | null>(null);

/**
 * The home tab's prompt options, from the one instance the whole app shares. Home and the prompt
 * detail screen both read it, so a key resolves to the same option on both screens at the same
 * moment: before the onboarding-seed read settles, while the first load is in flight, and across
 * local midnight. Must be inside HomePromptOptionsProvider, which app/_layout.tsx mounts once
 * around the whole stack.
 */
export function useHomePromptOptions(): HomePromptOptions {
  const ctx = useContext(HomePromptOptionsContext);
  if (!ctx) throw new Error('useHomePromptOptions must be used within a HomePromptOptionsProvider');
  return ctx;
}

/**
 * The local day for the daily pick. It turns at local midnight while the app is in the
 * foreground, and on every return to the foreground, because a suspended app runs no timer.
 * Read here, once for the app, and never per render: a screen that read the clock itself could
 * be a day ahead of the card it was opened from.
 */
function useLocalDay(): number {
  const [localDay, setLocalDay] = useState(() => localDayNumber(Date.now()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (nowMs: number) => {
      clearTimeout(timer);
      timer = setTimeout(turn, msUntilNextLocalDay(nowMs));
    };
    function turn() {
      const nowMs = Date.now();
      setLocalDay(localDayNumber(nowMs));
      schedule(nowMs);
    }
    schedule(Date.now());
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') turn();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return localDay;
}

/**
 * Builds the home tab's prompt options, one per card: the first-session lead (when there is
 * one), the record-answerable server prompts in priority order, and the daily reflective
 * fallback. Call it once, in HomePromptOptionsProvider; every screen reads the result through
 * useHomePromptOptions.
 */
export function useHomePromptOptionsSource(): HomePromptOptions {
  // Onboarding answers (archetype + focus) captured before any entry exists. They seed the
  // daily fallback prompt so a brand-new user gets something personalized; generatePrompts
  // ignores the seed as soon as a real part/mention lands, and server prompts still lead the
  // options below, so the seed self-retires. Until the read resolves, the daily pick comes from
  // the general pool, and every screen sees that same pick.
  const [onboardingSeed, setOnboardingSeed] = useState<OnboardingProfile | null>(null);
  const [onboardingSeedReady, setOnboardingSeedReady] = useState(false);
  // Re-read on an account change as well as on mount. The profile is one device-wide record,
  // and `onboardingSeedFor` below withholds it from any account other than the one that gave
  // the answers, so a stale read taken for the previous account must not linger (GOO-556).
  const seedUid = useJournalStore((s) => s.uid);
  // And on every profile write. This instance mounts with the app, before onboarding saves the
  // answers, so without it a brand-new user's whole first session would get the general pool.
  const [profileWrites, countProfileWrite] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribeOnboardingProfile(countProfileWrite), []);
  // A newer read supersedes an older one, whatever started it: `active` drops the older result.
  useEffect(() => {
    let active = true;
    setOnboardingSeedReady(false);
    void getOnboardingProfile().then(
      (profile) => {
        if (active) {
          setOnboardingSeed(profile);
          setOnboardingSeedReady(true);
        }
      },
      // A failed read carries no seed. The options are complete without one.
      () => {
        if (active) {
          setOnboardingSeed(null);
          setOnboardingSeedReady(true);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [seedUid, profileWrites]);

  // A prompt drawn from the user's own parts + people (or the onboarding seed when none
  // exist yet), rotating once per local day.
  const generated = useJournalStore((s) => selectGeneratedPrompts(s, onboardingSeedFor(onboardingSeed, s.uid)));
  const localDay = useLocalDay();

  const entries = useJournalStore(selectDisplayEntries);
  const storedEntries = useJournalStore((s) => s.entries);
  const pipelineStatuses = useJournalStore((s) => s.pipelineStatuses);
  const storedPrompts = useJournalStore((s) => s.serverPrompts);
  const pendingTakes = useJournalStore((s) => s.pendingTranscriptions);
  // Derived here, where every offer is read, rather than at each serverPrompts write: it covers
  // every writer, and a discarded take's prompt comes back at once (GOO-730).
  const serverPrompts = withoutPendingTakePrompts(storedPrompts, pendingTakes);
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
  const livedTakes = useJournalStore((s) => s.livedTakes);
  const hasMoreEntries = useJournalStore((s) => s.hasMoreEntries);
  // The first-session hook (GOO-379): with exactly one entry, enriched, lead with a prompt
  // naming a part or person found in it. Null in every other case. It reads only the
  // record-answerable prompts: disambiguate (merge) and rename (GOO-296) prompts are acted on
  // from the Parts screen, never by recording.
  const firstSession = firstSessionPrompt({
    entries,
    liveStatuses: pipelineStatuses,
    parts,
    mentions,
    prompts: filterRecordAnswerablePrompts(serverPrompts),
    livedTakes,
    hasMoreEntries,
  });
  // The daily fallback keeps its subject, so a take answering "What is the Critic trying to
  // protect you from?" is stored against the Critic (GOO-716). Each option's key is stable across
  // renders and names no text: a server prompt's id, the part, person or entry a local prompt is
  // about (the day's pick, or a first-session lead about the entry), or `daily` for a subjectless
  // pick (see promptOptionKey).
  // The parts and people answered today, or by a take still pending, which the day's pick does not
  // name again until tomorrow (GOO-910). Derived here for the same reason as serverPrompts: a take
  // that starts on the day's card retires it at once, and a discarded one brings it back.
  const answeredToday = subjectsAnsweredToday({ entries: storedEntries, pendingTakes, localDay });
  const options = selectHomePromptOptions({ serverPrompts, generated, localDay, firstSession, answeredToday });
  useEffect(() => {
    try {
      const { getAppLock } = require('../services/appLockPreferences') as typeof import('../services/appLockPreferences');
      void getAppLock()
        // A failed lock read must not publish personalized text into a widget snapshot.
        .catch(() => ({ enabled: true }))
        .then((lock) => {
          const { initializeCuriosityWidget } = require('../services/curiosityWidget') as typeof import('../services/curiosityWidget');
          return initializeCuriosityWidget(lock);
        })
        .catch(() => {});
    } catch {
      // A build without the widget extension remains usable.
    }
  }, []);
  useEffect(() => {
    const daily = options[options.length - 1];
    try {
      const { updateCuriosityWidgetPrompt } = require('../services/curiosityWidget') as typeof import('../services/curiosityWidget');
      updateCuriosityWidgetPrompt(onboardingSeedReady && daily ? { key: promptOptionKey(daily), text: daily.text } : null);
    } catch {
      // A build without the widget extension remains usable.
    }
  }, [onboardingSeedReady, options]);
  return { options, ready: onboardingSeedReady };
}
