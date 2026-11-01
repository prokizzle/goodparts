import { Platform } from 'react-native';
import { DAILY_LIMIT_MESSAGE, SAVE_GATE_MESSAGE, STORE_TRIAL_SAVE_GATE_MESSAGE } from '../../../services/recordingFlowMessages';
import { SESSION_MISMATCH } from '../../../supabase/expectedCaller';
import { LETTER_COPY } from '../letterCopy';
import { EMPTY_LETTER_DRAFT, type LetterDraft } from '../letterDraft';
import {
  initialLetterStep,
  letterFooter,
  letterPayloadToSend,
  letterRecordLabel,
  letterSaveFailure,
  letterTakeLocks,
  letterTakeMessage,
  letterTakeState,
  refusalUnlocks,
  stepAfterKind,
  type LetterPayload,
  type LetterSavePhase,
} from '../letterPhase';
import { letterRoster } from '../letterRoster';

// GOO-787: where an unsent letter stands, and what the screen offers for it.

const ROSTER = letterRoster([{ id: 'p1', name: 'The Critic', roleCategory: 'manager' }], [{ id: 'm1', name: 'Maya', type: 'person' }]);
const draft = (patch: Partial<LetterDraft>): LetterDraft => ({ ...EMPTY_LETTER_DRAFT, ...patch });
const FIVE = 'one two three four five';
const pgError = (message: string, code = 'P0001') => ({ message: `${message} [code=${code}]` });

describe('steps', () => {
  it('opens as far as the draft already reaches', () => {
    expect(initialLetterStep(EMPTY_LETTER_DRAFT, ROSTER)).toBe('kind');
    expect(initialLetterStep(draft({ kind: 'to_part' }), ROSTER)).toBe('addressee');
    expect(initialLetterStep(draft({ kind: 'to_part', partId: 'gone' }), ROSTER)).toBe('addressee');
    expect(initialLetterStep(draft({ kind: 'to_part', partId: 'p1' }), ROSTER)).toBe('compose');
    expect(initialLetterStep(draft({ kind: 'to_self_past' }), ROSTER)).toBe('compose');
  });

  it('skips choosing someone for a letter to oneself', () => {
    expect(stepAfterKind(draft({ kind: 'to_self_future' }))).toBe('compose');
    expect(stepAfterKind(draft({ kind: 'to_person' }))).toBe('addressee');
  });
});

describe('letterSaveFailure', () => {
  it('reads an account change first, whatever the server said', () => {
    expect(letterSaveFailure(pgError('trial_exhausted'), false)).toEqual({ refusal: 'account_changed', message: LETTER_COPY.failedAccount });
    expect(letterSaveFailure({ message: SESSION_MISMATCH }, true).refusal).toBe('account_changed');
  });

  // goodparts-7sf: a typed letter has no recording, so iOS never borrows the entry line's "Your
  // recording is safe".
  it('gives a typed letter its own iOS line for the subscription refusal', () => {
    expect(LETTER_COPY.failedStoreTrialGate).toBe(
      'Saving this letter needs GoodParts Pro. Your words are still here: subscribe, then tap Try again.',
    );
    const failure = letterSaveFailure(pgError('trial_exhausted'), true);
    expect(failure).toEqual({ refusal: 'gate', message: LETTER_COPY.failedStoreTrialGate });
    expect(failure.message).not.toBe(STORE_TRIAL_SAVE_GATE_MESSAGE);
    expect(failure.message).not.toMatch(/recording/i);
  });

  it('uses the journal’s own line for the daily limit', () => {
    expect(letterSaveFailure(pgError('daily_quota_exceeded'), true)).toEqual({ refusal: 'gate', message: DAILY_LIMIT_MESSAGE });
  });

  // goodparts-7sf: the suite runs as iOS. Android gives the same store-trial line since goodparts-91h;
  // only a platform without a store keeps the free-entries line.
  it('keeps the free-entries line on a platform without a store, and the store-trial line on Android', () => {
    const realOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
    try {
      expect(letterSaveFailure(pgError('trial_exhausted'), true)).toEqual({ refusal: 'gate', message: LETTER_COPY.failedStoreTrialGate });
      Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
      expect(letterSaveFailure(pgError('trial_exhausted'), true)).toEqual({ refusal: 'gate', message: SAVE_GATE_MESSAGE });
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, get: () => realOS });
    }
  });

  it('reads too few words and a refused addressee', () => {
    expect(letterSaveFailure(pgError('transcript_too_short', '22023'), true).refusal).toBe('too_short');
    expect(letterSaveFailure(pgError('letter_part_not_owned', '42501'), true)).toEqual({ refusal: 'addressee', message: LETTER_COPY.failedAddressee });
  });

  it('reads anything else as a retry', () => {
    expect(letterSaveFailure(new Error('Network request failed'), true)).toEqual({ refusal: 'retry', message: LETTER_COPY.failedRetry });
    expect(letterSaveFailure(null, true).refusal).toBe('retry');
    expect(letterSaveFailure({ message: 42 }, true).refusal).toBe('retry');
  });
});

