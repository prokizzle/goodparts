import {
  FRESH_START_ACTION_LABEL,
  FRESH_START_CONFIRM_BODY,
  FRESH_START_CONFIRM_BUTTON,
  FRESH_START_CONFIRM_TITLE,
  SESSION_UNREADABLE_COUNT_KEY,
  SESSION_UNREADABLE_ERROR_TEXT,
  SessionUnreadableError,
  UNREADABLE_LAUNCHES_BEFORE_FRESH_START,
  nextUnreadableCount,
  offerFreshStart,
  parseUnreadableCount,
  shouldCountUnreadableLaunch,
} from '../sessionUnreadableEscape';

describe('sessionUnreadableEscape constants', () => {
  it('offers the fresh start from the third unreadable launch', () => {
    expect(UNREADABLE_LAUNCHES_BEFORE_FRESH_START).toBe(3);
  });

  it('keeps the count under a non-secret AsyncStorage key', () => {
    expect(SESSION_UNREADABLE_COUNT_KEY).toBe('goodparts.sessionUnreadableLaunches');
  });

  it('carries the approved copy', () => {
    expect(SESSION_UNREADABLE_ERROR_TEXT).toBe("Couldn't open your journal on this device. Tap to try again.");
    expect(FRESH_START_ACTION_LABEL).toBe('Start fresh on this device');
    expect(FRESH_START_CONFIRM_TITLE).toBe('Start a new journal here?');
    expect(FRESH_START_CONFIRM_BODY).toBe(
      "This device can't unlock your previous journal. If you'd signed in before, sign in again afterwards to get it back. If you never signed in, the earlier entries can't be recovered.",
    );
    expect(FRESH_START_CONFIRM_BUTTON).toBe('Start fresh');
  });
});

describe('parseUnreadableCount', () => {
  it('reads a missing value as 0', () => {
    expect(parseUnreadableCount(null)).toBe(0);
  });

  it('reads a stored whole number', () => {
    expect(parseUnreadableCount('0')).toBe(0);
    expect(parseUnreadableCount('2')).toBe(2);
    expect(parseUnreadableCount('17')).toBe(17);
  });

  it.each(['', 'abc', '-1', '1.5', 'NaN', 'Infinity', ' ', '2x', '1e3'])(
    'reads the invalid value %p as 0',
    (raw) => {
      expect(parseUnreadableCount(raw)).toBe(0);
    },
  );
});

describe('nextUnreadableCount', () => {
  it('adds one for the first unreadable bootstrap of a launch', () => {
    expect(nextUnreadableCount(0, false)).toBe(1);
    expect(nextUnreadableCount(2, false)).toBe(3);
  });

  it('does not move on a retry within the same launch', () => {
    expect(nextUnreadableCount(1, true)).toBe(1);
    expect(nextUnreadableCount(0, true)).toBe(0);
  });

  it('treats a negative or non-finite previous count as 0', () => {
    expect(nextUnreadableCount(-4, false)).toBe(1);
    expect(nextUnreadableCount(Number.NaN, false)).toBe(1);
    expect(nextUnreadableCount(-4, true)).toBe(0);
  });
});

describe('offerFreshStart', () => {
  it('is withheld below the threshold', () => {
    expect(offerFreshStart(0)).toBe(false);
    expect(offerFreshStart(2)).toBe(false);
  });

  it('is offered at and above the threshold', () => {
    expect(offerFreshStart(3)).toBe(true);
    expect(offerFreshStart(9)).toBe(true);
  });
});

describe('SessionUnreadableError', () => {
  it('is an Error named for its case, carrying whether to offer the fresh start', () => {
    const error = new SessionUnreadableError(true);
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(SessionUnreadableError);
    expect(error.name).toBe('SessionUnreadableError');
    expect(error.offerFreshStart).toBe(true);
    expect(new SessionUnreadableError(false).offerFreshStart).toBe(false);
  });

  it('keeps the user-safe message the bootstrap has always shown', () => {
    expect(new SessionUnreadableError(false).message).toBe(
      'Your session could not be read from secure storage. Please try again.',
    );
  });
});

describe('shouldCountUnreadableLaunch', () => {
  it('skips a locked iOS keychain, which is transient by definition', () => {
    expect(shouldCountUnreadableLaunch('interaction-denied')).toBe(false);
  });

  it('counts a Keystore error, an outage, and a refusal with no read failure behind it', () => {
    expect(shouldCountUnreadableLaunch('keystore-error')).toBe(true);
    expect(shouldCountUnreadableLaunch('unavailable')).toBe(true);
    expect(shouldCountUnreadableLaunch(null)).toBe(true);
  });
});
