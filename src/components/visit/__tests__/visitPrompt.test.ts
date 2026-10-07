import {
  consentReadFrom,
  consentReadWithChange,
  mayOfferExileForward,
  roleOffersExileForward,
  roleOpenWithoutConsent,
  visitConsentNeeded,
  visitDepthHintShown,
  visitPromptChoice,
  visitRoleKey,
  type ConsentRead,
} from '../visitPrompt';
import {
  UNBLENDING_PROMPTS,
  isUnblendingPromptId,
  unblendingPromptsFor,
} from '../../../data/unblendingPrompts';
import type { DepthConsentStatus } from '../../../data/depthConsent';

// The sheet-copy flag behind visitDepthHintShown's default, switchable per test so both of its
// states stay pinned (GOO-978). Each test starts from the shipped value.
const SHIPPED_SHEET_REVIEWED: boolean =
  jest.requireActual('../../../data/depthConsent').DEPTH_CONSENT_SHEET_COPY_REVIEWED;
let mockSheetReviewed = SHIPPED_SHEET_REVIEWED;
// defineProperty, not a getter in a spread literal, which the spread helper reads once at mock time.
jest.mock('../../../data/depthConsent', () => {
  const actual = { ...jest.requireActual('../../../data/depthConsent') };
  return Object.defineProperty(actual, 'DEPTH_CONSENT_SHEET_COPY_REVIEWED', { get: () => mockSheetReviewed });
});

beforeEach(() => {
  mockSheetReviewed = SHIPPED_SHEET_REVIEWED;
});

// GOO-609: which prompt a part Visit asks. The exile prompt turns toward what a protector guards,
// so it is offered only once the part's go-deeper consent is 'granted' (GOO-694/745). The server
// accepts any part prompt for any part, so this is the only place the gate holds.

const NOT_NEEDED: ConsentRead = { kind: 'not_needed' };
const LOADING: ConsentRead = { kind: 'loading' };
const settled = (status: DepthConsentStatus | null): ConsentRead => ({ kind: 'settled', status });

function promptId(role: string | null | undefined, read: ConsentRead, reviewed?: boolean): string {
  const choice = visitPromptChoice(role, read, reviewed);
  return choice.kind === 'ready' ? choice.prompt.id : choice.kind;
}

describe('visitRoleKey', () => {
  // The store lower-cases role_category (mappers.ts rowToPart); the prompt library is keyed by
  // the upper-case enum.
  it.each([
    ['manager', 'MANAGER'],
    [' exile ', 'EXILE'],
    ['PROTECTOR', 'PROTECTOR'],
    [null, ''],
    [undefined, ''],
  ])('keys %p as %p', (role, key) => {
    expect(visitRoleKey(role)).toBe(key);
  });
});

describe('role casing', () => {
  it('pins the bug: the library alone gives a lower-case role the UNKNOWN prompt', () => {
    expect(unblendingPromptsFor('manager')[0].id).toBe('unblend-unknown-name');
  });

  it.each([
    ['manager', 'unblend-manager-feel'],
    ['protector', 'unblend-protector-space'],
    ['firefighter', 'unblend-firefighter-douse'],
  ])('gives a %s part its own prompt', (role, id) => {
    expect(promptId(role, NOT_NEEDED)).toBe(id);
  });

  it.each(['unknown', null, '', 'toString'])('gives %p the UNKNOWN prompt', (role) => {
    expect(promptId(role, NOT_NEEDED)).toBe('unblend-unknown-name');
  });

  it('reads a padded exile role as an exile, and still holds the gate', () => {
    expect(visitConsentNeeded(' exile ')).toBe(true);
    expect(promptId(' exile ', settled('not_yet'))).toBe('unavailable');
  });
});

