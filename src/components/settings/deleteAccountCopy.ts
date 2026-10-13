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
  /** Confirmation dialog body — must enumerate what is destroyed, in every app. */
  dialogMessage: string;
  /** Label on the destructive button in the dialog. */
  confirmLabel: string;
  /** Heading shown when the delete fails. */
  failureTitle: string;
  /** Heading shown when the records went but an artifact could not be confirmed removed. */
  partialTitle: string;
  /**
   * Body shown in that case.
   *
   * The deletion DID happen — the account and every row are gone — so this must not read as
   * a failure. What it must not do either is claim an artifact is gone when nothing confirmed
   * it. It names the residue, says it is recorded server-side for erasure, and stops there:
   * promising a completion time would be inventing one.
   *
   * Deliberately says "recordings or transcripts", not "voice recordings". The residue is not
   * only the audio bucket: delete_account also registers the remote transcript ids that
   * outlived their entries, and a message naming only recordings would report provider-held
   * data as fully deleted when it is not. The copy does not distinguish WHICH kind is
   * outstanding, because the user's question is "is anything of mine still out there", and the
   * answer is the same either way.
   */
  partialMessage: string;
  /**
   * The partial message without its last sentence, for a deletion whose residue the server could
   * not count (`DeletionOutcome.residueKnown` false: the legacy fallback, or a count nobody
   * fetched). Nothing then proves the artifacts were recorded, so the body does not say so
   * (#986 review). A subset of the approved GRK-19 text, not new copy.
   */
  partialUnrecordedMessage: string;
  /**
   * Body shown when the delete fails.
   *
   * Varies with the same flag as everything else, because telling someone who just confirmed
   * "Delete My Data" that we could not delete their *account* names a thing they do not
   * believe they have, at the moment they are least inclined to be charitable about it.
   */
  failureMessage: string;
}

export interface DeleteAccountCopyOptions {
  /**
   * The account has Sign in with Apple and this is an iPhone: confirming opens Apple's sheet, so
   * Apple can be told to stop the sign-in before anything is deleted (GOO-837). Saying so up front
   * keeps a second, unexplained confirmation from looking like something went wrong.
   */
  appleConfirm?: boolean;
}

/**
 * GOO-1046: Nick approved the sentence's wording on 2026-10-10 (GRK-19) and turned it on on
 * 2026-10-11. Set false to hide it again; the partial message is unchanged either way.
 */
export const DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED = true;

/**
 * The account-level provider sentence, as approved in GRK-19 (option A): appended to the partial
 * message, unchanged, only while the server reports a transcription-provider copy whose erase is
 * not confirmed. "We’ll ask", not "We’ve asked": the drain sends the provider requests after the
 * alert shows, and an orphaned upload has no delete call (it expires on its own).
 */
const PROVIDER_COPY_SENTENCE =
  'Our transcription provider may still hold copies of some of your recordings or transcripts until its own retention period ends. We’ll ask it to delete them where we can.';

/** What the partial-deletion alert reads from the deletion (DeletionOutcome). */
export interface PartialDeletionFacts {
  readonly providerCopiesUnconfirmed: boolean;
  readonly residueKnown: boolean;
}

/**
 * The partial-deletion alert's body: the partial message (without its "recorded" sentence when the
 * residue is unknown), and the provider sentence when a provider copy is unconfirmed and the
 * sentence is approved.
 */
export function partialDeletionMessage(
  copy: DeleteAccountCopy,
  deletion: PartialDeletionFacts,
  reviewed: boolean = DELETE_ACCOUNT_PROVIDER_COPY_REVIEWED,
): string {
  const base = deletion.residueKnown ? copy.partialMessage : copy.partialUnrecordedMessage;
  return reviewed && deletion.providerCopiesUnconfirmed ? `${base} ${PROVIDER_COPY_SENTENCE}` : base;
}

/** The partial message's two shared sentences (GRK-19). */
const UNCONFIRMED_SENTENCE = 'Some recordings or transcripts couldn’t be confirmed as removed.';
const RECORDED_SENTENCE = 'We’ve recorded them and will remove the ones we can.';
const SIGNED_IN_PARTIAL_LEAD =
  'Your account is deleted, along with your entries, parts, the people you’ve mentioned and your insights.';
const SIGNED_OUT_PARTIAL_LEAD = 'Your entries, parts, the people you’ve mentioned and your insights are deleted.';

const APPLE_CONFIRM_SENTENCE =
  'Apple then asks you to confirm with your Apple ID, so GoodParts can stop using Sign in with Apple before anything is deleted.';
const UNDONE_SENTENCE = 'It cannot be undone.';

