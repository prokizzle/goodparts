import {
  RECORDING_SHEET_COLLAPSED_HEIGHT,
  RECORDING_SHEET_COLLAPSED_INDEX,
  RECORDING_SHEET_EXPANDED_INDEX,
  RECORDING_SHEET_EXPANDED_HEIGHT,
  RECORDING_SHEET_FOREGROUND_NOTE,
  RECORDING_SHEET_PROMPT_LABEL,
  RECORDING_SHEET_INITIAL_INDEX,
  RECORDING_SHEET_SNAP_POINTS,
  isRecordingSheetExpanded,
  recordingSheetAccessibilityLabel,
  recordingSheetLayoutProps,
  recordingSheetTimerActions,
  shouldShowRecordingSheet,
} from '../recordingSheetState';

describe('shouldShowRecordingSheet', () => {
  it('shows while recording with no reflect modal — the case the sheet exists for', () => {
    expect(shouldShowRecordingSheet({ recording: true, reflectModalOpen: false })).toBe(true);
  });

  it('stays hidden when idle', () => {
    expect(shouldShowRecordingSheet({ recording: false, reflectModalOpen: false })).toBe(false);
    expect(shouldShowRecordingSheet({ recording: false, reflectModalOpen: true })).toBe(false);
  });

  // The one that would otherwise ship a visible bug: RecordModal renders its own
  // RecordHeroRecording, so an ungated sheet puts two live timers and two stop buttons
  // on screen for a single take. The gate is on the modal, not on what it reflects on —
  // a part reflection owns the screen exactly as an insight one does (GOO-375).
  it('yields to the reflect modal, which owns its own recording UI', () => {
    expect(shouldShowRecordingSheet({ recording: true, reflectModalOpen: true })).toBe(false);
  });
});

