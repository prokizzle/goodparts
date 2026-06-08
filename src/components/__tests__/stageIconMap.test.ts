import { STAGE_ICON_MAP, resolveStageIcon } from '../stageIconMap';

describe('STAGE_ICON_MAP', () => {
  it('maps cloud to cloud', () => {
    expect(STAGE_ICON_MAP.cloud).toBe('cloud');
  });

  it('maps mic-fill to micFill', () => {
    expect(STAGE_ICON_MAP['mic-fill']).toBe('micFill');
    expect(STAGE_ICON_MAP.mic).toBe('micFill');
  });

  it('maps check to check', () => {
    expect(STAGE_ICON_MAP.check).toBe('check');
  });

  it('has at least 20 common pipeline icons', () => {
    expect(Object.keys(STAGE_ICON_MAP).length).toBeGreaterThanOrEqual(20);
  });
});

describe('resolveStageIcon', () => {
  it('returns the mapped icon for known keys', () => {
    expect(resolveStageIcon('feather')).toBe('feather');
    expect(resolveStageIcon('people')).toBe('people');
    expect(resolveStageIcon('compass')).toBe('compass');
  });

  it('returns sparkles as fallback for unknown keys', () => {
    expect(resolveStageIcon('unknown')).toBe('sparkles');
    expect(resolveStageIcon('')).toBe('sparkles');
  });
});
