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
  opening?: boolean;
  /**
   * True while the reflect-record modal owns the screen (RecordModal, GOO-317).
   *
   * Named for the modal, not for what it is reflecting on. It was `insightModalOpen`
   * while insights were the only subject; a reader who trusted that name would
   * conclude a part reflection does not own the screen, which would ship the exact
   * double-UI bug this flag exists to prevent (GOO-375).
   */
  reflectModalOpen: boolean;
}

/**
 * Whether the global sheet should be mounted.
 *
 * Gated on the reflect modal for a concrete reason: RecordModal renders its OWN
 * RecordHeroRecording, so showing the sheet at the same time would put two live
 * timers and two stop buttons on screen for one recording. The modal owns that take;
 * the sheet owns every other one.
 */
export function shouldShowRecordingSheet(input: RecordingSheetVisibilityInput): boolean {
  return (input.recording || input.opening === true) && !input.reflectModalOpen;
}

/**
 * Height of the collapsed (docked) sheet — the live dot, timer and stop button row.
 *
 * It was shared with the journal hero, which reserved exactly this much space while it
 * yielded to the sheet; the hero was removed with the home tab redo (GOO-723), so
 * RECORDING_SHEET_SNAP_POINTS below is now its only user.
 */
export const RECORDING_SHEET_COLLAPSED_HEIGHT = 96;

/**
 * Height of the expanded sheet: the status bar, the prompt echo, and the foreground note.
 *
 * Reduced from 420 when the expanded view stopped embedding RecordHeroRecording. That
 * component contributed a second timer, a second stop orb and a transcript box that never
 * fills — transcription is whole-file, after stop; the "Transcription model" comment in
 * src/services/recording.ts is the authority — so 420 was sized for content that was
 * duplicated or empty.
 *
 * Still not full-screen: covering the app would defeat being able to keep browsing while a
 * take runs. NOT yet confirmed on a device — spatial calls in this component have been
 * wrong before, so treat this number as provisional.
 */
export const RECORDING_SHEET_EXPANDED_HEIGHT = 260;

/** Label above the prompt echo. Short and quiet — the prompt itself is the content. */
export const RECORDING_SHEET_PROMPT_LABEL = 'ANSWERING';

/**
 * The sheet's snap points, in order. Exactly two, and that count is load-bearing:
 * every index constant and predicate below is an index into THIS array.
 *
 * Lives here rather than inline in the component so the indices and the array they
 * index are checked against each other by a test. They were separated by a file, which
 * is how RECORDING_SHEET_INITIAL_INDEX came to be a number nothing verified was in range.
 *
 * The component must pass `enableDynamicSizing={false}` alongside these. @gorhom/bottom-sheet
 * v5 defaults that prop to TRUE, in which case useAnimatedDetents measures the content,
 * pushes a third content-derived detent into this list and re-sorts it — so index 1 stops
 * meaning "expanded" and starts meaning "whichever detent sorted second this frame".
 */
export const RECORDING_SHEET_SNAP_POINTS: readonly number[] = [
  RECORDING_SHEET_COLLAPSED_HEIGHT,
  RECORDING_SHEET_EXPANDED_HEIGHT,
];

/**
 * Snap index a freshly-shown sheet opens at: EXPANDED.
 *
 * This reverses the original choice, which was to open docked.
 *
 * The reversal was originally argued on a false premise — that the docked bar hid "the
 * live transcript", which does not exist, since transcription runs on the whole WAV after
 * stop. What expanded actually adds is the prompt the take answers and the foreground-only
 * warning; the docked bar already carries the timer and the stop control. That is the real
 * case for opening expanded, and it is weaker than the original one. Revisit it on a
 * device rather than treating it as settled.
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
/**
 * Snap index of the expanded sheet: the last of `snapPoints`. VoiceOver's activate action on the
 * timer snaps here (goodparts-rmr), since a screen-reader swipe moves focus and drags nothing.
 */
export const RECORDING_SHEET_EXPANDED_INDEX = RECORDING_SHEET_SNAP_POINTS.length - 1;

export function isRecordingSheetExpanded(index: number): boolean {
  return index > RECORDING_SHEET_COLLAPSED_INDEX;
}

