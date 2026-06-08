import { jobStateIcon } from '../jobStateIcon';

describe('jobStateIcon', () => {
  it('returns spinner for running', () => {
    expect(jobStateIcon('running')).toBe('spinner');
  });

  it('returns hourglass for queued', () => {
    expect(jobStateIcon('queued')).toBe('hourglass');
  });

  it('returns wifiOff for paused', () => {
    expect(jobStateIcon('paused')).toBe('wifiOff');
  });

  it('returns alert for failed', () => {
    expect(jobStateIcon('failed')).toBe('alert');
  });

  it('returns check for done (default)', () => {
    expect(jobStateIcon('done')).toBe('check');
  });
});
