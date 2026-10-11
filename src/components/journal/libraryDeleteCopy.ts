/**
 * Every word the review after a single-entry delete and the person delete show (GOO-1041).
 *
 * Approved by Nick, 2026-10-11 (owner session). ONE module on purpose, like deleteEntryCopy.ts:
 * the strings are reviewed as a set, and the test pins each word for word. A `.ts`, so
 * `collectCoverageFrom` holds it at 100%.
 *
 * The apostrophes are straight where the approved text has them straight ("don't", "couldn't",
 * "They're"). Keep them so: the test compares bytes.
 */

export const ENTRY_DELETE_REVIEW_COPY = {
  /** The second button on the "Entry deleted" receipt. */
  offerLabel: 'Review parts and people',
  title: 'Parts and people from this entry',
  body:
    'These came only from the entry you deleted. Nothing changes unless you choose. ' +
    "Keep them, open one to rename or merge it, or delete the ones you don't want.",
  keep: 'Keep',
  delete: 'Delete',
  keepAll: 'Keep all',
  confirmBody:
    'This deletes them and their links to your other entries. What you wrote stays as you wrote it. ' +
    'It cannot be undone.',
  confirmCancel: 'Cancel',
  confirmLabel: 'Delete',
  partialFailure: "Some couldn't be deleted. They're still in your journal; try again from their page.",
  /** What each row is. Not in the approved set: a plain noun beside the name. */
  kindPart: 'Part',
  kindPerson: 'Person',
} as const;

/** The footer's delete button, with how many rows are marked Delete. */
export function deleteSelectedLabel(count: number): string {
  return `Delete selected (${count})`;
}

/** The confirm's title before the selected rows are deleted. One row is named, in the approved
 *  person title's words, never "Delete 1 parts and people?". */
export function reviewConfirmTitle(selected: readonly { name: string }[]): string {
  if (selected.length === 1) return deletePersonConfirmTitle(selected[0].name);
  return `Delete ${selected.length} parts and people?`;
}

export const DELETE_PERSON_COPY = {
  /** The destructive row at the bottom of person detail. */
  actionLabel: 'Delete Person',
  confirmLabel: 'Delete Person',
} as const;

export function deletePersonConfirmTitle(name: string): string {
  return `Delete ${name}?`;
}

export function deletePersonConfirmBody(name: string): string {
  return (
    `This removes ${name} from your people, and their links to the entries that mention them. ` +
    'What you wrote stays as you wrote it, and insights, reflections and past prompts may still mention them. It cannot be undone.'
  );
}

export function deletePersonFailure(name: string): string {
  return `We couldn't delete ${name}. Please try again.`;
}
