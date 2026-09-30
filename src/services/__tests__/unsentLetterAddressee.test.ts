import {
  MAX_ADDRESSEE_NAME_CHARS,
  isSelfName,
  UNSENT_LETTER_ADDRESSEE_KINDS,
  validateUnsentLetterAddressee,
  type UnsentLetterAddressee,
} from '../unsentLetterAddressee';

function expectError(input: unknown, code: string, field?: string) {
  const result = validateUnsentLetterAddressee(input);
  expect(result).toEqual({ ok: false, error: field === undefined ? { code } : { code, field } });
}

describe('UNSENT_LETTER_ADDRESSEE_KINDS', () => {
  it('lists exactly the five private addressee kinds', () => {
    expect(UNSENT_LETTER_ADDRESSEE_KINDS).toEqual([
      'to_part',
      'from_part',
      'to_person',
      'to_self_past',
      'to_self_future',
    ]);
    expect(Object.isFrozen(UNSENT_LETTER_ADDRESSEE_KINDS)).toBe(true);
  });
});

describe('validateUnsentLetterAddressee — accepted shapes', () => {
  it.each(['to_part', 'from_part'] as const)('%s accepts a trimmed roster part id', (kind) => {
    expect(validateUnsentLetterAddressee({ kind, partId: '  part-7 ' })).toEqual({
      ok: true,
      value: { kind, partId: 'part-7' },
    });
  });

  it.each(['to_part', 'from_part'] as const)('%s accepts a pending part suggestion name', (kind) => {
    expect(validateUnsentLetterAddressee({ kind, pendingPartName: '  The Critic  ' })).toEqual({
      ok: true,
      value: { kind, pendingPartName: 'The Critic' },
    });
  });

  it('to_person accepts a roster person id', () => {
    expect(validateUnsentLetterAddressee({ kind: 'to_person', personId: ' mention-3 ' })).toEqual({
      ok: true,
      value: { kind: 'to_person', personId: 'mention-3' },
    });
  });

  it('to_person accepts a trimmed free-text name', () => {
    expect(validateUnsentLetterAddressee({ kind: 'to_person', personName: '  Grandma Rose ' })).toEqual({
      ok: true,
      value: { kind: 'to_person', personName: 'Grandma Rose' },
    });
  });

  it.each(['to_self_past', 'to_self_future'] as const)('%s needs no addressee field', (kind) => {
    expect(validateUnsentLetterAddressee({ kind })).toEqual({ ok: true, value: { kind } });
  });

  it('returns a frozen value and never mutates the input', () => {
    const input = Object.freeze({ kind: 'to_part', partId: ' p1 ' });
    const result = validateUnsentLetterAddressee(input);
    expect(result.ok && Object.isFrozen(result.value)).toBe(true);
    expect(input).toEqual({ kind: 'to_part', partId: ' p1 ' });
  });
});

