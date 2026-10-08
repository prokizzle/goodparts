/**
 * The words of the Day-Zero import (GOO-784, GOO-621). Curly apostrophes and no spaced em dash,
 * for Vale. Two promises run through them: a failed or partial read is never called a success,
 * and every part from past writing is called a suggestion until the person keeps it.
 */
import type { ImportNoteCode, ImportReviewFailureReason } from '../../services/journalImport/importReview';
import type { ImportRefusal } from '../../services/journalImport/importRefusal';
import type { ImportProgress } from '../../services/journalImport/importProgress';

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const entries = (n: number) => plural(n, 'entry', 'entries');

export const IMPORT_COPY = {
  title: 'Bring in past writing',
  entryHint: 'Day One, Reflection, Rosebud or pasted text. No microphone needed.',
  intro:
    'Bring in entries from another journal. GoodParts reads them and suggests parts from your past writing. Nothing joins your parts map until you keep it.',
  formats:
    'Day One: the JSON file inside its export zip. Reflection: the CSV export. Rosebud: the Markdown export. Or paste any writing.',
  oncePerAccount: 'You can bring in one set of past writing per account, up to 50 entries.',
  chooseFile: 'Choose a file',
  pasteInstead: 'Paste text instead',
  pasteLabel: 'Past writing to bring in',
  pastePlaceholder: 'Paste your entries here. A dated heading such as 2024-03-02 starts a new entry.',
  previewPaste: 'Preview',
  reading: 'Reading…',
  startOver: 'Choose something else',
  back: 'Back',
  unavailable: 'Bringing in past writing isn’t available in this version.',
  loadFailed: 'Couldn’t check for past writing you’ve brought in. Check your connection.',

  reviewEyebrow: 'Before anything is sent',
  reviewTitle: (n: number) => `${entries(n)} ready to bring in`,
  undated: (n: number) => `${plural(n, 'entry has', 'entries have')} no date and will be marked Imported.`,
  leftOutByYou: (n: number) => `You’ve left out ${entries(n)}.`,
  partial: 'Not everything in this file will come in. The notes below say what was left out.',
  notesTitle: 'Notes',
  entriesTitle: 'What will be sent',
  undatedLabel: 'Undated',
  leaveOut: 'Leave out',
  putBack: 'Put back',
  overLimit: 'Over the limit',
  confirm: (n: number) => `Bring in ${entries(n)}`,
  confirmHint: 'Sends these entries to GoodParts to store and analyse.',
  sending: 'Bringing in your writing…',

  /** The backstop refused at Confirm: said until the next Confirm, whatever the note then reads. */
  grantRefused: 'Nothing was sent: GoodParts couldn’t confirm it may store and analyse your writing in the cloud. Try again.',

  progressEyebrow: 'Imported',
  progressTitle: 'Your past writing',
  progressLine: (p: Pick<ImportProgress, 'settled' | 'total'>) => `${p.settled} of ${entries(p.total)} read`,
  failedLine: (n: number) => `${plural(n, 'entry', 'entries')} couldn’t be read.`,
  stalledLine: (n: number) => `${plural(n, 'entry', 'entries')} didn’t finish reading and won’t be read now.`,
  drainNote: 'Entries are read about one every 30 seconds, oldest first. You can leave and come back.',
  refresh: 'Refresh',

  suggestionsEyebrow: 'Suggested from your past writing',
  suggestionsHonesty:
    'These come from writing you brought in, not from anything you’ve recorded here. Nothing joins your parts map until you keep it.',
  stillReading: 'Still reading for parts. More suggestions may arrive.',
  readingForParts: 'Looking for parts in your past writing.',
  suggestionsDone: 'You’ve been through every suggestion. The parts you kept are on your parts map.',
  suggestionsLetGo: 'You let these suggestions go. Parts will come from what you record.',
  suggestionsFailed: 'Couldn’t let these go. Check your connection and try again.',
  suggestionsNone: 'No parts stood out in this writing. Parts will come from what you record.',
  suggestionsUnreadable: 'We couldn’t read parts from this writing. Your entries are still in your journal.',
  seenIn: (n: number) => `From ${entries(n)}`,
  addsTo: (name: string) => `Adds to ${name}`,
  keep: 'Keep',
  rename: 'Rename',
  notThis: 'Not this',
  nameLabel: 'Part name',
  keepAs: 'Keep with this name',
  cancel: 'Cancel',
  letAllGo: 'Let all of these go',
  verdictFailed: 'Couldn’t save that. Check your connection and try again.',
  nameRefused: 'That name can’t be used. Try a shorter one.',
  evidenceGone: 'The writing this came from has been deleted, so it can’t be kept. Choose Not this.',
  importedTag: 'From your past writing',
} as const;

/** A feed card's spoken name for an imported entry; `date` is null when the export gave none. */
export function importedEntryLabel(title: string | undefined, date: string | null): string {
  const what = title ? `${title}, imported entry` : 'Imported entry';
  return date ? `${what} from ${date}` : what;
}

