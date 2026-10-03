import type { ServerPrompt } from '../../../supabase/journal';

export interface Provenance {
  text: string;
  accessibilityLabel: string;
  /** The source entry to open, or null when the source is unknown (plain text, no link). */
  entryId: string | null;
}

type DatedEntry = { id: string; createdAt?: Date };

function validDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDate(d: Date, now: Date, month: 'short' | 'long'): string {
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString('en-US', { month, day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

/**
 * Where a decision came from (GOO-941). Prompts carry no entry column; the worker is to write
 * `payload.entryId`, and until it does the line says only when the prompt came up. It never
 * claims "from your entry" when the source is unknown: inferring the entry from timestamps
 * picked the wrong one about half the time in production.
 */
export function provenanceFor(
  prompt: Pick<ServerPrompt, 'createdAt' | 'payload'>,
  entries: readonly DatedEntry[],
  now: Date = new Date(),
): Provenance | null {
  const entryId = prompt.payload?.entryId ?? null;
  const promptDate = validDate(prompt.createdAt);
  if (entryId) {
    const date = validDate(entries.find((e) => e.id === entryId)?.createdAt) ?? promptDate;
    if (!date) {
      return { text: 'From one of your entries', accessibilityLabel: 'Open the entry this came from', entryId };
    }
    return {
      text: `From your entry on ${formatDate(date, now, 'short')}`,
      accessibilityLabel: `Open your entry from ${formatDate(date, now, 'long')}`,
      entryId,
    };
  }
  if (!promptDate) return null;
  return {
    text: `Came up on ${formatDate(promptDate, now, 'short')}`,
    accessibilityLabel: `Came up on ${formatDate(promptDate, now, 'long')}`,
    entryId: null,
  };
}
