// Rosebud's Markdown export (GOO-781).
//
// Rosebud (rosebud.app) exports from Settings → "Export to Markdown", all entries or one. Its
// file layout is not published, so this parser assumes as little as it can and says so:
//
//   - An entry starts at a heading whose text is a date ("## September 5, 2025",
//     "### 2025-09-05", "## Friday, September 12, 2025 at 9:14 PM"), at a non-date heading whose
//     next non-blank line is a date alone ("## Evening wind-down" then "*Sept 12, 2025*"), or at
//     a "Date: …" line. The non-date title is left out: Rosebud may generate it. A date alone on
//     any other line is the writer's text ("June 3, 2019" recalled mid-entry), and bare epoch
//     numbers are never dates here: a line of ten digits is likelier a phone number.
//   - A file with none of those is one undated entry flagged `no_entry_boundaries`, unless YAML
//     front matter carries a `date:` (the one-file-per-entry shape).
//   - Rosebud is a guided chat. Decision 017 requires only the writer's own words to reach the
//     analyzer, so a turn labelled as Rosebud's ("Rosebud:", "**Rosebud:**", "#### Rosebud",
//     also "AI", "Assistant", "Coach") is dropped. When the entry labels the writer's turns too
//     ("You:", "Me:", "User:"), Rosebud's turn runs to the next writer label, so a reply of
//     several paragraphs is dropped whole. When it labels only Rosebud's, the writer's replies
//     are the unlabelled paragraphs, so Rosebud's turn ends at the next blank line. Dropping
//     flags the entry `assistant_turns_removed`, so the review step can show it.
//   - Headings before the first entry (an export title) are dropped; other writing there is kept
//     as an undated entry. A file that is only headings has no entries.

import { isCalendarDate, readOccurredAt, type DateContext } from './journalImportDates';
import { normalizeEntryText } from './journalImportText';
import {
  type FormatParseOutcome,
  type JournalParseWarning,
  type SeedEntryUnit,
  warning,
} from './journalImportTypes';

interface Section {
  /** The raw date text that opened the section; null for a preamble or an unbounded file. */
  readonly dateRaw: string | null;
  readonly lines: string[];
}

const HEADING = /^#{1,6}\s+(.*?)\s*#*\s*$/;
const DATE_LINE = /^date:\s*(.+)$/i;
const EMPHASIS = /^[*_]+|[*_]+$/g;
const SPEAKER =
  /^(?:#{1,6}\s+)?(?:\*\*|__)?(rosebud|assistant|ai|coach|me|you|user)(?:\*\*|__)?\s*(:)?(?:\*\*|__)?\s*(.*)$/i;
const ASSISTANT_SPEAKERS = new Set(['rosebud', 'assistant', 'ai', 'coach']);

function stripEmphasis(text: string): string {
  return text.trim().replace(EMPHASIS, '').trim();
}

/** The date a line states on its own ("*Sept 12, 2025*", "Date: 2025-09-12"), or null. */
function dateOnLine(line: string): string | null {
  const plain = stripEmphasis(line);
  const labelled = DATE_LINE.exec(plain);
  const candidate = labelled === null ? plain : (labelled[1] as string).trim();
  return isCalendarDate(candidate) ? candidate : null;
}

/** The date of a "Date: …" line, or null. A bare date line is only a boundary after a heading. */
function labelledDate(line: string): string | null {
  return DATE_LINE.test(stripEmphasis(line)) ? dateOnLine(line) : null;
}

function isWriting(line: string): boolean {
  return line.trim() !== '' && !HEADING.test(line);
}

function splitFrontMatter(text: string): { body: string; date: string | null } {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  if (match === null) return { body: text, date: null };
  const dateLine = (match[1] as string).split('\n').map((line) => DATE_LINE.exec(line.trim())).find(Boolean);
  return { body: text.slice(match[0].length), date: dateLine ? (dateLine[1] as string).trim() : null };
}

function nextNonBlank(lines: readonly string[], from: number): number {
  let i = from;
  while (i < lines.length && (lines[i] as string).trim() === '') i += 1;
  return i;
}

function splitSections(lines: readonly string[]): Section[] {
  const sections: Section[] = [{ dateRaw: null, lines: [] }];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] as string;
    const heading = HEADING.exec(line);
    let dateRaw = heading === null ? labelledDate(line) : dateOnLine(heading[1] as string);
    if (heading !== null && dateRaw === null) {
      const next = nextNonBlank(lines, i + 1);
      const nextDate = next < lines.length ? dateOnLine(lines[next] as string) : null;
      if (nextDate !== null) {
        dateRaw = nextDate;
        i = next;
      }
    }
    if (dateRaw === null) (sections[sections.length - 1] as Section).lines.push(line);
    else sections.push({ dateRaw, lines: [] });
  }
  return sections;
}

