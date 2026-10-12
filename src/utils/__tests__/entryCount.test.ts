import { entryCountLabel } from '../entryCount';

// GOO-1070: list rows read "1 entries" for a part or person met once.
describe('entryCountLabel', () => {
  it.each([
    [0, '0 entries'],
    [1, '1 entry'],
    [2, '2 entries'],
  ])('labels %i as %s', (count, label) => {
    expect(entryCountLabel(count)).toBe(label);
  });
});
