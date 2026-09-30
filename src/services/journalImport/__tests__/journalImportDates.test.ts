import { isCalendarDate, readOccurredAt } from '../journalImportDates';

// UTC-7, the device offset the caller passes in. "now" is noon UTC on 2026-09-29.
const ctx = { nowMs: Date.UTC(2026, 8, 29, 12), utcOffsetMinutes: -420 };

function read(raw: unknown, context = ctx) {
  const reading = readOccurredAt(raw, context);
  return { occurredAt: reading.occurredAt, codes: reading.warnings.map((w) => w.code) };
}

describe('readOccurredAt', () => {
  it.each([undefined, null, '', '   '])('treats %p as undated without a warning', (raw) => {
    expect(read(raw)).toEqual({ occurredAt: null, codes: [] });
  });

  it('keeps an ISO timestamp with an explicit zone exactly', () => {
    expect(read('2024-01-15T14:30:00Z')).toEqual({
      occurredAt: '2024-01-15T14:30:00.000Z',
      codes: [],
    });
    expect(read('2024-01-15T14:30:00.5+02:00').occurredAt).toBe('2024-01-15T12:30:00.500Z');
    expect(read('2024-01-15T14:30:00-0500').occurredAt).toBe('2024-01-15T19:30:00.000Z');
  });

  it('reads a zone-less time at the caller offset and says so', () => {
    expect(read('2024-01-15 14:30')).toEqual({
      occurredAt: '2024-01-15T21:30:00.000Z',
      codes: ['timezone_assumed'],
    });
  });

  it('places a date-only value at local noon and says so', () => {
    expect(read('2024-02-01')).toEqual({
      occurredAt: '2024-02-01T19:00:00.000Z',
      codes: ['time_assumed'],
    });
  });

  it('never puts a date-only value for today in the future', () => {
    const morning = { nowMs: Date.UTC(2026, 8, 29, 16), utcOffsetMinutes: -420 };
    expect(read('2026-09-29', morning)).toEqual({
      occurredAt: '2026-09-29T16:00:00.000Z',
      codes: ['time_assumed'],
    });
  });

  it.each(['2024-02-30', '2024-13-01', '2024-01-15T25:00', '2024-01-15T10:61', 'hello'])(
    'refuses the impossible or unknown value %p',
    (raw) => {
      expect(read(raw)).toEqual({ occurredAt: null, codes: ['date_unparseable'] });
    },
  );

  it.each([true, { at: 1 }, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses the non-date value %p',
    (raw) => {
      expect(read(raw)).toEqual({ occurredAt: null, codes: ['date_unparseable'] });
    },
  );

  it('reads epoch seconds and milliseconds, as numbers or digit strings', () => {
    const expected = { occurredAt: '2024-01-15T15:10:00.000Z', codes: [] };
    expect(read(1705331400)).toEqual(expected);
    expect(read('1705331400')).toEqual(expected);
    expect(read(1705331400000)).toEqual(expected);
    expect(read('1705331400000')).toEqual(expected);
  });

  it('reads fractional epoch seconds', () => {
    expect(read('1705331400.5')).toEqual({ occurredAt: '2024-01-15T15:10:00.500Z', codes: [] });
  });

  it('drops dates before 2000 or after now, which the import RPC refuses', () => {
    expect(read('1999-12-31T23:59:59Z')).toEqual({
      occurredAt: null,
      codes: ['date_out_of_range'],
    });
    expect(read('2030-01-01T00:00:00Z')).toEqual({
      occurredAt: null,
      codes: ['date_out_of_range'],
    });
  });

  it('reads long-form English dates with optional weekday and time', () => {
    expect(read('September 5, 2025')).toEqual({
      occurredAt: '2025-09-05T19:00:00.000Z',
      codes: ['time_assumed'],
    });
    expect(read('Friday, September 12, 2025 at 9:14 PM')).toEqual({
      occurredAt: '2025-09-13T04:14:00.000Z',
      codes: ['timezone_assumed'],
    });
    expect(read('12 Sept 2025, 07:05').occurredAt).toBe('2025-09-12T14:05:00.000Z');
    expect(read('Sep 5th, 2025 12:30 am').occurredAt).toBe('2025-09-05T07:30:00.000Z');
    expect(read('5 September 2025 12:00 PM').occurredAt).toBe('2025-09-05T19:00:00.000Z');
    expect(read('May 1, 2024 at 23:59:59').occurredAt).toBe('2024-05-02T06:59:59.000Z');
  });

  it.each(['Smarch 5, 2025', 'Se 5, 2025', 'September 5, 2025 at 13:00 PM', 'September 5, 2025 at 0:00 AM'])(
    'refuses the malformed long-form date %p',
    (raw) => {
      expect(read(raw).codes).toEqual(['date_unparseable']);
    },
  );
});

describe('isCalendarDate', () => {
  it('recognises a date shape regardless of range', () => {
    expect(isCalendarDate('September 5, 2025')).toBe(true);
    expect(isCalendarDate('1990-01-01')).toBe(true);
    expect(isCalendarDate('2024-02-30')).toBe(false);
    expect(isCalendarDate('Evening wind-down')).toBe(false);
    expect(isCalendarDate('')).toBe(false);
  });

  it.each(['5551234567', '1705331400', '1705331400000', '1705331400.5'])(
    'does not count the bare number %p, which in prose is likelier a phone number',
    (raw) => {
      expect(isCalendarDate(raw)).toBe(false);
    },
  );
});
