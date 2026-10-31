import { normalizeNoticeEmail } from '../noticeEmail';

describe('normalizeNoticeEmail', () => {
  it('trims and lower-cases an address, as the server stores it', () => {
    expect(normalizeNoticeEmail('  Sam@Test.DEV ')).toBe('sam@test.dev');
  });

  it.each(['', 'a@', 'sam', 'sam@test', 'sam @test.dev', '@test.dev', `${'a'.repeat(250)}@t.dev`])(
    'refuses %p',
    (raw) => {
      expect(normalizeNoticeEmail(raw)).toBeNull();
    },
  );
});
