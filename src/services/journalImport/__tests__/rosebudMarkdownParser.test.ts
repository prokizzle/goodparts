import { parseJournalExport } from '../parseJournalExport';
import { OPTIONS, fixture, summarize } from './journalExportTestKit';

function parse(content: string) {
  return summarize(parseJournalExport({ format: 'rosebud_markdown', content }, OPTIONS));
}

describe('Rosebud markdown export', () => {
  it('splits on dated headings and keeps only the writer’s own turns', () => {
    expect(parse(fixture('rosebud-export.md'))).toEqual({
      ok: true,
      warnings: ['entry_skipped_empty'],
      entries: [
        {
          text:
            'Tense. The critic has been narrating everything I do since the meeting.\n\nHonestly? I think it wants me to be safe from being embarrassed again.',
          occurredAt: '2025-09-05T19:00:00.000Z',
          sourceFormat: 'rosebud_markdown',
          parseWarnings: ['time_assumed', 'assistant_turns_removed'],
        },
        {
          text: 'I noticed the tired part asking for rest and I actually listened.',
          occurredAt: '2025-09-13T04:14:00.000Z',
          sourceFormat: 'rosebud_markdown',
          parseWarnings: ['timezone_assumed', 'assistant_turns_removed'],
        },
      ],
    });
  });

  it('keeps a file with no entry boundaries as one undated entry, flagged', () => {
    expect(parse(fixture('rosebud-undated.md'))).toEqual({
      ok: true,
      warnings: [],
      entries: [
        {
          text:
            "I don't know when I wrote this. The part that keeps me busy wouldn't let me sit still,\nand the younger one underneath it just wanted someone to notice.",
          occurredAt: null,
          sourceFormat: 'rosebud_markdown',
          parseWarnings: ['no_entry_boundaries'],
        },
      ],
    });
  });

  it('dates a one-entry file from its front matter', () => {
    expect(parse('---\ntitle: Morning\ndate: 2025-03-02T08:00:00Z\n---\n\nSlow start today.')).toMatchObject({
      ok: true,
      entries: [{ text: 'Slow start today.', occurredAt: '2025-03-02T08:00:00.000Z', parseWarnings: [] }],
    });
  });

  it('flags front matter without a date as having no boundaries', () => {
    expect(parse('---\ntitle: Morning\n---\nSlow start today.')).toMatchObject({
      ok: true,
      entries: [{ text: 'Slow start today.', occurredAt: null, parseWarnings: ['no_entry_boundaries'] }],
    });
  });

  it('treats unterminated front matter as text', () => {
    expect(parse('---\nnot really front matter')).toMatchObject({
      ok: true,
      entries: [{ text: '---\nnot really front matter' }],
    });
  });

  it('starts an entry at a "Date:" line and keeps a preamble with writing as undated', () => {
    expect(parse('Loose note first.\n\nDate: 2025-01-02\nSecond note.')).toMatchObject({
      ok: true,
      entries: [
        { text: 'Loose note first.', occurredAt: null, parseWarnings: [] },
        { text: 'Second note.', occurredAt: '2025-01-02T19:00:00.000Z' },
      ],
    });
  });

  it('keeps a non-date heading inside an entry as the writer’s text', () => {
    expect(parse('## 2025-01-02\n### Things I noticed\nA lot.\n\n## Trailing heading')).toMatchObject({
      ok: true,
      entries: [{ text: '### Things I noticed\nA lot.\n\n## Trailing heading' }],
    });
  });

  it('does not take a heading followed by ordinary prose as a boundary', () => {
    expect(parse('## Just a title\nNot a date line.')).toMatchObject({
      ok: true,
      entries: [{ text: '## Just a title\nNot a date line.', parseWarnings: ['no_entry_boundaries'] }],
    });
  });

  it('reads bare speaker labels and heading labels, and ignores prose that starts with a name', () => {
    const content = [
      '## 2025-01-02',
      '#### Rosebud',
      'A question from the coach.',
      'Me',
      'You know, I kept thinking about it.',
      'AI is everywhere at work lately.',
    ].join('\n');
    expect(parse(content)).toMatchObject({
      ok: true,
      entries: [
        {
          text: 'You know, I kept thinking about it.\nAI is everywhere at work lately.',
          parseWarnings: ['time_assumed', 'assistant_turns_removed'],
        },
      ],
    });
  });

  it('fails when only the assistant spoke', () => {
    expect(parse('Rosebud: Anything on your mind?')).toEqual({
      ok: false,
      failure: 'no_entries',
      warnings: ['entry_skipped_empty'],
    });
  });

  it('keeps unlabelled replies when only Rosebud’s turns are labelled', () => {
    const content =
      '## September 5, 2025\n\nRosebud: How was your day?\n\nIt was rough. I cried at work.\n\nRosebud: Why?\n\nMy boss yelled.\n';
    expect(parse(content)).toMatchObject({
      ok: true,
      warnings: [],
      entries: [
        {
          text: 'It was rough. I cried at work.\n\nMy boss yelled.',
          parseWarnings: ['time_assumed', 'assistant_turns_removed'],
        },
      ],
    });
  });

  it('with only Rosebud labelled, drops a bare heading label’s whole paragraph', () => {
    const content = '## 2025-01-02\n#### Rosebud\n\nWhat stood out today?\nTake your time.\n\nThe walk home.';
    expect(parse(content)).toMatchObject({
      ok: true,
      entries: [{ text: 'The walk home.', parseWarnings: ['time_assumed', 'assistant_turns_removed'] }],
    });
  });

  it('keeps a date or a long number alone on a body line as the writer’s text', () => {
    const content = '## September 5, 2025\nI remember\nJune 3, 2019\nas the day it changed.\nCall\n5551234567\nback.';
    expect(parse(content)).toMatchObject({
      ok: true,
      entries: [
        {
          text: 'I remember\nJune 3, 2019\nas the day it changed.\nCall\n5551234567\nback.',
          occurredAt: '2025-09-05T19:00:00.000Z',
          parseWarnings: ['time_assumed'],
        },
      ],
    });
  });

  it('does not take an epoch number heading as an entry date', () => {
    expect(parse('## 1705331400\nJust text.')).toMatchObject({
      ok: true,
      entries: [{ text: '## 1705331400\nJust text.', occurredAt: null, parseWarnings: ['no_entry_boundaries'] }],
    });
  });

  it('fails a file that is only an export title', () => {
    expect(parse('# My Rosebud Journal Export\n')).toEqual({ ok: false, failure: 'no_entries', warnings: [] });
  });

  it('drops a headings-only preamble silently', () => {
    expect(parse('# Export\n\n## 2025-01-02\nHello.')).toMatchObject({
      ok: true,
      warnings: [],
      entries: [{ text: 'Hello.' }],
    });
  });
});
