import { detectExportFormat } from '../detectExportFormat';

describe('detectExportFormat', () => {
  it('refuses a zip archive: the app does not unzip, the person picks the JSON inside', () => {
    expect(detectExportFormat({ name: 'Journal.zip', text: '' })).toEqual({ ok: false, reason: 'archive' });
    expect(detectExportFormat({ name: 'export', mimeType: 'application/zip', text: '' })).toEqual({ ok: false, reason: 'archive' });
  });

  it('reads the extension first', () => {
    expect(detectExportFormat({ name: 'Journal.JSON', text: 'x' })).toEqual({ ok: true, format: 'dayone_json' });
    expect(detectExportFormat({ name: 'reflection.csv', text: 'x' })).toEqual({ ok: true, format: 'reflection_csv' });
    expect(detectExportFormat({ name: 'rosebud.md', text: '{' })).toEqual({ ok: true, format: 'rosebud_markdown' });
    expect(detectExportFormat({ name: 'notes.markdown', text: '{' })).toEqual({ ok: true, format: 'rosebud_markdown' });
    expect(detectExportFormat({ name: 'pages.txt', text: '{' })).toEqual({ ok: true, format: 'rosebud_markdown' });
  });

  it('falls back to the mime type when the name says nothing', () => {
    expect(detectExportFormat({ name: 'export', mimeType: 'application/json', text: 'x' })).toEqual({ ok: true, format: 'dayone_json' });
    expect(detectExportFormat({ name: 'export', mimeType: 'text/csv', text: 'x' })).toEqual({ ok: true, format: 'reflection_csv' });
    expect(detectExportFormat({ name: 'export', mimeType: 'text/comma-separated-values', text: 'x' })).toEqual({ ok: true, format: 'reflection_csv' });
  });

  it('sniffs pasted or unnamed content', () => {
    expect(detectExportFormat({ text: '  {"entries": []}' })).toEqual({ ok: true, format: 'dayone_json' });
    expect(detectExportFormat({ name: null, mimeType: null, text: '[1]' })).toEqual({ ok: true, format: 'dayone_json' });
    expect(detectExportFormat({ text: 'Title,Text,Date\nA,b,c' })).toEqual({ ok: true, format: 'reflection_csv' });
    expect(detectExportFormat({ text: '﻿content,date\r\nx,y' })).toEqual({ ok: true, format: 'reflection_csv' });
    // A sentence with a comma is writing, not a CSV header.
    expect(detectExportFormat({ text: 'Today, I walked to the river.' })).toEqual({ ok: true, format: 'rosebud_markdown' });
    expect(detectExportFormat({ name: 'notes', mimeType: 'text/plain', text: '# 2024-01-02\nA quiet day.' })).toEqual({ ok: true, format: 'rosebud_markdown' });
  });

  it('reads a pasted CSV header as RFC 4180, so quoted headers are found (GOO-784)', () => {
    const csv = { ok: true, format: 'reflection_csv' };
    const writing = { ok: true, format: 'rosebud_markdown' };
    expect(detectExportFormat({ text: '"Title","Text","Date"\n"A","b","c"' })).toEqual(csv);
    expect(detectExportFormat({ text: '﻿"content" , "date"\r\nx,y' })).toEqual(csv);
    // Embedded commas and doubled quotes inside a quoted header cell stay in that one cell.
    expect(detectExportFormat({ text: '"Mood, 1-5","Entry","Notes ""raw"""\n3,x,y' })).toEqual(csv);
    // A quoted header cell may even hold a newline.
    expect(detectExportFormat({ text: '"Body","Date\n(local)"\nx,y' })).toEqual(csv);
    // A comma inside a quoted cell does not split it into a text column that is not there.
    expect(detectExportFormat({ text: '"a,text,b",c\nx,y' })).toEqual(writing);
    // One cell is not a header, quoted or not.
    expect(detectExportFormat({ text: '"Text"\nA quiet day.' })).toEqual(writing);
    // A header cut off inside its quotes reads as writing.
    expect(detectExportFormat({ text: '"Text,Date' })).toEqual(writing);
  });
});
