import AsyncStorage from '@react-native-async-storage/async-storage';
import { EMPTY_SEED_HISTORY, type SeedHistory } from '../components/journal/seedRotation';

// The seed questions Home has shown on this device (GOO-1115), so the daily question goes through a
// whole set before it repeats one. Ids only, on the device only, like the onboarding profile.
const SEED_HISTORY_KEY = 'goodparts:seed-question-history';

const idsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];

function parseToday(value: unknown): SeedHistory['today'] {
  if (typeof value !== 'object' || value === null) return null;
  const { day, id } = value as Record<string, unknown>;
  return typeof day === 'number' && typeof id === 'string' && id.length > 0 ? { day, id } : null;
}

/**
 * The stored history: empty when none is stored or the value is corrupt, and null when storage
 * could not be read, so the caller writes nothing over a history that may still be there. Never
 * rejects.
 */
export async function getSeedHistory(): Promise<SeedHistory | null> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(SEED_HISTORY_KEY);
  } catch {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return EMPTY_SEED_HISTORY;
    const { shown, today } = parsed as Record<string, unknown>;
    const shownBy = typeof shown === 'object' && shown !== null ? (shown as Record<string, unknown>) : {};
    return {
      shown: { archetype: idsIn(shownBy.archetype), focus: idsIn(shownBy.focus), general: idsIn(shownBy.general) },
      today: parseToday(today),
    };
  } catch {
    return EMPTY_SEED_HISTORY;
  }
}

/** Saves the history. Never rejects: a failed write is tried again with the next day's pick. */
export async function saveSeedHistory(history: SeedHistory): Promise<void> {
  try {
    await AsyncStorage.setItem(SEED_HISTORY_KEY, JSON.stringify(history));
  } catch {
    // The daily question still shows; only its no-repeat memory waits for the next write.
  }
}
