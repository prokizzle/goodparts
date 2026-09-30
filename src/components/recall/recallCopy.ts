/**
 * Every line grounded recall shows when it does not answer (GOO-789), in one place so the PR's
 * copy review can list them. The copy ships live, so a wording change goes through that review
 * too. Decision 031 documents them as the refuse copy; recallOutcome.ts names the outcomes.
 *
 * The rules, which recallCopy.test.ts holds:
 *   - Honest about the journal, never about the user: thin data is what the journal holds, and a
 *     failure says nothing was answered, so it can never read as an empty answer.
 *   - Nothing clinical and no clinical theater (App Store 1.4.1): no therapy, diagnosis or
 *     treatment words, and nothing surer than the evidence ("always", "definitely", "proves").
 *   - Nothing counts (decision 018): no numbers, and the cooldown never shows how long is left.
 *   - One distinct line per outcome, so thin and failed stay apart.
 *   - Curly apostrophes and no spaced em dash, for Vale.
 *
 * The support line sits beside the existing crisis resource link (crisisResourceLink.ts); it does
 * not replace it (decision 019).
 */

export const RECALL_COPY = {
  // Thin evidence: an honest refusal.
  thin: 'Your journal doesn’t hold enough about this yet to answer honestly.',
  thinHint: 'Answers only draw on entries that have finished.',

  // Nothing was answered. `failedRetry` is the retry control's label.
  failed: 'Couldn’t reach your journal just now, so nothing was answered.',
  failedRetry: 'Try again',
  /** An answer arrived and did not hold up against the evidence (`canRetry: false`). */
  failedFinal: 'This answer didn’t hold up against your entries, so it isn’t shown.',

  cooldown: 'Give the last answer a moment before asking again.',
  emptyQuestion: 'Ask about something you’ve recorded.',
  withdrawn: 'Processing is off for your account, so your journal can’t be asked.',
  support:
    'This sounds heavy to look back on alone. Talking with someone you trust may matter more than an answer right now.',
} as const;
