import { SETTINGS_SECTIONS } from '../settingsConfig';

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
    expect(counts).toEqual([2, 2, 5, 2, 2, 2]);
  });

  it('the final untitled section is the auth row', () => {
    const account = SETTINGS_SECTIONS.find((s) => s.title === undefined)!;
    expect(account.rows[0].key).toBe('auth');
    expect(account.rows[0].title).toBe('Sign in');
  });

  it('navigable rows point at /settings/* routes', () => {
    const routed = SETTINGS_SECTIONS.flatMap((s) => s.rows).filter((r) => r.route);
    expect(routed.map((r) => r.key).sort()).toEqual(
      ['applock', 'display', 'export', 'parts', 'privacy', 'reminders', 'theme', 'transcription'],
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
