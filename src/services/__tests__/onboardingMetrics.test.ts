import { trackFunnel } from '../funnelMetrics';
import {
  duringPermissionPrompt,
  permissionResultOf,
  trackOnboardingExited,
  trackOnboardingPermissionResult,
  trackOnboardingSkipped,
  trackOnboardingStepCompleted,
  trackOnboardingStepViewed,
} from '../onboardingMetrics';

jest.mock('../funnelMetrics', () => ({ trackFunnel: jest.fn(async () => true) }));

const mockTrack = trackFunnel as jest.Mock;

beforeEach(() => mockTrack.mockClear());

describe('onboarding step events (GOO-1102)', () => {
  it('names a step by its place in the flow, through the consent gate', () => {
    trackOnboardingStepViewed('collection_consent');
    trackOnboardingStepCompleted('analytics_consent');
    trackOnboardingSkipped('focus');
    trackOnboardingExited('permissions');
    expect(mockTrack.mock.calls).toEqual([
      ['onboarding_step_viewed', { step: 'collection_consent' }],
      ['onboarding_step_completed', { step: 'analytics_consent' }],
      ['onboarding_skipped', { at_step: 'focus' }],
      ['onboarding_exited', { at_step: 'permissions' }],
    ]);
  });

  it.each([
    [0, 'granted', { permission: 'microphone', result: 'granted' }],
    [1, 'denied', { permission: 'notifications', result: 'denied' }],
    [1, 'failed', { permission: 'notifications', result: 'failed' }],
    [2, 'unavailable', { permission: 'app_lock', result: 'unavailable' }],
    [2, 'idle', { permission: 'app_lock', result: 'dismissed' }],
  ] as const)('reports row %i answered %s as its permission and result', (row, outcome, props) => {
    trackOnboardingPermissionResult(row, outcome);
    expect(mockTrack).toHaveBeenCalledWith('onboarding_permission_result', props);
  });

  it('sends nothing for a row the permissions step does not have', () => {
    trackOnboardingPermissionResult(3, 'granted');
    trackOnboardingPermissionResult(-1, 'granted');
    expect(mockTrack).not.toHaveBeenCalled();
  });

  it('calls a backed-out prompt dismissed, and keeps every other outcome as it is', () => {
    expect(permissionResultOf('idle')).toBe('dismissed');
    expect(permissionResultOf('granted')).toBe('granted');
  });
});

// Android pauses the activity for a system permission or biometric dialog, which React Native
// reports as AppState 'background': that is our prompt, not the person leaving.
describe('onboarding_exited around our own permission prompts', () => {
  const exited = () => mockTrack.mock.calls.filter(([event]) => event === 'onboarding_exited');

  it('is not sent while a prompt is open, and is once it settles', async () => {
    let settle: (v: string) => void = () => {};
    const request = duringPermissionPrompt(() => new Promise<string>((r) => { settle = r; }));
    trackOnboardingExited('permissions');
    expect(exited()).toEqual([]);
    settle('granted');
    await expect(request).resolves.toBe('granted');
    trackOnboardingExited('permissions');
    expect(exited()).toEqual([['onboarding_exited', { at_step: 'permissions' }]]);
  });

  it('settles on a rejected prompt too, passing the rejection on', async () => {
    await expect(duringPermissionPrompt(() => Promise.reject(new Error('denied')))).rejects.toThrow('denied');
    trackOnboardingExited('permissions');
    expect(exited()).toHaveLength(1);
  });

  it('waits for every overlapping prompt to settle', async () => {
    let first: () => void = () => {};
    let second: () => void = () => {};
    const a = duringPermissionPrompt(() => new Promise<void>((r) => { first = r; }));
    const b = duringPermissionPrompt(() => new Promise<void>((r) => { second = r; }));
    first();
    await a;
    trackOnboardingExited('permissions');
    expect(exited()).toEqual([]);
    second();
    await b;
    trackOnboardingExited('permissions');
    expect(exited()).toHaveLength(1);
  });
});
