import { whisperLoadTitle, whisperLoadDetail, whisperProgressLabel, clampedPercent, MODEL_SIZE_LABEL } from '../whisperLoadCopy';

describe('whisperLoadTitle', () => {
  it('returns error title when isError is true', () => {
    expect(whisperLoadTitle(true)).toBe('Could not prepare voice model');
  });

  it('returns first-time setup title when isError is false', () => {
    expect(whisperLoadTitle(false)).toBe('Setting up for the first time');
  });
});

describe('whisperLoadDetail', () => {
  it('returns the error message for error phase', () => {
    expect(whisperLoadDetail('error', 'Download timed out')).toBe('Download timed out');
  });

  it('falls back to default error message', () => {
    expect(whisperLoadDetail('error')).toBe('The download could not finish.');
  });

  it('returns checking message', () => {
    expect(whisperLoadDetail('checking')).toBe('Checking your device for the voice model.');
  });

  it('returns initializing message', () => {
    expect(whisperLoadDetail('initializing')).toBe('Loading the English voice model.');
  });

  it('returns download message for downloading phase', () => {
    expect(whisperLoadDetail('downloading')).toContain(MODEL_SIZE_LABEL);
  });

  it('returns default download message for unknown phases', () => {
    expect(whisperLoadDetail('ready')).toContain(MODEL_SIZE_LABEL);
  });
});

describe('whisperProgressLabel', () => {
  it('shows percent when downloading', () => {
    expect(whisperProgressLabel('downloading', 42)).toBe('42%');
  });

  it('shows Loading for non-downloading phases', () => {
    expect(whisperProgressLabel('initializing', 100)).toBe('Loading');
  });
});

describe('clampedPercent', () => {
  it('returns rounded percent for in-range values', () => {
    expect(clampedPercent(0.42)).toBe(42);
    expect(clampedPercent(0)).toBe(0);
    expect(clampedPercent(1)).toBe(100);
  });

  it('clamps out-of-range values', () => {
    expect(clampedPercent(-1)).toBe(0);
    expect(clampedPercent(2)).toBe(100);
  });
});
