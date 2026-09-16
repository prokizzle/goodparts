import {
  MERGE_CLAIM_CONSUMED_PROOF_MS,
  decideClaimNotice,
  outcomeForFailure,
  reloadOwedAfter,
  type PendingClaimOutcome,
} from '../mergeClaimOutcome';
import { createMergeClaimRetry } from '../mergeClaimRetry';
import { createMergeClaimTokenLedger } from '../mergeClaimTokenLedger';
import { mergedTakeOwnerFor } from '../mergedTakeOwners';

const minted = 1_000_000;
/** Past the proof window, so a mint time alone cannot mark the claim consumed. */
const late = minted + MERGE_CLAIM_CONSUMED_PROOF_MS + 60_000;

/** A clear whose delete did not persist: it settles, and the token stays stored. */
const lostClear = async (): Promise<void> => {};

describe('createMergeClaimTokenLedger', () => {
  it('knows nothing about a token it was never told about', () => {
    const ledger = createMergeClaimTokenLedger();

    expect(ledger.evidenceFor('token-a', minted)).toStrictEqual({
      settledBefore: false,
      consumed: false,
    });
  });

  it('proves a claim_not_found consumed only inside the window after its own mint', () => {
    const ledger = createMergeClaimTokenLedger();
    ledger.recordMint('token-a', minted, 'anon-a');

    expect(ledger.evidenceFor('token-a', minted + 60_000).consumed).toBe(true);
    expect(ledger.evidenceFor('token-a', late).consumed).toBe(false);
    expect(ledger.evidenceFor('token-b', minted + 60_000).consumed).toBe(false);
  });

  it('remembers a settled token, and only that token', async () => {
    const ledger = createMergeClaimTokenLedger();
    await ledger.settleAndClear('token-a', lostClear);

    expect(ledger.evidenceFor('token-a', late).settledBefore).toBe(true);
    expect(ledger.evidenceFor('token-b', late).settledBefore).toBe(false);
  });

  it('records the settlement before the clear starts, and waits for the clear', async () => {
    // auth.ts clears only through this, so a settlement cannot be cleared without being recorded.
    const ledger = createMergeClaimTokenLedger();
    const seenByClear: boolean[] = [];
    let finishClear: () => void = () => {};
    const clear = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          seenByClear.push(ledger.evidenceFor('token-a', late).settledBefore === true);
          finishClear = resolve;
        }),
    );

    let settled = false;
    const settling = ledger.settleAndClear('token-a', clear).then(() => {
      settled = true;
    });
    await Promise.resolve();

    expect(clear).toHaveBeenCalledTimes(1);
    expect(seenByClear).toEqual([true]);
    expect(settled).toBe(false);

    finishClear();
    await settling;

    expect(settled).toBe(true);
  });
});

