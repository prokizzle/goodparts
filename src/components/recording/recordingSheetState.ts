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

/** Snap index for a freshly-shown sheet: docked, never opened expanded. Expanding is
 *  the user's choice — a recording that yanks the screen open is worse than one that
 *  waits to be asked. */
export const RECORDING_SHEET_INITIAL_INDEX = 0;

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
