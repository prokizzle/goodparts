import { PART_STANCES, PART_STANCE_PICKER_ORDER, isPartStance } from '../partStances';
import { partStanceLabel } from '../../components/partStanceLabel';

// GOO-609: the stance words a part Visit may send. The database checks the same five (GOO-607);
// backend/scripts/visit-stances.test.mjs fails if the two lists drift.

describe('PART_STANCES', () => {
  it('is the five words of the GOO-377 vocabulary, in its order', () => {
    expect(PART_STANCES).toEqual(['blended', 'critical', 'observing', 'curious', 'compassionate']);
  });

  it('is displayable: every word the app can send has its own label', () => {
    for (const stance of PART_STANCES) {
      expect(partStanceLabel(stance)).toBe(stance);
    }
  });
});

describe('PART_STANCE_PICKER_ORDER', () => {
  // The vocabulary is roughly ordered, so offering it in that order would read as a ladder.
  it('offers the same words alphabetically, not in the vocabulary order', () => {
    expect(PART_STANCE_PICKER_ORDER).toEqual(['blended', 'compassionate', 'critical', 'curious', 'observing']);
    expect(PART_STANCE_PICKER_ORDER).not.toEqual(PART_STANCES);
  });
});

describe('isPartStance', () => {
  it.each(PART_STANCES)('accepts %s', (stance) => {
    expect(isPartStance(stance)).toBe(true);
  });

  // Exact and case-sensitive, like partStanceLabel: the server does not trim or fold case either.
  it.each(['Curious', ' curious', 'toString', '', null, undefined, 3])('refuses %p', (value) => {
    expect(isPartStance(value)).toBe(false);
  });
});
