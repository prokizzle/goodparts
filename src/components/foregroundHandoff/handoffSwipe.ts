/** How far up (points) a drag must carry the toast before letting go dismisses it. */
export const HANDOFF_DISMISS_DISTANCE = 32;
/** An upward flick this fast (points per ms) dismisses it from a shorter drag. */
export const HANDOFF_DISMISS_VELOCITY = 0.5;
/** Movement before a touch counts as a drag; anything less stays a tap on the toast. */
export const HANDOFF_DRAG_SLOP = 8;

/** A touch that moved mostly vertically, past the slop, becomes the toast's drag. */
export function claimsHandoffDrag(dx: number, dy: number): boolean {
  return Math.abs(dy) > HANDOFF_DRAG_SLOP && Math.abs(dy) > Math.abs(dx);
}

/** The toast follows an upward drag; it does not move down, away from the edge it leaves by. */
export function handoffDragOffset(dy: number): number {
  return Math.min(dy, 0);
}

/** Letting go far enough up, or flicking up, dismisses; anything else returns the toast. */
export function dismissesOnRelease(dy: number, vy: number): boolean {
  return dy <= -HANDOFF_DISMISS_DISTANCE || vy <= -HANDOFF_DISMISS_VELOCITY;
}
