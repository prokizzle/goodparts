import type { FSMention, FSPart } from '../../../store/journalStore';
import { QUOTE_SOURCE_LABEL, QUOTE_SOURCE_LINK, textNames, promptCardBodyLabel, promptContextLevel, promptProvenanceLabel, resolveSubjectInfo } from '../promptCardModel';

const part = { kind: 'part' as const, name: 'the Critic', frequency: 4 };

// The worker's own GOOD example (suggest-prompts SYSTEM) reuses a descriptive phrase that a
// part can also be called. The worker never names the part, so the match is coincidence.
const watchfulPart = { kind: 'part' as const, name: 'Watchful Voice', frequency: 3 };
const watchfulServerPrompt = {
  id: 's1',
  text: 'What might soften if that watchful voice took a quiet break?',
  subject: { kind: 'part' as const, id: 'p1' },
};
const danielle = { kind: 'mention' as const, name: 'Danielle', frequency: 2 };
const danielleServerPrompt = {
  id: 's2',
  text: 'What is alive with Danielle this week?',
  subject: { kind: 'mention' as const, id: 'm1' },
};

describe('textNames', () => {
  it('matches the name as whole words, ignoring case', () => {
    expect(textNames('What is The Critic protecting?', 'the Critic')).toBe(true);
  });
  it('does not match a short name inside another word', () => {
    expect(textNames('You always hold back', 'Al')).toBe(false);
    expect(textNames('Part2 spoke up', 'Part')).toBe(false);
  });
  it('finds a later whole-word match after a partial one', () => {
    expect(textNames('Always, Al comes back', 'Al')).toBe(true);
  });
  it('treats regex characters in names literally', () => {
    expect(textNames('What does (Mom) want?', '(Mom)')).toBe(true);
  });
  it('is false for a missing or blank name', () => {
    expect(textNames('anything', null)).toBe(false);
    expect(textNames('anything', '  ')).toBe(false);
  });

  // Fails closed: only an allowlisted character ends a word. A script without letter case has
  // no upper/lower pair to tell a letter from punctuation, so a case test read every CJK, Thai
  // or Arabic neighbour as a boundary and revealed the subject of a prompt that never named it.
  it('does not match a name inside a longer word of a script without letter case', () => {
    expect(textNames('批評家たちは…', '批評家')).toBe(false);
    expect(textNames('นักวิจารณ์ตัวน้อย', 'นักวิจารณ์')).toBe(false);
    expect(textNames('الناقدون هنا', 'الناقد')).toBe(false);
  });
  it('counts a combining mark as part of the word it follows', () => {
    // 'e' then U+0301, the combining acute accent (NFD), escaped so no editor can compose them.
    expect(textNames('Jose\u0301 called again', 'Jose')).toBe(false);
    expect(textNames('What did Jose\u0301 say?', 'Jose\u0301')).toBe(true);
  });
  it('treats a character off the allowlist as part of the word, emoji included', () => {
    expect(textNames('the Critic🙂 again', 'the Critic')).toBe(false);
    expect(textNames('🙂the Critic again', 'the Critic')).toBe(false);
  });
  it('ends a word at whitespace, ASCII punctuation and common Unicode punctuation', () => {
    for (const [before, after] of [
      ['\n', '\t'],
      ['\u00a0', '\u00a0'],
      ['(', ')'],
      ['"', '"'],
      ['‘', '’'],
      ['“', '”'],
      ['«', '»'],
      ['–', '—'],
      ['¿', '?'],
      ['', '…'],
      ['', '’s fear'],
    ]) {
      expect(textNames(`What is ${before}Danielle${after}`, 'Danielle')).toBe(true);
    }
  });
  it('still matches a name that fills the whole text, or sits at either end', () => {
    expect(textNames('Danielle', 'danielle')).toBe(true);
    expect(textNames('Danielle, again', 'Danielle')).toBe(true);
    expect(textNames('Again, Danielle', 'Danielle')).toBe(true);
  });
});