describe('validateUnsentLetterAddressee — hard rejects', () => {
  it.each([null, undefined, 'to_part', 42, true, [], [{ kind: 'to_part' }]])(
    'rejects a non-object payload %p',
    (input) => expectError(input, 'not_an_object'),
  );

  it.each([undefined, 'TO_PART', 'to_part ', 'to_group', 'to_self', 7, null])(
    'rejects an invalid kind %p',
    (kind) => expectError({ kind, partId: 'p1' }, 'invalid_kind', 'kind'),
  );

  it('rejects an object missing a kind altogether', () => {
    expectError({}, 'invalid_kind', 'kind');
  });

  it('rejects a kind inherited from the prototype rather than owned', () => {
    expectError(Object.create({ kind: 'to_self_past' }), 'invalid_kind', 'kind');
  });

  it.each(['to_part', 'from_part'] as const)('%s without any part is a missing addressee', (kind) => {
    expectError({ kind }, 'missing_addressee');
  });

  it('to_person without id or name is a missing addressee', () => {
    expectError({ kind: 'to_person' }, 'missing_addressee');
  });

  it.each([
    [{ kind: 'to_part', partId: '   ' }, 'partId'],
    [{ kind: 'to_part', partId: '' }, 'partId'],
    [{ kind: 'from_part', pendingPartName: ' \n\t ' }, 'pendingPartName'],
    [{ kind: 'to_person', personId: ' ' }, 'personId'],
    [{ kind: 'to_person', personName: '    ' }, 'personName'],
  ])('rejects a whitespace-only addressee %p', (input, field) => {
    expectError(input, 'blank_addressee', field);
  });

  // GOO-786: assert_letter_addressee refuses a name past 120 characters, and the drain would then
  // save the take without its addressee. Refuse it here, where the compose UI can say so.
  it('matches the server bound of 120 characters', () => {
    expect(MAX_ADDRESSEE_NAME_CHARS).toBe(120);
  });

  it.each([
    [{ kind: 'to_person', personName: 'n'.repeat(121) }, 'personName'],
    [{ kind: 'from_part', pendingPartName: 'p'.repeat(121) }, 'pendingPartName'],
  ])('rejects an addressee name longer than the server allows %#', (input, field) => {
    expectError(input, 'invalid_field', field);
  });

  it('accepts a name of exactly 120 characters once trimmed, counted in code points', () => {
    expect(validateUnsentLetterAddressee({ kind: 'to_person', personName: `  ${'n'.repeat(120)}  ` }).ok).toBe(true);
    // 120 emoji are 240 UTF-16 units but 120 characters to Postgres's char_length.
    expect(validateUnsentLetterAddressee({ kind: 'to_person', personName: '🌿'.repeat(120) }).ok).toBe(true);
    expectError({ kind: 'to_person', personName: '🌿'.repeat(121) }, 'invalid_field', 'personName');
  });

  it.each([
    [{ kind: 'to_part', partId: 12 }, 'partId'],
    [{ kind: 'to_part', pendingPartName: null }, 'pendingPartName'],
    [{ kind: 'to_person', personId: { id: 'x' } }, 'personId'],
    [{ kind: 'to_person', personName: ['Rose'] }, 'personName'],
  ])('rejects a non-string addressee %p', (input, field) => {
    expectError(input, 'invalid_field', field);
  });

  it('rejects a part id and a pending suggestion together', () => {
    expectError({ kind: 'to_part', partId: 'p1', pendingPartName: 'Critic' }, 'ambiguous_addressee');
  });

  it('rejects a roster person id and a free-text name together (XOR)', () => {
    expectError({ kind: 'to_person', personId: 'm1', personName: 'Rose' }, 'ambiguous_addressee');
  });

  it.each([
    [{ kind: 'to_part', personId: 'm1' }, 'personId'],
    [{ kind: 'from_part', personName: 'Rose' }, 'personName'],
    [{ kind: 'to_person', partId: 'p1' }, 'partId'],
    [{ kind: 'to_person', pendingPartName: 'Critic' }, 'pendingPartName'],
    [{ kind: 'to_self_past', partId: 'p1' }, 'partId'],
    [{ kind: 'to_self_future', personName: 'Future me' }, 'personName'],
  ])('rejects an addressee field that does not belong to the kind %p', (input, field) => {
    expectError(input, 'unexpected_field', field);
  });
});

