import {
  transcriptDisclosure,
  TRANSCRIPT_PEEK_LINES,
  TRANSCRIPT_COLLAPSE_MIN_CHARS,
} from '../transcriptDisclosure';

const long = 'I kept replaying the meeting. '.repeat(20);
const short = 'A short one.';

describe('transcriptDisclosure — long transcript', () => {
  it('clamps to a peek rather than hiding the text entirely', () => {
    // A bare "Show transcript" row would hide the one thing people come here to check:
    // whether the transcriber heard them right. GOO-372's "Kora" was found by reading this.
    const d = transcriptDisclosure(long, false);
    expect(d.collapsible).toBe(true);
    expect(d.numberOfLines).toBe(TRANSCRIPT_PEEK_LINES);
    expect(TRANSCRIPT_PEEK_LINES).toBeGreaterThan(0);
  });

  it('unclamps when expanded', () => {
    expect(transcriptDisclosure(long, true).numberOfLines).toBeUndefined();
  });

  it('labels the control with what it reveals, not "toggle"', () => {
    expect(transcriptDisclosure(long, false).toggleLabel).toBe('Read the full transcript');
    expect(transcriptDisclosure(long, true).toggleLabel).toBe('Show less');
  });

  it('gives a screen reader the direction of travel', () => {
    expect(transcriptDisclosure(long, false).accessibilityLabel).toMatch(/expand/i);
    expect(transcriptDisclosure(long, true).accessibilityLabel).toMatch(/collapse/i);
  });
});

describe('transcriptDisclosure — short transcript', () => {
  it('offers no control, because there is nothing behind it', () => {
    // An expand button that reveals nothing reads as broken.
    const d = transcriptDisclosure(short, false);
    expect(d.collapsible).toBe(false);
    expect(d.numberOfLines).toBeUndefined();
    expect(d.toggleLabel).toBeUndefined();
    expect(d.accessibilityLabel).toBeUndefined();
  });

  it('stays uncollapsed even if the screen somehow passes expanded', () => {
    expect(transcriptDisclosure(short, true).collapsible).toBe(false);
  });

  it('measures the trimmed length, so whitespace cannot fake a long transcript', () => {
    const padded = `   ${short}${' '.repeat(500)}`;
    expect(transcriptDisclosure(padded, false).collapsible).toBe(false);
  });
});

describe('the collapse threshold', () => {
  it('does not collapse exactly at the boundary, only past it', () => {
    const atBoundary = 'x'.repeat(TRANSCRIPT_COLLAPSE_MIN_CHARS);
    const overBoundary = 'x'.repeat(TRANSCRIPT_COLLAPSE_MIN_CHARS + 1);
    expect(transcriptDisclosure(atBoundary, false).collapsible).toBe(false);
    expect(transcriptDisclosure(overBoundary, false).collapsible).toBe(true);
  });

  it('is generous enough that the control never reveals a single line', () => {
    // Erring low produces an expand button that opens onto almost nothing. Roughly two
    // lines of journalBody at default text size.
    expect(TRANSCRIPT_COLLAPSE_MIN_CHARS).toBeGreaterThanOrEqual(100);
  });
});

describe('empty and missing transcripts', () => {
  it('treats an empty string as nothing to disclose', () => {
    expect(transcriptDisclosure('', false).collapsible).toBe(false);
  });

  it('survives a null or undefined transcript rather than throwing mid-pipeline', () => {
    // A still-transcribing entry can reach this screen with no transcript at all. No cast
    // here any more — the signature admits it, so the case is in the type system.
    expect(transcriptDisclosure(null, false).collapsible).toBe(false);
    expect(transcriptDisclosure(undefined, false).collapsible).toBe(false);
  });
});
