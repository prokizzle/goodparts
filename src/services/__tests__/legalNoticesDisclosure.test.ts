import { readFileSync } from 'fs';
import { createHash } from 'crypto';
import { join } from 'path';
import {
  LEGAL_NOTICES_BULLET,
  LEGAL_NOTICES_CONSENT_VERSION,
  LEGAL_NOTICES_DISCLOSURE_LINES,
  LEGAL_NOTICES_DISCLOSURE_TEXT,
} from '../legalNoticesDisclosure';
import { CONSENT_APP, LEGAL_NOTICES_DISCLOSURE_SHA256 } from '../consentLedgerState';
import registry from '../consent-disclosures.json';

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

describe('the legal-notices disclosure (GOO-914)', () => {
  // Version 2026-10-30, byte for byte: what a consent attests the person was shown.
  it('is the signed text, whose sha256 the ledger records', () => {
    expect(sha256(Buffer.from(LEGAL_NOTICES_DISCLOSURE_TEXT, 'utf8'))).toBe(
      '06eb93612ff619513fc8aae29ddfaa4bfd884ea83b7d7068ec6fa514d73b8a95',
    );
    expect(LEGAL_NOTICES_DISCLOSURE_SHA256).toBe(sha256(Buffer.from(LEGAL_NOTICES_DISCLOSURE_TEXT, 'utf8')));
  });

  it('is the five lines joined by newlines, with straight apostrophes and no trailing whitespace', () => {
    expect(LEGAL_NOTICES_DISCLOSURE_TEXT.split('\n')).toEqual([...LEGAL_NOTICES_DISCLOSURE_LINES]);
    expect(LEGAL_NOTICES_DISCLOSURE_LINES).toHaveLength(5);
    expect(LEGAL_NOTICES_DISCLOSURE_TEXT).not.toMatch(/[’\s]$|’/);
    expect(LEGAL_NOTICES_DISCLOSURE_LINES.slice(1).every((line) => line.startsWith(LEGAL_NOTICES_BULLET))).toBe(true);
    expect(LEGAL_NOTICES_BULLET).toBe(String.fromCharCode(0x2022, 0x20));
  });

  it('is the registry\'s hash for the version the app grants, so a text edit needs a version bump', () => {
    const row = registry.disclosures.find(
      (d) => d.kind === 'legal_notices' && d.app === CONSENT_APP && d.version === LEGAL_NOTICES_CONSENT_VERSION,
    );
    expect(row?.textSha256).toBe(LEGAL_NOTICES_DISCLOSURE_SHA256);
    // Published before any build could show it: set_notice_contact refuses a consent before it.
    expect(row?.publishedAt).toBe('2026-10-30 23:44:11+00');
  });

  // E-SIGN 15 U.S.C. 7001(c)(1): each statement the consumer must get before consenting.
  it('states what E-SIGN requires before consent', () => {
    for (const phrase of [
      'including notice of a security breach', // the records it covers
      'This is how I choose to be contacted about them', // HBNR 318.5(a)(1): the chosen method
      'an email account and a device that can open email', // hardware and software
      'on paper instead, free, by writing to privacy@feelingmindful.com', // paper copy and its fee
      'You can change this address', // updating the contact
      'turn this off here at any time', // withdrawal
      'After that, notices reach you in the app and on our website', // its consequence
    ]) {
      expect(LEGAL_NOTICES_DISCLOSURE_TEXT).toContain(phrase);
    }
  });

  it('requires a version change when the disclosure source changes', () => {
    // Update this approved hash/version pair together when legalNoticesDisclosure.ts changes. A
    // shipped wording needs a new version, a new registry row and a migration that seeds it.
    const approved: Record<string, string> = {
      [PINNED_SOURCE_SHA256]: '2026-10-30',
    };
    const source = readFileSync(join(__dirname, '..', 'legalNoticesDisclosure.ts'));
    expect(approved[sha256(source)]).toBe(LEGAL_NOTICES_CONSENT_VERSION);
  });
});

const PINNED_SOURCE_SHA256 = '1f6660fa8e5e49bb7a2a6447f5d461062cb62263c2c4636eb13e6be7ba19f6fc';
