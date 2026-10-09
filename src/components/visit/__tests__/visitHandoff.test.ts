import type { SystemEdge } from '../../../supabase/systemEdgesMapper';
import { visitHandoffFrom, visitHandoffNeeded } from '../visitHandoff';

// GOO-979: a Visit opened from a system edge re-resolves the edge from its id. The route never
// carries a name, so the opener comes from the read, and a gone edge leaves a plain Visit.

const edge: SystemEdge = {
  id: 'edge', type: 'supportive',
  source: { id: 'planner', name: 'The Planner', role: 'MANAGER' },
  target: { id: 'small', name: 'The Small One', role: 'EXILE' },
  entries: [],
};
const ready = (value: SystemEdge[]) => ({ status: 'ready' as const, value });

test('reads the edge only when opened from one, and only once its copy is reviewed', () => {
  expect(visitHandoffNeeded('edge', true)).toBe(true);
  expect(visitHandoffNeeded(undefined, true)).toBe(false);
  expect(visitHandoffNeeded('', true)).toBe(false);
  expect(visitHandoffNeeded('edge', false)).toBe(false);
  expect(visitHandoffNeeded('edge')).toBe(true);
});

test('resolves the protector-first handoff for the protector being visited', () => {
  const handoff = visitHandoffFrom(ready([edge]), 'planner', 'edge', true);
  expect(handoff?.kind).toBe('protector_first');
  expect(handoff?.opener).toBe('The Planner may be looking out for The Small One. You can get to know The Planner first.');
  expect(handoff?.guarded).toEqual({ id: 'small', name: 'The Small One' });
});

test('anything else is a plain Visit: loading, failed, gone, another part, another kind, unreviewed; reviewed by default', () => {
  expect(visitHandoffFrom({ status: 'loading' }, 'planner', 'edge', true)).toBeNull();
  expect(visitHandoffFrom({ status: 'error' }, 'planner', 'edge', true)).toBeNull();
  expect(visitHandoffFrom(ready([]), 'planner', 'edge', true)).toBeNull();
  expect(visitHandoffFrom(ready([edge]), 'planner', 'other-edge', true)).toBeNull();
  expect(visitHandoffFrom(ready([edge]), 'planner', undefined, true)).toBeNull();
  expect(visitHandoffFrom(ready([edge]), 'small', 'edge', true)).toBeNull();
  expect(visitHandoffFrom(ready([{ ...edge, type: 'polarized' }]), 'planner', 'edge', true)).toBeNull();
  expect(visitHandoffFrom(ready([edge]), 'planner', 'edge', false)).toBeNull();
  expect(visitHandoffFrom(ready([edge]), 'planner', 'edge')?.kind).toBe('protector_first');
});
