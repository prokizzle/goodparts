import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useJournalStore } from '../store/journalStore';
import { selectDisplayEntries, selectGeneratedPrompts } from '../store/journalStoreSelectors';
import { onboardingSeedFor } from '../store/onboardingSeedGate';
import { getOnboardingProfile, type OnboardingProfile } from '../services/onboardingProfile';
import { filterRecordAnswerablePrompts, type PromptOption } from '../components/journal/promptGenerator';
import { selectHomePromptOptions } from '../components/journal/homePromptOptions';
import { firstSessionPrompt } from '../components/journal/firstSessionPrompt';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** The day number that rotates the daily prompt. Offset by the local timezone, so the day
 *  turns at local midnight, not UTC. */
export function localDayNumber(nowMs: number): number {
  return Math.floor((nowMs - new Date(nowMs).getTimezoneOffset() * MINUTE_MS) / DAY_MS);
}

/**
 * The home tab's prompt options, one per card: the first-session lead (when there is one),
 * the record-answerable server prompts in priority order, and the daily reflective fallback.
 * The home tab and the prompt detail screen both read them here, so a key resolves to the
 * same option on both screens.
 *
 * `seedSettled` turns true once this hook's onboarding-profile read has finished, whether it
 * resolved or failed. Until then a brand-new user's daily prompt comes from the general pool,
 * not the seed pool, so a screen that resolves a local key waits for it. A re-read on an
 * account change does not reset it: the detail screen closes on a switch rather than resolve
 * its key again.
 *
 * The local day is read at mount and again each time the app returns to the foreground, not on
 * every render. Home can stay mounted overnight in the background, and a detail screen mounted
 * after the resume reads today: re-reading on resume moves home to today too, so a card still
 * opens the question it shows.
 */
export function useHomePromptOptions(): { options: PromptOption[]; seedSettled: boolean } {
  // Onboarding answers (archetype + focus) captured before any entry exists. They seed the
  // daily fallback prompt so a brand-new user gets something personalized; generatePrompts
  // ignores the seed as soon as a real part/mention lands, and server prompts still lead the
  // options below, so the seed self-retires.
  const [onboardingSeed, setOnboardingSeed] = useState<OnboardingProfile | null>(null);
  const [seedSettled, setSeedSettled] = useState(false);
  // Re-read on an account change as well as on mount. The profile is one device-wide record,
  // and `onboardingSeedFor` below withholds it from any account other than the one that gave
  // the answers, so a stale read taken for the previous account must not linger (GOO-556).
  const seedUid = useJournalStore((s) => s.uid);
  useEffect(() => {
    let active = true;
    void getOnboardingProfile().then(
      (profile) => {
        if (!active) return;
        setOnboardingSeed(profile);
        setSeedSettled(true);
      },
      // A failed read still settles: the options then carry no seed, and a screen waiting on
      // the seed would otherwise wait forever.
      () => {
        if (active) setSeedSettled(true);
      },
    );
    return () => {
      active = false;
    };
  }, [seedUid]);

  // A prompt drawn from the user's own parts + people (or the onboarding seed when none
  // exist yet), rotating once per local day.
  const generated = useJournalStore((s) => selectGeneratedPrompts(s, onboardingSeedFor(onboardingSeed, s.uid)));
  const [localDay, setLocalDay] = useState(() => localDayNumber(Date.now()));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setLocalDay(localDayNumber(Date.now()));
    });
    return () => sub.remove();
  }, []);

  const entries = useJournalStore(selectDisplayEntries);
  const pipelineStatuses = useJournalStore((s) => s.pipelineStatuses);
  const serverPrompts = useJournalStore((s) => s.serverPrompts);
  const parts = useJournalStore((s) => s.parts);
  const mentions = useJournalStore((s) => s.mentions);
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
  });
  // The daily fallback keeps its subject, so a take answering "What is the Critic trying to
  // protect you from?" is stored against the Critic (GOO-716). A local prompt's key names the
  // day's slot, not its text (see promptOptionKey).
  const options = selectHomePromptOptions({ serverPrompts, generated, localDay, firstSession });
  return { options, seedSettled };
}
