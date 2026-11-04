/**
 * Every word the unsent-letter flow shows or speaks (GOO-787), in one place so the PR's copy review
 * can list them. The copy ships live, so a wording change goes through that review too.
 *
 * A letter is private and stays in the journal: no word here offers to send, share, post, mail or
 * address it to anyone (backend decision 019). Self is not a part (decision 017), so no line names
 * Self; a letter to one's past or future self is its own kind. Nothing clinical (App Store 1.4.1),
 * and nothing counts, scores or strings letters together (decision 018). Curly apostrophes and no
 * spaced em dash, for Vale. letterCopy.test.ts holds these rules.
 *
 * Not here, because each is reused unchanged and reviewed where it lives: the Visit's Back label and
 * its pill (VisitButton), the microphone grant row, the daily-limit line, and the crisis resources
 * card. The free-entries line is here, as `failedTrial`, because it names this screen's button.
 */

import type { UnsentLetterAddresseeKind } from '../../services/unsentLetterAddressee';

/** The footer's label after a refused save; the free-entries line names it (goodparts-zqph). */
const TRY_AGAIN = 'Try again';

export const LETTER_COPY = {
  // Home: the entry under the self-finding practice.
  entryAction: 'Write an unsent letter',
  entryHint: 'Opens a private letter that stays in your journal.',

  // Part and person detail.
  writeAction: 'Write a letter',
  writePartHint: 'Opens a private letter to or from this part.',
  writePersonHint: 'Opens a private letter to this person.',

  // The start.
  eyebrow: 'AN UNSENT LETTER',
  intro: 'It stays in your journal, and you can stop whenever you like.',
  kindHeading: 'Who is this letter to?',
  kindHint: 'Chooses who the letter is to.',

  // Who: a part from the roster, or a person from the roster or by name.
  partHeading: 'Which part?',
  fromPartHeading: 'Which part is writing?',
  partsEmpty: 'The parts you meet in your entries appear here.',
  personHeading: 'Who is it to?',
  personNameLabel: 'Their name',
  personNamePlaceholder: 'Or type a name',
  continue: 'Continue',
  change: 'Change',
  changeHint: 'Goes back to choosing who the letter is to.',

  // Write or speak.
  modeHeading: 'How would you like to write it?',
  modeWrite: 'Write it',
  modeRecord: 'Say it out loud',
  letterLabel: 'Your letter',
  letterPlaceholder: 'Write whatever comes.',
  fewWords: 'A few more words and it can be saved.',
  save: 'Save letter',
  saving: 'Saving…',
  tryAgain: TRY_AGAIN,
  record: 'Record',
  recordHint: 'Records your letter. It’s saved to your journal when you stop.',
  recordAgain: 'Record again',

  // Saved. The title is also what the screen announces. A typed letter is done when the server
  // has kept it; a recorded one when its take is stored on the phone, before the server has seen
  // who it's to, so its lines promise only the recording.
  savedTitle: 'Letter saved',
  savedBody: 'It’s in your journal, and it stays there.',
  savedRecordedTitle: 'Recording saved',
  savedRecordedBody:
    'It becomes a letter in your journal once it’s transcribed. If who it’s to isn’t in your journal anymore by then, its card in your journal will say so.',
  backHome: 'Back home',

  // A failed save, one line per refusal a letter can meet. The daily-limit line is the journal's own
  // (data/trial.ts). The free-entries line is the journal's too, but names this screen's button,
  // which reads Try again, not Retry (goodparts-zqph).
  failedTrial: `You’re out of free entries. Subscribe, then tap ${TRY_AGAIN} to save this one.`,
  failedRetry: 'Couldn’t save this letter. Check your connection and try again.',
  failedTooShort: 'This letter is a little short to save. Add a few more words.',
  failedAddressee: 'That part or person isn’t in your journal anymore, so this letter wasn’t saved. Choose who it’s to again.',
  failedAccount: 'Your account changed, so this letter wasn’t saved.',
  failedRecording: 'Couldn’t save that recording. You can record it again.',
  /** A recorded letter the server refused its who for, on the journal's waiting card. The take is
   *  kept without its letter, and is saved as a plain entry on Retry or on the app's next launch,
   *  whichever comes first. */
  failedRecordingAddressee:
    'This recording couldn’t be kept as a letter, because who it’s to isn’t in your journal anymore. It’s safe, and it will be saved as a journal entry instead.',

  // Leaving with words written.
  leaveTitle: 'Leave this letter?',
  leaveMessage: 'What you’ve written here won’t be saved.',
  leaveConfirm: 'Leave',
  leaveCancel: 'Keep writing',

  // The journal: a letter's tag and the rows on part and person detail.
  tag: 'Unsent letter',
  recentTitle: 'Letters',
  recentLoadError: 'Couldn’t load your letters.',
  /** A letter row's date when its timestamp cannot be read. */
  undated: 'Letter',
} as const;

/** Each kind's choice, and the letter's line when it names no one the app can show. */
export const LETTER_KIND_LABELS: Readonly<Record<UnsentLetterAddresseeKind, string>> = {
  to_part: 'To one of my parts',
  from_part: 'From one of my parts',
  to_person: 'To someone in my life',
  to_self_past: 'To my past self',
  to_self_future: 'To my future self',
};

/** The strings built around a value, here so the review sees their words too. */
export const LETTER_LABELS = {
  /** Who a letter is to (or, for from_part, who wrote it), by name. */
  to: (name: string): string => `To ${name}`,
  from: (name: string): string => `From ${name}`,
  /** The feed card's and entry detail's tag. */
  tag: (addressee: string): string => `${LETTER_COPY.tag} · ${addressee}`,
  /** A letter entry's card, spoken as its button's name. */
  card: (addressee: string, date: string): string => `${LETTER_COPY.tag}, ${addressee}, from ${date}`,
  /** A row under Letters, spoken as its link's name. */
  row: (addressee: string, date: string): string => `${addressee}, ${date}`,
  /** Part or person detail's pill, spoken as its button's name. */
  writeTo: (name: string): string => `Write a letter to ${name}`,
} as const;
