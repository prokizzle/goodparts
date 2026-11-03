import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useJournalStore } from '../store/journalStore';
import { selectDisplayEntries, selectGeneratedPrompts } from '../store/journalStoreSelectors';
import { onboardingSeedFor } from '../store/onboardingSeedGate';
import { clearFirstQuestionChoice, getOnboardingProfile, subscribeOnboardingProfile, type OnboardingProfile } from '../services/onboardingProfile';
import { filterRecordAnswerablePrompts, withoutPendingTakePrompts, type PromptOption } from '../components/journal/promptGenerator';
import { firstQuestionChoice, promptOptionKey, promptOptionsSignature, selectHomePrompts, subjectsAnsweredToday } from '../components/journal/homePromptOptions';
import { EMPTY_SEED_HISTORY, type SeedHistory } from '../components/journal/seedRotation';
import { getSeedHistory, saveSeedHistory } from '../services/seedQuestionHistory';
import { knownLivedTakes } from '../data/entryProvenance';
import { firstSessionPrompt } from '../components/journal/firstSessionPrompt';
import { localDayNumber, msUntilNextLocalDay } from '../utils/localDay';
import { openQuestionFor, setOpenQuestion } from '../services/openQuestion';

// Pure, so the daily-pick modules can read the day without importing React. Re-exported for the
// callers that have always imported them from here.
export { localDayNumber, msUntilNextLocalDay };

export interface HomePromptOptions {
  /** One per home card, in the card order (see useHomePromptOptionsSource). */
  options: PromptOption[];
  /** True after the account's onboarding seed read and the seed history read have settled. */
  ready: boolean;
  /** The local day the options were picked for, so home's Ago card turns with them (GOO-766). */
  localDay: number;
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
  // A newer read or write supersedes an older read, whatever started it: a read applies its result
  // only while its generation is still the latest.
  const generation = useRef(0);
  // And every profile write, applied from the write itself rather than a re-read. This instance
  // mounts with the app, before onboarding saves the answers, so without it a brand-new user's
  // whole first session would get the general pool. Not a re-read: "Start with this question"
  // opens /prompt/daily as soon as completion is stored, a read queued behind that write would land
  // after the screen froze its option, and the chosen question has to be there first (GOO-1109).
  useEffect(
    () =>
      subscribeOnboardingProfile((saved) => {
        generation.current += 1;
        setOnboardingSeed(saved);
        setOnboardingSeedReady(true);
      }),
    [],
  );
  useEffect(() => {
    const read = ++generation.current;
    setOnboardingSeedReady(false);
    const settle = (profile: OnboardingProfile | null) => {
      if (generation.current !== read) return;
      setOnboardingSeed(profile);
      setOnboardingSeedReady(true);
    };
    // A failed read carries no seed. The options are complete without one.
    void getOnboardingProfile().then(settle, () => settle(null));
  }, [seedUid]);

  // The seed questions Home has shown on this device (GOO-1115), null until read. Nothing is
  // recorded before the read lands, or a pick from an empty history would overwrite the real one;
  // and nothing at all when the read failed, for the same reason (`saves` false). The day's pick is
  // still held in memory then.
  const [seedHistoryState, setSeedHistoryState] = useState<{ history: SeedHistory; saves: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    void getSeedHistory().then((history) => {
      if (active) setSeedHistoryState(history ? { history, saves: true } : { history: EMPTY_SEED_HISTORY, saves: false });
    });
    return () => {
      active = false;
    };
  }, []);
  const seedHistory = seedHistoryState?.history ?? null;

  // A prompt drawn from the user's own parts + people (or the onboarding seed when none
  // exist yet), rotating once per local day.
  const seedForUid = useJournalStore((s) => onboardingSeedFor(onboardingSeed, s.uid));
  const generated = useJournalStore((s) => selectGeneratedPrompts(s, seedForUid));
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
  // GOO-1109: the starter question chosen in onboarding holds the daily slot until the first take.
  const livedTakeCount = knownLivedTakes(storedEntries, livedTakes).length;
  const firstQuestionId = firstQuestionChoice(seedForUid, livedTakeCount);
  // Once a first take is known the choice is spent: dropped from the profile, so a later launch
  // that has not loaded the takes yet (or an offline session) does not bring it back.
  const choiceSpent = seedForUid?.firstQuestionId !== undefined && livedTakeCount > 0;
  useEffect(() => {
    if (choiceSpent) void clearFirstQuestionChoice();
  }, [choiceSpent]);
  const { options, seedHistory: nextSeedHistory } = selectHomePrompts({
    serverPrompts,
    generated,
    localDay,
    firstSession,
    answeredToday,
    firstQuestionId,
    seedHistory: seedHistory ?? EMPTY_SEED_HISTORY,
  });
  // A new day's seed question is kept on the device, so tomorrow's goes on to one not yet shown.
  // The same object comes back when there is nothing new, so this settles after one write.
  useEffect(() => {
    if (seedHistoryState === null || nextSeedHistory === seedHistoryState.history) return;
    setSeedHistoryState({ history: nextSeedHistory, saves: seedHistoryState.saves });
    if (seedHistoryState.saves) void saveSeedHistory(nextSeedHistory);
  }, [seedHistoryState, nextSeedHistory]);
  const ready = onboardingSeedReady && seedHistory !== null;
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
  // goodparts-bs5 (PERF-02): the React Compiler skips this hook (a try/catch value block), and the
  // options above are rebuilt on most store changes. The value, and so every reader and the widget
  // effect below, changes only when an option's content does.
  const signature = promptOptionsSignature(options);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `options` is keyed by its signature.
  const value = useMemo<HomePromptOptions>(() => ({ options, ready, localDay }), [signature, ready, localDay]);
  useEffect(() => {
    const daily = value.options[value.options.length - 1];
    setOpenQuestion(value.ready ? openQuestionFor(daily) : null);
    try {
      const { updateCuriosityWidgetPrompt } = require('../services/curiosityWidget') as typeof import('../services/curiosityWidget');
      updateCuriosityWidgetPrompt(value.ready && daily ? { key: promptOptionKey(daily), text: daily.text } : null);
    } catch {
      // A build without the widget extension remains usable.
    }
  }, [value]);
  return value;
}
