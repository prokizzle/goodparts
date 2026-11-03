import { DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED, deleteAccountCopy, partialDeletionMessage } from '../deleteAccountCopy';
import accountDeletionScope from '../../../data/account-deletion-scope.json';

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

// GOO-849. delete_account deletes the auth user, and every app's rows cascade with it: the
// dialog that listed only GoodParts' journal promised less than the button does. The scope is
// generated from backend/supabase/manifests/account-deletion-scope.json, which the backend's
// tests hold equal to every foreign key on auth.users. A new app's table lands there first,
// and this then fails until the dialog names the app and what it holds.
describe('deleteAccountCopy — whole-account scope (GOO-849)', () => {
  const { dialogMessage } = deleteAccountCopy(true);
  // A clause is the unit an app's nouns and qualifier have to share: a noun elsewhere in the
  // message may belong to a different app.
  const clauses = dialogMessage.split(/;|\. /);
  const clauseNaming = (app: string) => clauses.find((clause) => clause.includes(app));
  // GOO-1100: BecomingOne and Shanks are anonymous-only (BOI-42, SAT-139), so a GoodParts account
  // can never be one of theirs. delete_account still clears their tables, but the dialog names
  // only the apps that can share this account.
  const named = accountDeletionScope.apps.filter((app) => app.inGoodPartsDialog !== false);
  const unnamed = accountDeletionScope.apps.filter((app) => app.inGoodPartsDialog === false);

  it('says the whole Feeling Mindful account goes, not only GoodParts', () => {
    expect(dialogMessage).toMatch(/Feeling Mindful account/);
  });

  it('opens with the wording Nick approved on 2026-10-15 (GOO-1100)', () => {
    expect(dialogMessage.startsWith(
      'This permanently deletes your Feeling Mindful account and everything saved to it: your GoodParts entries, parts, the people you have mentioned, and your insights; and any rituals and completion history saved to this account in Simple Rituals. Data Simple Rituals keeps in its own storage is not affected; delete it in that app. Backup copies are erased within six months.',
    )).toBe(true);
  });

  it.each(named.map((app) => [app.app, app] as const))(
    'names %s and everything it holds, in the same clause',
    (_name, app) => {
      const clause = clauseNaming(app.app);
      expect(clause).toBeDefined();
      for (const noun of app.holds) {
        expect(clause).toContain(noun);
      }
    },
  );

  it('names only GoodParts and Simple Rituals', () => {
    expect(named.map((app) => app.app)).toEqual(['GoodParts', 'Simple Rituals']);
  });

  it('leaves out the apps that keep nothing in the GoodParts account', () => {
    // BecomingOne and Shanks are anonymous-only; The Roster keeps its journal on the phone (goodparts-uxd).
    expect(unnamed.map((app) => app.app)).toEqual(['BecomingOne', 'Shanks Awareness Training', 'The Roster']);
    for (const app of unnamed) {
      expect(dialogMessage).not.toContain(app.app);
    }
  });

  it('claims another app only for what was saved to this account', () => {
    // Simple Rituals' shipped build keeps its data in Firebase, which delete_account never
    // reaches; only rows saved under this Supabase account cascade.
    for (const app of named.filter((a) => a.app !== 'GoodParts')) {
      expect(app.onlyWhatWasSavedToThisAccount).toBe(true);
      expect(clauseNaming(app.app)).toContain('saved to this account');
    }
  });

  it('says data an app keeps in its own storage is not affected, naming the app', () => {
    for (const app of named.filter((a) => a.keepsDataElsewhere)) {
      expect(dialogMessage).toContain(`Data ${app.app} keeps in its own storage is not affected; delete it in that app.`);
    }
  });

  it('is honest that backups outlive the delete, for as long as the policy says', () => {
    // The Consumer Health Data Privacy Policy: backup copies go no later than six months.
    expect(dialogMessage).toMatch(/backup copies are erased within six months/i);
  });

  it.each([true, false])('names the recipients a delete does not reach (signed in: %s)', (signedIn) => {
    // The Consumer Health Data Privacy Policy names these exceptions (GOO-868, GOO-878).
    const message = deleteAccountCopy(signedIn).dialogMessage;
    expect(message).toMatch(/payment and purchase records held by Stripe and the app stores are kept under their own terms/i);
    expect(message).toMatch(/error reports already sent to Sentry are kept until Sentry’s retention period ends/i);
  });

  it.each([true, false])('says the RevenueCat customer record is deleted, not kept (signed in: %s)', (signedIn) => {
    // GOO-883 / GOO-881: the deletion drain deletes the RevenueCat customer through the v2 API,
    // for an anonymous journal as for an account. It runs after the delete, not with it, so the
    // copy says "soon after" and promises no moment.
    const message = deleteAccountCopy(signedIn).dialogMessage;
    expect(message).toMatch(/Your RevenueCat customer record is deleted soon after/);
    expect(message).not.toMatch(/records (?:stay with|held by|are kept by) RevenueCat/i);
    expect(message).not.toMatch(/RevenueCat, Stripe/);
  });

  it('keeps the signed-out copy to the journal on this device without a backup promise', () => {
    // An anonymous session lives in one app's storage on one device, so no other app can
    // have written under it; naming them would describe data the user cannot have.
    const signedOut = deleteAccountCopy(false).dialogMessage;
    for (const app of accountDeletionScope.apps.filter((a) => a.app !== 'GoodParts')) {
      expect(signedOut).not.toContain(app.app);
    }
    expect(signedOut).not.toMatch(/backup copies/i);
  });
});

