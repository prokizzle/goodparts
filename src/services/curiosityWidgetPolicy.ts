export interface CuriosityWidgetPrompt {
  key: string;
  text: string;
}

export interface CuriosityWidgetSnapshot {
  kind: 'prompt' | 'placeholder';
  message: string;
  targetUrl: string | null;
}

/**
 * What the widget is handed: the snapshot with no null in it (GOO-1110). expo-widgets stores the
 * timeline in the app group's UserDefaults, and a JS null arrives there as NSNull, which is not a
 * property-list value: the write raised, and every publish failed (GOODPARTS-IOS-1Z).
 */
export interface CuriosityWidgetProps {
  kind: CuriosityWidgetSnapshot['kind'];
  message: string;
  targetUrl?: string;
}

export interface CuriosityWidgetTimelineEntry {
  date: Date;
  props: CuriosityWidgetProps;
}

/** The snapshot as widget props: `targetUrl` is left out, never sent as null. */
export function curiosityWidgetProps({ kind, message, targetUrl }: CuriosityWidgetSnapshot): CuriosityWidgetProps {
  return targetUrl === null ? { kind, message } : { kind, message, targetUrl };
}

export function curiosityWidgetTargetUrl(key: string): string {
  return `goodparts:///prompt/${encodeURIComponent(key)}?record=1`;
}

export function curiosityWidgetSnapshot(input: {
  enabled: boolean;
  appLockEnabled: boolean;
  prompt: CuriosityWidgetPrompt | null;
}): CuriosityWidgetSnapshot {
  if (!input.enabled) {
    return { kind: 'placeholder', message: 'Open GoodParts to see your question.', targetUrl: null };
  }
  if (input.appLockEnabled) {
    return { kind: 'placeholder', message: '1 question waiting', targetUrl: null };
  }
  if (!input.prompt) {
    return { kind: 'placeholder', message: 'Your next question is waiting.', targetUrl: null };
  }
  return {
    kind: 'prompt',
    message: input.prompt.text,
    targetUrl: curiosityWidgetTargetUrl(input.prompt.key),
  };
}

export function curiosityWidgetTimeline(snapshot: CuriosityWidgetSnapshot, now: Date): CuriosityWidgetTimelineEntry[] {
  const entries: CuriosityWidgetTimelineEntry[] = [{ date: now, props: curiosityWidgetProps(snapshot) }];
  if (snapshot.kind === 'prompt') {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    entries.push({
      date: tomorrow,
      props: { kind: 'placeholder', message: 'Your next question is waiting.' },
    });
  }
  return entries;
}
