import { isAdmissibleTranscript } from '../transcriptAdmission';

it.each(['', '   \n\t', 'I feel sad.', 'one two three four'])('rejects fewer than five words: %j', text => {
  expect(isAdmissibleTranscript(text)).toBe(false);
});
it.each(['I feel sad today, again', '  one\ttwo\nthree  four five  ', 'one two three four five six'])('admits five or more words: %j', text => {
  expect(isAdmissibleTranscript(text)).toBe(true);
});
