/** The stamp token a delete attempt owns its stamp under (GOO-1050). */
import { newEntryDeleteStamp } from '../entryDeleteStamp';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('newEntryDeleteStamp', () => {
  it('uses Web Crypto’s randomUUID when the engine has it', () => {
    expect(newEntryDeleteStamp({ randomUUID: () => 'A1B2C3D4-0000-4000-8000-000000000001' })).toBe(
      'a1b2c3d4-0000-4000-8000-000000000001',
    );
  });

  it('builds a version 4 uuid from getRandomValues without randomUUID', () => {
    const stamp = newEntryDeleteStamp({ getRandomValues: (bytes) => bytes.fill(0xff) });
    expect(stamp).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });

  it('falls back to Math.random with no Web Crypto, still a version 4 uuid the server accepts', () => {
    expect(newEntryDeleteStamp({}, () => 0)).toBe('00000000-0000-4000-8000-000000000000');
    expect(newEntryDeleteStamp({})).toMatch(UUID_V4);
  });

  it('makes a different token each attempt', () => {
    expect(newEntryDeleteStamp()).not.toBe(newEntryDeleteStamp());
    expect(newEntryDeleteStamp({})).not.toBe(newEntryDeleteStamp({}));
  });
});
