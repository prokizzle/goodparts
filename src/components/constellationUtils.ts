export const MAX_DOTS = 5;
export const BREATHE_HALF_CYCLE_MS = 2000;
export const DOT_BASE_HALF_CYCLE_MS = 800;
export const DOT_STAGGER_MS = 400;

/** Number of dots to render, capped at MAX_DOTS. */
export function dotCount(runningCount: number): number {
  return Math.min(runningCount, MAX_DOTS);
}

/** Dot position on a circular constellation orbit. Returns { x, y } for top-left. */
export function dotPosition(index: number, total: number, size: number): { x: number; y: number } {
  const radius = total === 1 ? 0 : size * 0.28;
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  return {
    x: size / 2 + Math.cos(angle) * radius - 5,
    y: size / 2 + Math.sin(angle) * radius - 5,
  };
}

/** Staggered half-cycle duration for a dot at the given index. */
export function dotHalfCycleMs(index: number): number {
  return DOT_BASE_HALF_CYCLE_MS + index * DOT_STAGGER_MS;
}
