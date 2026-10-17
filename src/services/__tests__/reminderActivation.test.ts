import {
  applyReminders,
  enableRemindersFromPermissionGrant,
} from '../reminderActivation';
import {
  getReminders,
  setReminders,
  DEFAULT_REMINDERS,
  WEEKDAYS_MASK,
  EVERY_DAY_MASK,
} from '../reminderPreferences';
import { scheduleReminders } from '../notifications';
import { captureException } from '@sentry/react-native';

// reminderPreferences pulls in AsyncStorage at module scope, and requireActual
// below loads it for real. Stubbed so the constants stay real — hardcoding
// DEFAULT_REMINDERS in this file would let the test drift from the source.
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

jest.mock('../reminderPreferences', () => {
  const actual = jest.requireActual('../reminderPreferences');
  return { ...actual, getReminders: jest.fn(), setReminders: jest.fn() };
});

jest.mock('../notifications', () => ({ scheduleReminders: jest.fn() }));

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const get = getReminders as jest.Mock;
const set = setReminders as jest.Mock;
const schedule = scheduleReminders as jest.Mock;
const captured = captureException as jest.Mock;

beforeEach(() => {
  get.mockReset();
  set.mockReset().mockResolvedValue(undefined);
  schedule.mockReset().mockResolvedValue(true);
  captured.mockReset();
});

describe('applyReminders', () => {
  it('persists before scheduling, so a crash between the two cannot leave a schedule with no record of it', async () => {
    const order: string[] = [];
    set.mockImplementation(async () => {
      order.push('persist');
    });
    schedule.mockImplementation(async () => {
      order.push('schedule');
    });

    await applyReminders({ ...DEFAULT_REMINDERS, enabled: true });

    expect(order).toEqual(['persist', 'schedule']);
  });

  it('passes the same prefs object to both halves', async () => {
    const prefs = { enabled: true, hour: 21, minute: 15, weekdays: EVERY_DAY_MASK, showQuestion: false };

    await applyReminders(prefs);

    expect(set).toHaveBeenCalledWith(prefs);
    expect(schedule).toHaveBeenCalledWith(prefs);
  });

  /**
   * scheduleReminders reports rather than throws — it captures its own
   * exceptions to Sentry — so the only way a caller learns the schedule was not
   * armed is this boolean. Dropping it would let the UI claim success.
   */
  it('reports whether the schedule was actually armed', async () => {
    schedule.mockResolvedValue(true);
    await expect(applyReminders({ ...DEFAULT_REMINDERS, enabled: true })).resolves.toBe(true);

    schedule.mockResolvedValue(false);
    await expect(applyReminders({ ...DEFAULT_REMINDERS, enabled: true })).resolves.toBe(false);
  });
});

describe('enableRemindersFromPermissionGrant', () => {
  it('enables the stored defaults when the user has never configured reminders', async () => {
    get.mockResolvedValue({ ...DEFAULT_REMINDERS });

    const applied = await enableRemindersFromPermissionGrant();

    expect(applied).toEqual({ ...DEFAULT_REMINDERS, enabled: true });
    expect(set).toHaveBeenCalledWith({ ...DEFAULT_REMINDERS, enabled: true });
    expect(schedule).toHaveBeenCalledWith({ ...DEFAULT_REMINDERS, enabled: true });
  });

  /**
   * Onboarding can be reached again after a user has customised their schedule.
   * Overwriting a deliberately chosen 9pm reminder with the 7:30am default would
   * be its own small betrayal, so only `enabled` is forced.
   */
  it('preserves a time the user already chose rather than resetting to the default', async () => {
    get.mockResolvedValue({ enabled: false, hour: 21, minute: 15, weekdays: EVERY_DAY_MASK, showQuestion: false });

    const applied = await enableRemindersFromPermissionGrant();

    expect(applied).toEqual({ enabled: true, hour: 21, minute: 15, weekdays: EVERY_DAY_MASK, showQuestion: false });
  });

  /**
   * The defect this whole change exists to prevent, in miniature: enabling a
   * reminder whose weekday mask is empty schedules zero notifications, so the
   * permission row would again confirm something that does nothing.
   */
  it('falls back to weekdays when the stored mask selects no days at all', async () => {
    get.mockResolvedValue({ enabled: false, hour: 8, minute: 0, weekdays: 0, showQuestion: false });

    const applied = await enableRemindersFromPermissionGrant();

    expect(applied?.weekdays).toBe(WEEKDAYS_MASK);
    expect(schedule).toHaveBeenCalledWith({ enabled: true, hour: 8, minute: 0, weekdays: WEEKDAYS_MASK, showQuestion: false });
  });

  /**
   * Called from an unawaited onPress handler, so a rejection would surface as an
   * unhandled promise rejection rather than a row that fails to turn green.
   */
  it('returns null and reports, rather than throwing, when reading the stored prefs fails', async () => {
    const cause = new Error('AsyncStorage unavailable');
    get.mockRejectedValue(cause);

    await expect(enableRemindersFromPermissionGrant()).resolves.toBeNull();
    expect(captureException).toHaveBeenCalledWith(cause, expect.anything());
    expect(schedule).not.toHaveBeenCalled();
  });

  it('returns null when the preference write fails, so nothing claims reminders are armed', async () => {
    get.mockResolvedValue({ ...DEFAULT_REMINDERS });
    set.mockRejectedValue(new Error('disk full'));

    await expect(enableRemindersFromPermissionGrant()).resolves.toBeNull();
    expect(schedule).not.toHaveBeenCalled();
  });

  /**
   * The defect this PR exists to remove, in its last hiding place: scheduling
   * can fail without throwing, so returning the prefs regardless would let the
   * onboarding row paint a green check over notifications that will not arrive.
   */
  it('returns null when the preference stored but the schedule failed to arm', async () => {
    get.mockResolvedValue({ ...DEFAULT_REMINDERS });
    schedule.mockResolvedValue(false);

    await expect(enableRemindersFromPermissionGrant()).resolves.toBeNull();
    // The preference is still written: boot-time restoreScheduledReminders will
    // retry the schedule, so persisting the user's intent is correct. Only the
    // claim of success is withheld.
    expect(set).toHaveBeenCalledWith({ ...DEFAULT_REMINDERS, enabled: true });
  });

  it('is a no-op-shaped re-apply when reminders are already on', async () => {
    get.mockResolvedValue({ enabled: true, hour: 7, minute: 30, weekdays: WEEKDAYS_MASK, showQuestion: false });

    const applied = await enableRemindersFromPermissionGrant();

    expect(applied).toEqual({ enabled: true, hour: 7, minute: 30, weekdays: WEEKDAYS_MASK, showQuestion: false });
    expect(schedule).toHaveBeenCalledTimes(1);
  });
});
