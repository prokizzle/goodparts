/**
 * The legal-notices consent (GOO-914): the person chooses an email for legal notices, such as a
 * breach notice, and consents to receive them electronically. It closes gap 2 of the breach
 * runbook: HBNR 16 CFR 318.5(a)(1) counts email only where the person chose it as their primary
 * method, and the state laws want electronic notice consistent with E-SIGN, 15 U.S.C. 7001(c).
 * Nick signed this text on 2026-10-30, with no confirmation email (risk accepted on the bead).
 *
 * The lines cover E-SIGN 7001(c)(1): what the consent covers, the hardware and software needed,
 * a free paper copy, how to change the address, and how to withdraw and what that changes.
 *
 * A grant attests this exact text: the ledger records sha256(LEGAL_NOTICES_DISCLOSURE_TEXT)
 * (LEGAL_NOTICES_DISCLOSURE_SHA256, kept in consentLedgerState.ts). Any change to this file needs
 * a new LEGAL_NOTICES_CONSENT_VERSION, a new hash, a row in
 * backend/supabase/manifests/consent-disclosures.json and a migration that seeds it and retires
 * the version it replaces; legalNoticesDisclosure.test.ts pins this whole source to the version.
 * The screen's title, intro, field label and buttons are chrome, outside the hash.
 */
export const LEGAL_NOTICES_CONSENT_VERSION = '2026-10-30';

/**
 * What starts each point: U+2022 and a space, spelled as an escape because the screen never renders
 * the glyph (GOO-447 bans it from rendered source); it draws a dot in its place. The hash covers it.
 */
export const LEGAL_NOTICES_BULLET = '\u2022 ';

/** Shown one per line, in this order: the agreement, then its four points. */
export const LEGAL_NOTICES_DISCLOSURE_LINES: readonly string[] = [
  'I agree to receive legal notices about my GoodParts data by email at this address, including notice of a security breach. This is how I choose to be contacted about them.',
  `${LEGAL_NOTICES_BULLET}Only legal notices go here: no marketing, and nothing from your journal.`,
  `${LEGAL_NOTICES_BULLET}You'll need an email account and a device that can open email. If you can read this screen, you can read them.`,
  `${LEGAL_NOTICES_BULLET}You can ask for any notice on paper instead, free, by writing to privacy@feelingmindful.com.`,
  `${LEGAL_NOTICES_BULLET}You can change this address or turn this off here at any time. Turning it off doesn't undo notices already sent. After that, notices reach you in the app and on our website.`,
];

/** The hashed text: the lines joined by a newline, with no trailing newline. */
export const LEGAL_NOTICES_DISCLOSURE_TEXT = LEGAL_NOTICES_DISCLOSURE_LINES.join('\n');
