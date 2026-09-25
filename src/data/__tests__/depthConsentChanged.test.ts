import { notifyDepthConsentChanged, subscribeDepthConsentChanged, type DepthConsentChange } from '../depthConsentChanged';

// GOO-609: the go-deeper row tells the Visit's entry and screen about a consent it just wrote, so
// a revoke hides the Visit and a grant offers it without a reload. The signal is module-level, so
// every test unsubscribes.

const REVOKED: DepthConsentChange = Object.freeze({ partId: 'part-1', status: 'revoked' });

const unsubscribes: (() => void)[] = [];

function subscribe(listener: (change: DepthConsentChange) => void): () => void {
  const unsubscribe = subscribeDepthConsentChanged(listener);
  unsubscribes.push(unsubscribe);
  return unsubscribe;
}

afterEach(() => {
  unsubscribes.splice(0).forEach((unsubscribe) => unsubscribe());
});

describe('the consent-changed signal', () => {
  it('hands the change to every subscriber', () => {
    const first = jest.fn();
    const second = jest.fn();
    subscribe(first);
    subscribe(second);

    notifyDepthConsentChanged(REVOKED);

    expect(first.mock.calls).toEqual([[REVOKED]]);
    expect(second.mock.calls).toEqual([[REVOKED]]);
    expect(first.mock.calls[0][0]).toBe(REVOKED);
  });

  it('stops telling a subscriber once it unsubscribes, and only that one', () => {
    const gone = jest.fn();
    const staying = jest.fn();
    const unsubscribe = subscribe(gone);
    subscribe(staying);

    unsubscribe();
    notifyDepthConsentChanged(REVOKED);

    expect(gone).not.toHaveBeenCalled();
    expect(staying.mock.calls).toEqual([[REVOKED]]);
  });

  it('does nothing with no subscribers', () => {
    expect(() => notifyDepthConsentChanged(REVOKED)).not.toThrow();
  });
});
