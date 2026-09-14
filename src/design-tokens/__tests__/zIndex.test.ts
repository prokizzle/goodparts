import { ZIndex } from '../zIndex';

describe('ZIndex', () => {
  it('pins the values the app already stacked with', () => {
    expect(ZIndex).toEqual({ base: 0, raised: 1, header: 10, overlay: 100, toast: 1000 });
  });

  it('ascends, so each named layer sits above the one before it', () => {
    const values = Object.values(ZIndex);
    expect(values).toEqual([...values].sort((a, b) => a - b));
  });
});
