/**
 * Pure state for the reflect control (GOO-388).
 *
 * Split out of ReflectButton.tsx for the reason the rest of this codebase splits:
 * jest `collectCoverageFrom` is `src/**\/*.ts` only, so a branch left in the .tsx is
 * a branch nothing can fail on. The component stays glue; the decision lives here.
 */

/**
 * The control's copy, shared by every subject kind.
 *
 * Deliberately the same wording the insight card already uses. The alternative —
 * naming the subject, "Reflect on The Caretaker" — reads as an instruction about a
 * specific part rather than an offer, and it makes the button width depend on how long
 * a part's name is. The screen already says which subject you are on; the button only
 * has to say what it does. The screen-reader label DOES name the subject, because a
 * VoiceOver user arriving on the control has no such surrounding context.
 */
export const REFLECT_BUTTON_LABEL = 'Reflect on this';

export interface ReflectButtonSurface {
  disabled: boolean;
  /** Screen-reader hint explaining a disabled control; null when it is tappable. */
  hint: string | null;
}

/**
 * Whether the control can be tapped, and what to tell a screen reader if not.
 *
 * `RecordingProvider.openReflectRecord` refuses to open the modal while a take owns the
 * mic — one mic, one take. Without mirroring that here the button would swallow the tap
 * and do nothing visible, which reads as a broken control rather than a busy one.
 *
 * The parameter is `takeInFlight`, NOT `recording`, and the difference is the whole
 * point: the guard also refuses while a start has been DISPATCHED but `recording` has
 * not yet flipped true. Keyed on `recording` alone this returned `enabled` during that
 * window and produced exactly the dead control it exists to prevent. The provider
 * exposes the guard's own condition under this name so the two cannot drift.
 */
export function reflectButtonSurface(takeInFlight: boolean): ReflectButtonSurface {
  if (takeInFlight) {
    return { disabled: true, hint: 'Finish the recording in progress first.' };
  }
  return { disabled: false, hint: null };
}
