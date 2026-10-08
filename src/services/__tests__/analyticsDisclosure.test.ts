import { readFileSync } from 'fs';
import { createHash } from 'crypto';
import { join } from 'path';
import { ANALYTICS_CONSENT_VERSION, ANALYTICS_DISCLOSURE_TEXT } from '../analyticsDisclosure';
import { ANALYTICS_DISCLOSURE_SHA256, CONSENT_APP } from '../consentLedgerState';
import registry from '../consent-disclosures.json';

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

describe('the analytics disclosure (GOO-969)', () => {
  // The text Nick signed on 2026-10-08, byte for byte: what a grant attests the person was shown.
  it('is the signed text, whose sha256 the ledger records', () => {
    expect(sha256(Buffer.from(ANALYTICS_DISCLOSURE_TEXT, 'utf8'))).toBe(
      'a81beed8193a5daf3469c465d887f7f53bb2b993e9a5761d69731977cfb2da39',
    );
    expect(ANALYTICS_DISCLOSURE_SHA256).toBe(sha256(Buffer.from(ANALYTICS_DISCLOSURE_TEXT, 'utf8')));
  });

  it('is one line, with a straight apostrophe and no trailing whitespace', () => {
    expect(ANALYTICS_DISCLOSURE_TEXT).not.toMatch(/\n/);
    expect(ANALYTICS_DISCLOSURE_TEXT).toContain("phone's");
    expect(ANALYTICS_DISCLOSURE_TEXT).toContain('Privacy & data');
    expect(ANALYTICS_DISCLOSURE_TEXT.endsWith('goodparts.ai/consumer-health-privacy.')).toBe(true);
  });

  it('is the registry\'s hash for the version the app grants, so a text edit needs a version bump', () => {
    const row = registry.disclosures.find(
      (d) => d.kind === 'analytics' && d.app === CONSENT_APP && d.version === ANALYTICS_CONSENT_VERSION,
    );
    expect(row?.textSha256).toBe(ANALYTICS_DISCLOSURE_SHA256);
    // Published before any build could show it: grant_consent refuses a grant before publishedAt.
    expect(row?.publishedAt).toBe('2026-10-08 07:54:28+00');
  });

  it('requires a version change when the disclosure source changes', () => {
    // Update this approved hash/version pair together when analyticsDisclosure.ts changes. A
    // shipped wording needs a new version, a new registry row and a migration that seeds it.
    const approved: Record<string, string> = {
      [PINNED_SOURCE_SHA256]: '2026-10-08',
    };
    const source = readFileSync(join(__dirname, '..', 'analyticsDisclosure.ts'));
    expect(approved[sha256(source)]).toBe(ANALYTICS_CONSENT_VERSION);
  });
});

const PINNED_SOURCE_SHA256 = '0d4175b00bc47683c77d3153394e62bca38938364599f3d878d8aaae2381758e';
