import {
  CONSENT_WITHDRAWN_MARKER,
  CONSENT_WITHDRAWN_MESSAGE,
  isProcessingWithdrawnRefusal,
  consentRefusalMessage,
} from '../consentGate';

it('recognises the refusal as the server actually sends it', () => {
  // fromPostgrestError appends the code, so the thrown message CARRIES the marker rather than
  // equalling it. Matching for equality is the mistake this test exists to prevent.
  expect(isProcessingWithdrawnRefusal(new Error('processing_withdrawn [code=P0001]'))).toBe(true);
  expect(isProcessingWithdrawnRefusal(new Error('processing_withdrawn'))).toBe(true);
});

it('recognises it on the short path, where the bare code is rethrown as a string', () => {
  expect(isProcessingWithdrawnRefusal('processing_withdrawn')).toBe(true);
});

it.each([
  ['a network fault', new Error('Network request failed')],
  ['a different refusal', new Error('trial_exhausted [code=P0001]')],
  ['nothing at all', null],
  ['a number', 42],
])('does not mistake %s for the refusal', (_label, value) => {
  expect(isProcessingWithdrawnRefusal(value)).toBe(false);
});

// The whole point of the module: the raw code is not something to put in front of a person.
it('never surfaces the raw server code to the user', () => {
  const copy = consentRefusalMessage(new Error('processing_withdrawn [code=P0001]'), 'fallback');
  expect(copy).toBe(CONSENT_WITHDRAWN_MESSAGE);
  expect(copy).not.toContain(CONSENT_WITHDRAWN_MARKER);
  expect(copy).not.toContain('P0001');
});

it('leaves anything else to the caller’s own copy', () => {
  expect(consentRefusalMessage(new Error('Network request failed'), 'fallback')).toBe('fallback');
  expect(consentRefusalMessage(undefined, 'fallback')).toBe('fallback');
});

// GOO-669 forbids reading a withdrawal as a deletion. The copy has to say the existing entries
// are still there, or a user who withdrew would reasonably believe they had erased their journal.
it('tells the user their existing entries are unaffected', () => {
  expect(CONSENT_WITHDRAWN_MESSAGE.toLowerCase()).toContain('existing entries');
});
