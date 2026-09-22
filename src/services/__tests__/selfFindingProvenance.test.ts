import {
  parseSelfFindingPractice,
  toSelfFindingPracticeRow,
  type SelfFindingPracticeDraft,
} from '../selfFindingProvenance';

const draft: SelfFindingPracticeDraft = {
  promptId: ' curious-witness ',
  createdAt: '2026-09-22T10:00:00.000Z',
  completedAt: '2026-09-22T10:01:00.000Z',
  label: '  spacious  ',
};

const row = {
  kind: 'self_finding',
  part_id: null,
  prompt_id: 'curious-witness',
  created_at: '2026-09-22T10:00:00.000Z',
  completed_at: '2026-09-22T10:01:00.000Z',
  label: 'spacious',
} as const;

describe('toSelfFindingPracticeRow', () => {
  it('creates a completed provenance row without a part', () => {
    expect(toSelfFindingPracticeRow(draft)).toEqual(row);
  });

  it('stores an omitted or blank label as null', () => {
    expect(toSelfFindingPracticeRow({ ...draft, label: '  ' })).toEqual({ ...row, label: null });
    expect(toSelfFindingPracticeRow({ ...draft, label: undefined })).toEqual({ ...row, label: null });
    expect(toSelfFindingPracticeRow({ ...draft, label: null })).toEqual({ ...row, label: null });
  });

  it('does not produce a row for abandoned or invalid practices', () => {
    expect(toSelfFindingPracticeRow({ ...draft, completedAt: undefined })).toBeNull();
    expect(toSelfFindingPracticeRow({ ...draft, promptId: ' ' })).toBeNull();
    expect(toSelfFindingPracticeRow({ ...draft, createdAt: 'not-a-date' })).toBeNull();
    expect(toSelfFindingPracticeRow({ ...draft, completedAt: '2026-09-22T09:59:00.000Z' })).toBeNull();
    expect(
      toSelfFindingPracticeRow({
        ...draft,
        createdAt: '2026-09-22T10:00:00.123456789Z',
        completedAt: '2026-09-22T10:00:00.123456788Z',
      }),
    ).toBeNull();
  });
});

describe('parseSelfFindingPractice', () => {
  it('reads and normalizes a valid row', () => {
    expect(parseSelfFindingPractice({ ...row, prompt_id: '  curious-witness ' })).toEqual(row);
    expect(parseSelfFindingPractice({ ...row, created_at: '2026-09-22T10:00:00.123456789+00:00' })).toEqual({
      ...row,
      created_at: '2026-09-22T10:00:00.123456789+00:00',
    });
    expect(parseSelfFindingPractice({ ...row, created_at: '2026-09-22T10:00:00Z' })).toEqual({
      ...row,
      created_at: '2026-09-22T10:00:00Z',
    });
  });

  it('fails closed for malformed and part-shaped rows', () => {
    expect(parseSelfFindingPractice(null)).toBeNull();
    expect(parseSelfFindingPractice([])).toBeNull();
    expect(parseSelfFindingPractice('not-an-object')).toBeNull();
    expect(parseSelfFindingPractice(42)).toBeNull();
    expect(parseSelfFindingPractice({ ...row, kind: 'visit' })).toBeNull();
    expect(parseSelfFindingPractice({ ...row, part_id: 'self' })).toBeNull();
    expect(parseSelfFindingPractice({ ...row, role_category: 'SELF' })).toBeNull();
    expect(parseSelfFindingPractice({ ...row, name: 'Self' })).toBeNull();
    expect(parseSelfFindingPractice({ ...row, prompt_id: ' ' })).toBeNull();
    expect(parseSelfFindingPractice({ ...row, created_at: 'bad' })).toBeNull();
    expect(parseSelfFindingPractice({ ...row, created_at: '2026-02-30T10:00:00.000Z' })).toBeNull();
    expect(parseSelfFindingPractice({ ...row, created_at: '2026-09-22T10:00:00.000+24:00' })).toBeNull();
    expect(parseSelfFindingPractice({ ...row, completed_at: '2026-09-22T09:59:00.000Z' })).toBeNull();
    expect(parseSelfFindingPractice({ ...row, label: 1 })).toBeNull();
  });

  it('normalizes blank labels to null', () => {
    expect(parseSelfFindingPractice({ ...row, label: '  ' })).toEqual({ ...row, label: null });
  });
});
