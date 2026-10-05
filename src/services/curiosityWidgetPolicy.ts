export interface CuriosityWidgetPrompt {
  key: string;
  text: string;
}

export interface CuriosityWidgetSnapshot {
  kind: 'prompt' | 'placeholder';
  message: string;
  targetUrl: string | null;
}

export interface CuriosityWidgetTimelineEntry {
  date: Date;
  props: CuriosityWidgetSnapshot;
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
  const entries: CuriosityWidgetTimelineEntry[] = [{ date: now, props: snapshot }];
  if (snapshot.kind === 'prompt') {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    entries.push({
      date: tomorrow,
      props: { kind: 'placeholder', message: 'Your next question is waiting.', targetUrl: null },
    });
  }
  return entries;
}
