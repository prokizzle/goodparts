import { supabase } from './config';
import { withExpectedCaller } from './expectedCaller';
import { flushAndResetPostHog } from '../services/posthog';
import { summarizeDeletion, type DeletionOutcome } from '../services/audioPurgeOutcome';
import { purgeOwnAudio } from './accountAudioPurge';
import { forgetOnboarding } from '../services/onboardingReset';
import { clearTrialNotices } from '../services/trialNotices';

/** PostgREST's answer for a function signature the database does not have. */
const NO_SUCH_SIGNATURE = 'PGRST202';

/** Permanently delete the user's account and their data. Audio is purged first, from the
 *  client, because Storage cannot be reached from the RPC (see purgeOwnAudio). The
 *  delete_account RPC then removes the caller's auth.users row; every user-owned table is
 *  ON DELETE CASCADE and the FK-less llm_calls is purged explicitly, so the rest goes with
 *  it. Then sign out locally — the caller's next bootstrap creates a fresh anonymous user, so
 *  the app keeps working as a new, empty account. The auth adapter supplies claim cleanup and
 *  sign-out because those operations share its live session state. */
/** Thrown by deleteAccount when the session no longer holds the account the caller confirmed. */
export class AccountSessionChangedError extends Error {
  constructor() {
    super('The session no longer holds the account confirmed for deletion');
    this.name = 'AccountSessionChangedError';
  }
}

/**
 * `expected` is the account the user confirmed deleting (GOO-525): its uid, and whether it was an
 * anonymous session. When given, a session that now holds another account, or the same uid after
 * linkIdentity upgraded it in place, is refused before anything is touched. The audio purge, the
 * claim erasure and the RPC all act on the session read here, and delete_account is pinned to it.
 */
export async function deleteAccount(
  expected: { uid: string; anonymous: boolean } | undefined,
  eraseClaims: (uid: string | null) => Promise<{ artifacts: number; known: boolean }>,
  signOut: () => Promise<void>,
): Promise<DeletionOutcome> {
  // Before the RPC, not after: the JWT is invalid once the account is gone, so this is the
  // last moment the user has permission to touch their own bucket prefix.
  //
  // getSession, not getUser: getUser makes a network round-trip that can fail independently
  // of everything else here, and a failure there would silently skip the purge while the
  // delete below still succeeded — audio surviving an account deletion the UI just promised
  // would remove it. getSession reads the local session, so the only way to miss the uid is
  // to genuinely not have one.
  const { data: sessionData } = await supabase.auth.getSession();
  const sessionUser = sessionData?.session?.user;
  const uid = sessionUser?.id;
  // Refuse to go further without a captured uid, rather than deleting whatever account the
  // session happens to hold by the time the RPC lands. withExpectedCaller sends no header for
  // a null uid — by design, so installs on older bundles keep working — which means an
  // unpinned delete_account would act on a session established between this read and the
  // request. There is nothing to delete without a session anyway, so refusing costs nothing
  // and removes the one path where this destructive RPC runs unpinned.
  if (!uid) throw new Error('No account session to delete');
  if (expected && (uid !== expected.uid || (sessionUser?.is_anonymous === true) !== expected.anonymous)) {
    throw new AccountSessionChangedError();
  }
  const purge = await purgeOwnAudio(uid);

  // Erase the journals written before signing in that were owed to THIS account (GOO-580).
  // Before the RPC below, for the same reason as the audio purge: the tokens authorise it,
  // but the caller still needs a session to present them under. The server's claim row carries
  // only anon_user_id, so the device is the only party that knows which anonymous accounts
  // were destined here; leaving them behind strands that journal on the server forever, owned
  // by a uid no session will ever hold again.
  //
  // Best-effort, deliberately: a user who asked to be deleted must not be blocked because a
  // stale token or a dropped connection got in the way. The server treats unknown, consumed
  // and expired tokens as no-ops for the same reason.
  const claimed = await eraseClaims(uid).catch(() => ({
    artifacts: 0,
    known: false,
  }));

  // Send what PostHog still holds for this account, then drop the identity, before the account
  // goes (GOO-867). The deletion registers the PostHog person for the worker to erase; an event
  // flushed or captured under the old analytics id afterwards would recreate it. Bounded at two
  // seconds and never throws, so analytics cannot hold up a deletion. If the RPC below fails,
  // the provider re-identifies on the next session change; until then events stay anonymous.
  await flushAndResetPostHog();

  // Pinned to the uid everything above was done under. The audio purge and the claim erasure
  // are both awaited first, and a session change during that window would otherwise have this
  // call delete the NEW session's account while leaving the captured one's data behind.
  //
  // GOO-1046: the form that also answers the transcription provider's copies. A database without
  // it (the migration and the OTA ship apart) answers PGRST202, which nothing committed, so the
  // no-argument form is sent instead, as builds before GOO-1046 did.
  const withProviders = await withExpectedCaller(supabase.rpc('delete_account', { p_with_providers: true }), uid);
  const { data: answer, error } =
    withProviders.error?.code === NO_SUCH_SIGNATURE
      ? await withExpectedCaller(supabase.rpc('delete_account'), uid)
      : withProviders;
  if (error) throw error;
  // The RPC returns the count of artifacts it registered for the drain and could not erase
  // itself (the new form: that count beside the provider statuses). Deploys are independent (see the root CLAUDE.md), so this bundle can be talking
  // to a server whose delete_account still returns void — that arrives as null.
  //
  // A null is UNKNOWN, not zero. That server has no deletion_register and no drain, so its
  // residue is not swept by anything; reporting a confirmed-complete deletion against it
  // would be the same false success this whole field exists to prevent. Those installs now
  // see the partial-deletion copy, which is what is actually true for them.

  // The account is gone server-side now; local sign-out is best-effort cleanup — a
  // failure here must NOT surface as "delete failed" and make the user retry a
  // deletion that already succeeded. The stale/invalid session is replaced by a
  // fresh anonymous one on the next bootstrap regardless.
  await signOut().catch(() => {});
  // Onboarding goes with the account: its saved step (GOO-1108), and its finished flag, answers
  // and first-completion handoff (goodparts-auq), so the app reopens on onboarding. Best-effort,
  // like the sign-out: the account is already gone. It never rejects.
  await forgetOnboarding();
  // So do the trial notices' shown flags, kept under this uid (GOO-1151). It never rejects.
  await clearTrialNotices(uid);
  // The residue math lives in summarizeDeletion, which is covered (GOO-550).
  return summarizeDeletion({ audio: purge, residue: answer, claimed });
}
