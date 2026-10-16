import {
  GROUP_TITLES,
  OFFLINE_HINT,
  actionErrorText,
  DIFFERENT_PEOPLE,
  differentPeopleLabel,
  KEEP_SEPARATE,
  KEEP_THIS_NAME,
  MERGE,
  mergeLabel,
  SAME_PERSON,
  samePersonLabel,
  actionDoneAnnouncement,
  decisionsWaitingPhrase,
  keepNameLabel,
  keepSeparateLabel,
  needsYouSubtitle,
  newDecisionsAnnouncement,
  partMergeNote,
  personMergeNote,
  promptReason,
  FINAL_DISMISS_NOTE,
  pairLabel,
  promptReasonOr,
  PART_MERGE_FALLBACK,
  PERSON_MERGE_FALLBACK,
  RENAME_NOTE,
  renameTitleLabel,
  QUEUE_TITLE,
  showViewAll,
  viewAllLabel,
  viewAllText,
} from '../needsYouCopy';

describe('needsYouCopy', () => {
  it('names the groups', () => {
    expect(GROUP_TITLES).toEqual({ partMerge: 'Merge parts', personMerge: 'Same person?', rename: 'Rename' });
  });

  it('pluralises the section subtitle', () => {
    expect(needsYouSubtitle(1)).toBe('1 decision only you can make');
    expect(needsYouSubtitle(3)).toBe('3 decisions only you can make');
  });

  it('pluralises the waiting phrase used by the activity button', () => {
    expect(decisionsWaitingPhrase(1)).toBe('1 decision waiting');
    expect(decisionsWaitingPhrase(2)).toBe('2 decisions waiting');
  });

  it('announces only a rise in the count', () => {
    expect(newDecisionsAnnouncement(0, 1)).toBe('1 new decision waiting');
    expect(newDecisionsAnnouncement(1, 4)).toBe('3 new decisions waiting');
    expect(newDecisionsAnnouncement(2, 2)).toBeNull();
    expect(newDecisionsAnnouncement(3, 1)).toBeNull();
  });

  it('says the final dismissal is final (decision 024)', () => {
    expect(KEEP_SEPARATE).toBe('Keep separate');
    expect(KEEP_THIS_NAME).toBe('Keep this name');
    expect(keepSeparateLabel('Fixer', 'The Protector')).toBe(
      'Keep separate: Fixer and The Protector. You won’t be asked again.',
    );
    expect(keepNameLabel('The Hazy One')).toBe('Keep this name: The Hazy One. You won’t be asked again.');
    expect(FINAL_DISMISS_NOTE).toBe('“Different people”, “Keep separate” and “Keep this name” are final. You won’t be asked again.');
  });

  it('starts every accessible name with its visible label (WCAG 2.5.3)', () => {
    expect(keepSeparateLabel('A', 'B').startsWith(KEEP_SEPARATE)).toBe(true);
    expect(keepNameLabel('A').startsWith(KEEP_THIS_NAME)).toBe(true);
    expect(mergeLabel('A', 'B').startsWith(MERGE)).toBe(true);
    expect(samePersonLabel('A', 'B').startsWith(SAME_PERSON)).toBe(true);
    expect(differentPeopleLabel('A', 'B').startsWith(DIFFERENT_PEOPLE)).toBe(true);
  });

  it('asks a part pair to merge or keep separate (GOO-1063)', () => {
    expect(MERGE).toBe('Merge');
    expect(mergeLabel('Fixer', 'The Protector')).toBe('Merge Fixer and The Protector');
  });

  it('asks a person pair whether they are the same person (GOO-1063)', () => {
    expect(SAME_PERSON).toBe('Same person');
    expect(DIFFERENT_PEOPLE).toBe('Different people');
    expect(samePersonLabel('Sam', 'Riley')).toBe('Same person: Sam and Riley');
    expect(differentPeopleLabel('Sam', 'Riley')).toBe('Different people: Sam and Riley. You won’t be asked again.');
  });

  it('reads a pair as two related names', () => {
    expect(pairLabel('Fixer', 'The Protector')).toBe('Fixer and The Protector');
    expect(renameTitleLabel('Fixer', 'The Fixer')).toBe('Rename Fixer to The Fixer?');
  });

  it('states the question when the model gave no reason', () => {
    expect(PART_MERGE_FALLBACK).toBe('These look like the same part.');
    expect(PERSON_MERGE_FALLBACK).toBe('These might be the same person.');
    expect(promptReasonOr({ payload: null }, PART_MERGE_FALLBACK)).toBe(PART_MERGE_FALLBACK);
    expect(promptReasonOr({ payload: { reason: 'Both shield you.' } }, PART_MERGE_FALLBACK)).toBe('Both shield you.');
  });

  it('counts "View all" and shows it only when there is more than one decision', () => {
    expect(viewAllText(4)).toBe('View all 4');
    expect(viewAllLabel(4)).toBe('View all 4 decisions that need you');
    expect(showViewAll(1)).toBe(false);
    expect(showViewAll(0)).toBe(false);
    expect(showViewAll(2)).toBe(true);
  });

  it('names the job queue as its own section', () => {
    expect(QUEUE_TITLE).toBe('In the background');
  });

  it('explains what each action does', () => {
    expect(partMergeNote('The Protector')).toBe('Merging keeps “The Protector” and moves every entry onto it.');
    expect(personMergeNote('Teddy', 'Theodore')).toBe('Merging folds Theodore into Teddy. This can’t be undone.');
    expect(RENAME_NOTE).toBe('A name that might fit better.');
  });

  it('confirms each completed action for a screen reader', () => {
    expect(actionDoneAnnouncement('dismissSeparate')).toBe('Kept separate');
    // GOO-1063: a person dismissal answers "Different people".
    expect(actionDoneAnnouncement('dismissDifferent')).toBe('Marked as different people');
    expect(actionDoneAnnouncement('dismissName')).toBe('Kept this name');
    expect(actionDoneAnnouncement('merge')).toBe('Merged');
    expect(actionDoneAnnouncement('rename')).toBe('Renamed');
  });

  it('shows a reason only when there is one to show', () => {
    expect(promptReason({ payload: { reason: '  Both guard against rejection. ' } })).toBe('Both guard against rejection.');
    expect(promptReason({ payload: { reason: '   ' } })).toBeNull();
    expect(promptReason({ payload: {} })).toBeNull();
    expect(promptReason({ payload: null })).toBeNull();
  });

  it('names being offline as the likely cause of a failed action', () => {
    expect(actionErrorText('We couldn’t save that. Please try again.', true)).toBe('We couldn’t save that. Please try again.');
    expect(actionErrorText('We couldn’t save that. Please try again.', false)).toBe(OFFLINE_HINT);
  });
});
