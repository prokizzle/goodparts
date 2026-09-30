// Day One's JSON export (GOO-781).
//
// Day One exports a zip holding one `<Journal name>.json` per journal plus media folders. This
// parser reads that JSON file; unzipping is the caller's job. The shape, per Day One's export
// docs and third-party converters (reflectionapp/ai-journal-import-tools, dayone-to-md):
//
//   { "metadata": { "version": "1.0" },
//     "entries": [ { "uuid", "creationDate": "2024-01-15T14:30:00Z", "text", "timeZone",
//                    "tags", "photos", "richText", ... } ] }
//
// Assumptions, each handled defensively:
//   - `text` is Markdown with Day One's backslash escapes ("again\." for "again."); undone here.
//   - Media are inline references like `![](dayone-moment://<id>)`; removed, with a warning.
//   - An entry with no text (photo-only) is skipped, with a result-level warning.
//   - `creationDate` is ISO-8601 in UTC. `timeZone` is not needed to place it.
// `richText` and every other field are ignored.

import { readOccurredAt, type DateContext } from './journalImportDates';
import { isTruncatedJson } from './journalImportJson';
import { normalizeEntryText } from './journalImportText';
import {
  type FormatParseOutcome,
  type JournalParseWarning,
  type SeedEntryUnit,
  warning,
} from './journalImportTypes';

const MEDIA_REFERENCE = /!\[[^\]]*\]\(dayone-moment:[^)]*\)/g;
const MARKDOWN_ESCAPE = /\\([\\`*_{}[\]()#+\-.!>|~])/g;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readEntry(
  raw: Record<string, unknown>,
  ctx: DateContext,
): { text: string; parseWarnings: JournalParseWarning[]; occurredAt: string | null } {
  const source = typeof raw.text === 'string' ? raw.text : '';
  const withoutMedia = source.replace(MEDIA_REFERENCE, '');
  const text = normalizeEntryText(withoutMedia.replace(MARKDOWN_ESCAPE, (_match, ch: string) => ch));
  const date = readOccurredAt(raw.creationDate, ctx);
  const mediaWarnings =
    withoutMedia === source ? [] : [warning('media_removed', 'Photos or other media were left out.')];
  return { text, occurredAt: date.occurredAt, parseWarnings: [...date.warnings, ...mediaWarnings] };
}

export function parseDayOneJson(text: string, ctx: DateContext): FormatParseOutcome {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch (error) {
    const truncated = isTruncatedJson(text);
    return {
      ok: false,
      failure: {
        code: truncated ? 'truncated' : 'malformed',
        message: truncated
          ? 'The Day One export ends partway through; it may not have finished copying.'
          : `The file is not valid JSON (${(error as Error).message}).`,
      },
      warnings: [],
    };
  }
  if (!isRecord(root) || !Array.isArray(root.entries)) {
    return {
      ok: false,
      failure: {
        code: 'unrecognized_structure',
        message: 'This JSON has no "entries" list, so it does not look like a Day One export.',
      },
      warnings: [],
    };
  }

  const entries: SeedEntryUnit[] = [];
  const warnings: JournalParseWarning[] = [];
  root.entries.forEach((raw: unknown, index) => {
    const position = `Entry ${index + 1}`;
    if (!isRecord(raw)) {
      warnings.push(warning('entry_skipped_malformed', `${position} is not an entry object.`));
      return;
    }
    const entry = readEntry(raw, ctx);
    if (entry.text === '') {
      warnings.push(warning('entry_skipped_empty', `${position} has no text.`));
      return;
    }
    entries.push({ ...entry, sourceFormat: 'dayone_json' });
  });
  return { ok: true, entries, warnings };
}
