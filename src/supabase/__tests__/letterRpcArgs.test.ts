import { letterRpcArgs } from '../letterRpcArgs';

// GOO-786: the letter half of a letter RPC call. Only the fields the addressee has are sent.
describe('letterRpcArgs', () => {
  it('sends a roster part as its id', () => {
    expect(letterRpcArgs({ kind: 'to_part', partId: 'p-1' })).toEqual({ p_letter_kind: 'to_part', p_letter_part_id: 'p-1' });
  });

  it('sends a pending part as its name', () => {
    expect(letterRpcArgs({ kind: 'from_part', pendingPartName: 'The Tidier' }))
      .toEqual({ p_letter_kind: 'from_part', p_letter_name: 'The Tidier' });
  });

  it('sends a roster person as its id', () => {
    expect(letterRpcArgs({ kind: 'to_person', personId: 'x-1' })).toEqual({ p_letter_kind: 'to_person', p_letter_person_id: 'x-1' });
  });

  it('sends a person off the roster as the name', () => {
    expect(letterRpcArgs({ kind: 'to_person', personName: 'Sam' })).toEqual({ p_letter_kind: 'to_person', p_letter_name: 'Sam' });
  });

  it.each(['to_self_past', 'to_self_future'] as const)('sends only the kind for %s', (kind) => {
    expect(letterRpcArgs({ kind })).toEqual({ p_letter_kind: kind });
  });
});
