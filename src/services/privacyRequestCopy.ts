/**
 * The words on the in-app privacy request screen (GOO-668 C3), and the pure rules that pick them.
 *
 * Plain and specific on purpose: what each request does, what happens after it, how long it takes
 * and how to reach a person. Nothing here asks for journal content or a password, and the screen
 * says so, because a privacy request is the one place people are most likely to over-share.
 */
import type { PrivacyRequestKind, PrivacyRequestReceipt, PrivacyRequestSummary } from '../supabase/privacyRequestRpc';
import type { Account } from './accountAuth';
import type { PrivacyRequestBlock } from './privacyRequestScreenState';

export const PRIVACY_EMAIL = 'privacy@feelingmindful.com';

export interface PrivacyRequestOption {
  kind: PrivacyRequestKind;
  title: string;
  detail: string;
}

/** In the order the screen lists them; the kinds are the server's (submit_rights_request). */
export const PRIVACY_REQUEST_OPTIONS: readonly PrivacyRequestOption[] = [
  {
    kind: 'access',
    title: 'See what we hold',
    detail: 'The personal data we hold about this journal, where it came from, and who we share it with.',
  },
  {
    kind: 'export',
    title: 'Get a copy to take elsewhere',
    detail: 'Your data in a common file format. Export your data in Settings gives you what is on this device right now.',
  },
  {
    kind: 'delete',
    title: 'Delete my data',
    detail: 'Delete this journal and its account on our servers. Deleting in Settings does this at once; a request here is handled by our privacy team.',
  },
  {
    kind: 'correct',
    title: 'Correct something',
    detail: 'Fix personal data we hold that is wrong, such as your name or email address. We don’t rewrite journal entries; you can rename, merge or delete parts yourself. After sending, email us your reference and what needs fixing.',
  },
  {
    kind: 'withdraw',
    title: 'Stop collection or sharing',
    detail: 'Withdraw your consent. The controls on the Privacy screen take effect at once; use this for anything they don’t cover.',
  },
  {
    kind: 'appeal',
    title: 'Appeal a decision',
    detail: 'Ask us to look again at how we answered an earlier request. After sending, email us your reference and the reference of the request you’re appealing.',
  },
];

/**
 * Who is asking, as far as a reply goes. An anonymous journal has no email behind it, so we cannot
 * send its contents anywhere: the runbook (GOO-654-LAUNCH.md, In-app requests) refuses to send a
 * copy to an address the account does not hold, and the app says so before and after sending.
 */
export type PrivacyRequester = 'account' | 'anonymous';

export function privacyRequestRequester(account: Account): PrivacyRequester {
  return account.anonymous === true ? 'anonymous' : 'account';
}

const NO_EMAIL_COPY = 'We can’t email a copy of a journal that has no account. Export your data in Settings gives you what is on this device, or sign in first and send this from your account.';

const ANONYMOUS_DETAILS: Partial<Record<PrivacyRequestKind, string>> = {
  access: `The personal data we hold about this journal. ${NO_EMAIL_COPY}`,
  export: `Your data in a common file format. ${NO_EMAIL_COPY}`,
};

const ANONYMOUS_OPTIONS: readonly PrivacyRequestOption[] = PRIVACY_REQUEST_OPTIONS.map((option) => {
  const detail = ANONYMOUS_DETAILS[option.kind];
  return detail === undefined ? option : { ...option, detail };
});

/** The options with the detail this requester needs to read before sending. */
export function privacyRequestOptions(requester: PrivacyRequester): readonly PrivacyRequestOption[] {
  return requester === 'anonymous' ? ANONYMOUS_OPTIONS : PRIVACY_REQUEST_OPTIONS;
}

const ANONYMOUS_COPY_STEP = 'This journal has no account, so we can’t send its data to an email address: we couldn’t confirm the address is yours. Use Export your data in Settings for what is on this device, or sign in and send a new request from your account.';

const ANONYMOUS_NEXT_STEPS: Partial<Record<PrivacyRequestKind, string>> = {
  access: ANONYMOUS_COPY_STEP,
  export: ANONYMOUS_COPY_STEP,
};

const NEXT_STEPS: Record<PrivacyRequestKind, string> = {
  access: 'We’ll gather what we hold about this journal and send it to you.',
  export: 'We’ll prepare a copy of your data and send it to you.',
  delete: 'We’ll confirm the request, then delete. Once the account is gone this list goes with it, so keep the reference.',
  correct: `Email ${PRIVACY_EMAIL} with your reference and what needs fixing.`,
  withdraw: 'We act on a withdrawal as soon as we read it, then confirm what we stopped.',
  appeal: `Email ${PRIVACY_EMAIL} with the reference of the request you’re appealing.`,
};

export const PRIVACY_REQUEST_COPY = {
  intro: 'Ask us to show, copy, correct or delete the personal data GoodParts holds about this journal, or to stop using it. Each request is recorded with a reference and the time we received it.',
  timeline: 'We respond within 45 days of receiving a request. If we need longer, we’ll tell you why before those 45 days are up, and take no more than 45 more. An appeal is decided within 45 days.',
  neverAsk: 'We never need your journal entries or your password for this, and we’ll never ask for them.',
  keepReference: 'Keep this reference. It’s how we find your request, including if you later sign in to a different account.',
};

