import { deleteAccountCopy } from '../deleteAccountCopy';

// GOO-376. Apple requires in-app deletion to remove the user's DATA, not just their login
// (Guideline 5.1.1(v)), and "Delete account" never said the second part. These assertions
// are about a promise the app makes on the one screen where being vague is a compliance
// problem rather than a style one.

describe('deleteAccountCopy — signed in', () => {
  const copy = deleteAccountCopy(true);

  it('says data, not just account, in the row itself', () => {
    // The row label is the only part many people read before tapping.
    expect(copy.rowTitle).toBe('Delete My Account and Data');
  });

  it('enumerates what disappears rather than saying "your data"', () => {
    // Someone who has spent months naming their parts should see that word before tapping.
    for (const noun of ['entries', 'parts', 'people', 'insights']) {
      expect(copy.dialogMessage).toContain(noun);
    }
  });

  it('states it is irreversible', () => {
    expect(copy.dialogMessage).toMatch(/cannot be undone/i);
  });
});

describe('deleteAccountCopy — signed out', () => {
  const copy = deleteAccountCopy(false);

  it('does not offer to delete an account the user does not believe they have', () => {
    expect(copy.rowTitle).toBe('Delete My Data');
    expect(copy.rowTitle).not.toMatch(/account/i);
  });

  it('explains there is no account, without implying there is no data', () => {
    // The distinction the whole signed-out branch exists for: the bootstrap always keeps an
    // anonymous user, so signedIn === false means "no linked provider", never "no data".
    expect(copy.dialogMessage).toMatch(/no account to delete/i);
    expect(copy.dialogMessage).toMatch(/journal stored/i);
  });

  it('still enumerates what disappears', () => {
    for (const noun of ['entries', 'parts', 'people', 'insights']) {
      expect(copy.dialogMessage).toContain(noun);
    }
    expect(copy.dialogMessage).toMatch(/cannot be undone/i);
  });
});

describe('both variants', () => {
  it('never labels the destructive button ambiguously', () => {
    // "Delete" alone next to "Cancel" does not say what is being deleted.
    for (const signedIn of [true, false]) {
      expect(deleteAccountCopy(signedIn).confirmLabel).toBe('Delete Everything');
    }
  });

  it('reads plainly, with none of the softening the rest of the app uses', () => {
    // Warmth on a destructive confirmation reads as evasion. Asserting the absence of the
    // hedges that would most plausibly creep in here later.
    for (const signedIn of [true, false]) {
      const { dialogMessage } = deleteAccountCopy(signedIn);
      expect(dialogMessage).not.toMatch(/gently|when you are ready|no rush|if you like/i);
    }
  });

  it('differs between the two states in every field that names the thing being deleted', () => {
    // A regression that returned one variant for both would still pass every test above
    // that checks only one branch. Scoped to the fields that SHOULD vary — confirmLabel is
    // deliberately shared and is asserted separately below, so folding it in here would
    // make the name a lie.
    const a = deleteAccountCopy(true);
    const b = deleteAccountCopy(false);
    expect(a.rowTitle).not.toBe(b.rowTitle);
    expect(a.dialogTitle).not.toBe(b.dialogTitle);
    expect(a.dialogMessage).not.toBe(b.dialogMessage);
    expect(a.failureMessage).not.toBe(b.failureMessage);
  });

  it('shares the confirm label deliberately, because the button does the same thing', () => {
    expect(deleteAccountCopy(true).confirmLabel).toBe(deleteAccountCopy(false).confirmLabel);
  });

  it('never tells a signed-out user we failed to delete an "account"', () => {
    // The failure path is where the wording most easily drifts back, since it is the branch
    // nobody sees while building the happy one.
    expect(deleteAccountCopy(false).failureMessage).not.toMatch(/account/i);
    expect(deleteAccountCopy(false).failureMessage).toMatch(/your data/i);
    expect(deleteAccountCopy(true).failureMessage).toMatch(/your account/i);
  });
});
