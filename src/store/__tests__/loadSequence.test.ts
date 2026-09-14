import { createLoadSequencer } from '../loadSequence';

describe('createLoadSequencer', () => {
  it('hands out increasing tickets', () => {
    const loads = createLoadSequencer();
    const first = loads.begin();
    const second = loads.begin();
    expect(second).toBeGreaterThan(first);
  });

  it('lets a lone load write and clear any error', () => {
    const loads = createLoadSequencer();
    expect(loads.claimSuccess(loads.begin())).toBe('apply');
  });

  it('skips an older load that succeeds after a newer one has written', () => {
    const loads = createLoadSequencer();
    const older = loads.begin();
    const newer = loads.begin();

    expect(loads.claimSuccess(newer)).toBe('apply');
    // Started before the merge committed, settled after the reload that shows it: writing now
    // would take the reclaimed journal off the screen again.
    expect(loads.claimSuccess(older)).toBe('skip');
  });

  it('lets a newer load write after an older one has', () => {
    const loads = createLoadSequencer();
    const older = loads.begin();
    const newer = loads.begin();

    expect(loads.claimSuccess(older)).toBe('apply');
    expect(loads.claimSuccess(newer)).toBe('apply');
  });

  it('orders interleaved loads by when they started, not when they settled', () => {
    const loads = createLoadSequencer();
    const one = loads.begin();
    const two = loads.begin();
    const three = loads.begin();

    expect(loads.claimSuccess(two)).toBe('apply');
    expect(loads.claimSuccess(one)).toBe('skip');
    expect(loads.claimSuccess(three)).toBe('apply');
  });

  it('lets an older success show its journal after a newer failure, but keeps that error', () => {
    const loads = createLoadSequencer();
    const older = loads.begin();
    const newer = loads.begin();

    // The newer load (say, the reload after a merge) fails, and its error is shown…
    expect(loads.mayWriteFailure(newer)).toBe(true);
    // …then the older load's journal arrives. It goes on screen rather than leaving an error over
    // an empty feed, but the error stays: it is what makes the foreground load retry reload the
    // journal the newer load was meant to show.
    expect(loads.claimSuccess(older)).toBe('apply-keep-error');
  });

  it('clears the error once a load at least as new as the failure succeeds', () => {
    const loads = createLoadSequencer();
    const failed = loads.begin();
    const later = loads.begin();

    loads.mayWriteFailure(failed);
    expect(loads.claimSuccess(later)).toBe('apply');
  });

  it('does not let an older failure paint an error over a newer journal', () => {
    const loads = createLoadSequencer();
    const older = loads.begin();
    const newer = loads.begin();

    expect(loads.claimSuccess(newer)).toBe('apply');
    expect(loads.mayWriteFailure(older)).toBe(false);
  });

  it('remembers the newest failure when an older one settles after it', () => {
    const loads = createLoadSequencer();
    const one = loads.begin();
    const two = loads.begin();
    const three = loads.begin();

    loads.mayWriteFailure(three);
    expect(loads.mayWriteFailure(two)).toBe(true);
    // Load three's failure is still the newest, so a success from one or two keeps it standing.
    expect(loads.claimSuccess(one)).toBe('apply-keep-error');
  });

  it('moves the applied mark on data, never on a failure', () => {
    const loads = createLoadSequencer();
    const one = loads.begin();
    const two = loads.begin();
    const before = loads.appliedMark();

    loads.mayWriteFailure(two);
    expect(loads.appliedMark()).toBe(before);

    loads.claimSuccess(one);
    expect(loads.appliedMark()).not.toBe(before);
  });
});
