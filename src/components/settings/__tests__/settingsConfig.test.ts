import { accountBackupStatus, ANONYMOUS_RETENTION_NOTE, SETTINGS_SECTIONS } from '../settingsConfig';
import { APP_STANCE_NOTE } from '../../../data/appStance';

describe('SETTINGS_SECTIONS', () => {
  it('has the expected section titles in order', () => {
    expect(SETTINGS_SECTIONS.map((s) => s.title)).toEqual([
      'Practice',
      'Appearance',
      'Privacy & data',
      'Subscription',
      'Support',
      undefined,
    ]);
  });

  it('groups rows under each section as expected', () => {
    const counts = SETTINGS_SECTIONS.map((s) => s.rows.length);
    expect(counts).toEqual([5, 2, 6, 2, 3, 2]);
  });

  it('the final untitled section is the auth row', () => {
    const account = SETTINGS_SECTIONS.find((s) => s.title === undefined)!;
    expect(account.rows[0].key).toBe('auth');
    expect(account.rows[0].title).toBe('Sign in');
  });

  it('navigable rows point at /settings/* routes', () => {
    const routed = SETTINGS_SECTIONS.flatMap((s) => s.rows).filter((r) => r.route);
    expect(routed.map((r) => r.key).sort()).toEqual(
      ['applock', 'curiosity-widget', 'display', 'export', 'eyes-closed', 'parts', 'privacy', 'read-aloud', 'reminders', 'theme', 'transcription'],
    );
    for (const r of routed) expect(r.route!.startsWith('/settings/')).toBe(true);
  });

  it('every row has a unique key + title, and a non-empty icon when set', () => {
    const keys = new Set<string>();
    for (const section of SETTINGS_SECTIONS) {
      for (const row of section.rows) {
        if (row.icon !== undefined) expect(row.icon.length).toBeGreaterThan(0);
        expect(row.title.length).toBeGreaterThan(0);
        expect(keys.has(row.key)).toBe(false);
        keys.add(row.key);
      }
    }
  });
});

it.each([
  [false, false, 'anonymous', 'Sign in', 'not linked to a sign-in'],
  [false, false, null, 'Off', 'not linked to a sign-in'],
  [true, false, 'user', 'On', null],
  [true, false, null, 'Off', null],
  [false, true, 'user', 'Check sign-in', 'confirm your sign-in'],
] as const)('describes recovery for signedIn=%s unknown=%s uid=%s', (signedIn, identityUnknown, uid, value, notice) => {
  const status = accountBackupStatus({ signedIn, identityUnknown }, uid);
  expect(status.value).toBe(value);
  if (notice === null) expect(status.notice).toBeNull();
  else expect(status.notice).toContain(notice);
});

it.each([
  [false, 'anonymous'],
  [true, 'user'],
  [false, null],
] as const)('says nothing about recovery until getAccount answers (signedIn=%s uid=%s)', (signedIn, uid) => {
  // The screen holds SIGNED_OUT while uid is already known; judging that pair would flash
  // "not linked to a sign-in" at a signed-in user (GOO-544).
  const status = accountBackupStatus({ signedIn }, uid, false);
  expect(status.value).toBe('—');
  expect(status.notice).toBeNull();
});

describe('the app\'s standing statement (GOO-711)', () => {
  it('closes the Support section with the stance note', () => {
    expect(SETTINGS_SECTIONS.find((s) => s.title === 'Support')?.footer).toBe(APP_STANCE_NOTE);
  });
});

// GOO-934: anonymous accounts unused for 12 months are deleted (GOO-898). The rule is stated
// where an anonymous user sees their account status, and on Privacy & data for everyone.
describe('anonymous account retention notice', () => {
  it('states the 12-month rule, that it deletes the journal like account deletion, and how to keep it', () => {
    expect(ANONYMOUS_RETENTION_NOTE).toContain('12 months');
    expect(ANONYMOUS_RETENTION_NOTE).toContain('journal');
    expect(ANONYMOUS_RETENTION_NOTE).toContain('same way as deleting your account');
    expect(ANONYMOUS_RETENTION_NOTE).toContain('service providers');
    expect(ANONYMOUS_RETENTION_NOTE).toMatch(/Opening GoodParts, or signing in, keeps it/);
  });

  it('is added to the not-linked notice an anonymous user sees', () => {
    const status = accountBackupStatus({ signedIn: false }, 'anonymous');
    expect(status.notice).toContain('not linked to a sign-in');
    expect(status.notice).toContain('12 months');
  });

  it('is not shown to a signed-in user, or before the account is known', () => {
    expect(accountBackupStatus({ signedIn: true }, 'user').notice).toBeNull();
    expect(accountBackupStatus({ signedIn: false }, 'anonymous', false).notice).toBeNull();
  });
});
