import {
  SECURITY_NOTICE_ACTION_MAX_FONT_SCALE,
  SECURITY_NOTICE_MAX_SHARE,
  SECURITY_NOTICE_MIN_TEXT_HEIGHT,
  securityNoticeTextMaxHeight,
} from '../securityNoticeLayout';

describe('securityNoticeTextMaxHeight', () => {
  it('keeps the notice text, with the safe-area top, inside half the window', () => {
    expect(SECURITY_NOTICE_MAX_SHARE).toBe(0.5);
    expect(securityNoticeTextMaxHeight({ windowHeight: 844, topInset: 47 })).toBe(375);
    expect(securityNoticeTextMaxHeight({ windowHeight: 844, topInset: 0 })).toBe(422);
  });

  it('always leaves room for a few lines, however short the window', () => {
    expect(securityNoticeTextMaxHeight({ windowHeight: 200, topInset: 47 })).toBe(SECURITY_NOTICE_MIN_TEXT_HEIGHT);
  });

  it('caps the action row’s text growth so the button stays on screen at the largest sizes', () => {
    expect(SECURITY_NOTICE_ACTION_MAX_FONT_SCALE).toBe(2);
  });
});
