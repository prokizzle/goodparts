import { SECURITY_NOTICE_COPY, safeNoticeUrl } from '../securityNoticeCopy';

describe('SECURITY_NOTICE_COPY', () => {
  it('is exactly the copy Nick reviewed (GOO-913)', () => {
    expect(SECURITY_NOTICE_COPY).toEqual({
      label: 'Security notice',
      ackLabel: 'I’ve read this',
      ackHint: 'Records that you’ve read this notice and hides it.',
      ackFailed:
        'We couldn’t record that you’ve read this. The notice stays here. Tap “I’ve read this” to try again, or we’ll try again later.',
      readFullNotice: 'Read the full notice',
    });
  });

  it('does not tell someone on a working connection that they are offline', () => {
    // 'failed' covers server errors on a live network too (GOO-913 review).
    expect(SECURITY_NOTICE_COPY.ackFailed).not.toMatch(/online|offline|connection|network/i);
    expect(SECURITY_NOTICE_COPY.ackFailed).toContain(`“${SECURITY_NOTICE_COPY.ackLabel}”`);
  });

  it('reuses the in-app template’s own wording for the two actions', () => {
    // context/compliance/breach-notice-templates.md, section 2: [Read the full notice] [I’ve read this]
    expect(SECURITY_NOTICE_COPY.ackLabel.replace('’', "'")).toBe("I've read this");
    expect(SECURITY_NOTICE_COPY.readFullNotice).toBe('Read the full notice');
  });

  it('says nothing about health, feelings or what anyone recorded', () => {
    const words = /health|mental|therap|emotion|feeling|mood|journal|entr(y|ies)|recording|part/i;
    for (const text of Object.values(SECURITY_NOTICE_COPY)) expect(text).not.toMatch(words);
  });
});

describe('safeNoticeUrl', () => {
  it.each([
    'https://goodparts.ai',
    'https://goodparts.ai/notice',
    'https://www.goodparts.ai/security/2026-10',
    'https://feelingmindful.com/notice?ref=app',
    'https://www.feelingmindful.com/',
  ])('allows %s', (url) => {
    expect(safeNoticeUrl(url)).toBe(url);
  });

  it.each([
    ['no url', null],
    ['undefined', undefined],
    ['plain http', 'http://goodparts.ai/notice'],
    ['another host', 'https://evil.example/goodparts.ai'],
    ['a lookalike subdomain', 'https://goodparts.ai.evil.example/notice'],
    ['a userinfo trick', 'https://goodparts.ai@evil.example/'],
    ['whitespace', 'https://goodparts.ai/a b'],
    ['another scheme', 'javascript:alert(1)'],
    ['empty', ''],
  ])('refuses %s', (_label, url) => {
    expect(safeNoticeUrl(url)).toBeNull();
  });
});
