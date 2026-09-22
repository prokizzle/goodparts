import { UNBOUND_CLAIM_DESTINATION } from '../pendingClaimRedemption';
import { claimTokensToErase } from '../claimsToErase';
import type { PendingMergeClaim } from '../pendingMergeClaims';

const claim = (over: Partial<PendingMergeClaim>): PendingMergeClaim => ({
  token: 't',
  sourceUid: 'anon',
  destination: 'me',
  mintedAt: 0,
  ...over,
});

const ME = 'a1111111-1111-1111-1111-111111111111';
const SOMEONE_ELSE = 'b2222222-2222-2222-2222-222222222222';

it('presents a claim bound to the account being deleted', () => {
  expect(claimTokensToErase([claim({ token: 'mine', destination: ME })], ME)).toEqual(['mine']);
});

it('never presents an unbound claim, whose destination was never recorded', () => {
  // Tempting to read an unbound claim on this device as belonging to the sign-in that produced
  // this account, since the mint precedes the switch. That does not hold: the claim contract
  // lets the FIRST permanent session redeem an unbound token, so a stale one from an earlier
  // interrupted sign-in can still be here when an unrelated account is deleted — and this path
  // deletes, so the wrong guess is unrecoverable.
  expect(
    claimTokensToErase([claim({ token: 'midflight', destination: UNBOUND_CLAIM_DESTINATION })], ME),
  ).toEqual([]);
});

it("never presents another account's claim", () => {
  // This path is authorised by possession of the token alone. Including a claim bound
  // elsewhere would let one account erase another's pre-sign-in journal.
  expect(claimTokensToErase([claim({ token: 'theirs', destination: SOMEONE_ELSE })], ME)).toEqual(
    [],
  );
});

it('presents nothing when there is no session to attribute claims to', () => {
  expect(claimTokensToErase([claim({ token: 'mine', destination: ME })], null)).toEqual([]);
});

it('keeps every qualifying token when several are pending', () => {
  expect(
    claimTokensToErase(
      [
        claim({ token: 'a', destination: ME }),
        claim({ token: 'b', destination: UNBOUND_CLAIM_DESTINATION }),
        claim({ token: 'c', destination: SOMEONE_ELSE }),
      ],
      ME,
    ),
  ).toEqual(['a']);
});