describe('the mint a ledger keeps for re-owning takes (GOO-526)', () => {
  it('has no mint for a token this process did not mint', () => {
    const ledger = createMergeClaimTokenLedger();

    expect(ledger.mintFor('token-a')).toBeNull();
  });

  it('keeps the mint time and the anonymous source, with no request sent yet', () => {
    const ledger = createMergeClaimTokenLedger();
    ledger.recordMint('token-a', minted, 'anon-a');

    expect(ledger.mintFor('token-a')).toStrictEqual({
      startedAt: minted,
      sourceUid: 'anon-a',
      sentTo: [],
    });
  });

  it('records each destination a request for the token named, once each', () => {
    const ledger = createMergeClaimTokenLedger();
    ledger.recordMint('token-a', minted, 'anon-a');
    ledger.recordSentDestination('token-a', 'perm-b');
    ledger.recordSentDestination('token-a', 'perm-b');
    ledger.recordSentDestination('token-a', 'perm-c');

    expect(ledger.mintFor('token-a')?.sentTo).toStrictEqual(['perm-b', 'perm-c']);
  });

  it('records no destination for a token it did not mint', () => {
    const ledger = createMergeClaimTokenLedger();
    ledger.recordMint('token-a', minted, 'anon-a');
    ledger.recordSentDestination('token-b', 'perm-b');

    expect(ledger.mintFor('token-b')).toBeNull();
    expect(ledger.mintFor('token-a')?.sentTo).toStrictEqual([]);
  });

  it('re-owns takes after a consumed claim only while every request named the one destination', () => {
    // Driven the way auth.ts drives it: the redeem records its destination before the request, and a
    // refusal reads the evidence and the mint back.
    const ledger = createMergeClaimTokenLedger();
    ledger.recordMint('token-a', minted, 'anon-a');
    ledger.recordSentDestination('token-a', 'perm-b');
    const proofFor = () => ({
      outcome: outcomeForFailure('claim_not_found', ledger.evidenceFor('token-a', minted + 60_000)),
      destinationUid: 'perm-b',
      mintedHere: ledger.mintFor('token-a'),
      originSourceUid: null,
    });

    expect(mergedTakeOwnerFor(proofFor())).toStrictEqual({
      kind: 'restamp',
      owner: { from: 'anon-a', to: 'perm-b' },
    });

    ledger.recordSentDestination('token-a', 'perm-c');

    expect(mergedTakeOwnerFor(proofFor())).toStrictEqual({
      kind: 'skip',
      reason: 'destination-unproven',
    });
  });

  it('re-owns nothing after a claim_not_found its mint time cannot prove consumed', () => {
    const ledger = createMergeClaimTokenLedger();
    ledger.recordMint('token-a', minted, 'anon-a');
    ledger.recordSentDestination('token-a', 'perm-b');

    expect(
      mergedTakeOwnerFor({
        outcome: outcomeForFailure('claim_not_found', ledger.evidenceFor('token-a', late)),
        destinationUid: 'perm-b',
        mintedHere: ledger.mintFor('token-a'),
        originSourceUid: 'anon-a',
      }),
    ).toStrictEqual({ kind: 'skip', reason: 'not-proven' });
  });
});

describe('a refusal after a redemption whose clear did not persist', () => {
  it('is a repeat, which still owes its reload and shows no notice', async () => {
    // The redemption succeeded and was settled, the best-effort clear failed, and the same token
    // was redeemed again after the proof window.
    const ledger = createMergeClaimTokenLedger();
    ledger.recordMint('token-a', minted, 'anon-a');
    await ledger.settleAndClear('token-a', lostClear);

    const outcome = outcomeForFailure('claim_not_found', ledger.evidenceFor('token-a', late));

    expect(outcome).toStrictEqual({ kind: 'spent', reason: 'claim_not_found', repeat: true });
    expect(reloadOwedAfter(outcome)).toBe(true);
    expect(
      decideClaimNotice(null, { uid: 'user-b', outcome, fresh: true, loadLanded: true }),
    ).toEqual({ owed: null, publish: null });
  });

  it('would show a notice over rows that moved if the redemption went unrecorded', () => {
    // The defect the ledger closes: nothing tells this refusal from an expired claim.
    const ledger = createMergeClaimTokenLedger();
    ledger.recordMint('token-a', minted, 'anon-a');

    const outcome = outcomeForFailure('claim_not_found', ledger.evidenceFor('token-a', late));

    expect(
      decideClaimNotice(null, { uid: 'user-b', outcome, fresh: true, loadLanded: true }).publish,
    ).toBe('claim_not_found');
  });

  it('shows nothing through the retry, which reloads both times', async () => {
    // The redeem is faked the way auth.ts drives the ledger: settle and clear a success, and read
    // the evidence for a refusal. The clear is lost, so the second redemption finds the token.
    const ledger = createMergeClaimTokenLedger();
    let redemptions = 0;
    const redeem = jest.fn(async (): Promise<PendingClaimOutcome> => {
      redemptions += 1;
      if (redemptions === 1) {
        await ledger.settleAndClear('token-a', lostClear);
        return { kind: 'merged' };
      }
      return outcomeForFailure('claim_not_found', ledger.evidenceFor('token-a', late));
    });
    const reload = jest.fn(async () => true);
    const onClaimNotice = jest.fn();
    const retry = createMergeClaimRetry({
      captureScope: () => ({ uid: 'user-b', isCurrent: () => true }),
      currentUid: () => 'user-b',
      redeem,
      reload,
      isForeground: () => true,
      onClaimNotice,
      schedule: () => () => {},
    });

    await expect(retry.run()).resolves.toBe('reloaded');
    await expect(retry.run()).resolves.toBe('reloaded');

    expect(redeem).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledTimes(2);
    expect(onClaimNotice).not.toHaveBeenCalled();
  });
});
