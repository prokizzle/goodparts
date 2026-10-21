/**
 * The root layout's foreground retry (journalForegroundRetry.ts): loadAll for a failed load with a
 * session, initialize() after a bootstrap that heard nothing back, with or without a uid (GOO-1160).
 */
import { createForegroundReload } from '../foregroundReload';
import { journalForegroundRetry, type JournalRetryState } from '../journalForegroundRetry';

function setup(initial: JournalRetryState, unreachable: boolean) {
  let state = { ...initial };
  const initialize = jest.fn(async () => {
    state = { error: null, uid: 'user-1', isLoading: false };
  });
  const loadAll = jest.fn(async () => {
    state = { ...state, error: null };
  });
  const deps = journalForegroundRetry({
    getState: () => state,
    lastBootstrapUnreachable: () => unreachable,
    initialize,
    loadAll,
  });
  return { deps, initialize, loadAll, getState: () => state };
}

describe('journalForegroundRetry', () => {
  it('recovers on resume after a no-response bootstrap that timed out before it had a uid', async () => {
    // A sign-up or launch token refresh that never answered: the error stands and no uid was set.
    const { deps, initialize, loadAll, getState } = setup({ error: 'timed out', uid: null, isLoading: false }, true);
    const resume = createForegroundReload(deps);
    await expect(resume()).resolves.toBe(true);
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(loadAll).not.toHaveBeenCalled();
    expect(getState().uid).toBe('user-1');
  });

  it('retries through initialize() after a no-response bootstrap that did have a uid', async () => {
    const { deps, initialize, loadAll } = setup({ error: 'timed out', uid: 'user-1', isLoading: false }, true);
    await expect(deps.reload()).resolves.toBe(true);
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(loadAll).not.toHaveBeenCalled();
  });

  it('retries a failed load with loadAll when the network has answered, and only with a uid', async () => {
    const withUid = setup({ error: 'boom', uid: 'user-1', isLoading: false }, false);
    expect(withUid.deps.shouldReload()).toBe(true);
    await expect(withUid.deps.reload()).resolves.toBe(true);
    expect(withUid.loadAll).toHaveBeenCalledTimes(1);
    expect(withUid.initialize).not.toHaveBeenCalled();
    // No session and no recorded no-response bootstrap: loadAll would do nothing.
    expect(setup({ error: 'boom', uid: null, isLoading: false }, false).deps.shouldReload()).toBe(false);
  });

  it('does not retry with no error, or while another load is running', () => {
    expect(setup({ error: null, uid: 'user-1', isLoading: false }, true).deps.shouldReload()).toBe(false);
    expect(setup({ error: 'boom', uid: null, isLoading: true }, true).deps.shouldReload()).toBe(false);
  });

  it('reports a reload that ended in an error as not landed', async () => {
    const { deps, loadAll, getState } = setup({ error: 'boom', uid: 'user-1', isLoading: false }, false);
    loadAll.mockImplementationOnce(async () => {});
    await expect(deps.reload()).resolves.toBe(false);
    expect(getState().error).toBe('boom');
  });
});
