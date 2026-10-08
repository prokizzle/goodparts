import { insightSpeechText, speechChunks } from '../insightSpeechText';

it('speaks summary then distinct detail without formatting or citation ordinals', () => {
  expect(insightSpeechText({ body: '**Rest** helps [entry:12345678-1234-1234-1234-123456789012].',
    detailBody: '# Notice\n1. [A pause](https://example.com) (entry 3)\n> helps `you`.' }))
    .toBe('Rest helps. Notice A pause helps you.');
  expect(insightSpeechText({ body: ' Same. ', detailBody: 'Same.' })).toBe('Same.');
  // GOO-1010: a citation the text already parenthesized drops whole — no empty "()" is read.
  expect(insightSpeechText({ body: 'It recurs ([entry:12345678-1234-1234-1234-123456789012], [entry:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee]).' }))
    .toBe('It recurs.');
  expect(insightSpeechText({ body: '' })).toBe('');
});

it('bounds every utterance without losing text, including a long word', () => {
  expect(speechChunks('one two three', 7)).toEqual(['one two', 'three']);
  expect(speechChunks('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  expect(speechChunks('', 4)).toEqual([]);
});

it('rejects invalid native limits rather than looping without progress', () => {
  expect(() => speechChunks('text', 0)).toThrow('Invalid speech input limit');
  expect(() => speechChunks('text', NaN)).toThrow('Invalid speech input limit');
});

it('removes plural ordinals, reference formatting, HTML and code fences', () => {
  expect(insightSpeechText({ body: '## **Notice** ##\n(entries 2 and 3) [Pause][1] <b>now</b>.\n[1]: https://example.com\n```text\nStay.\n```' }))
    .toBe('Notice Pause now. Stay.');
});

it('keeps angle brackets that are prose rather than tags', () => {
  // The strip has to be tag-shaped: a comparison read aloud as "a b c" loses the sentence.
  expect(insightSpeechText({ body: 'You noticed a < b > c held.' })).toBe('You noticed a < b > c held.');
});
