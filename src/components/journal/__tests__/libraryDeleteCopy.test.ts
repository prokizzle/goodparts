/**
 * The review and person-delete words (GOO-1041), pinned word for word as Nick approved them on
 * 2026-10-11. A change here is a copy change: it needs the owner's sign-off, not a test update.
 */
import {
  DELETE_PERSON_COPY,
  ENTRY_DELETE_REVIEW_COPY,
  deletePersonConfirmBody,
  deletePersonConfirmTitle,
  deletePersonFailure,
  deleteSelectedLabel,
  reviewConfirmTitle,
} from '../libraryDeleteCopy';

describe('the review after a single-entry delete', () => {
  it('offers the review from the receipt under its approved label', () => {
    expect(ENTRY_DELETE_REVIEW_COPY.offerLabel).toBe('Review parts and people');
  });

  it('titles and explains the sheet as approved', () => {
    expect(ENTRY_DELETE_REVIEW_COPY.title).toBe('Parts and people from this entry');
    expect(ENTRY_DELETE_REVIEW_COPY.body).toBe(
      "These came only from the entry you deleted. Nothing changes unless you choose. Keep them, open one to rename or merge it, or delete the ones you don't want.",
    );
  });

  it('names the row actions and the footer as approved', () => {
    expect(ENTRY_DELETE_REVIEW_COPY.keep).toBe('Keep');
    expect(ENTRY_DELETE_REVIEW_COPY.delete).toBe('Delete');
    expect(ENTRY_DELETE_REVIEW_COPY.keepAll).toBe('Keep all');
    expect(deleteSelectedLabel(0)).toBe('Delete selected (0)');
    expect(deleteSelectedLabel(3)).toBe('Delete selected (3)');
  });

  it('asks before deleting, as approved', () => {
    expect(reviewConfirmTitle([{ name: 'Rowan' }, { name: 'The Critic' }])).toBe('Delete 2 parts and people?');
    expect(ENTRY_DELETE_REVIEW_COPY.confirmBody).toBe(
      'This deletes them and their links to your other entries. What you wrote stays as you wrote it. It cannot be undone.',
    );
    expect(ENTRY_DELETE_REVIEW_COPY.confirmCancel).toBe('Cancel');
    expect(ENTRY_DELETE_REVIEW_COPY.confirmLabel).toBe('Delete');
  });

  // One row never reads "Delete 1 parts and people?": it takes the approved person title, named.
  it('names the one row when only one is selected', () => {
    expect(reviewConfirmTitle([{ name: 'The Critic' }])).toBe('Delete The Critic?');
    expect(reviewConfirmTitle([{ name: 'Rowan' }])).toBe(deletePersonConfirmTitle('Rowan'));
  });

  it('says what a partial failure leaves, as approved', () => {
    expect(ENTRY_DELETE_REVIEW_COPY.partialFailure).toBe(
      "Some couldn't be deleted. They're still in your journal; try again from their page.",
    );
  });

  it('labels each row by what it is', () => {
    expect(ENTRY_DELETE_REVIEW_COPY.kindPart).toBe('Part');
    expect(ENTRY_DELETE_REVIEW_COPY.kindPerson).toBe('Person');
  });
});

describe('deleting a person', () => {
  it('names the action and its confirm button as approved', () => {
    expect(DELETE_PERSON_COPY.actionLabel).toBe('Delete Person');
    expect(DELETE_PERSON_COPY.confirmLabel).toBe('Delete Person');
  });

  it('asks with the person named, as approved', () => {
    expect(deletePersonConfirmTitle('Rowan')).toBe('Delete Rowan?');
    expect(deletePersonConfirmBody('Rowan')).toBe(
      'This removes Rowan from your people, and their links to the entries that mention them. What you wrote stays as you wrote it, and insights, reflections and past prompts may still mention them. It cannot be undone.',
    );
  });

  it('says a failed delete plainly, as approved', () => {
    expect(deletePersonFailure('Rowan')).toBe("We couldn't delete Rowan. Please try again.");
  });
});