describe('promptContextLevel', () => {
  it('is profile when the text names the subject', () => {
    expect(promptContextLevel({ id: null, text: 'What is the Critic protecting?', subject: { kind: 'part', id: 'p1' } }, part)).toBe('profile');
  });
  it('is quotes when the subject is not named (server prompts avoid the name)', () => {
    expect(promptContextLevel({ id: 's1', text: 'When the meeting replays at 2am…', subject: { kind: 'part', id: 'p1' } }, part)).toBe('quotes');
  });
  it('is quotes for a server prompt about a part, even when its words match the part name', () => {
    expect(textNames(watchfulServerPrompt.text, watchfulPart.name)).toBe(true);
    expect(promptContextLevel(watchfulServerPrompt, watchfulPart)).toBe('quotes');
  });
  it('keeps the text rule for a server prompt about a person, whom the worker may name', () => {
    expect(promptContextLevel(danielleServerPrompt, danielle)).toBe('profile');
  });
  it('is quotes for an entry subject', () => {
    expect(promptContextLevel({ id: null, text: 'What more is there?', subject: { kind: 'entry', id: 'e1' } }, { kind: 'entry', name: null, frequency: null })).toBe('quotes');
  });
  it('is none with no subject', () => {
    expect(promptContextLevel({ id: null, text: 'Daily', subject: null }, null)).toBe('none');
  });
});

describe('promptProvenanceLabel', () => {
  it('names a named part with its count', () => {
    expect(promptProvenanceLabel({ id: null, text: 'What is the Critic protecting?', subject: { kind: 'part', id: 'p1' } }, part)).toBe('The Critic · came up 4 times');
  });
  it('never names a part the text does not name', () => {
    expect(promptProvenanceLabel({ id: 's1', text: 'When the meeting replays…', subject: { kind: 'part', id: 'p1' } }, part)).toBe('From your recent entries');
  });
  it('never names a server prompt’s part, even when its words match the name', () => {
    expect(promptProvenanceLabel(watchfulServerPrompt, watchfulPart)).toBe('From your recent entries');
  });
  it('labels a server prompt that names its person', () => {
    expect(promptProvenanceLabel(danielleServerPrompt, danielle)).toBe('About Danielle');
  });
  it('labels a named person', () => {
    expect(promptProvenanceLabel({ id: null, text: 'What is alive with Danielle?', subject: { kind: 'mention', id: 'm1' } }, { kind: 'mention', name: 'Danielle', frequency: 2 })).toBe('About Danielle');
  });
  it('labels the first-session entry prompt', () => {
    expect(promptProvenanceLabel({ id: null, text: 'What more is there?', subject: { kind: 'entry', id: 'e1' } }, { kind: 'entry', name: null, frequency: null })).toBe('From your first entry');
  });
  it('labels a subjectless server prompt and the daily prompt', () => {
    expect(promptProvenanceLabel({ id: 's9', text: 'x', subject: null }, null)).toBe('Something new to explore');
    expect(promptProvenanceLabel({ id: null, text: 'x', subject: null }, null)).toBe("Today's question");
  });
  // GOO-988: a quote-back prompt is labelled by where its quote came from, once. The generic
  // lines ("From your recent entries", "From your first entry", ...) never show on one.
  it('labels a quote-back prompt that names no subject by its quote\'s source', () => {
    const quoteBack = { quotedSnippet: 'The meeting kept me up.', sourceEntryId: 'e1' };
    expect(promptProvenanceLabel({ ...watchfulServerPrompt, quoteBack }, watchfulPart)).toBe('From an earlier entry');
    expect(promptProvenanceLabel({ id: 's9', text: 'x', subject: null, quoteBack }, null)).toBe('From an earlier entry');
    expect(promptProvenanceLabel({ id: null, text: 'x', subject: { kind: 'entry', id: 'e1' }, quoteBack }, { kind: 'entry', name: null, frequency: null })).toBe('From an earlier entry');
    expect(QUOTE_SOURCE_LABEL).toBe('From an earlier entry');
  });
  it('still names the person a quote-back prompt names', () => {
    const quoteBack = { quotedSnippet: 'She called again.', sourceEntryId: 'e2' };
    expect(promptProvenanceLabel({ ...danielleServerPrompt, quoteBack }, danielle)).toBe('About Danielle');
  });
  it('drops the count when it is unknown or 1', () => {
    expect(promptProvenanceLabel({ id: null, text: 'the Critic?', subject: { kind: 'part', id: 'p1' } }, { ...part, frequency: 1 })).toBe('The Critic');
    expect(promptProvenanceLabel({ id: null, text: 'the Critic?', subject: { kind: 'part', id: 'p1' } }, { ...part, frequency: null })).toBe('The Critic');
  });
});

