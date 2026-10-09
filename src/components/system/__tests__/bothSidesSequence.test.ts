import type { SystemEdge } from '../../../supabase/systemEdgesMapper';
import { SYSTEM_HANDOFF_COPY } from '../../../data/systemHandoffCopy';
import { SYSTEM_BOTH_SIDES_COPY } from '../../../data/systemBothSidesCopy';
import {
  bothSidesFrom,
  bothSidesNeeded,
  bothSidesRoute,
  bothSidesStepView,
} from '../bothSidesSequence';

// GOO-979: the both-sides screen re-reads its edge by id, hears each side in turn, and shows only
// once both the prompts (handoff copy) and its own chrome (both-sides copy) are reviewed.

const polarized: SystemEdge = {
  id: 'apart', type: 'polarized',
  source: { id: 'planner', name: 'The Planner', role: 'MANAGER' },
  target: { id: 'risk', name: 'The Risk Taker', role: 'FIREFIGHTER' },
  entries: [],
};
const supportive: SystemEdge = { ...polarized, id: 'together', type: 'supportive' };
const ready = (value: SystemEdge[]) => ({ status: 'ready' as const, value });

describe('bothSidesRoute', () => {
  it('carries the edge id only', () => {
    expect(bothSidesRoute('apart')).toEqual({ pathname: '/both-sides/[edgeId]', params: { edgeId: 'apart' } });
  });
});

describe('bothSidesNeeded', () => {
  it.each([
    [true, true, true],
    [false, true, false],
    [true, false, false],
  ])('handoff reviewed %s and both-sides reviewed %s: %s', (handoff, copy, expected) => {
    expect(bothSidesNeeded(handoff, copy)).toBe(expected);
  });
});

describe('bothSidesFrom', () => {
  it('hears the first side, then the second, then the closing reflection', () => {
    const steps = bothSidesFrom(ready([supportive, polarized]), 'apart', true, true);
    expect(steps?.map(step => step.prompt)).toEqual([
      SYSTEM_HANDOFF_COPY.sideWants('The Planner'),
      SYSTEM_HANDOFF_COPY.sideFears('The Planner', 'The Risk Taker'),
      SYSTEM_HANDOFF_COPY.sideWants('The Risk Taker'),
      SYSTEM_HANDOFF_COPY.sideFears('The Risk Taker', 'The Planner'),
      SYSTEM_HANDOFF_COPY.bothSidesNote,
    ]);
  });

  it.each([
    ['loading', { status: 'loading' as const }, 'apart'],
    ['unreadable', { status: 'error' as const }, 'apart'],
    ['gone', ready([supportive]), 'apart'],
    ['not polarized', ready([supportive]), 'together'],
  ])('is null when the edge is %s', (_label, view, edgeId) => {
    expect(bothSidesFrom(view, edgeId, true, true)).toBeNull();
  });

  it.each([[false, true], [true, false]])('is null unless both copies are reviewed (%s, %s)', (handoff, copy) => {
    expect(bothSidesFrom(ready([polarized]), 'apart', handoff, copy)).toBeNull();
  });
});

describe('bothSidesStepView', () => {
  const steps = bothSidesFrom(ready([polarized]), 'apart', true, true)!;

  it('offers Next until the last step, then Done', () => {
    expect(bothSidesStepView(steps, 0)).toMatchObject({ prompt: steps[0].prompt, last: false, action: SYSTEM_BOTH_SIDES_COPY.next });
    expect(bothSidesStepView(steps, 4)).toMatchObject({ prompt: steps[4].prompt, last: true, action: SYSTEM_BOTH_SIDES_COPY.done });
  });

  it('holds an index past either end at that end', () => {
    expect(bothSidesStepView(steps, 9).prompt).toBe(steps[4].prompt);
    expect(bothSidesStepView(steps, -1).prompt).toBe(steps[0].prompt);
  });
});