/** Puts the Apple step just before the closing irreversibility line. */
function withAppleStep(message: string): string {
  return `${message.slice(0, -UNDONE_SENTENCE.length)}${APPLE_CONFIRM_SENTENCE} ${UNDONE_SENTENCE}`;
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
 *
 * The signed-in message names every app, not only GoodParts (GOO-849), and claims each other
 * app only for what was saved to this account. delete_account deletes the Supabase auth user
 * and every row under it cascades, so BecomingOne's and Simple Rituals' data goes when it was
 * saved to this account. Shanks Awareness Training keeps its reflections and meditation history
 * only on the phone and never writes them to the account (SAT-135), so the message says where
 * they are instead of claiming the delete takes them. The shipped BecomingOne and Simple
 * Rituals builds keep their data in Firebase, which the delete never reaches, so the message
 * says data those apps keep in their own storage is not affected: promising more than the
 * button does is as misleading as promising less. The apps, their nouns and that qualifier
 * come from backend/supabase/manifests/account-deletion-scope.json (generated into src/data/),
 * and the test fails when an app there is missing here. The signed-out message stays with the
 * journal: an anonymous session lives in this app's storage on this device, so no other app
 * can have written under it.
 *
 * The signed-in message says backups outlive the delete, for the six months the Consumer
 * Health Data Privacy Policy allows. The signed-out message stays short and makes no
 * retention claim either way; the policies' six-month backup window applies to anonymous
 * data too, since it lives in the same database.
 *
 * Both messages say the RevenueCat customer record is deleted (GOO-883, GOO-881), and that
 * Stripe and the app stores keep their payment and purchase records under their own terms. The
 * delete registers the customer with the worker's deletion drain, which erases it after the
 * account is gone and retries a failure, so the copy says "soon after" rather than naming a
 * time. An anonymous journal has a RevenueCat customer too, so the signed-out message says it
 * as well.
 *
 * Deleting that customer cancels a RevenueCat Billing (web) subscription at once, and nothing at
 * Apple or Google: the store keeps billing, and the app can no longer show or manage the
 * subscription. So both messages say a store subscription survives the delete and has to be
 * cancelled first, and that a web one does not (GOO-891, correcting GOO-867's "deleting does not
 * cancel a subscription"). The sentence is the one the web policy pages use.
 */
export function deleteAccountCopy(signedIn: boolean, options: DeleteAccountCopyOptions = {}): DeleteAccountCopy {
  if (signedIn) {
    const copy = signedInCopy();
    return options.appleConfirm ? { ...copy, dialogMessage: withAppleStep(copy.dialogMessage) } : copy;
  }
  return signedOutCopy();
}

function signedInCopy(): DeleteAccountCopy {
  return {
    rowTitle: 'Delete My Account and Data',
    dialogTitle: 'Delete your account and data?',
    dialogMessage:
      'This permanently deletes your Feeling Mindful account and everything saved to it: your GoodParts entries, parts, the people you have mentioned, and your insights; any reflections and meditation history saved to this account in BecomingOne; and any rituals and completion history saved to this account in Simple Rituals. Shanks Awareness Training keeps your reflections and meditation history only on your phone, so they are not part of your account. Data those apps keep in their own storage is not affected; delete it in that app. Backup copies are erased within six months. Your RevenueCat customer record is deleted soon after; payment and purchase records held by Stripe and the app stores are kept under their own terms, and error reports already sent to Sentry are kept until Sentry’s retention period ends. Deleting your account does not cancel an App Store or Google Play subscription; a web subscription is cancelled when the RevenueCat customer is deleted. Cancel a store subscription first in the App Store or Google Play. It cannot be undone.',
    confirmLabel: 'Delete Everything',
    partialTitle: 'Account deleted',
    partialMessage: `${SIGNED_IN_PARTIAL_LEAD} ${UNCONFIRMED_SENTENCE} ${RECORDED_SENTENCE}`,
    partialUnrecordedMessage: `${SIGNED_IN_PARTIAL_LEAD} ${UNCONFIRMED_SENTENCE}`,
    failureTitle: 'Delete failed',
    failureMessage: 'We could not delete your account. Please try again.',
  };
}

function signedOutCopy(): DeleteAccountCopy {
  return {
    rowTitle: 'Delete My Data',
    dialogTitle: 'Delete your data?',
    dialogMessage:
      'You are not signed in, so there is no account to delete. This device still has a journal stored for it, and this permanently deletes those entries, parts, the people you have mentioned, and your insights. Your RevenueCat customer record is deleted soon after; payment and purchase records held by Stripe and the app stores are kept under their own terms, and error reports already sent to Sentry are kept until Sentry’s retention period ends. Deleting your data does not cancel an App Store or Google Play subscription; a web subscription is cancelled when the RevenueCat customer is deleted. Cancel a store subscription first in the App Store or Google Play. It cannot be undone.',
    confirmLabel: 'Delete Everything',
    partialTitle: 'Journal deleted',
    partialMessage: `${SIGNED_OUT_PARTIAL_LEAD} ${UNCONFIRMED_SENTENCE} ${RECORDED_SENTENCE}`,
    partialUnrecordedMessage: `${SIGNED_OUT_PARTIAL_LEAD} ${UNCONFIRMED_SENTENCE}`,
    failureTitle: 'Delete failed',
    failureMessage: 'We could not delete your data. Please try again.',
  };
}