describe('the depth gate', () => {
  it.each([['not_yet'], ['revoked'], [null]] as const)(
    'leaves an exile without a Visit when consent is %p, rather than another role\'s prompt',
    (status) => {
      expect(promptId('exile', settled(status))).toBe('unavailable');
    },
  );

  it('offers the exile prompt once consent is granted', () => {
    expect(promptId('exile', settled('granted'))).toBe('unblend-exile-hear');
  });

  it('holds the gate while the go-deeper copy is unreviewed, even if granted', () => {
    expect(promptId('exile', settled('granted'), false)).toBe('unavailable');
  });

  it('holds the gate when no read was made', () => {
    expect(promptId('exile', NOT_NEEDED)).toBe('unavailable');
  });

  it('waits, and shows no prompt, while consent is loading', () => {
    expect(visitPromptChoice('exile', LOADING)).toEqual({ kind: 'waiting' });
  });

  it('is unavailable only for a role whose every prompt is exile-forward', () => {
    const roles = [...new Set(UNBLENDING_PROMPTS.map((p) => p.role))];
    const unavailable = roles.filter((role) => visitPromptChoice(role, settled('not_yet')).kind === 'unavailable');
    expect(unavailable).toEqual(roles.filter((role) => unblendingPromptsFor(role).every((p) => p.exileForward)));
    expect(unavailable).toEqual(['EXILE']);
  });

  // Every role against every answer that is not 'granted'.
  it('never offers an exile-forward prompt without a granted consent', () => {
    const roles = [...new Set(UNBLENDING_PROMPTS.map((p) => p.role))];
    const reads = [NOT_NEEDED, LOADING, settled(null), settled('not_yet'), settled('revoked')];
    for (const role of [...roles, ...roles.map((r) => r.toLowerCase())]) {
      for (const read of reads) {
        const choice = visitPromptChoice(role, read);
        if (choice.kind === 'ready') {
          expect(choice.prompt.exileForward).toBe(false);
          expect(isUnblendingPromptId(choice.prompt.id)).toBe(true);
        }
      }
    }
  });
});

describe('mayOfferExileForward', () => {
  it('is yes only for a settled grant with reviewed copy', () => {
    expect(mayOfferExileForward(settled('granted'))).toBe(true);
    expect(mayOfferExileForward(settled('granted'), false)).toBe(false);
    expect(mayOfferExileForward(settled('not_yet'))).toBe(false);
    expect(mayOfferExileForward(settled('revoked'))).toBe(false);
    expect(mayOfferExileForward(settled(null))).toBe(false);
    expect(mayOfferExileForward(LOADING)).toBe(false);
    expect(mayOfferExileForward(NOT_NEEDED)).toBe(false);
  });
});

describe('roleOpenWithoutConsent', () => {
  it('is no for an exile and yes for every other role, known or not', () => {
    expect(roleOpenWithoutConsent('exile')).toBe(false);
    expect(roleOpenWithoutConsent(' EXILE ')).toBe(false);
    for (const role of ['manager', 'firefighter', 'protector', 'unknown', 'something new', null, undefined]) {
      expect(roleOpenWithoutConsent(role)).toBe(true);
    }
  });
});

describe('roleOffersExileForward and visitConsentNeeded', () => {
  it('needs a consent read only for a role with an exile-forward prompt', () => {
    expect(roleOffersExileForward('exile')).toBe(true);
    expect(roleOffersExileForward('manager')).toBe(false);
    expect(roleOffersExileForward(null)).toBe(false);
    expect(visitConsentNeeded('exile')).toBe(true);
    expect(visitConsentNeeded('protector')).toBe(false);
  });

  it('reads nothing while the go-deeper copy is unreviewed, since it could never be granted', () => {
    expect(visitConsentNeeded('exile', false)).toBe(false);
  });
});

describe('consentReadFrom', () => {
  // useKeyedLoad with enabled=false reports 'loading' forever. A part that needs no read must
  // never wait on it, or the Visit would sit on its skeleton.
  it.each([
    [{ status: 'loading' }],
    [{ status: 'error' }],
    [{ status: 'ready', value: 'granted' }],
  ] as const)('is not_needed for %p when no read is needed', (view) => {
    expect(consentReadFrom(false, view)).toEqual(NOT_NEEDED);
    expect(visitPromptChoice('manager', consentReadFrom(false, view)).kind).toBe('ready');
  });

  it('waits on a needed read that is still loading', () => {
    expect(consentReadFrom(true, { status: 'loading' })).toEqual(LOADING);
  });

  it('settles a failed read as no answer, which does not grant', () => {
    expect(consentReadFrom(true, { status: 'error' })).toEqual(settled(null));
  });

  it.each(['not_yet', 'granted', 'revoked'] as const)('settles a read of %s', (status) => {
    expect(consentReadFrom(true, { status: 'ready', value: status })).toEqual(settled(status));
  });
});

