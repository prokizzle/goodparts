import type { DimensionValue } from 'react-native';

/** Spread onto the ONE container that stands for a loading region, so a screen
 *  reader announces "Loading" once instead of focusing each grey block. */
export const LOADING_REGION_A11Y = {
  accessible: true,
  accessibilityRole: 'progressbar',
  accessibilityLabel: 'Loading',
  accessibilityState: { busy: true },
} as const;

/** Text-block rhythm: the last line of a multi-line block runs short, the way
 *  real paragraphs end. A single line stays full width. */
export function skeletonLineWidth(index: number, count: number): DimensionValue {
  return count > 1 && index === count - 1 ? '60%' : '100%';
}
