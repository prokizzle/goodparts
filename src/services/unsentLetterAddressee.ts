/**
 * Unsent letters (GOO-741): who a letter-take is addressed to. Validation only — a letter is
 * private and never sent, so neither the type nor the runtime accepts any delivery field.
 *
 * Self is not a part (decision 017): Self never has a part row, so no roster part id can name
 * Self. Callers (GOO-786/787) must resolve `partId` against the user's own parts roster, which
 * by 017 never contains Self. Letters to one's past or future self are their own kinds, with no
 * part identity.
 *
 * The server mirrors this at the door (GOO-786): `public.assert_letter_addressee` in
 * backend/supabase/migrations/20260930000001_entry_letter_addressee.sql resolves `partId` and
 * `personId` against the caller's OWN roster, re-applies the SELF_NAMES backstop below
 * (letters-only, `letter_self_is_not_a_part`), and caps a name at 120 characters. Keep the two
 * lists in step.
 */

export const UNSENT_LETTER_ADDRESSEE_KINDS = Object.freeze([
  'to_part',
  'from_part',
  'to_person',
  'to_self_past',
  'to_self_future',
] as const);

export type UnsentLetterAddresseeKind = (typeof UNSENT_LETTER_ADDRESSEE_KINDS)[number];
export type UnsentLetterPartKind = 'to_part' | 'from_part';

/** Part kinds name a roster part, or a suggestion to create later — never both. */
export type UnsentLetterPartAddressee =
  | { readonly kind: UnsentLetterPartKind; readonly partId: string; readonly pendingPartName?: never }
  | { readonly kind: UnsentLetterPartKind; readonly pendingPartName: string; readonly partId?: never };

/** A person is a roster person id XOR a free-text name. */
export type UnsentLetterPersonAddressee =
  | { readonly kind: 'to_person'; readonly personId: string; readonly personName?: never }
  | { readonly kind: 'to_person'; readonly personName: string; readonly personId?: never };

export interface UnsentLetterSelfAddressee {
  readonly kind: 'to_self_past' | 'to_self_future';
}

export type UnsentLetterAddressee =
  | UnsentLetterPartAddressee
  | UnsentLetterPersonAddressee
  | UnsentLetterSelfAddressee;

export type UnsentLetterAddresseeErrorCode =
  | 'not_an_object'
  | 'delivery_field'
  | 'unknown_field'
  | 'invalid_kind'
  | 'unexpected_field'
  | 'invalid_field'
  | 'blank_addressee'
  | 'ambiguous_addressee'
  | 'missing_addressee'
  | 'self_is_not_a_part';

export interface UnsentLetterAddresseeError {
  readonly code: UnsentLetterAddresseeErrorCode;
  readonly field?: string;
}

export type UnsentLetterAddresseeResult =
  | { readonly ok: true; readonly value: UnsentLetterAddressee }
  | { readonly ok: false; readonly error: UnsentLetterAddresseeError };

type AddresseeField = 'partId' | 'pendingPartName' | 'personId' | 'personName';

/** The id field first, the name field second: exactly one of the pair may be present. */
const FIELDS_BY_KIND: Readonly<Record<UnsentLetterAddresseeKind, readonly AddresseeField[]>> = {
  to_part: ['partId', 'pendingPartName'],
  from_part: ['partId', 'pendingPartName'],
  to_person: ['personId', 'personName'],
  to_self_past: [],
  to_self_future: [],
};

const ADDRESSEE_FIELDS: readonly string[] = ['partId', 'pendingPartName', 'personId', 'personName'];

/** Matched against a key lowercased with separators removed: `deliver_at` → `deliverat`. */
const DELIVERY_KEY_PATTERN = /send|share|recipient|mail|phone|deliver|sms|notif/;

/**
 * Defensive backstop only, not how the codebase represents Self (it has no representation as a
 * part): a hand-built payload could still carry the literal `self` id or a pending suggestion
 * named Self. Names are compared letters-only, so `Myself`, `Self.` and `"Self"` all match.
 */
const RESERVED_SELF_PART_ID = 'self';
/** The server's bound on an addressee name (assert_letter_addressee), after trimming. */
export const MAX_ADDRESSEE_NAME_CHARS = 120;
const SELF_NAMES: readonly string[] = ['self', 'theself', 'myself'];

