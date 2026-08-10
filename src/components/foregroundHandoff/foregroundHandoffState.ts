interface EntryStatus {
  id: string;
  status: string;
}

interface LiveStatus {
  status: string;
}

export interface HandoffContent {
  title: string;
  action: 'View';
  accessibilityLabel: string;
  accessibilityHint: string;
  route: `/entry/${string}` | '/activity';
}

export interface ForegroundHandoffState {
  previousStatuses: Readonly<Record<string, string>> | null;
  pending: string[];
  seen: string[];
  ready: boolean;
}

export type ForegroundHandoffEvent =
  | {
      type: 'statuses';
      statuses: Readonly<Record<string, string>>;
      active: boolean;
      pathname: string;
    }
  | { type: 'coalesce' }
  | { type: 'dismiss' };

export const INITIAL_FOREGROUND_HANDOFF_STATE: ForegroundHandoffState = {
  previousStatuses: null,
  pending: [],
  seen: [],
  ready: false,
};

export function effectiveEntryStatuses(
  entries: readonly EntryStatus[],
  live: Readonly<Record<string, LiveStatus | undefined>>,
): Record<string, string> {
  return Object.fromEntries(
    entries.map((entry) => [entry.id, live[entry.id]?.status ?? entry.status]),
  );
}

export function findNewlyEnriched(
  previous: Readonly<Record<string, string>> | null,
  current: Readonly<Record<string, string>>,
): string[] {
  if (!previous) return [];
  return Object.keys(current).filter(
    (entryId) => previous[entryId] !== undefined
      && current[entryId] === 'enriched'
      && previous[entryId] !== 'enriched',
  );
}

export function eligibleHandoffIds(entryIds: readonly string[], pathname: string): string[] {
  if (pathname === '/journal' || pathname === '/') return [];
  return entryIds.filter((entryId) => pathname !== `/entry/${entryId}`);
}

export function unseenHandoffIds(entryIds: readonly string[], seen: readonly string[]): string[] {
  return entryIds.filter((entryId) => !seen.includes(entryId));
}

export function mergeHandoffIds(current: readonly string[], incoming: readonly string[]): string[] {
  return [...new Set([...current, ...incoming])];
}

export function presentableHandoffIds(
  pending: string[],
  ready: boolean,
  blocked: boolean,
  active: boolean,
): string[] {
  return ready && !blocked && active ? pending : [];
}

export function foregroundHandoffReducer(
  state: ForegroundHandoffState,
  event: ForegroundHandoffEvent,
): ForegroundHandoffState {
  if (event.type === 'dismiss') return { ...state, pending: [], ready: false };
  if (event.type === 'coalesce') {
    return state.pending.length ? { ...state, ready: true } : state;
  }

  const newlyEnriched = findNewlyEnriched(state.previousStatuses, event.statuses);
  const unseen = unseenHandoffIds(newlyEnriched, state.seen);
  const eligible = event.active ? eligibleHandoffIds(unseen, event.pathname) : [];
  return {
    previousStatuses: event.statuses,
    pending: mergeHandoffIds(state.pending, eligible),
    seen: mergeHandoffIds(state.seen, newlyEnriched),
    ready: eligible.length ? false : state.ready,
  };
}

export function handoffContent(entryIds: readonly string[]): HandoffContent {
  if (entryIds.length === 1) {
    return {
      title: 'Your entry is ready',
      action: 'View',
      accessibilityLabel: 'Your entry is ready. View entry',
      accessibilityHint: 'Opens the completed entry',
      route: `/entry/${entryIds[0]}`,
    };
  }
  const title = `${entryIds.length} entries are ready`;
  return {
    title,
    action: 'View',
    accessibilityLabel: `${title}. View activity`,
    accessibilityHint: 'Opens analysis activity',
    route: '/activity',
  };
}
