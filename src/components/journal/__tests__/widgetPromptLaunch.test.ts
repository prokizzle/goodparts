import { widgetPromptLaunch } from '../widgetPromptLaunch';

const base = {
  requested: true,
  handled: false,
  promptDataReady: true,
  promptAvailable: true,
  permissionGranted: true,
  recording: false,
  takeInFlight: false,
};

describe('widgetPromptLaunch', () => {
  it('records an available, permitted prompt once', () => {
    expect(widgetPromptLaunch(base)).toBe('record');
  });

  it('ignores absent and already handled requests', () => {
    expect(widgetPromptLaunch({ ...base, requested: false })).toBe('ignore');
    expect(widgetPromptLaunch({ ...base, handled: true })).toBe('ignore');
  });

  it('waits until the prompt and microphone permission are ready', () => {
    expect(widgetPromptLaunch({ ...base, promptDataReady: false })).toBe('wait');
    expect(widgetPromptLaunch({ ...base, promptAvailable: false })).toBe('wait');
    expect(widgetPromptLaunch({ ...base, permissionGranted: false })).toBe('wait');
  });

  it('consumes a launch without starting a second take', () => {
    expect(widgetPromptLaunch({ ...base, recording: true })).toBe('consume');
    expect(widgetPromptLaunch({ ...base, takeInFlight: true })).toBe('consume');
  });
});
