import type { Account } from '../../services/accountAuth';
import { deleteAccountCopy } from './deleteAccountCopy';

/**
 * What the two account rows at the bottom of Settings show and allow (GOO-525).
 *
 * The screen's `account` starts at the SIGNED_OUT placeholder while getAccount() is in flight,
 * and becomes identity-unknown when the server could not be reached. Neither is an answer about
 * the account, so neither may drive an action that assumes one:
 * - "Sign in" offered to a signed-in user fails in linkIdentity and then shows the
 *   anonymous-data warning, whose copy is false for that session.
 * - The delete row confirmed against the placeholder shows the "you are not signed in"
 *   dialog to a signed-in user, whose permanent account the delete would then remove.
 *
 * Lives in a `.ts` so the rules sit under the coverage gate rather than inside the component.
 */

export type AuthRowAction = 'sign-in' | 'sign-out';

export interface AuthRowState {
  title: string;
  subtitle: string | undefined;
  destructive: boolean;
  /** What a tap does; null leaves the row inert. */
  action: AuthRowAction | null;
}

export function authRowState(account: Account, resolved: boolean): AuthRowState {
  if (!resolved) return { title: 'Account', subtitle: 'Checking…', destructive: false, action: null };
  // A local session that says "linked" can always sign out, even unverified: sign-out drops the
  // session on this device and needs no answer from the server.
  if (account.signedIn) {
    return {
      title: 'Sign out',
      subtitle: account.name ?? account.provider ?? undefined,
      destructive: true,
      action: 'sign-out',
    };
  }
  if (account.identityUnknown) {
    return {
      title: 'Check sign-in',
      subtitle: 'We couldn’t confirm your sign-in. Check your connection and reopen Settings.',
      destructive: false,
      action: null,
    };
  }
  return { title: 'Sign in', subtitle: 'Save your parts to an account', destructive: false, action: 'sign-in' };
}

export interface DeleteRowState {
  title: string;
  subtitle: string | undefined;
  enabled: boolean;
}

/** `blockedReason` is accountDeleteBlockedReason(account), passed in to keep this module pure. */
export function deleteRowState(account: Account, resolved: boolean, blockedReason: string | null): DeleteRowState {
  // Unresolved takes the signed-in title, as the static config does: the placeholder's
  // signed-out wording would be a guess.
  if (!resolved) {
    return { title: deleteAccountCopy(true).rowTitle, subtitle: 'Checking your account…', enabled: false };
  }
  return {
    title: deleteAccountCopy(account.signedIn).rowTitle,
    subtitle: blockedReason ?? undefined,
    enabled: blockedReason === null,
  };
}