function fail(code: UnsentLetterAddresseeErrorCode, field?: string): UnsentLetterAddresseeResult {
  return { ok: false, error: field === undefined ? { code } : { code, field } };
}

function isKind(value: unknown): value is UnsentLetterAddresseeKind {
  return (UNSENT_LETTER_ADDRESSEE_KINDS as readonly unknown[]).includes(value);
}

function isDeliveryKey(key: string): boolean {
  return DELIVERY_KEY_PATTERN.test(key.toLowerCase().replace(/[^a-z0-9]/g, ''));
}

/**
 * Whether a name spells Self, compared letters-only (`Myself`, `Self.`, `"Self"`). The compose
 * flow (GOO-787) leaves such a roster part out of its picker, since the server refuses a letter to
 * or from it (`letter_self_is_not_a_part`).
 */
export function isSelfName(name: string): boolean {
  return SELF_NAMES.includes(name.toLowerCase().replace(/[^a-z]/g, ''));
}

function namesSelf(field: AddresseeField, value: string): boolean {
  if (field === 'partId') return value.toLowerCase() === RESERVED_SELF_PART_ID;
  return isSelfName(value);
}

/**
 * `allKeys` includes keys whose value is `undefined`, so a delivery or unknown key is rejected
 * however it is set. `definedKeys` drops them: `{ partId: 'p1', pendingPartName: undefined }` is
 * what the type accepts, so an undefined addressee field counts as absent.
 */
function checkKeys(
  allKeys: readonly string[],
  definedKeys: readonly string[],
  kind: unknown,
): UnsentLetterAddresseeResult | null {
  const delivery = allKeys.find(isDeliveryKey);
  if (delivery !== undefined) return fail('delivery_field', delivery);
  const unknown = allKeys.find((key) => key !== 'kind' && !ADDRESSEE_FIELDS.includes(key));
  if (unknown !== undefined) return fail('unknown_field', unknown);
  if (!isKind(kind)) return fail('invalid_kind', 'kind');
  const allowed = FIELDS_BY_KIND[kind];
  const unexpected = definedKeys.find(
    (key) => key !== 'kind' && !allowed.includes(key as AddresseeField),
  );
  return unexpected === undefined ? null : fail('unexpected_field', unexpected);
}

function readAddressee(
  kind: UnsentLetterAddresseeKind,
  record: Readonly<Record<string, unknown>>,
  keys: readonly string[],
): UnsentLetterAddresseeResult {
  const present = FIELDS_BY_KIND[kind].filter((field) => keys.includes(field));
  if (present.length === 0) {
    return kind === 'to_self_past' || kind === 'to_self_future'
      ? { ok: true, value: Object.freeze({ kind }) }
      : fail('missing_addressee');
  }
  if (present.length > 1) return fail('ambiguous_addressee');
  const [field] = present;
  const raw = record[field];
  if (typeof raw !== 'string') return fail('invalid_field', field);
  const trimmed = raw.trim();
  if (trimmed.length === 0) return fail('blank_addressee', field);
  // Past the server's bound the letter door refuses it, and the drain would save a plain take.
  // Counted in code points, as Postgres's char_length counts them.
  if (Array.from(trimmed).length > MAX_ADDRESSEE_NAME_CHARS) return fail('invalid_field', field);
  if (kind !== 'to_person' && namesSelf(field, trimmed)) return fail('self_is_not_a_part', field);
  return { ok: true, value: Object.freeze({ kind, [field]: trimmed }) as UnsentLetterAddressee };
}

/**
 * Validates an untrusted addressee payload. Strict: only own keys are read, every key must be
 * known and belong to the kind, and any send/share/recipient-shaped key is a hard reject.
 * Never mutates the input; the returned value is a new frozen object with trimmed strings.
 */
export function validateUnsentLetterAddressee(input: unknown): UnsentLetterAddresseeResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return fail('not_an_object');
  }
  const record = input as Readonly<Record<string, unknown>>;
  const allKeys = Object.keys(record);
  const definedKeys = allKeys.filter((key) => record[key] !== undefined);
  const kind = allKeys.includes('kind') ? record.kind : undefined;
  const keyError = checkKeys(allKeys, definedKeys, kind);
  if (keyError !== null) return keyError;
  return readAddressee(kind as UnsentLetterAddresseeKind, record, definedKeys);
}
