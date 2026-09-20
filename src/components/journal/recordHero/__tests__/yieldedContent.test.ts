import {
  ANSWERING_EYEBROW,
  FREE_BODY,
  FREE_EYEBROW,
  recordingYieldedContent,
} from '../yieldedContent';

describe('recordingYieldedContent', () => {
  it('echoes the prompt the take is answering', () => {
    // The gap this fills: the sheet shows the prompt only when EXPANDED, so on the
    // journal tab mid-sentence there was otherwise nothing saying what was asked.
    expect(recordingYieldedContent('What softened today?')).toEqual({
      eyebrow: ANSWERING_EYEBROW,
      body: 'What softened today?',
    });
  });

  it('treats an absent prompt as a free take', () => {
    // RecordingProvider captures `undefined` for a take started via "just speak freely",
    // so absence already means "answers no prompt". A separate boolean would be a second
    // source for the same fact, free to disagree with it.
    expect(recordingYieldedContent(undefined)).toEqual({
      eyebrow: FREE_EYEBROW,
      body: FREE_BODY,
    });
  });

  it('never returns an empty body, whatever it is given', () => {
    // The whole point is that the reserved space is never blank again, so every path has
    // to produce something.
    for (const input of [undefined, '', '   ', '\n', 'A real prompt']) {
      const { eyebrow, body } = recordingYieldedContent(input);
      expect(eyebrow.length).toBeGreaterThan(0);
      expect(body.length).toBeGreaterThan(0);
    }
  });

  it('falls through to the free copy for a blank prompt rather than an empty card', () => {
    expect(recordingYieldedContent('   ').body).toBe(FREE_BODY);
  });

  it('trims a padded prompt rather than echoing its whitespace', () => {
    expect(recordingYieldedContent('  spaced  ').body).toBe('spaced');
  });

  it('echoes a local fallback prompt too, not only a server one', () => {
    // The card offers fallback prompts with no server id; they are equally echoable, so
    // this takes the text alone and never asks where it came from.
    expect(recordingYieldedContent('A local nudge').body).toBe('A local nudge');
  });

  it('says nothing about recording state, which the sheet owns', () => {
    // The sheet's collapsed bar carries status, timer and Stop on every tab. Repeating any
    // of that here is what produced two timers and two stop controls before.
    for (const input of [undefined, 'x']) {
      const { eyebrow, body } = recordingYieldedContent(input);
      expect(`${eyebrow} ${body}`.toLowerCase()).not.toContain('recording');
      expect(`${eyebrow} ${body}`.toLowerCase()).not.toContain('stop');
    }
  });
});


it('asks the user to wait before speaking during startup', () => {
  expect(recordingYieldedContent(undefined, true)).toEqual({
    eyebrow: 'OPENING MIC',
    body: 'Opening the mic. Please wait before speaking.',
  });
});
