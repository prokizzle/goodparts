import {
  PRIVACY_EMAIL,
  PRIVACY_REQUEST_COPY,
  PRIVACY_REQUEST_OPTIONS,
  formatPrivacyDate,
  formatPrivacyDateTime,
  privacyRequestFailureCopy,
  privacyRequestKindTitle,
  privacyRequestNextStep,
  privacyRequestOptions,
  privacyRequestReceiptLine,
  privacyRequestReceivedAnnouncement,
  privacyRequestReplyLine,
  privacyRequestRequester,
  privacyRequestStatus,
  type PrivacyRequester,
} from '../privacyRequestCopy';
import type { PrivacyRequestBlock } from '../privacyRequestScreenState';
import { PRIVACY_REQUEST_KINDS, type PrivacyRequestSummary } from '../../supabase/privacyRequestRpc';

const UTC = 'UTC';
const date = (iso: string) => formatPrivacyDate(iso, UTC);

const summary = (overrides: Partial<PrivacyRequestSummary> = {}): PrivacyRequestSummary => ({
  ref: 'RR-ABCDE-FGHJK',
  kind: 'access',
  receivedAt: '2026-10-01T17:00:00Z',
  dueAt: '2026-11-15T17:00:00Z',
  extended: false,
  respondedAt: null,
  outcome: null,
  appealReceivedAt: null,
  appealDueAt: null,
  appealDecidedAt: null,
  appealOutcome: null,
  ...overrides,
});

describe('the options', () => {
  it('offers every kind the app may file, once each, in the server\'s vocabulary', () => {
    expect(PRIVACY_REQUEST_OPTIONS.map((option) => option.kind)).toEqual([...PRIVACY_REQUEST_KINDS]);
  });

  it('gives each kind a title, a description and a next step', () => {
    for (const option of PRIVACY_REQUEST_OPTIONS) {
      expect(option.title.length).toBeGreaterThan(0);
      expect(option.detail.length).toBeGreaterThan(0);
      expect(privacyRequestKindTitle(option.kind)).toBe(option.title);
      expect(privacyRequestNextStep(option.kind, 'account').length).toBeGreaterThan(0);
      expect(privacyRequestNextStep(option.kind, 'anonymous').length).toBeGreaterThan(0);
    }
  });

  it('asks for the reference by email where the request needs more from the person', () => {
    expect(privacyRequestNextStep('correct', 'account')).toContain(PRIVACY_EMAIL);
    expect(privacyRequestNextStep('appeal', 'account')).toContain(PRIVACY_EMAIL);
  });

  it('says before sending that a correction or an appeal needs a follow-up email', () => {
    const detail = (kind: string) => PRIVACY_REQUEST_OPTIONS.find((option) => option.kind === kind)?.detail;
    expect(detail('correct')).toMatch(/After sending, email us your reference and what needs fixing/);
    expect(detail('appeal')).toMatch(/After sending, email us your reference and the reference of the request you’re appealing/);
  });

  it('offers only the corrections the app can make (GOO-896)', () => {
    const detail = PRIVACY_REQUEST_OPTIONS.find((option) => option.kind === 'correct')?.detail;
    expect(detail).toMatch(/We don’t rewrite journal entries; you can rename, merge or delete parts yourself/);
    // No per-entry delete exists, so the copy must never offer one as the remedy.
    expect(detail).not.toMatch(/delete (an|the|that) entry/i);
    // The 250-word statement is CCPA-only and GoodParts is below its thresholds; it stays out.
    expect(privacyRequestNextStep('correct', 'account')).not.toMatch(/250 words/);
  });

  it('keeps the account options for a signed-in journal', () => {
    expect(privacyRequestOptions('account')).toBe(PRIVACY_REQUEST_OPTIONS);
  });

  it('warns an anonymous journal before sending that a copy cannot be emailed, and where to get one', () => {
    const anonymous = privacyRequestOptions('anonymous');
    expect(anonymous.map((option) => option.kind)).toEqual(PRIVACY_REQUEST_OPTIONS.map((option) => option.kind));
    expect(anonymous.map((option) => option.title)).toEqual(PRIVACY_REQUEST_OPTIONS.map((option) => option.title));
    for (const kind of ['access', 'export']) {
      const detail = anonymous.find((option) => option.kind === kind)?.detail;
      expect(detail).toMatch(/can’t email/);
      expect(detail).toMatch(/Export your data in Settings/);
      expect(detail).toMatch(/sign in/);
    }
    for (const option of anonymous.filter((candidate) => candidate.kind !== 'access' && candidate.kind !== 'export')) {
      expect(option).toBe(PRIVACY_REQUEST_OPTIONS.find((candidate) => candidate.kind === option.kind));
    }
  });

  it('never promises to send an anonymous journal its data', () => {
    for (const kind of ['access', 'export'] as const) {
      expect(privacyRequestNextStep(kind, 'account')).toMatch(/send it to you/);
      expect(privacyRequestNextStep(kind, 'anonymous')).not.toMatch(/send it to you/);
      expect(privacyRequestNextStep(kind, 'anonymous')).toMatch(/Export your data in Settings/);
    }
    expect(privacyRequestNextStep('delete', 'anonymous')).toBe(privacyRequestNextStep('delete', 'account'));
  });

  it('names an operator-only or future kind generically', () => {
    expect(privacyRequestKindTitle('other')).toBe('Other request');
    expect(privacyRequestKindTitle('something_new')).toBe('Privacy request');
  });
});