/**
 * The BottomSheet layout props whose values are load-bearing invariants rather than
 * styling choices.
 *
 * These lived as literals in the JSX, each with a comment explaining why it must not
 * change — which is worth nothing, because a comment cannot fail CI. Removing any one of
 * them left every test passing. Assembled here so the reasons are assertions.
 *
 * `bottomInset` is a parameter rather than an import so this stays pure and testable;
 * the component passes `tabBarOccupiedHeight(insets.bottom)`.
 */
export interface RecordingSheetLayoutProps {
  index: number;
  snapPoints: number[];
  /** Literal `false`: see below — also stops a refactor typing it as plain boolean. */
  enableDynamicSizing: false;
  enablePanDownToClose: false;
  detached: true;
  bottomInset: number;
}

export function recordingSheetLayoutProps(
  tabBarOccupiedHeight: number,
): RecordingSheetLayoutProps {
  return {
    index: RECORDING_SHEET_INITIAL_INDEX,
    snapPoints: [...RECORDING_SHEET_SNAP_POINTS],

    // @gorhom/bottom-sheet v5 defaults this to TRUE, and with it on useAnimatedDetents
    // measures the content, appends a content-derived detent to snapPoints and re-sorts —
    // so the list gains a third entry whose position depends on how tall the content
    // rendered, and `index` stops selecting the detent it names.
    enableDynamicSizing: false,

    // A live take must never be swipe-dismissible: losing the sheet strands the recording
    // with no stop control anywhere on screen, which is the exact bug this component fixes.
    enablePanDownToClose: false,

    // detached + bottomInset is the library's mechanism for floating above something — here
    // the tab bar. detached is what makes bottomInset lift the sheet rather than only scale
    // percentage detents, so the two only work together.
    detached: true,

    // Anything that makes the sheet span the tab bar also makes its touch area cover it, so
    // the tabs stop responding while a take runs — defeating the point of staying browsable.
    bottomInset: tabBarOccupiedHeight,
  };
}

/**
 * Screen-reader label for the status row. Announces the elapsed time rather than just
 * "recording", because that row's whole job is telling you a take is still running — a
 * sighted user reads that off the timer.
 *
 * State-aware because the row stays mounted when the sheet expands (deliberately: the
 * stop control must not move out from under a thumb already reaching for it). A fixed
 * "double-tap for details" would therefore keep telling an expanded-sheet user to
 * ask for details already on screen.
 */
export function recordingSheetAccessibilityLabel(
  durationLabel: string,
  expanded: boolean,
  opening = false,
): string {
  if (opening) return RECORDING_OPENING_MESSAGE;
  const status = `Recording in progress, ${durationLabel}.`;
  return expanded ? status : `${status} Double-tap for details.`;
}

/**
 * The timer's accessibility actions. On the collapsed sheet, `activate` (a VoiceOver double-tap)
 * expands it, which is what the label's "Double-tap for details" promises; expanded, or while the
 * mic is still opening, there is nothing to offer (goodparts-rmr).
 */
export function recordingSheetTimerActions(
  expanded: boolean,
  opening = false,
): { name: 'activate'; label: string }[] | undefined {
  if (expanded || opening) return undefined;
  return [{ name: 'activate', label: 'Show details' }];
}

/**
 * The honesty line shown in the expanded sheet.
 *
 * Recording is foreground-only by construction: app.json sets
 * enableBackgroundRecording:false (and no Android foreground service), and the
 * AppState listener ends the take on 'background' AND 'inactive' — immediately on
 * iOS, and on Android only once the app has been away for the 10 s grace window (or the OS
 * silenced the mic), so a dialog dismissed inside that window does not count (GOO-482, GOO-742).
 * A persistent, app-wide recording surface implies durability the
 * architecture does not have — the more prominent it is, the more surprising the
 * OS-driven stop becomes — so the sheet says so plainly instead of letting the user
 * infer otherwise. The take holds a keep-awake lock, so the screen no longer times
 * out mid-take; the note says that too, so "keep it open" is not read as "keep
 * tapping".
 */
export const RECORDING_SHEET_FOREGROUND_NOTE =
  'Keep GoodParts open. The screen stays on while you record, and recording stops if you leave the app.';

/** Shared by the sheet and reflection modal before any PCM is retained. */
export const RECORDING_OPENING_MESSAGE = 'Opening the mic. Please wait before speaking.';
