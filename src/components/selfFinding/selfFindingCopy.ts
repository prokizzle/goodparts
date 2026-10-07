/**
 * Every word the self-finding practice shows or speaks (GOO-706), in one place so the PR's copy
 * review can list them. The copy ships live, so a wording change goes through that review too.
 *
 * Not here, because each is reviewed elsewhere and reused unchanged: the prompt texts
 * (selfFindingPrompts.ts, ids pinned by the backend), the Visit's Back label, APP_STANCE_NOTE and
 * the crisis resources card.
 *
 * A quiet practice before writing or speaking. Never Self or Self-energy as a thing to find or
 * measure (decision 017), nothing clinical (App Store 1.4.1), and nothing that counts, scores or
 * ranks a practice (decision 018). Curly apostrophes and no spaced em dash, for Vale.
 * selfFindingCopy.test.ts holds these rules.
 */

export const SELF_FINDING_COPY = {
  // Home: the entry in the "More ways to begin" sheet, under Speak freely (GOO-977).
  entryAction: 'Find some calm first',
  entryHint: 'Opens a short written practice. The microphone is not used.',

  // The start of the practice.
  eyebrow: 'A QUIET MOMENT',
  intro: 'One question at a time. There’s nothing to get right, and you can stop whenever you like.',
  recentTitle: 'Recent practices',
  recentLoadError: 'Couldn’t load your recent practices.',
  /** A recent practice's date when its timestamp cannot be read. */
  undated: 'Practice',
  anotherPrompt: 'Another prompt',
  anotherPromptHint: 'Shows a different question.',
  done: 'I’m done',
  doneHint: 'Moves on to an optional word and note.',

  // Closing: an optional word and note.
  labelHeading: 'Is there a word for what’s here now?',
  labelHint: 'Optional. Choose a word if one fits.',
  labelClearHint: 'Clears your choice.',
  noteLabel: 'What you noticed',
  notePlaceholder: 'Optional',
  save: 'Save practice',
  saving: 'Saving…',
  tryAgain: 'Try again',

  // Saved. The title is also what the screen announces.
  savedTitle: 'Practice saved',
  savedBody: 'You can come back to this whenever you like.',
  backHome: 'Back home',

  // Saved: the optional Visit after a practice (GOO-707). Never a next step the user owes.
  handoffTitle: 'Visit a part next',
  handoffBody: 'Optional. If a part came up while you were quiet, you can spend a moment with it now.',
  handoffRowHint: 'Opens a short written Visit with this part.',

  // A failed save, one line per refusal a practice can meet.
  failedRetry: 'Couldn’t save this practice. Check your connection and try again.',
  failedClock: 'Couldn’t save this practice. Check that your device’s date and time are right, then try again.',
  failedRejected: 'This practice couldn’t be saved.',
  failedWithdrawn:
    'Processing is turned off for this account, so new practices can’t be saved. Your existing entries are unaffected.',
  failedAccount: 'Your account changed, so this practice wasn’t saved.',

  // Nothing to offer: the Firebase fallback has no Visit RPCs.
  unavailable: 'This practice isn’t available yet.',
} as const;

/** The words a practice may close with, stored exactly as written here (create_visit's p_label). */
export const SELF_FINDING_LABEL_WORDS = ['curiosity', 'calm', 'mixed'] as const;

/** The strings built around a value, here so the review sees their words too. */
export const SELF_FINDING_LABELS = {
  /** A recent practice's label opens with its date, or with the bare word when it has none. */
  rowLead: (date: string | null): string => (date === null ? 'Practice.' : `Practice on ${date}.`),
  rowWord: (word: string): string => `You chose ${word}.`,
  /** A part's row in the Visit offer, spoken as its button's name. */
  handoffRow: (partName: string): string => `Visit ${partName}`,
} as const;
