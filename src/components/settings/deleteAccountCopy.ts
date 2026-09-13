/**
 * Copy for the destructive row at the bottom of Settings (GOO-376).
 *
 * Apple requires an app that creates accounts to offer in-app deletion, and requires that
 * deletion to remove the user's data rather than only their login (Guideline 5.1.1(v)).
 * "Delete account" does not say the second part, so someone reasonably reads it as "sign me
 * out permanently" and never learns their journal went with it.
 *
 * The signed-out wording is the more interesting half. The app is never truly account-less:
 * every bootstrap creates an anonymous user when there is none, and signing out lands on a fresh
 * one, so `Account.signedIn` means "has a linked provider", not "has data". Someone who has
 * never signed in still has entries, parts and insights on the server under an anonymous
 * uid. Offering them "Delete account" is confusing — they do not believe they have one —
 * while offering nothing at all would leave their data with no way to erase it. "Delete My
 * Data" is accurate to both the mental model and the mechanism.
 *
 * Lives in a `.ts` because `collectCoverageFrom` holds `src/**\/*.ts` at 100% and excludes
 * `.tsx`. Wording on the one screen that makes a promise about data deletion is exactly the
 * thing that should not drift untested inside a component.
 */

export interface DeleteAccountCopy {
  /** Settings row label. */
  rowTitle: string;
  /** Confirmation dialog heading. */
  dialogTitle: string;
  /** Confirmation dialog body — must enumerate what is destroyed. */
  dialogMessage: string;
  /** Label on the destructive button in the dialog. */
  confirmLabel: string;
  /** Heading shown when the delete fails. */
  failureTitle: string;
  /**
   * Body shown when the delete fails.
   *
   * Varies with the same flag as everything else, because telling someone who just confirmed
   * "Delete My Data" that we could not delete their *account* names a thing they do not
   * believe they have, at the moment they are least inclined to be charitable about it.
   */
  failureMessage: string;
}

/**
 * Plain, and deliberately not warm.
 *
 * The rest of the app softens its language on purpose — it is a journal about difficult
 * feelings. This screen is the exception. Warmth here reads as evasion, and the one thing a
 * destructive confirmation owes the user is an unambiguous list of what disappears.
 *
 * Both messages name the specific nouns the app shows elsewhere (entries, parts, people,
 * insights) rather than saying "your data". Someone who has spent months naming their parts
 * should see that word before they tap.
 */
export function deleteAccountCopy(signedIn: boolean): DeleteAccountCopy {
  if (signedIn) {
    return {
      rowTitle: 'Delete My Account and Data',
      dialogTitle: 'Delete your account and data?',
      dialogMessage:
        'This permanently deletes your account and everything in it: your entries, parts, the people you have mentioned, and your insights. It cannot be undone.',
      confirmLabel: 'Delete Everything',
      failureTitle: 'Delete failed',
      failureMessage: 'We could not delete your account. Please try again.',
    };
  }
  return {
    rowTitle: 'Delete My Data',
    dialogTitle: 'Delete your data?',
    dialogMessage:
      'You are not signed in, so there is no account to delete. This device still has a journal stored for it, and this permanently deletes those entries, parts, the people you have mentioned, and your insights. It cannot be undone.',
    confirmLabel: 'Delete Everything',
    failureTitle: 'Delete failed',
    failureMessage: 'We could not delete your data. Please try again.',
  };
}
