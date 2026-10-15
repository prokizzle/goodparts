import { PROMPT_SKIP_DEADLINE_MS, duringPermissionPrompt, isPermissionPromptOpen } from '../permissionPromptState';

// GOO-1108: AppLockGate holds its relock while a dialog is open, so a request that never settles
// must not hold it forever.
describe('isPermissionPromptOpen', () => {
  it('is open while a dialog runs, and closed once it settles or fails', async () => {
    let settle: () => void = () => {};
    const prompt = duringPermissionPrompt(() => new Promise<void>((resolve) => { settle = resolve; }));
    expect(isPermissionPromptOpen()).toBe(true);
    settle();
    await prompt;
    expect(isPermissionPromptOpen()).toBe(false);
    await expect(duringPermissionPrompt(() => Promise.reject(new Error('denied')))).rejects.toThrow('denied');
    expect(isPermissionPromptOpen()).toBe(false);
  });

  it('expires a dialog that never settles after the deadline', () => {
    const start = Date.now();
    void duringPermissionPrompt(() => new Promise<void>(() => {}));
    expect(isPermissionPromptOpen(start + PROMPT_SKIP_DEADLINE_MS - 1)).toBe(true);
    expect(isPermissionPromptOpen(start + PROMPT_SKIP_DEADLINE_MS + 1_000)).toBe(false);
  });
});
