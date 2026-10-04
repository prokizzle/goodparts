/**
 * Whether an entry's transcript needs an expand control, and what the collapsed state says
 * (GOO-380).
 *
 * The entry screen used to render the full transcript third, above the reflection, the parts
 * and the people. So everything the app contributed sat below an unbounded wall of the user's
 * own words — a 30-minute take is around 4,500 of them — and the screen read as a record of
 * what you said with some notes attached. That is backwards for a product whose value is the
 * reply, not the recording.
 *
 * The transcript moved below the analysis and collapsed. It stays reachable and unedited,
 * because it is the evidence the per-part quotes are drawn from; it just stops being the
 * headline.
 *
 * Lives in a `.ts` because `collectCoverageFrom` holds `src/**\/*.ts` at 100% and excludes
 * `.tsx` entirely.
 */

/**
 * Lines of transcript visible while collapsed.
 *
 * Not zero, and that is the load-bearing choice. A bare "Show transcript" row would hide the
 * one thing people come to this section to check — whether the transcriber heard them
 * correctly. The misspelling behind GOO-372 ("Kora" for "Cora") was found by reading exactly
 * this text. Two lines is enough to recognise the opening of your own sentence and to catch a
 * name that came out wrong, without reinstating the wall.
 */
export const TRANSCRIPT_PEEK_LINES = 2;

/**
 * Below this, collapsing is pure cost: the control takes a row, the animation takes a beat,
 * and the thing being hidden was already shorter than the peek. Sized to roughly two lines of
 * `journalBody` at default text size — deliberately generous, since the failure of guessing
 * too low is an expand button that reveals nothing, which reads as broken.
 */
export const TRANSCRIPT_COLLAPSE_MIN_CHARS = 140;

export interface TranscriptDisclosure {
  /** Whether to render an expand/collapse control at all. */
  collapsible: boolean;
  /** `numberOfLines` for the transcript Text; undefined means unclamped. */
  numberOfLines: number | undefined;
  /** Label for the control. Absent when there is no control. */
  toggleLabel: string | undefined;
  /** Accessibility label — states what expands, not just "toggle". */
  accessibilityLabel: string | undefined;
}

/**
 * Resolve the disclosure state for one transcript.
 *
 * `expanded` is passed in rather than held here: it belongs to the screen, and it must reset
 * when the entry changes. A module-level cache would make opening one long transcript leave
 * every subsequent entry expanded, which is the wrong default for exactly the entries where
 * collapsing matters most.
 */
export function transcriptDisclosure(
  // Nullable on purpose rather than by accident. A still-transcribing entry reaches this
  // screen with no transcript at all, and `entry.transcript` is `cleaned_transcript ??
  // transcript` (mappers.ts:92) — both nullable at the row. Typing it `string` and relying
  // on a cast at the call site would push the one case that actually happens out of the
  // type system.
  transcript: string | null | undefined,
  expanded: boolean,
): TranscriptDisclosure {
  const text = transcript ?? '';
  if (text.trim().length <= TRANSCRIPT_COLLAPSE_MIN_CHARS) {
    return {
      collapsible: false,
      numberOfLines: undefined,
      toggleLabel: undefined,
      accessibilityLabel: undefined,
    };
  }
  return {
    collapsible: true,
    numberOfLines: expanded ? undefined : TRANSCRIPT_PEEK_LINES,
    toggleLabel: expanded ? 'Show less' : 'Read the full transcript',
    accessibilityLabel: expanded ? 'Collapse the transcript' : 'Expand to read the full transcript',
  };
}
