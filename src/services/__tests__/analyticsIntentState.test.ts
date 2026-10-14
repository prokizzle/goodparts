import {
  EMPTY_ANALYTICS_INTENTS,
  MAX_OWN_REVOKES,
  UNBOUND,
  analyticsClientKey,
  analyticsIntentOfText,
  analyticsIntentFor,
  analyticsRevokeClientKey,
  bindUnboundAnalyticsGrant,
  claimAskedFor,
  newAnalyticsGrant,
  newAnalyticsRevoke,
  parseAnalyticsIntents,
  serializeAnalyticsIntents,
  withAnalyticsIntent,
  withClaimAsked,
  withOwnRevokeRecorded,
  withoutAnalyticsIntent,
  withoutOutdatedAnalyticsGrants,
  type AnalyticsIntent,
  type AnalyticsIntents,
} from '../analyticsIntentState';

const grant: AnalyticsIntent = { kind: 'grant', at: 5, version: '2026-10-08', channel: 'app_onboarding' };
const revoke: AnalyticsIntent = { kind: 'revoke', at: 9 };

describe('parseAnalyticsIntents', () => {
  it('reads nothing stored, or anything unreadable, as no intents', () => {
    expect(parseAnalyticsIntents(null)).toEqual(EMPTY_ANALYTICS_INTENTS);
    expect(parseAnalyticsIntents('not json')).toEqual(EMPTY_ANALYTICS_INTENTS);
    expect(parseAnalyticsIntents('null')).toEqual(EMPTY_ANALYTICS_INTENTS);
    expect(parseAnalyticsIntents('[]')).toEqual(EMPTY_ANALYTICS_INTENTS);
    // Another store's record (a shared mock, an old key) is not ours.
    expect(parseAnalyticsIntents(JSON.stringify({ choice: 'cloud' }))).toEqual(EMPTY_ANALYTICS_INTENTS);
  });

  it('round-trips what it writes', () => {
    const state = {
      ...withClaimAsked(withAnalyticsIntent(withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', grant), 'u2', revoke), 'u3'),
      revokedAt: { u4: 77 },
    };
    expect(parseAnalyticsIntents(serializeAnalyticsIntents(state))).toEqual(state);
  });

  it('drops entries it cannot read, keeping the rest', () => {
    const raw = JSON.stringify({
      v: 1,
      intents: {
        good: grant,
        badKind: { kind: 'other', at: 1 },
        badAt: { kind: 'revoke', at: 'x' },
        badGrant: { kind: 'grant', at: 1, version: 2, channel: 'app_settings' },
        badChannel: { kind: 'grant', at: 1, version: 'v', channel: 'app_record_prompt' },
        notObject: 3,
      },
      claimAsked: ['u1', 4],
      revokedAt: { u1: 10, u2: 'x', u3: null },
    });
    expect(parseAnalyticsIntents(raw)).toEqual({ intents: { good: grant }, claimAsked: ['u1'], revokedAt: { u1: 10 } });
  });

  it('keeps the revokes a grant\'s maker saw, dropping ids it cannot read (GOO-969)', () => {
    const seen = { ...grant, seenRevokes: [3, 'x', 1.5, 4] };
    const raw = JSON.stringify({ v: 1, intents: { u1: seen, u2: { ...grant, seenRevokes: 'x' } } });
    expect(parseAnalyticsIntents(raw).intents).toEqual({ u1: { ...grant, seenRevokes: [3, 4] }, u2: grant });
  });

  it('keeps the own revokes an answer waits behind, dropping instants it cannot read (GOO-969)', () => {
    const behind = { ...grant, afterRevokes: [4], knownRevokeAt: 3 };
    const again = { kind: 'revoke', at: 9, afterRevokes: [2, 4] };
    const many = Array.from({ length: MAX_OWN_REVOKES + 2 }, (_, i) => i);
    const raw = JSON.stringify({
      v: 1,
      intents: {
        u1: behind,
        u2: again,
        u3: { ...grant, afterRevokes: 'x', knownRevokeAt: null },
        u4: { ...revoke, afterRevokes: ['x'] },
        u5: { ...revoke, afterRevokes: [1, 'x', 3] },
        u6: { ...revoke, afterRevokes: many },
      },
    });
    expect(parseAnalyticsIntents(raw).intents).toEqual({
      u1: behind,
      u2: again,
      u3: grant,
      u4: revoke,
      u5: { ...revoke, afterRevokes: [1, 3] },
      u6: { ...revoke, afterRevokes: many.slice(-MAX_OWN_REVOKES) },
    });
  });

  it('reads missing fields as empty', () => {
    expect(parseAnalyticsIntents(JSON.stringify({ v: 1 }))).toEqual(EMPTY_ANALYTICS_INTENTS);
    expect(parseAnalyticsIntents(JSON.stringify({ v: 1, intents: [], claimAsked: 'u1' }))).toEqual(
      EMPTY_ANALYTICS_INTENTS,
    );
  });
});

describe('intents', () => {
  it('keeps one intent per account, the latest replacing the last, never mutating', () => {
    const first = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', grant);
    const second = withAnalyticsIntent(first, 'u1', revoke);
    expect(analyticsIntentFor(first, 'u1')).toEqual(grant);
    expect(analyticsIntentFor(second, 'u1')).toEqual(revoke);
    expect(analyticsIntentFor(second, 'u2')).toBeNull();
    expect(EMPTY_ANALYTICS_INTENTS.intents).toEqual({});
  });

  it('clears an intent only if it is still the one that was sent', () => {
    const state = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', revoke);
    expect(withoutAnalyticsIntent(state, 'u1', 8)).toBe(state);
    expect(withoutAnalyticsIntent(state, 'u2', 9)).toBe(state);
    expect(analyticsIntentFor(withoutAnalyticsIntent(state, 'u1', 9), 'u1')).toBeNull();
  });

  it('never clears a newer answer of another kind made in the same millisecond', () => {
    const state = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', { ...grant, at: 9 });
    expect(withoutAnalyticsIntent(state, 'u1', 9, 'revoke')).toBe(state);
    expect(analyticsIntentFor(withoutAnalyticsIntent(state, 'u1', 9, 'grant'), 'u1')).toBeNull();
  });
});

describe('newAnalyticsGrant (GOO-969)', () => {
  const input = { now: 50, version: 'v', channel: 'app_settings' as const, seen: { ids: [3], latestAt: null } };

  it('keeps the device time with no revoke to order after', () => {
    expect(newAnalyticsGrant(EMPTY_ANALYTICS_INTENTS, 'u1', input)).toEqual({
      kind: 'grant', at: 50, version: 'v', channel: 'app_settings', seenRevokes: [3],
    });
  });

  it("is stamped after the later of the ledger's revokes and the server's recorded instant, which it knew", () => {
    const state = { ...EMPTY_ANALYTICS_INTENTS, revokedAt: { u1: 80 } };
    expect(newAnalyticsGrant(state, 'u1', { ...input, seen: { ids: [], latestAt: 60 } })).toMatchObject({ at: 81, knownRevokeAt: 80 });
    expect(newAnalyticsGrant(state, 'u1', { ...input, seen: { ids: [], latestAt: 90 } })).toMatchObject({ at: 91, knownRevokeAt: 90 });
    expect(newAnalyticsGrant(state, 'u2', input).at).toBe(50);
  });

  it("waits behind its own unrecorded revoke, crediting none of the rows it may stamp", () => {
    const pending = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', revoke);
    expect(newAnalyticsGrant(pending, 'u1', input)).toMatchObject({ afterRevokes: [9], seenRevokes: [3] });
    const again = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', { kind: 'revoke', at: 9, afterRevokes: [4] });
    expect(newAnalyticsGrant(again, 'u1', input)).toMatchObject({ afterRevokes: [4, 9] });
    const behind = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', { ...grant, afterRevokes: [4] });
    expect(newAnalyticsGrant(behind, 'u1', input)).toMatchObject({ afterRevokes: [4] });
    expect(newAnalyticsGrant(withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', grant), 'u1', input)).not.toHaveProperty('afterRevokes');
  });
});

// GOO-1015: the newest server revoke instant a grant had seen, which the server refuses it past.
describe('the revoke instant a grant has seen (GOO-1015)', () => {
  const input = { now: 50, version: 'v', channel: 'app_settings' as const, seen: { ids: [], latestAt: null } };

  it('is not claimed when the ledger answer did not say', () => {
    expect(newAnalyticsGrant(EMPTY_ANALYTICS_INTENTS, 'u1', input)).not.toHaveProperty('seenRevokeAt');
    expect(newAnalyticsGrant(EMPTY_ANALYTICS_INTENTS, 'u1', { ...input, seenAt: undefined })).not.toHaveProperty('seenRevokeAt');
  });

  it('is none (0) when the answer showed none, and the later of it and this device\'s own recorded off', () => {
    expect(newAnalyticsGrant(EMPTY_ANALYTICS_INTENTS, 'u1', { ...input, seenAt: null })).toMatchObject({ seenRevokeAt: 0 });
    const own = { ...EMPTY_ANALYTICS_INTENTS, revokedAt: { u1: 80 } };
    expect(newAnalyticsGrant(own, 'u1', { ...input, seenAt: 60 })).toMatchObject({ seenRevokeAt: 80 });
    expect(newAnalyticsGrant(own, 'u1', { ...input, seenAt: 90 })).toMatchObject({ seenRevokeAt: 90 });
  });

  it('stamps the grant after the off marker it saw, so a slow clock is not refused by the timestamp check', () => {
    expect(newAnalyticsGrant(EMPTY_ANALYTICS_INTENTS, 'u1', { ...input, seenAt: 70 })).toMatchObject({ at: 71, knownRevokeAt: 70, seenRevokeAt: 70 });
  });

  it('counts the marker it saw as known when its own revoke is answered', () => {
    const sent = { kind: 'revoke', at: 9 } as const;
    const behind = { ...grant, at: 20, afterRevokes: [9], knownRevokeAt: 40, seenRevokeAt: 70 };
    const next = withOwnRevokeRecorded(withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', behind), 'u1', sent,
      { atMs: 100, previousMs: 70, stampedIds: [] });
    expect(analyticsIntentFor(next, 'u1')).toMatchObject({ at: 101, seenRevokeAt: 100 });
  });

  it('is kept across a restart', () => {
    const state = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', { ...grant, seenRevokeAt: 0 });
    expect(analyticsIntentFor(parseAnalyticsIntents(serializeAnalyticsIntents(state)), 'u1')).toMatchObject({ seenRevokeAt: 0 });
  });

  it('moves past the grant\'s own revoke when nothing else came between, and only then', () => {
    const sent = { kind: 'revoke', at: 9 } as const;
    const answer = (previousMs: number | null) => ({ atMs: 100, previousMs, stampedIds: [5] });
    const waiting = (g: AnalyticsIntent) => withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', g);
    const behind = { ...grant, at: 20, afterRevokes: [9], knownRevokeAt: 60, seenRevokeAt: 60 };
    expect(analyticsIntentFor(withOwnRevokeRecorded(waiting(behind), 'u1', sent, answer(60)), 'u1')).toMatchObject({ seenRevokeAt: 100 });
    expect(analyticsIntentFor(withOwnRevokeRecorded(waiting(behind), 'u1', sent, answer(70)), 'u1')).toMatchObject({ seenRevokeAt: 60 });
    const unknown = { ...grant, at: 20, afterRevokes: [9] };
    expect(analyticsIntentFor(withOwnRevokeRecorded(waiting(unknown), 'u1', sent, answer(null)), 'u1')).not.toHaveProperty('seenRevokeAt');
  });
});

describe('newAnalyticsRevoke (GOO-969)', () => {
  it('is a new off, sent after the unrecorded own revokes of the answer it replaces', () => {
    expect(newAnalyticsRevoke(EMPTY_ANALYTICS_INTENTS, 'u1', 30)).toEqual({ kind: 'revoke', at: 30 });
    expect(newAnalyticsRevoke(withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', grant), 'u1', 30)).toEqual({ kind: 'revoke', at: 30 });
    const behind = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', { ...grant, afterRevokes: [4] });
    expect(newAnalyticsRevoke(behind, 'u1', 30)).toEqual({ kind: 'revoke', at: 30, afterRevokes: [4] });
    expect(newAnalyticsRevoke(withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', revoke), 'u1', 30)).toEqual({
      kind: 'revoke', at: 30, afterRevokes: [9],
    });
  });

  it('keeps at most MAX_OWN_REVOKES, dropping the oldest', () => {
    const many = Array.from({ length: MAX_OWN_REVOKES }, (_, i) => i);
    const behind = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', { kind: 'revoke', at: 50, afterRevokes: many });
    expect(newAnalyticsRevoke(behind, 'u1', 60).afterRevokes).toEqual([...many.slice(1), 50]);
  });

  it('is always sent under its own key, never an earlier off\'s (GOO-969)', () => {
    expect(analyticsRevokeClientKey({ kind: 'revoke', at: 30 })).toBe('analytics-revoke:30');
    expect(analyticsRevokeClientKey({ kind: 'revoke', at: 30, afterRevokes: [4] })).toBe('analytics-revoke:30');
  });
});

describe('withOwnRevokeRecorded (GOO-969)', () => {
  const sent = { kind: 'revoke', at: 9 } as const;
  const answer = (overrides = {}) => ({ atMs: 100, previousMs: null, stampedIds: [5], ...overrides });
  const behind = { ...grant, at: 20, seenRevokes: [2], afterRevokes: [9] };
  const waiting = (g: AnalyticsIntent = behind, revokedAt = {}) =>
    withAnalyticsIntent({ ...EMPTY_ANALYTICS_INTENTS, revokedAt }, 'u1', g);

  it("clears the revoke and keeps the server's latest instant", () => {
    const state = withAnalyticsIntent({ ...EMPTY_ANALYTICS_INTENTS, revokedAt: { u1: 900 } }, 'u1', revoke);
    const next = withOwnRevokeRecorded(state, 'u1', sent, answer());
    expect(analyticsIntentFor(next, 'u1')).toBeNull();
    expect(next.revokedAt).toEqual({ u1: 900 });
    expect(withOwnRevokeRecorded(EMPTY_ANALYTICS_INTENTS, 'u1', sent, answer()).revokedAt).toEqual({ u1: 100 });
  });

  it('changes nothing without a server instant or an answer left to settle', () => {
    expect(withOwnRevokeRecorded(EMPTY_ANALYTICS_INTENTS, 'u1', sent, answer({ atMs: null }))).toBe(EMPTY_ANALYTICS_INTENTS);
    expect(withOwnRevokeRecorded(EMPTY_ANALYTICS_INTENTS, 'u1', sent, null)).toBe(EMPTY_ANALYTICS_INTENTS);
    const known = { ...EMPTY_ANALYTICS_INTENTS, revokedAt: { u1: 900 } };
    expect(withOwnRevokeRecorded(known, 'u1', sent, answer())).toBe(known);
  });

  it('orders the grant waiting behind it after it, crediting the rows it stamped', () => {
    expect(analyticsIntentFor(withOwnRevokeRecorded(waiting(), 'u1', sent, answer()), 'u1')).toEqual({
      ...grant, at: 101, seenRevokes: [2, 5],
    });
    expect(analyticsIntentFor(withOwnRevokeRecorded(waiting(), 'u1', sent, answer({ atMs: 10 })), 'u1')).toMatchObject({ at: 20 });
    expect(analyticsIntentFor(withOwnRevokeRecorded(waiting(), 'u1', sent, answer({ atMs: null })), 'u1')).toMatchObject({
      at: 20, seenRevokes: [2, 5],
    });
  });

  it('moves it past the instant only when the marker the revoke replaced was one it knew of', () => {
    const known = { ...behind, knownRevokeAt: 60 };
    const recorded = (g: AnalyticsIntent, previousMs: number, revokedAt = {}) =>
      analyticsIntentFor(withOwnRevokeRecorded(waiting(g, revokedAt), 'u1', sent, answer({ previousMs })), 'u1');
    expect(recorded(known, 60)).toMatchObject({ at: 101 });
    expect(recorded(known, 61)).toMatchObject({ at: 20, seenRevokes: [2, 5] });
    expect(recorded(behind, 61)).toMatchObject({ at: 20 });
    expect(recorded(behind, 61, { u1: 70 })).toMatchObject({ at: 101 });
    expect(recorded(known, Number.NaN)).toMatchObject({ at: 20 });
  });

  it('credits a grant stored before it carried seen revokes', () => {
    const old = waiting({ ...grant, at: 20, afterRevokes: [9] });
    expect(analyticsIntentFor(withOwnRevokeRecorded(old, 'u1', sent, answer()), 'u1')).toMatchObject({ seenRevokes: [5] });
  });

  it('credits nothing without an answer, and leaves a grant waiting behind another revoke', () => {
    expect(analyticsIntentFor(withOwnRevokeRecorded(waiting(), 'u1', sent, null), 'u1')).toEqual({
      ...grant, at: 20, seenRevokes: [2],
    });
    const other = waiting({ ...behind, afterRevokes: [4] });
    expect(withOwnRevokeRecorded(other, 'u1', sent, answer({ atMs: null }))).toBe(other);
    expect(analyticsIntentFor(withOwnRevokeRecorded(other, 'u1', { kind: 'revoke', at: 4 }, answer()), 'u1')).toMatchObject({ at: 101 });
  });

  it('orders a grant after each own revoke in turn, the second past the first it now knows', () => {
    const two = waiting({ ...behind, afterRevokes: [4, 9] });
    const first = withOwnRevokeRecorded(two, 'u1', { kind: 'revoke', at: 4 }, answer({ atMs: 100, stampedIds: [5] }));
    expect(analyticsIntentFor(first, 'u1')).toEqual({ ...grant, at: 101, seenRevokes: [2, 5], afterRevokes: [9] });
    const second = withOwnRevokeRecorded(first, 'u1', sent, answer({ atMs: 200, previousMs: 100, stampedIds: [] }));
    expect(analyticsIntentFor(second, 'u1')).toEqual({ ...grant, at: 201, seenRevokes: [2, 5] });
    expect(second.revokedAt).toEqual({ u1: 200 });
  });

  it('drops a recorded own revoke from a newer off waiting behind it, which keeps its own key', () => {
    const again = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', { kind: 'revoke', at: 30, afterRevokes: [9] });
    const next = withOwnRevokeRecorded(again, 'u1', sent, answer());
    expect(analyticsIntentFor(next, 'u1')).toEqual({ kind: 'revoke', at: 30 });
    expect(next.revokedAt).toEqual({ u1: 100 });
  });

  it('derives the ledger key from the grant, so a resend is the same key', () => {
    expect(analyticsClientKey({ kind: 'grant', at: 5, version: 'v', channel: 'app_settings' })).toBe('analytics:v:5');
  });
});

describe('bindUnboundAnalyticsGrant', () => {
  it('gives a grant made with no account to the first account synced', () => {
    const state = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, UNBOUND, grant);
    const bound = bindUnboundAnalyticsGrant(state, 'u1');
    expect(analyticsIntentFor(bound, 'u1')).toEqual(grant);
    expect(analyticsIntentFor(bound, UNBOUND)).toBeNull();
  });

  it('drops it when the account already has its own answer, which is newer knowledge', () => {
    const state = withAnalyticsIntent(withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, UNBOUND, grant), 'u1', revoke);
    const bound = bindUnboundAnalyticsGrant(state, 'u1');
    expect(analyticsIntentFor(bound, 'u1')).toEqual(revoke);
    expect(analyticsIntentFor(bound, UNBOUND)).toBeNull();
  });

  it('returns the same state when there is nothing to bind', () => {
    const state: AnalyticsIntents = withAnalyticsIntent(EMPTY_ANALYTICS_INTENTS, 'u1', grant);
    expect(bindUnboundAnalyticsGrant(state, 'u1')).toBe(state);
  });
});

describe('the ask after a claim', () => {
  it('is remembered per account, once', () => {
    const asked = withClaimAsked(EMPTY_ANALYTICS_INTENTS, 'u1');
    expect(claimAskedFor(asked, 'u1')).toBe(true);
    expect(claimAskedFor(asked, 'u2')).toBe(false);
    expect(withClaimAsked(asked, 'u1')).toBe(asked);
  });
});

describe('grants of an earlier analytics text (GOO-1102)', () => {
  const old: AnalyticsIntent = { kind: 'grant', at: 5, version: 'v0', channel: 'app_settings' };
  const current: AnalyticsIntent = { ...old, version: 'v1' };
  const revoke: AnalyticsIntent = { kind: 'revoke', at: 7 };
  const state = (intents: Record<string, AnalyticsIntent>) => ({ ...EMPTY_ANALYTICS_INTENTS, intents });

  it('drops them for every key, keeping current grants and revokes, never mutating', () => {
    const before = state({ a: old, [UNBOUND]: old, b: current, c: revoke });
    const after = withoutOutdatedAnalyticsGrants(before, 'v1');
    expect(after.intents).toEqual({ b: current, c: revoke });
    expect(before.intents.a).toBe(old);
  });

  it('turns one waiting behind own revokes into the latest of them, the rest still first', () => {
    expect(withoutOutdatedAnalyticsGrants(state({ a: { ...old, afterRevokes: [1] } }), 'v1').intents.a).toEqual({ kind: 'revoke', at: 1 });
    expect(withoutOutdatedAnalyticsGrants(state({ a: { ...old, afterRevokes: [1, 2, 3] } }), 'v1').intents.a)
      .toEqual({ kind: 'revoke', at: 3, afterRevokes: [1, 2] });
  });

  it('returns the same state when there is nothing to drop', () => {
    const before = state({ b: current });
    expect(withoutOutdatedAnalyticsGrants(before, 'v1')).toBe(before);
  });

  it('reads one as no answer', () => {
    const s = state({ a: old, b: current, c: revoke });
    expect(analyticsIntentOfText(s, 'a', 'v1')).toBeNull();
    expect(analyticsIntentOfText(s, 'b', 'v1')).toBe(current);
    expect(analyticsIntentOfText(s, 'c', 'v1')).toBe(revoke);
    expect(analyticsIntentOfText(s, 'd', 'v1')).toBeNull();
  });
});
