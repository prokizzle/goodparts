/**
 * Pure visibility/labelling rules for the global recording sheet.
 *
 * Split out of RecordingSheet.tsx because .tsx carries no coverage (jest
 * `collectCoverageFrom` is `src/**\/*.ts` only) while .ts is held to 100% — the
 * codebase's standing convention of pushing every branch decision into a covered
 * pure helper and leaving the component as thin glue.
 */

export interface RecordingSheetVisibilityInput {
  /** True while the mic is live, from useRecording(). */
  recording: boolean;
  /** True while the insight-record modal owns the screen (RecordModal, GOO-317). */
  insightModalOpen: boolean;
}

/**
 * Whether the global sheet should be mounted.
 *
 * Gated on the insight modal for a concrete reason: RecordModal renders its OWN
 * RecordHeroRecording, so showing the sheet at the same time would put two live
 * timers and two stop buttons on screen for one recording. The modal owns that take;
 * the sheet owns every other one.
 */
export function shouldShowRecordingSheet(input: RecordingSheetVisibilityInput): boolean {
  return input.recording && !input.insightModalOpen;
}

/**
 * Height of the collapsed (docked) sheet — the live dot, timer and stop button row.
 *
 * Shared with the journal hero, which reserves exactly this much space while it yields
 * to the sheet, so the feed does not jump as a take starts and stops. Duplicating the
 * number in both files let them drift; one of them changing silently misaligns the other.
 */
export const RECORDING_SHEET_COLLAPSED_HEIGHT = 96;

/** Height of the expanded sheet: timer, prompt echo, live transcript and stop orb.
 *  Deliberately not full-screen — covering the app would defeat being able to keep
 *  browsing while a take runs. */
export const RECORDING_SHEET_EXPANDED_HEIGHT = 420;

/**
 * Snap index a freshly-shown sheet opens at: EXPANDED.
 *
 * This reverses the original choice. The sheet first shipped opening docked, on the
 * reasoning that a recording which yanks the screen open is worse than one that waits
 * to be asked. Seen on device that was wrong in practice: the docked bar shows only a
 * timer, so the live transcript — the thing worth watching while you speak — was hidden
 * behind a gesture nobody had a reason to discover. Opening expanded is a deliberate
 * product decision to surface it, taken after looking at the real thing.
 *
 * Collapsing remains one swipe away, and the sheet still never covers the tab bar, so
 * the "keep browsing while recording" property this component exists for is intact.
 */
export const RECORDING_SHEET_INITIAL_INDEX = 1;

/**
 * Snap index of the collapsed (docked) sheet — index 0 of `snapPoints`.
 *
 * Deliberately a separate constant from RECORDING_SHEET_INITIAL_INDEX even though the two
 * held the same value once. Where the sheet OPENS is a product decision that has already
 * changed once; which index MEANS collapsed is a fact about the snapPoints array and does
 * not change with it. Reading "expanded" off the opening position conflated them, so
 * moving the opening position to 1 silently rewrote the check into `index > 1` — false at
 * both snap points — and re-expanding after a collapse produced an expanded sheet with no
 * content in it.
 */
export const RECORDING_SHEET_COLLAPSED_INDEX = 0;

/**
 * Whether a snap index means the sheet is expanded.
 *
 * The single predicate behind both derivations of the component's `expanded` state — the
 * initial seed and every subsequent onChange — so the two cannot disagree. That state
 * gates the expanded content's mount AND the status row's screen-reader label, which is
 * what makes a disagreement visible rather than cosmetic.
 *
 * Written as a comparison rather than `index === 1` so a future third snap point is
 * expanded by default; the library's -1 (closed) reads as collapsed, which is the safe
 * side even though enablePanDownToClose={false} should prevent it.
 */
export function isRecordingSheetExpanded(index: number): boolean {
  return index > RECORDING_SHEET_COLLAPSED_INDEX;
}

/**
 * Screen-reader label for the status row. Announces the elapsed time rather than just
 * "recording", because that row's whole job is telling you a take is still running — a
 * sighted user reads that off the timer.
 *
 * State-aware because the row stays mounted when the sheet expands (deliberately: the
 * stop control must not move out from under a thumb already reaching for it). A fixed
 * "swipe up for controls" would therefore keep telling an expanded-sheet user to
 * perform a gesture that does nothing.
 */
export function recordingSheetAccessibilityLabel(
  durationLabel: string,
  expanded: boolean,
): string {
  const status = `Recording in progress, ${durationLabel}.`;
  return expanded ? status : `${status} Swipe up for controls.`;
}

/**
 * The honesty line shown in the expanded sheet.
 *
 * Recording is foreground-only by construction: app.json sets
 * enableBackgroundRecording:false (and no Android foreground service), and
 * shouldStopRecordingOnAppState stops the take on 'background' AND 'inactive'. A
 * persistent, app-wide recording surface implies durability the architecture does not
 * have — the more prominent it is, the more surprising the OS-driven stop becomes — so
 * the sheet says so plainly instead of letting the user infer otherwise.
 */
export const RECORDING_SHEET_FOREGROUND_NOTE =
  'Keep GoodParts open — recording stops if you leave the app.';
