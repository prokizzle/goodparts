/** What the entry screen's analysis card shows, and under which title. */
export interface EntryReflectionCard {
  readonly title: 'Reflection' | 'Summary';
  readonly text: string;
}

/**
 * The entry's reflection when the worker wrote one (GOO-763), else analyze's summary under its own
 * name. The card used to be titled "Reflection" while showing the summary, a neutral recap. The
 * summary still shows when there is no reflection: an older entry, one with no part to reflect on,
 * or a crisis entry, whose summary is the crisis-safe message.
 */
export function entryReflectionCard(
  analysis: { readonly summary?: string; readonly reflection?: string } | undefined,
): EntryReflectionCard | null {
  const reflection = analysis?.reflection?.trim();
  if (reflection) return { title: 'Reflection', text: reflection };
  const summary = analysis?.summary?.trim();
  return summary ? { title: 'Summary', text: summary } : null;
}
