import { recordModelStatus } from '../recordModelStatus';

describe('recordModelStatus', () => {
  it('is ready only when prep reaches ready', () => {
    expect(recordModelStatus({ phase: 'ready', progress: 1 })).toEqual({
      ready: true,
      hint: null,
      error: null,
    });
  });

  it('surfaces a retry-able error when prep failed', () => {
    const s = recordModelStatus({ phase: 'error', progress: 0, error: 'boom' });
    expect(s.ready).toBe(false);
    expect(s.error).toMatch(/retry/i);
    expect(s.hint).toBeNull();
  });

  it('shows the download percent while downloading', () => {
    const s = recordModelStatus({ phase: 'downloading', progress: 0.42 });
    expect(s.ready).toBe(false);
    expect(s.hint).toContain('42%');
    expect(s.error).toBeNull();
  });

  it('clamps out-of-range download progress', () => {
    expect(recordModelStatus({ phase: 'downloading', progress: 2 }).hint).toContain('100%');
    expect(recordModelStatus({ phase: 'downloading', progress: -1 }).hint).toContain('0%');
  });

  it('shows a generic getting-ready hint for idle/checking/initializing', () => {
    for (const phase of ['idle', 'checking', 'initializing'] as const) {
      const s = recordModelStatus({ phase, progress: 0 });
      expect(s.ready).toBe(false);
      expect(s.hint).toBeTruthy();
      expect(s.error).toBeNull();
    }
  });
});
