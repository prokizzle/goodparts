import { Motion } from '../../../design-tokens/motion';
import {
  CARD_ENTRANCE_MAX_SLOT,
  CARD_ENTRANCE_RISE,
  CARD_ENTRANCE_STEP_MS,
  cardEntrance,
  entranceReduceMotion,
} from '../cardEntranceMotion';

describe('cardEntrance', () => {
  it('staggers cards top to bottom with a drift and a fade', () => {
    expect(cardEntrance(0, false)).toEqual({ delay: 0, duration: Motion.gentle, rise: CARD_ENTRANCE_RISE });
    expect(cardEntrance(2, false).delay).toBe(2 * CARD_ENTRANCE_STEP_MS);
  });

  it('caps the stagger so a long list never waits on its tail', () => {
    const cap = CARD_ENTRANCE_MAX_SLOT * CARD_ENTRANCE_STEP_MS;
    expect(cardEntrance(CARD_ENTRANCE_MAX_SLOT, false).delay).toBe(cap);
    expect(cardEntrance(40, false).delay).toBe(cap);
  });

  it('treats a negative or fractional slot as a whole slot from zero', () => {
    expect(cardEntrance(-3, false).delay).toBe(0);
    expect(cardEntrance(1.7, false).delay).toBe(CARD_ENTRANCE_STEP_MS);
  });

  it('under Reduce Motion keeps a short fade with no drift and no stagger', () => {
    expect(cardEntrance(4, true)).toEqual({ delay: 0, duration: Motion.fast, rise: 0 });
  });
});

describe('entranceReduceMotion', () => {
  it('follows the live value once it is known', () => {
    expect(entranceReduceMotion(true, false)).toBe(true);
    expect(entranceReduceMotion(false, true)).toBe(false);
  });

  it('uses the launch value while the live check is pending', () => {
    expect(entranceReduceMotion(null, true)).toBe(true);
    expect(entranceReduceMotion(null, false)).toBe(false);
  });
});