// GOO-609: the part's go-deeper row writes on the same screen after the Visit read the consent
// (depthConsentChanged). The change is newer than the read.
describe('consentReadWithChange', () => {
  it.each(['not_yet', 'granted', 'revoked'] as const)('takes a change to %s over whatever was read', (status) => {
    for (const read of [LOADING, settled(null), settled('granted'), settled('revoked')]) {
      expect(consentReadWithChange(read, status)).toEqual(settled(status));
    }
  });

  it('keeps the read when nothing changed', () => {
    for (const read of [NOT_NEEDED, LOADING, settled('granted')]) {
      expect(consentReadWithChange(read, null)).toBe(read);
    }
  });

  it('ignores a change for a part that needs no read', () => {
    expect(consentReadWithChange(NOT_NEEDED, 'revoked')).toBe(NOT_NEEDED);
    expect(promptId('manager', consentReadWithChange(NOT_NEEDED, 'revoked'))).toBe('unblend-manager-feel');
  });

  it('offers an exile its prompt after a grant, and none after a revoke', () => {
    expect(promptId('exile', consentReadWithChange(settled('not_yet'), 'granted'))).toBe('unblend-exile-hear');
    expect(promptId('exile', consentReadWithChange(settled('granted'), 'revoked'))).toBe('unavailable');
  });
});

// GOO-978: an exile with no consent has no Visit, so a one-line hint points to the go-deeper row at
// the bottom of the page. Its copy waits on owner review, so it is off by default.
describe('visitDepthHintShown', () => {
  it('is off by default, while the hint copy awaits owner review', () => {
    expect(visitDepthHintShown('exile', settled('not_yet'))).toBe(false);
  });

  it('shows for an exile whose consent is settled and not granted', () => {
    expect(visitDepthHintShown('exile', settled('not_yet'), true, true, true)).toBe(true);
    expect(visitDepthHintShown('EXILE', settled('revoked'), true, true, true)).toBe(true);
  });

  it('stays hidden once granted, while loading, after a failed read, or with no read', () => {
    expect(visitDepthHintShown('exile', settled('granted'), true)).toBe(false);
    expect(visitDepthHintShown('exile', LOADING, true)).toBe(false);
    expect(visitDepthHintShown('exile', settled(null), true)).toBe(false);
    expect(visitDepthHintShown('exile', NOT_NEEDED, true)).toBe(false);
  });

  it('never shows for a part that has a Visit without consent', () => {
    expect(visitDepthHintShown('manager', settled('not_yet'), true)).toBe(false);
  });

  it('never shows while the go-deeper copy itself is unreviewed', () => {
    expect(visitDepthHintShown('exile', settled('not_yet'), true, false, true)).toBe(false);
  });

  it('never shows while the sheet copy is unreviewed, since the row then offers no grant', () => {
    expect(visitDepthHintShown('exile', settled('not_yet'), true, true, false)).toBe(false);
  });

  it('follows the sheet-copy flag by default: hidden while it is off', () => {
    mockSheetReviewed = false;
    expect(visitDepthHintShown('exile', settled('not_yet'), true, true)).toBe(false);
    expect(visitDepthHintShown('exile', settled('revoked'), true, true)).toBe(false);
  });

  it('follows the sheet-copy flag by default: shown once it is on (signed off 2026-10-07)', () => {
    expect(SHIPPED_SHEET_REVIEWED).toBe(true);
    mockSheetReviewed = true;
    expect(visitDepthHintShown('exile', settled('not_yet'), true, true)).toBe(true);
    expect(visitDepthHintShown('exile', settled('granted'), true, true)).toBe(false);
  });
});
