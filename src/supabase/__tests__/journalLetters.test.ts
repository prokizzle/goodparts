/**
 * Unsent letters on part and person detail (GOO-787), read through the vault's /letters
 * (GOO-1034). The vault client and the session gate are faked; the mappers run for real.
 */
const mockSession = { fail: null as Error | null };
jest.mock('../config', () => ({
  requireSupabaseSession: () => (mockSession.fail ? Promise.reject(mockSession.fail) : Promise.resolve('user-1')),
}));
const mockGet = jest.fn();
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultGet: (...args: unknown[]) => mockGet(...args),
}));

import { listLettersForPart, listLettersForPerson } from '../journalLetters';

const PART_LETTER = {
  id: 'e1',
  created_at: '2026-09-30T10:00:00Z',
  title: 'Dear Critic',
  letter_kind: 'to_part',
  letter_part_id: 'p1',
  letter_person_id: null,
  letter_addressee_name: 'The Critic',
};

beforeEach(() => {
  mockSession.fail = null;
  mockGet.mockReset();
});

describe('listLettersForPart', () => {
  it('reads one part’s letters, up to the limit, clamped to one vault page', async () => {
    mockGet.mockResolvedValueOnce({ items: [PART_LETTER] });
    const rows = await listLettersForPart('p1', 500);
    expect(mockGet).toHaveBeenCalledWith('/letters', { part_id: 'p1', limit: 100 });
    expect(rows).toEqual([
      {
        entryId: 'e1',
        createdAt: '2026-09-30T10:00:00Z',
        title: 'Dear Critic',
        letter: { kind: 'to_part', partId: 'p1', name: 'The Critic' },
      },
    ]);
  });

  it('drops a row that is not a letter it can label', async () => {
    mockGet.mockResolvedValueOnce({ items: [PART_LETTER, { ...PART_LETTER, id: 'e2', letter_kind: 'to_the_moon' }] });
    await expect(listLettersForPart('p1', 5)).resolves.toHaveLength(1);
  });

  it('surfaces a vault refusal', async () => {
    mockGet.mockRejectedValueOnce(new Error('vault_unavailable [code=503 details=vault_reads]'));
    await expect(listLettersForPart('p1', 5)).rejects.toThrow('vault_unavailable');
  });

  it('does not read without a session', async () => {
    mockSession.fail = new Error('no session');
    await expect(listLettersForPart('p1', 5)).rejects.toThrow('no session');
    expect(mockGet).not.toHaveBeenCalled();
  });
});

describe('listLettersForPerson', () => {
  it('matches the person by roster id', async () => {
    mockGet.mockResolvedValueOnce({
      items: [{ ...PART_LETTER, letter_kind: 'to_person', letter_part_id: null, letter_person_id: 'm1', letter_addressee_name: 'Maya' }],
    });
    const rows = await listLettersForPerson('m1', 3);
    expect(mockGet).toHaveBeenCalledWith('/letters', { person_id: 'm1', limit: 3 });
    expect(rows[0].letter).toEqual({ kind: 'to_person', personId: 'm1', name: 'Maya' });
  });
});