describe('refusalUnlocks', () => {
  it('unlocks only a refusal that stored nothing', () => {
    expect(refusalUnlocks('too_short')).toBe(true);
    expect(refusalUnlocks('addressee')).toBe(true);
    expect(refusalUnlocks('gate')).toBe(false);
    expect(refusalUnlocks('retry')).toBe(false);
    expect(refusalUnlocks('account_changed')).toBe(false);
  });
});

describe('letterFooter', () => {
  const failed = (refusal: 'too_short' | 'gate' | 'addressee' | 'account_changed' | 'retry'): LetterSavePhase => ({
    kind: 'failed',
    refusal,
    message: `line for ${refusal}`,
  });

  it('keeps Save off until the letter has the minimum words, with a quiet line once writing starts', () => {
    expect(letterFooter({ kind: 'draft' }, false, '')).toEqual({
      saveLabel: LETTER_COPY.save,
      saveDisabled: true,
      busy: false,
      inputsLocked: false,
      message: null,
      hint: null,
      showBackHome: false,
    });
    expect(letterFooter({ kind: 'draft' }, false, 'Dear you')).toMatchObject({ saveDisabled: true, hint: LETTER_COPY.fewWords });
    expect(letterFooter({ kind: 'draft' }, false, FIVE)).toMatchObject({ saveDisabled: false, hint: null });
  });

  it('locks everything while saving', () => {
    expect(letterFooter({ kind: 'saving' }, true, FIVE)).toMatchObject({
      saveLabel: LETTER_COPY.saving,
      saveDisabled: true,
      busy: true,
      inputsLocked: true,
    });
  });

  it('retries the frozen letter after a failure that may have stored it', () => {
    expect(letterFooter(failed('retry'), true, FIVE)).toMatchObject({
      saveLabel: LETTER_COPY.tryAgain,
      saveDisabled: false,
      inputsLocked: true,
      message: 'line for retry',
    });
    expect(letterFooter(failed('gate'), true, FIVE)).toMatchObject({ saveLabel: LETTER_COPY.tryAgain, inputsLocked: true });
  });

  it('unlocks the words after a refusal that stored nothing', () => {
    expect(letterFooter(failed('too_short'), true, FIVE)).toMatchObject({ saveLabel: LETTER_COPY.save, inputsLocked: false });
    expect(letterFooter(failed('addressee'), true, FIVE)).toMatchObject({ saveLabel: LETTER_COPY.save, inputsLocked: false });
  });

  it('offers only the way back after an account change', () => {
    expect(letterFooter(failed('account_changed'), true, FIVE)).toMatchObject({
      saveLabel: LETTER_COPY.save,
      saveDisabled: true,
      showBackHome: true,
    });
  });

  it('has nothing to save once saved', () => {
    expect(letterFooter({ kind: 'saved' }, true, FIVE).saveDisabled).toBe(true);
  });
});

describe('letterPayloadToSend', () => {
  const first: LetterPayload = { text: 'first words here go on', addressee: { kind: 'to_self_past' } };
  const edited: LetterPayload = { text: 'edited words here go on', addressee: { kind: 'to_self_future' } };

  it('sends the draft the first time', () => {
    expect(letterPayloadToSend(null, { kind: 'draft' }, first)).toBe(first);
  });

  it('resends the frozen letter on a retry', () => {
    expect(letterPayloadToSend(first, { kind: 'failed', refusal: 'retry', message: '' }, edited)).toBe(first);
  });

  it('sends the edited draft after a refusal that stored nothing', () => {
    expect(letterPayloadToSend(first, { kind: 'failed', refusal: 'too_short', message: '' }, edited)).toBe(edited);
  });
});

describe('a recorded letter', () => {
  it('reads the take from its own key', () => {
    expect(letterTakeState({ outcome: undefined, inFlight: false, recorded: false })).toBe('idle');
    expect(letterTakeState({ outcome: undefined, inFlight: true, recorded: false })).toBe('recording');
    expect(letterTakeState({ outcome: 'saved', inFlight: true, recorded: true })).toBe('recording');
    expect(letterTakeState({ outcome: undefined, inFlight: false, recorded: true })).toBe('settling');
    expect(letterTakeState({ outcome: 'saved', inFlight: false, recorded: true })).toBe('saved');
    expect(letterTakeState({ outcome: 'failed', inFlight: false, recorded: true })).toBe('failed');
  });

  it('says so only when a take failed to save, and offers to record again', () => {
    expect(letterTakeMessage('failed')).toBe(LETTER_COPY.failedRecording);
    expect(letterTakeMessage('idle')).toBeNull();
    expect(letterRecordLabel('failed')).toBe(LETTER_COPY.recordAgain);
    expect(letterRecordLabel('idle')).toBe(LETTER_COPY.record);
  });

  it('holds who and how while a take records or settles', () => {
    expect(letterTakeLocks('recording')).toBe(true);
    expect(letterTakeLocks('settling')).toBe(true);
    expect(letterTakeLocks('idle')).toBe(false);
    expect(letterTakeLocks('failed')).toBe(false);
    expect(letterTakeLocks('saved')).toBe(false);
  });
});
