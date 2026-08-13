import { partStanceLabel } from '../partStanceLabel';

describe('partStanceLabel', () => {
  it('maps each of the five recorded stances to a user-facing word', () => {
    expect(partStanceLabel('blended')).toBe('blended');
    expect(partStanceLabel('critical')).toBe('critical');
    expect(partStanceLabel('observing')).toBe('observing');
    expect(partStanceLabel('curious')).toBe('curious');
    expect(partStanceLabel('compassionate')).toBe('compassionate');
  });

  it('returns null for a value outside the vocabulary (no chip renders)', () => {
    expect(partStanceLabel('confident')).toBeNull();
    expect(partStanceLabel('self')).toBeNull();
    expect(partStanceLabel('unknown')).toBeNull();
  });

  it('does NOT coerce a differently-spelled value — that value did not come from the worker', () => {
    expect(partStanceLabel('Curious')).toBeNull();
    expect(partStanceLabel('BLENDED')).toBeNull();
    expect(partStanceLabel(' curious ')).toBeNull();
    expect(partStanceLabel('compassionate ')).toBeNull();
  });

  it('returns null for an empty string', () => {
    expect(partStanceLabel('')).toBeNull();
  });

  it('returns null for an absent stance — historical rows are never back-filled with a guess', () => {
    expect(partStanceLabel(null)).toBeNull();
    expect(partStanceLabel(undefined)).toBeNull();
  });

  it('never returns a default — an unrecognised stance has no fallback, unlike a role', () => {
    // partRoleGlyph falls back to 'tag' / 'Unsettled'; this must not acquire an
    // equivalent, or an absent stance would start asserting something.
    for (const value of ['', 'Blended', 'neutral', 'ambivalent', 'CURIOUS']) {
      expect(partStanceLabel(value)).toBeNull();
    }
  });

  it('does not expose an ordering that could be averaged or scored', () => {
    const labels = ['blended', 'critical', 'observing', 'curious', 'compassionate'].map(partStanceLabel);
    for (const label of labels) {
      expect(typeof label).toBe('string');
      expect(Number.isNaN(Number(label))).toBe(true);
    }
  });
});

describe('prototype-collision inputs', () => {
  /**
   * The lookup table is an object literal, so it inherits from Object.prototype and a
   * bare `STANCE_LABELS[stance]` returns a FUNCTION for these keys. `?? null` cannot
   * catch that, because a function is neither null nor undefined — the chip would have
   * rendered a function. Not reachable from the database (the CHECK admits only the five
   * or NULL), but the contract is that any unrecognised string yields null.
   */
  it.each(['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf'])(
    'returns null for %s rather than a prototype member',
    (key) => {
      expect(partStanceLabel(key)).toBeNull();
    },
  );
});
