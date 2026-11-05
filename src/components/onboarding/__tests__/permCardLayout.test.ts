import { ACCESSIBILITY_FONT_SCALE } from '../../settings/settingsRowLayout';
import { permCardLayout, UNAVAILABLE_MAX_WIDTH } from '../permCardLayout';

describe('permCardLayout (goodparts-5kdf)', () => {
  it('keeps the row layout up to the largest standard size', () => {
    for (const scale of [1, 23 / 17]) {
      const layout = permCardLayout(scale);
      expect(layout.stacked).toBe(false);
      expect(layout.card).toMatchObject({ flexDirection: 'row', alignItems: 'center' });
      // The icon and text take the room the control leaves, as the old `text: { flex: 1 }` did.
      expect(layout.head).toMatchObject({ flexDirection: 'row', flex: 1 });
      expect(layout.unavailableText).toEqual({ flexShrink: 1, textAlign: 'right', maxWidth: UNAVAILABLE_MAX_WIDTH });
      // The badge stays beside the title, as before: no wrap, no shrink.
      expect(layout.titleRow).toEqual({ flexDirection: 'row', alignItems: 'center', gap: expect.any(Number) });
      expect(layout.title).toEqual({});
    }
  });

  it('stacks the control under the icon and text from the first accessibility size', () => {
    for (const scale of [ACCESSIBILITY_FONT_SCALE, 28 / 17, 40 / 17]) {
      const layout = permCardLayout(scale);
      expect(layout.stacked).toBe(true);
      expect(layout.card).toMatchObject({ flexDirection: 'column', alignItems: 'flex-start' });
      // The icon sits above the text, so the title gets the card's full width.
      expect(layout.head).toMatchObject({ flexDirection: 'column', alignSelf: 'stretch' });
      expect(layout.head).not.toHaveProperty('flex');
      // Left-aligned under the text, with no width cap to break the note mid-word.
      expect(layout.unavailableText).toEqual({ textAlign: 'left' });
    }
  });

  it('lets the title shrink and the Required badge wrap to its own line when stacked', () => {
    const layout = permCardLayout(40 / 17);
    expect(layout.titleRow).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    expect(layout.title).toEqual({ flexShrink: 1 });
  });

  it('keeps the row layout when the scale is unknown', () => {
    expect(permCardLayout(Number.NaN).stacked).toBe(false);
  });
});
