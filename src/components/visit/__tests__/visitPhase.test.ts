import {
  frozenAfterConsentChange,
  shownVisitPrompt,
  visitFooter,
  visitPayloadToSend,
  visitStart,
  type VisitPhase,
} from '../visitPhase';
import { VISIT_COPY } from '../visitCopy';
import { createPartVisitInput } from '../visitDraft';
import type { VisitSaveRefusal } from '../visitErrors';
import type { VisitPromptChoice } from '../visitPrompt';
import { UNBLENDING_PROMPTS } from '../../../data/unblendingPrompts';

// GOO-609: where a Visit's save stands and what the footer offers. create_visit answers a key it
// has seen with the stored id before it checks anything else, so once a payload is sent it is
// frozen: the inputs lock, a retry resends it, and only a clock refusal re-times it.

const REFUSALS: VisitSaveRefusal[] = ['withdrawn', 'account_changed', 'part_gone', 'clock', 'rejected', 'retry'];
const RETRYABLE: VisitSaveRefusal[] = ['clock', 'retry'];
const TERMINAL: VisitSaveRefusal[] = ['withdrawn', 'account_changed', 'part_gone', 'rejected'];

const DRAFT: VisitPhase = { kind: 'draft' };
const SAVING: VisitPhase = { kind: 'saving' };
const SAVED: VisitPhase = { kind: 'saved', visitId: 'visit-1' };
const failed = (refusal: VisitSaveRefusal): VisitPhase => ({ kind: 'failed', refusal });

const PHASES: [string, VisitPhase][] = [
  ['draft', DRAFT],
  ['saving', SAVING],
  ['saved', SAVED],
  ...REFUSALS.map((r): [string, VisitPhase] => [`failed: ${r}`, failed(r)]),
];

describe('visitFooter', () => {
  // The rule the frozen payload rests on: an input edited after a send would show words the
  // server may never have stored.
  it.each(PHASES)('locks the inputs when %s exactly when a payload was sent', (_label, phase) => {
    for (const promptReady of [true, false]) {
      expect(visitFooter(phase, promptReady, true).inputsLocked).toBe(true);
      expect(visitFooter(phase, promptReady, false).inputsLocked).toBe(false);
    }
  });

  it.each(PHASES)('offers no Save when %s before the prompt is ready', (_label, phase) => {
    expect(visitFooter(phase, false, false).saveDisabled).toBe(true);
    expect(visitFooter(phase, false, true).saveDisabled).toBe(true);
  });

  it('offers Save on a draft once the prompt is ready', () => {
    expect(visitFooter(DRAFT, true, false)).toEqual({
      showSave: true,
      saveLabel: 'Save visit',
      saveDisabled: false,
      busy: false,
      inputsLocked: false,
      message: null,
      showBackToPart: false,
    });
  });

  it('holds Save while a save is in flight', () => {
    expect(visitFooter(SAVING, true, true)).toEqual({
      showSave: true,
      saveLabel: 'Saving…',
      saveDisabled: true,
      busy: true,
      inputsLocked: true,
      message: null,
      showBackToPart: false,
    });
  });

  // The saved panel replaces the Save button and carries its own way back.
  it('shows no Save once saved', () => {
    expect(visitFooter(SAVED, true, true)).toEqual({
      showSave: false,
      saveLabel: 'Save visit',
      saveDisabled: true,
      busy: false,
      inputsLocked: true,
      message: null,
      showBackToPart: false,
    });
  });

  it('offers Try again only after a refusal a retry can clear', () => {
    const tryAgain = REFUSALS.filter((r) => visitFooter(failed(r), true, true).saveLabel === VISIT_COPY.tryAgain);
    expect(tryAgain).toEqual(RETRYABLE);
  });

  it.each(RETRYABLE)('offers Try again after %s, and keeps the way forward on this screen', (refusal) => {
    expect(visitFooter(failed(refusal), true, true)).toMatchObject({
      showSave: true,
      saveLabel: 'Try again',
      saveDisabled: false,
      busy: false,
      showBackToPart: false,
    });
  });

  // The frozen payload would be refused again, so Save stays off and the way back is offered.
  it.each(TERMINAL)('offers only the way back after %s', (refusal) => {
    expect(visitFooter(failed(refusal), true, true)).toMatchObject({
      showSave: true,
      saveLabel: 'Save visit',
      saveDisabled: true,
      busy: false,
      showBackToPart: true,
    });
  });

  it.each<[VisitSaveRefusal, string]>([
    ['retry', VISIT_COPY.failedRetry],
    ['clock', VISIT_COPY.failedClock],
    ['rejected', VISIT_COPY.failedRejected],
    ['withdrawn', VISIT_COPY.failedWithdrawn],
    ['account_changed', VISIT_COPY.failedAccount],
    ['part_gone', VISIT_COPY.failedPartGone],
  ])('says why a save failed with %s', (refusal, message) => {
    expect(visitFooter(failed(refusal), true, true).message).toBe(message);
  });
});

