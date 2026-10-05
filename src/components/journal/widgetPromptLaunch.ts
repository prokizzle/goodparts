export type WidgetPromptLaunch = 'ignore' | 'wait' | 'consume' | 'record';

export function widgetPromptLaunch(input: {
  requested: boolean;
  handled: boolean;
  promptDataReady: boolean;
  promptAvailable: boolean;
  permissionGranted: boolean;
  recording: boolean;
  takeInFlight: boolean;
}): WidgetPromptLaunch {
  if (!input.requested || input.handled) return 'ignore';
  if (!input.promptDataReady || !input.promptAvailable || !input.permissionGranted) return 'wait';
  if (input.recording || input.takeInFlight) return 'consume';
  return 'record';
}
