export interface CuriosityWidgetPrompt {
  key: string;
  text: string;
}

/**
 * What the widget shows (GOO-1118). `question` is the only state that holds prompt text or a
 * prompt target. `off` holds only a link to the widget's setting; `locked` and `waiting` hold none.
 */
export type CuriosityWidgetState = 'question' | 'off' | 'waiting' | 'locked';

export interface CuriosityWidgetSnapshot {
  kind: 'prompt' | 'placeholder';
  state: CuriosityWidgetState;
  message: string;
  /** Opens the prompt and starts recording. The whole small widget; the mic on medium. */
  targetUrl: string | null;
  /** Opens the prompt without recording: the question on medium. */
  readUrl: string | null;
  footer: string | null;
  footerUrl: string | null;
}

/**
 * What the widget is handed: the snapshot with no null in it (GOO-1110). expo-widgets stores the
 * timeline in the app group's UserDefaults, and a JS null arrives there as NSNull, which is not a
 * property-list value: the write raised, and every publish failed (GOODPARTS-IOS-1Z).
 *
 * `kind`, `message` and `targetUrl` keep the meaning the first layout gave them (GOO-647), because
 * a timeline written by one bundle can be drawn by a layout stored by another.
 */
export interface CuriosityWidgetProps {
  kind: CuriosityWidgetSnapshot['kind'];
  state?: CuriosityWidgetState;
  message: string;
  targetUrl?: string;
  readUrl?: string;
  footer?: string;
  footerUrl?: string;
}

export interface CuriosityWidgetTimelineEntry {
  date: Date;
  props: CuriosityWidgetProps;
}

export const CURIOSITY_WIDGET_SETTINGS_URL = 'goodparts:///settings/curiosity-widget';

// Nick approved these lines for GOO-1118 on 2026-10-15, as proposed.
const OFF_MESSAGE = 'A gentle question, ready when you are.';
const OFF_FOOTER = 'Turn it on in Settings';
const LOCKED_MESSAGE = '1 question waiting';
const WAITING_MESSAGE = 'Your next question is waiting.';
const WAITING_FOOTER = 'Open GoodParts';

const WAITING: CuriosityWidgetSnapshot = {
  kind: 'placeholder',
  state: 'waiting',
  message: WAITING_MESSAGE,
  targetUrl: null,
  readUrl: null,
  footer: WAITING_FOOTER,
  footerUrl: null,
};

/** The snapshot as widget props: every null field is left out, never sent as null. */
export function curiosityWidgetProps(snapshot: CuriosityWidgetSnapshot): CuriosityWidgetProps {
  const { kind, state, message } = snapshot;
  const optional = (['targetUrl', 'readUrl', 'footer', 'footerUrl'] as const)
    .filter((field) => snapshot[field] !== null)
    .map((field) => [field, snapshot[field]] as const);
  return { kind, state, message, ...Object.fromEntries(optional) };
}

function promptPath(key: string): string {
  return `goodparts:///prompt/${encodeURIComponent(key)}`;
}

/** Opens the prompt without recording. `from=widget` makes the screen wait for prompt data before
 *  resolving the key, as a recording launch does, so a cold tap shows the widget's question. */
export function curiosityWidgetReadUrl(key: string): string {
  return `${promptPath(key)}?from=widget`;
}

export function curiosityWidgetTargetUrl(key: string): string {
  return `${promptPath(key)}?record=1`;
}

export function curiosityWidgetSnapshot(input: {
  enabled: boolean;
  appLockEnabled: boolean;
  prompt: CuriosityWidgetPrompt | null;
}): CuriosityWidgetSnapshot {
  if (!input.enabled) {
    return {
      kind: 'placeholder',
      state: 'off',
      message: OFF_MESSAGE,
      targetUrl: null,
      readUrl: null,
      footer: OFF_FOOTER,
      footerUrl: CURIOSITY_WIDGET_SETTINGS_URL,
    };
  }
  if (input.appLockEnabled) {
    return { kind: 'placeholder', state: 'locked', message: LOCKED_MESSAGE, targetUrl: null, readUrl: null, footer: null, footerUrl: null };
  }
  if (!input.prompt) return WAITING;
  return {
    kind: 'prompt',
    state: 'question',
    message: input.prompt.text,
    targetUrl: curiosityWidgetTargetUrl(input.prompt.key),
    readUrl: curiosityWidgetReadUrl(input.prompt.key),
    footer: null,
    footerUrl: null,
  };
}

export function curiosityWidgetTimeline(snapshot: CuriosityWidgetSnapshot, now: Date): CuriosityWidgetTimelineEntry[] {
  const entries: CuriosityWidgetTimelineEntry[] = [{ date: now, props: curiosityWidgetProps(snapshot) }];
  if (snapshot.kind === 'prompt') {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    entries.push({ date: tomorrow, props: curiosityWidgetProps(WAITING) });
  }
  return entries;
}