const NOTE_TEXT: Readonly<Record<ImportNoteCode, (n: number) => string>> = {
  date_unparseable: (n) => `${plural(n, 'date', 'dates')} couldn’t be read, so ${n === 1 ? 'that entry is' : 'those entries are'} undated.`,
  date_out_of_range: (n) => `${plural(n, 'date was', 'dates were')} before 2000 or in the future, so ${n === 1 ? 'it was' : 'they were'} dropped.`,
  time_assumed: (n) => `${plural(n, 'entry has', 'entries have')} a date but no time, so midday is used.`,
  timezone_assumed: (n) => `${plural(n, 'time has', 'times have')} no time zone, so this phone’s is used.`,
  media_removed: (n) => `Photos and attachments were removed from ${entries(n)}.`,
  assistant_turns_removed: (n) => `The app’s own replies were removed from ${entries(n)}. Only your writing comes in.`,
  no_entry_boundaries: () => 'No dated headings were found, so this comes in as one undated entry.',
  entry_skipped_empty: (n) => `${plural(n, 'entry was', 'entries were')} empty and left out.`,
  entry_skipped_malformed: (n) => `${plural(n, 'entry', 'entries')} couldn’t be read and ${n === 1 ? 'was' : 'were'} left out.`,
  truncated_tail_dropped: () => 'The file ends partway through, so its last entry was left out.',
  entry_too_short: (n) => `${plural(n, 'entry has', 'entries have')} fewer than 5 words and ${n === 1 ? 'was' : 'were'} left out.`,
  entry_too_long: (n) => `${plural(n, 'entry is', 'entries are')} over 20,000 characters and ${n === 1 ? 'was' : 'were'} left out.`,
  over_entry_limit: (n) => `Only the newest 50 entries come in. ${plural(n, 'older entry was', 'older entries were')} left out.`,
  over_import_size: (n) => `That’s more writing than one import holds, so ${plural(n, 'older entry was', 'older entries were')} left out.`,
  control_chars_removed: (n) => `Hidden characters GoodParts can’t store were removed from ${entries(n)}. Your words are unchanged.`,
};

export function importNoteText(code: ImportNoteCode, count: number): string {
  return NOTE_TEXT[code](count);
}

/** Why there is nothing to confirm. Never phrased as a success. */
export type ImportProblem = ImportReviewFailureReason | 'archive' | 'file_too_big' | 'file_unreadable';

const PROBLEM_TEXT: Readonly<Record<ImportProblem, string>> = {
  empty_input: 'That file is empty.',
  undecodable: 'That file isn’t text GoodParts can read. Export it again as JSON, CSV, Markdown or plain text.',
  unsupported_format: 'GoodParts can’t read that kind of file yet.',
  malformed: 'That file is damaged or isn’t the export it looks like, so nothing was read from it.',
  truncated: 'That file ends partway through, so nothing could be read from it. Try exporting it again.',
  unrecognized_structure: 'That file doesn’t look like a journal export GoodParts knows.',
  no_entries: 'No entries with writing were found in that file.',
  nothing_importable: 'Nothing in that file can come in: every entry is under 5 words or over 20,000 characters.',
  nothing_selected: 'You’ve left every entry out. Put one back to continue.',
  payload_too_large: 'That’s more than one import can hold. Leave some entries out to continue.',
  archive: 'That’s a zip file. Open it in Files and choose the JSON file inside.',
  file_too_big: 'That file is too large to read on this phone.',
  file_unreadable: 'Couldn’t open that file. Try choosing it again.',
};

export function importProblemText(problem: ImportProblem): string {
  return PROBLEM_TEXT[problem];
}

const REFUSAL_TEXT: Readonly<Record<ImportRefusal['kind'], string>> = {
  withdrawn: 'Processing is turned off for this account, so past writing can’t be brought in. Nothing was sent.',
  already_imported: 'This account already has its past writing. Only one import is allowed per account.',
  account_changed: 'You’re signed in to a different account now, so this import wasn’t sent again.',
  entry_refused: 'One entry couldn’t be accepted, so nothing was brought in. Leave it out and try again.',
  too_large: 'That’s more than one import can hold, so nothing was brought in. Leave some entries out and try again.',
  unavailable: 'Bringing in past writing isn’t available right now. Nothing was brought in.',
  failed: 'Couldn’t reach GoodParts. Nothing was lost; try again.',
};

/** What a refused import says; names the entry when the server did (one-based for people). */
export function importRefusalText(refusal: ImportRefusal): string {
  if (refusal.kind === 'entry_refused' && refusal.entryIndex !== null) {
    return `Entry ${refusal.entryIndex + 1} couldn’t be accepted, so nothing was brought in. Leave it out and try again.`;
  }
  return REFUSAL_TEXT[refusal.kind];
}

const DATE_FORMAT: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };

export function importDateLabel(iso: string | null): string {
  return iso === null ? IMPORT_COPY.undatedLabel : new Date(iso).toLocaleDateString('en-US', DATE_FORMAT);
}

export function importDateRangeLabel(range: { earliest: string; latest: string } | null): string | null {
  if (range === null) return null;
  const from = importDateLabel(range.earliest);
  const to = importDateLabel(range.latest);
  return from === to ? `Written ${from}` : `Written ${from} to ${to}`;
}

const SNIPPET_CHARS = 90;

/** The start of an entry for the review list, on one line. */
export function importSnippet(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > SNIPPET_CHARS ? `${line.slice(0, SNIPPET_CHARS).trimEnd()}…` : line;
}

/** A Leave out / Put back control's label: the visible number (when it has one), date and snippet. */
/** A suggestion button's spoken name: each card's Keep, Rename and Not this name their part. */
export function suggestionActionLabel(action: string, partName: string): string {
  return `${action}: ${partName}`;
}

export function importEntryToggleLabel(action: string, number: number | null, date: string, text: string): string {
  const which = number === null ? date : `entry ${number}, ${date}`;
  return `${action}: ${which}, ${importSnippet(text)}`;
}