describe('the screen copy', () => {
  const everything = [
    ...Object.values(PRIVACY_REQUEST_COPY),
    privacyRequestReplyLine('account'),
    privacyRequestReplyLine('anonymous'),
    ...(['account', 'anonymous'] as const).flatMap((requester) => privacyRequestOptions(requester)
      .flatMap((option) => [option.title, option.detail, privacyRequestNextStep(option.kind, requester)])),
  ].join(' ');

  it('states the 45-day timeline and the extension limit', () => {
    expect(PRIVACY_REQUEST_COPY.timeline).toMatch(/within 45 days/);
    expect(PRIVACY_REQUEST_COPY.timeline).toMatch(/no more than 45 more/);
  });

  it('never asks for journal content or a password, and says so', () => {
    expect(PRIVACY_REQUEST_COPY.neverAsk).toMatch(/journal entries or your password/);
    expect(everything).not.toMatch(/(send|enter|include|tell us) (us )?your (password|journal)/i);
  });

  it('tells a journal with no email where the reply goes, and only a signed-in one that we use its email', () => {
    expect(privacyRequestReplyLine('anonymous')).toContain(PRIVACY_EMAIL);
    expect(privacyRequestReplyLine('anonymous')).not.toMatch(/email on your account/);
    expect(privacyRequestReplyLine('account')).toMatch(/email on your account/);
  });
});

describe('privacyRequestRequester', () => {
  it.each<[Partial<{ anonymous: true; signedIn: boolean }>, PrivacyRequester]>([
    [{ anonymous: true }, 'anonymous'],
    [{ signedIn: true }, 'account'],
    [{}, 'account'],
  ])('%p -> %s', (account, requester) => {
    expect(privacyRequestRequester({ signedIn: false, provider: null, name: null, uid: 'u1', ...account })).toBe(requester);
  });
});

describe('privacyRequestReceiptLine', () => {
  const receipt = { ref: 'RR-ABCDE-FGHJK', receivedAt: '2026-10-01T17:05:00Z', dueAt: '2026-11-15T17:05:00Z' };

  it('states the receipt time and the 45-day date', () => {
    expect(privacyRequestReceiptLine({ ...receipt, kind: 'delete' }, UTC))
      .toBe('Delete my data, received Oct 1, 2026, 5:05 PM. We’ll respond by Nov 15, 2026.');
  });

  it('gives a withdrawal the 15-business-day limit, with the written confirmation by the due date', () => {
    const line = privacyRequestReceiptLine({ ...receipt, kind: 'withdraw' }, UTC);
    expect(line).toMatch(/^Stop collection or sharing, received Oct 1, 2026, 5:05 PM\./);
    expect(line).toMatch(/within 15 business days/);
    expect(line).toMatch(/confirmation follows by Nov 15, 2026/);
    expect(line).not.toMatch(/We’ll respond by/);
  });

  it('uses the device zone when none is given', () => {
    expect(privacyRequestReceiptLine({ ...receipt, kind: 'access' })).toMatch(/2026/);
  });
});

describe('privacyRequestReceivedAnnouncement', () => {
  it('speaks the reference', () => {
    expect(privacyRequestReceivedAnnouncement('RR-ABCDE-FGHJK')).toBe('Request received. Your reference is RR-ABCDE-FGHJK.');
  });
});

