import type { SystemEdge } from '../../../supabase/systemEdgesMapper';
import { SYSTEM_HANDOFF_COPY_REVIEWED } from '../../../data/systemHandoffCopy';
import { bothSidesSteps, protectedPartOffer, systemHandoff } from '../systemHandoffs';

const supportive: SystemEdge = {
  id: 'edge', type: 'supportive',
  source: { id: 'planner', name: 'The Planner', role: 'manager' },
  target: { id: 'small', name: 'The Small One', role: 'EXILE' },
  entries: [],
};
const polarized: SystemEdge = {
  ...supportive, id: 'pair', type: 'polarized',
  target: { id: 'risk', name: 'The Risk Taker', role: 'FIREFIGHTER' },
};
const granted = { kind: 'settled', status: 'granted' } as const;

test('ships reviewed (Nick, 2026-10-07), and the flag still hides everything when off', () => {
  expect(SYSTEM_HANDOFF_COPY_REVIEWED).toBe(true);
  expect(systemHandoff(supportive)?.kind).toBe('protector_first');
  expect(systemHandoff(supportive, false)).toBeNull();
  expect(systemHandoff(polarized, false)).toBeNull();
  expect(protectedPartOffer(systemHandoff(supportive, true), granted, false)).toBeNull();
});

test('a supportive edge from a known protector opens that protector first', () => {
  expect(systemHandoff(supportive, true)).toEqual({
    kind: 'protector_first', edgeId: 'edge',
    protector: { id: 'planner', name: 'The Planner' },
    guarded: { id: 'small', name: 'The Small One' },
    action: 'Visit The Planner first',
    opener: 'The Planner may be looking out for The Small One. You can get to know The Planner first.',
    route: { pathname: '/visit/[partId]', params: { partId: 'planner', edgeId: 'edge' } },
  });
});

test('an UNKNOWN source has no protector to visit first', () => {
  expect(systemHandoff({ ...supportive, source: { ...supportive.source, role: 'UNKNOWN' } }, true)).toBeNull();
});

test('a polarized pair offers both sides', () => {
  expect(systemHandoff(polarized, true)).toEqual({
    kind: 'both_sides', edgeId: 'pair',
    sides: [{ id: 'planner', name: 'The Planner' }, { id: 'risk', name: 'The Risk Taker' }],
    action: 'Hear both sides',
  });
});

test('the protected part is offered only on a settled grant', () => {
  const handoff = systemHandoff(supportive, true);
  expect(protectedPartOffer(handoff, granted, true)).toEqual({
    label: 'Visit The Small One too?',
    route: { pathname: '/visit/[partId]', params: { partId: 'small' } },
  });
  for (const read of [
    { kind: 'settled', status: 'not_yet' }, { kind: 'settled', status: 'revoked' },
    { kind: 'settled', status: null }, { kind: 'loading' }, { kind: 'not_needed' },
  ] as const) {
    expect(protectedPartOffer(handoff, read, true)).toBeNull();
  }
  expect(protectedPartOffer(systemHandoff(polarized, true), granted, true)).toBeNull();
  expect(protectedPartOffer(null, granted, true)).toBeNull();
});

test('both sides hears each side in turn, then an optional note', () => {
  const a = { id: 'planner', name: 'The Planner' };
  const b = { id: 'risk', name: 'The Risk Taker' };
  expect(bothSidesSteps(a, b)).toEqual([
    { side: a, prompt: 'What does The Planner want for you?', optional: false },
    { side: a, prompt: 'What is The Planner afraid would happen if The Risk Taker got its way?', optional: false },
    { side: b, prompt: 'What does The Risk Taker want for you?', optional: false },
    { side: b, prompt: 'What is The Risk Taker afraid would happen if The Planner got its way?', optional: false },
    { side: null, prompt: 'Anything you want to remember about these two? This is optional.', optional: true },
  ]);
});
