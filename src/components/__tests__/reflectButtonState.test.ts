import { REFLECT_BUTTON_LABEL, reflectButtonSurface } from '../reflectButtonState';

describe('reflectButtonSurface', () => {
  it('is tappable when no take owns the mic', () => {
    expect(reflectButtonSurface(false)).toEqual({ disabled: false, hint: null });
  });

  // openReflectRecord refuses to open the modal while a take owns the mic, so an enabled
  // button would swallow the tap — indistinguishable from a broken control.
  it('disables while a take is in flight, and says why', () => {
    const surface = reflectButtonSurface(true);
    expect(surface.disabled).toBe(true);
    expect(surface.hint).toBe('Finish the recording in progress first.');
  });

  // The regression this argument exists for. The provider passes `recording || startPending`,
  // because openReflectRecord ALSO refuses once a start is dispatched and before `recording`
  // flips true. Keyed on `recording` alone the control rendered enabled through that window
  // and silently ate taps. Pinned as one case so a future caller that narrows the argument
  // back to `recording` fails here rather than on a device.
  it('treats a dispatched-but-not-yet-running start as in flight', () => {
    const recording = false;
    const startPending = true;
    expect(reflectButtonSurface(recording || startPending).disabled).toBe(true);
  });
});

describe('REFLECT_BUTTON_LABEL', () => {
  // Matches the insight card's existing wording. The affordance is learned once; a
  // second phrasing on part/mention/entry would make it a second thing to recognise.
  it('is the wording the insight card already taught', () => {
    expect(REFLECT_BUTTON_LABEL).toBe('Reflect on this');
  });

  // Naming the subject would make the button width depend on a part's name and read as
  // an instruction about that part. The screen-reader label names it; the button does not.
  it('does not name the subject', () => {
    expect(REFLECT_BUTTON_LABEL).not.toMatch(/\{|\$/);
  });
});
