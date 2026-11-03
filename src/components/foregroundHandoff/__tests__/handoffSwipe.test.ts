import {
  claimsHandoffDrag,
  dismissesOnRelease,
  handoffDragOffset,
  HANDOFF_DISMISS_DISTANCE,
  HANDOFF_DISMISS_VELOCITY,
  HANDOFF_DRAG_SLOP,
} from '../handoffSwipe';

describe('claimsHandoffDrag', () => {
  it('leaves a tap, and a small wobble, to the toast', () => {
    expect(claimsHandoffDrag(0, 0)).toBe(false);
    expect(claimsHandoffDrag(2, -HANDOFF_DRAG_SLOP)).toBe(false);
  });

  it('takes a vertical drag past the slop, either way', () => {
    expect(claimsHandoffDrag(3, -(HANDOFF_DRAG_SLOP + 1))).toBe(true);
    expect(claimsHandoffDrag(3, HANDOFF_DRAG_SLOP + 1)).toBe(true);
  });

  it('leaves a sideways drag alone', () => {
    expect(claimsHandoffDrag(40, -20)).toBe(false);
  });
});

describe('handoffDragOffset', () => {
  it('follows the finger up and stays put when it moves down', () => {
    expect(handoffDragOffset(-18)).toBe(-18);
    expect(handoffDragOffset(25)).toBe(0);
  });
});

describe('dismissesOnRelease', () => {
  it('dismisses a drag carried far enough up', () => {
    expect(dismissesOnRelease(-HANDOFF_DISMISS_DISTANCE, 0)).toBe(true);
    expect(dismissesOnRelease(-(HANDOFF_DISMISS_DISTANCE - 1), 0)).toBe(false);
  });

  it('dismisses an upward flick from a short drag', () => {
    expect(dismissesOnRelease(-10, -HANDOFF_DISMISS_VELOCITY)).toBe(true);
    expect(dismissesOnRelease(-10, HANDOFF_DISMISS_VELOCITY)).toBe(false);
  });
});