describe('RECORDING_SHEET_INITIAL_INDEX', () => {
  // Opens expanded so the prompt this take answers is visible without a gesture nobody
  // had reason to discover. NOTE: the original justification for this reversal cited a
  // "live transcript", which does not exist — transcription runs on the whole WAV after
  // stop. Pinned because the component seeds its `expanded` state from this value; they
  // must agree, or the sheet opens expanded with no content mounted.
  it('opens expanded so the prompt echo is visible without a gesture', () => {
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

describe('recordingSheetLayoutProps', () => {
  const TAB_BAR = 88; // iOS value; the helper just passes it through
  const props = recordingSheetLayoutProps(TAB_BAR);

  // The one that regressed. @gorhom/bottom-sheet v5 defaults enableDynamicSizing to TRUE,
  // and with it on useAnimatedDetents appends a content-derived detent to snapPoints and
  // re-sorts, so `index` stops selecting the detent it names. Previously a JSX literal with
  // a comment above it, which meant deleting it kept every test green.
  it('disables dynamic sizing so the declared snap points stay authoritative', () => {
    expect(props.enableDynamicSizing).toBe(false);
  });

  // Losing the sheet strands a live recording with no stop control anywhere on screen —
  // the exact bug this component exists to fix.
  it('refuses swipe-to-close while a take is live', () => {
    expect(props.enablePanDownToClose).toBe(false);
  });

  // detached is what makes bottomInset lift the sheet rather than only scale percentage
  // detents, so neither is meaningful alone. Both must be present together.
  it('floats clear of the tab bar via detached + bottomInset together', () => {
    expect(props.detached).toBe(true);
    expect(props.bottomInset).toBe(TAB_BAR);
  });

  it('opens at the declared initial index, on the declared snap points', () => {
    expect(props.index).toBe(RECORDING_SHEET_INITIAL_INDEX);
    expect(props.snapPoints).toEqual([...RECORDING_SHEET_SNAP_POINTS]);
  });

  // The component spreads these onto BottomSheet, so a shared array reference would let the
  // library's own normalisation mutate the module constant for every later render.
  it('hands out a fresh snapPoints array, not the shared constant', () => {
    expect(props.snapPoints).not.toBe(RECORDING_SHEET_SNAP_POINTS);
    expect(recordingSheetLayoutProps(TAB_BAR).snapPoints).not.toBe(props.snapPoints);
  });
});

describe('recordingSheetAccessibilityLabel', () => {
  it('announces elapsed time, which is what the status row conveys visually', () => {
    expect(recordingSheetAccessibilityLabel('1:07', false)).toBe(
      'Recording in progress, 1:07. Double-tap for details.',
    );
  });

  // The status row stays mounted when the sheet expands, so a fixed hint would keep
  // telling an expanded-sheet user to perform a gesture that does nothing.
  it('drops the details hint once expanded, where there is nothing more to show', () => {
    expect(recordingSheetAccessibilityLabel('1:07', true)).toBe('Recording in progress, 1:07.');
    expect(recordingSheetAccessibilityLabel('1:07', true)).not.toMatch(/double-tap/i);
  });

  // goodparts-rmr (A11Y-11): a VoiceOver swipe up moves focus, it does not drag the sheet.
  it('never asks for a swipe, which VoiceOver cannot perform on the sheet', () => {
    expect(recordingSheetAccessibilityLabel('1:07', false)).not.toMatch(/swipe/i);
  });

  it('passes the label through verbatim so it matches the on-screen timer exactly', () => {
    expect(recordingSheetAccessibilityLabel('12:00', false)).toContain('12:00');
    expect(recordingSheetAccessibilityLabel('12:00', true)).toContain('12:00');
  });
});

// goodparts-rmr (A11Y-11): the hint the label gives is backed by a real action on the timer.
describe('recordingSheetTimerActions', () => {
  it('offers activate on the collapsed sheet, which expands it', () => {
    expect(recordingSheetTimerActions(false)).toEqual([{ name: 'activate', label: 'Show details' }]);
    expect(isRecordingSheetExpanded(RECORDING_SHEET_EXPANDED_INDEX)).toBe(true);
    expect(RECORDING_SHEET_EXPANDED_INDEX).toBe(RECORDING_SHEET_SNAP_POINTS.length - 1);
  });

  it('offers nothing once expanded, or while the mic is still opening', () => {
    expect(recordingSheetTimerActions(true)).toBeUndefined();
    expect(recordingSheetTimerActions(false, true)).toBeUndefined();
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

  // The take now holds a keep-awake lock (GOO-482) — before it, a 30 s screen timeout on
  // Android ended every take longer than half a minute. Say so, so "keep it open" reads as
  // a request about the app rather than a request to keep tapping the screen.
  it('tells the user the screen stays on while recording', () => {
    expect(RECORDING_SHEET_FOREGROUND_NOTE).toMatch(/screen stays on/i);
  });
});

describe('RECORDING_SHEET_SNAP_POINTS', () => {
  // The index constants are indices into this array, but lived in a different file from
  // it, so nothing checked they were in range. Asserting the relationship rather than the
  // values means adding or removing a snap point fails here instead of silently
  // re-pointing INITIAL_INDEX at a different detent.
  it('contains every index constant', () => {
    expect(RECORDING_SHEET_SNAP_POINTS[RECORDING_SHEET_COLLAPSED_INDEX]).toBe(
      RECORDING_SHEET_COLLAPSED_HEIGHT,
    );
    expect(RECORDING_SHEET_SNAP_POINTS[RECORDING_SHEET_INITIAL_INDEX]).toBe(
      RECORDING_SHEET_EXPANDED_HEIGHT,
    );
  });

  // @gorhom/bottom-sheet v5 defaults enableDynamicSizing to TRUE, which appends a
  // content-derived detent and re-sorts — making index 1 mean whatever sorted second that
  // frame. The component passes enableDynamicSizing={false} so this list stays authoritative;
  // this pins the count that assumption rests on.
  it('has exactly two detents, which the index semantics depend on', () => {
    expect(RECORDING_SHEET_SNAP_POINTS).toHaveLength(2);
  });

  it('is ordered smallest first, as the library requires', () => {
    const ascending = [...RECORDING_SHEET_SNAP_POINTS].sort((a, b) => a - b);
    expect([...RECORDING_SHEET_SNAP_POINTS]).toEqual(ascending);
  });
});

describe('RECORDING_SHEET_PROMPT_LABEL', () => {
  // The expanded sheet's only content besides the foreground note. Pinned because the
  // prompt echo is the reason expanded exists at all now — the bar already carries the
  // timer and the stop control, so an empty expanded view has no purpose.
  it('labels the prompt echo without competing with the prompt itself', () => {
    expect(RECORDING_SHEET_PROMPT_LABEL).toBe('ANSWERING');
  });
});

describe('sheet heights', () => {
  // RECORDING_SHEET_COLLAPSED_HEIGHT is the collapsed snap point. It was once shared with
  // the journal hero, which reserved that much space while it yielded; the hero is gone
  // (GOO-723), and the snap points are now its only user.
  it('collapsed height is a positive number the sheet can snap to', () => {
    expect(RECORDING_SHEET_COLLAPSED_HEIGHT).toBeGreaterThan(0);
  });

  it('expanded is taller than collapsed — otherwise the snap points invert', () => {
    expect(RECORDING_SHEET_EXPANDED_HEIGHT).toBeGreaterThan(RECORDING_SHEET_COLLAPSED_HEIGHT);
  });

  // Expanded shrank from 420 to 260 when it stopped embedding RecordHeroRecording (a
  // duplicate timer, a duplicate stop control, and a transcript box that never fills).
  // Bounded rather than pinned to an exact number: the value is provisional until it has
  // been seen on a device, but it should not silently drift back to sizing for content
  // that is no longer there.
  it('stays sized for the bar, a prompt echo, and one note', () => {
    expect(RECORDING_SHEET_EXPANDED_HEIGHT).toBeLessThan(320);
  });
});

it('shows the opening sheet but yields to a reflection modal', () => {
  expect(shouldShowRecordingSheet({ recording: false, opening: true, reflectModalOpen: false })).toBe(true);
  expect(shouldShowRecordingSheet({ recording: false, opening: true, reflectModalOpen: true })).toBe(false);
  expect(recordingSheetAccessibilityLabel('0:00', true, true)).toBe('Opening the mic. Please wait before speaking.');
});
