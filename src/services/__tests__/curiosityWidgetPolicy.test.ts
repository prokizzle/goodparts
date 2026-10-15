import { curiosityWidgetSnapshot, curiosityWidgetTargetUrl, curiosityWidgetTimeline } from '../curiosityWidgetPolicy';

describe('curiosityWidgetSnapshot', () => {
  const prompt = { key: 'part:part-1', text: 'What is the Guard trying to protect?' };

  it('publishes the daily prompt and target when enabled and unlocked', () => {
    expect(curiosityWidgetSnapshot({ enabled: true, appLockEnabled: false, prompt })).toEqual({
      kind: 'prompt',
      message: prompt.text,
      targetUrl: 'goodparts:///prompt/part%3Apart-1?record=1',
    });
  });

  it('hides prompt content when widget opt-in is off', () => {
    expect(curiosityWidgetSnapshot({ enabled: false, appLockEnabled: false, prompt })).toEqual({
      kind: 'placeholder',
      message: 'Open GoodParts to see your question.',
      targetUrl: null,
    });
  });

  it('hides prompt content while app lock is enabled', () => {
    expect(curiosityWidgetSnapshot({ enabled: true, appLockEnabled: true, prompt })).toEqual({
      kind: 'placeholder',
      message: '1 question waiting',
      targetUrl: null,
    });
  });

  it('stays generic when no prompt is ready', () => {
    expect(curiosityWidgetSnapshot({ enabled: true, appLockEnabled: false, prompt: null })).toEqual({
      kind: 'placeholder',
      message: 'Your next question is waiting.',
      targetUrl: null,
    });
  });
});

describe('curiosityWidgetTargetUrl', () => {
  it('encodes a prompt key into the recording deep link', () => {
    expect(curiosityWidgetTargetUrl('server prompt/1')).toBe(
      'goodparts:///prompt/server%20prompt%2F1?record=1',
    );
  });
});

/** Every value in the entries' props, nested ones included. */
function propValues(value: unknown): unknown[] {
  if (value === null || typeof value !== 'object') return [value];
  return Object.values(value).flatMap(propValues);
}

describe('curiosityWidgetTimeline', () => {
  it('replaces a personalized entry with a target-free placeholder at local midnight', () => {
    const now = new Date(2026, 9, 5, 23, 30);
    const snapshot = { kind: 'prompt' as const, message: 'A question', targetUrl: 'goodparts:///prompt/daily?record=1' };
    expect(curiosityWidgetTimeline(snapshot, now)).toStrictEqual([
      { date: now, props: snapshot },
      { date: new Date(2026, 9, 6), props: { kind: 'placeholder', message: 'Your next question is waiting.' } },
    ]);
  });

  it('does not schedule a second entry for a placeholder', () => {
    const snapshot = { kind: 'placeholder' as const, message: 'Private', targetUrl: null };
    expect(curiosityWidgetTimeline(snapshot, new Date(2026, 9, 5))).toStrictEqual([
      { date: new Date(2026, 9, 5), props: { kind: 'placeholder', message: 'Private' } },
    ]);
  });

  // GOO-1110 (GOODPARTS-IOS-1Z): expo-widgets stores the timeline in UserDefaults, and a JS null
  // arrives there as NSNull, which is not a property-list value. The write raised, so every publish
  // failed, the switch to the locked placeholder among them. No entry may carry a null or undefined.
  it.each([
    ['the daily prompt', { enabled: true, appLockEnabled: false, prompt: { key: 'daily', text: 'A question' } }],
    ['the locked placeholder', { enabled: true, appLockEnabled: true, prompt: { key: 'daily', text: 'A question' } }],
    ['the opt-in placeholder', { enabled: false, appLockEnabled: false, prompt: null }],
    ['the waiting placeholder', { enabled: true, appLockEnabled: false, prompt: null }],
  ])('sends no null or undefined value for %s', (_name, input) => {
    const entries = curiosityWidgetTimeline(curiosityWidgetSnapshot(input), new Date(2026, 9, 5, 12));
    for (const { props } of entries) {
      expect(propValues(props).filter((value) => value === null || value === undefined)).toEqual([]);
    }
  });
});
