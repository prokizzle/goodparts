import { readyToSeed, seedWhenLoaded, type SeedTriggerState } from '../onboardingSeedTrigger';

const ready: SeedTriggerState = { loadsApplied: 1, error: null };
const noLoadYet: SeedTriggerState = { loadsApplied: 0, error: null };
// A load applied its data while a newer load's failure still stands (`apply-keep-error`).
const appliedUnderError: SeedTriggerState = { loadsApplied: 1, error: 'offline' };

describe('readyToSeed', () => {
  it('needs both an applied load and no standing error', () => {
    expect(readyToSeed(ready)).toBe(true);
    expect(readyToSeed(noLoadYet)).toBe(false);
    expect(readyToSeed(appliedUnderError)).toBe(false);
    expect(readyToSeed({ loadsApplied: 0, error: 'offline' })).toBe(false);
  });
});

describe('seedWhenLoaded', () => {
  it('seeds immediately when the store is already ready', () => {
    const seed = jest.fn().mockResolvedValue(undefined);
    const subscribe = jest.fn();
    seedWhenLoaded({ getState: () => ready, subscribe, seed });
    expect(seed).toHaveBeenCalledTimes(1);
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('swallows a rejected seed so finishing onboarding is never blocked', async () => {
    const seed = jest.fn().mockRejectedValue(new Error('offline'));
    seedWhenLoaded({ getState: () => ready, subscribe: jest.fn(), seed });
    await Promise.resolve();
    expect(seed).toHaveBeenCalledTimes(1);
  });

  it('waits for a load to apply data, then seeds once and unsubscribes', () => {
    const seed = jest.fn().mockResolvedValue(undefined);
    const unsubscribe = jest.fn();
    let listener!: (state: SeedTriggerState) => void;
    const subscribe = jest.fn((cb: (state: SeedTriggerState) => void) => {
      listener = cb;
      return unsubscribe;
    });
    seedWhenLoaded({ getState: (): SeedTriggerState => noLoadYet, subscribe, seed });
    expect(seed).not.toHaveBeenCalled();

    // An overtaken load settling clears the spinner but writes no data: it must NOT release the
    // seed while the load that will populate the store is still in flight (GOO-523).
    listener(noLoadYet);
    expect(seed).not.toHaveBeenCalled();

    listener(ready);
    listener({ loadsApplied: 2, error: null }); // a later load must not seed twice
    expect(seed).toHaveBeenCalledTimes(1);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('holds while an applied snapshot sits under a newer load failure, and releases when it clears', () => {
    const seed = jest.fn().mockResolvedValue(undefined);
    let listener!: (state: SeedTriggerState) => void;
    seedWhenLoaded({
      getState: (): SeedTriggerState => appliedUnderError,
      subscribe: (cb) => {
        listener = cb;
        return jest.fn();
      },
      seed,
    });
    expect(seed).not.toHaveBeenCalled();

    listener(appliedUnderError);
    expect(seed).not.toHaveBeenCalled();

    listener({ loadsApplied: 2, error: null });
    expect(seed).toHaveBeenCalledTimes(1);
  });

  it('unsubscribes even when the listener fires synchronously during subscribe', () => {
    const seed = jest.fn().mockResolvedValue(undefined);
    const unsubscribe = jest.fn();
    seedWhenLoaded({
      getState: (): SeedTriggerState => noLoadYet,
      subscribe: (cb) => {
        cb(ready); // fires before `unsubscribe` is bound
        return unsubscribe;
      },
      seed,
    });
    expect(seed).toHaveBeenCalledTimes(1);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