describe('visitPayloadToSend', () => {
  const STARTED = Date.UTC(2026, 8, 25, 10, 0, 0);
  const NOW = STARTED + 4 * 60_000;
  const LATER = NOW + 10 * 60_000;
  const FRESH = {
    partId: 'part-1',
    promptId: 'unblend-manager-feel',
    clientKey: `visit:part-1:${STARTED}`,
    startedMs: STARTED,
    nowMs: NOW,
    draft: Object.freeze({ stance: 'curious' as const, note: ' It wanted a rest. ' }),
  };
  const SENT = Object.freeze(createPartVisitInput(FRESH));
  // What the screen holds by the time a retry is tapped: the clock has moved, and the draft state
  // could differ from what went out.
  const RETRY = { ...FRESH, nowMs: LATER, draft: Object.freeze({ stance: null, note: 'Edited.' }) };

  it('builds the first payload from the draft', () => {
    expect(visitPayloadToSend(null, DRAFT, FRESH)).toEqual({
      partId: 'part-1',
      promptId: 'unblend-manager-feel',
      startedAt: '2026-09-25T10:00:00.000Z',
      completedAt: '2026-09-25T10:04:00.000Z',
      stance: 'curious',
      note: 'It wanted a rest.',
      clientKey: `visit:part-1:${STARTED}`,
    });
  });

  it('resends the sent payload unchanged after a fault', () => {
    expect(visitPayloadToSend(SENT, failed('retry'), RETRY)).toBe(SENT);
  });

  // A refusal that proves nothing is stored under the key: the same Visit with new times.
  it('gives the sent payload new times after a clock refusal, and changes nothing else', () => {
    expect(visitPayloadToSend(SENT, failed('clock'), RETRY)).toEqual({
      ...SENT,
      startedAt: '2026-09-25T10:00:00.000Z',
      completedAt: new Date(LATER).toISOString(),
    });
    expect(SENT.completedAt).toBe('2026-09-25T10:04:00.000Z');
  });

  it.each<[string, VisitPhase]>([
    ['draft', DRAFT],
    ['saving', SAVING],
    ['saved', SAVED],
    ...TERMINAL.map((r): [string, VisitPhase] => [`failed: ${r}`, failed(r)]),
  ])('never rebuilds a sent payload when %s', (_label, phase) => {
    expect(visitPayloadToSend(SENT, phase, RETRY)).toBe(SENT);
  });
});

describe('visitStart', () => {
  const STARTED = Date.UTC(2026, 8, 25, 10, 0, 0);

  it('keys the Visit by its part and the moment it started', () => {
    expect(visitStart('part-1', STARTED)).toEqual({ startedMs: STARTED, clientKey: `visit:part-1:${STARTED}` });
  });

  // A claimed account keeps the Visits it was given, so an old key could answer a new note with
  // an earlier Visit's id. An account switch restarts the Visit under a new key.
  it('mints a new key when the Visit restarts', () => {
    const first = visitStart('part-1', STARTED);
    const restarted = visitStart('part-1', STARTED + 1);
    expect(restarted.clientKey).not.toBe(first.clientKey);
    expect(restarted.startedMs).toBe(STARTED + 1);
  });
});

describe('shownVisitPrompt', () => {
  const [first, second] = UNBLENDING_PROMPTS;
  const READY: VisitPromptChoice = { kind: 'ready', prompt: second };

  it.each<VisitPromptChoice>([{ kind: 'waiting' }, { kind: 'unavailable' }, READY])(
    'shows the choice while no prompt is frozen: %p',
    (choice) => {
      expect(shownVisitPrompt(null, choice)).toEqual(choice);
    },
  );

  // A consent read again or a role changed while the screen is open never swaps the question under
  // an answer, and never takes it away.
  it.each<VisitPromptChoice>([{ kind: 'waiting' }, { kind: 'unavailable' }, READY])(
    'keeps the frozen prompt whatever the choice is now: %p',
    (choice) => {
      expect(shownVisitPrompt(first, choice)).toEqual({ kind: 'ready', prompt: first });
    },
  );
});

// GOO-609: a revoke on the part's go-deeper row stops the exile prompt, unless a payload already
// went out (the retry resends it, and the server may hold it).
describe('frozenAfterConsentChange', () => {
  const EXILE = UNBLENDING_PROMPTS.find((p) => p.exileForward)!;
  const OTHER = UNBLENDING_PROMPTS.find((p) => !p.exileForward)!;

  it.each(['not_yet', 'revoked'] as const)('drops an exile-forward prompt on a change to %s before a send', (status) => {
    expect(frozenAfterConsentChange(EXILE, status, false)).toBeNull();
  });

  it('keeps an exile-forward prompt once a payload went out', () => {
    expect(frozenAfterConsentChange(EXILE, 'revoked', true)).toBe(EXILE);
  });

  it('keeps an exile-forward prompt on a grant', () => {
    expect(frozenAfterConsentChange(EXILE, 'granted', false)).toBe(EXILE);
  });

  it('keeps any other prompt, and leaves no prompt as none', () => {
    expect(frozenAfterConsentChange(OTHER, 'revoked', false)).toBe(OTHER);
    expect(frozenAfterConsentChange(null, 'revoked', false)).toBeNull();
  });
});
