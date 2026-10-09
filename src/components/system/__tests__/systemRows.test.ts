import type { SystemEdge } from '../../../supabase/systemEdgesMapper';
import { systemGroupHeadsShown, systemGroups, systemRows, SYSTEM_COPY, systemScopeKey, systemSectionView } from '../systemRows';

const edge: SystemEdge = {
  id: 'edge', type: 'supportive',
  source: { id: 'protector', name: 'The Planner', role: 'MANAGER' },
  target: { id: 'exile', name: 'The Worried One', role: 'EXILE' },
  entries: [{ id: 'entry-a', createdAt: '2026-10-01T12:00:00Z' }, { id: 'entry-b', createdAt: '' }],
};
const ready = (value: SystemEdge[]) => ({ status: 'ready' as const, value });

test('empty, failed and loading reads produce the same empty rows', () => {
  expect(systemRows({ status: 'loading' }, [])).toEqual([]);
  expect(systemRows({ status: 'error' }, [])).toEqual([]);
  expect(systemRows(ready([]), [])).toEqual([]);
  expect(SYSTEM_COPY.emptyTitle).toBe('Not enough yet');
});

test('renders tentative support copy, distinct evidence count and safe entry routes', () => {
  const rows = systemRows(ready([{ ...edge, entries: [...edge.entries, edge.entries[0]] }]), []);
  expect(rows).toHaveLength(1);
  expect(rows[0].sentence).toBe('The Planner seems to support The Worried One.');
  expect(rows[0].group).toBe('Showing up together');
  expect(rows[0].count).toBe('Seen in 2 entries');
  expect(rows[0].entries).toHaveLength(2);
  expect(rows[0].entries[0].route).toEqual({ pathname: '/entry/[id]', params: { id: 'entry-a' } });
  expect(rows[0].entries[1].label).toBe('Open entry');
  expect(systemRows(ready([{ ...edge, entries: [edge.entries[0]] }]), [])[0].count).toBe('Seen in 1 entry');
  expect(systemRows(ready([{ ...edge, entries: [{ id: 'bad-date', createdAt: 'bad' }] }]), [])[0].entries[0].label).toBe('Open entry');
});

test('unknown roles use co-occurrence wording without inventing protection', () => {
  expect(systemRows(ready([{ ...edge, source: { ...edge.source, role: 'UNKNOWN' } }]), [])[0].sentence)
    .toBe('The Planner and The Worried One seem to show up together.');
  expect(systemRows(ready([{ ...edge, target: { ...edge.target, role: 'UNKNOWN' } }]), [])[0].sentence)
    .toBe('The Planner and The Worried One seem to show up together.');
});

test('dismissals stay hidden and part detail selects either endpoint, capped at three', () => {
  const edges = Array.from({ length: 5 }, (_, i) => ({ ...edge, id: String(i) }));
  expect(systemRows(ready(edges), ['0'], 'protector').map(r => r.id)).toEqual(['1', '2', '3']);
  expect(systemRows(ready(edges), [], 'exile')).toHaveLength(3);
  expect(systemRows(ready(edges), [], 'other')).toEqual([]);
  expect(systemRows(ready(edges), [])).toHaveLength(5);
});

test('account scopes remount synchronously and unavailable scopes fail closed', () => {
  expect(systemScopeKey(false, 'uid#0')).toBeNull();
  expect(systemScopeKey(true, null)).toBeNull();
  expect(systemScopeKey(true, 'uid#0')).toBe('uid#0:system');
  expect(systemScopeKey(true, 'uid#1', 'part')).toBe('uid#1:part');
});

test('section presentation hides empty part detail and exposes failed corrections', () => {
  expect(systemSectionView(0, false, 'part')).toEqual({ hidden: true, empty: false, heading: SYSTEM_COPY.title, error: null });
  expect(systemSectionView(0, false)).toEqual({ hidden: false, empty: true, heading: null, error: null });
  expect(systemSectionView(1, false, 'part').hidden).toBe(false);
  expect(systemSectionView(0, true).error).toBe(SYSTEM_COPY.dismissError);
});

test('polarized pairs stay hidden until their copy is reviewed (GOO-955)', () => {
  const pair: SystemEdge = { ...edge, id: 'pair', type: 'polarized', target: { id: 'other', name: 'The Risk Taker', role: 'FIREFIGHTER' } };
  expect(systemRows(ready([edge, pair]), [], undefined, false).map(row => row.id)).toEqual(['edge']);
  const reviewed = systemRows(ready([pair]), [], undefined, true);
  expect(reviewed).toHaveLength(1);
  expect(reviewed[0].group).toBe('Pulling in different directions');
  expect(reviewed[0].sentence).toBe('The Planner and The Risk Taker seem to pull in different directions.');
});

test('a mixed list groups rows under their own headings, together first (GOO-979)', () => {
  const pair: SystemEdge = { ...edge, id: 'pair', type: 'polarized', target: { id: 'other', name: 'The Risk Taker', role: 'FIREFIGHTER' } };
  const rows = systemRows(ready([pair, edge, { ...edge, id: 'edge-2' }]), [], undefined, true);
  expect(systemGroups(rows).map(g => [g.heading, g.rows.map(r => r.id)])).toEqual([
    ['Showing up together', ['edge', 'edge-2']],
    ['Pulling in different directions', ['pair']],
  ]);
  expect(systemGroups(systemRows(ready([edge]), [])).map(g => g.heading)).toEqual(['Showing up together']);
  expect(systemGroups([])).toEqual([]);
});

test('group heads: always on the system screen, on part detail only when both groups show', () => {
  expect(systemGroupHeadsShown(1)).toBe(true);
  expect(systemGroupHeadsShown(1, 'part')).toBe(false);
  expect(systemGroupHeadsShown(2, 'part')).toBe(true);
});

test('a protector-first row offers its Visit by ids only (GOO-979)', () => {
  const pair: SystemEdge = { ...edge, id: 'pair', type: 'polarized', target: { id: 'other', name: 'The Risk Taker', role: 'FIREFIGHTER' } };
  const [support, polar] = systemRows(ready([edge, pair]), [], undefined, true, false);
  expect(support.visit).toEqual({
    label: 'Visit The Planner first',
    route: { pathname: '/visit/[partId]', params: { partId: 'protector', edgeId: 'edge' } },
  });
  expect(polar.visit).toBeNull();
  expect(systemRows(ready([{ ...edge, source: { ...edge.source, role: 'UNKNOWN' } }]), [], undefined, true)[0].visit).toBeNull();
  expect(systemRows(ready([edge]), [], undefined, false)[0].visit).toBeNull();
});

test('a polarized row offers both sides by edge id once its own copy is reviewed too (GOO-979)', () => {
  const pair: SystemEdge = { ...edge, id: 'pair', type: 'polarized', target: { id: 'other', name: 'The Risk Taker', role: 'FIREFIGHTER' } };
  expect(systemRows(ready([pair]), [], undefined, true, true)[0].visit).toEqual({
    label: 'Hear both sides', route: { pathname: '/both-sides/[edgeId]', params: { edgeId: 'pair' } },
  });
  expect(systemRows(ready([pair]), [], undefined, true, false)[0].visit).toBeNull();
});
