import {
  RECORDING_SHEET_COLLAPSED_HEIGHT,
  RECORDING_SHEET_COLLAPSED_INDEX,
  RECORDING_SHEET_EXPANDED_HEIGHT,
  RECORDING_SHEET_FOREGROUND_NOTE,
  RECORDING_SHEET_INITIAL_INDEX,
  isRecordingSheetExpanded,
  recordingSheetAccessibilityLabel,
  shouldShowRecordingSheet,
} from '../recordingSheetState';

describe('shouldShowRecordingSheet', () => {
  it('shows while recording with no insight modal — the case the sheet exists for', () => {
    expect(shouldShowRecordingSheet({ recording: true, insightModalOpen: false })).toBe(true);
  });

  it('stays hidden when idle', () => {
    expect(shouldShowRecordingSheet({ recording: false, insightModalOpen: false })).toBe(false);
    expect(shouldShowRecordingSheet({ recording: false, insightModalOpen: true })).toBe(false);
  });

  // The one that would otherwise ship a visible bug: RecordModal renders its own
  // RecordHeroRecording, so an ungated sheet puts two live timers and two stop buttons
  // on screen for a single take.
  it('yields to the insight modal, which owns its own recording UI', () => {
    expect(shouldShowRecordingSheet({ recording: true, insightModalOpen: true })).toBe(false);
  });
});

describe('RECORDING_SHEET_INITIAL_INDEX', () => {
  // Deliberately expanded: the docked bar shows only a timer, so the live transcript was
  // hidden behind a gesture with nothing prompting it. Pinned because the component
  // seeds its `expanded` state from this value — they must agree, or the sheet opens
  // expanded with no content mounted.
  it('opens expanded so the live transcript is visible without a gesture', () => {
    expect(RECORDING_SHEET_INITIAL_INDEX).toBe(1);
  });

  it('is a valid index into the two snap points', () => {
    expect(RECORDING_SHEET_INITIAL_INDEX).toBeGreaterThanOrEqual(0);
    expect(RECORDING_SHEET_INITIAL_INDEX).toBeLessThanOrEqual(1);
  });
});

describe('isRecordingSheetExpanded', () => {
  it('reads index 0 as collapsed and index 1 as expanded', () => {
    expect(isRecordingSheetExpanded(RECORDING_SHEET_COLLAPSED_INDEX)).toBe(false);
    expect(isRecordingSheetExpanded(1)).toBe(true);
  });

  // The regression this predicate exists to prevent. The check used to be written inline
  // against RECORDING_SHEET_INITIAL_INDEX, which was only ever correct while that constant
  // happened to be 0 — moving the sheet's opening position to 1 turned it into `index > 1`,
  // false at BOTH snap points, so re-expanding after a collapse left the sheet open with no
  // content mounted. Pinned as a round trip because the opening state alone still looked right.
  it('stays correct across a collapse then re-expand, whatever the sheet opens at', () => {
    expect(isRecordingSheetExpanded(RECORDING_SHEET_INITIAL_INDEX)).toBe(true);
    expect(isRecordingSheetExpanded(RECORDING_SHEET_COLLAPSED_INDEX)).toBe(false);
    expect(isRecordingSheetExpanded(RECORDING_SHEET_INITIAL_INDEX)).toBe(true);
  });

  // enablePanDownToClose={false} should stop the sheet ever reaching the library's closed
  // index, but treating it as collapsed is the safe reading if it ever does.
  it('treats the library closed index (-1) as collapsed', () => {
    expect(isRecordingSheetExpanded(-1)).toBe(false);
  });
});

describe('recordingSheetAccessibilityLabel', () => {
  it('announces elapsed time, which is what the status row conveys visually', () => {
    expect(recordingSheetAccessibilityLabel('1:07', false)).toBe(
      'Recording in progress, 1:07. Swipe up for controls.',
    );
  });

  // The status row stays mounted when the sheet expands, so a fixed hint would keep
  // telling an expanded-sheet user to perform a gesture that does nothing.
  it('drops the swipe hint once expanded, where the gesture is a no-op', () => {
    expect(recordingSheetAccessibilityLabel('1:07', true)).toBe('Recording in progress, 1:07.');
    expect(recordingSheetAccessibilityLabel('1:07', true)).not.toMatch(/swipe/i);
  });

  it('passes the label through verbatim so it matches the on-screen timer exactly', () => {
    expect(recordingSheetAccessibilityLabel('12:00', false)).toContain('12:00');
    expect(recordingSheetAccessibilityLabel('12:00', true)).toContain('12:00');
  });
});

describe('RECORDING_SHEET_FOREGROUND_NOTE', () => {
  // Recording is foreground-only (enableBackgroundRecording:false, no Android FGS,
  // shouldStopRecordingOnAppState stops on background AND inactive). A persistent
  // app-wide surface implies durability the architecture lacks, so the copy must say
  // leaving the app stops the take. Pinned because silently dropping this line would
  // turn the sheet into a promise the app cannot keep.
  it('warns that leaving the app stops recording', () => {
    expect(RECORDING_SHEET_FOREGROUND_NOTE).toMatch(/stops if you leave the app/i);
  });
});

describe('sheet heights', () => {
  // The hero reserves RECORDING_SHEET_COLLAPSED_HEIGHT while it yields, so these two
  // must stay one value. They were literals in two files first, which is exactly the
  // drift this constant exists to prevent.
  it('collapsed height is a positive number the hero can reserve', () => {
    expect(RECORDING_SHEET_COLLAPSED_HEIGHT).toBeGreaterThan(0);
  });

  it('expanded is taller than collapsed — otherwise the snap points invert', () => {
    expect(RECORDING_SHEET_EXPANDED_HEIGHT).toBeGreaterThan(RECORDING_SHEET_COLLAPSED_HEIGHT);
  });
});
