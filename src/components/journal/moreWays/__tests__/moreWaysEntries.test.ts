import { MORE_WAYS_COPY, moreWaysEntries } from '../moreWaysEntries';
import { SELF_FINDING_COPY } from '../../../selfFinding/selfFindingCopy';
import { RECALL_COPY } from '../../../recall/recallCopy';
import { LETTER_COPY } from '../../../letter/letterCopy';
import { IMPORT_COPY } from '../../../journalImport/journalImportCopy';

// GOO-977: the ways to begin that are not a recording sit behind one row on home. Which of them
// exist depends on the backend and the ask-your-journal release flag, decided here and nowhere else.

describe('moreWaysEntries', () => {
  it('lists find calm, ask your journal, the unsent letter and bringing in past writing, in that order, with their existing copy', () => {
    expect(moreWaysEntries({ useSupabase: true, askJournalEnabled: true })).toEqual([
      { key: 'selfFinding', icon: 'feather', title: SELF_FINDING_COPY.entryAction, hint: SELF_FINDING_COPY.entryHint, route: '/self-finding' },
      { key: 'askJournal', icon: 'search', title: RECALL_COPY.askRowLabel, hint: RECALL_COPY.askRowHint, route: '/ask' },
      { key: 'letter', icon: 'pencil', title: LETTER_COPY.entryAction, hint: LETTER_COPY.entryHint, route: '/letter' },
      // GOO-784: seeding from past writing needs no microphone, so it is a way to begin too.
      { key: 'importPast', icon: 'book', title: IMPORT_COPY.title, hint: IMPORT_COPY.entryHint, route: '/import' },
    ]);
  });

  it('leaves out ask your journal while its release flag is off', () => {
    expect(moreWaysEntries({ useSupabase: true, askJournalEnabled: false }).map((e) => e.key)).toEqual([
      'selfFinding',
      'letter',
      'importPast',
    ]);
  });

  // The Firebase fallback has no Visit RPCs, no letter door and no recall function.
  it.each([true, false])('offers nothing on the Firebase fallback (ask flag %s)', (askJournalEnabled) => {
    expect(moreWaysEntries({ useSupabase: false, askJournalEnabled })).toEqual([]);
  });

  it('names the trigger as the issue does', () => {
    expect(MORE_WAYS_COPY.trigger).toBe('More ways to begin');
  });
});
