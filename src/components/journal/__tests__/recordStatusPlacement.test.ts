import { SPEAK_FREELY_KEY, recordStatusPlacement } from '../recordStatusPlacement';
import type { PromptOption } from '../promptGenerator';

const server: PromptOption = { id: 's1', text: 'Server prompt', subject: null };
const daily: PromptOption = { id: null, text: 'Daily prompt', subject: { kind: 'part', id: 'p1' } };
const options = [server, daily];

it('puts the status above the list before any record tap on home', () => {
  expect(recordStatusPlacement(null, options, false)).toEqual({ at: 'aboveList' });
});

it('puts the status inside the card whose Record was tapped, by its key', () => {
  expect(recordStatusPlacement('s1', options, false)).toEqual({ at: 'card', key: 's1' });
  expect(recordStatusPlacement('part:p1', options, false)).toEqual({ at: 'card', key: 'part:p1' });
});

it('puts the status under Speak freely after a take with no prompt', () => {
  expect(recordStatusPlacement(SPEAK_FREELY_KEY, options, false)).toEqual({ at: 'speakFreely' });
});

it('falls back to above the list once the tapped card has left it', () => {
  expect(recordStatusPlacement('s-retired', options, false)).toEqual({ at: 'aboveList' });
  expect(recordStatusPlacement('s1', [], false)).toEqual({ at: 'aboveList' });
});

it('shows no status while the grant row stands in for it, wherever the last tap was', () => {
  for (const key of [null, 's1', SPEAK_FREELY_KEY, 's-retired']) {
    expect(recordStatusPlacement(key, options, true)).toEqual({ at: 'hidden' });
  }
});