describe('privacyRequestStatus', () => {
  it('shows an open request\'s deadline', () => {
    expect(privacyRequestStatus(summary(), UTC)).toBe('In progress. Due by Nov 15, 2026');
  });

  it('says when the deadline was extended', () => {
    expect(privacyRequestStatus(summary({ extended: true, dueAt: '2026-12-30T17:00:00Z' }), UTC))
      .toBe('In progress. Extended, due by Dec 30, 2026');
  });

  it.each([
    ['fulfilled', 'done'],
    ['partially_fulfilled', 'partly done; our reply explains why'],
    ['refused', 'declined; our reply explains why'],
    ['unverifiable', 'we couldn’t confirm the request came from you'],
    ['withdrawn', 'withdrawn'],
    ['something_new', 'see our reply'],
    [null, 'see our reply'],
  ])('describes an answer of %p', (outcome, label) => {
    expect(privacyRequestStatus(summary({ respondedAt: '2026-10-20T12:00:00Z', outcome }), UTC))
      .toBe(`Answered Oct 20, 2026: ${label}`);
  });

  it('shows an open appeal with its deadline, or without one the server did not send', () => {
    const answered = { respondedAt: '2026-10-20T12:00:00Z', outcome: 'refused' };
    expect(privacyRequestStatus(summary({ ...answered, appealReceivedAt: '2026-10-21T12:00:00Z', appealDueAt: '2026-12-05T12:00:00Z' }), UTC))
      .toBe('Appeal received. Decision due by Dec 5, 2026');
    expect(privacyRequestStatus(summary({ ...answered, appealReceivedAt: '2026-10-21T12:00:00Z' }), UTC))
      .toBe('Appeal received');
  });

  it.each([
    ['upheld', 'our answer stands'],
    ['reversed', 'we changed our answer'],
    ['modified', 'we changed part of our answer'],
    ['something_new', 'see our reply'],
    [null, 'see our reply'],
  ])('describes an appeal decision of %p', (appealOutcome, label) => {
    expect(privacyRequestStatus(summary({
      respondedAt: '2026-10-20T12:00:00Z',
      outcome: 'refused',
      appealReceivedAt: '2026-10-21T12:00:00Z',
      appealDecidedAt: '2026-10-30T12:00:00Z',
      appealOutcome,
    }), UTC)).toBe(`Appeal decided Oct 30, 2026: ${label}`);
  });
});

describe('privacyRequestFailureCopy', () => {
  it.each<[PrivacyRequestBlock, boolean]>([
    ['account_unreadable', true],
    ['unavailable', true],
    ['rate_limited', true],
    ['session_changed', false],
    ['no_session', true],
    ['failed', true],
  ])('gives %s a title, a body, and the email route only where email helps', (failure, offerEmail) => {
    const copy = privacyRequestFailureCopy(failure);
    expect(copy.title.length).toBeGreaterThan(0);
    expect(copy.body.length).toBeGreaterThan(0);
    expect(copy.offerEmail).toBe(offerEmail);
    if (offerEmail) expect(copy.body).toContain(PRIVACY_EMAIL);
  });

  it('tells an old server\'s user the email route works the same way', () => {
    expect(privacyRequestFailureCopy('unavailable').body).toMatch(/record it the same way/);
  });

  it('tells a rate-limited user the limit, without promising a reset at their midnight', () => {
    expect(privacyRequestFailureCopy('rate_limited').body).toMatch(/five requests a day/);
    expect(privacyRequestFailureCopy('rate_limited').body).not.toMatch(/tomorrow/);
  });

  it('blames the device, not the network, when the account could not be read', () => {
    expect(privacyRequestFailureCopy('account_unreadable').body).toMatch(/couldn’t read your account on this device/);
    expect(privacyRequestFailureCopy('account_unreadable').body).not.toMatch(/connection/);
  });
});

describe('date formatting', () => {
  it('formats a date and a date with time', () => {
    expect(date('2026-10-01T17:05:00Z')).toBe('Oct 1, 2026');
    expect(formatPrivacyDateTime('2026-10-01T17:05:00Z', UTC)).toBe('Oct 1, 2026, 5:05 PM');
  });

  it('formats in the device zone when none is given', () => {
    expect(formatPrivacyDate('2026-10-01T12:00:00Z')).toMatch(/2026/);
    expect(formatPrivacyDateTime('2026-10-01T12:00:00Z')).toMatch(/2026/);
  });

  it('shows an unreadable timestamp as it came, rather than "Invalid Date"', () => {
    expect(formatPrivacyDate('not a date', UTC)).toBe('not a date');
    expect(formatPrivacyDateTime('not a date', UTC)).toBe('not a date');
  });
});
