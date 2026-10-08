import { prepareJournalImport } from '../prepareJournalImport';
import { OPTIONS, fixture } from './journalExportTestKit';

const CONTEXT = { nowMs: OPTIONS.nowMs, utcOffsetMinutes: OPTIONS.utcOffsetMinutes };

describe('prepareJournalImport', () => {
  it('reads a picked Day One file by its name and parses it', () => {
    const bytes = new TextEncoder().encode(fixture('dayone-journal.json'));
    const prepared = prepareJournalImport({ name: 'Journal.json', mimeType: 'application/json', content: bytes }, CONTEXT);
    expect(prepared.kind).toBe('parsed');
    expect(prepared.kind === 'parsed' && prepared.parse.format).toBe('dayone_json');
  });

  it('parses pasted text with no name as journal writing', () => {
    const prepared = prepareJournalImport({ content: 'A synthetic page about the long walk home tonight.' }, CONTEXT);
    expect(prepared.kind === 'parsed' && prepared.parse.ok && prepared.parse.entries).toHaveLength(1);
  });

  it('refuses a zip before reading it', () => {
    expect(prepareJournalImport({ name: 'Day One.zip', content: new Uint8Array([0x50, 0x4b]) }, CONTEXT)).toEqual({ kind: 'archive' });
  });

  it('lets the parser report bytes that are not text, rather than guessing', () => {
    const prepared = prepareJournalImport({ name: 'Journal.json', content: new Uint8Array([0xff, 0xfe, 0xfd]) }, CONTEXT);
    expect(prepared.kind === 'parsed' && !prepared.parse.ok && prepared.parse.failure.code).toBe('undecodable');
    const unnamed = prepareJournalImport({ content: new Uint8Array([0xff]) }, CONTEXT);
    expect(unnamed.kind === 'parsed' && !unnamed.parse.ok && unnamed.parse.failure.code).toBe('undecodable');
  });
});