describe('validateUnsentLetterAddressee — Self is not a part (decision 017)', () => {
  it.each(['self', 'Self', ' SELF '])('rejects the Self part id %p', (partId) => {
    expectError({ kind: 'to_part', partId }, 'self_is_not_a_part', 'partId');
  });

  it.each([
    'Self',
    ' the self ',
    'THE SELF',
    'my Self',
    'Myself',
    'Self.',
    '"Self"',
    'Self!',
    'The Self.',
    'my-self',
  ])(
    'rejects a pending suggestion naming Self %p',
    (pendingPartName) => {
      expectError({ kind: 'from_part', pendingPartName }, 'self_is_not_a_part', 'pendingPartName');
    },
  );

  it('does not treat part names that merely contain "self" as Self', () => {
    expect(validateUnsentLetterAddressee({ kind: 'to_part', pendingPartName: 'Self-critic' })).toEqual({
      ok: true,
      value: { kind: 'to_part', pendingPartName: 'Self-critic' },
    });
    expect(validateUnsentLetterAddressee({ kind: 'to_part', partId: 'selfish-7' })).toEqual({
      ok: true,
      value: { kind: 'to_part', partId: 'selfish-7' },
    });
  });

  it('rejects a Self role category smuggled in on the payload', () => {
    expectError({ kind: 'to_part', pendingPartName: 'Calm', roleCategory: 'SELF' }, 'unknown_field', 'roleCategory');
  });
});

describe('validateUnsentLetterAddressee — undefined-valued keys', () => {
  it('treats an undefined sibling field as absent', () => {
    expect(
      validateUnsentLetterAddressee({ kind: 'to_part', partId: 'p1', pendingPartName: undefined }),
    ).toEqual({ ok: true, value: { kind: 'to_part', partId: 'p1' } });
    expect(
      validateUnsentLetterAddressee({ kind: 'to_person', personId: undefined, personName: 'Rose' }),
    ).toEqual({ ok: true, value: { kind: 'to_person', personName: 'Rose' } });
  });

  it('treats a lone undefined field as a missing addressee', () => {
    expectError({ kind: 'to_person', personId: undefined }, 'missing_addressee');
    expectError({ kind: 'to_part', partId: undefined }, 'missing_addressee');
  });

  it('ignores an undefined field that does not belong to the kind', () => {
    expect(validateUnsentLetterAddressee({ kind: 'to_self_past', partId: undefined })).toEqual({
      ok: true,
      value: { kind: 'to_self_past' },
    });
  });

  it('still rejects a delivery or unknown key set to undefined', () => {
    expectError({ kind: 'to_self_future', sendAt: undefined }, 'delivery_field', 'sendAt');
    expectError({ kind: 'to_self_future', mood: undefined }, 'unknown_field', 'mood');
  });
});

describe('validateUnsentLetterAddressee — never sent', () => {
  it.each([
    'send',
    'share',
    'recipient',
    'recipients',
    'email',
    'recipientEmail',
    'phone',
    'phoneNumber',
    'deliverAt',
    'deliver_at',
    'sendAt',
    'shareWith',
    'sms',
    'notify',
    'mailTo',
    'SHARE_URL',
  ])('rejects the delivery field %p', (key) => {
    expectError({ kind: 'to_person', personName: 'Rose', [key]: true }, 'delivery_field', key);
  });

  it('rejects a delivery field even when the addressee is otherwise invalid', () => {
    expectError({ kind: 'nope', send: true }, 'delivery_field', 'send');
  });

  it('rejects any other unknown key', () => {
    expectError({ kind: 'to_self_past', mood: 'wistful' }, 'unknown_field', 'mood');
  });

  it('exposes no send or share field on the addressee type', () => {
    const letter: UnsentLetterAddressee = { kind: 'to_person', personName: 'Rose' };
    // @ts-expect-error — the type has no delivery surface
    const withSend: UnsentLetterAddressee = { kind: 'to_person', personName: 'Rose', send: true };
    // @ts-expect-error — person kind is id XOR name, never both
    const both: UnsentLetterAddressee = { kind: 'to_person', personId: 'm1', personName: 'Rose' };
    expect([letter, withSend, both]).toHaveLength(3);
  });
});

describe('isSelfName (GOO-787: the compose picker leaves such a part out)', () => {
  it.each(['Self', 'self', 'The Self', 'Myself', 'Self.', '"Self"', 'the-self'])('reads %s as Self', (name) => {
    expect(isSelfName(name)).toBe(true);
  });

  it.each(['The Critic', 'Selfish One', 'Herself', ''])('reads %s as a part name', (name) => {
    expect(isSelfName(name)).toBe(false);
  });
});
