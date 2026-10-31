import { returnToStart, type StartRouter } from '../returnToStart';

function fakeRouter(canDismiss: boolean): StartRouter & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    canDismiss: () => canDismiss,
    dismissAll: () => calls.push('dismissAll'),
    replace: (href) => calls.push(`replace ${href}`),
  };
}

describe('returnToStart', () => {
  it('clears the screens under the current one before opening the start, so Back cannot reach the journal (goodparts-auq)', () => {
    const router = fakeRouter(true);
    returnToStart(router);
    expect(router.calls).toEqual(['dismissAll', 'replace /']);
  });

  it('only replaces when nothing is underneath', () => {
    const router = fakeRouter(false);
    returnToStart(router);
    expect(router.calls).toEqual(['replace /']);
  });
});
