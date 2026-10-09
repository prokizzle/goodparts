import { SYSTEM_BOTH_SIDES_COPY } from '../../../data/systemBothSidesCopy';
import { tooBlendedOffer } from '../tooBlended';

// GOO-979: opened from a system edge, a Visit or both sides offers Self-Finding before the user
// starts writing, once the offer's copy is reviewed.

test('opens Self-Finding before anything is written', () => {
  expect(tooBlendedOffer(true, false, true)).toEqual({ label: SYSTEM_BOTH_SIDES_COPY.tooBlended, route: '/self-finding' });
});

test.each([
  ['not opened from an edge', false, false, true],
  ['already writing', true, true, true],
  ['the copy is unreviewed', true, false, false],
])('offers nothing when %s', (_label, fromEdge, writing, reviewed) => {
  expect(tooBlendedOffer(fromEdge, writing, reviewed)).toBeNull();
});

test('defaults to the both-sides review flag, reviewed by Nick on 2026-10-08', () => {
  expect(tooBlendedOffer(true, false)).toEqual({ label: SYSTEM_BOTH_SIDES_COPY.tooBlended, route: '/self-finding' });
});
