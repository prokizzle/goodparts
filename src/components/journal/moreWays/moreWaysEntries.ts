import type { GoodPartsIconName } from '../../iconGlyphs';
import { LETTER_COPY } from '../../letter/letterCopy';
import { RECALL_COPY } from '../../recall/recallCopy';
import { SELF_FINDING_COPY } from '../../selfFinding/selfFindingCopy';
import { IMPORT_COPY } from '../../journalImport/journalImportCopy';

/**
 * The row and sheet that hold home's ways to begin that are not a recording (GOO-977). Each
 * entry's own words are reused unchanged from the copy module that already reviewed them.
 * Curly apostrophes and no spaced em dash, for Vale.
 */
export const MORE_WAYS_COPY = {
  trigger: 'More ways to begin',
  triggerHint: 'Opens other ways to start, apart from recording.',
  close: 'Close',
} as const;

export interface MoreWaysEntry {
  key: 'selfFinding' | 'askJournal' | 'letter' | 'importPast';
  icon: GoodPartsIconName;
  title: string;
  /** Shown under the title as visible text, and given to the screen reader as the row's hint. */
  hint: string;
  route: '/self-finding' | '/ask' | '/letter' | '/import';
}

const SELF_FINDING: MoreWaysEntry = {
  key: 'selfFinding',
  icon: 'feather',
  title: SELF_FINDING_COPY.entryAction,
  hint: SELF_FINDING_COPY.entryHint,
  route: '/self-finding',
};

const ASK_JOURNAL: MoreWaysEntry = {
  key: 'askJournal',
  icon: 'search',
  title: RECALL_COPY.askRowLabel,
  hint: RECALL_COPY.askRowHint,
  route: '/ask',
};

const LETTER: MoreWaysEntry = {
  key: 'letter',
  icon: 'pencil',
  title: LETTER_COPY.entryAction,
  hint: LETTER_COPY.entryHint,
  route: '/letter',
};

/** Seeding the journal from past writing (GOO-784, GOO-621): no microphone needed. */
const IMPORT_PAST: MoreWaysEntry = {
  key: 'importPast',
  icon: 'book',
  title: IMPORT_COPY.title,
  hint: IMPORT_COPY.entryHint,
  route: '/import',
};

/**
 * Which ways to begin home offers behind "More ways to begin", in the order the rows used to sit
 * under Speak freely: the self-finding practice (GOO-706), the letter door (GOO-787) and the import
 * (GOO-784). Ask your journal (GOO-788) also waits on its release flag.
 */
export function moreWaysEntries(flags: { askJournalEnabled: boolean }): readonly MoreWaysEntry[] {
  return flags.askJournalEnabled ? [SELF_FINDING, ASK_JOURNAL, LETTER, IMPORT_PAST] : [SELF_FINDING, LETTER, IMPORT_PAST];
}
