import type { BiometricAppLockResult } from '../../services/biometricAppLock';

/**
 * What one onboarding permission row knows after the user acted on it.
 *
 * - `idle`: not yet asked, or the user backed out of a prompt (cancelled biometrics).
 * - `granted`: the capability is on.
 * - `unavailable`: App lock only — no biometric hardware or nothing enrolled.
 * - `denied`: the OS refused. iOS will not re-prompt, so the row points at Settings.
 * - `failed`: the request threw, or the grant did not stick (e.g. reminders could
 *   not be scheduled). Retrying may work, so the row offers Retry.
 */
export type PermissionState = 'idle' | 'granted' | 'unavailable' | 'denied' | 'failed';

export const PERMISSION_DENIED_MESSAGE = 'Not enabled – open Settings to turn it on.';
export const PERMISSION_FAILED_MESSAGE = "Couldn't turn this on.";
export const OPEN_SETTINGS_LABEL = 'Open Settings';
export const RETRY_LABEL = 'Retry';

export type PermissionFeedbackAction = 'openSettings' | 'retry';

export interface PermissionFeedback {
  message: string;
  actionLabel: string;
  action: PermissionFeedbackAction;
}

/** The inline line a row shows after a denial or failure; null when there is nothing to say. */
export function permissionFeedback(state: PermissionState | undefined): PermissionFeedback | null {
  if (state === 'denied') {
    return { message: PERMISSION_DENIED_MESSAGE, actionLabel: OPEN_SETTINGS_LABEL, action: 'openSettings' };
  }
  if (state === 'failed') {
    return { message: PERMISSION_FAILED_MESSAGE, actionLabel: RETRY_LABEL, action: 'retry' };
  }
  return null;
}

/** A plain OS grant result: granted, or denied. */
export function grantState(granted: boolean): PermissionState {
  return granted ? 'granted' : 'denied';
}

/**
 * expo-notifications reports `granted` on iOS, but some platforms only fill `status`.
 * Only a real grant counts — never an undetermined result.
 */
export function isNotificationGranted(result: { granted?: boolean; status?: string }): boolean {
  return result.granted ?? result.status === 'granted';
}

/** Maps the App lock result. A declined biometric prompt is the user backing out, not a failure. */
export function appLockState(result: BiometricAppLockResult): PermissionState {
  if (result.ok) return 'granted';
  if (result.reason === 'unavailable') return 'unavailable';
  if (result.reason === 'declined') return 'idle';
  return 'failed';
}
