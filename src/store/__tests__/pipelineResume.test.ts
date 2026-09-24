import { isReturnToForeground, shouldRereadOnResume } from '../pipelineResume';
import type { WatcherResumeState } from '../pipelineResume';

const live: WatcherResumeState = { cancelled: false, done: false, sessionCurrent: true, rereading: false };

describe('isReturnToForeground', () => {
  it.each([
    ['background', 'active'],
    ['inactive', 'active'],
    ['unknown', 'active'],
  ] as const)('is true for %s -> %s', (prev, next) => {
    expect(isReturnToForeground(prev, next)).toBe(true);
  });

  it.each([
    ['active', 'active'],
    ['active', 'background'],
    ['active', 'inactive'],
    ['inactive', 'background'],
  ] as const)('is false for %s -> %s', (prev, next) => {
    expect(isReturnToForeground(prev, next)).toBe(false);
  });
});

describe('shouldRereadOnResume', () => {
  it('re-reads a live watcher on a return to the foreground', () => {
    expect(shouldRereadOnResume('background', 'active', live)).toBe(true);
  });

  it('does nothing when the app did not just come back', () => {
    expect(shouldRereadOnResume('active', 'active', live)).toBe(false);
    expect(shouldRereadOnResume('active', 'background', live)).toBe(false);
  });

  it.each([
    ['cancelled', { cancelled: true }],
    ['done', { done: true }],
    ['from an old session', { sessionCurrent: false }],
    ['already re-reading', { rereading: true }],
  ] as const)('does nothing for a watcher that is %s', (_label, patch) => {
    expect(shouldRereadOnResume('background', 'active', { ...live, ...patch })).toBe(false);
  });
});
