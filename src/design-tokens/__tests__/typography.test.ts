import { Typography } from '../typography';

describe('Typography', () => {
  it('defines display as DM Serif Display at 34pt', () => {
    expect(Typography.display.fontFamily).toBe('DMSerifDisplay-Regular');
    expect(Typography.display.fontSize).toBe(34);
  });

  it('defines body as DM Sans at 17pt', () => {
    expect(Typography.body.fontFamily).toBe('DMSans-Regular');
    expect(Typography.body.fontSize).toBe(17);
  });

  it('has all expected style keys', () => {
    const keys = Object.keys(Typography);
    expect(keys).toContain('display');
    expect(keys).toContain('title');
    expect(keys).toContain('headline');
    expect(keys).toContain('body');
    expect(keys).toContain('footnote');
    expect(keys).toContain('caption');
    expect(keys).toContain('sectionEyebrow');
    expect(keys).toContain('tabLabel');
    expect(keys).toContain('journalBody');
    expect(keys).toContain('journalTime');
  });
});