describe('QUOTE_SOURCE_LINK', () => {
  it('is the one action a quote-back prompt offers', () => {
    expect(QUOTE_SOURCE_LINK).toBe('Open entry');
  });
});

describe('resolveSubjectInfo', () => {
  it('looks the subject up by kind', () => {
    const opt = { id: null, text: 'x', subject: { kind: 'part' as const, id: 'p1' } };
    expect(resolveSubjectInfo(opt, [{ id: 'p1', name: 'the Critic', frequency: 4 }], [])).toEqual(part);
  });
  it('returns name null when the record is not loaded, and null with no subject', () => {
    expect(resolveSubjectInfo({ id: null, text: 'x', subject: { kind: 'mention', id: 'm9' } }, [], [])).toEqual({ kind: 'mention', name: null, frequency: null });
    expect(resolveSubjectInfo({ id: null, text: 'x', subject: null }, [], [])).toBeNull();
  });
  it('returns frequency null for a loaded mention that has no count', () => {
    const opt = { id: null, text: 'x', subject: { kind: 'mention' as const, id: 'm1' } };
    expect(resolveSubjectInfo(opt, [], [{ id: 'm1', name: 'Danielle' }])).toEqual({ kind: 'mention', name: 'Danielle', frequency: null });
  });
  it('takes the store rows as they are, and a loaded part with no count resolves to frequency null', () => {
    // FSPart and FSMention are what useJournalStore holds; both declare frequency optional.
    const parts: FSPart[] = [{ id: 'p1', name: 'the Critic', canonicalName: 'the critic', roleCategory: 'manager' }];
    const mentions: FSMention[] = [];
    const opt = { id: null, text: 'x', subject: { kind: 'part' as const, id: 'p1' } };
    expect(resolveSubjectInfo(opt, parts, mentions)).toEqual({ kind: 'part', name: 'the Critic', frequency: null });
  });
  it('describes an entry subject without looking anything up', () => {
    const opt = { id: null, text: 'x', subject: { kind: 'entry' as const, id: 'e1' } };
    expect(resolveSubjectInfo(opt, [{ id: 'e1', name: 'not an entry', frequency: 9 }], [])).toEqual({ kind: 'entry', name: null, frequency: null });
  });
});

describe('promptCardBodyLabel', () => {
  it('reads the question and where it comes from', () => {
    expect(promptCardBodyLabel('What did Teddy say?', 'From your recent entries', false))
      .toBe('What did Teddy say?, From your recent entries');
  });

  it('says "New." first on a card wearing the New chip', () => {
    expect(promptCardBodyLabel('What did Teddy say?', 'From your recent entries', true))
      .toBe('New. What did Teddy say?, From your recent entries');
  });

  it('ends a quote-back card\'s name with where its quote came from', () => {
    expect(promptCardBodyLabel('What feels different now?', QUOTE_SOURCE_LABEL, false, 'The meeting kept me up.'))
      .toBe('What feels different now?, quote: The meeting kept me up., From an earlier entry');
  });

  it('includes the quoted source line in the accessible card name', () => {
    expect(promptCardBodyLabel('What feels different now?', 'From your recent entries', false, 'The meeting kept me up.'))
      .toBe('What feels different now?, quote: The meeting kept me up., From your recent entries');
  });
});
