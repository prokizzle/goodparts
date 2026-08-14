import { ActiveOpacity } from '../interaction';

describe('ActiveOpacity (GOO-440)', () => {
  it('is the single designed press-fade value', () => {
    // 0.7 is what the designed sites (IconButton, FilterChip at 0.74) already
    // converged near; the token exists so the other 58 touchables stop falling
    // through to React Native's default 0.2 flash.
    expect(ActiveOpacity).toBe(0.7);
  });

  it('is a visible fade but nowhere near the library default', () => {
    expect(ActiveOpacity).toBeGreaterThanOrEqual(0.5);
    expect(ActiveOpacity).toBeLessThan(1);
  });
});
