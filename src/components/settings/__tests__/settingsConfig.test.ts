import { SETTINGS_SECTIONS, SettingsSection, SettingsRowConfig } from '../settingsConfig';

describe('SETTINGS_SECTIONS', () => {
  it('has 5 sections', () => {
    expect(SETTINGS_SECTIONS).toHaveLength(5);
  });

  it('section titles match expected values', () => {
    const titles = SETTINGS_SECTIONS.map((s) => s.title);
    expect(titles).toEqual(['Practice', 'Appearance', 'Privacy & data', 'Subscription', undefined]);
  });

  it('Practice section has 3 rows', () => {
    const section = SETTINGS_SECTIONS.find((s) => s.title === 'Practice')!;
    expect(section.rows).toHaveLength(3);
  });

  it('Appearance section has 2 rows', () => {
    const section = SETTINGS_SECTIONS.find((s) => s.title === 'Appearance')!;
    expect(section.rows).toHaveLength(2);
  });

  it('Privacy & data section has 4 rows', () => {
    const section = SETTINGS_SECTIONS.find((s) => s.title === 'Privacy & data')!;
    expect(section.rows).toHaveLength(4);
  });

  it('Subscription section has 3 rows', () => {
    const section = SETTINGS_SECTIONS.find((s) => s.title === 'Subscription')!;
    expect(section.rows).toHaveLength(3);
  });

  it('untitled section has 1 row (Sign out)', () => {
    const section = SETTINGS_SECTIONS.find((s) => s.title === undefined)!;
    expect(section.rows).toHaveLength(1);
    expect(section.rows[0].title).toBe('Sign out');
  });

  it('Sign out row is destructive and has no action', () => {
    const section = SETTINGS_SECTIONS.find((s) => s.title === undefined)!;
    const row = section.rows[0];
    expect(row.destructive).toBe(true);
    expect(row.hasAction).toBe(false);
  });

  it('all other rows have hasAction true', () => {
    const otherRows = SETTINGS_SECTIONS
      .filter((s) => s.title !== undefined)
      .flatMap((s) => s.rows);
    for (const row of otherRows) {
      expect(row.hasAction).toBe(true);
    }
  });

  it('GoodParts Plus row has badge Active', () => {
    const sub = SETTINGS_SECTIONS.find((s) => s.title === 'Subscription')!;
    const plus = sub.rows.find((r) => r.title === 'GoodParts Plus')!;
    expect(plus.badge).toBe('Active');
  });

  it('every row has an icon and title', () => {
    for (const section of SETTINGS_SECTIONS) {
      for (const row of section.rows) {
        expect(typeof row.icon).toBe('string');
        expect(row.icon.length).toBeGreaterThan(0);
        expect(typeof row.title).toBe('string');
        expect(row.title.length).toBeGreaterThan(0);
      }
    }
  });
});
