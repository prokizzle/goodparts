import { zonedFormatter } from '../zonedFormatter';

describe('zonedFormatter', () => {
  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  const date = new Date('2026-08-01T10:05:00Z');

  it('formats as toLocaleDateString does with the same options', () => {
    expect(zonedFormatter('en-US', options)(date)).toBe(date.toLocaleDateString('en-US', options));
  });

  it('builds one formatter while the offset holds, and a new one when it changes', () => {
    const built = jest.spyOn(Intl, 'DateTimeFormat');
    let offset = 0;
    const format = zonedFormatter('en-US', options, () => offset);
    format(date);
    format(date);
    expect(built).toHaveBeenCalledTimes(1);
    offset = -120;
    format(date);
    format(date);
    expect(built).toHaveBeenCalledTimes(2);
    built.mockRestore();
  });
});