describe('deleteAccountCopy — subscriptions (GOO-867, GOO-891)', () => {
  // The deletion drain deletes the RevenueCat customer. That cancels a RevenueCat Billing (web)
  // subscription at once, and cancels nothing at Apple or Google: the store keeps billing, and
  // once the customer is gone the app can no longer show or manage the subscription. The only
  // moment to say so is before the user confirms. Same wording as the web policy pages.
  it.each([true, false])('says a store subscription survives and a web one does not (signedIn=%s)', (signedIn) => {
    const { dialogMessage } = deleteAccountCopy(signedIn);
    expect(dialogMessage).toMatch(
      /does not cancel an App Store or Google Play subscription; a web subscription is cancelled when the RevenueCat customer is deleted\./,
    );
    expect(dialogMessage).toMatch(/Cancel a store subscription first in the App Store or Google Play\./);
  });

  it.each([true, false])('no longer claims that no subscription is cancelled (signedIn=%s)', (signedIn) => {
    expect(deleteAccountCopy(signedIn).dialogMessage).not.toMatch(/does not cancel a subscription/i);
  });

  it('says "your account" only where there is one', () => {
    expect(deleteAccountCopy(true).dialogMessage).toMatch(/Deleting your account does not cancel/);
    expect(deleteAccountCopy(false).dialogMessage).toMatch(/Deleting your data does not cancel/);
  });
});

describe('deleteAccountCopy — Sign in with Apple (GOO-837)', () => {
  it('tells an iPhone Apple account that Apple will ask to confirm before anything is deleted', () => {
    const { dialogMessage } = deleteAccountCopy(true, { appleConfirm: true });
    expect(dialogMessage).toMatch(/Apple then asks you to confirm with your Apple ID/);
    expect(dialogMessage).toMatch(/stop using Sign in with Apple/);
    // The Apple step precedes the irreversibility line, which stays last.
    expect(dialogMessage.endsWith('It cannot be undone.')).toBe(true);
  });

  it('says nothing about Apple otherwise', () => {
    expect(deleteAccountCopy(true).dialogMessage).not.toMatch(/Apple ID/);
    expect(deleteAccountCopy(true, { appleConfirm: false }).dialogMessage).toBe(deleteAccountCopy(true).dialogMessage);
  });

  it('never adds the Apple step to the signed-out dialog', () => {
    // An anonymous journal has no Apple identity to revoke.
    expect(deleteAccountCopy(false, { appleConfirm: true }).dialogMessage).toBe(deleteAccountCopy(false).dialogMessage);
  });
});

