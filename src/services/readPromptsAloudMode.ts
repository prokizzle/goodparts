/**
 * The in-memory copy of the device-wide "Read prompts aloud" opt-in (GOO-739), for screens to
 * read and subscribe to without importing storage. Off by default: GoodParts never speaks unless
 * the user turned this on and tapped Listen. readPromptsAloudPreference.ts loads and saves it.
 */
let enabled = false;
const listeners = new Set<() => void>();

export function isReadPromptsAloudEnabled(): boolean {
  return enabled;
}

export function subscribeReadPromptsAloud(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Tells subscribers only when the value actually changes. */
export function setCachedReadPromptsAloudEnabled(next: boolean): void {
  if (enabled === next) return;
  enabled = next;
  listeners.forEach((listener) => listener());
}