interface SpeakerLabel {
  readonly isAssistant: boolean;
  /** Text after the label on the same line ("You: fine" → "fine"); empty for a bare label. */
  readonly rest: string;
}

/** The speaker a line names, or null for prose ("AI is everywhere" names no one). */
function speakerLabel(line: string): SpeakerLabel | null {
  const speaker = SPEAKER.exec(line.trim());
  if (speaker === null || (speaker[2] === undefined && speaker[3] !== '')) return null;
  return {
    isAssistant: ASSISTANT_SPEAKERS.has((speaker[1] as string).toLowerCase()),
    rest: speaker[3] as string,
  };
}

/** The writer's lines only, and whether anything labelled as the assistant was dropped. */
function writerLines(lines: readonly string[]): { kept: string[]; removedAssistant: boolean } {
  const labels = lines.map(speakerLabel);
  // With no writer labels, the writer's replies are unlabelled: a blank line ends Rosebud's turn.
  const blankEndsAssistant = !labels.some((label) => label !== null && !label.isAssistant);
  const kept: string[] = [];
  let assistantSpeaking = false;
  // Whether Rosebud's current turn has said anything yet: the blank line after a bare
  // "#### Rosebud" label opens the turn rather than ending it.
  let assistantHasSpoken = false;
  let removedAssistant = false;
  lines.forEach((line, index) => {
    const label = labels[index] as SpeakerLabel | null;
    const blank = line.trim() === '';
    if (label !== null) {
      assistantSpeaking = label.isAssistant;
      assistantHasSpoken = label.rest !== '';
      removedAssistant ||= assistantSpeaking;
      if (!assistantSpeaking && label.rest !== '') kept.push(label.rest);
      return;
    }
    if (assistantSpeaking && blankEndsAssistant && blank && assistantHasSpoken) assistantSpeaking = false;
    assistantHasSpoken ||= !blank;
    if (!assistantSpeaking) kept.push(line);
  });
  return { kept, removedAssistant };
}

export function parseRosebudMarkdown(text: string, ctx: DateContext): FormatParseOutcome {
  const { body, date: frontMatterDate } = splitFrontMatter(text.replace(/\r\n?/g, '\n'));
  const sections = splitSections(body.split('\n'));
  const [preamble, ...dated] = sections as [Section, ...Section[]];
  const unbounded = dated.length === 0;
  const preambleHasWriting = preamble.lines.some(isWriting);
  // A preamble of headings alone is an export title, not an entry, bounded or not.
  const preambleUnits: Section[] = preambleHasWriting ? [preamble] : [];
  const units: Section[] = unbounded
    ? preambleUnits.map((section) => ({ ...section, dateRaw: frontMatterDate }))
    : [...preambleUnits, ...dated];

  const entries: SeedEntryUnit[] = [];
  const warnings: JournalParseWarning[] = [];
  units.forEach((section, index) => {
    const { kept, removedAssistant } = writerLines(section.lines);
    const entryText = normalizeEntryText(kept.join('\n'));
    if (entryText === '') {
      warnings.push(warning('entry_skipped_empty', `Entry ${index + 1} has none of the writer's own text.`));
      return;
    }
    const date = readOccurredAt(section.dateRaw, ctx);
    const parseWarnings: JournalParseWarning[] = [...date.warnings];
    if (removedAssistant) {
      parseWarnings.push(warning('assistant_turns_removed', "Rosebud's replies were left out."));
    }
    if (unbounded && frontMatterDate === null) {
      parseWarnings.push(warning('no_entry_boundaries', 'No dated entries were found; the file is one entry.'));
    }
    entries.push({ text: entryText, occurredAt: date.occurredAt, sourceFormat: 'rosebud_markdown', parseWarnings });
  });
  return { ok: true, entries, warnings };
}
