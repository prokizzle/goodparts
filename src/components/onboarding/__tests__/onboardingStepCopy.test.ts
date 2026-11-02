import { HOW_IT_WORKS_STEPS, PERMISSION_ITEMS, STEP_COPY, stepCopyFor } from '../onboardingStepCopy';
import { ON_DEVICE_TRANSCRIPTION_SELECTABLE } from '../../../services/transcription/transcriberConfig';
import { describeDefaultReminderSchedule } from '../../../services/reminderPreferences';
import { RECORDING_MAX_DURATION_SEC } from '../../../services/recordingTakeLifecycle';

// reminderPreferences reads AsyncStorage at module scope. onboardingStepCopy
// deliberately does NOT import it — that coupling would drag storage into every
// consumer of the copy — so this test is where the two are held together.
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

describe('Notifications permission copy', () => {
  const notifications = PERMISSION_ITEMS.find((p) => p.title === 'Notifications');

  /**
   * Granting this permission now schedules real notifications, so the row is the
   * one place a user is told a time before they have opened Settings. If
   * DEFAULT_REMINDERS moves and this copy does not, the app promises a check-in
   * at a time it will never send one — which is the same class of defect as a
   * permission row confirming something that never happened.
   */
  it('states the schedule that a grant actually produces', () => {
    expect(notifications?.desc).toContain(describeDefaultReminderSchedule());
  });

  it('tells the user where to change it, so the time is not a surprise they cannot undo', () => {
    expect(notifications?.desc).toMatch(/Settings/);
  });
});

// GOO-1069: the welcome told every new user about a 148 MB on-device download that v1 never
// offers (cloud only, GOO-574). While the engine cannot be chosen, the first screen names none.
describe('Welcome copy', () => {
  const welcome = STEP_COPY[0];

  it('reads as approved', () => {
    expect(welcome.subCopy).toBe('A quiet place to listen to them. Speak freely, on your terms.');
  });

  it('names no download while on-device transcription is not selectable', () => {
    expect(ON_DEVICE_TRANSCRIPTION_SELECTABLE).toBe(false);
    expect(welcome.subCopy).not.toMatch(/download|on-device|\bMB\b|Wi-Fi/i);
  });
});

// The first card is only selected until another is tapped (GOO-1109), so the line under the
// questions names the one the user picked, not "today's" (Nick approved 2026-10-15).
describe('First recording copy', () => {
  it('reads as approved', () => {
    expect(stepCopyFor('first_recording').subCopy).toBe(
      "We'll start with the question you picked. Talk in your own words; there is no right length or answer.",
    );
  });
});

// A take stops at RECORDING_MAX_DURATION_SEC (30 minutes), so the Record beat cannot promise an
// hour (goodparts-y97; Nick approved the wording 2026-11-02).
describe('How it works copy', () => {
  const record = HOW_IT_WORKS_STEPS.find((step) => step.title === 'Record');

  it('promises no longer a take than the recording cap allows', () => {
    expect(RECORDING_MAX_DURATION_SEC).toBe(30 * 60);
    expect(record?.desc).toBe('Talk freely, for a minute or half an hour.');
    expect(record?.desc).not.toMatch(/or an hour/i);
  });
});
