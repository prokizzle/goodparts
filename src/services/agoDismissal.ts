import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * The Ago card a person dismissed or opened today (GOO-766), so a relaunch the same day does not
 * bring it back (Nick, 2026-10-16). One entry id and the local day it was set on, on the device only,
 * like the seed question history. A new day, or another entry, shows again.
 */
const AGO_DISMISSAL_KEY = 'goodparts:ago-dismissed';

export interface AgoDismissal {
  /** localDayNumber of the day it was dismissed or opened. */
  day: number;
  entryId: string;
}

/** The stored dismissal, or null when none is stored, it is corrupt, or storage failed. Never rejects. */
export async function getAgoDismissal(): Promise<AgoDismissal | null> {
  try {
    const parsed: unknown = JSON.parse((await AsyncStorage.getItem(AGO_DISMISSAL_KEY)) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { day, entryId } = parsed as Record<string, unknown>;
    return typeof day === 'number' && typeof entryId === 'string' && entryId.length > 0 ? { day, entryId } : null;
  } catch {
    return null;
  }
}

/** Saves it. Never rejects: a failed write leaves the card gone for this session only. */
export async function saveAgoDismissal(dismissal: AgoDismissal): Promise<void> {
  try {
    await AsyncStorage.setItem(AGO_DISMISSAL_KEY, JSON.stringify(dismissal));
  } catch {
    // The card is still gone until the app restarts.
  }
}
