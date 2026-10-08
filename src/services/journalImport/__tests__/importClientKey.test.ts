import { mintImportClientKey } from '../importClientKey';

describe('mintImportClientKey', () => {
  it('mints a key inside the server’s 1–200 characters, fresh per confirm', () => {
    const key = mintImportClientKey(1_700_000_000_000, () => 0.5);
    expect(key).toMatch(/^import:[0-9a-z]+:[0-9a-z]+$/);
    expect(key.length).toBeLessThanOrEqual(200);
    expect(mintImportClientKey(1_700_000_000_000, () => 0.25)).not.toBe(key);
  });

  it('uses Math.random by default', () => {
    expect(mintImportClientKey(1)).not.toBe(mintImportClientKey(1));
  });
});
