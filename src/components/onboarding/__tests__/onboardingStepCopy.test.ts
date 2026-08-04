import { PERMISSION_ITEMS } from '../onboardingStepCopy';
import { describeDefaultReminderSchedule } from '../../../services/reminderPreferences';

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