// GRK-19 (Nick, 2026-10-10): the partial-deletion alert, word for word. "Nothing you wrote remains"
// is withdrawn: backups still hold typed entries, and a voice user's transcripts are what they wrote.
describe('the partial-deletion alert (GRK-19)', () => {
  it('signed in: says the account and what was in it are deleted, and what could not be confirmed', () => {
    const copy = deleteAccountCopy(true);
    expect(copy.partialTitle).toBe('Account deleted');
    expect(copy.partialMessage).toBe(
      'Your account is deleted, along with your entries, parts, the people you’ve mentioned and your insights. Some recordings or transcripts couldn’t be confirmed as removed. We’ve recorded them and will remove the ones we can.',
    );
  });

  it('signed out: names the journal, not an account', () => {
    const copy = deleteAccountCopy(false);
    expect(copy.partialTitle).toBe('Journal deleted');
    expect(copy.partialMessage).toBe(
      'Your entries, parts, the people you’ve mentioned and your insights are deleted. Some recordings or transcripts couldn’t be confirmed as removed. We’ve recorded them and will remove the ones we can.',
    );
  });

  // #986 review: with the residue uncounted, nothing proves the artifacts were recorded.
  it.each([
    [true, 'Your account is deleted, along with your entries, parts, the people you’ve mentioned and your insights. Some recordings or transcripts couldn’t be confirmed as removed.'],
    [false, 'Your entries, parts, the people you’ve mentioned and your insights are deleted. Some recordings or transcripts couldn’t be confirmed as removed.'],
  ])('drops the "recorded" sentence when the residue is unknown (signed in: %s)', (signedIn, expected) => {
    const copy = deleteAccountCopy(signedIn);
    expect(copy.partialUnrecordedMessage).toBe(expected);
    expect(partialDeletionMessage(copy, { providerCopiesUnconfirmed: false, residueKnown: false })).toBe(expected);
    expect(partialDeletionMessage(copy, { providerCopiesUnconfirmed: false, residueKnown: true })).toBe(copy.partialMessage);
  });

  it.each([true, false])('never claims nothing written remains (signed in: %s)', (signedIn) => {
    expect(deleteAccountCopy(signedIn).partialMessage).not.toMatch(/nothing you wrote/i);
  });
});

// GOO-1046: the account-level provider sentence. GRK-19 approved its wording on 2026-10-10, and Nick
// turned it on on 2026-10-11. "We’ll ask": the drain sends the requests after the alert shows, and
// an orphaned upload has no delete call at all.
describe('partialDeletionMessage', () => {
  const PROVIDER_SENTENCE =
    'Our transcription provider may still hold copies of some of your recordings or transcripts until its own retention period ends. We’ll ask it to delete them where we can.';

  it('is on', () => {
    expect(DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED).toBe(true);
  });

  // The default is the flag: the live alert carries the sentence only while a provider copy is unconfirmed.
  it.each([true, false])('by default appends it only when a provider copy is unconfirmed (signed in: %s)', (signedIn) => {
    const copy = deleteAccountCopy(signedIn);
    expect(partialDeletionMessage(copy, { providerCopiesUnconfirmed: true, residueKnown: true })).toBe(
      `${copy.partialMessage} ${PROVIDER_SENTENCE}`,
    );
    expect(partialDeletionMessage(copy, { providerCopiesUnconfirmed: false, residueKnown: true })).toBe(copy.partialMessage);
  });

  it.each([true, false])('shows the partial message alone with the flag off (signed in: %s)', (signedIn) => {
    const copy = deleteAccountCopy(signedIn);
    expect(partialDeletionMessage(copy, { providerCopiesUnconfirmed: true, residueKnown: true }, false)).toBe(copy.partialMessage);
  });

  it.each([true, false])('appends the provider sentence once approved, only when a copy is unconfirmed (signed in: %s)', (signedIn) => {
    const copy = deleteAccountCopy(signedIn);
    expect(partialDeletionMessage(copy, { providerCopiesUnconfirmed: true, residueKnown: true }, true)).toBe(
      `${copy.partialMessage} ${PROVIDER_SENTENCE}`,
    );
    expect(partialDeletionMessage(copy, { providerCopiesUnconfirmed: false, residueKnown: true }, true)).toBe(copy.partialMessage);
    expect(partialDeletionMessage(copy, { providerCopiesUnconfirmed: true, residueKnown: false }, true)).toBe(
      `${copy.partialUnrecordedMessage} ${PROVIDER_SENTENCE}`,
    );
  });
});