/** The option's title, or a generic name for a kind only the operator files or this build predates. */
export function privacyRequestKindTitle(kind: string): string {
  const option = PRIVACY_REQUEST_OPTIONS.find((candidate) => candidate.kind === kind);
  if (option) return option.title;
  return kind === 'other' ? 'Other request' : 'Privacy request';
}

export function privacyRequestNextStep(kind: PrivacyRequestKind, requester: PrivacyRequester): string {
  return (requester === 'anonymous' ? ANONYMOUS_NEXT_STEPS[kind] : undefined) ?? NEXT_STEPS[kind];
}

/** Where our reply goes. Only a journal with an account has an email we can use. */
export function privacyRequestReplyLine(requester: PrivacyRequester): string {
  return requester === 'anonymous'
    ? `This journal has no email on it. To hear back from us, email ${PRIVACY_EMAIL} with your reference.`
    : 'We reply to the email on your account.';
}

/**
 * The acknowledgement's receipt line. A withdrawal is an opt-out, which must be honored within 15
 * business days (11 CCR 7026), so it does not get the 45-day "respond by" line.
 */
export function privacyRequestReceiptLine(receipt: PrivacyRequestReceipt, timeZone?: string): string {
  const received = `${privacyRequestKindTitle(receipt.kind)}, received ${formatPrivacyDateTime(receipt.receivedAt, timeZone)}.`;
  const due = formatPrivacyDate(receipt.dueAt, timeZone);
  return receipt.kind === 'withdraw'
    ? `${received} We stop the processing within 15 business days at most; our written confirmation follows by ${due}.`
    : `${received} We’ll respond by ${due}.`;
}

export function privacyRequestReceivedAnnouncement(ref: string): string {
  return `Request received. Your reference is ${ref}.`;
}

const OUTCOME_LABELS: Record<string, string> = {
  fulfilled: 'done',
  partially_fulfilled: 'partly done; our reply explains why',
  refused: 'declined; our reply explains why',
  unverifiable: 'we couldn’t confirm the request came from you',
  withdrawn: 'withdrawn',
};

const APPEAL_LABELS: Record<string, string> = {
  upheld: 'our answer stands',
  reversed: 'we changed our answer',
  modified: 'we changed part of our answer',
};

const label = (labels: Record<string, string>, value: string | null) =>
  (value !== null && Object.hasOwn(labels, value) ? labels[value] : 'see our reply');

/** One line saying where a request stands, latest step first. */
export function privacyRequestStatus(request: PrivacyRequestSummary, timeZone?: string): string {
  const date = (iso: string) => formatPrivacyDate(iso, timeZone);
  if (request.appealDecidedAt !== null) {
    return `Appeal decided ${date(request.appealDecidedAt)}: ${label(APPEAL_LABELS, request.appealOutcome)}`;
  }
  if (request.appealReceivedAt !== null) {
    return request.appealDueAt !== null ? `Appeal received. Decision due by ${date(request.appealDueAt)}` : 'Appeal received';
  }
  if (request.respondedAt !== null) {
    return `Answered ${date(request.respondedAt)}: ${label(OUTCOME_LABELS, request.outcome)}`;
  }
  return request.extended ? `In progress. Extended, due by ${date(request.dueAt)}` : `In progress. Due by ${date(request.dueAt)}`;
}

export interface PrivacyRequestFailureCopy {
  title: string;
  body: string;
  /** Whether the screen offers the email link with this message. */
  offerEmail: boolean;
}

const FAILURE_COPY: Record<PrivacyRequestBlock, PrivacyRequestFailureCopy> = {
  account_unreadable: {
    title: 'Couldn’t read your account',
    body: `We couldn’t read your account on this device. Try again, or email ${PRIVACY_EMAIL}.`,
    offerEmail: true,
  },
  unavailable: {
    title: 'Send it by email for now',
    body: `In-app requests aren’t switched on yet. Email ${PRIVACY_EMAIL} and we’ll record it the same way, with the same 45 days.`,
    offerEmail: true,
  },
  rate_limited: {
    title: 'That’s five requests today',
    body: `We take up to five requests a day from one account, and the ones you sent are recorded. Try again later, or email ${PRIVACY_EMAIL}.`,
    offerEmail: true,
  },
  session_changed: {
    title: 'Your account changed',
    body: 'This screen was opened for a different account, so nothing was sent. Go back and open it again.',
    offerEmail: false,
  },
  no_session: {
    title: 'No journal account on this device yet',
    body: `In-app requests are tied to your journal on our servers, and this device doesn’t have one. Email ${PRIVACY_EMAIL} instead.`,
    offerEmail: true,
  },
  failed: {
    title: 'Couldn’t reach us',
    body: `Check your connection and try again. If it keeps failing, email ${PRIVACY_EMAIL}.`,
    offerEmail: true,
  },
};

export function privacyRequestFailureCopy(failure: PrivacyRequestBlock): PrivacyRequestFailureCopy {
  return FAILURE_COPY[failure];
}

function format(iso: string, options: Intl.DateTimeFormatOptions, timeZone?: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-US', { ...options, timeZone });
}

/** "Nov 15, 2026", in the device's zone unless one is given. */
export function formatPrivacyDate(iso: string, timeZone?: string): string {
  return format(iso, { month: 'short', day: 'numeric', year: 'numeric' }, timeZone);
}

/** "Oct 1, 2026, 5:05 PM": the receipt time the acknowledgement shows. */
export function formatPrivacyDateTime(iso: string, timeZone?: string): string {
  return format(iso, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }, timeZone);
}
