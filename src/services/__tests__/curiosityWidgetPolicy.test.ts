import {
  CURIOSITY_WIDGET_SETTINGS_URL,
  curiosityWidgetProps,
  curiosityWidgetReadUrl,
  curiosityWidgetSnapshot,
  curiosityWidgetTargetUrl,
  curiosityWidgetTimeline,
} from '../curiosityWidgetPolicy';

describe('curiosityWidgetSnapshot', () => {
  const prompt = { key: 'part:part-1', text: 'What is the Guard trying to protect?' };

  it('publishes the daily prompt with a record target and a read target when enabled and unlocked', () => {
    expect(curiosityWidgetSnapshot({ enabled: true, appLockEnabled: false, prompt })).toEqual({
      kind: 'prompt',
      state: 'question',
      message: prompt.text,
      targetUrl: 'goodparts:///prompt/part%3Apart-1?record=1',
      readUrl: 'goodparts:///prompt/part%3Apart-1?from=widget',
      footer: null,
      footerUrl: null,
    });
  });

  // GOO-1118: Nick added the widget with the setting off and saw a line that never said how to
  // turn it on. The off state now explains itself and links to the setting, and nothing else.
  it('hides prompt content when the widget is turned off, and links only to its setting', () => {
    expect(curiosityWidgetSnapshot({ enabled: false, appLockEnabled: false, prompt })).toEqual({
      kind: 'placeholder',
      state: 'off',
      message: 'A gentle question, ready when you are.',
      targetUrl: null,
      readUrl: null,
      footer: 'Turn it on in Settings',
      footerUrl: 'goodparts:///settings/curiosity-widget',
    });
  });

  it('hides prompt content and every target while app lock is enabled', () => {
    expect(curiosityWidgetSnapshot({ enabled: true, appLockEnabled: true, prompt })).toEqual({
      kind: 'placeholder',
      state: 'locked',
      message: '1 question waiting',
      targetUrl: null,
      readUrl: null,
      footer: null,
      footerUrl: null,
    });
  });

  it('shows the turned-off state, which holds no prompt, when the widget is off under app lock', () => {
    expect(curiosityWidgetSnapshot({ enabled: false, appLockEnabled: true, prompt }).state).toBe('off');
  });

  it('stays generic when no prompt is ready', () => {
    expect(curiosityWidgetSnapshot({ enabled: true, appLockEnabled: false, prompt: null })).toEqual({
      kind: 'placeholder',
      state: 'waiting',
      message: 'Your next question is waiting.',
      targetUrl: null,
      readUrl: null,
      footer: 'Open GoodParts',
      footerUrl: null,
    });
  });
});

describe('curiosityWidget URLs', () => {
  it('encodes a prompt key into the recording deep link', () => {
    expect(curiosityWidgetTargetUrl('server prompt/1')).toBe(
      'goodparts:///prompt/server%20prompt%2F1?record=1',
    );
  });

  it('encodes a prompt key into the read deep link, which marks the widget and never records', () => {
    expect(curiosityWidgetReadUrl('server prompt/1')).toBe('goodparts:///prompt/server%20prompt%2F1?from=widget');
    expect(curiosityWidgetReadUrl('daily')).not.toContain('record');
  });

  it('points the off state at the widget setting', () => {
    expect(CURIOSITY_WIDGET_SETTINGS_URL).toBe('goodparts:///settings/curiosity-widget');
  });
});

describe('curiosityWidgetProps', () => {
  // The layout already on a phone reads only kind, message and targetUrl. They keep their
  // meaning, so a layout and a timeline written by different bundles still agree.
  it('keeps the fields the previous layout reads, with the same meaning', () => {
    const props = curiosityWidgetProps(curiosityWidgetSnapshot({
      enabled: true, appLockEnabled: false, prompt: { key: 'daily', text: 'A question' },
    }));
    expect(props).toMatchObject({ kind: 'prompt', message: 'A question', targetUrl: 'goodparts:///prompt/daily?record=1' });
  });

  it('leaves out every null field', () => {
    expect(curiosityWidgetProps(curiosityWidgetSnapshot({ enabled: true, appLockEnabled: true, prompt: null })))
      .toStrictEqual({ kind: 'placeholder', state: 'locked', message: '1 question waiting' });
  });
});

/** Every value in the entries' props, nested ones included. */
function propValues(value: unknown): unknown[] {
  if (value === null || typeof value !== 'object') return [value];
  return Object.values(value).flatMap(propValues);
}

describe('curiosityWidgetTimeline', () => {
  it('replaces a personalized entry with a target-free waiting entry at local midnight', () => {
    const now = new Date(2026, 9, 5, 23, 30);
    const snapshot = curiosityWidgetSnapshot({
      enabled: true, appLockEnabled: false, prompt: { key: 'daily', text: 'A question' },
    });
    expect(curiosityWidgetTimeline(snapshot, now)).toStrictEqual([
      { date: now, props: curiosityWidgetProps(snapshot) },
      {
        date: new Date(2026, 9, 6),
        props: { kind: 'placeholder', state: 'waiting', message: 'Your next question is waiting.', footer: 'Open GoodParts' },
      },
    ]);
  });

  it('does not schedule a second entry for a placeholder', () => {
    const snapshot = curiosityWidgetSnapshot({ enabled: true, appLockEnabled: true, prompt: null });
    expect(curiosityWidgetTimeline(snapshot, new Date(2026, 9, 5))).toStrictEqual([
      { date: new Date(2026, 9, 5), props: { kind: 'placeholder', state: 'locked', message: '1 question waiting' } },
    ]);
  });

  // GOO-1110 (GOODPARTS-IOS-1Z): expo-widgets stores the timeline in UserDefaults, and a JS null
  // arrives there as NSNull, which is not a property-list value. The write raised, so every publish
  // failed, the switch to the locked placeholder among them. No entry may carry a null or undefined.
  it.each([
    ['the daily prompt', { enabled: true, appLockEnabled: false, prompt: { key: 'daily', text: 'A question' } }],
    ['the locked placeholder', { enabled: true, appLockEnabled: true, prompt: { key: 'daily', text: 'A question' } }],
    ['the turned-off placeholder', { enabled: false, appLockEnabled: false, prompt: null }],
    ['the waiting placeholder', { enabled: true, appLockEnabled: false, prompt: null }],
  ])('sends no null or undefined value for %s', (_name, input) => {
    const entries = curiosityWidgetTimeline(curiosityWidgetSnapshot(input), new Date(2026, 9, 5, 12));
    for (const { props } of entries) {
      expect(propValues(props).filter((value) => value === null || value === undefined)).toEqual([]);
    }
  });

  it('never puts prompt text or a prompt target in a placeholder entry', () => {
    const prompt = { key: 'part:part-1', text: 'What is the Guard trying to protect?' };
    for (const input of [
      { enabled: false, appLockEnabled: false, prompt },
      { enabled: true, appLockEnabled: true, prompt },
      { enabled: false, appLockEnabled: true, prompt },
    ]) {
      const values = curiosityWidgetTimeline(curiosityWidgetSnapshot(input), new Date(2026, 9, 5, 12))
        .flatMap(({ props }) => propValues(props));
      expect(values.some((value) => typeof value === 'string' && (value.includes(prompt.text) || value.includes('prompt/')))).toBe(false);
    }
  });
});
