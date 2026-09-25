/**
 * Every word the Visit flow shows or speaks (GOO-609), in one place so the PR's copy review can
 * list them. The copy ships live, so a wording change goes through that review too.
 *
 * Not here, because each is reviewed elsewhere and reused unchanged: the prompt texts (HER-136's,
 * from the manifest via unblendingPrompts.ts), the stance words (partStanceLabel), the Reflect
 * button's label (reflectButtonState.ts) and APP_STANCE_NOTE, which says what the app is not and so
 * has to name therapy.
 *
 * Journaling language, framed as how the user meets a part. Never Self or Self-energy, nothing
 * clinical (App Store 1.4.1), and nothing that counts, scores or ranks a Visit (decisions 017, 018
 * and 021). Curly apostrophes and no spaced em dash, for Vale. visitCopy.test.ts holds these rules.
 */

export const VISIT_COPY = {
  // Part detail: the entry and the recent Visits.
  entryAction: 'Visit this part',
  entryHint: 'A short written check-in with this part. The microphone is not used.',
  recentTitle: 'Your visits',
  recentLoadError: 'Couldn’t load your visits.',
  /** A recent Visit's date when its timestamp cannot be read. */
  undated: 'Visit',

  // The Visit screen.
  back: 'Back',
  eyebrow: 'VISIT',
  stanceHeading: 'How are you meeting this part right now?',
  stanceHint: 'Optional. Choose a word if one fits.',
  stanceClearHint: 'Clears your choice.',
  noteLabel: 'What you noticed',
  notePlaceholder: 'Optional',
  save: 'Save visit',
  saving: 'Saving…',
  tryAgain: 'Try again',

  // Saved. The title is also what the screen announces.
  savedTitle: 'Visit saved',
  savedBody: 'It’s on this part’s page now.',
  reflectLead: 'If you want to say more, you can reflect out loud.',
  backToPart: 'Back to part',

  // A failed save, one line per VisitSaveRefusal.
  failedRetry: 'Couldn’t save this visit. Check your connection and try again.',
  failedClock: 'Couldn’t save this visit. Check that your device’s date and time are right, then try again.',
  failedRejected: 'This visit couldn’t be saved.',
  failedWithdrawn:
    'Processing is turned off for this account, so new visits can’t be saved. Your existing entries are unaffected.',
  failedAccount: 'Your account changed, so this visit wasn’t saved.',
  failedPartGone: 'This part isn’t in your journal anymore, so this visit wasn’t saved.',

  // A Visit screen with nothing to offer. The part lines are the part screen's own.
  partLoadError: 'Couldn’t load this part.',
  partNotFound: 'Part not found',
  unavailable: 'Visits aren’t available yet.',
  /** An exile without a go-deeper grant, reached by a link or with the grant withdrawn. */
  unavailableForPart: 'Visits aren’t available for this part right now.',
} as const;

/** The strings built around a value, here so the review sees their words too. */
export const VISIT_LABELS = {
  /** The entry's accessibility label, as Reflect's is `Reflect on ${heading}`. */
  entry: (partName: string): string => `Visit ${partName}`,
  /** A recent Visit row's label opens with its date, or with the bare word when it has none. */
  rowLead: (date: string | null): string => (date === null ? 'Visit.' : `Visit on ${date}.`),
  rowPrompt: (title: string): string => `${title}.`,
  /** The part screen's wording for a stance chip. */
  rowStance: (stance: string): string => `How you met this part: ${stance}.`,
  rowNote: (note: string): string => `Your note: ${note}`,
} as const;
