/** A progress fraction safe to draw: inside 0..1, and empty when it is not a finite number. */
export function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.min(Math.max(progress, 0), 1);
}
