let enabled = false;

export function isEyesClosedRecordingEnabled(): boolean {
  return enabled;
}

export function setCachedEyesClosedRecordingEnabled(next: boolean): void {
  enabled = next;
}
