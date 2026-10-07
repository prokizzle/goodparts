import { APPEARANCE_PREVIEW_LIMIT, appearanceToggle, appearanceWindow } from '../appearanceWindow';

const rows = (n: number) => Array.from({ length: n }, (_, i) => `row-${i}`);

describe('appearanceWindow', () => {
  it('previews three rows by default', () => {
    expect(APPEARANCE_PREVIEW_LIMIT).toBe(3);
  });

  it('shows only the first rows while collapsed', () => {
    const items = rows(5);
    const view = appearanceWindow(items, false);
    expect(view.visible).toEqual(['row-0', 'row-1', 'row-2']);
    expect(view.canToggle).toBe(true);
    expect(view.total).toBe(5);
  });

  it('shows every row once expanded', () => {
    const items = rows(5);
    expect(appearanceWindow(items, true).visible).toEqual(items);
  });

  it('offers no toggle when the list fits within the limit', () => {
    for (const n of [0, 1, 3]) {
      const view = appearanceWindow(rows(n), false);
      expect(view.visible).toHaveLength(n);
      expect(view.canToggle).toBe(false);
    }
    expect(appearanceWindow(rows(3), true).canToggle).toBe(false);
  });

  it('honours a custom limit', () => {
    expect(appearanceWindow(rows(5), false, 4).visible).toHaveLength(4);
    expect(appearanceWindow(rows(4), false, 4).canToggle).toBe(false);
  });

  it('never mutates the rows it is given', () => {
    const items = Object.freeze(rows(5));
    const view = appearanceWindow(items, false);
    expect(view.visible).not.toBe(items);
    expect(items).toHaveLength(5);
  });
});

describe('appearanceToggle', () => {
  it('offers to show all, with the count, while collapsed', () => {
    expect(appearanceToggle(12, false)).toEqual({
      label: 'Show all (12)',
      accessibilityLabel: 'Show all 12 places this part showed up',
    });
  });

  it('offers to show fewer once expanded', () => {
    expect(appearanceToggle(12, true)).toEqual({
      label: 'Show fewer',
      accessibilityLabel: `Show fewer: the first ${APPEARANCE_PREVIEW_LIMIT} of 12 places this part showed up`,
    });
  });

  it('names the limit it is given', () => {
    expect(appearanceToggle(9, true, 4).accessibilityLabel).toBe(
      'Show fewer: the first 4 of 9 places this part showed up',
    );
  });
});
