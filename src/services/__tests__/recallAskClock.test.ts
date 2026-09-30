import { markAsked, readLastAskedAt, resetRecallClock, restoreLastAskedAt } from '../recallAskClock';

// GOO-788: the cooldown's clock lives in module memory, so it outlives the ask screen.

beforeEach(resetRecallClock);

describe('recallAskClock', () => {
  it('starts empty, marks an ask, and resets', () => {
    expect(readLastAskedAt()).toBeNull();
    expect(markAsked(100)).toBeNull();
    expect(readLastAskedAt()).toBe(100);
    expect(markAsked(200)).toBe(100);
    resetRecallClock();
    expect(readLastAskedAt()).toBeNull();
  });

  it('restores the previous ask only while the marked one is still the latest', () => {
    markAsked(100);
    const previous = markAsked(200);
    restoreLastAskedAt(200, previous);
    expect(readLastAskedAt()).toBe(100);

    const before = markAsked(300);
    markAsked(400);
    restoreLastAskedAt(300, before);
    expect(readLastAskedAt()).toBe(400);
  });
});
